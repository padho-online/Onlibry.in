import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from './worker.js';

const demoProject = 'demo-onlibry-phase2';
assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d+$/, 'Run against the loopback Firestore emulator');
const {privateKey} = generateKeyPairSync('rsa', {
  modulusLength:2048, privateKeyEncoding:{type:'pkcs8',format:'pem'}, publicKeyEncoding:{type:'spki',format:'pem'},
});
const suffix=randomUUID().replaceAll('-','');
const uid='phase1-fixture-'+suffix, orderId='order_'+suffix, paymentId='pay_'+suffix;
Object.assign(process.env,{ONLIBRY_FRESH_COMMERCIAL:'true',ONLIBRY_PUBLIC_CHECKOUT_PAUSED:'true',
  FIREBASE_PROJECT_ID:demoProject,FIREBASE_CLIENT_EMAIL:'fixture@'+demoProject+'.iam.gserviceaccount.com',
  FIREBASE_PRIVATE_KEY:privateKey,ONLIBRY_FIRESTORE_REST:'false',
  SUBSCRIPTION_WORKER_URL:'https://subscription-fixture.invalid',
  SUBSCRIPTION_GATEWAY_SECRET:'fixture-gateway',RAZORPAY_KEY_ID:'fixture',RAZORPAY_KEY_SECRET:'fixture-secret'});
const {auth,firestore}=await import('../lib/firebase-admin.js');
const {paymentCollections,razorpaySignature}=await import('../lib/payment-rules.js');
const {default:payments,settleOrderPayment}=await import('../lib/payment-core.js');
const {default:access}=await import('../lib/subscriptionx-core.js');
assert.equal(paymentCollections.intents,'commercialPaymentIntents');
const refs=[firestore.collection(paymentCollections.intents).doc(orderId),
  firestore.collection(paymentCollections.grants).doc(paymentId),firestore.collection(paymentCollections.purchases).doc(paymentId)];
const intent={commercialSchema:1,uid,orderId,kind:'items',status:'created',amountInr:3,amountPaise:300,currency:'INR',
  items:[{type:'file',id:suffix,price:3}],entitlementExpiresAt:Date.now()+180000};
const charge={id:paymentId,order_id:orderId,amount:300,currency:'INR',status:'captured'};
const signature=razorpaySignature(orderId,paymentId,process.env.RAZORPAY_KEY_SECRET);
const sql=new DatabaseSync(':memory:');
const migrations=new URL('./migrations/',import.meta.url);
for (const file of readdirSync(migrations).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort()) {
  sql.exec(readFileSync(new URL(file,migrations),'utf8'));
}
const DB={prepare(query) {
  const stmt=sql.prepare(query);
  return {bind:(...params)=>({
    first:async()=>stmt.get(...params) || null,
    all:async()=>({results:stmt.all(...params)}),
    run:async()=>({meta:stmt.run(...params)}),
  })};
}};
auth.verifyIdToken=async (token,checkRevoked)=>{
  assert.equal(checkRevoked,true);
  if (!['owner','other'].includes(token)) throw Error('Invalid fixture token');
  return {uid:token==='owner'?uid:uid+'other'};
};
globalThis.fetch=async (url,init)=>{
  const target=new URL(url);
  if(target.origin==='https://api.razorpay.com'){
    assert.equal(target.pathname,'/v1/payments/'+paymentId);
    assert.ok(!init.method || init.method==='GET');
    return Response.json(charge);
  }
  assert.equal(target.origin,process.env.SUBSCRIPTION_WORKER_URL);
  const action=target.searchParams.get('action');
  if (action==='internal_algorithm_verified_activity') return Response.json({success:true});
  assert.equal(action,'evaluate_access');
  return worker.fetch(new Request(target,init), {
    DB,COMMERCIAL_GENERATION:'fresh-1',SUBSCRIPTION_GATEWAY_SECRET:'fixture-gateway',
  });
};
async function invoke(handler,token,body) {
  let status=200,data;
  const response={setHeader(){},status(n){status=n;return this},json(v){data=v;return this}};
  await handler({method:'POST',query:{},headers:{authorization:'Bearer '+token},body},response);
  return {status,data};
}
const verify=(token,sig)=>invoke(payments,token,{action:'verify',orderId,paymentId,signature:sig});
const check=async(token,type='file')=>(await invoke(access,token,{action:'evaluate_access',resourceType:type,resourceId:suffix})).data.decision;
try {
  await refs[0].create(intent);
  assert.equal((await verify('other',signature)).status,403);
  assert.equal((await verify('owner','0'.repeat(64))).status,400);
  assert.equal((await check('owner')).allowed,false);
  const [callback,webhook]=await Promise.all([verify('owner',signature),settleOrderPayment({orderId,paymentId})]);
  assert.equal(callback.status,200,JSON.stringify(callback.data));assert.equal(webhook.granted,true);
  assert.deepEqual([callback.data.alreadyGranted,webhook.alreadyGranted].sort(),[false,true]);
  // Legacy settlement preserves its Firestore receipt. The current gateway
  // authorizes only the active D1 commercial generation.
  assert.equal((await refs[1].get()).exists,true);
  assert.equal((await check('owner')).allowed,false);
  const now=Date.now();
  sql.prepare(`INSERT INTO sub_entitlements
    (id,user_id,source_type,source_id,resource_type,resource_id,starts_at,expires_at,download_allowed,ad_free,created_at,updated_at,generation)
    VALUES (?,?, 'individual',?, 'file',?,?,?,0,0,?,?,'fresh-1')`)
    .run(paymentId,uid,orderId,suffix,now-1,now+180000,now,now);
  const allowed=await check('owner');
  assert.equal(allowed.allowed,true);assert.equal(allowed.downloadAllowed,false);assert.equal(allowed.adFree,false);
  assert.equal((await check('other')).allowed,false);assert.equal((await check('invalid')).allowed,false);
  assert.equal((await check('owner','quiz')).allowed,false);
  sql.prepare('UPDATE sub_entitlements SET expires_at=? WHERE id=?').run(Date.now()-1,paymentId);
  assert.equal((await check('owner')).allowed,false);
  console.log('Callback + webhook replay, verified identity boundary, read-only grant and expiry passed');
} finally {
  const batch=firestore.batch();
  for(const ref of refs) batch.delete(ref);
  await batch.commit();
  for(const ref of refs) assert.equal((await ref.get()).exists,false);
  sql.close();
  await auth.app.delete();
  console.log('Verified fixture intent, purchase and payment grant absent');
}
