import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker from './worker.js';

function d1Adapter(sql) {
  const bind = (query, params) => ({
    async first() { return sql.prepare(query).get(...params) ?? null; },
    async all() { return { results: sql.prepare(query).all(...params) }; },
    async run() {
      const result = sql.prepare(query).run(...params);
      return { meta: { changes: result.changes } };
    },
  });
  return {
    prepare(query) {
      return {
        bind: (...params) => bind(query, params),
        first: () => bind(query, []).first(),
        all: () => bind(query, []).all(),
        run: () => bind(query, []).run(),
      };
    },
    async batch(statements) {
      const results = [];
      for (const stmt of statements) results.push(await stmt.run());
      return results;
    },
  };
}

function setupBooksDb() {
  const sql = new DatabaseSync(':memory:');
  const dir = new URL('../subscriptionx/migrations/', import.meta.url);
  for (const file of readdirSync(dir).filter(f => f.endsWith('.sql') && f <= '0031_guest_samples.sql').sort()) {
    sql.exec(readFileSync(new URL(file, dir), 'utf8'));
  }
  return d1Adapter(sql);
}

test('onlibry-web /api/books executes cleanly with guestSamples and lazy imports', async () => {
  const db = setupBooksDb();
  const env = {
    BOOKS_DB: db,
    BOOKS_ENGINE_ENABLED: 'true',
    ONLIBRY_DEPLOYMENT_ENV: 'production',
  };
  const ctx = { waitUntil() {} };

  const booksRes = await worker.fetch(new Request('https://onlibry.in/api/books?op=discover'), env, ctx);
  assert.equal(booksRes.status, 200);
  const booksData = await booksRes.json();
  assert.ok(Array.isArray(booksData.books));

  const retiredOrderRes = await worker.fetch(new Request('https://onlibry.in/api/create-order', { method: 'POST' }), env, ctx);
  assert.equal(retiredOrderRes.status, 410);

  const missingApiRes = await worker.fetch(new Request('https://onlibry.in/api/does-not-exist'), env, ctx);
  assert.equal(missingApiRes.status, 404);
});
