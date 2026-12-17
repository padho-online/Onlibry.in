import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {DocumentReference} from 'firebase-admin/firestore';

const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
process.env.FIREBASE_PROJECT_ID='demo-onlibry';
process.env.FIREBASE_CLIENT_EMAIL='fixture@demo-onlibry.iam.gserviceaccount.com';
process.env.FIREBASE_PRIVATE_KEY=privateKey.export({type:'pkcs8',format:'pem'});
process.env.VERCEL_ENV='production';
process.env.INSTAGRAM_USER_ID='123456789';
const {firestore}=await import('./firebase-admin.js');
const {deleteCombinedPost,deletePendingPost}=await import('./instagram-post-deletion.js');
const id='a'.repeat(64);
const post=firestore.doc('instagramDetect/'+id);
const {deletedPostRef}=await import('./autodetect-core.js');
const job=firestore.doc('instagramSchedule/fixture-queue');
const digest=value=>createHash('sha256').update(value).digest('hex');
const attempt=firestore.doc('instagramJobs/'+digest('123456789:notice:blog:fixture'));
const recipe=post.collection('carouselRecipes').doc('0');
const sharedUrl='https://res.cloudinary.com/djnwoi3hk/image/upload/onlibry-instagram/shared.jpg';

function document(ref,data){
  return {ref,id:ref.id,exists:data!==undefined,data:()=>data,get:key=>key.split('.').reduce((value,part)=>value?.[part],data)};
}
function fixture(fields={},queue={status:'failed'},history={status:'failed'},shared=false){
  const record={status:'detected',kind:'blog',slug:'fixture',transfers:{0:{jobId:job.id}},...fields};
  if(shared)record.renderParts=[[sharedUrl]];
  const rows=new Map([[post.path,record],[recipe.path,{entries:[]}],[job.path,queue],[attempt.path,history]]);
  if(shared)rows.set('instagramDetect/other',{renderParts:[[sharedUrl]]});
  const removals=[];
  firestore.runTransaction=async fn=>{
    let written=false;
    const assertRead=()=>assert.equal(written,false,'Firestore reads must precede writes');
    const snapshots=(refs)=>refs.map(ref=>{
      assert.ok(ref instanceof DocumentReference);
      return document(ref,rows.get(ref.path));
    });
    return fn({
      get:async ref=>{
        assertRead();
        if(ref instanceof DocumentReference)return snapshots([ref])[0];
        const name=ref._queryOptions.collectionId;
        const parent=ref._queryOptions.parentPath.relativeName;
        const docs=[...rows].filter(([path])=>path.split('/').slice(0,-1).join('/')===[parent,name].filter(Boolean).join('/'))
          .map(([path,data])=>document(firestore.doc(path),data)).filter(row=>row.exists);
        const matching=ref._queryOptions.startAt?docs.filter(row=>row.id.startsWith('approval-event-')):
          name==='instagramDetect'?docs:docs.filter(row=>row.ref.path!==post.path);
        return {docs:matching,size:matching.length};
      },
      getAll:async (...refs)=>{assertRead();return snapshots(refs);},
      delete(ref){written=true;assert.ok(ref instanceof DocumentReference);removals.push(ref.path);rows.delete(ref.path);},
      set(ref,data){written=true;assert.ok(ref instanceof DocumentReference);rows.set(ref.path,data);},
      update(ref,data){written=true;assert.ok(ref instanceof DocumentReference);rows.set(ref.path,{...rows.get(ref.path),...data});}
    });
  };
  return {rows,removals};
}

