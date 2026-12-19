import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync } from 'node:crypto';

const secret = 'local-gateway-preview-secret';
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
Object.assign(process.env, {
  FIREBASE_PROJECT_ID: 'demo-onlibry-preview',
  FIREBASE_CLIENT_EMAIL: 'fixture@demo-onlibry-preview.iam.gserviceaccount.com',
  FIREBASE_PRIVATE_KEY: privateKey,
  ONLIBRY_FIRESTORE_REST: 'true',
  SUBSCRIPTION_WORKER_URL: 'https://subscription-fixture.invalid',
  SUBSCRIPTION_GATEWAY_SECRET: 'fixture-gateway',
  FILE_DELIVERY_SECRET: secret,
});

const { default: access } = await import('./subscriptionx-core.js');

let catalogFile = {
  id: 'locked-50', objectKey: 'locked-50', name: 'Locked PDF', price: 9,
  is_premium: 1, category: 'Test', tags: '', folders: [], created_at: '2026-01-01T00:00:00Z',
};
let previewResponse = { status: 200, body: { totalPages: 50, previewPattern: '3-open-2-locked', cached: true } };
const calls = [];

globalThis.fetch = async (url, init = {}) => {
  const target = new URL(url);
  calls.push({ origin: target.origin, pathname: target.pathname, method: init.method || 'GET', body: init.body });
  if (target.origin === process.env.SUBSCRIPTION_WORKER_URL) {
    assert.equal(target.searchParams.get('action'), 'unlock_options');
    return Response.json({ options: [{ kind: 'individual', price: 9 }], message: '' });
  }
  assert.equal(target.origin, 'https://onlibry.mdhabibul12212141.workers.dev');
  if (target.pathname === '/internal/file') {
    assert.equal(init.headers.Authorization, 'Bearer ' + secret);
    assert.equal(target.searchParams.get('id'), 'locked-50');
    return Response.json(catalogFile);
  }
  if (target.pathname === '/internal/preview') {
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, 'Bearer ' + secret);
    assert.deepEqual(JSON.parse(init.body), { id: 'locked-50' });
    return Response.json(previewResponse.body, { status: previewResponse.status });
  }
  throw Error('Unexpected fetch: ' + url);
};

async function invoke(body, token, guestSample) {
  let status = 200, data;
  const response = {
    setHeader() { return this; },
    status(value) { status = value; return this; },
    json(value) { data = value; return this; },
    send(value) { data = value; return this; },
  };
  await access({
    method: 'POST',
    query: {},
    headers: token ? { authorization: 'Bearer ' + token } : {},
    body, guestSample,
  }, response);
  return { status, data };
}

// 1. Paid locked preview returns a signed URL to the cached preview PDF only.
const preview = await invoke({ action: 'file_delivery', id: 'locked-50', mode: 'preview' });
assert.equal(preview.status, 200, JSON.stringify(preview.data));
assert.equal(preview.data.totalPages, 50);
assert.equal(preview.data.previewPattern, '3-open-2-locked');
assert.equal(preview.data.sample, undefined);
assert.equal(preview.data.image, undefined);
assert.equal(preview.data.file.id, 'locked-50');
assert.equal(preview.data.options[0].price, 9);
const previewUrl = new URL(preview.data.url);
assert.equal(previewUrl.origin, 'https://onlibry.mdhabibul12212141.workers.dev');
assert.equal(previewUrl.pathname, '/preview/locked-50');
const [expiry, signature] = previewUrl.searchParams.get('grant').split('.');
assert.ok(Number(expiry) > Math.floor(Date.now() / 1000));
assert.equal(signature, createHmac('sha256', secret).update(JSON.stringify(['locked-50', 'preview', Number(expiry)])).digest('hex'));
assert.ok(!calls.some(call => call.pathname.startsWith('/view/')), 'gateway must not fetch the original PDF');
assert.equal(previewResponse.body.sample, undefined);

// 2. Repeating the preview request hits the same cache service and never fetches /view.
const before = calls.length;
const repeat = await invoke({ action: 'file_delivery', id: 'locked-50', mode: 'preview' });
assert.equal(repeat.status, 200);
assert.equal(repeat.data.totalPages, 50);
assert.ok(!calls.slice(before).some(call => call.pathname.startsWith('/view/')));

// 3. Free files receive a signed view grant, and guests can reopen the same file.
catalogFile = { ...catalogFile, is_premium: 0 };
const beforeFree = calls.length;
const free = await invoke({ action: 'file_delivery', id: 'locked-50', mode: 'preview' });
assert.equal(free.status, 200);
const freeUrl = new URL(free.data.url);
assert.equal(freeUrl.pathname, '/view/locked-50');
assert.ok(freeUrl.searchParams.get('grant'));
assert.ok(!calls.slice(beforeFree).some(call => call.pathname === '/internal/preview'));
let guestFile;
const sample = { claim: async (kind, id) => {
  assert.equal(kind, 'pdf');
  guestFile ??= id;
  return id === guestFile;
} };
assert.equal((await invoke({ action: 'file_delivery', id: 'locked-50', mode: 'view' }, null, sample)).status, 200);
assert.equal((await invoke({ action: 'file_delivery', id: 'locked-50', mode: 'preview' }, null, sample)).status, 200);
catalogFile = { ...catalogFile, id: 'second-file' };
const secondFile = await invoke({ action: 'file_delivery', id: 'locked-50', mode: 'view' }, null, sample);
assert.equal(secondFile.status, 403);
assert.equal(secondFile.data.code, 'GUEST_SAMPLE_USED');
assert.equal(secondFile.data.url, undefined);
catalogFile = { ...catalogFile, id: 'locked-50', is_premium: 1 };

// 4. Unsupported previews return a clear error and no Browser Run fallback.
previewResponse = { status: 413, body: { error: 'This PDF is too large to preview safely.' } };
const tooLarge = await invoke({ action: 'file_delivery', id: 'locked-50', mode: 'preview' });
assert.equal(tooLarge.status, 413);
assert.match(tooLarge.data.error, /too large to preview safely/i);

previewResponse = { status: 422, body: { error: 'This PDF is encrypted and cannot be previewed' } };
const encrypted = await invoke({ action: 'file_delivery', id: 'locked-50', mode: 'preview' });
assert.equal(encrypted.status, 422);
assert.match(encrypted.data.error, /encrypted and cannot be previewed/i);

previewResponse = { status: 200, body: { totalPages: 50, previewPattern: '3-open-2-locked', cached: true } };
const oldPageRequest = await invoke({ action: 'file_delivery', id: 'locked-50', mode: 'preview', previewPage: 4 });
assert.equal(oldPageRequest.status, 200);
assert.equal(oldPageRequest.data.image, undefined);
assert.equal(oldPageRequest.data.totalPages, 50);

console.log('File preview gateway tests passed: cached preview URL, no original PDF fetch, signed free views and guest quota, clear unsupported errors, no per-page images');
process.exit(0);
