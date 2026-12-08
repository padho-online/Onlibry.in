import {FieldPath} from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';
import {firestore} from './firebase-admin.js';
import {hash} from './approval-stamp.js';
import {deletedPostRef} from './autodetect-core.js';
import {queue} from './scheduler-core.js';
import {deleteSlides} from './published-media.js';

const production=()=>process.env.VERCEL_ENV==='production';
const posts=()=>firestore.collection(production()?'instagramDetect':'instagramDetectPreview');
const assets=()=>firestore.collection(production()?'instagramAssetCleanup':'instagramAssetCleanupPreview');
const cleanup=()=>firestore.collection('instagramMediaCleanup');
const cloud=()=>process.env.VITE_CLOUDINARY_CLOUD_NAME||'djnwoi3hk';
const digest=value=>createHash('sha256').update(value).digest('hex');

function sourceKeys(record){
  const parts=Math.max(1,record.renderParts?.length||0);
  const keys=[];
  for(let i=0;i<parts;i++){
    const legacy=i===0?'blog:'+record.slug:'blog:'+record.slug+':part:'+(i+1);
    if(record.kind==='exam')keys.push(record.identity+':'+(i+1));
    else if(record.kind==='currentaffairs')keys.push('currentaffairs:'+record.identity+':'+(i+1),legacy);
    else keys.push(legacy);
  }
  return keys;
}

const publicationStates=new Set(['publishing','published','uncertain']);
const deletableJobStates=new Set(['draft','scheduled','failed','blocked','cancelled']);

export function publicationEvidence(job){
  if(!job)return false;
  if(job.mediaId||job.permalink||publicationStates.has(job.status))return true;
  return Object.values(job.platforms||{}).some(platform=>platform?.id||publicationStates.has(platform?.status));
}

function canDeleteJob(job,postId,archived){
  if(!job)return true;
  if(publicationEvidence(job))return false;
  if(!deletableJobStates.has(job.status))return false;
  if(job.status==='draft'&&!Number(job.scheduledAt))return true;
  return job.status==='cancelled'||job.status==='failed'||job.status==='blocked'||
    (archived&&job.approvalLink?.id===postId);
}

/** True when the post is cancelled, needs attention, failed or archived and unpublished. */
function deletionGate(post,jobs,now){
  if(post.status!=='detected')throw Error('Only detected posts can be deleted here');
  if(post.renderDisposition==='published'||post.publishedParts?.length)throw Error('Published posts are protected');
  if(post.combined&&post.combined.status!=='published')
    throw Error('This article is claimed by a combined Current Affairs part; cancel that part first');
  if((post.renderLeaseUntil||0)>now)throw Error('Wait for rendering to finish before deleting this post');
  if(jobs.some(job=>['processing','publishing'].includes(job.status)))
    throw Error('A queue job is active right now; wait for it to finish, then cancel and delete the post');
  const archived=post.renderDisposition==='archived';
  const statuses=jobs.map(job=>job.status);
  const failed=post.renderStatus==='failed';
  const cancellable=statuses.length>0&&statuses.every(status=>deletableJobStates.has(status));
  const cancelledOrFailed=statuses.every(status=>['failed','blocked','cancelled'].includes(status));
  if(archived&&cancellable)return true;
  if(failed&&(cancellable||!statuses.length))return true;
  if(statuses.length&&cancelledOrFailed)return true;
  if(!statuses.length&&archived)return true;
  throw Error('Only cancelled, needs-attention or failed unpublished posts can be deleted');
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
  ['instagramSchedule','urls'],['instagramSchedulePreview','urls']
];

/**
 * Media is deleted only when no other post, draft or queue job still points to
 * it. Reads the same collections the published-media cleanup trusts.
 */
async function sharedAssets(exclude,urls){
  const wanted=new Set(urls.map(assetId).filter(Boolean));
  const used=new Set();
  if(!wanted.size)return used;
  for(const [name,field] of references){
    const rows=await firestore.collection(name).select(field).get();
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
  if(!production())return;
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
    await deleteRemote(claimed.urls||[]);
    await ref.delete();
  }catch(error){
    await ref.set({nextAt:Date.now()+3600000,reason:String(error.message).slice(0,140)},{merge:true});
  }
}

