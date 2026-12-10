import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const origin = new URL(process.argv[2]).origin;
assert.match(origin, /^https:\/\/onlibry-web\.[a-z0-9-]+\.workers\.dev$/);

const cover = (title, category = 'blog') => {
  const url = new URL('/api/render', origin);
  url.search = new URLSearchParams({ og: '1', title, category });
  return fetch(url, { redirect: 'error', signal: AbortSignal.timeout(18000) });
};

async function png(response) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get('x-robots-tag') || '', /noindex/);
  const image = Buffer.from(await response.arrayBuffer());
  assert.deepEqual([...image.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1200, 630]);
  return image;
}

await png(await cover('Migration fixture current affairs', 'currentaffairs'));
const id = crypto.randomUUID();
const titles = [1, 2, 3, 1].map(index => `Synthetic cold burst ${id} cover ${index}`);
const burst = await Promise.all(titles.map(title => cover(title)));
const initial = burst.map(result => result.status);
const results = await Promise.all(burst.map(async (result, index) => {
  if (result.status === 200) return png(result);
  assert.equal(result.status, 503);
  const seconds = Number(result.headers.get('retry-after'));
  assert.ok(seconds > 0 && seconds <= 120);
  await delay((seconds + 1) * 1000);
  return png(await cover(titles[index]));
}));
assert.deepEqual(results[0], results[3]);
assert.notDeepEqual(results[0], results[1]);
assert.deepEqual(await png(await cover(titles[0])), results[0]);
console.log(`Prebuilt and persistent PNG cover checks passed. Concurrent first responses: ${initial.join(', ')}. Duplicate and cached responses matched.`);
