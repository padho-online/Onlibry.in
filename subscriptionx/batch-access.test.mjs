import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker from './worker.js';

function createInstrumentedD1() {
  const sql = new DatabaseSync(':memory:');
  const dir = new URL('./migrations/', import.meta.url);
  for (const file of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    sql.exec(readFileSync(new URL(file, dir), 'utf8'));
  }
  let statementCount = 0;
  const bind = (query, params) => ({
    async first() { statementCount++; return sql.prepare(query).get(...params) ?? null; },
    async all() { statementCount++; return { results: sql.prepare(query).all(...params) }; },
    async run() {
      statementCount++;
      const res = sql.prepare(query).run(...params);
      return { meta: { changes: res.changes } };
    },
  });
  return {
    sql,
    getStatements: () => statementCount,
    resetStatements: () => { statementCount = 0; },
    db: {
      prepare: (query) => ({
        bind: (...params) => bind(query, params),
        first: () => bind(query, []).first(),
        all: () => bind(query, []).all(),
        run: () => bind(query, []).run(),
      }),
      async batch(stmts) {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        return out;
      },
    },
  };
}

test('evaluate_access_batch uses constant 3 SQL statements, isolates users, and enforces expiry/revocation', async () => {
  const { sql, db, getStatements, resetStatements } = createInstrumentedD1();
  const env = {
    DB: db,
    SUBSCRIPTION_GATEWAY_SECRET: 'test-gateway-secret-32-chars-minimum',
    COMMERCIAL_GENERATION: 'gen1',
  };

  // Seed 30 mock papers (10 free, 20 paid)
  const insPrice = sql.prepare('INSERT INTO sub_content_prices (content_type, content_id, name, category, subject, source_price, free_mark, scope_metadata, synced_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const ids = [];
  for (let i = 1; i <= 30; i++) {
    const id = `mock-${i}`;
    ids.push(id);
    insPrice.run('mock', id, `Mock ${i}`, i <= 15 ? 'ICET' : 'CUET', 'General', i <= 10 ? 0 : 99, i <= 10 ? 1 : 0, '{}', Date.now(), Date.now());
  }

  const now = Date.now();
  // User A has active individual grant on mock-11, expired grant on mock-12, revoked grant on mock-13
  const insGrant = sql.prepare(`INSERT INTO sub_entitlements
    (id, user_id, source_type, source_id, resource_type, resource_id, status, starts_at, expires_at, generation, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  insGrant.run('g1', 'user-a', 'individual', 'ord-1', 'mock', 'mock-11', 'active', now - 1000, now + 600000, 'gen1', now, now);
  insGrant.run('g2', 'user-a', 'individual', 'ord-2', 'mock', 'mock-12', 'active', now - 10000, now - 1000, 'gen1', now, now);
  insGrant.run('g3', 'user-a', 'individual', 'ord-3', 'mock', 'mock-13', 'revoked', now - 1000, now + 600000, 'gen1', now, now);

  resetStatements();
  const resA = await worker.fetch(new Request('https://onlibry-subscriptionx.internal/?action=evaluate_access_batch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer test-gateway-secret-32-chars-minimum',
      'X-User-Id': 'user-a',
    },
    body: JSON.stringify({ resourceType: 'mock', resourceIds: ids }),
  }), env);
  assert.equal(resA.status, 200);
  const dataA = await resA.json();
  assert.equal(dataA.success, true);
  assert.equal(getStatements(), 3, 'Expected exactly 3 SQL statements for 30-item batch');
  assert.equal(dataA.decisions['mock-1'], true);
  assert.equal(dataA.decisions['mock-11'], true);
  assert.equal(dataA.decisions['mock-12'], false, 'Expired grant must be denied');
  assert.equal(dataA.decisions['mock-13'], false, 'Revoked grant must be denied');
  assert.equal(dataA.decisions['mock-20'], false);

  // User B must NOT see User A's grant
  const resB = await worker.fetch(new Request('https://onlibry-subscriptionx.internal/?action=evaluate_access_batch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer test-gateway-secret-32-chars-minimum',
      'X-User-Id': 'user-b',
    },
    body: JSON.stringify({ resourceType: 'mock', resourceIds: ['mock-11'] }),
  }), env);
  const dataB = await resB.json();
  assert.equal(dataB.decisions['mock-11'], false, 'Cross-user isolation failed');
});
