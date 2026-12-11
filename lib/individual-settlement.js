import { settlementMismatch } from './payment-rules.js';

// All three writes commit together. The intent also serializes two different
// captured payments racing for the same merchant order.
export async function settleIndividual(store, collections, intentId, uid, payment) {
  const intentRef = store.collection(collections.intents).doc(intentId);
  const grantRef = store.collection(collections.grants).doc(payment.id);
  const ledgerRef = store.collection(collections.purchases).doc(payment.id);
  return store.runTransaction(async transaction => {
    const intent = (await transaction.get(intentRef)).data();
    if (!intent || intent.commercialSchema !== 1 || intent.uid !== uid || intent.kind !== 'items' || intent.orderId !== intentId ||
        settlementMismatch(intent, payment, payment.id)) throw Error('Individual settlement mismatch');
    const prior = (await transaction.get(grantRef)).data();
    if (prior || intent.status === 'granted') {
      if (prior?.orderId !== intentId || prior.uid !== uid || intent.paymentId !== payment.id)
        throw Error('Conflicting settlement');
      return {alreadyGranted:true, grantedAt:prior.grantedAt};
    }
    if (intent.status !== 'created' || !intent.items?.length) throw Error('Order cannot be granted');
    const grantedAt = new Date().toISOString();
    const record = {uid, orderId:intentId, paymentId:payment.id, kind:'items', provider:'razorpay',
      amountPaise:intent.amountPaise, amountInr:intent.amountInr, currency:intent.currency,
      items:intent.items, grantedAt};
    transaction.set(grantRef, {...record, schemaVersion:1, status:'active',
      expiresAt:intent.entitlementExpiresAt ?? null});
    transaction.set(ledgerRef, {...record, status:'granted'});
    transaction.set(intentRef, {status:'granted', paymentId:payment.id, grantedAt}, {merge:true});
    return {alreadyGranted:false, grantedAt};
  });
}

export async function individualFileOwnership(store, collection, uid, now = Date.now()) {
  const owned = new Set();
  const covered = new Set();
  if (!uid) return {owned:[],covered:[]};
  const records = await store.collection(collection).where('uid','==',uid).get();
  for (const doc of records.docs) {
    const grant = doc.data();
    if (grant.schemaVersion !== 1 || grant.status !== 'active' || grant.uid !== uid || grant.provider !== 'razorpay' || grant.kind !== 'items' || grant.paymentId !== doc.id || !(Date.parse(grant.grantedAt) <= now) || !Array.isArray(grant.items)) continue;
    if (grant.expiresAt !== null && !(Number.isSafeInteger(grant.expiresAt) && grant.expiresAt > now)) continue;
    for (const item of grant.items) {
      if (item.type !== 'file' || typeof item.id !== 'string' || !item.id) continue;
      if (grant.expiresAt === null) owned.add(item.id);
      else covered.add(item.id);
    }
  }
  return {owned:[...owned],covered:[...covered].filter(id => !owned.has(id))};
}

export async function individualAccess(store, collection, uid, resourceType, resourceId, now = Date.now()) {
  const type = resourceType === 'mock' ? 'mocktest' : resourceType;
  if (!uid || !resourceId || !['file','mocktest','quiz'].includes(type)) return null;
  const records = await store.collection(collection).where('uid', '==', uid).get();
  for (const doc of records.docs) {
    const grant = doc.data();
    if (grant.schemaVersion !== 1 || grant.status !== 'active' || grant.uid !== uid ||
        grant.provider !== 'razorpay' || grant.kind !== 'items' || grant.paymentId !== doc.id ||
        !(Date.parse(grant.grantedAt) <= now)) continue;
    if (grant.expiresAt !== null && !(Number.isSafeInteger(grant.expiresAt) && grant.expiresAt > now)) continue;
    if (grant.items.some(item => item.type === type && item.id === resourceId))
      return {expiresAt:grant.expiresAt, entitlementSource:'individual:'+doc.id};
  }
  return null;
}
