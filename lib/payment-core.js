import { logVerifiedLearning } from './algorithmx-logger.js';
import { settleIndividual } from './individual-settlement.js';
import { settlementMismatch } from './payment-rules.js';
// lib/payment-core.js
// Server-authoritative Razorpay order creation, payment verification and entitlement grants.
// Prices are always resolved on the server (Firestore config/plans + D1 catalog). The browser
// never supplies an amount and never writes premium flags itself.

import { db as adminSdk, auth, firestore } from './firebase-admin.js';
import { randomUUID } from 'node:crypto';
import {
  freshCommercialRecords,
  paymentCollections,
  FALLBACK_PLANS,
  httpError,
  toPaise,
  normalizePurchaseItems,
  verifyRazorpaySignature,
  buildEntitlementUpdate,
  catalogItemPrice,
  summarizeOrderAmount,
  resolvePlanFromConfig
} from './payment-rules.js';

export {
  FALLBACK_PLANS,
  httpError,
  toPaise,
  normalizePurchaseItems,
  verifyRazorpaySignature,
  buildEntitlementUpdate,
  catalogItemPrice,
  summarizeOrderAmount
};

const D1_API_URL = process.env.D1_API_URL || 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
const CATALOG_TTL_MS = 5 * 60 * 1000;
const INTENT_TTL_MS = 60 * 60 * 1000;

let catalogCache = { values: null, at: 0 };

async function fetchD1Json(path) {
  const response = await fetch(`${D1_API_URL}${path}`, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw httpError(502, 'Catalog service did not respond');
  return response.json();
}

async function loadCatalog() {
  if (catalogCache.values && Date.now() - catalogCache.at < CATALOG_TTL_MS) return catalogCache.values;
  const files = await fetchD1Json('/api/files?page=1&limit=1000');
  const byKey = new Map();
  for (const file of files?.files || []) byKey.set('file:' + String(file.id), file);
  catalogCache = { values: byKey, at: Date.now() };
  return byKey;
}

async function resolveExamPurchase(item) {
  const preview = process.env.VERCEL_ENV === 'preview' && freshCommercialRecords &&
    process.env.EXAM_ENGINE_URL === 'https://examenginex-verification.mdhabibul12212141.workers.dev';
  if (!preview && process.env.EXAM_STUDENT_CUTOVER !== 'true') {
    throw httpError(400, 'Exam checkout is unavailable');
  }
  const rawUrl = process.env.EXAM_ENGINE_URL;
  const secret = preview ? process.env.VERIFICATION_EXAM_GATEWAY_SECRET : process.env.EXAM_GATEWAY_SECRET;
  let url;
  try {
    url = new URL('/access/paper', rawUrl);
  } catch {
    throw httpError(503, 'Exam pricing is unavailable');
  }
  if (!secret || url.protocol !== 'https:' || (!preview && !/^examenginex(?:-staging)?\.[a-z0-9-]+\.workers\.dev$/.test(url.hostname))) {
    throw httpError(503, 'Exam pricing is unavailable');
  }
  url.search = new URLSearchParams({ kind: item.type === 'mocktest' ? 'mock' : item.type, id: item.id });
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + secret },
    redirect: 'error',
    signal: AbortSignal.timeout(12000)
  });
  if (response.status === 404) throw httpError(400, 'Exam is unavailable');
  if (!response.ok) throw httpError(502, 'Exam pricing is unavailable');
  const paper = await response.json();
  const price = Number(paper.price);
  if (paper.free || !Number.isFinite(price) || price <= 0) {
    throw httpError(400, 'Exam is not purchasable');
  }
  return { id: item.id, type: item.type, name: String(paper.title).slice(0, 200), price };
}

export async function resolvePurchaseItems(items) {
  const catalog = items.some(item => item.type === 'file') ? await loadCatalog() : null;
  const resolved = [];
  for (const item of items) {
    if (item.type !== 'file') {
      resolved.push(await resolveExamPurchase(item));
      continue;
    }
    const row = catalog.get(item.type + ':' + item.id);
    if (!row) throw httpError(400, 'Item is not available for purchase');
    const price = catalogItemPrice(item.type, row);
    if (price === null || price <= 0) throw httpError(400, 'Item is not purchasable');
    resolved.push({
      id: item.id,
      type: item.type,
      name: String(row.display_name || row.name || item.id).slice(0, 200),
      price
    });
  }
  return resolved;
}

