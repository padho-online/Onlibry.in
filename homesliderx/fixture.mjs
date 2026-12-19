import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { routeHomeSlider } from './api.js';

export function fixture() {
  const sql = new DatabaseSync(':memory:');
  const migrations = new URL('../subscriptionx/migrations/', import.meta.url);
  for (const file of readdirSync(migrations).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()) {
    sql.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  const db = {};
  // Execute all statements synchronously inside the SQLite transaction to model
  // D1's batch serialization even when two route calls run concurrently.
  db.prepare = statement => ({ bind: (...params) => {
    const prepared = sql.prepare(statement);
    const first = () => prepared.get(...params);
    const all = () => ({ results: prepared.all(...params) });
    const run = () => ({ meta: prepared.run(...params) });
    return { first, all, run, allOrRun: () => /^\s*SELECT\b/i.test(statement) ? all() : run() };
  } });
  db.batch = async statements => {
    sql.exec('BEGIN');
    try {
      const rows = statements.map(statement => statement.allOrRun());
      sql.exec('COMMIT');
      return rows;
    } catch (error) {
      sql.exec('ROLLBACK');
      throw error;
    }
  };
  const objects = new Map();
  const bucket = { get: key => objects.has(key) ? { body: objects.get(key) } : null };
  const route = request => routeHomeSlider(request, {
    db, bucket, verifyLegacy: async id => id === 'legacy1',
    verifyAdmin: async ({ headers }) => headers.authorization === 'Bearer admin' ? { allowed: true, uid: 'fixture-admin' } :
      { allowed: false, status: headers.authorization ? 403 : 401 },
    verifyIdentity: async token => ({ uid: token })
  });
  const call = async (action, { token = 'admin', id, params, body } = {}) => {
    const url = 'https://fixture.invalid/api/homesliderx?' + new URLSearchParams({ action, ...params, ...(id ? { id } : {}) });
    const response = await route(new Request(url, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) } }));
    return { status: response.status, data: response.headers.get('Content-Type')?.startsWith('application/json') ? await response.json() : null };
  };
  return { sql, objects, route, call };
}
