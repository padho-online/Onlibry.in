import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {hash,stamp,version,matchesApprovalStamp} from './approval-stamp.js';

const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
Object.assign(process.env,{
  FIREBASE_PROJECT_ID:'demo-onlibry',FIREBASE_CLIENT_EMAIL:'fixture@demo-onlibry.iam.gserviceaccount.com',
  FIREBASE_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'}),
  ONLIBRY_DEPLOYMENT_ENV:'production',INDEXX_ADMIN_UIDS:'fixture-admin',INSTAGRAM_USER_ID:'123456',
  INSTAGRAM_ACCESS_TOKEN:'fixture-only'
});
const {firestore,auth}=await import('./firebase-admin.js');
const {approvalAction}=await import('./approval-core.js');
const {autoApproveTick}=await import('./autoapproval-core.js');
const {publishAction,publishItems,queuedApprovalMatches,verifyQueuedApproval}=await import('./autopublish-core.js');
const {resetModeCache}=await import('./currentaffairs-mode.js');
const {evaluateIndividualJobTx}=await import('./currentaffairs-guard.js');
const {tick}=await import('./scheduler-core.js');

const uid='fixture-admin';
const documents=new Map();
const snapshot=ref=>{
  const data=documents.get(ref.path);
  return {ref,id:ref.id,exists:data!==undefined,data:()=>structuredClone(data),get:key=>data?.[key]};
};
const ref=path=>({path,id:path.split('/').at(-1),get:async()=>snapshot(ref(path))});
firestore.collection=name=>{
  let filter=()=>true;
  const collection={
    doc:id=>ref(name+'/'+id),orderBy:()=>collection,limit:()=>collection,
    where:(field,operator,value)=>{
      filter=record=>operator==='=='?record[field]===value:record[field]<=value;
      return collection;
    },
    get:async()=>{
      const docs=[...documents.keys()].filter(path=>path.startsWith(name+'/')&&filter(documents.get(path)))
        .map(path=>snapshot(ref(path)));
      return {docs,size:docs.length,empty:!docs.length};
    }
  };
  return collection;
};
firestore.getAll=async(...refs)=>refs.map(snapshot);
const tx={
  get:async ref=>snapshot(ref),
  getAll:firestore.getAll,
  create(ref,data){assert.ok(!documents.has(ref.path));documents.set(ref.path,structuredClone(data));},
  set(ref,data){documents.set(ref.path,structuredClone(data));},
  update(ref,fields){
    const record=documents.get(ref.path);
    for(const [path,value] of Object.entries(fields)){
      const parts=path.split('.');
      const key=parts.pop();
      const parent=parts.reduce((map,part)=>(map[part]??={}),record);
      parent[key]=structuredClone(value);
    }
  }
};
firestore.runTransaction=run=>run(tx);
firestore.batch=()=>({
  set:tx.set,update:tx.update,commit:async()=>{}
});
auth.getUser=async requested=>{assert.equal(requested,uid);return {uid,disabled:false};};

async function publishFixture(jobPath){
  tx.update(ref(jobPath),{phase:'publish',containerId:'111222',nextAt:Date.now()});
  const original=globalThis.fetch;
  let calls=0;
  globalThis.fetch=async url=>{
    assert.equal(String(url),'https://graph.facebook.com/123456/media_publish');
    calls++;
    return Response.json({id:'987654'});
  };
  try{
    assert.deepEqual(await tick(),{processed:ref(jobPath).id});
    assert.equal(documents.get(jobPath).status,'published');
    assert.equal(calls,1);
    assert.deepEqual(await tick(),{idle:true});
  }finally{
    globalThis.fetch=original;
  }
}

