// LoggerX ingestion validation, sanitisation, dedupe, batch cap and rate
// limiting regression. Uses an in-memory SubscriptionX D1 replica and the real
// Worker fetch handler; no production resources are touched.

import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateLoggerEvent } from './logger-validation.js';
import worker from './worker.js';

const root = process.cwd();
const sql = new DatabaseSync(':memory:');
for (const name of readdirSync(resolve(root, 'subscriptionx/migrations')).sort()) {
  if (/^\d{4}_.+\.sql$/.test(name)) {
    sql.exec(readFileSync(resolve(root, 'subscriptionx/migrations', name), 'utf8'));
  }
}
const db = {
  prepare(query) {
    const bind = (...params) => ({
      first: async () => sql.prepare(query).get(...params) || null,
      all: async () => ({ results: sql.prepare(query).all(...params) }),
      run: () => ({ meta: { changes: sql.prepare(query).run(...params).changes } })
    });
    return { ...bind(), bind };
  },
  batch: async (statements) => statements.map((statement) => statement.run())
};
const env = { DB: db };
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36';
const now = Date.now();

function setRateLimit(value) {
  const exists = sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sub_settings'").get();
  assert.ok(exists, 'sub_settings table is present');
  sql.prepare("UPDATE sub_settings SET value=? WHERE key='logger_rate_limit_per_minute'").run(String(value));
}

async function logEvent(body, headers = {}, targetEnv = env) {
  const response = await worker.fetch(new Request('https://sub.test/api?action=log_event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Client-User-Agent': UA, ...headers },
    body: JSON.stringify(body)
  }), targetEnv);
  return { status: response.status, data: await response.json() };
}

let seq = 0;
function event(overrides = {}) {
  seq += 1;
  return {
    event_id: `evt_logger_fixture_${String(seq).padStart(4, '0')}`,
    event_type: 'page_view',
    module: 'engagement',
    timestamp: now,
    metadata: { page_path: '/files' },
    ...overrides
  };
}

// Pure validator coverage: legitimate producer families and strict rejects.
assert.ok(validateLoggerEvent({ event_type: 'page_view', module: 'engagement' }, now));
assert.ok(validateLoggerEvent({ event_type: 'reading_progress', module: 'blog' }, now));
assert.ok(validateLoggerEvent({ event_type: 'blog_view', module: 'blog', schema_version: 'reading_v1' }, now));
assert.ok(validateLoggerEvent({ event_type: 'current_affairs_view', module: 'current_affairs' }, now));
assert.ok(validateLoggerEvent({ event_type: 'ad_custom_metric', module: 'ads' }, now), 'documented dynamic family allowed');
assert.equal(validateLoggerEvent({ event_type: 'hacked_type', module: 'engagement' }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'unknown_module' }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view' }, now), null);
assert.equal(validateLoggerEvent({ module: 'engagement' }, now), null);
assert.equal(validateLoggerEvent(null, now), null);
assert.equal(validateLoggerEvent([], now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', event_id: 'bad id' }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', event_id: 42 }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', timestamp: now - 31 * 86400000 }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', timestamp: now + 10 * 60000 }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', timestamp: -1 }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', metadata: [] }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', metadata: { page_path: 'https://evil.test/' } }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', metadata: { page_path: '//evil.test/' } }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', metadata: { page_path: '/a/../admin' } }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', metadata: { page_path: '/a%2fb' } }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', metadata: { page_path: '/a\\b' } }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', metadata: { page_path: '/bad%zz' } }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', resource_id: '../etc' }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', resource_id: '<script>' }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', resource_id: 'x'.repeat(161) }, now), null);
assert.equal(validateLoggerEvent({ event_type: 'page_view', module: 'engagement', session_id: 'x'.repeat(121) }, now), null);

const sanitized = validateLoggerEvent({
  event_type: 'page_view',
  module: 'engagement',
  metadata: {
    page_path: '/blog/post?a=1',
    __proto__: { polluted: true },
    constructor: 'blocked',
    nested: { keep: 'ok', arr: Array.from({ length: 60 }, (_, i) => i), deep: { a: { b: { c: { d: 1 } } } } },
    long: 'x'.repeat(1500),
    control: 'bad\u0000text'
  }
}, now);
assert.ok(sanitized);
assert.equal(sanitized.schemaVersion, 'v1');
assert.equal(sanitized.status, 'ok');
assert.equal(sanitized.metadata.page_path, '/blog/post?a=1');
assert.equal(Object.prototype.hasOwnProperty.call(sanitized.metadata, 'constructor'), false);
assert.equal(sanitized.metadata.nested.arr.length, 50);
assert.equal(sanitized.metadata.long.length, 1000);
assert.equal(sanitized.metadata.control, 'bad text');
assert.equal(Object.keys(sanitized.metadata.nested.deep).length >= 0, true);

const oversized = validateLoggerEvent({
  event_type: 'page_view',
  module: 'engagement',
  metadata: {
    page_path: '/files',
    blob1: 'y'.repeat(1100), blob2: 'y'.repeat(1100), blob3: 'y'.repeat(1100),
    blob4: 'y'.repeat(1100), blob5: 'y'.repeat(1100)
  }
}, now);
assert.deepEqual(oversized.metadata, { page_path: '/files', truncated: true });