for(const fields of [{},{composeDrafts:[{}]},{approvals:{0:{status:'approved'}}},{approvals:{0:{status:'rejected'}}},
  {renderDisposition:'archived'},{renderStatus:'failed'},{renderStatus:'rendering',renderLeaseUntil:0}]){
  const {removals,rows}=fixture(fields);
  assert.equal((await deletePendingPost(id)).deleted,true);
  assert.ok(removals.includes(job.path));
  assert.ok(removals.includes(attempt.path));
  assert.ok(removals.includes(recipe.path));
  assert.deepEqual(rows.get(deletedPostRef(id).path),{deleted:true});
  assert.equal((await deletePendingPost(id)).deleted,true);
}
for(const queue of [{status:'scheduled'},{status:'processing'},{status:'published'},
  {status:'failed',platforms:{facebook:{status:'published',id:'123456'}}}]){
  const {removals}=fixture({},queue);
  await assert.rejects(()=>deletePendingPost(id));
  assert.equal(removals.length,0);
}
{
  const {rows,removals}=fixture({renderStatus:'rendering',renderLeaseUntil:Date.now()+10000});
  assert.equal((await deletePendingPost(id)).stopping,true);
  assert.equal(rows.get(post.path).deletionRequested,true);
  assert.equal(removals.length,0);
}
{
  fixture({}, {status:'cancelled'}, {status:'uncertain'});
  await assert.rejects(()=>deletePendingPost(id),/uncertain/);
  assert.equal((await deletePendingPost(id,{reconcile:true,uid:'admin-fixture'})).reconciled,true);
  assert.equal((await deletePendingPost(id)).deleted,true);
}
{
  const queue={status:'cancelled',platforms:{facebook:{status:'published',id:'123456'},instagram:{status:'uncertain'}}};
  const {rows,removals}=fixture({},queue,{status:'uncertain'});
  await assert.rejects(()=>deletePendingPost(id,{removePublished:true,internalAny:true,uid:'admin-fixture'}),/checked Instagram and Facebook history/);
  assert.equal(rows.has(post.path),true);
  assert.equal(removals.length,0);
  assert.equal((await deletePendingPost(id,{removePublished:true,internalAny:true,confirmedUncertain:true,uid:'admin-fixture'})).deleted,true);
  assert.equal(rows.has(post.path),false);
}
{
  const queue={status:'failed',platforms:{facebook:{status:'published',id:'123456'},instagram:{status:'publishing'}}};
  const {removals}=fixture({},queue,{status:'failed'});
  await assert.rejects(()=>deletePendingPost(id,{removePublished:true,internalAny:true,confirmedUncertain:true,uid:'admin-fixture'}),/active/);
  assert.equal(removals.length,0);
}
{
  const {removals}=fixture({}, {status:'draft'},undefined,true);
  assert.equal((await deletePendingPost(id)).slides,0);
  assert.ok(!removals.includes('instagramDetect/other'));
}
{
  const combinedId='b'.repeat(64);
  const path='instagramSchedule/'+combinedId;
  const marker='instagramDetect/combined-deleted-'+combinedId;
  const sourceKey='fixture-combined-part';
  const combined={batch:'2026-12-14',part:1,total:1,articleIds:[id]};
  const {rows}=fixture({combined:{sourceKey}});
  rows.set(path,{combined,sourceKey,status:'processing',platforms:{facebook:{status:'publishing'}}});
  await assert.rejects(()=>deleteCombinedPost(combinedId,'admin-fixture'),/active or uncertain/);
  assert.ok(rows.has(path));
  rows.set(path,{combined,sourceKey,status:'published',mediaId:'123456'});
  assert.equal((await deleteCombinedPost(combinedId,'admin-fixture')).deleted,true);
  assert.equal(rows.has(path),false);
  assert.equal(rows.get(post.path).combinedSuppressed,true);
  assert.deepEqual(rows.get(marker),{combinedDeletedBatch:'2026-12-14',combinedDeletedPart:1});
  assert.equal((await deleteCombinedPost(combinedId,'admin-fixture')).deleted,true);
}
{
  const {plannedCombinedParts}=await import('./currentaffairs-mode.js');
  const {combinedDashboardPost}=await import('./dashboard-post.js');
  const settings={mode:'combined',plan:{batch:'2026-12-14',nextPart:0,parts:1,capacity:8,articles:[{id}]}};
  const [part]=plannedCombinedParts(settings);
  assert.equal(combinedDashboardPost(part).status,'render');
  const {rows}=fixture();
  rows.set('instagramDetect/currentaffairs-settings',{...settings,tickLeaseUntil:Date.now()+1000});
  await assert.rejects(()=>deleteCombinedPost(part.id,'admin-fixture'),/Batch rendering is active/);
  rows.set('instagramDetect/currentaffairs-settings',settings);
  assert.equal((await deleteCombinedPost(part.id,'admin-fixture')).deleted,true);
  assert.equal(rows.get(post.path).combinedSuppressed,true);
}
console.log('Firestore deletion reference, publication and shared media safety fixtures passed');
