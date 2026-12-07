import { contentPrice, filePurchasePrice } from './content-price.js';
// lib/payment-rules.js
// Pure, dependency-free payment rules (no Firebase/Razorpay client) so they can be
// unit tested with node and reused by both the API and the webhook.

import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_ITEMS = 25;
const ITEM_TYPES = new Set(['file', 'mocktest', 'quiz']);
const PURCHASE_FIELD = {
  file: 'purchasedFiles',
  mocktest: 'purchasedMockTests',
  quiz: 'purchasedQuizzes'
};

export const FALLBACK_PLANS = {
  weekly: { id: 'weekly', name: 'PRO WEEKLY', price: 59, durationDays: 7, type: 'weekly' },
  monthly: { id: 'monthly', name: 'PRO MONTHLY', price: 99, durationDays: 30, type: 'monthly' },
  yearly: { id: 'yearly', name: 'PRO ANNUAL', price: 499, durationDays: 365, type: 'yearly' }
};

export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function toPaise(amountInr) {
  const amount = Number(amountInr);
  if (!Number.isFinite(amount) || amount <= 0) throw httpError(400, 'Invalid amount');
  return Math.round(amount * 100);
}

export function normalizePurchaseItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw httpError(400, 'At least one item is required');
  }
  if (items.length > MAX_ITEMS) throw httpError(400, 'Too many items in one order');

  const seen = new Set();
  const normalized = [];
  for (const raw of items) {
    const id = typeof raw?.id === 'string' ? raw.id.trim() : '';
    const type = typeof raw?.type === 'string' ? raw.type.trim().toLowerCase() : 'file';
    if (!ITEM_TYPES.has(type)) throw httpError(400, 'Unsupported item type');
    if (!id || id.length > 200 || !/^[A-Za-z0-9][A-Za-z0-9._@:|+\-/ ]*$/.test(id)) {
      throw httpError(400, 'Invalid item id');
    }
    const key = type + ':' + id;
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push({ id, type });
  }
  return normalized;
}

export function razorpaySignature(orderId, paymentId, keySecret) {
  return createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex');
}

export function verifyRazorpaySignature({ orderId, paymentId, signature, keySecret }) {
  const values = [orderId, paymentId, signature, keySecret];
  if (!values.every((value) => typeof value === 'string' && value.length > 0)) return false;
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = razorpaySignature(orderId, paymentId, keySecret);
  const expectedBuffer = Buffer.from(expected, 'hex');
  const providedBuffer = Buffer.from(signature, 'hex');
  if (expectedBuffer.length !== providedBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, providedBuffer);
}

export function buildEntitlementUpdate({ kind, plan, items, now = new Date() }) {
  if (kind === 'subscription') {
    if (!plan || !plan.type || !Number.isFinite(plan.durationDays)) {
      throw httpError(400, 'Invalid subscription plan');
    }
    const startDate = now.toISOString();
    const endDate = new Date(now.getTime() + plan.durationDays * 86400000).toISOString();
    return {
      sets: {
        subscription: { type: plan.type, startDate, endDate, isActive: true },
        purchasedMockTests: 'all',
        purchasedQuizzes: 'all',
        lastSubscriptionAt: startDate,
        updatedAt: startDate
      },
      arrays: {}
    };
  }

  const arrays = { purchasedFiles: [], purchasedMockTests: [], purchasedQuizzes: [] };
  for (const item of items || []) {
    const field = PURCHASE_FIELD[item.type];
    if (!field) throw httpError(400, 'Unsupported item type');
    arrays[field].push(item.id);
  }
  return {
    sets: { lastPurchaseAt: now.toISOString(), updatedAt: now.toISOString() },
    arrays
  };
}

export function catalogItemPrice(type, row) {
  if (!row || typeof row !== 'object') return null;
  if (type === 'file') return filePurchasePrice(row);
  if (type !== 'mocktest' && type !== 'quiz') return null;
  if ([1, true, '1'].includes(row.is_free)) return 0;
  const price = contentPrice(row.price);
  return [0, false, '0'].includes(row.is_free) && price > 0 ? price : null;
}

export function summarizeOrderAmount(items) {
  const total = (items || []).reduce((sum, item) => sum + item.price, 0);
  return Math.round(total * 100) / 100;
}

export function resolvePlanFromConfig({ planId, configData }) {
  const wanted = String(planId || '').trim().toLowerCase();
  if (!wanted) throw httpError(400, 'Plan is required');
  const data = configData && typeof configData === 'object' ? configData : {};
  for (const [key, raw] of Object.entries(data)) {
    if (!raw || typeof raw !== 'object') continue;
    const id = String(raw.id || key).trim().toLowerCase();
    if (id !== wanted || raw.enabled === false) continue;
    const price = Number(raw.price);
    const durationDays = Number(raw.durationDays || raw.duration || 0);
    if (!Number.isFinite(price) || price <= 0) break;
    const type = ['weekly', 'monthly', 'yearly'].includes(id) ? id : 'monthly';
    return {
      id,
      type,
      name: String(raw.name || id).slice(0, 120),
      price: Math.round(price * 100) / 100,
      durationDays: [7, 30, 365].includes(durationDays) ? durationDays : FALLBACK_PLANS[type].durationDays
    };
  }
  const fallback = FALLBACK_PLANS[wanted];
  if (!fallback) throw httpError(400, 'Unknown subscription plan');
  return { ...fallback };
}


// The rollout sets this only after the new rules and checkout consumers are deployed.
export const freshCommercialRecords = process.env.ONLIBRY_FRESH_COMMERCIAL === 'true';
export const paymentCollections = Object.freeze(freshCommercialRecords ? {
  intents: 'commercialPaymentIntents',
  grants: 'commercialEntitlementGrants',
  purchases: 'commercialPurchases'
} : {
  intents: 'paymentIntents',
  grants: 'entitlementGrants',
  purchases: 'purchases'
});

export function settlementMismatch(intent, payment, paymentId) {
  if (!payment || payment.id !== paymentId) return 'payment-mismatch';
  if (payment.order_id !== intent.orderId) return 'order-mismatch';
  if (!Number.isSafeInteger(intent.amountPaise) || intent.amountPaise <= 0 ||
      payment.amount !== intent.amountPaise) return 'amount-mismatch';
  if (!intent.currency || payment.currency !== intent.currency) return 'currency-mismatch';
  if (payment.status !== 'captured') return 'not-captured';
  return null;
}
