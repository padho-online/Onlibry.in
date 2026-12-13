import {isProductionDeployment} from './deployment-environment.js';
import {FieldValue} from './firestore-fields.js';
import {createHash} from 'node:crypto';
import {firestore} from './firebase-admin.js';
import {currentAffairsSettings,settingsRef} from './currentaffairs-mode.js';
import {combinedGuardDecision,individualGuardDecision,isCurrentAffairs,publicationEvidence} from './currentaffairs-plan.js';

export {individualGuardDecision,publicationEvidence};

const production=()=>isProductionDeployment();
const detect=()=>firestore.collection(production()?'instagramDetect':'instagramDetectPreview');
const queue=()=>firestore.collection(production()?'instagramSchedule':'instagramSchedulePreview');
const history=()=>firestore.collection('instagramJobs');
const END=8640000000000000;
const STOPPABLE_STATES=new Set(['draft','scheduled','processing','failed','blocked']);
const digest=value=>createHash('sha256').update(value).digest('hex');

const sourceRecord=(job,record)=>record??(/^currentaffairs:/.test(job?.sourceKey||'')?{kind:'currentaffairs'}:null);
const decisionFor=(job,mode,record)=>individualGuardDecision({mode,record:sourceRecord(job,record)});

/** Read the authoritative mode and source record, then decide. */
export async function evaluateIndividualJob(job){
  if(job?.combined)return combinedGuardDecision({mode:(await currentAffairsSettings()).mode,job});
  if(!job?.approvalLink?.id){
    if(!sourceRecord(job,null))return {allow:true};
    return decisionFor(job,(await currentAffairsSettings()).mode,null);
  }
  const [settings,record]=await Promise.all([
    currentAffairsSettings(),
    detect().doc(job.approvalLink.id).get()
  ]);
  return {...decisionFor(job,settings.mode,record.data()),recordRef:record.ref};
}

/** Transaction variant used at the final publish lock. */
export async function evaluateIndividualJobTx(tx,job){
  if(job?.combined)return combinedGuardDecision({mode:(await tx.get(settingsRef())).get('mode'),job});
  if(!job?.approvalLink?.id){
    if(!sourceRecord(job,null))return {allow:true};
    return decisionFor(job,(await tx.get(settingsRef())).get('mode'),null);
  }
  const [settings,record]=await Promise.all([
    tx.get(settingsRef()),
    tx.get(detect().doc(job.approvalLink.id))
  ]);
  return {...decisionFor(job,settings.data()?.mode,record.data()),recordRef:record.ref};
}

/** History keys used by this release and by older individual Current Affairs jobs. */
export function historyKeys(job,record){
  const keys=new Set();
  if(typeof job?.sourceKey==='string'&&job.sourceKey)keys.add(job.sourceKey);
  if(record&&record.kind==='currentaffairs'&&record.slug){
    const part=job?.approvalLink?.part;
    keys.add(Number.isInteger(part)&&part>0?`blog:${record.slug}:part:${part+1}`:`blog:${record.slug}`);
  }
  return [...keys];
}

function stopFields(decision,now){
  return {
    status:'cancelled',nextAt:END,updatedAt:now,error:decision.message,
    currentAffairsStop:{reason:decision.reason,at:now}
  };
}

/**
 * Release article claims held by a combined part inside an open transaction.
 * Only never-published parts reach this path, so published history is kept.
 */
async function releaseCombinedClaimsTx(tx,current){
  const claim=current.combined;
  const ids=Array.isArray(claim?.articleIds)?claim.articleIds:[];
  if(!ids.length)return;
  const snapshots=await tx.getAll(...ids.map(id=>detect().doc(id)));
  for(const snapshot of snapshots){
    if(!snapshot.exists)continue;
    const record=snapshot.data();
    if(record?.combined?.batch===claim.batch&&record?.combined?.part===claim.part&&record?.combined?.status!=='published')
      tx.update(snapshot.ref,{combined:FieldValue.delete()});
  }
}

