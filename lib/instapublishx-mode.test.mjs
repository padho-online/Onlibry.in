// Current Affairs mode-exclusivity fixtures for InstaPublishX.
//
// Combined Post and Individual Post must never both generate/publish Current
// Affairs. The saved mode is checked by the same guard used at queue creation
// and at the final publish lock, so these fixtures exercise the real decision
// functions instead of the admin UI.
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_PROJECT_ID = 'demo-onlibry';
process.env.FIREBASE_CLIENT_EMAIL = 'fixture@demo-onlibry.iam.gserviceaccount.com';
process.env.FIREBASE_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' });
process.env.VERCEL_ENV = 'production';
process.env.INSTAGRAM_USER_ID = '123456789';

const {
  combinedCapacity, combinedGuardDecision, combinedSourceKey, individualGuardDecision
} = await import('./currentaffairs-plan.js');
const { firestore } = await import('./firebase-admin.js');
const { evaluateIndividualJobTx, stopBlockedIndividualTx } = await import('./currentaffairs-guard.js');

const document = (data, ref) => ({
  ref,
  exists: data !== undefined,
  data: () => data,
  get: (key) => key.split('.').reduce((value, part) => value?.[part], data)
});
const settings = (mode) => ({ exists: true, data: () => ({ mode }), get: (key) => (key === 'mode' ? mode : undefined) });
function tx(mode, docs = {}) {
  return {
    get: async (ref) => (ref.id === 'currentaffairs-settings' ? settings(mode) : document(docs[ref.path], ref))
  };
}

// 1. Combined parts: blocked only in Individual Post mode.
const part = {
  status: 'scheduled', scheduledAt: 0,
  combined: { batch: '2026-12-12', date: '2026-12-12', part: 1, total: 2, articleIds: ['a'] }
};
assert.deepEqual(combinedGuardDecision({ mode: 'combined', job: part }), { allow: true });
const blockedPart = combinedGuardDecision({ mode: 'individual', job: part });
assert.equal(blockedPart.block, true);
assert.equal(blockedPart.reason, 'individual-mode');
assert.match(blockedPart.message, /Individual Post mode/);
// A part that already reached Instagram/Facebook keeps its history and finishes.
assert.deepEqual(combinedGuardDecision({ mode: 'individual', job: { ...part, mediaId: '123' } }), { allow: true });
assert.deepEqual(combinedGuardDecision({
  mode: 'individual', job: { ...part, platforms: { instagram: { status: 'publishing' } } }
}), { allow: true });
assert.deepEqual(combinedGuardDecision({ mode: 'individual', job: { status: 'scheduled' } }), { allow: true });

// 2. The same gate at the publishing lock (the function scheduler-core calls).
const lock = async (mode, job) => evaluateIndividualJobTx(tx(mode), job);
assert.equal((await lock('individual', part)).reason, 'individual-mode');
assert.equal((await lock('combined', part)).allow, true);
assert.equal((await lock('individual', { ...part, mediaId: '123' })).allow, true);

// Individual Current Affairs jobs stay blocked while Combined Post is saved,
// including jobs identified only by their canonical source key.
assert.equal((await lock('combined', { status: 'scheduled', sourceKey: 'currentaffairs:101:1' })).reason, 'combined-mode');
assert.equal((await lock('individual', { status: 'scheduled', sourceKey: 'currentaffairs:101:1' })).allow, true);
assert.equal((await lock('combined', { status: 'scheduled', sourceKey: 'blog:normal-post' })).allow, true);
assert.equal(individualGuardDecision({ mode: 'combined', record: { kind: 'currentaffairs', identity: '101' } }).reason, 'combined-mode');
assert.equal(individualGuardDecision({ mode: 'individual', record: { kind: 'currentaffairs', identity: '101' } }).allow, true);

// 3. Mode switch: an incompatible part is cancelled and its articles released,
// while published history and other batches are never touched.
function stopFixture() {
  const jobRef = firestore.collection('instagramSchedule').doc('combined-fixture');
  const claims = {
    a: { status: 'detected', combined: { batch: '2026-12-12', part: 1, status: 'queued' } },
    b: { status: 'detected', combined: { batch: '2026-12-12', part: 2, status: 'queued' } },
    c: { status: 'detected', combined: { batch: '2026-12-12', part: 1, status: 'published' } }
  };
  const paths = Object.fromEntries(Object.entries(claims).map(([id, data]) => [`instagramDetect/${id}`, data]));
  const updates = [];
  const update = (ref, fields) => { updates.push({ path: ref.path, fields }); };
  const fake = {
    get: async (ref) => document(paths[ref.path], ref),
    getAll: async (...refs) => refs.map((ref) => document(paths[ref.path], ref)),
    update
  };
  return { jobRef, claims, paths, updates, fake };
}

