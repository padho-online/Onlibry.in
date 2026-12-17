import {isProductionDeployment} from './deployment-environment.js';
import {FieldPath,FieldValue} from './firestore-fields.js';
import {createHash} from 'node:crypto';
import {firestore} from './firebase-admin.js';
import {hash} from './approval-stamp.js';
import {deletedPostRef} from './autodetect-core.js';
import {queue} from './scheduler-core.js';
import {settingsRef,plannedCombinedParts} from './currentaffairs-mode.js';
import {deleteSlides} from './published-media.js';

const production=()=>isProductionDeployment();
const posts=()=>firestore.collection(production()?'instagramDetect':'instagramDetectPreview');
const assets=()=>firestore.collection(production()?'instagramAssetCleanup':'instagramAssetCleanupPreview');
const cleanup=()=>firestore.collection('instagramMediaCleanup');
const cloud=()=>process.env.VITE_CLOUDINARY_CLOUD_NAME||'djnwoi3hk';
const digest=value=>createHash('sha256').update(value).digest('hex');

function sourceKeys(record){
  const parts=Math.max(1,record.renderParts?.length||0,record.publishedParts?.length||0);
  const keys=[];
  for(let i=0;i<parts;i++){
    const legacy=i===0?'blog:'+record.slug:'blog:'+record.slug+':part:'+(i+1);
    if(record.kind==='exam')keys.push(record.identity+':'+(i+1));
    else if(record.kind==='currentaffairs')keys.push('currentaffairs:'+record.identity+':'+(i+1),legacy);
    else keys.push(legacy);
  }
  return keys;
}

const publicationStates=new Set(['processing','publishing','published','uncertain','partially-published']);
const operationalHistory=new Set(['failed','blocked','cancelled','approved','rejected','scheduled','draft','retry','reconciled-unpublished']);
const deletableJobStates=new Set(['draft','failed','blocked','cancelled','expired','stale','rejected']);

export function publicationEvidence(job){
  if(!job)return false;
  if(job.mediaId||job.permalink||publicationStates.has(job.status))return true;
  return Object.values(job.platforms||{}).some(platform=>platform?.id||publicationStates.has(platform?.status));
}

function confirmedPublication(record){
  return Boolean(record?.mediaId||record?.permalink||['published','partially-published'].includes(record?.status)||
    Object.values(record?.platforms||{}).some(platform=>platform?.id||platform?.permalink||platform?.status==='published'));
}

function deletionGate(post,jobs){
  if(post.status!=='detected')throw Error('Post not found');
  if(post.renderDisposition==='published'||post.publishedParts?.length||post.combined?.status==='published'||jobs.some(confirmedPublication))
    throw Error('Published and partially published posts are protected');
  if(post.combined)
    throw Error('This article is claimed by a combined Current Affairs part. Cancel that part first.');
  if(jobs.some(job=>['scheduled','processing','publishing'].includes(job.status)||
    (job.status==='draft'&&Number(job.scheduledAt)>0)))
    throw Error('Cancel scheduled jobs and wait for active publishing to finish before deleting');
  if(jobs.some(job=>!deletableJobStates.has(job.status)&&job.status!=='uncertain'))
    throw Error('Unrecognized queue state. Resolve it in SchedulerX before deleting.');
}