/** Cancel the queue job and release its article claim inside an open transaction. */
export async function stopBlockedIndividualTx(tx,ref,current,decision,now=Date.now()){
  if(!current)return null;
  // A combined part that already reached a platform keeps its history.
  if(current.combined&&publicationEvidence(current))return null;
  const part=current.approvalLink?.part;
  if(Number.isInteger(part)&&part>=0){
    const recordRef=detect().doc(current.approvalLink.id);
    const record=(await tx.get(recordRef)).data();
    if(record&&record.renderDisposition!=='published'&&!record.publishedParts?.length){
      tx.update(recordRef,{
        [`approvals.${part}`]:FieldValue.delete(),
        [`transfers.${part}`]:FieldValue.delete(),
        approvalRevision:(record.approvalRevision||0)+1,
        currentAffairsReleasedAt:now
      });
    }
  }else if(current.combined){
    await releaseCombinedClaimsTx(tx,current);
  }
  tx.update(ref,{...stopFields(decision,now),...(current.combined?{combined:{...current.combined,released:true}}:{})});
  return decision;
}

/**
 * Stop a queued Current Affairs job that the saved mode no longer allows.
 * Re-evaluates inside the transaction so a mode switch or manual approval in
 * flight is never lost. Combined parts release their article claims too, and a
 * part that already reached a platform is never touched.
 */
export async function stopBlockedIndividual(ref,job,now=Date.now()){
  return firestore.runTransaction(async tx=>{
    const snapshot=await tx.get(ref);
    const current=snapshot.data();
    if(!current||publicationEvidence(current))return null;
    const decision=await evaluateIndividualJobTx(tx,current);
    if(!decision.block)return null;
    return stopBlockedIndividualTx(tx,ref,current,decision,now);
  });
}

/**
 * Reconcile individual Current Affairs work left behind by earlier releases.
 * Only never-published jobs are stopped and released; anything that may have
 * reached Instagram or Facebook is held for an administrator.
 */
