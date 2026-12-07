import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {settleIndividual,individualAccess} from '../lib/individual-settlement.js';
import {firestore} from '../lib/firebase-admin.js';

const prefix = 'phase1Fixture' + randomUUID().replaceAll('-','');
const collections = Object.fromEntries(['intents','grants','purchases'].map(key=>[key,prefix+key]));
const uid = prefix+'owner';
const orderId = 'order_'+prefix;
const payment = {id:'pay_'+prefix,order_id:orderId,amount:300,currency:'INR',status:'captured'};
const intent = {commercialSchema:1,uid,orderId,status:'created',kind:'items',currency:'INR',amountPaise:300,amountInr:3,
  items:[{type:'mocktest',id:'fixture-mock',price:3}],entitlementExpiresAt:Date.now()+120000};
const intentRef = firestore.collection(collections.intents).doc(orderId);
const refs = [intentRef, ...['grants','purchases'].map(k=>firestore.collection(collections[k]).doc(payment.id))];
try {
  await intentRef.create(intent);
  const settle = (p=payment)=>settleIndividual(firestore,collections,orderId,uid,p);
  await assert.rejects(settle({...payment,status:'authorized'}));
  await assert.rejects(settle({...payment,amount:301}));
  assert.equal((await refs[1].get()).exists,false);
  const results = await Promise.all([settle(),settle()]);
  assert.deepEqual(results.map(r=>r.alreadyGranted).sort(),[false,true]);
  await assert.rejects(settle({...payment,id:'pay_second'}),/Conflicting/);
  const access = (owner,type,id,now)=>individualAccess(firestore,collections.grants,owner,type,id,now);
  assert.ok(await access(uid,'mock','fixture-mock'));
  assert.equal(await access(uid+'other','mock','fixture-mock'),null);
  for (const type of ['file','quiz','mock_explanation','ad_free','download'])
    assert.equal(await access(uid,type,'fixture-mock'),null);
  assert.equal(await access(uid,'mock','fixture-mock',intent.entitlementExpiresAt),null);
  for (const collection of Object.values(collections)) assert.equal((await firestore.collection(collection).get()).size,1);
  console.log('Captured fixture settled once, durable owner access and expiry verified');
} finally {
  const batch = firestore.batch();
  for(const ref of refs) batch.delete(ref);
  await batch.commit();
  for(const collection of Object.values(collections)) assert.equal((await firestore.collection(collection).get()).empty,true);
  console.log('Fixture collections verified empty');
}
