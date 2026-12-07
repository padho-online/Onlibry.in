import { settlementMismatch } from './payment-rules.js';

// Historical carts settled atomically in Firestore before the D1 storefront launched.
export async function legacyPurchases(store, uid, resource) {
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
    const credentials = Buffer.from(process.env.RAZORPAY_KEY_ID + ':' + process.env.RAZORPAY_KEY_SECRET).toString('base64');
    const response = await fetch('https://api.razorpay.com/v1/payments/' + doc.id, {
      headers:{Authorization:'Basic ' + credentials}, redirect:'error', signal:AbortSignal.timeout(6000)
    });
    if (!response.ok) throw Error('Payment verification service unavailable');
    const payment = await response.json();
    if (!settlementMismatch(intent, payment, doc.id) && payment.captured === true && payment.amount_refunded === 0)
      purchases.push({...grant, id:doc.id});
  }
  return purchases;
}
