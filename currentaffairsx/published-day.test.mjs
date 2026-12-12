import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { publishedDay } from './public.js';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(`
  CREATE TABLE articles (id TEXT PRIMARY KEY, slug TEXT, title TEXT, status TEXT, published TEXT);
  CREATE INDEX cax_articles_status ON articles(status,published);
`);
const insert = sqlite.prepare('INSERT INTO articles VALUES (?, ?, ?, ?, ?)');
const add = (id, published, status = 'published') => insert.run(id, 'article-' + id, 'Article ' + id, status, published);
add('1', '2026-12-11 18:29:59');
add('2', '2026-12-11T18:30:00Z');
add('3', '2026-12-12 18:30:00');
add('4', '2026-12-12 00:00:00', 'draft');
for (let id = 100; id <= 200; id++) add(String(id), '2026-12-12 09:00:00');
const db = { prepare(sql) {
  return { bind(...parameters) {
    const plan = sqlite.prepare('EXPLAIN QUERY PLAN ' + sql).all(...parameters);
    assert.ok(plan.some(row => row.detail.includes('SEARCH a USING INDEX cax_articles_status')));
    return { all: () => ({ results: sqlite.prepare(sql).all(...parameters) }) };
  } };
} };

const url = new URL('https://fixture.example/admin?view=published-day&day=2026-12-12');
const first = await (await publishedDay(url, db)).json();
assert.equal(first.articles.length, 100);
url.searchParams.set('afterPublished', first.next.published);
url.searchParams.set('afterId', first.next.id);
const last = await (await publishedDay(url, db)).json();
const ids = [...first.articles, ...last.articles].map(row => row.id);
assert.deepEqual(ids, ['2', ...Array.from({ length: 101 }, (_, index) => String(100 + index))]);
assert.equal(last.next, null);
url.searchParams.set('day', '2026-02-30');
assert.equal((await publishedDay(url, db)).status, 400);
console.log('Published-day index, IST boundaries, status and keyset pagination passed');
