// AutoBlogX queue pipeline regression tests.
//
// Local fixtures only: an in-memory node:sqlite database shaped like the
// onlibry-blog-db tables the pipeline touches. Nothing here connects to
// production D1/Firebase.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {
  acquireSchedulerLease, releaseSchedulerLease, leaseExpiresAt,
  recoverStaleClaims, queueRetryState, retryEntry, retryEligible,
  saveQueueRetryState, claimDraftGeneration, failDraftGeneration,
  markDraftQueued, markDraftPublished, markNoticeDuplicate,
  saveDraftPost, publishDraftPost,
  SCHEDULER_LEASE_MS, MAX_DRAFT_ATTEMPTS, QUEUE_RETRY_KEY, RETRY_BACKOFF_MS
} from './queue.js';

const SQL = `
CREATE TABLE recruit_settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE notices(
  id TEXT PRIMARY KEY, source_id TEXT, title TEXT, authority TEXT, category TEXT,
  official_url TEXT, pdf_url TEXT, published_at TEXT, verification_status TEXT,
  publication_evidence TEXT, fingerprint TEXT, blog_eligible INTEGER, blog_status TEXT,
  blog_id TEXT, raw_json TEXT, discovered_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE blog_queue(
  id INTEGER PRIMARY KEY AUTOINCREMENT, notice_id TEXT UNIQUE, status TEXT,
  attempts INTEGER DEFAULT 0, generated_content TEXT, seo_json TEXT, error_message TEXT);
CREATE TABLE posts(
  id TEXT PRIMARY KEY, title TEXT, slug TEXT UNIQUE, content TEXT, excerpt TEXT,
  meta_title TEXT, meta_description TEXT, og_image TEXT, tags TEXT, author_id TEXT,
  author_name TEXT, status TEXT, created_at TEXT, updated_at TEXT, published_at TEXT);
CREATE TABLE api_usage(
  run_id TEXT, model TEXT, operation TEXT, input_tokens INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0, search_count INTEGER DEFAULT 0,
  estimated_cost_inr REAL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE sync_logs(
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT, engine TEXT, status TEXT,
  message TEXT, discovered INTEGER, duplicates INTEGER, verified INTEGER,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
`;

function fixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(SQL);
  return {
    sql,
    db: {
      prepare(query) {
        const make = (args) => ({
          first: () => sql.prepare(query).get(...args),
          all: () => ({ results: sql.prepare(query).all(...args) }),
          run: () => ({ meta: sql.prepare(query).run(...args) }),
          bind: (...bound) => make(bound)
        });
        return make([]);
      },
      async batch(statements) {
        sql.exec('BEGIN');
        try {
          const results = statements.map(statement => statement.run());
          sql.exec('COMMIT');
          return results;
        } catch (error) {
          sql.exec('ROLLBACK');
          throw error;
        }
      }
    }
  };
}

function enableAutomation(sql, activationAt) {
  const put = sql.prepare("INSERT INTO recruit_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  for (const [key, value] of Object.entries({
    engine_enabled: 'true', auto_discovery: 'true', auto_blog: 'true',
    auto_publish: 'false', historical_blog_allowed: 'false',
    university_blog_allowed: 'false', activation_at: activationAt
  })) put.run(key, value);
}

function notice(sql, id, { title = 'SSC CGL 2026 Notification', blogStatus = 'blocked', published = new Date().toISOString().slice(0, 10) } = {}) {
  sql.prepare(`INSERT INTO notices(id,source_id,title,authority,category,official_url,pdf_url,published_at,verification_status,blog_status)
    VALUES(?,'AUTOBLOGX',?,'Staff Selection Commission','recruitment',?,?,?,'research',?)`)
    .run(id, title, 'https://ssc.gov.in/notice/' + id, 'https://ssc.gov.in/notice/' + id + '.pdf', published, blogStatus);
}

function queueRow(sql, noticeId) {
  return sql.prepare('SELECT * FROM blog_queue WHERE notice_id=?').get(noticeId);
}

