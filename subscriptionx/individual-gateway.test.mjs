import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {auth,firestore} from '../lib/firebase-admin.js';
const suffix=randomUUID().replaceAll('-','');
const uid='phase1-fixture-'+suffix, orderId='order_'+suffix, paymentId='pay_'+suffix;
Object.assign(process.env,{ONLIBRY_FRESH_COMMERCIAL:'true',ONLIBRY_PUBLIC_CHECKOUT_PAUSED:'true',
  SUBSCRIPTION_WORKER_URL:'https://onlibry-subscriptionx-fresh.mdhabibul12212141.workers.dev',
  SUBSCRIPTION_GATEWAY_SECRET:'fixture-gateway',RAZORPAY_KEY_ID:'fixture',RAZORPAY_KEY_SECRET:'fixture-secret'});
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
  assert.equal(target.searchParams.get('action'),'evaluate_access');
  return Response.json({decision:{allowed:false,downloadAllowed:false,adFree:false}});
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
  const allowed=await check('owner');
  assert.equal(allowed.allowed,true);assert.equal(allowed.downloadAllowed,false);assert.equal(allowed.adFree,false);
  assert.equal((await check('other')).allowed,false);assert.equal((await check('invalid')).allowed,false);
  assert.equal((await check('owner','quiz')).allowed,false);
  await refs[1].update({expiresAt:Date.now()-1});
  assert.equal((await check('owner')).allowed,false);
  console.log('Callback + webhook replay, verified identity boundary, read-only grant and expiry passed');
} finally {
  const batch=firestore.batch();
  for(const ref of refs) batch.delete(ref);
  await batch.commit();
  for(const ref of refs) assert.equal((await ref.get()).exists,false);
  console.log('Verified fixture intent, purchase and payment grant absent');
}