export async function resolvePlan(planId) {
  const wanted = String(planId || '').trim().toLowerCase();
  if (!wanted) throw httpError(400, 'Plan is required');

  let configData = {};
  try {
    const snapshot = await firestore.collection('config').doc('plans').get();
    configData = snapshot.exists ? snapshot.data() || {} : {};
  } catch (error) {
    if (error.status) throw error;
    // Fall through to the reviewed default catalog when Firestore is unavailable.
  }
  return resolvePlanFromConfig({ planId: wanted, configData });
}

function razorpayCredentials() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw httpError(503, 'Payment gateway is not configured');
  return { keyId, keySecret };
}

async function createRazorpayOrder({ amountPaise, receipt, notes, credentials }) {
  const authorization = 'Basic ' + Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString('base64');
  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      receipt,
      payment_capture: 1,
      notes
    }),
    signal: AbortSignal.timeout(15000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.id) {
    throw httpError(502, 'Unable to start the payment order');
  }
  return payload;
}

async function fetchRazorpayPayment(paymentId, credentials) {
  const authorization = 'Basic ' + Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString('base64');
  const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: authorization },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw httpError(502, 'Unable to verify the payment with the gateway');
  return response.json();
}

async function captureIfAuthorized(payment, credentials, intent, paymentId) {
  if (payment?.status !== 'authorized' || settlementMismatch(intent, payment, paymentId) !== 'not-captured') return payment;
  try {
    const authorization = 'Basic ' + Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString('base64');
    const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(payment.id)}/capture`, {
      method: 'POST',
      headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: payment.amount, currency: payment.currency || 'INR' }),
      signal: AbortSignal.timeout(15000)
    });
    const captured = await response.json().catch(() => null);
    if (response.ok && captured?.status) return captured;
  } catch {
    // Keep the original payment payload; the caller will fail closed.
  }
  return payment;
}

async function requireUser(req) {
  const authorization = req.headers?.authorization || '';
  if (!authorization.startsWith('Bearer ')) throw httpError(401, 'Sign in required');
  try {
    const decoded = await auth.verifyIdToken(authorization.slice(7), true);
    if (!decoded?.uid) throw new Error('missing uid');
    return decoded;
  } catch {
    throw httpError(401, 'Invalid session token');
  }
}

async function mirrorPurchaseToD1({ uid, paymentId, orderId, items }) {
  const ids=(items||[]).filter(item=>item.type==='file').map(item=>item.id);
  await logVerifiedLearning({uid,receipt:paymentId,type:'file',ids});
  if (freshCommercialRecords) return;
  for (const item of items) {
    try {
      await fetch(`${D1_API_URL}/api/purchase/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: uid,
          fileId: item.id,
          itemType: item.type,
          itemName: item.name,
          price: item.price,
          paymentId,
          orderId
        }),
        signal: AbortSignal.timeout(8000)
      });
    } catch {
      // Firestore grants are authoritative; D1 is a best-effort mirror.
    }
  }
}

async function handleCreateOrder(req, payload) {
  const user = await requireUser(req);
  const credentials = razorpayCredentials();
  const kind = payload.kind === 'subscription' ? 'subscription' : 'items';

  let plan = null;
  let items;
  if (kind === 'subscription') {
    if (freshCommercialRecords) throw httpError(410, 'Choose a plan through SubscriptionX');
    plan = await resolvePlan(payload.planId);
    items = [];
  } else {
    items = await resolvePurchaseItems(normalizePurchaseItems(payload.items));
  }

  const amountInr = kind === 'subscription' ? plan.price : summarizeOrderAmount(items);
  const amountPaise = toPaise(amountInr);
  const intentId = randomUUID();
  const receipt = `rcpt_${intentId.replace(/-/g, '').slice(0, 24)}`;

  const order = await createRazorpayOrder({
    amountPaise,
    receipt,
    credentials,
    notes: {
      uid: user.uid,
      kind,
      planId: plan?.id || '',
      itemCount: String(items.length),
      itemIds: items.map((item) => `${item.type}:${item.id}`).join(',').slice(0, 240)
    }
  });

  await firestore.collection(paymentCollections.intents).doc(order.id).set({
    intentId,
    ...(freshCommercialRecords ? {commercialSchema:1} : {}),
    orderId: order.id,
    uid: user.uid,
    email: user.email || '',
    kind,
    planId: plan?.id || null,
    plan: plan || null,
    items,
    amountInr,
    amountPaise,
    currency: 'INR',
    provider: 'razorpay',
    status: 'created',
    createdAt: adminSdk.firestore.FieldValue.serverTimestamp(),
    expiresAt: new Date(Date.now() + INTENT_TTL_MS).toISOString()
  });

  return {
    success: true,
    orderId: order.id,
    amount: order.amount,
    amountInr,
    currency: order.currency || 'INR',
    keyId: credentials.keyId,
    kind,
    plan,
    items
  };
}

