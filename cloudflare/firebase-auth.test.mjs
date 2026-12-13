import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { routeBooks } from '../booksenginex/api.mjs';
import { processRazorpayWebhook } from '../lib/razorpay-webhook.js';
import { responseAdapter } from './http.js';

const project = 'demo-onlibry-phase2';
const authHost = '127.0.0.1:9199';
const dbHost = '127.0.0.1:8180';
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
Object.assign(process.env, {
  FIREBASE_AUTH_EMULATOR_HOST: authHost,
  FIRESTORE_EMULATOR_HOST: dbHost,
  FIREBASE_PROJECT_ID: project,
  FIREBASE_CLIENT_EMAIL: `emulator@${project}.iam.gserviceaccount.com`,
  FIREBASE_PRIVATE_KEY: privateKey,
  ONLIBRY_FIRESTORE_REST: 'true',
  ONLIBRY_FRESH_COMMERCIAL: 'false',
  RAZORPAY_KEY_ID: 'rzp_test_fixture',
  RAZORPAY_KEY_SECRET: 'fixture-only',
  D1_API_URL: 'https://catalog.migration.test',
});

const { auth, firestore } = await import('../lib/firebase-admin.js');
const { verifyIndexXAdmin } = await import('../lib/indexx-auth.js');
const localFetch = globalThis.fetch;
firestore.client.tokenProvider = async () => 'owner';
firestore.client.fetchImpl = (input, options) => {
  const url = new URL(input);
  assert.equal(url.origin, 'https://firestore.googleapis.com');
  return localFetch('http://' + dbHost + url.pathname + url.search, options);
};
const verify = token => verifyIndexXAdmin({ headers: token ? { authorization: 'Bearer ' + token } : {} });
async function signUp() {
  const result = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fixture`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `${randomUUID()}@example.test`, password: 'Fixture-test-password', returnSecureToken: true }),
  });
  assert.equal(result.status, 200);
  return result.json();
}

async function exercise() {
  const [admin, regular, denied] = await Promise.all([signUp(), signUp(), signUp()]);
  process.env.INDEXX_ADMIN_UIDS = `${admin.localId},${denied.localId}`;
  await Promise.all([
    firestore.collection('users').doc(admin.localId).set({ isAdmin: true }),
    firestore.collection('users').doc(regular.localId).set({ isAdmin: true }),
    firestore.collection('users').doc(denied.localId).set({ isAdmin: false }),
  ]);
  assert.equal((await auth.verifyIdToken(regular.idToken, true)).uid, regular.localId);
  assert.deepEqual(await verify(), { allowed: false, status: 401 });
  assert.equal((await verify(admin.idToken)).uid, admin.localId);
  assert.deepEqual(await verify(regular.idToken), { allowed: false, status: 403 });
  assert.deepEqual(await verify(denied.idToken), { allowed: false, status: 403 });
  const booksSql = new DatabaseSync(':memory:');
  try {
    const migrations = new URL('../subscriptionx/migrations/', import.meta.url);
    for (const name of readdirSync(migrations).filter(file => /^\d{4}_.+\.sql$/.test(file)).sort()) {
      booksSql.exec(readFileSync(new URL(name, migrations), 'utf8'));
    }
    const db = {
      prepare(sql) {
        return {
          bind(...params) {
            return {
              first: () => booksSql.prepare(sql).get(...params),
              run: () => ({ meta: booksSql.prepare(sql).run(...params) }),
            };
          },
        };
      },
    };
    const create = token => routeBooks(new Request('http://localhost/api/books?action=create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify({ title: 'Authenticated fixture', slug: 'authenticated-fixture' }),
    }), { db, enabled: true, verifyAdmin: verifyIndexXAdmin });
    assert.equal((await create()).status, 401);
    assert.equal((await create(regular.idToken)).status, 403);
    const created = await create(admin.idToken);
    assert.equal(created.status, 201);
    const { id } = await created.json();
    assert.equal(booksSql.prepare('SELECT updated_by FROM books_catalog WHERE id=?').get(id).updated_by, admin.localId);
  } finally {
    booksSql.close();
  }
  await auth.updateUser(admin.localId, { disabled: true });
  assert.deepEqual(await verify(admin.idToken), { allowed: false, status: 401 });
  console.log('Firebase emulator passed sign-in, allowlist, REST role checks, Books draft creation and disabled-account rejection');
  if (process.argv.includes('--auth-only')) return;

  const { settleOrderPayment } = await import('../lib/payment-core.js');
  const orderId = 'order_' + randomUUID().replaceAll('-', '');
  const paymentId = 'pay_' + randomUUID().replaceAll('-', '');
  const intent = firestore.collection('paymentIntents').doc(orderId);
  const grant = firestore.collection('entitlementGrants').doc(paymentId);
  const purchase = firestore.collection('purchases').doc(paymentId);
  await intent.set({ orderId, uid: regular.localId, amountPaise: 1900, amountInr: 19, currency: 'INR',
    status: 'created', kind: 'items', items: [{ type: 'file', id: 'fixture-file' }] });
  const signedBody = Buffer.from(JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { order_id: orderId, id: paymentId } } } }));
  const secret = 'fixture-webhook';
  const signature = createHmac('sha256', secret).update(signedBody).digest('hex');
  const request = new Request('https://migration.test/api/razorpay-webhook', { method: 'POST' });
  let amount = 2000;
  let providerReads = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async input => {
    const url = new URL(input);
    if (url.href === `https://api.razorpay.com/v1/payments/${paymentId}`) {
      providerReads++;
      return Response.json({ id: paymentId, order_id: orderId, amount, status: 'captured', captured: true, currency: 'INR' });
    }
    if (url.origin === 'https://catalog.migration.test') return Response.json({ success: true });
    throw Error('Outbound requests are blocked for settlement fixtures');
  };
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt === 1) amount = 1900;
      const { res, response } = responseAdapter(request);
      await processRazorpayWebhook({ body: signedBody, signature, secret, settle: settleOrderPayment }, res);
      assert.equal(response().status, 200);
      assert.equal((await grant.get()).exists, attempt > 0);
    }
    assert.equal(providerReads, 2);
    assert.equal((await purchase.get()).data()?.status, 'granted');
    assert.equal((await intent.get()).data()?.paymentId, paymentId);
    const user = await firestore.collection('users').doc(regular.localId).get();
    assert.deepEqual(user.data().purchasedFiles, ['fixture-file']);
    console.log('Signed webhook and real settlement code passed amount mismatch, one entitlement and replay against the Firestore emulator');
  } finally {
    globalThis.fetch = realFetch;
  }

  process.env.VERCEL_ENV = 'preview';
  process.env.INDEXX_ADMIN_UIDS = regular.localId;
  process.env.INSTAGRAM_USER_ID = '98765';
  process.env.INSTAGRAM_ACCESS_TOKEN = 'isolated-mock-token';
  const { queue, tick } = await import('../lib/scheduler-core.js');
  const fixtureJob = {
    sourceKey: 'blog:migration-' + randomUUID(), uid: regular.localId,
    urls: ['https://res.cloudinary.com/fixture/slide-1.png', 'https://res.cloudinary.com/fixture/slide-2.png'],
    caption: 'Synthetic carousel', status: 'scheduled', nextAt: Date.now() - 1000,
    phase: 'create', children: [], containerId: '', automaticPublishing: true,
  };
  const job = queue().doc('carousel-' + randomUUID());
  await job.set(fixtureJob);
  let media = 0;
  let publishes = 0;
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://graph.facebook.com');
    assert.equal(options.headers.Authorization, 'Bearer isolated-mock-token');
    if (url.pathname === '/98765/media') {
      assert.equal(options.method, 'POST');
      ++media;
      assert.equal(options.body.get(media === 3 ? 'media_type' : 'is_carousel_item'), media === 3 ? 'CAROUSEL' : 'true');
      return Response.json({ id: String(15000 + media) });
    }
    if (url.pathname === '/98765/media_publish') {
      publishes++;
      assert.equal(options.body.get('creation_id'), '15003');
      return Response.json({ id: '18001' });
    }
    if (url.pathname === '/18001') return Response.json({ id: '18001', permalink: 'https://www.instagram.com/p/fixture/' });
    assert.match(url.pathname, /^\/1500[1-3]$/);
    return Response.json({ status_code: 'FINISHED' });
  };
  try {
    for (let phase = 0; phase < 6; phase++) assert.equal((await tick()).processed, job.id);
    const publishing = await Promise.all([tick(), tick()]);
    assert.equal(publishing.filter(value => value.processed === job.id).length, 1);
    assert.equal((await job.get()).data().status, 'published');
    assert.equal((await tick()).idle, true);
    await queue().doc('duplicate-' + randomUUID()).set(fixtureJob);
    assert.equal((await tick()).blocked, true);
    assert.equal(media, 3);
    assert.equal(publishes, 1);
    console.log('Automatic carousel publishing fixture passed against Firestore and mocked Meta, including concurrent callbacks and replay');
  } finally {
    globalThis.fetch = realFetch;
  }
}

try {
  await exercise();
} finally {
  await auth.app.delete();
}
