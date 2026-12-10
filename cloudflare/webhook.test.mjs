import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { MAX_WEBHOOK_BYTES, processRazorpayWebhook, readWebhookBody } from '../lib/razorpay-webhook.js';
import { responseAdapter } from './http.js';

const secret = 'fixture-secret';
const raw = Buffer.from('{ "event":"payment.captured", "note":"भुगतान", "payload":{"payment":{"entity":{"id":"pay_fixture","order_id":"order_fixture"}}} }');
const sign = body => createHmac('sha256', secret).update(body).digest('hex');
const signature = sign(raw);
const request = new Request('https://preview.example/api/razorpay-webhook', { method: 'POST' });
const grants = new Map();
const settle = async ({ orderId, paymentId }) => {
  if (!grants.has(orderId)) grants.set(orderId, paymentId);
};
async function webhook(body, overrides = {}) {
  const { res, response } = responseAdapter(request);
  await processRazorpayWebhook({ body, signature, secret, settle, ...overrides }, res);
  return response();
}

const split = raw.indexOf(Buffer.from('भ')) + 1;
assert.deepEqual(await readWebhookBody([raw.subarray(0, split), raw.subarray(split)]), raw);
assert.equal(await readWebhookBody([Buffer.alloc(MAX_WEBHOOK_BYTES + 1)]), null);
assert.equal((await webhook(null)).status, 413);
assert.equal((await webhook(Buffer.from(JSON.stringify(JSON.parse(raw))))).status, 400);
assert.equal((await webhook(raw, { secret: undefined })).status, 400);
assert.equal((await webhook(raw, { settle: undefined })).status, 503);
assert.equal(grants.size, 0);
for (let delivery = 0; delivery < 2; delivery++) assert.equal((await webhook(raw)).status, 200);
assert.deepEqual([...grants], [['order_fixture', 'pay_fixture']]);
const failed = Buffer.from(JSON.stringify({ event: 'payment.failed' }));
assert.equal((await webhook(failed, { signature: sign(failed), settle: () => assert.fail('Uncaptured payment') })).status, 200);
assert.equal((await webhook(raw, { settle: () => { throw Error('Offline fixture'); } })).status, 500);
console.log('Webhook fixtures passed for raw signatures, body size, duplicate delivery and settlement failure');