export async function reconcileIndividualCurrentAffairs({now=Date.now(),maxDocs=1200,maxChanges=Infinity}={}){
  const settings=await currentAffairsSettings();
  const summary={mode:settings.mode,scanned:0,stopped:0,released:0,held:0};
  if(settings.mode!=='combined')return summary;
  const ig=process.env.INSTAGRAM_USER_ID;
  const rows=[];
  let last=null;
  while(rows.length<maxDocs){
    let query=queue().orderBy('createdAt','desc').limit(Math.min(300,maxDocs-rows.length));
    if(last)query=query.startAfter(last);
    const page=await query.get();
    for(const doc of page.docs)rows.push(doc);
    if(page.size<300)break;
    last=page.docs.at(-1);
  }
  const recordIds=[...new Set(rows.map(doc=>doc.get('approvalLink.id')).filter(Boolean))];
  const recordsById=new Map();
  for(let offset=0;offset<recordIds.length;offset+=100){
    const snapshots=await firestore.getAll(...recordIds.slice(offset,offset+100).map(id=>detect().doc(id)));
    for(const snapshot of snapshots)recordsById.set(snapshot.id,snapshot.data());
  }
  let attempted=0;
  for(const doc of rows){
    if(attempted>=maxChanges)break;
    const job=doc.data();
    if(!job||job.combined)continue;
    if(!job.approvalLink?.id){
      if(!sourceRecord(job,null))continue;
      summary.scanned++;
      if(publicationEvidence(job)){summary.held++;continue;}
      if(!STOPPABLE_STATES.has(job.status))continue;
      attempted++;
      if(await stopBlockedIndividual(doc.ref,job,now))summary.stopped++;
      continue;
    }
    const recordRef=detect().doc(job.approvalLink.id);
    const record=recordsById.get(recordRef.id);
    if(!record||!isCurrentAffairs(record))continue;
    summary.scanned++;
    if(publicationEvidence(job)||(!STOPPABLE_STATES.has(job.status)&&job.status!=='cancelled')){
      summary.held++;
      continue;
    }
    const part=job.approvalLink.part;
    if(job.status==='cancelled'&&!record.approvals?.[part]&&!record.transfers?.[part])continue;
    if(job.status!=='cancelled'&&/^\d{5,30}$/.test(ig||'')){
      const keys=historyKeys(job,record);
      const markers=await firestore.getAll(...keys.map(key=>history().doc(digest(`${ig}:notice:${key}`))));
      if(markers.some(marker=>marker.exists)){
        summary.held++;
        continue;
      }
    }
    attempted++;
    const result=await firestore.runTransaction(async tx=>{
      const [fresh,recordSnap,config]=await Promise.all([tx.get(doc.ref),tx.get(recordRef),tx.get(settingsRef())]);
      const current=fresh.data(),source=recordSnap.data();
      if(!current||!source||publicationEvidence(current)||!decisionFor(current,config.get('mode'),source).block)return {held:true};
      if(!STOPPABLE_STATES.has(current.status)&&current.status!=='cancelled')return {held:true};
      const changed={};
      const stopped=current.status!=='cancelled';
      let released=false;
      if(Number.isInteger(part)&&part>=0&&(source.approvals?.[part]||source.transfers?.[part])&&
        source.renderDisposition!=='published'&&!source.publishedParts?.length){
        changed[`approvals.${part}`]=FieldValue.delete();
        changed[`transfers.${part}`]=FieldValue.delete();
        changed.approvalRevision=(source.approvalRevision||0)+1;
        changed.currentAffairsReleasedAt=now;
        released=true;
      }
      if(stopped)tx.update(doc.ref,stopFields({reason:'combined-mode',message:'Stopped because Combined Current Affairs mode is on'},now));
      if(released)tx.update(recordRef,changed);
      return {released,stopped};
    });
    if(result?.held){summary.held++;continue;}
    if(result?.stopped)summary.stopped++;
    if(result?.released)summary.released++;
  }
  // Clear stale approvals on detected Current Affairs records that have no live
  // queue job, so they can join a combined batch.
  try{
    if(attempted>=maxChanges)return summary;
    const records=await detect().where('kind','==','currentaffairs').limit(300).get();
    for(const snapshot of records.docs){
      if(attempted>=maxChanges)break;
      const record=snapshot.data();
      if(!record||record.renderDisposition==='published'||record.publishedParts?.length)continue;
      if(!Object.keys(record.approvals||{}).length&&!Object.keys(record.transfers||{}).length)continue;
      const live=rows.some(row=>{
        const job=row.data();
        return job.approvalLink?.id===snapshot.id&&(job.status!=='cancelled'||publicationEvidence(job));
      });
      if(live)continue;
      attempted++;
      await firestore.runTransaction(async tx=>{
        const [current,config,linked]=await Promise.all([tx.get(snapshot.ref),tx.get(settingsRef()),tx.get(queue().where('approvalLink.id','==',snapshot.id))]);
        const fresh=current.data();
        if(config.get('mode')!=='combined'||linked.docs.some(row=>row.get('status')!=='cancelled'||publicationEvidence(row.data())))return;
        if(!fresh||fresh.renderDisposition==='published'||fresh.publishedParts?.length)return;
        const clear={};
        for(const part of Object.keys(fresh.approvals||{}))clear[`approvals.${part}`]=FieldValue.delete();
        for(const part of Object.keys(fresh.transfers||{}))clear[`transfers.${part}`]=FieldValue.delete();
        if(Object.keys(clear).length){
          clear.approvalRevision=(fresh.approvalRevision||0)+1;
          clear.currentAffairsReleasedAt=now;
          tx.update(snapshot.ref,clear);
          summary.released++;
        }
      });
    }
  }catch{/* reconciliation must never block the scheduled tick */}
  return summary;
}
