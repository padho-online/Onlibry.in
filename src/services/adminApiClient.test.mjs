import assert from 'node:assert/strict';
import { adminApiFetchForTest } from './adminApiClient.js';

const runtime = (fetchImpl, waits = []) => ({ fetchImpl, sleep: async ms => waits.push(ms), random: () => 0, now: (() => { let value = 100; return () => value++; })() });

let calls = 0;
let response = await adminApiFetchForTest('/api/test', {}, { module: 'Upload', requestId: 'request-fixture' }, runtime(async () => {
  calls++;
  return new Response('<html><h1>upstream down</h1></html>', { status: 503, headers: { 'Content-Type': 'text/html', 'CF-Ray': 'ray-fixture' } });
}));
let payload = await response.json();
assert.equal(calls, 3, 'GET retries transient 503 at most twice');
assert.equal(response.status, 503);
assert.equal(response.headers.get('X-Request-ID'), 'request-fixture');
assert.equal(payload.diagnostics.contentType, 'text/html');
assert.equal(payload.diagnostics.rayId, 'ray-fixture');
assert.equal(payload.diagnostics.module, 'Upload');
assert.doesNotMatch(JSON.stringify(payload), /upstream down/, 'HTML body is not exposed');

calls = 0;
const waits = [];
response = await adminApiFetchForTest('/api/test', {}, { module: 'Admin' }, runtime(async () => {
  calls++;
  return calls === 1
    ? new Response(JSON.stringify({ error: 'busy' }), { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '0.01' } })
    : Response.json({ success: true, data: 1 });
}, waits));
assert.equal(calls, 2);
assert.equal(waits[0], 10, 'Retry-After is respected');
assert.deepEqual(await response.json(), { success: true, data: 1 });

for (const [method, status] of [['POST', 503], ['DELETE', 502], ['PUT', 429]]) {
  calls = 0;
  response = await adminApiFetchForTest('/api/test', { method, body: method === 'POST' ? 'payload' : undefined }, {}, runtime(async () => {
    calls++;
    return Response.json({ error: 'temporary' }, { status });
  }));
  assert.equal(calls, 1, `${method} is never automatically retried`);
  assert.equal(response.status, status);
}

calls = 0;
const uploadIds = [];
response = await adminApiFetchForTest('/api/file-admin/upload', { method: 'POST', body: 'repeatable multipart fixture' }, {
  idempotent: true, idempotencyKey: 'fixture-file-12345678', maxAttempts: 2,
}, runtime(async (_url, init) => {
  calls++;
  uploadIds.push(init.headers.get('Idempotency-Key'));
  if (calls === 1) throw new TypeError('network unavailable');
  return Response.json({ success: true });
}));
assert.equal(calls, 2, 'explicitly idempotent upload may retry once after a network failure');
assert.deepEqual(uploadIds, ['fixture-file-12345678', 'fixture-file-12345678']);
assert.equal((await response.json()).success, true);

calls = 0;
response = await adminApiFetchForTest('/api/file-admin/upload', { method: 'POST', body: 'payload' }, {
  idempotent: true, idempotencyKey: 'bad key',
}, runtime(async () => { calls++; throw new TypeError('network unavailable'); }));
assert.equal(calls, 1, 'write retry requires a valid idempotency key');
assert.equal(response.status, 503);
for (const status of [401, 403, 413]) {
  calls = 0;
  response = await adminApiFetchForTest('/api/test', {}, {}, runtime(async () => {
    calls++;
    return Response.json({ error: 'denied' }, { status });
  }));
  assert.equal(calls, 1, `HTTP ${status} is not retried`);
  assert.equal(response.status, status);
}

response = await adminApiFetchForTest('/api/test', {}, {}, runtime(async () =>
  new Response('', { status: 200, headers: { 'Content-Type': 'application/json' } })));
payload = await response.json();
assert.equal(response.status, 502);
assert.match(payload.error, /empty response/i);

calls = 0;
response = await adminApiFetchForTest('/api/test', {}, { maxAttempts: 2 }, runtime(async () => {
  calls++;
  throw new TypeError('network unavailable');
}));
payload = await response.json();
assert.equal(calls, 2);
assert.equal(response.status, 503);
assert.equal(payload.diagnostics.issue, 'network');

let crossOriginInit;
response = await adminApiFetchForTest('https://script.google.com/macros/s/fixture/exec?action=add', { cache: 'no-store' }, {
  module: 'Files', retry: false,
}, runtime(async (_url, init) => {
  crossOriginInit = init;
  return Response.json({ success: true });
}));
assert.equal((await response.json()).success, true);
assert.equal(crossOriginInit.headers, undefined, 'cross-origin requests must not add custom headers that trigger CORS preflight');
assert.equal(crossOriginInit.redirect, undefined, 'cross-origin requests must allow redirects');

console.log('Admin API client regressions passed (HTML, empty/malformed response, 401/403/413/429/5xx statuses, Retry-After, bounded GET retry, no mutation retry, request IDs and Ray IDs).');