{
  const { jobRef, updates, fake } = stopFixture();
  const current = {
    status: 'scheduled', nextAt: 0, scheduledAt: 0,
    combined: { batch: '2026-12-12', part: 1, total: 2, articleIds: ['a', 'b', 'c'] }
  };
  const decision = { block: true, reason: 'individual-mode', message: 'Individual Post mode is on. This combined Current Affairs part was not published.' };
  const result = await stopBlockedIndividualTx(fake, jobRef, current, decision, 1000);
  assert.equal(result.block, true, 'the decision must be reported to the scheduler');
  const job = updates.find((row) => row.path === jobRef.path);
  assert.ok(job, 'the incompatible part must be cancelled');
  assert.equal(job.fields.status, 'cancelled');
  assert.equal(job.fields.nextAt, 8640000000000000);
  assert.equal(job.fields.combined.released, true);
  // Only the claim from this batch and part is released.
  const released = updates.map((row) => row.path).filter((path) => path !== jobRef.path);
  assert.deepEqual(released, ['instagramDetect/a']);
  assert.equal('combined' in updates.find((row) => row.path === 'instagramDetect/a').fields, true);
  // The other part (b) and the already-published claim (c) keep their history.
  assert.equal(updates.some((row) => row.path === 'instagramDetect/b'), false);
  assert.equal(updates.some((row) => row.path === 'instagramDetect/c'), false);
}

{
  // A part that may have reached a platform is never cancelled or rewritten.
  const { jobRef, updates, fake } = stopFixture();
  const current = {
    status: 'processing',
    combined: { batch: '2026-12-12', part: 1, total: 1, articleIds: ['a'] },
    platforms: { instagram: { status: 'uncertain' } }
  };
  assert.equal(await stopBlockedIndividualTx(fake, jobRef, current,
    { block: true, reason: 'individual-mode', message: 'x' }, 1000), null);
  assert.equal(updates.length, 0);
}

// 4. Deterministic combined identities and template-derived capacity.
assert.equal(combinedSourceKey('2026-12-12', 3), 'currentaffairs-combined:2026-12-12:part:3');
assert.equal(combinedSourceKey('2026-12-12', 3), combinedSourceKey('2026-12-12', '3'));
assert.notEqual(combinedSourceKey('2026-12-12', 3), combinedSourceKey('2026-12-12', 4));
assert.notEqual(combinedSourceKey('2026-12-12', 3), combinedSourceKey('2026-12-13', 3));
assert.match(combinedSourceKey('2026-12-12', 1), /^currentaffairs-combined:\d{4}-\d{2}-\d{2}:part:\d+$/);

assert.equal(combinedCapacity({ maxSlides: 10 }), 8);
assert.equal(combinedCapacity({ maxSlides: 6 }), 4);
assert.equal(combinedCapacity({ maxSlides: 3 }), 1);
assert.equal(combinedCapacity({ maxSlides: '10' }), 8);
assert.throws(() => combinedCapacity({ maxSlides: 2 }), /room for a cover/);
assert.throws(() => combinedCapacity({ maxSlides: 0 }), /Invalid slide limit/);
assert.throws(() => combinedCapacity({ maxSlides: 11 }), /Invalid slide limit/);
assert.throws(() => combinedCapacity({}), /Invalid slide limit/);

// The capacity must come from the selected template, never a hardcoded count,
// and reconcileCombined must apply the saved mode gate.
const combined = readFileSync(new URL('./currentaffairs-combined.js', import.meta.url), 'utf8');
assert.match(combined, /combinedCapacity\(pack\)/, 'part capacity must be template derived');
assert.doesNotMatch(combined, /capacityOf\(/, 'the old local capacity helper must not return');
assert.match(combined, /settings\.mode!=='combined'/, 'reconcileCombined must check the saved mode');
assert.match(combined, /stopBlockedIndividual\(snapshot\.ref/, 'reconcileCombined must stop incompatible parts');
// Generation boundary: a tick that observed Combined mode may not write a plan
// after the admin switched to Individual Post.
assert.match(combined, /current\.get\('mode'\)!=='combined'/, 'createPlan must re-check the saved mode in its transaction');
// A failed or blocked part is cancelable on a mode switch, published parts are not.
assert.match(combined, /\['scheduled','draft','failed','blocked'\]/, 'cancelPart must include failed and blocked parts');

console.log('InstaPublishX Current Affairs mode fixtures passed');