function readState(sql) {
  return queueRetryState(Object.fromEntries(
    sql.prepare('SELECT key,value FROM recruit_settings').all().map(row => [row.key, row.value])
  ));
}

const activation = '2026-12-01T00:00:00.000Z';
const now = Date.parse('2026-12-12T09:00:00.000Z');

// ---------------------------------------------------------------------------
// 1. Scheduler lease: one cycle at a time, expired leases are taken over.
// ---------------------------------------------------------------------------
{
  const { sql, db } = fixture();
  const first = await acquireSchedulerLease(db, 'recruit_settings', now, 'run-a');
  assert.equal(first, `${now + SCHEDULER_LEASE_MS}:run-a`);
  assert.equal(leaseExpiresAt(first), now + SCHEDULER_LEASE_MS);
  assert.equal(await acquireSchedulerLease(db, 'recruit_settings', now + 60_000, 'run-b'), null, 'unexpired lease must block a second cycle');
  const takeoverAt = now + SCHEDULER_LEASE_MS + 1;
  const takeover = await acquireSchedulerLease(db, 'recruit_settings', takeoverAt, 'run-c');
  assert.equal(takeover, `${takeoverAt + SCHEDULER_LEASE_MS}:run-c`, 'expired lease must be taken over');
  assert.equal(await releaseSchedulerLease(db, 'recruit_settings', first), false, 'stale owner must not release the new lease');
  assert.equal(await releaseSchedulerLease(db, 'recruit_settings', takeover), true);
  // A legacy/garbled lease value must not wedge the scheduler forever.
  sql.prepare("INSERT INTO recruit_settings(key,value) VALUES('autoblogx_job_lock','garbage')").run();
  assert.ok(await acquireSchedulerLease(db, 'recruit_settings', now, 'run-d'));
  await assert.rejects(() => acquireSchedulerLease(db, 'not_a_table', now, 'run-e'), /Invalid settings table/);
  console.log('scheduler lease: exclusive cycles, takeover and release passed');
}

// ---------------------------------------------------------------------------
// 2. A queued notice is claimed once and advances generating -> draft.
// ---------------------------------------------------------------------------
{
  const { sql, db } = fixture();
  enableAutomation(sql, activation);
  notice(sql, 'notice-one');

  assert.equal(await claimDraftGeneration(db, 'recruit_settings', { noticeId: 'notice-one', activationAt: activation, attempts: 1 }), true);
  const claimed = queueRow(sql, 'notice-one');
  assert.equal(claimed.status, 'generating');
  assert.equal(claimed.attempts, 1);
  assert.equal(await claimDraftGeneration(db, 'recruit_settings', { noticeId: 'notice-one', activationAt: activation, attempts: 2 }), false, 'an active claim must not be claimed twice');

  const post = {
    id: 'rfx_notice-one', title: 'SSC CGL 2026 Notification', slug: 'ssc-cgl-2026-notification',
    content: '<p>body</p>', excerpt: 'body', metaTitle: 'SSC CGL 2026', metaDescription: 'body',
    ogImage: '', tags: 'ssc', authorId: 'author', authorName: 'Onlibry',
    now: new Date(now).toISOString(), marker: 'urn:onlibry:notice:notice-one'
  };
  assert.deepEqual(await saveDraftPost(db, post), { saved: true, existingId: 'rfx_notice-one' });
  await markDraftQueued(db, 'recruit_settings', 'notice-one', post.content, { researchAssessment: false }, post.id);

  assert.equal(queueRow(sql, 'notice-one').status, 'draft');
  assert.equal(sql.prepare('SELECT blog_status,blog_id FROM notices WHERE id=?').get('notice-one').blog_status, 'draft');
  assert.equal(sql.prepare('SELECT blog_id FROM notices WHERE id=?').get('notice-one').blog_id, 'rfx_notice-one');
  assert.equal(sql.prepare('SELECT COUNT(*) AS total FROM posts').get().total, 1);
  assert.equal(await claimDraftGeneration(db, 'recruit_settings', { noticeId: 'notice-one', activationAt: activation, attempts: 2 }), false, 'a drafted notice must never be re-claimed');
  console.log('queue claim: generating -> draft advances once passed');
}

