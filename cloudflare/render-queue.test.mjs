import assert from 'node:assert/strict';
import { coverId, createRenderQueue, RenderCapacityError, RenderTimeoutError, retryRenderAt } from './render-queue.js';

function bucketFixture() {
  const objects = new Map();
  let version = 0;
  return {
    async get(key) {
      const object = objects.get(key);
      return object ? { etag: object.etag, json: async () => JSON.parse(object.body) } : null;
    },
    async put(key, body, { onlyIf }) {
      const current = objects.get(key);
      if (onlyIf.etagMatches && current?.etag !== onlyIf.etagMatches) return null;
      if (onlyIf.etagDoesNotMatch === '*' && current) return null;
      const object = { body, etag: String(++version) };
      objects.set(key, object);
      return object;
    },
  };
}

let now = Date.UTC(2026, 11, 10, 1);
const bucket = bucketFixture();
const first = createRenderQueue(bucket, () => now);
const second = createRenderQueue(bucket, () => now);
const duplicate = await coverId('A title', 'blog');
await Promise.all([first.enqueue(duplicate, 'A title', 'blog'), second.enqueue(duplicate, 'A title', 'blog')]);
const another = await coverId('Another title', 'blog');
await second.enqueue(another, 'Another title', 'blog');
const reservations = await Promise.allSettled([first.reserve({ covers: true }), second.reserve({ covers: true })]);
assert.equal(reservations.filter(result => result.status === 'fulfilled').length, 1);
const lease = reservations.find(result => result.status === 'fulfilled').value;
assert.deepEqual((await first.ready(lease)).map(job => job.id), [duplicate, another]);
await first.complete(lease, duplicate, new RenderCapacityError(now + 45_000));
await first.complete(lease, another);
assert.deepEqual(await second.ready(lease), []);
await first.release(lease, true);
await assert.rejects(second.reserve(), error => error.retryAt === now + 21_000);
now += 61_000;
const recovered = await second.reserve({ covers: true });
assert.equal((await first.ready(recovered))[0].attempts, 1);
await assert.rejects(first.complete(lease, duplicate), RenderCapacityError);
await second.complete(recovered, duplicate);
await second.release(recovered, false);
await assert.rejects(first.reserve(), RenderCapacityError);
now += 120_001;
assert.equal(await first.reserve({ covers: true }), undefined);
assert.equal(retryRenderAt(new Error('Permanent'), 1, now), null);
assert.ok(retryRenderAt(new RenderTimeoutError(now + 21_000), 1, now) >= now + 60_000);

// Simulated representative day. Durations are fixture inputs, not measurements.
const workloads = [
  ...Array.from({ length: 5 }, () => ['Instagram carousel', 18_000]),
  ...Array.from({ length: 2 }, () => ['Combined Current Affairs', 24_000]),
  ...Array.from({ length: 8 }, () => ['PDF', 3_000]),
  ...Array.from({ length: 3 }, () => ['Word document', 7_000]),
];
now = Date.UTC(2026, 11, 11, 2);
const daily = createRenderQueue(bucketFixture(), () => now);
let sessions = 0;
for (const [kind, milliseconds] of workloads) {
  assert.ok(kind);
  const task = await daily.reserve();
  now += milliseconds;
  await daily.release(task, true);
  now = Math.max(now, task.started + 21_000);
  sessions++;
}
for (let start = 0; start < 30; start += 6) {
  for (let i = start; i < start + 6; i++) await daily.enqueue(await coverId(`Fixture ${i}`, 'blog'), `Fixture ${i}`, 'blog');
  const batch = await daily.reserve({ covers: true });
  const jobs = await daily.ready(batch);
  assert.equal(jobs.length, 6);
  for (const job of jobs) await daily.complete(batch, job.id);
  now += 12_000;
  await daily.release(batch, true);
  now = batch.started + 21_000;
  sessions++;
}
assert.equal(sessions, 23);
// Abandoned sessions are charged pessimistically and eventually stop new launches.
for (let i = 0; i < 2; i++) {
  const session = await daily.reserve();
  await daily.release(session, false);
  now += 121_000;
}
// The remaining budget is usable; a session reserves only what is left today.
const partial = await daily.reserve();
assert.equal(partial.charge, 102_000);
assert.equal(partial.until - partial.started, 102_000);
now += 5_000;
await daily.release(partial, true);
now = partial.started + 21_000;
const nearEnd = await daily.reserve();
assert.equal(nearEnd.charge, 97_000);
now += 2_000;
await daily.release(nearEnd, true);
now = nearEnd.started + 21_000;
const last = await daily.reserve();
assert.equal(last.charge, 95_000);
await daily.release(last, false);
now += 121_000;
await assert.rejects(daily.reserve(), error => error.retryAt === Date.UTC(2026, 11, 12));
console.log('Persistent render coordinator passed: concurrent dedupe, lease recovery, backoff, mixed workload and free-budget enforcement');
