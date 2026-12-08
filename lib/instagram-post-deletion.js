import {FieldPath} from 'firebase-admin/firestore';
import {firestore} from './firebase-admin.js';
import {hash} from './approval-stamp.js';
import {deletedPostRef} from './autodetect-core.js';
import {queue} from './scheduler-core.js';

const production=()=>process.env.VERCEL_ENV==='production';
const posts=()=>firestore.collection(production()?'instagramDetect':'instagramDetectPreview');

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

const cancellableArchivedStates=new Set(['draft','scheduled','processing','failed','blocked','cancelled']);
const publicationStates=new Set(['publishing','published','uncertain']);

function canDeleteJob(job,postId,archived){
  const status=job.get('status');
  const platforms=job.get('platforms')||{};
  if(job.get('mediaId')||job.get('permalink')||publicationStates.has(status)||
      Object.values(platforms).some(platform=>platform?.id||publicationStates.has(platform?.status)))return false;
  if(status==='draft'&&!Number(job.get('scheduledAt')))return true;
  return archived&&job.get('approvalLink.id')===postId&&cancellableArchivedStates.has(status);
}

export async function deletePendingPost(id){
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))throw Error('Invalid post');
  const ref=posts().doc(id);
  const marker=deletedPostRef(id);
  return firestore.runTransaction(async tx=>{
    const snap=await tx.get(ref);
    const post=snap.data();
    if(!post){
      if((await tx.get(marker)).exists)return {deleted:true};
      throw Error('Post not found');
    }
    if(post.status!=='detected'||post.renderDisposition==='published'||post.publishedParts?.length)
      throw Error('Published posts are protected');
    if((post.renderLeaseUntil||0)>Date.now())throw Error('Wait for rendering to finish before deleting this post');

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
    const postJobs=[...new Map([...directJobs,...linkedJobs.docs].filter(row=>row.exists).map(row=>[row.ref.path,row])).values()];
    const archived=post.renderDisposition==='archived';
    if(attempts.some(row=>row.exists)||postJobs.some(row=>!canDeleteJob(row,id,archived)))
      throw Error(archived?'A publishing attempt or independent scheduled job protects this archived post':'This post has already been scheduled or attempted');
    const related=[...postJobs,...recipes.docs,...overrides.docs,...events.docs];
    if(events.size===450||related.length>490)throw Error('This post has too many linked records to delete in one operation');

    for(const row of related)tx.delete(row.ref);
    if(production())tx.delete(firestore.collection('instagramMediaCleanup').doc(id));
    tx.set(marker,{deleted:true});
    tx.delete(ref);
    return {deleted:true};
  });
}
