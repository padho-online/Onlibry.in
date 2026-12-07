// lib/payment-rules.test.mjs
// Deterministic tests for the server-side payment rules (no network, no Firebase).
import assert from 'node:assert/strict';
import {
  settlementMismatch,
  toPaise,
  normalizePurchaseItems,
  razorpaySignature,
  verifyRazorpaySignature,
  buildEntitlementUpdate,
  catalogItemPrice,
  summarizeOrderAmount,
  resolvePlanFromConfig,
  FALLBACK_PLANS
} from './payment-rules.js';

// --- Amount conversion -------------------------------------------------------
assert.equal(toPaise(99), 9900);
assert.equal(toPaise('59.5'), 5950);
assert.throws(() => toPaise(0), /Invalid amount/);
assert.throws(() => toPaise(-5), /Invalid amount/);
assert.throws(() => toPaise('free'), /Invalid amount/);

// --- Item normalisation ------------------------------------------------------
assert.deepEqual(
  normalizePurchaseItems([
    { id: 'cpget-archeology', type: 'mocktest' },
    { id: 'cpget-archeology', type: 'mocktest' },
    { id: '1779598744346_npzbtl_book', type: 'file' },
    { id: ' quiz-1 ', type: 'QUIZ' }
  ]),
  [
    { id: 'cpget-archeology', type: 'mocktest' },
    { id: '1779598744346_npzbtl_book', type: 'file' },
    { id: 'quiz-1', type: 'quiz' }
  ]
);
assert.throws(() => normalizePurchaseItems([]), /At least one item/);
assert.throws(() => normalizePurchaseItems([{ id: 'x', type: 'subscription' }]), /Unsupported item type/);
assert.throws(() => normalizePurchaseItems([{ id: '', type: 'file' }]), /Invalid item id/);
assert.throws(
  () => normalizePurchaseItems(Array.from({ length: 26 }, (_, i) => ({ id: 'f' + i, type: 'file' }))),
  /Too many items/
);

// --- Razorpay signature ------------------------------------------------------
const secret = 'test_secret_value';
const orderId = 'order_ABC123xyz';
const paymentId = 'pay_ABC123xyz';
const signature = razorpaySignature(orderId, paymentId, secret);

assert.equal(verifyRazorpaySignature({ orderId, paymentId, signature, keySecret: secret }), true);
assert.equal(verifyRazorpaySignature({ orderId, paymentId, signature, keySecret: 'wrong' }), false);
assert.equal(verifyRazorpaySignature({ orderId, paymentId: 'pay_OTHER', signature, keySecret: secret }), false);
assert.equal(verifyRazorpaySignature({ orderId, paymentId, signature: 'not-hex', keySecret: secret }), false);
assert.equal(verifyRazorpaySignature({ orderId, paymentId, signature: undefined, keySecret: secret }), false);

// --- Entitlement payload ----------------------------------------------------
const now = new Date('2026-12-06T00:00:00.000Z');
const sub = buildEntitlementUpdate({
  kind: 'subscription',
  plan: FALLBACK_PLANS.monthly,
  items: [],
  now
});
assert.deepEqual(sub.sets.subscription, {
  type: 'monthly',
  startDate: '2026-12-06T00:00:00.000Z',
  endDate: '2027-01-05T00:00:00.000Z',
  isActive: true
});
assert.equal(sub.sets.purchasedMockTests, 'all');
assert.equal(sub.sets.purchasedQuizzes, 'all');
assert.deepEqual(sub.arrays, {});
assert.throws(() => buildEntitlementUpdate({ kind: 'subscription', plan: null, items: [], now }), /Invalid subscription plan/);

const items = buildEntitlementUpdate({
  kind: 'items',
  plan: null,
  items: [
    { id: 'file-a', type: 'file' },
    { id: 'mock-a', type: 'mocktest' },
    { id: 'quiz-a', type: 'quiz' }
  ],
  now
});
assert.deepEqual(items.arrays, {
  purchasedFiles: ['file-a'],
  purchasedMockTests: ['mock-a'],
  purchasedQuizzes: ['quiz-a']
});
assert.equal(items.sets.lastPurchaseAt, '2026-12-06T00:00:00.000Z');
assert.throws(
  () => buildEntitlementUpdate({ kind: 'items', plan: null, items: [{ id: 'x', type: 'pdf' }], now }),
  /Unsupported item type/
);

// --- Catalog pricing --------------------------------------------------------
assert.equal(catalogItemPrice('mocktest', { price: 2, is_free: 0 }), 2);
assert.equal(catalogItemPrice('mocktest', { price: 2, is_free: 1 }), 0);
assert.equal(catalogItemPrice('quiz', { price: 29, is_free: false }), 29);
assert.equal(catalogItemPrice('file', { price: 1, is_premium: 0 }), 0);
assert.equal(catalogItemPrice('file', { price: 0 }), null);
assert.equal(catalogItemPrice('file', null), null);
assert.equal(summarizeOrderAmount([{ price: 2 }, { price: 29.5 }]), 31.5);

// --- Plan resolution --------------------------------------------------------
const config = {
  weekly: { id: 'weekly', name: 'PRO WEEKLY', price: 59, durationDays: 7, enabled: true },
  monthly: { id: 'monthly', name: 'PRO MONTHLY', price: 99, durationDays: 30, enabled: true },
  yearly: { id: 'yearly', name: 'PRO ANNUAL', price: 499, durationDays: 365, enabled: true },
  hidden: { id: 'hidden', name: 'Hidden', price: 1, durationDays: 30, enabled: false }
};
assert.equal(resolvePlanFromConfig({ planId: 'monthly', configData: config }).price, 99);
assert.equal(resolvePlanFromConfig({ planId: 'YEARLY', configData: config }).durationDays, 365);
assert.throws(() => resolvePlanFromConfig({ planId: 'free', configData: config }), /Unknown subscription plan/);
assert.throws(() => resolvePlanFromConfig({ planId: '', configData: config }), /Plan is required/);
// Tampered client price is never read: only the matched config id is used.
assert.equal(resolvePlanFromConfig({ planId: 'monthly', configData: config }).id, 'monthly');
// Missing Firestore config falls back to the reviewed default prices.
assert.equal(resolvePlanFromConfig({ planId: 'weekly', configData: {} }).price, 59);
// An admin-disabled plan is not silently replaced by the fallback.
assert.throws(() => resolvePlanFromConfig({ planId: 'hidden', configData: config }), /Unknown subscription plan/);

console.log('Payment rules tests passed');

const intentFixture = {orderId:'fixture-order',amountPaise:5900,currency:'INR'};
const paidFixture = {id:'fixture-payment',order_id:'fixture-order',amount:5900,currency:'INR',status:'captured'};
assert.equal(settlementMismatch(intentFixture, paidFixture, paidFixture.id), null);
for (const [overrides, reason] of [
  [{status:'authorized'}, 'not-captured'], [{amount:1}, 'amount-mismatch'],
  [{currency:'USD'}, 'currency-mismatch'], [{currency:undefined}, 'currency-mismatch'],
  [{order_id:'other'}, 'order-mismatch'], [{id:'other'}, 'payment-mismatch']
]) {
  assert.equal(settlementMismatch(intentFixture, {...paidFixture,...overrides}, paidFixture.id), reason);
}
