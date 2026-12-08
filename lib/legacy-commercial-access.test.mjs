import assert from 'node:assert/strict';
import { legacyPurchases } from './legacy-commercial-access.js';

Object.assign(process.env, {
  RAZORPAY_KEY_ID: 'rzp_test_fixture',
  RAZORPAY_KEY_SECRET: 'fixture-secret'
});

const uid = 'legacy-owner';
const orderId = 'order_legacy_1';
const paymentId = 'pay_legacy1';
const item = { type: 'file', id: 'file_legacy1' };
const grant = {
  uid, orderId, paymentId, kind: 'items', provider: 'razorpay',
  amountPaise: 500, currency: 'INR', items: [item], status: 'active',
  expiresAt: null, grantedAt: '2026-01-01T00:00:00.000Z'
};
const ledger = {
  status: 'granted', uid, orderId, paymentId, kind: 'items',
  amountPaise: 500, currency: 'INR', items: [item]
};
const intent = { ...ledger };
const payment = {
  id: paymentId, order_id: orderId, amount: 500, currency: 'INR',
  status: 'captured', captured: true, amount_refunded: 0
};

function storeFor(grants) {
  return {
    collection(name) {
      if (name === 'entitlementGrants') {
        return { where: () => ({ get: async () => ({ docs: grants.map(row => ({ id: row.paymentId, data: () => row })) }) }) };
      }
      if (name === 'paymentIntents') return { doc: () => ({ get: async () => ({ data: () => intent }) }) };
      if (name === 'purchases') return { doc: () => ({ get: async () => ({ data: () => ledger }) }) };
      throw Error('Unexpected collection ' + name);
    }
  };
}

let calls = 0;
globalThis.fetch = async (url) => {
  calls += 1;
  assert.equal(url, 'https://api.razorpay.com/v1/payments/' + paymentId);
  return Response.json(payment);
};
const verified = await legacyPurchases(storeFor([grant]), uid, { resourceType: 'file', resourceId: item.id });
assert.equal(verified.length, 1);
assert.equal(verified[0].paymentId, paymentId);
assert.equal(calls, 1);

// A different resource must not trigger a provider call and must not grant.
calls = 0;
const other = await legacyPurchases(storeFor([grant]), uid, { resourceType: 'file', resourceId: 'file_other' });
assert.equal(other.length, 0);
assert.equal(calls, 0);

// A provider rejection preserves the historical record but grants nothing.
globalThis.fetch = async () => new Response(null, { status: 401 });
const unavailable = await legacyPurchases(storeFor([grant]), uid, { resourceType: 'file', resourceId: item.id });
assert.equal(unavailable.length, 0);
await assert.rejects(
  legacyPurchases(storeFor([grant]), uid, { resourceType: 'file', resourceId: item.id }, { strict: true }),
  /verification service unavailable/
);

// Missing credentials fail closed without any network request.
delete process.env.RAZORPAY_KEY_ID;
delete process.env.VITE_RAZORPAY_KEY_ID;
globalThis.fetch = async () => { throw Error('Network must not be called without credentials'); };
assert.equal((await legacyPurchases(storeFor([grant]), uid, null)).length, 0);

// A malformed provider response never grants and never throws in normal use.
process.env.VITE_RAZORPAY_KEY_ID = 'rzp_test_fixture';
globalThis.fetch = async () => new Response('not json', { status: 200 });
assert.equal((await legacyPurchases(storeFor([grant]), uid, { resourceType: 'file', resourceId: item.id })).length, 0);
await assert.rejects(
  legacyPurchases(storeFor([grant]), uid, { resourceType: 'file', resourceId: item.id }, { strict: true })
);

console.log('Legacy commercial access isolation tests passed');