function cleanedPublications(post,jobRows){
  const parts=post.publishedParts;
  if(post.status!=='detected'||post.renderDisposition!=='published'||!post.mediaCleanupAt||post.combined||
    !Array.isArray(parts)||!parts.length||jobRows.length!==parts.length)
    throw Error('This post still needs publication or media reconciliation');
  return parts.map((part,index)=>{
    const matches=jobRows.filter(row=>row.get('approvalLink.part')===index);
    const job=matches[0]?.data();
    const instagram=part.mediaId||null;
    const instagramState=job?.platforms?.instagram;
    const facebook=job?.platforms?.facebook;
    const facebookId=facebook?.status==='published'?facebook.id:null;
    if(part.part!==index||matches.length!==1||job.status!=='published'||!job.mediaCleanupAt||
      job.urls?.length||(job.mediaId||null)!==instagram||(!instagram&&!facebookId)||
      (instagram&&!/^\d{5,30}$/.test(instagram))||
      (instagramState&&(instagram?instagramState.status!=='published'||instagramState.id!==instagram:instagramState.status!=='skipped'))||
      (facebook&&!['published','skipped'].includes(facebook.status))||
      (facebookId&&(!/^\d{5,30}(?:_\d{5,30})?$/.test(facebookId)||part.facebookUrl!=='https://www.facebook.com/'+facebookId)))
      throw Error('A published part has incomplete evidence or active dependencies');
    return {part:index,instagram,facebook:facebookId};
  });
}

function assetId(url){
  try{
    const value=new URL(url);
    if(value.hostname!=='res.cloudinary.com'||value.pathname.split('/')[1]!==cloud())return null;
    const match=decodeURIComponent(value.pathname).match(/\/(onlibry-instagram\/[\w-]+)(?:\.\w+)?$/);
    return match?.[1]||null;
  }catch{return null;}
}

const references=[
  ['instagramDetect','renderParts'],['instagramDetectPreview','renderParts'],
  ['instagramDetect','carouselUndoUrls'],['instagramDetectPreview','carouselUndoUrls'],
  ['instagramSchedule','urls'],['instagramSchedulePreview','urls'],
  ['instagramAssetCleanup','urls'],['instagramAssetCleanupPreview','urls']
];

/**
 * Media is deleted only when no other post, draft or queue job still points to
 * it. Reads the same collections the published-media cleanup trusts.
 */
async function sharedAssets(exclude,urls,tx){
  const wanted=new Set(urls.map(assetId).filter(Boolean));
  const used=new Set();
  if(!wanted.size)return used;
  for(const [name,field] of references){
    const query=firestore.collection(name).select(field);
    const rows=await (tx?tx.get(query):query.get());
    for(const row of rows.docs){
      if(exclude.has(row.ref.path))continue;
      for(const url of (row.get(field)||[]).flat()){
        const id=assetId(url);
        if(id&&wanted.has(id))used.add(id);
      }
    }
  }
  return used;
}

async function deleteRemote(urls){
  const unique=[...new Set(urls.filter(Boolean))];
  if(!unique.length)return {removed:0,pending:false};
  for(let i=0;i<unique.length;i+=10)await deleteSlides(unique.slice(i,i+10),'check');
  let removed=0;
  for(let i=0;i<unique.length;i+=10)removed+=(await deleteSlides(unique.slice(i,i+10))).found||0;
  return {removed,pending:false};
}

/** Worker-side retry for slides whose post record is already gone. */
export async function cleanupDeletedAssets(){
  const due=await assets().where('nextAt','<=',Date.now()).orderBy('nextAt').limit(1).get();
  if(due.empty)return;
  const ref=due.docs[0].ref;
  const claimed=await firestore.runTransaction(async tx=>{
    const row=await tx.get(ref);
    if(!row.exists||row.get('nextAt')>Date.now())return null;
    tx.update(ref,{nextAt:Date.now()+3600000});
    return row.data();
  });
  if(!claimed)return;
  try{
    const urls=claimed.urls||[];
    const shared=await sharedAssets(new Set([ref.path]),urls);
    await deleteRemote(urls.filter(url=>!shared.has(assetId(url))));
    await ref.delete();
  }catch(error){
    await ref.set({nextAt:Date.now()+3600000,reason:String(error.message).slice(0,140)},{merge:true});
  }
}

async function finishDeletion(prepared,cleanupId){
  if(prepared.already)return {deleted:true};
  if(!prepared.deleted)return prepared;
  const urls=prepared.urls||[];
  let media={removed:0,pending:false};
  if(urls.length){
    try{
      media=await deleteRemote(urls);
      await assets().doc(digest(cleanupId)).delete();
    }catch{
      media={removed:0,pending:true};
    }
  }
  return {deleted:true,slides:urls.length,...media};
}

