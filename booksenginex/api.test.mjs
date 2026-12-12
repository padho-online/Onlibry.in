import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { routeBooks } from './api.mjs';

test('books lifecycle, publication isolation, authorization and stale updates', async () => {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../subscriptionx/migrations/0016_books.sql', import.meta.url), 'utf8'));
  const db = {
    prepare(statement) {
      const prepared = sql.prepare(statement);
      return { bind: (...params) => ({
        first: async () => prepared.get(...params),
        all: async () => ({ results: prepared.all(...params) }),
        run: async () => ({ meta: prepared.run(...params) }),
      }) };
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const call = async (action, { body, params, admin = true, enabled = true, blocked = false, method } = {}) => {
    const query = new URLSearchParams({ action, ...params });
    const request = new Request('https://test.invalid/api/books?' + query, {
      method: method ?? (body ? 'POST' : 'GET'),
      headers: { 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const response = await routeBooks(request, { db, enabled, blocked,
      verifyAdmin: async () => admin ? { allowed: true, uid: 'test-admin' } : { allowed: false, status: 401 } });
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    return [response.status, await response.json()];
  };
  const metadata = { title: 'Physics', slug: 'physics', category: 'Science', description: 'Sample' };
  const content = { schemaVersion: 1, bookType: 'textbook', units: [{
    id: 'unit', title: 'Mechanics', topics: [{ id: 'topic', title: 'Motion',
      blocks: [{ id: 'q1', type: 'question', text: 'What is velocity?', answer: 'Rate of change of position.' }] }],
  }] };
  const params = { slug: metadata.slug };
  assert.equal((await call('catalog', { enabled: false }))[0], 503);
  assert.equal((await call('create', { body: metadata, blocked: true }))[0], 503);
  assert.equal((await call('create', { body: metadata, admin: false }))[0], 401);
  assert.equal((await call('catalog', { method: 'PUT' }))[0], 405);
  const [created, { id }] = await call('create', { body: metadata });
  assert.equal(created, 201);
  assert.equal((await call('create', { body: metadata }))[0], 409);
  assert.equal((await call('draft', { params: { id }, admin: false }))[0], 401);
  assert.equal((await call('book', { params, admin: false }))[0], 404);
  assert.equal((await call('publish', { body: { id, revision: 1 } }))[0], 422);
  const duplicate = structuredClone(content);
  duplicate.units[0].topics[0].id = 'unit';
  assert.equal((await call('save', { body: { id, revision: 1, book: { ...metadata, content: duplicate } } }))[0], 422);
  assert.equal((await call('save', { body: { id, revision: 1, book: { ...metadata, content } } }))[0], 200);
  assert.equal((await call('publish', { body: { id, revision: 1 } }))[0], 409);
  assert.equal((await call('publish', { body: { id, revision: 2 } }))[0], 200);
  assert.deepEqual((await call('book', { params, admin: false }))[1].book.content, content);
  assert.equal((await call('catalog', { admin: false }))[1].books[0].title, metadata.title);
  assert.equal((await call('save', { body: { id, revision: 3, book: { ...metadata, title: 'New title', content } } }))[0], 200);
  assert.equal((await call('book', { params }))[1].book.title, metadata.title);
  assert.equal((await call('publish', { body: { id, revision: 4 } }))[0], 200);
  assert.equal((await call('book', { params }))[1].book.title, 'New title');
  assert.deepEqual((await call('versions', { params: { id } }))[1].versions.map(v => v.version), [2, 1]);
  assert.equal((await call('restore', { body: { id, revision: 5, version: 1 } }))[0], 200);
  assert.equal((await call('draft', { params: { id } }))[1].book.title, metadata.title);
  assert.equal((await call('book', { params }))[1].book.title, 'New title');
  assert.equal((await call('status', { body: { id, revision: 6, status: 'unpublished' } }))[0], 200);
  assert.equal((await call('book', { params }))[0], 404);
  assert.deepEqual((await call('catalog'))[1].books, []);
  sql.close();
});