// ---------------------------------------------------------------------------
// 3. Stale/running claims are recovered; fresh claims are left alone.
// ---------------------------------------------------------------------------
{
  const { sql, db } = fixture();
  enableAutomation(sql, activation);
  notice(sql, 'stale-notice');
  notice(sql, 'fresh-notice');
  notice(sql, 'exhausted-notice');
  notice(sql, 'orphan-notice');
  sql.prepare("INSERT INTO blog_queue(notice_id,status,attempts) VALUES('stale-notice','generating',1)").run();
  sql.prepare("INSERT INTO blog_queue(notice_id,status,attempts) VALUES('fresh-notice','generating',1)").run();
  sql.prepare("INSERT INTO blog_queue(notice_id,status,attempts) VALUES('exhausted-notice','generating',3)").run();
  // A row left generating without any bookkeeping (older build / partial write)
  // must not stay claimed forever.
  sql.prepare("INSERT INTO blog_queue(notice_id,status,attempts) VALUES('orphan-notice','generating',1)").run();
  await saveQueueRetryState(db, 'recruit_settings', {
    'stale-notice': { attempts: 1, at: now - SCHEDULER_LEASE_MS - 60_000, due: 0, error: '' },
    'fresh-notice': { attempts: 1, at: now - 60_000, due: 0, error: '' },
    'exhausted-notice': { attempts: 3, at: now - SCHEDULER_LEASE_MS - 60_000, due: 0, error: '' }
  });

  const state = readState(sql);
  const recovered = await recoverStaleClaims(db, 'recruit_settings', now, state);
  assert.deepEqual(recovered.sort(), ['exhausted-notice', 'orphan-notice', 'stale-notice']);
  assert.equal(queueRow(sql, 'stale-notice').status, 'error', 'interrupted claim must become retryable');
  assert.equal(queueRow(sql, 'orphan-notice').status, 'error', 'claim without bookkeeping must be released');
  assert.equal(queueRow(sql, 'fresh-notice').status, 'generating', 'a claim inside the lease window must not be released');
  assert.equal(queueRow(sql, 'exhausted-notice').status, 'failed', 'interrupted claim without attempts left must stop');
  assert.equal(sql.prepare('SELECT blog_status FROM notices WHERE id=?').get('exhausted-notice').blog_status, 'failed');

  const persisted = readState(sql);
  assert.ok(retryEligible(retryEntry(persisted, 'stale-notice'), now), 'recovered claim retries immediately');
  assert.equal(retryEntry(persisted, 'exhausted-notice'), null, 'permanent failures drop their retry pacing');
  assert.equal(await claimDraftGeneration(db, 'recruit_settings', { noticeId: 'stale-notice', activationAt: activation, attempts: 2 }), true);
  assert.equal(queueRow(sql, 'stale-notice').status, 'generating');
  assert.equal(queueRow(sql, 'stale-notice').attempts, 2);
  assert.equal(await claimDraftGeneration(db, 'recruit_settings', { noticeId: 'fresh-notice', activationAt: activation, attempts: 2 }), false);
  console.log('stale claim recovery: interrupted work retries, live work untouched passed');
}

