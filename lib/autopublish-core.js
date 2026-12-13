import {isProductionDeployment} from './deployment-environment.js';
import {facebookBridge,jobPlatforms} from './instagram-platforms.js';
import {assertSlidesAvailable} from './instagram-media-cleanup.js';
import {firestore,auth} from './firebase-admin.js';
import {hash,version,stamp,matchesApprovalStamp} from './approval-stamp.js';
import {queue,validate} from './scheduler-core.js';
import {combinedMode,settingsRef} from './currentaffairs-mode.js';
import {individualGuardDecision,publicationEvidence} from './currentaffairs-guard.js';
import {isCurrentAffairs} from './currentaffairs-plan.js';
const prod=()=>isProductionDeployment();
const db=()=>firestore.collection(prod()?'instagramDetect':'instagramDetectPreview');
const settings=()=>db().doc('publish-settings');
const ready=r=>r?.status==='detected'&&r.renderStatus==='rendered'&&!['archived','published'].includes(r.renderDisposition)&&r.composeVersion===version(r)&&Array.isArray(r.renderParts)&&r.composeDrafts?.length===r.renderParts.length;
const source=(r,i)=>r.kind==='currentaffairs'?`currentaffairs:${r.identity}:${i+1}`:r.kind==='exam'?`${r.identity}:${i+1}`:i===0?`blog:${r.slug}`:`blog:${r.slug}:part:${i+1}`;
// Current Affairs jobs created before this release used the blog key shape.
const legacySource=(r,i)=>r.kind==='currentaffairs'?(i===0?`blog:${r.slug}`:`blog:${r.slug}:part:${i+1}`):source(r,i);
const approved=(r,i)=>ready(r)&&!r.deletionRequested&&r.approvals?.[i]?.status==='approved'&&matchesApprovalStamp(r,r.approvals[i].stamp);
function refs(record,part){
  const ig=process.env.INSTAGRAM_USER_ID;
  if(!/^\d{5,30}$/.test(ig||''))throw Error('Instagram ID missing');
  const keys=[...new Set([source(record,part),legacySource(record,part)])];
  const queueIds=keys.map(key=>hash(ig+':'+key));
  const linked=record.transfers?.[part]?.jobId;
  const jobIds=[...new Set([...(/^[a-f0-9]{64}$/.test(linked||'')?[linked]:[]),...queueIds])];
  return {
    target:queue().doc(queueIds[0]),
    jobs:jobIds.map(id=>queue().doc(id)),
    history:keys.map(key=>firestore.collection('instagramJobs').doc(hash(ig+':notice:'+key)))
  };
}
function transferStatus(record,id,part,existing,now=Date.now()){
  const history=existing.find(row=>row.exists&&row.ref.path.startsWith('instagramJobs/'));
  const job=existing.find(row=>row.exists&&!row.ref.path.startsWith('instagramJobs/'));
  if(history?.data().status==='published'||job?.data().status==='published')return 'published';
  if(history)return 'blocked';
  if(job){
    const data=job.data();
    if(retryableApprovalJob(data,record,id,part)&&approved(record,part)&&
        (record.composeDrafts[part].suggestedAt===0||record.composeDrafts[part].suggestedAt>=now+30000))return 'retryable';
    return data.status;
  }
  if(!approved(record,part))return 'stale';
  const time=record.composeDrafts[part].suggestedAt;
  return time!==0&&time<now+30000?'expired':'ready';
}
async function* recordPages(){let cursor;for(;;){let q=db().where('status','==','detected').orderBy('__name__').limit(100);if(cursor)q=q.startAfter(cursor);const s=await q.get();yield s.docs;if(s.size<100)return;cursor=s.docs.at(-1);}}
async function* records(){for await(const page of recordPages())yield* page;}
export function publishRefs(r){
  if(!ready(r))return [];
  return r.renderParts.flatMap((_,part)=>{
    if(!approved(r,part)&&!r.transfers?.[part])return [];
    const {jobs,history}=refs(r,part);
    return [...jobs,...history];
  });
}
export async function publishItems(docs,read=(...refs)=>firestore.getAll(...refs)){
  const items=[];
  for await(const doc of docs){
    const record=doc.data();
    if(!ready(record))continue;
    for(let part=0;part<record.renderParts.length;part++){
      if(!approved(record,part)&&!record.transfers?.[part])continue;
      const {jobs,history}=refs(record,part);
      const existing=await read(...jobs,...history);
      items.push({id:doc.id,part,title:record.title,kind:record.kind,currentAffairs:isCurrentAffairs(record),
        time:record.composeDrafts[part].suggestedAt,detectedAt:record.detectedAt||0,stamp:stamp(record),
        status:transferStatus(record,doc.id,part,existing),transfer:record.transfers?.[part]||null});
    }
  }
  return items;
}
async function publishingControls(){
 const cfg=(await settings().get()).data()||{};
 return {enabled:cfg.enabled===true,instagram:cfg.instagram!==false,facebook:cfg.facebook===true,
  facebookActivatedAt:cfg.facebookActivatedAt||null};
}
async function configurePublishing(body){
 if(typeof body.enabled!=='boolean')throw Error('Invalid setting');
 const current=await publishingControls();
 const facebook=typeof body.facebook==='boolean'?body.facebook:current.facebook;
 if(facebook&&!current.facebook)await facebookBridge('verify');
 return firestore.runTransaction(async tx=>{
  const ref=settings(),previous=(await tx.get(ref)).data()||{};
  if(facebook&&!current.facebook && previous.facebook===true)throw Error('Publishing settings changed; reload and try again');
  tx.set(ref,{enabled:body.enabled,...(typeof body.instagram==='boolean'?{instagram:body.instagram}:{}),
    ...(typeof body.facebook==='boolean'?{facebook,...(facebook&&previous.facebook!==true?{facebookActivatedAt:Date.now()}: {})}: {})},{merge:true});
  return true;
 });
}
export async function publishOverview(){const items=await publishItems(records());return {environment:prod()?'Production':'Preview',...await publishingControls(),items};}
const retryableApprovalJob=(job,record,id,part)=>['blocked','failed'].includes(job?.status)&&
  job.error==='Queued approval no longer valid'&&job.approvalLink?.id===id&&job.approvalLink.part===part&&
  [source(record,part),legacySource(record,part)].includes(job.sourceKey)&&!publicationEvidence(job);