/**
 * Permanently delete an unpublished post: cancels/removes its queue work,
 * approval events, recipes, overrides and exclusively owned slides, then writes
 * the suppression marker that keeps automatic discovery from re-importing it.
 * Source articles, templates, shared media, published history and settings are
 * never touched.
 */
export async function deletePendingPost(id){
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))throw Error('Invalid post');
  const ref=posts().doc(id);
  const marker=deletedPostRef(id);
  const existingMarker=(await marker.get()).exists;
  const prepared=await firestore.runTransaction(async tx=>{
    const snap=await tx.get(ref);
    const post=snap.data();
    if(!post){
      if(existingMarker)return {already:true};
      throw Error('Post not found');
    }
    const ig=process.env.INSTAGRAM_USER_ID;
    if(!/^\d{5,30}$/.test(ig||''))throw Error('Instagram account is unavailable');
    const keys=sourceKeys(post);
    const jobs=queue();
    const history=firestore.collection('instagramJobs');
    const direct=[
      ...keys.map(key=>jobs.doc(hash(ig+':'+key))),
      ...Object.values(post.transfers||{}).map(transfer=>transfer?.jobId)
        .filter(key=>typeof key==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(key)).map(key=>jobs.doc(key))
    ];
    const jobRefs=[...new Map(direct.map(job=>[job.path,job])).values()];
    const prefix='approval-event-'+id+'-';
    const [directJobs,linkedJobs,attempts,recipes,overrides,events]=await Promise.all([
      tx.getAll(...jobRefs),
      tx.get(jobs.where('approvalLink.id','==',id)),
      tx.getAll(...keys.map(key=>history.doc(hash(ig+':notice:'+key)))),
      tx.get(ref.collection('carouselRecipes')),
      tx.get(ref.collection('sourceOverride')),
      tx.get(posts().orderBy(FieldPath.documentId()).startAt(prefix).endAt(prefix+'\uf8ff').limit(450))
    ]);
    const postJobs=[...new Map([...directJobs,...linkedJobs.docs].filter(row=>row.exists)
      .map(row=>[row.ref.path,{...row.data(),refPath:row.ref.path}]))].map(([,job])=>job);
    if(attempts.some(row=>row.exists))
      throw Error('Publishing history exists for this post; reconcile the history before deleting it');
    const archived=post.renderDisposition==='archived';
    if(postJobs.some(job=>!canDeleteJob(job,id,archived)))
      throw Error(archived?'A publishing attempt or scheduled job protects this archived post':'This post has already been scheduled or attempted');
    deletionGate(post,postJobs,Date.now());
    const related=[...postJobs.map(job=>jobs.doc(job.refPath.split('/').pop())),...recipes.docs,...overrides.docs,...events.docs];
    if(events.size===450||related.length>490)throw Error('This post has too many linked records to delete in one operation');
    const urls=[...(post.renderParts||[]).flat(),...(post.carouselUndoUrls||[]),...postJobs.flatMap(job=>job.urls||[])]
      .filter(url=>typeof url==='string');
    const shared=await sharedAssets(new Set([ref.path,...postJobs.map(job=>queue().doc(job.refPath.split('/').pop()).path)]),urls);
    const owned=urls.filter(url=>{const asset=assetId(url);return asset&&!shared.has(asset);});
    if(shared.size)throw Error('Some slides are shared with another post and cannot be deleted');
    for(const row of related)tx.delete(row.ref);
    if(production())tx.delete(cleanup().doc(id));
    for(const url of owned){const asset=assetId(url);if(asset)tx.set(firestore.collection('instagramRemovedAssets').doc(digest(asset)),{postId:id,at:Date.now()});}
    tx.set(marker,{deleted:true,at:Date.now(),kind:post.kind||''});
    tx.delete(ref);
    return {deleted:true,urls:[...new Set(owned)]};
  });
  if(prepared.already)return {deleted:true};
  let media={removed:0,pending:false};
  if(prepared.urls?.length){
    try{
      media=await deleteRemote(prepared.urls);
    }catch{
      media={removed:0,pending:true};
      await assets().doc(digest(id)).set({urls:prepared.urls,postId:id,nextAt:Date.now(),createdAt:Date.now()},{merge:true}).catch(()=>{});
    }
  }
  return {deleted:true,slides:prepared.urls?.length||0,...media};
}