export async function deleteCombinedPost(id,uid,confirmedUncertain=false){
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)||!uid)throw Error('Invalid combined post');
  const ref=queue().doc(id);
  const marker=posts().doc('combined-deleted-'+id);
  const prepared=await firestore.runTransaction(async tx=>{
    const [snapshot,deleted]=await tx.getAll(ref,marker);
    if(deleted.exists)return {already:true};
    const settings=snapshot.exists?null:(await tx.get(settingsRef())).data();
    const job=snapshot.exists?snapshot.data():settings&&plannedCombinedParts(settings).find(part=>part.id===id);
    if(!job?.combined)throw Error('Combined post not found');
    const now=Date.now();
    if(job.planned&&settings.tickLeaseUntil>now)throw Error('Batch rendering is active. Try again when the current step finishes.');
    const platformStates=Object.values(job.platforms||{}).map(platform=>platform?.status);
    if(job.status==='publishing'||platformStates.includes('publishing'))
      throw Error('Publication is active or uncertain. Wait for the current step before deleting.');
    if((job.status==='uncertain'||platformStates.includes('uncertain'))&&!confirmedUncertain)
      throw Error('Confirm that you checked Instagram and Facebook history before deleting this uncertain record.');
    if(job.status==='processing'&&job.nextAt>now)throw Error('Publishing is active. Try again when the current step finishes.');
    const members=(job.combined.articleIds||[]).map(articleId=>posts().doc(articleId));
    const [articles,history]=await Promise.all([members.length?tx.getAll(...members):[],
      production()?tx.get(firestore.collection('instagramJobs').where('jobId','==',id)):{docs:[]}]);
    if(history.docs.some(row=>row.get('status')==='publishing'&&
      now-(row.get('updatedAt')||row.get('createdAt')||now)<120000))
      throw Error('Publication history is still active. Wait for the current step before deleting.');
    if(!confirmedUncertain&&history.docs.some(row=>['publishing','uncertain'].includes(row.get('status'))))
      throw Error('Confirm that you checked Instagram and Facebook history before deleting this uncertain record.');
    const urls=job.urls||[];
    const shared=await sharedAssets(new Set([ref.path]),urls,tx);
    const owned=[...new Map(urls.map(url=>[assetId(url),url]).filter(([key])=>key&&!shared.has(key))).values()];
    for(const article of articles){
      const claim=article.get('combined');
      const released=!claim&&job.combined.released===true&&!Object.keys(article.get('transfers')||{}).length&&
        article.get('renderDisposition')!=='published';
      if(article.exists&&(claim?.sourceKey===job.sourceKey||released||(job.planned&&!claim))){
        tx.update(article.ref,{combined:FieldValue.delete(),combinedSuppressed:true,
          renderDisposition:article.get('renderDisposition')==='published'?'published':'archived',
          publishedMediaId:FieldValue.delete(),publishedPermalink:FieldValue.delete()});
      }
    }
    for(const attempt of history.docs)tx.delete(attempt.ref);
    for(const url of owned)tx.set(firestore.collection('instagramRemovedAssets').doc(digest(assetId(url))),{at:now});
    if(owned.length)tx.set(assets().doc(digest(marker.id)),{urls:owned,nextAt:now+3600000});
    tx.set(marker,{combinedDeletedBatch:job.combined.batch,combinedDeletedPart:job.combined.part});
    tx.delete(ref);
    return {deleted:true,urls:owned};
  });
  return finishDeletion(prepared,marker.id);
}

/**
 * Permanently delete an unpublished post: cancels/removes its queue work,
 * approval events, recipes, overrides and exclusively owned slides, then writes
 * the suppression marker that keeps automatic discovery from re-importing it.
 * Source articles, templates, shared media, published history and settings are
 * never touched.
 */