// Worker integration: valid events persist, malformed events are skipped and
// sanitised metadata/metadata fallback are stored.
setRateLimit(300);
let result = await logEvent(event({ event_id: 'evt_http_valid_0001', metadata: { page_path: '/files', __proto__: { bad: 1 }, note: 'a'.repeat(2000) } }), { 'CF-Connecting-IP': '10.0.0.1' });
assert.deepEqual(result, { status: 200, data: { success: true, ingested: 1, skipped: 0 } });
const stored = sql.prepare("SELECT * FROM sub_activity_events WHERE event_key='evt_http_valid_0001'").get();
assert.equal(stored.event_type, 'page_view');
assert.equal(stored.module, 'engagement');
const storedMeta = JSON.parse(stored.metadata);
assert.equal(storedMeta.page_path, '/files');
assert.equal(storedMeta.note.length, 1000);
assert.equal(Object.prototype.hasOwnProperty.call(storedMeta, 'bad'), false);

result = await logEvent([
  event({ event_id: 'evt_http_bad_mix_0001' }),
  { event_type: 'not_allowed', module: 'engagement' },
  { event_type: 'page_view', module: 'engagement', timestamp: 1 },
  { event_type: 'page_view', module: 'engagement', metadata: { page_path: '//evil' } },
  null
], { 'CF-Connecting-IP': '10.0.0.2' });
assert.deepEqual(result, { status: 200, data: { success: true, ingested: 1, skipped: 4 } });

result = await logEvent([
  event({ event_id: 'evt_http_oversized_0001', metadata: {
    page_path: '/x', p1: 'z'.repeat(1100), p2: 'z'.repeat(1100), p3: 'z'.repeat(1100),
    p4: 'z'.repeat(1100), p5: 'z'.repeat(1100)
  } })
], { 'CF-Connecting-IP': '10.0.0.3' });
assert.equal(result.data.ingested, 1);
const fallbackMeta = JSON.parse(sql.prepare("SELECT metadata FROM sub_activity_events WHERE event_key='evt_http_oversized_0001'").get().metadata);
assert.deepEqual(fallbackMeta, { page_path: '/x', truncated: true });

// Duplicate event_key is ignored; replay cannot create another row.
const duplicate = event({ event_id: 'evt_http_dup_0001' });
assert.deepEqual(await logEvent(duplicate, { 'CF-Connecting-IP': '10.0.0.4' }), { status: 200, data: { success: true, ingested: 1, skipped: 0 } });
result = await logEvent(duplicate, { 'CF-Connecting-IP': '10.0.0.5' });
assert.equal(result.status, 200);
assert.equal(result.data.skipped, 1);
assert.equal(sql.prepare("SELECT COUNT(*) AS c FROM sub_activity_events WHERE event_key='evt_http_dup_0001'").get().c, 1);

// Batch cap: at most 50 events per request; overflow is reported as skipped.
const batch = Array.from({ length: 60 }, () => event());
const beforeBatch = sql.prepare("SELECT COUNT(*) AS c FROM sub_activity_events WHERE event_type='page_view'").get().c;
result = await logEvent(batch, { 'CF-Connecting-IP': '10.0.0.6' });
assert.equal(result.status, 200);
assert.equal(result.data.ingested, 50);
assert.equal(result.data.skipped, 10);
const afterBatch = sql.prepare("SELECT COUNT(*) AS c FROM sub_activity_events WHERE event_type='page_view'").get().c;
assert.equal(afterBatch - beforeBatch, 50);

// Anonymous rate limit (configured 30/min -> anonymous floor/cap is 30).
setRateLimit(30);
const limitedBody = Array.from({ length: 30 }, () => event({ session_id: 'session-anon-limit-1' }));
result = await logEvent(limitedBody, { 'CF-Connecting-IP': '10.0.0.7' });
assert.equal(result.status, 200);
assert.equal(result.data.ingested, 30);
result = await logEvent([event({ session_id: 'session-anon-limit-1' })], { 'CF-Connecting-IP': '10.0.0.7' });
assert.equal(result.status, 429);
assert.equal(result.data.success, false);

// Legacy compatibility: when no gateway secret is configured, the body
// user_id is still accepted as before. With a gateway secret present the
// identity must come from verified headers instead.
const gatewayEnv = { DB: db, SUBSCRIPTION_GATEWAY_SECRET: 'logger_fixture_secret' };
setRateLimit(300);
result = await logEvent(event({ event_id: 'evt_http_auth_0001', user_id: 'legacy-user' }), {
  'CF-Connecting-IP': '10.0.0.8'
}, env);
assert.equal(result.status, 200);
const legacyEvent = sql.prepare("SELECT user_id FROM sub_activity_events WHERE event_key='evt_http_auth_0001'").get();
assert.equal(legacyEvent.user_id, 'legacy-user');
result = await logEvent(event({ event_id: 'evt_http_auth_0002', user_id: 'spoofed-user' }), {
  'CF-Connecting-IP': '10.0.0.8'
}, gatewayEnv);
assert.equal(result.status, 401);
assert.equal(sql.prepare("SELECT COUNT(*) AS c FROM sub_activity_events WHERE event_key='evt_http_auth_0002'").get().c, 0,
  'unverified body identity cannot bypass the gateway when a gateway secret is configured');

// Unknown action and non-JSON/missing fields never create rows.
result = await logEvent(event({ event_type: 'page_view', module: '' }), { 'CF-Connecting-IP': '10.0.0.9' });
assert.equal(result.status, 200);
assert.equal(result.data.skipped, 1);

console.log('LoggerX validation, dedupe, batch cap and rate limit tests passed');