// ---------------------------------------------------------------------------
// 4. Failed generation retries with bounds, then stops permanently.
// ---------------------------------------------------------------------------
{
  const { sql, db } = fixture();
  enableAutomation(sql, activation);
  notice(sql, 'flaky-notice');
  const state = {};

  assert.equal(await claimDraftGeneration(db, 'recruit_settings', { noticeId: 'flaky-notice', activationAt: activation, attempts: 1 }), true);
  state['flaky-notice'] = { attempts: 1, at: now, due: 0, error: '' };
  const first = await failDraftGeneration(db, 'recruit_settings', 'flaky-notice', 'Gemini HTTP 503', now, state);
  assert.equal(first.status, 'error');
  assert.equal(first.permanent, false);
  assert.equal(first.due, now + RETRY_BACKOFF_MS[0]);
  assert.equal(queueRow(sql, 'flaky-notice').status, 'error');
  assert.equal(retryEligible(retryEntry(state, 'flaky-notice'), now + 1), false, 'backoff must hold the retry');
  assert.equal(retryEligible(retryEntry(state, 'flaky-notice'), first.due + 1), true);

  assert.equal(await claimDraftGeneration(db, 'recruit_settings', { noticeId: 'flaky-notice', activationAt: activation, attempts: 2 }), true);
  state['flaky-notice'] = { attempts: 2, at: first.due, due: 0, error: '' };
  const second = await failDraftGeneration(db, 'recruit_settings', 'flaky-notice', 'Incomplete interaction', first.due, state);
  assert.equal(second.status, 'error');
  assert.equal(second.due, first.due + RETRY_BACKOFF_MS[1]);

  assert.equal(await claimDraftGeneration(db, 'recruit_settings', { noticeId: 'flaky-notice', activationAt: activation, attempts: 3 }), true);
  state['flaky-notice'] = { attempts: 3, at: second.due, due: 0, error: '' };
  const third = await failDraftGeneration(db, 'recruit_settings', 'flaky-notice', 'Missing grounded results', second.due, state);
  assert.equal(third.status, 'failed');
  assert.equal(third.permanent, true);
  assert.equal(queueRow(sql, 'flaky-notice').status, 'failed');
  assert.equal(queueRow(sql, 'flaky-notice').attempts, MAX_DRAFT_ATTEMPTS);
  assert.equal(sql.prepare('SELECT blog_status FROM notices WHERE id=?').get('flaky-notice').blog_status, 'failed');

  // A permanent failure is never claimed again, even with a new cycle.
  assert.equal(await claimDraftGeneration(db, 'recruit_settings', { noticeId: 'flaky-notice', activationAt: activation, attempts: MAX_DRAFT_ATTEMPTS + 1 }), false);
  assert.equal(retryEntry(readState(sql), 'flaky-notice'), null, 'permanent failures keep no retry pacing');
  console.log('bounded retry: backoff, retry, permanent stop passed');
}