export async function publishAction(body,manual=true){
  if(body.action==='check-facebook'&&manual)return facebookBridge('verify');
  if(body.action==='configure'&&manual)return configurePublishing(body);
  let {id,part}=body;
  if(!manual){
    const [controls,skipCurrent]=await Promise.all([publishingControls(),combinedMode()]);
    if(!controls.enabled)return {skipped:true};
    for await(const page of recordPages()){
      const docs=page.filter(doc=>{
        const record=doc.data();
        return ready(record)&&!(skipCurrent&&isCurrentAffairs(record))&&
          Object.values(jobPlatforms(controls,{detectedAt:record.detectedAt||0})).some(platform=>platform.status==='pending');
      });
      const references=new Map(docs.flatMap(doc=>publishRefs(doc.data())).map(ref=>[ref.path,ref]));
      const snapshots=new Map();
      const ordered=[...references.values()];
      for(let i=0;i<ordered.length;i+=100){
        for(const snapshot of await firestore.getAll(...ordered.slice(i,i+100)))snapshots.set(snapshot.ref.path,snapshot);
      }
      const next=(await publishItems(docs,(...refs)=>refs.map(ref=>snapshots.get(ref.path))))
        .find(item=>item.status==='ready');
      if(next){({id,part}=next);break;}
    }
    if(!id)return {idle:true};
  }
  if(!/^[a-f0-9]{64}$/.test(id||'')||!Number.isInteger(part)||part<0)throw Error('Invalid part');
  const ref=db().doc(id);
  const initial=(await ref.get()).data();
  if(!approved(initial,part)){
    if(!manual)return {skipped:true};
    throw Error('Approval changed. Refresh the post and approve the current draft.');
  }
  const uid=initial.approvals[part].uid;
  const user=await auth.getUser(uid);
  if(user.disabled||!(process.env.INDEXX_ADMIN_UIDS||'').split(',').map(value=>value.trim()).includes(uid))
    throw Error('Approving admin no longer authorized');
  return firestore.runTransaction(async tx=>{
    const record=(await tx.get(ref)).data();
    const owner=await tx.get(firestore.collection('users').doc(uid));
    const config=(await tx.get(settings())).data()||{};
    if(!manual&&config.enabled!==true)return {skipped:true};
    if(owner.data()?.isAdmin!==true)throw Error('Approving admin no longer authorized');
    if(!approved(record,part)||record.approvals[part].uid!==uid||(manual&&!matchesApprovalStamp(record,body.stamp))){
      if(!manual)return {skipped:true};
      throw Error('Approval changed. Refresh the post and approve the current draft.');
    }
    const {target,jobs,history}=refs(record,part);
    const existing=await tx.getAll(...jobs,...history);
    const existingJobs=existing.slice(0,jobs.length).filter(row=>row.exists);
    const queued=existingJobs[0];
    const hasHistory=existing.slice(jobs.length).some(row=>row.exists);
    const recover=manual&&!hasHistory&&existingJobs.length===1&&retryableApprovalJob(queued.data(),record,id,part);
    if(queued&&!recover){
      const job=queued.data();
      if(!['cancelled','failed','blocked','uncertain'].includes(job.status)&&job.approvalLink?.id===id&&
          job.approvalLink.part===part&&queuedApprovalMatches(record,job))
        return {id:queued.id,status:job.status,existing:true};
      if(!manual)return {skipped:true};
      throw Error('This part already has a queue job. Check Queue & activity.');
    }
    if(hasHistory){
      if(!manual)return {skipped:true};
      throw Error('This part already has publishing history.');
    }
    const guard=individualGuardDecision({mode:(await tx.get(settingsRef())).get('mode'),record});
    if(guard.block){
      if(!manual)return {skipped:true};
      throw Error(guard.message);
    }
    const draft=record.composeDrafts[part];
    const value=validate({urls:record.renderParts[part],caption:draft.caption,sourceKey:recover?queued.data().sourceKey:source(record,part),
      scheduledAt:draft.suggestedAt,status:'scheduled',immediate:draft.suggestedAt===0});
    await assertSlidesAvailable(value.urls,tx);
    const platforms=jobPlatforms(config,{manual,detectedAt:record.detectedAt||0});
    if(Object.values(platforms).every(item=>item.status==='skipped')){
      if(!manual)return {skipped:true};
      throw Error('Enable a publishing platform before transferring.');
    }
    const now=Date.now();
    const job={...value,platforms,...(!prod()?{status:'draft',nextAt:8640000000000000}:{}),
      uid,createdAt:now,updatedAt:now,attempts:0,children:[],containerId:'',phase:'create',error:'',
      approvalLink:{id,part,stamp:stamp(record),at:record.approvals[part].at},
      automaticPublishing:draft.suggestedAt===0,automaticTransfer:!manual};
    const jobRef=recover?queued.ref:target;
    if(recover)tx.set(jobRef,job);
    else tx.create(jobRef,job);
    tx.update(ref,{['transfers.'+part]:{jobId:jobRef.id,at:now,uid}});
    return {id:jobRef.id,status:job.status};
  });
}

export function queuedApprovalMatches(record,job){
  const link=job.approvalLink;
  if(!link||!approved(record,link.part)||!matchesApprovalStamp(record,link.stamp))return false;
  const {part}=link;
  const approval=record.approvals[part],draft=record.composeDrafts[part];
  return approval.at===link.at&&approval.uid===job.uid&&
    [source(record,part),legacySource(record,part)].includes(job.sourceKey)&&
    JSON.stringify(record.renderParts[part])===JSON.stringify(job.urls)&&draft.caption===job.caption&&
    draft.suggestedAt===(job.automaticPublishing?0:job.scheduledAt);
}
export async function verifyQueuedApproval(tx,job){
  if(!job.approvalLink)return;
  const record=(await tx.get(db().doc(job.approvalLink.id))).data();
  if(!prod()||!queuedApprovalMatches(record,job)){
    const error=new Error('Queued approval no longer valid');
    error.code='STALE_INSTAGRAM_APPROVAL';
    throw error;
  }
}
