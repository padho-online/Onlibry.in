import { firestore } from './firebase-admin.js';

const providerId = /^(?:pay|order)_[A-Za-z0-9]{5,80}$/;

export function matchesCapturedExamPurchase({ payment, order, grant, uid, item }) {
  if (payment?.id !== grant.paymentId || payment.order_id !== grant.orderId ||
      order?.id !== grant.orderId || payment.status !== 'captured' || order.status !== 'paid' ||
      payment.currency !== 'INR' || order.currency !== 'INR' ||
      !Number.isSafeInteger(payment.amount) || payment.amount <= 0 || payment.amount !== order.amount ||
      payment.amount_refunded !== 0 || payment.refund_status) return false;
  const notes = order.notes;
  if (notes?.uid !== uid || notes.kind !== 'items' || typeof notes.itemIds !== 'string') return false;
  const itemIds = notes.itemIds.split(',');
  const count = Number(notes.itemCount);
  if (!Number.isSafeInteger(count) || count < itemIds.length) return false;
  // The last ID on a full-size notes field may have been truncated by order creation.
  if (notes.itemIds.length >= 240) itemIds.pop();
  return itemIds.includes(item);
}

export async function verifyExamPurchase(uid, kind, paperId) {
  const type = kind === 'mock' ? 'mocktest' : kind === 'quiz' ? 'quiz' : null;
  const { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET } = process.env;
  if (!type || typeof paperId !== 'string' || !RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) return false;
  const snapshot = await firestore.collection('entitlementGrants').where('uid','==',uid).limit(80).get();
  const authorization = 'Basic ' + Buffer.from(RAZORPAY_KEY_ID + ':' + RAZORPAY_KEY_SECRET).toString('base64');
  const candidates = snapshot.docs.map(row => row.data()).filter(grant =>
    providerId.test(grant.paymentId || '') && providerId.test(grant.orderId || '') &&
    Array.isArray(grant.items) && grant.items.some(entry => entry.type === type && entry.id === paperId)
  ).slice(0, 5);
  async function get(path) {
    const response = await fetch('https://api.razorpay.com/v1/' + path, {
      headers:{Authorization:authorization},redirect:'error',signal:AbortSignal.timeout(4500)
    });
    return response.ok ? response.json() : null;
  }
  const attempts = await Promise.allSettled(candidates.map(async grant => {
    const [payment,order] = await Promise.all([get('payments/'+grant.paymentId),get('orders/'+grant.orderId)]);
    return matchesCapturedExamPurchase({payment,order,grant,uid,item:type+':'+paperId});
  }));
  return attempts.some(result => result.status === 'fulfilled' && result.value);
}