function fixture(kind,mode='individual'){
  documents.clear();
  resetModeCache();
  const id=hash(kind);
  const record={
    kind,status:'detected',renderStatus:'rendered',renderedAt:123,identity:kind+'-123',
    slug:kind+'-fixture',title:kind+' title',
    renderParts:[['https://res.cloudinary.com/fixture/slides/sample.jpg']],
    composeRevision:1,composeDrafts:[{suggestedAt:0,caption:'Caption'}]
  };
  record.composeVersion=version(record);
  const path='instagramDetect/'+id;
  documents.set(path,record);
  documents.set('users/'+uid,{isAdmin:true});
  documents.set('instagramDetect/currentaffairs-settings',{mode});
  documents.set('instagramDetect/publish-settings',{enabled:true,instagram:true});
  documents.set('instagramDetect/autoapproval-settings',{enabled:true,uid});
  return {id,path,record};
}

for(const kind of ['exam','blog','currentaffairs']){
  const {id,path,record}=fixture(kind);
  const legacy=hash(JSON.stringify([version(record),1,[{caption:'Caption',suggestedAt:0}]]));
  const manual={action:'transfer',id,part:0,stamp:legacy};
  assert.ok(matchesApprovalStamp(record,legacy));
  await approvalAction({action:'approve',items:[{id,part:0,stamp:legacy,revision:0}]},uid);
  const result=await publishAction(manual);
  const jobPath='instagramSchedule/'+result.id;
  const job=documents.get(jobPath);
  assert.equal(job.approvalLink.stamp,stamp(record));
  await verifyQueuedApproval(tx,job);
  assert.equal((await publishAction(manual)).existing,true);
  assert.equal([...documents.keys()].filter(path=>path.startsWith('instagramSchedule/')).length,1);
  const invalid={...job,caption:'Edited after approval'};
  await assert.rejects(verifyQueuedApproval(tx,invalid),{code:'STALE_INSTAGRAM_APPROVAL'});
  documents.set(jobPath,invalid);
  assert.deepEqual(await tick(),{blocked:'stale-approval'});
  assert.equal(documents.get(jobPath).status,'blocked');
  assert.equal((await publishItems([snapshot(ref(path))]))[0].status,'retryable');
  assert.equal((await publishAction(manual)).id,result.id);
  const retried=documents.get(jobPath);
  assert.equal(retried.status,'scheduled');
  await verifyQueuedApproval(tx,retried);
  documents.set(jobPath,{...job,status:'failed',error:'Queued approval no longer valid',mediaId:'existing-publication'});
  await assert.rejects(publishAction(manual),/already has a queue job/);

  const automatic=fixture(kind);
  await autoApproveTick();
  const transferred=await publishAction({action:'transfer'},false);
  const automaticJob=documents.get('instagramSchedule/'+transferred.id);
  assert.equal(automaticJob.approvalLink.id,automatic.id);
  assert.equal(automaticJob.automaticTransfer,true);
  await verifyQueuedApproval(tx,automaticJob);
  await publishFixture('instagramSchedule/'+transferred.id);
}

const {id,record}=fixture('currentaffairs','combined');
const legacy=hash(JSON.stringify([version(record),1,[{caption:'Caption',suggestedAt:0}]]));
record.approvals={0:{status:'approved',stamp:legacy,at:2,uid}};
const oldJob={uid,sourceKey:'blog:'+record.slug,urls:record.renderParts[0],caption:'Caption',automaticPublishing:true,
  approvalLink:{id,part:0,stamp:legacy,at:2}};
assert.ok(queuedApprovalMatches(record,oldJob));
await assert.rejects(publishAction({action:'transfer',id,part:0,stamp:legacy}),/Combined Current Affairs mode/);
const combined={combined:{batch:'2026-12-12',part:1}};
await verifyQueuedApproval(tx,combined);
assert.equal((await evaluateIndividualJobTx(tx,combined)).allow,true);
documents.set('instagramDetect/currentaffairs-settings',{mode:'individual'});
assert.equal((await evaluateIndividualJobTx(tx,combined)).block,true);

console.log('Manual and automatic approval, transfer, retry and queue verification passed for notices, blogs and individual Current Affairs; combined mode guards passed');
