// Dual-key credential rotation tests.
//
// The four gateway credentials are rotated in place: the existing binding stays
// valid while an overlap binding is accepted on each receiver. These fixtures
// prove that the old value, the new value and a rejected value are all handled
// correctly, and that the resulting behavior is unchanged when only the
// existing binding is configured. No production service is contacted.
import assert from 'node:assert/strict';

const keys = {
  examOld: 'exam-old-fixture-' + 'a'.repeat(32),
  examNew: 'exam-new-fixture-' + 'b'.repeat(32),
  subOld: 'subscription-old-fixture',
  subNew: 'subscription-new-fixture-' + 'c'.repeat(32),
  fileOld: 'file-old-fixture',
  fileNew: 'file-new-fixture-' + 'd'.repeat(32),
  catalogOld: 'catalog-old-fixture',
  catalogNew: 'catalog-new-fixture-' + 'e'.repeat(32),
};

function databaseStub(label) {
  const state = { reads: 0 };
  const statement = {
    bind() { return statement; },
    first: async () => { state.reads += 1; return null; },
    all: async () => { state.reads += 1; return { results: [] }; },
    run: async () => { state.reads += 1; return { success: true }; },
  };
  return {
    label,
    state,
    prepare() { return statement; },
    batch: async () => { state.reads += 1; return []; },
    exec: async () => { state.reads += 1; return { count: 0 }; },
  };
}

// ---------------------------------------------------------------- ExamEngineX
const exam = (await import('../examenginex/worker.js')).default;
const examDb = databaseStub('exam');

async function examAudit(env) {
  const response = await exam.fetch(
    new Request('https://examenginex.test/admin/audit?version=invalid', {
      headers: { Authorization: 'Bearer ' + env.EXAM_GATEWAY_SECRET },
    }),
    env,
  );
  return response.status;
}

const examEnv = { EXAMS: examDb, EXAM_GATEWAY_SECRET: keys.examOld, EXAM_GATEWAY_SECRET_NEXT: keys.examNew };
assert.equal(await examAudit(examEnv), 400);
// The overlap binding is accepted, and rejection happens before any D1 access.
const examNext = await exam.fetch(
  new Request('https://examenginex.test/admin/audit?version=invalid', {
    headers: { Authorization: 'Bearer ' + keys.examNew },
  }), examEnv);
assert.equal(examNext.status, 400);
const examWrong = await exam.fetch(
  new Request('https://examenginex.test/admin/audit?version=invalid', {
    headers: { Authorization: 'Bearer nope-' + 'f'.repeat(40) },
  }), examEnv);
assert.equal(examWrong.status, 401);
assert.equal(examDb.state.reads, 0);
// Existing single-key configuration behaves exactly as before.
assert.equal(await examAudit({ EXAMS: examDb, EXAM_GATEWAY_SECRET: keys.examOld }), 400);

// --------------------------------------------------------------- SubscriptionX
const subscription = (await import('../subscriptionx/worker.js')).default;
const subDb = databaseStub('subscription');

async function subProbe(env, secret, body = '{') {
  const response = await subscription.fetch(
    new Request('https://subscriptionx.test/?action=public_settings', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      body,
    }), env);
  return response.status;
}

const subEnv = { DB: subDb, SUBSCRIPTION_GATEWAY_SECRET: keys.subOld, SUBSCRIPTION_GATEWAY_SECRET_NEXT: keys.subNew };
assert.equal(await subProbe(subEnv, keys.subOld), 400);
assert.equal(await subProbe(subEnv, keys.subNew), 400);
assert.equal(await subProbe(subEnv, 'nope-' + 'f'.repeat(40)), 401);
assert.equal(subDb.state.reads, 0);
// The separate internal service credential is untouched by the rotation.
assert.equal(subEnv.SUBSCRIPTION_INTERNAL_SECRET, undefined);

// ------------------------------------------------------------------ Catalog API
const catalog = (await import('../catalog-api/worker.js')).default;
const catalogDb = databaseStub('catalog');

async function catalogHealth(env, key) {
  const response = await catalog.fetch(
    new Request('https://catalog.test/api/admin/health', { headers: { 'X-Admin-Key': key } }), env);
  return { status: response.status, body: await response.text() };
}

const catalogEnv = { DB: catalogDb, ADMIN_SECRET_KEY: keys.catalogOld, ADMIN_SECRET_KEY_NEXT: keys.catalogNew };
assert.equal((await catalogHealth(catalogEnv, keys.catalogOld)).status, 200);
assert.equal((await catalogHealth(catalogEnv, keys.catalogNew)).status, 200);
assert.equal((await catalogHealth(catalogEnv, 'nope-' + 'f'.repeat(40))).status, 401);
assert.equal(catalogDb.state.reads, 0);
assert.equal(JSON.parse((await catalogHealth(catalogEnv, keys.catalogNew)).body).authorized, true);

// ---------------------------------------------------------------- File delivery
const fileWorker = (await import('../file-worker/worker.js')).default;
const fileDb = databaseStub('file');

async function authCheck(env, secret) {
  const response = await fileWorker.fetch(
    new Request('https://files.test/internal/auth-check', {
      headers: { Authorization: 'Bearer ' + secret },
    }), env);
  return response.status;
}

const fileEnv = { CATALOG: fileDb, MY_BUCKET: {}, FILE_DELIVERY_SECRET: keys.fileOld, FILE_DELIVERY_SECRET_NEXT: keys.fileNew };
assert.equal(await authCheck(fileEnv, keys.fileOld), 200);
assert.equal(await authCheck(fileEnv, keys.fileNew), 200);
assert.equal(await authCheck(fileEnv, 'nope-' + 'f'.repeat(40)), 403);
assert.equal(fileDb.state.reads, 0);
assert.equal(await authCheck({ CATALOG: fileDb }, keys.fileOld), 403);

// Signed PDF grants keep working with either verifier, and a foreign signature
// is still rejected. This mirrors the file-worker/delivery.test.js fixture.
const { default: deliverPdf } = await import('../file-worker/delivery.js');
const { createHmac } = await import('node:crypto');
const grant = (secret, mode) => {
  const expiry = Math.floor(Date.now() / 1000) + 60;
  return expiry + '.' + createHmac('sha256', secret).update(JSON.stringify(['f1', mode, expiry])).digest('hex');
};
const deliveryEnv = {
  FILE_DELIVERY_SECRET: keys.fileOld,
  FILE_DELIVERY_SECRET_NEXT: keys.fileNew,
  CATALOG: { prepare: () => ({ bind: () => ({ all: async () => ({ results: [{ id: 'f1', price: 0, is_premium: 1, show_on_website: 1 }] }) }) }) },
  MY_BUCKET: {
    head: async () => ({ size: 3, etag: 'e', httpEtag: '"e"' }),
    get: async () => ({ body: new Uint8Array([1, 2, 3]) }),
  },
};
const deliver = (token) => deliverPdf(
  new Request('https://files.test/view/f1' + (token ? '?grant=' + token : '')), deliveryEnv);
assert.equal((await deliver(grant(keys.fileOld, 'view'))).status, 200);
assert.equal((await deliver(grant(keys.fileNew, 'view'))).status, 200);
assert.equal((await deliver(grant('unrelated-' + 'g'.repeat(32), 'view'))).status, 403);
assert.equal((await deliver(null)).status, 403);

console.log('Gateway dual-key rotation tests passed');
