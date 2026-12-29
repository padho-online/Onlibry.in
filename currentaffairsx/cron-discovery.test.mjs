// CurrentAffairsX discovery, date backoff, meaningful logging and cron
// heartbeat regression. In-memory SQLite D1 plus a fetch stub only.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { discover } from './worker.js';

const sql = new DatabaseSync(':memory:');
for (const file of ['schema.sql', 'migration-v5.sql', 'migration-daily-generation.sql', 'migration-retention.sql', 'migration-canonical-v6.sql']) {
  sql.exec(readFileSync(new URL(file, import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
}
const db = {
  prepare(query) {
    const bind = (...args) => ({
      first: async () => sql.prepare(query).get(...args) ?? null,
      all: async () => ({ results: sql.prepare(query).all(...args) }),
      run: async () => ({ meta: { changes: sql.prepare(query).run(...args).changes } })
    });
    return { ...bind(), bind };
  },
  batch: async (statements) => {
    sql.exec('BEGIN');
    try {
      const results = await Promise.all(statements.map((statement) => statement.run()));
      sql.exec('COMMIT');
      return results;
    } catch (error) {
      sql.exec('ROLLBACK');
      throw error;
    }
  }
};
const env = { DB: db, ADMIN_SECRET: 'cron_fixture_secret' };
const now = Date.parse('2026-12-12T10:00:00+05:30');

const listing = (ids) => '<html><body><ul>' + ids.map((id) =>
  `<li><a href="/PressReleasePage.aspx?PRID=${id}">Release ${id}</a><span>Posted on: 12 DEC 2026</span></li>`).join('') + '</ul></body></html>';
const detail = (time = '9:00AM') =>
  `<html><body><div id="PrDateTime">Posted on: 12 DEC 2026 ${time} by PIB Delhi</div><div id="pibReleaseBody"><p>Official release</p></div></body></html>`;

let listingIds = ['123', '456'];
let fail789 = true;
const calls = { listing: 0, detail: {} };
globalThis.fetch = async (input) => {
  const url = String(input);
  if (url.includes('AllRelease.aspx')) {
    calls.listing += 1;
    return new Response(listing(listingIds), { status: 200 });
  }
  const match = url.match(/PRID=(\d+)/);
  if (match) {
    calls.detail[match[1]] = (calls.detail[match[1]] || 0) + 1;
    if (match[1] === '789' && fail789) return new Response('unavailable', { status: 500 });
    return new Response(detail(), { status: 200 });
  }
  return new Response('not found', { status: 404 });
};

const logCount = () => sql.prepare('SELECT COUNT(*) AS c FROM logs').get().c;

// First discovery: adds releases, fetches exact time once per new current
// item, writes one meaningful discovery log.
assert.equal(await discover(env, { syncDates: true, now }), 2);
assert.equal(sql.prepare('SELECT COUNT(*) AS c FROM releases').get().c, 2);
assert.equal(sql.prepare('SELECT COUNT(*) AS c FROM cax_release_dates').get().c, 2);
assert.equal(calls.listing, 1);
assert.equal(calls.detail['123'], 1);
assert.equal(calls.detail['456'], 1);
assert.equal(logCount(), 1);
assert.match(sql.prepare('SELECT message FROM logs').get().message, /PIB HTML discovery: found 3, added 2|PIB HTML discovery: found 2, added 2/);

// Second identical discovery: no new releases, no detail re-fetch for known
// dates, no duplicate log.
const callsBefore = { listing: calls.listing, d123: calls.detail['123'], d456: calls.detail['456'] };
assert.equal(await discover(env, { syncDates: true, now }), 0);
assert.equal(calls.listing, callsBefore.listing + 1);
assert.equal(calls.detail['123'], callsBefore.d123);
assert.equal(calls.detail['456'], callsBefore.d456);
assert.equal(logCount(), 1);

// New current item whose detail fails gets a backoff slot and one error log.
listingIds = ['123', '456', '789'];
assert.equal(await discover(env, { syncDates: true, now }), 1);
let check = sql.prepare("SELECT attempts,next_at FROM cax_date_checks WHERE id='789'").get();
assert.equal(check.attempts, 1);
assert.equal(check.next_at, now + 86400000);
assert.equal(sql.prepare("SELECT COUNT(*) AS c FROM cax_release_dates WHERE id='789'").get().c, 0);
assert.equal(logCount(), 3, 'discovery added log plus timestamp failure log');
assert.ok(sql.prepare("SELECT message FROM logs WHERE message LIKE 'PIB timestamp 789:%'").get());

// Unresolved item inside its backoff window is not requested again and does
// not emit another log.
const failedCalls = calls.detail['789'];
assert.equal(await discover(env, { syncDates: true, now }), 0);
assert.equal(calls.detail['789'], failedCalls);
assert.equal(logCount(), 3);

// Once the backoff slot is due, a successful lookup stores the date and
// removes the retry row without adding noise logs.
sql.prepare("UPDATE cax_date_checks SET next_at=? WHERE id='789'").run(now - 1);
fail789 = false;
assert.equal(await discover(env, { syncDates: true, now }), 0);
assert.equal(calls.detail['789'], failedCalls + 1);
assert.equal(sql.prepare("SELECT COUNT(*) AS c FROM cax_release_dates WHERE id='789'").get().c, 1);
assert.equal(sql.prepare("SELECT COUNT(*) AS c FROM cax_date_checks WHERE id='789'").get().c, 0);
assert.equal(logCount(), 3);

// Scheduled maintenance with generation disabled performs no discover requests
// and records a lightweight heartbeat without noisy logs.
const logsBeforeCron = logCount();
const callsBeforeCron = calls.listing;
let cronPromise;
const ctx = { waitUntil(promise) { cronPromise = promise; } };
worker.scheduled({ scheduledTime: now }, env, ctx);
assert.ok(cronPromise, 'scheduled handler registered waitUntil work');
await cronPromise;
assert.equal(calls.listing, callsBeforeCron);
assert.equal(logCount(), logsBeforeCron);
const heartbeat = JSON.parse(sql.prepare("SELECT value FROM cax_runtime_state WHERE key='heartbeat'").get().value);
assert.equal(heartbeat.at, now);
assert.equal(heartbeat.ok, true);

// Retention/scheduled article publishing errors are logged, not swallowed:
// with engine enabled and an empty PIB feed, the scheduled run records the
// failure in logs and heartbeat marks the run not ok.
sql.prepare("UPDATE settings SET value='true' WHERE key='engine'").run();
sql.prepare("INSERT INTO articles(id,slug,title,description,category,body,mcqs,source,status,scheduled,published,updated) VALUES('sch','scheduled-post','Scheduled','D','Polity & Governance','Body','[]','admin','scheduled',?,NULL,CURRENT_TIMESTAMP)").run(new Date(now - 60000).toISOString());
globalThis.fetch = async (input) => {
  if (String(input).includes('AllRelease.aspx')) return new Response('<html><body><p>no links</p></body></html>', { status: 200 });
  return new Response('not found', { status: 404 });
};
worker.scheduled({ scheduledTime: now }, env, ctx);
await cronPromise;
assert.equal(sql.prepare("SELECT status FROM articles WHERE id='sch'").get().status, 'published');
const failureLogs = sql.prepare("SELECT message FROM logs WHERE message LIKE 'Current Affairs schedule:%'").all();
assert.ok(failureLogs.length >= 1, 'scheduled failure is visible in logs');
const heartbeatAfter = JSON.parse(sql.prepare("SELECT value FROM cax_runtime_state WHERE key='heartbeat'").get().value);
assert.equal(heartbeatAfter.ok, false);

console.log('CurrentAffairsX discovery, backoff, logs and heartbeat tests passed');
