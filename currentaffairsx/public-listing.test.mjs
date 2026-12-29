// Public listing, sitemap and legacy API regression for CurrentAffairsX.
// Uses an in-memory SQLite replica of the CAX D1 schema with more than 1,000
// published articles; no production D1 or network resources are touched.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { publicArticles } from './public.js';
import { ALL_CATEGORIES } from '../lib/currentaffairs-categories.js';

const sql = new DatabaseSync(':memory:');
for (const file of ['schema.sql', 'migration-v5.sql', 'migration-daily-generation.sql', 'migration-retention.sql', 'migration-canonical-v6.sql']) {
  sql.exec(readFileSync(new URL(file, import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
}

const db = {
  prepare(query) {
    const bind = (...params) => ({
      first: async () => sql.prepare(query).get(...params) ?? null,
      all: async () => ({ results: sql.prepare(query).all(...params) }),
      run: async () => ({ meta: { changes: sql.prepare(query).run(...params).changes } })
    });
    return { ...bind(), bind };
  },
  batch: async (statements) => statements.map((statement) => statement.run())
};

const publishedCount = 1100;
const draftCount = 8;
const base = Date.UTC(2026, 0, 1, 0, 0, 0);
const insert = sql.prepare(`INSERT INTO articles
  (id, slug, title, description, category, body, mcqs, source, status, published, updated)
  VALUES (?, ?, ?, ?, ?, ?, '[]', 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1', ?, ?, ?)`);
const image = sql.prepare('INSERT OR REPLACE INTO release_images(id, images) VALUES (?, ?)');
sql.exec('BEGIN');
for (let i = 1; i <= publishedCount; i += 1) {
  const stamp = new Date(base + i * 60000).toISOString().replace('T', ' ').slice(0, 19);
  const category = ALL_CATEGORIES[(i - 1) % ALL_CATEGORIES.length];
  insert.run(String(i), `cax-article-${i}`, `Current Affairs Story ${i}`, `Description ${i}`, category,
    `## Heading\n\nBody ${i}`, 'published', stamp, stamp);
  if (i % 10 === 0) image.run(String(i), JSON.stringify([`https://www.pib.gov.in/image-${i}.jpg`]));
}
for (let i = 1; i <= draftCount; i += 1) {
  const stamp = new Date(base + (publishedCount + i) * 60000).toISOString().replace('T', ' ').slice(0, 19);
  insert.run(`draft-${i}`, `cax-draft-${i}`, `Draft Story ${i}`, `Draft description ${i}`, ALL_CATEGORIES[0],
    'Draft body', 'draft', null, stamp);
}
sql.exec('COMMIT');

async function get(path) {
  const response = await publicArticles(new URL('https://cax.test' + path), db, {});
  return { status: response.status, data: await response.json() };
}

// Legacy default and legacy listing keep their array response shape and remain
// limited to the historical 1,000-row window.
let response = await get('/public?view=listing&limit=1000');
assert.equal(response.status, 200);
assert.ok(Array.isArray(response.data));
assert.equal(response.data.length, 1000);
assert.ok(response.data.every((row) => !/^cax-draft-/.test(row.slug)));
assert.ok('description' in response.data[0]);

// Canonical listing: 24 per page, projection omits bodies/MCQs, and cursors
// walk the full catalog without duplicates or gaps.
response = await get('/public?view=cax-listing');
assert.equal(response.status, 200);
assert.equal(response.data.view, 'cax-listing');
assert.equal(response.data.pageSize, 24);
assert.equal(response.data.total, publishedCount);
assert.equal(response.data.totalPages, Math.ceil(publishedCount / 24));
assert.equal(response.data.items.length, 24);
assert.equal(response.data.hasMore, true);
assert.ok(response.data.nextCursor);
for (const row of response.data.items) {
  assert.equal('body' in row, false);
  assert.equal('mcqs' in row, false);
}

const seen = new Set();
let cursor = '';
let pages = 0;
do {
  const query = `/public?view=cax-listing&limit=24${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
  const page = await get(query);
  assert.equal(page.status, 200);
  const remaining = publishedCount - seen.size;
  assert.equal(page.data.items.length, Math.min(page.data.pageSize, remaining));
  for (const row of page.data.items) {
    assert.equal(seen.has(row.id), false, `duplicate article ${row.id}`);
    seen.add(row.id);
    assert.equal(/^draft-/.test(row.id), false);
  }
  cursor = page.data.nextCursor || '';
  pages += 1;
  assert.ok(pages < 100, 'listing cursor did not terminate');
} while (cursor);
assert.equal(seen.size, publishedCount);
assert.ok(seen.has('1100'), 'article beyond the old 1,000 row limit is listed');
assert.equal(seen.has(String(publishedCount + 1)), false);

// Page-based pagination still works and matches cursor ordering.
const page1 = await get('/public?view=cax-listing&page=1&limit=24');
const page2 = await get('/public?view=cax-listing&page=2&limit=24');
assert.equal(page1.data.items[0].id, '1100');
assert.equal(page2.data.items[0].id, String(1100 - 24));
assert.equal(page1.data.total, page2.data.total);

// Search, category, date and sort filters operate across the full catalog.
response = await get('/public?view=cax-listing&search=Story%201099');
assert.equal(response.status, 200);
assert.equal(response.data.total, 1);
assert.equal(response.data.items[0].id, '1099');

response = await get('/public?view=cax-listing&search=Current%20Affairs%20Story&limit=48');
assert.equal(response.data.total, publishedCount, 'search is not clipped to the first 1,000 rows');
assert.ok(response.data.today === undefined);

const category = ALL_CATEGORIES[3];
response = await get(`/public?view=cax-listing&category=${encodeURIComponent(category)}&limit=24`);
assert.ok(response.data.total > 0);
assert.ok(response.data.items.every((row) => row.category === category));

const day = '2026-01-01';
response = await get(`/public?view=cax-listing&date=${day}&limit=48`);
assert.ok(response.data.total > 0);
assert.ok(response.data.items.every((row) => row.published.startsWith(day)));

response = await get('/public?view=cax-listing&sort=oldest&limit=24');
assert.equal(response.data.items[0].id, '1');
response = await get('/public?view=cax-listing&sort=title&limit=24');
assert.ok(response.data.items.every((row, index, rows) => index === 0 || rows[index - 1].title.localeCompare(row.title, undefined, { sensitivity: 'base' }) <= 0));
response = await get('/public?view=cax-listing&page=9999');
assert.equal(response.status, 200);
assert.deepEqual(response.data.items, []);

for (const bad of ['/public?view=cax-listing&sort=random', '/public?view=cax-listing&date=2026-99-99',
  '/public?view=cax-listing&cursor=not-json', '/public?view=cax-listing&filter=unknown']) {
  const invalid = await get(bad);
  assert.equal(invalid.status, 400, bad);
  assert.ok(invalid.data.error);
}
assert.equal((await get('/public?view=cax-listing&limit=24&dateFrom=2026-02-01&dateTo=2026-01-01')).status, 400);

// Sitemap projection walks the full catalog through keyset cursors and omits
// drafts and body content.
const sitemap = new Set();
let after = null;
for (let guard = 0; guard < 10; guard += 1) {
  const query = '/public?view=sitemap&limit=400' +
    (after ? `&afterPublished=${encodeURIComponent(after.published)}&afterId=${encodeURIComponent(after.id)}` : '');
  const page = await get(query);
  assert.equal(page.status, 200);
  assert.equal(page.data.view, 'sitemap');
  assert.ok(Array.isArray(page.data.categories));
  for (const row of page.data.items) {
    assert.equal(sitemap.has(row.id), false);
    sitemap.add(row.id);
    assert.equal(/^draft-/.test(row.id), false);
    assert.equal('body' in row, false);
    assert.equal('mcqs' in row, false);
    assert.ok('category' in row);
    assert.ok('images' in row);
  }
  after = page.data.next;
  if (!after) break;
}
assert.equal(sitemap.size, publishedCount);
assert.ok(sitemap.has('1100'));
assert.equal((await get('/public?view=sitemap&afterPublished=bad&afterId=x')).status, 400);

// Slug and ids contracts: published article resolves, draft/missing is a real
// 404, and ids preserves requested order and supports lightweight projection.
response = await get('/public?slug=cax-article-1100');
assert.equal(response.status, 200);
assert.equal(response.data.id, '1100');
assert.ok(response.data.body.includes('Body 1100'));
assert.equal((await get('/public?slug=cax-draft-1')).status, 404);
assert.equal((await get('/public?slug=missing')).status, 404);

response = await get('/public?ids=1100,2,9999&projection=listing');
assert.equal(response.status, 200);
assert.deepEqual(response.data.map((row) => row.id), ['1100', '2']);
assert.equal('body' in response.data[0], false);
response = await get('/public?ids=1100,2');
assert.equal(response.data.length, 2);
assert.ok('body' in response.data[0]);
assert.equal((await get('/public?ids=1100,not-a-number')).status, 400);
assert.equal((await get(`/public?ids=${Array.from({ length: 26 }, (_, i) => i + 1).join(',')}`)).status, 400);

// Recent projection preserves the legacy shape.
response = await get('/public?recent=10');
assert.equal(response.status, 200);
assert.equal(response.data.length, 10);
assert.equal('description' in response.data[0], false);
assert.ok(response.data[0].id === '1100');

console.log('Current Affairs public listing, sitemap and legacy API tests passed');