async function loadIntentForUser(orderId, uid) {
  if (typeof orderId !== 'string' || !/^order_[A-Za-z0-9]{6,40}$/.test(orderId)) {
    throw httpError(400, 'Invalid order');
  }
  const snapshot = await firestore.collection(paymentCollections.intents).doc(orderId).get();
  if (!snapshot.exists) throw httpError(404, 'Payment order not found');
  const intent = snapshot.data();
  if (intent.uid !== uid) throw httpError(403, 'This payment order belongs to another account');
  return intent;
}

async function grantEntitlements({ user, intent, payment, paymentId }) {
  if (freshCommercialRecords && intent.kind === 'items') return settleIndividual(firestore, paymentCollections, intent.orderId, user.uid, payment);
  const grantRef = firestore.collection(paymentCollections.grants).doc(paymentId);
  const intentRef = firestore.collection(paymentCollections.intents).doc(intent.orderId);
  const userRef = firestore.collection('users').doc(user.uid);
  const ledgerRef = firestore.collection(paymentCollections.purchases).doc(paymentId);
  const entitlement = buildEntitlementUpdate({
    kind: intent.kind,
    plan: intent.plan,
    items: intent.items || []
  });

  return firestore.runTransaction(async (transaction) => {
    const existing = await transaction.get(grantRef);
    if (existing.exists) {
      return { alreadyGranted: true, grantedAt: existing.data()?.grantedAt || null };
    }

    const updates = { ...entitlement.sets };
    for (const [field, ids] of Object.entries(entitlement.arrays)) {
      if (ids.length > 0) updates[field] = adminSdk.firestore.FieldValue.arrayUnion(...ids);
    }

    if (!freshCommercialRecords) transaction.set(userRef, updates, { merge: true });
    transaction.set(grantRef, {
      paymentId,
      orderId: intent.orderId,
      uid: user.uid,
      kind: intent.kind,
      planId: intent.planId || null,
      items: intent.items || [],
      amountInr: intent.amountInr,
      amountPaise: payment?.amount ?? intent.amountPaise,
      currency: payment?.currency || 'INR',
      provider: 'razorpay',
      method: payment?.method || null,
      grantedAt: new Date().toISOString()
    });
    transaction.set(ledgerRef, {
      paymentId,
      orderId: intent.orderId,
      uid: user.uid,
      email: user.email || intent.email || '',
      kind: intent.kind,
      planId: intent.planId || null,
      items: intent.items || [],
      amountInr: intent.amountInr,
      amountPaise: payment?.amount ?? intent.amountPaise,
      currency: payment?.currency || 'INR',
      provider: 'razorpay',
      status: 'granted',
      grantedAt: adminSdk.firestore.FieldValue.serverTimestamp()
    });
    transaction.set(intentRef, {
      status: 'granted',
      paymentId,
      grantedAt: adminSdk.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    return { alreadyGranted: false, grantedAt: new Date().toISOString() };
  });
}

async function handleVerifyOrder(req, payload) {
  const user = await requireUser(req);
  const credentials = razorpayCredentials();
  const intent = await loadIntentForUser(payload.orderId, user.uid);

  if (payload.signature) {
    if (!verifyRazorpaySignature({
      orderId: intent.orderId,
      paymentId: payload.paymentId,
      signature: payload.signature,
      keySecret: credentials.keySecret
    })) {
      throw httpError(400, 'Payment signature verification failed');
    }
  } else if (payload.action !== 'reconcile') {
    throw httpError(400, 'Payment signature is required');
  }

  if (typeof payload.paymentId !== 'string' || !/^pay_[A-Za-z0-9]{6,40}$/.test(payload.paymentId)) {
    throw httpError(400, 'Invalid payment id');
  }

  const existingGrant = await firestore.collection(paymentCollections.grants).doc(payload.paymentId).get();
  if (existingGrant.exists && !freshCommercialRecords) {
    return {
      success: true,
      alreadyGranted: true,
      orderId: intent.orderId,
      paymentId: payload.paymentId,
      kind: intent.kind,
      items: intent.items || [],
      planId: intent.planId || null
    };
  }

  let payment = await fetchRazorpayPayment(payload.paymentId, credentials);
  payment = await captureIfAuthorized(payment, credentials, intent, payload.paymentId);

  const mismatch = settlementMismatch(intent, payment, payload.paymentId);
  if (mismatch) throw httpError(400, 'Payment verification failed: ' + mismatch);

  const grant = await grantEntitlements({ user, intent, payment, paymentId: payload.paymentId });
  await mirrorPurchaseToD1({
    uid: user.uid,
    paymentId: payload.paymentId,
    orderId: intent.orderId,
    items: intent.items || []
  });

  return {
    success: true,
    alreadyGranted: grant.alreadyGranted,
    orderId: intent.orderId,
    paymentId: payload.paymentId,
    kind: intent.kind,
    planId: intent.planId || null,
    items: intent.items || [],
    amountInr: intent.amountInr,
    grantedAt: grant.grantedAt
  };
}

/**
 * Server-to-server settlement used by the Razorpay webhook (safety net when the
 * browser never returns the checkout response). The gateway payment is re-read
 * and its order, amount and currency are compared with the stored intent.
 */
export async function settleOrderPayment({ orderId, paymentId }) {
  if (typeof orderId !== 'string' || typeof paymentId !== 'string') {
    return { granted: false, reason: 'invalid-input' };
  }
  let credentials;
  try {
    credentials = razorpayCredentials();
  } catch {
    return { granted: false, reason: 'not-configured' };
  }

  const snapshot = await firestore.collection(paymentCollections.intents).doc(orderId).get();
  if (!snapshot.exists) return { granted: false, reason: 'unknown-order' };
  const intent = snapshot.data();
  if (intent.status === 'granted' && !freshCommercialRecords) return { granted: true, alreadyGranted: true };

  const payment = await captureIfAuthorized(await fetchRazorpayPayment(paymentId, credentials), credentials, intent, paymentId);
  const mismatch = settlementMismatch(intent, payment, paymentId);
  if (mismatch) return { granted: false, reason: mismatch };

  const grant = await grantEntitlements({
    user: { uid: intent.uid, email: intent.email || '' },
    intent,
    payment,
    paymentId
  });
  await mirrorPurchaseToD1({
    uid: intent.uid,
    paymentId,
    orderId: intent.orderId,
    items: intent.items || []
  });
  return { granted: true, alreadyGranted: grant.alreadyGranted };
}

export default async function paymentHandler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Content-Type', 'application/json');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  let payload = req.body;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      return res.status(400).json({ success: false, error: 'Invalid JSON body' });
    }
  }
  if (!payload || typeof payload !== 'object') {
    return res.status(400).json({ success: false, error: 'Invalid request body' });
  }

  try {
    switch (payload.action) {
      case 'create-order':
        if (process.env.ONLIBRY_PUBLIC_CHECKOUT_PAUSED === 'true') {
          throw httpError(503, 'Public checkout is paused');
        }
        return res.status(200).json(await handleCreateOrder(req, payload));
      case 'verify':
      case 'reconcile':
        return res.status(200).json(await handleVerifyOrder(req, payload));
      default:
        return res.status(400).json({ success: false, error: 'Unsupported payment action' });
    }
  } catch (error) {
    const status = error?.status && Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) console.error('Payment API:', error?.message || error);
    return res.status(status).json({
      success: false,
      error: status >= 500 ? 'Payment service error. Please contact support if money was debited.' : error.message
    });
  }
}
