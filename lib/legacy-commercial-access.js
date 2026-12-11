import { settlementMismatch } from './payment-rules.js';

// Historical carts settled atomically in Firestore before the D1 storefront launched.
// A grant that cannot be independently verified is left untouched but never
// granted. `strict` keeps the reconciliation CLI loud about provider failures.
export async function historicalFileCandidates(store, uid) {
  if (!uid) return [];
  const rows = await store.collection('entitlementGrants').where('uid', '==', uid).get();
  const ids = new Set();
  for (const doc of rows.docs) {
    const grant = doc.data();
    if (grant.uid !== uid || grant.kind !== 'items' || grant.provider !== 'razorpay' || !Array.isArray(grant.items)) continue;
    for (const item of grant.items) {
      if (item.type === 'file' && typeof item.id === 'string' && item.id) ids.add(item.id);
    }
  }
  return [...ids];
}

export async function legacyPurchases(store, uid, resource, { strict = false } = {}) {
  const type = resource?.resourceType === 'mock' ? 'mocktest' : resource?.resourceType;
  if (resource && !['file', 'mocktest', 'quiz'].includes(type)) return [];
  const rows = await store.collection('entitlementGrants').where('uid', '==', uid).get();
  const purchases = [];
  for (const doc of rows.docs) {
    const grant = doc.data();
    if (grant.kind !== 'items' || grant.provider !== 'razorpay' || grant.paymentId !== doc.id ||
        !/^pay_[a-zA-Z0-9]+$/.test(doc.id) || !Array.isArray(grant.items) ||
        grant.status && grant.status !== 'active' || grant.expiresAt != null) continue;
    if (resource && !grant.items.some(item => item.type === type && item.id === resource.resourceId)) continue;
    const [intentDoc, ledgerDoc] = await Promise.all([
      store.collection('paymentIntents').doc(grant.orderId).get(),
      store.collection('purchases').doc(doc.id).get()
    ]);
    const intent = intentDoc.data(), ledger = ledgerDoc.data();
    if (![intent, ledger].every(row => row?.status === 'granted' && row.uid === uid &&
        row.orderId === grant.orderId && row.paymentId === doc.id && row.kind === 'items' &&
        row.amountPaise === grant.amountPaise && row.currency === grant.currency &&
        grant.items.length === row.items?.length && grant.items.every(item =>
          row.items.some(original => original.id === item.id && original.type === item.type)))) continue;
    // Local tooling exposes the public key id as VITE_RAZORPAY_KEY_ID, while
    // Vercel exposes RAZORPAY_KEY_ID. Accept either, but never invent a pair.
    const keyId = process.env.RAZORPAY_KEY_ID || process.env.VITE_RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      if (strict) throw Error('Payment verification service is not configured');
      console.error('Legacy grant verification skipped: Razorpay credentials are not configured');
      continue;
    }
    let response;
    try {
      const credentials = Buffer.from(keyId + ':' + keySecret).toString('base64');
      response = await fetch('https://api.razorpay.com/v1/payments/' + doc.id, {
        headers:{Authorization:'Basic ' + credentials}, redirect:'error', signal:AbortSignal.timeout(6000)
      });
    } catch (error) {
      if (strict) throw error;
      console.error('Legacy grant verification unavailable:', doc.id);
      continue;
    }
    if (!response.ok) {
      if (strict) throw Error('Payment verification service unavailable (HTTP ' + response.status + ')');
      console.error('Legacy grant verification failed:', doc.id, response.status);
      continue;
    }
    let payment;
    try {
      payment = await response.json();
    } catch (error) {
      if (strict) throw error;
      console.error('Legacy grant verification returned an invalid response:', doc.id);
      continue;
    }
    if (!settlementMismatch(intent, payment, doc.id) && payment.captured === true && payment.amount_refunded === 0)
      purchases.push({...grant, id:doc.id});
  }
  return purchases;
}