export async function deletePendingPost(id,{reconcile=false,removePublished=false,internalAny=false,confirmedUncertain=false,uid}={}){
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))throw Error('Invalid post');
  if((removePublished||internalAny)&&(!uid||reconcile||(!production()&&!internalAny)))throw Error('Record deletion requires an administrator');
  const ref=posts().doc(id);
  const marker=deletedPostRef(id);

  const prepared=await firestore.runTransaction(async tx=>{
    const snap=await tx.get(ref);
    const post=snap.data();
    if(!post){
      if((await tx.get(marker)).exists)return {already:true};
      throw Error('Post not found');
    }
    const ig=process.env.INSTAGRAM_USER_ID;
    if(!/^\d{5,30}$/.test(ig||''))throw Error('Instagram account is unavailable');
    const keys=sourceKeys(post);
    const jobs=queue();
    const history=firestore.collection('instagramJobs');
    const direct=keys.map(key=>jobs.doc(hash(ig+':'+key)));
    for(const transfer of Object.values(post.transfers||{})){
      if(typeof transfer?.jobId==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(transfer.jobId))direct.push(jobs.doc(transfer.jobId));
    }
    const distinct=refs=>[...new Map(refs.map(item=>[item.path,item])).values()];
    const jobRefs=distinct(direct);
    const prefix='approval-event-'+id+'-';
    const [directJobs,linkedJobs,sourceJobs,recipes,overrides,events]=await Promise.all([
      jobRefs.length?tx.getAll(...jobRefs):[],
      tx.get(jobs.where('approvalLink.id','==',id)),
      Promise.all(keys.map(key=>tx.get(jobs.where('sourceKey','==',key)))),
      tx.get(ref.collection('carouselRecipes')),
      tx.get(ref.collection('sourceOverride')),
      tx.get(posts().orderBy(FieldPath.documentId()).startAt(prefix).endAt(prefix+'\uf8ff').limit(450))
    ]);
    const jobRows=[...new Map([...directJobs,...linkedJobs.docs,...sourceJobs.flatMap(result=>result.docs)]
      .filter(row=>row.exists&&(!row.get('approvalLink.id')||row.get('approvalLink.id')===id)).map(row=>[row.ref.path,row])).values()];
    const postJobs=jobRows.map(row=>row.data());
    const historyRefs=distinct([
      ...keys.map(key=>history.doc(hash(ig+':notice:'+key))),
      ...jobRows.map(row=>history.doc(hash(row.get('sourceKey')?ig+':notice:'+row.get('sourceKey'):ig+':scheduled:'+row.id)))
    ]);
    const [attemptsByKey,attemptsByJob]=await Promise.all([
      historyRefs.length?tx.getAll(...historyRefs):[],
      Promise.all(jobRows.map(row=>tx.get(history.where('jobId','==',row.id))))
    ]);
    const unrelated=new Set([...directJobs,...sourceJobs.flatMap(result=>result.docs)]
      .filter(row=>row.exists&&row.get('approvalLink.id')&&row.get('approvalLink.id')!==id).map(row=>row.id));
    const attempts=[...new Map([...attemptsByKey,...attemptsByJob.flatMap(result=>result.docs)]
      .filter(row=>row.exists&&!unrelated.has(row.get('jobId'))).map(row=>[row.ref.path,row])).values()];
    const attemptRows=attempts.map(row=>row.data());
    if(internalAny){
      if(post.status!=='detected'||post.combined)throw Error('Cancel the combined Current Affairs part first');
      if([...postJobs,...attemptRows].some(row=>row.status==='publishing'||
        (row.status==='processing'&&Number(row.nextAt)>Date.now())||Object.values(row.platforms||{}).some(p=>p?.status==='publishing')))throw Error('Publication is active. Wait for the current step before deleting.');
      if(!confirmedUncertain&&[...postJobs,...attemptRows].some(row=>row.status==='uncertain'||
        Object.values(row.platforms||{}).some(p=>p?.status==='uncertain')))throw Error('Confirm that you checked Instagram and Facebook history before deleting this uncertain record.');
    }
    const publications=removePublished&&!internalAny?cleanedPublications(post,jobRows):null;
    if(publications?.some(part=>part.instagram&&!attempts.some(row=>row.get('status')==='published'&&
      row.get('mediaId')===part.instagram&&jobRows.some(job=>job.id===row.get('jobId')&&job.get('approvalLink.part')===part.part))))
      throw Error('Confirmed Instagram publication history is missing');
    if(!publications&&!internalAny){
      deletionGate(post,postJobs);
      if(attemptRows.some(confirmedPublication))throw Error('Confirmed publication history protects this post');
    }
    const now=Date.now();
    const uncertainJobs=publications||internalAny?[]:jobRows.filter(row=>publicationEvidence(row.data()));
    const uncertainAttempts=internalAny?[]:attempts.filter(row=>!(publications&&confirmedPublication(row.data())&&row.get('status')==='published')&&
      (publicationEvidence(row.data())||!operationalHistory.has(row.get('status'))));
    if(reconcile){
      if(!production()||!uid)throw Error('Reconciliation is available only in production');
      if([...uncertainJobs,...uncertainAttempts].some(row=>(row.get('status')==='publishing'&&now-(row.get('updatedAt')||row.get('createdAt')||now)<120000)||
        Object.values(row.get('platforms')||{}).some(platform=>platform?.status==='publishing')))
        throw Error('Wait for the active publication attempt to finish');
      const attestation={uid,at:now};
      for(const row of uncertainAttempts)tx.update(row.ref,{status:'reconciled-unpublished',reconciliation:attestation,platforms:{}});
      for(const row of uncertainJobs){
        const platforms=Object.fromEntries(Object.entries(row.get('platforms')||{}).map(([key,value])=>
          [key,{...value,status:'cancelled'}]));
        tx.update(row.ref,{status:'cancelled',nextAt:8640000000000000,platforms,reconciliation:attestation});
      }
      return {reconciled:true};
    }
    if(uncertainAttempts.length||uncertainJobs.length)
      throw Error('Publication outcome is uncertain. Inspect Instagram and Facebook, then use Reconcile unpublished in the post details.');
    if((post.renderLeaseUntil||0)>now){
      tx.update(ref,{deletionRequested:true});
      return {stopping:true};
    }
    const related=distinct([...jobRows,...recipes.docs,...overrides.docs,...events.docs,
      ...(production()?attempts.filter(row=>!(publications&&publicationEvidence(row.data()))):[])].map(row=>row.ref));
    const urls=[...(post.renderParts||[]).flat(),...(post.carouselUndoUrls||[]),...(post.abortedRenderUrls||[]),
      ...recipes.docs.flatMap(row=>(row.get('entries')||[]).map(entry=>entry?.url)),
      ...postJobs.flatMap(job=>job.urls||[])].filter(url=>typeof url==='string');
    const shared=await sharedAssets(new Set([ref.path,...jobRows.map(row=>row.ref.path)]),urls,tx);
    const owned=[...new Map(urls.map(url=>[assetId(url),url]).filter(([id])=>id&&!shared.has(id))).values()];
    if(events.size===450||related.length+owned.length>495)throw Error('This post has too many linked records to delete in one operation');
    for(const document of related)tx.delete(document);
    if(production())tx.delete(cleanup().doc(id));
    for(const url of owned)tx.set(firestore.collection('instagramRemovedAssets').doc(digest(assetId(url))),{at:now});
    if(owned.length)tx.set(assets().doc(digest(id)),{urls:owned,nextAt:now+3600000});
    tx.set(marker,publications?{deleted:true,publications}:{deleted:true});
    tx.delete(ref);
    return {deleted:true,urls:owned};
  });
  return finishDeletion(prepared,id);
}