// ---------------------------------------------------------------------------
// 5. Duplicate prevention: one queue row, one post, one publish transition.
// ---------------------------------------------------------------------------
{
  const { sql, db } = fixture();
  enableAutomation(sql, activation);
  notice(sql, 'dup-notice');
  notice(sql, 'dup-notice-twin', { title: 'SSC CGL 2026 Notification' });

  assert.equal(await claimDraftGeneration(db, 'recruit_settings', { noticeId: 'dup-notice', activationAt: activation, attempts: 1 }), true);
  assert.equal(await claimDraftGeneration(db, 'recruit_settings', { noticeId: 'dup-notice', activationAt: activation, attempts: 1 }), false);
  assert.equal(sql.prepare("SELECT COUNT(*) AS total FROM blog_queue WHERE notice_id='dup-notice'").get().total, 1);

  const post = {
    id: 'rfx_dup-notice', title: 'SSC CGL 2026 Notification', slug: 'ssc-cgl-2026-notification',
    content: '<p>body</p>', excerpt: 'body', metaTitle: 'SSC CGL 2026', metaDescription: 'body',
    ogImage: '', tags: 'ssc', authorId: 'author', authorName: 'Onlibry',
    now: new Date(now).toISOString(), marker: 'urn:onlibry:notice:dup-notice'
  };
  assert.deepEqual(await saveDraftPost(db, post), { saved: true, existingId: 'rfx_dup-notice' });
  const replay = await saveDraftPost(db, post);
  assert.equal(replay.saved, false);
  assert.equal(replay.existingId, 'rfx_dup-notice');
  assert.equal(replay.existingStatus, 'draft', 'a retried cycle adopts the post it already wrote');
  assert.equal(sql.prepare('SELECT COUNT(*) AS total FROM posts').get().total, 1);

  const twin = await saveDraftPost(db, { ...post, id: 'rfx_dup-notice-twin', title: 'SSC CGL 2026 Notification', slug: 'ssc-cgl-2026-notification-twin', marker: 'urn:onlibry:notice:dup-notice-twin' });
  assert.equal(twin.saved, false, 'a second article for the same notice title must never be written');
  assert.equal(twin.existingId, 'rfx_dup-notice');

  assert.equal(await publishDraftPost(db, post), true);
  assert.equal(await publishDraftPost(db, post), false, 'publishing twice must be a no-op');
  assert.equal(sql.prepare('SELECT status FROM posts WHERE id=?').get('rfx_dup-notice').status, 'published');
  assert.equal(sql.prepare('SELECT COUNT(*) AS total FROM posts').get().total, 1);

  // Idempotent recovery when a crash happens after publish but before bookkeeping.
  await markDraftPublished(db, 'recruit_settings', 'dup-notice');
  assert.equal(queueRow(sql, 'dup-notice').status, 'published');
  assert.equal(sql.prepare('SELECT blog_status FROM notices WHERE id=?').get('dup-notice').blog_status, 'published');

  // Duplicates are parked, not re-claimed, and drop their retry pacing.
  await claimDraftGeneration(db, 'recruit_settings', { noticeId: 'dup-notice-twin', activationAt: activation, attempts: 1 });
  await saveQueueRetryState(db, 'recruit_settings', { 'dup-notice-twin': { attempts: 1, at: now, due: 0, error: '' } });
  await markNoticeDuplicate(db, 'recruit_settings', 'dup-notice-twin');
  assert.equal(queueRow(sql, 'dup-notice-twin').status, 'duplicate');
  assert.equal(sql.prepare('SELECT blog_status FROM notices WHERE id=?').get('dup-notice-twin').blog_status, 'duplicate');
  assert.equal(retryEntry(readState(sql), 'dup-notice-twin'), null);
  assert.equal(await claimDraftGeneration(db, 'recruit_settings', { noticeId: 'dup-notice-twin', activationAt: activation, attempts: 2 }), false);
  console.log('duplicate prevention: single queue row, single post, single publish passed');
}

// ---------------------------------------------------------------------------
// 6. Retry bookkeeping survives restarts and is pruned/bounded.
// ---------------------------------------------------------------------------
{
  const { sql, db } = fixture();
  await saveQueueRetryState(db, 'recruit_settings', {
    a: { attempts: 2, at: now, due: now + 1000, error: 'x' },
    b: { attempts: 1, at: now - 5000, due: 0, error: 'y' }
  });
  const state = readState(sql);
  assert.equal(retryEntry(state, 'a').attempts, 2);
  assert.equal(retryEligible(retryEntry(state, 'a'), now + 500), false);
  assert.equal(retryEligible(retryEntry(state, 'a'), now + 2000), true);
  assert.equal(retryEntry(state, 'b').attempts, 1);
  assert.equal(queueRetryState({ [QUEUE_RETRY_KEY]: 'not json' })['x'], undefined);
  assert.deepEqual(queueRetryState({}), {});
  console.log('retry bookkeeping: persistence and eligibility passed');
}

// ---------------------------------------------------------------------------
// 7. Source guard: both workers must share the fixed lease/queue helpers.
// ---------------------------------------------------------------------------
{
  const root = new URL('../', import.meta.url);
  for (const file of ['recruitfetchx/worker.js', 'autoblogx/worker.js']) {
    const source = readFileSync(new URL(file, root), 'utf8');
    assert.ok(!/substr\(settings\.value/.test(source), `${file} must not qualify the lease column with a foreign table name`);
    assert.ok(/from '(?:\.\.\/autoblogx\/|\.\/)queue\.js'/.test(source), `${file} must import the shared AutoBlogX queue helpers`);
    assert.ok(/acquireSchedulerLease\(/.test(source), `${file} must take the scheduler lease through the shared helper`);
    assert.ok(/recoverStaleClaims\(/.test(source), `${file} must release interrupted claims each cycle`);
  }
  console.log('worker source guard: shared lease/queue helpers in place passed');
}

console.log('AutoBlogX queue pipeline tests passed');
