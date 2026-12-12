// AutoBlogX queue, retry and scheduler-lease primitives.
//
// This module is shared by the deployed AutoBlogX pipeline
// (recruitfetchx/worker.js, mounted on onlibry-blog-api) and the legacy
// autoblogx/worker.js copy so both cannot drift again. The helpers only need a
// D1-compatible handle (prepare/bind/first/all/run), which keeps them usable
// from Workerd and from the node:sqlite tests.
//
// Schema note: no migration is required. Queue state lives in the existing
// blog_queue table (notice_id/status/attempts/error_message) and retry pacing
// lives in the existing settings key/value table, exactly like the existing
// `autoblogx_research_retry` bookkeeping.

export const SETTINGS_TABLES = Object.freeze(['settings', 'recruit_settings']);
export const SCHEDULER_LEASE_MS = 16 * 60 * 1000;
export const MAX_DRAFT_ATTEMPTS = 3;
export const RETRY_BACKOFF_MS = Object.freeze([5 * 60 * 1000, 10 * 60 * 1000]);
export const QUEUE_RETRY_KEY = 'autoblogx_queue_retry';
const MAX_RETRY_ENTRIES = 200;
const INTERRUPTED = 'Generation attempt interrupted before completion';

function settingsTable(name) {
  if (!SETTINGS_TABLES.includes(name)) throw Error('Invalid settings table');
  return name;
}

// ---------------------------------------------------------------------------
// Scheduler lease
// ---------------------------------------------------------------------------

export function leaseValue(now, token, ttl = SCHEDULER_LEASE_MS) {
  return String(now + ttl) + ':' + String(token);
}

export function leaseExpiresAt(value) {
  const raw = String(value || '');
  const end = raw.indexOf(':');
  if (end < 1) return 0;
  const at = Number(raw.slice(0, end));
  return Number.isFinite(at) ? at : 0;
}

// One atomic statement takes the cycle lease when no unexpired lease exists.
// The unqualified `value` in the DO UPDATE clause is the stored row; qualifying
// it with a table name is what silently broke the previous production build.
export async function acquireSchedulerLease(db, table, now, token) {
  const store = settingsTable(table);
  const lease = leaseValue(now, token);
  const result = await db.prepare(
    `INSERT INTO ${store}(key,value) VALUES('autoblogx_job_lock',?)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value
     WHERE CAST(substr(value,1,instr(value,':')-1) AS INTEGER) < ?`
  ).bind(lease, now).run();
  return result.meta.changes ? lease : null;
}

export async function releaseSchedulerLease(db, table, lease) {
  const store = settingsTable(table);
  const result = await db.prepare(
    `DELETE FROM ${store} WHERE key='autoblogx_job_lock' AND value=?`
  ).bind(lease).run();
  return Boolean(result.meta.changes);
}

// ---------------------------------------------------------------------------
// Retry bookkeeping (settings JSON; survives worker restarts)
// ---------------------------------------------------------------------------

export function queueRetryState(settings) {
  try {
    const parsed = JSON.parse(settings?.[QUEUE_RETRY_KEY] || 'null');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    return {};
  }
}

export function retryEntry(state, noticeId) {
  const entry = state?.[noticeId];
  if (!entry || typeof entry !== 'object') return null;
  return {
    attempts: Number.isFinite(Number(entry.attempts)) ? Math.max(0, Math.floor(Number(entry.attempts))) : 0,
    at: Number.isFinite(Number(entry.at)) ? Number(entry.at) : 0,
    due: Number.isFinite(Number(entry.due)) ? Number(entry.due) : 0,
    error: typeof entry.error === 'string' ? entry.error.slice(0, 300) : ''
  };
}

// A notice without bookkeeping has never been attempted. Attempts are bounded
// and a failed attempt is only re-eligible after its backoff deadline.
export function retryEligible(entry, now) {
  if (!entry) return true;
  if (entry.attempts >= MAX_DRAFT_ATTEMPTS) return false;
  return entry.due <= now;
}

export async function saveQueueRetryState(db, table, state) {
  const store = settingsTable(table);
  const entries = Object.entries(state || {})
    .filter(([, value]) => value && typeof value === 'object')
    .sort((a, b) => Number(b[1].at || 0) - Number(a[1].at || 0))
    .slice(0, MAX_RETRY_ENTRIES);
  await db.prepare(
    `INSERT INTO ${store}(key,value) VALUES(?,?)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value`
  ).bind(QUEUE_RETRY_KEY, JSON.stringify(Object.fromEntries(entries))).run();
}

// ---------------------------------------------------------------------------
// Queue state machine
// ---------------------------------------------------------------------------

// Called once per scheduler cycle while the lease is held, so every remaining
// 'generating' row belongs to a cycle that died (or overran its lease).
export async function recoverStaleClaims(db, table, now, state) {
  const store = settingsTable(table);
  const rows = (await db.prepare("SELECT notice_id,attempts FROM blog_queue WHERE status='generating'").all()).results;
  const recovered = [];
  for (const row of rows) {
    const id = row.notice_id;
    const entry = retryEntry(state, id);
    // Without bookkeeping there is no trustworthy claim timestamp, so the row
    // cannot belong to the cycle running right now: recover it immediately.
    if (entry && entry.at + SCHEDULER_LEASE_MS > now) continue;
    const at = entry?.at || now;
    const attempts = Math.max(Number(row.attempts) || 1, entry?.attempts || 0);
    if (attempts >= MAX_DRAFT_ATTEMPTS) {
      await db.prepare("UPDATE blog_queue SET status='failed',attempts=?,error_message=? WHERE notice_id=?").bind(attempts, INTERRUPTED, id).run();
      await db.prepare("UPDATE notices SET blog_status='failed' WHERE id=? AND blog_status='blocked'").bind(id).run();
      delete state[id];
    } else {
      await db.prepare("UPDATE blog_queue SET status='error',attempts=?,error_message=? WHERE notice_id=? AND status='generating'").bind(attempts, INTERRUPTED, id).run();
      state[id] = { attempts, at, due: 0, error: INTERRUPTED };
    }
    recovered.push(id);
  }
  await saveQueueRetryState(db, store, state);
  return recovered;
}

export async function claimDraftGeneration(db, table, { noticeId, activationAt, attempts }) {
  const store = settingsTable(table);
  const retry = await db.prepare(
    `UPDATE blog_queue SET status='generating',attempts=?,error_message=NULL
     WHERE notice_id=? AND status='error'`
  ).bind(attempts, noticeId).run();
  if (retry.meta.changes) return true;
  const claim = await db.prepare(
    `INSERT OR IGNORE INTO blog_queue(notice_id,status,attempts)
     SELECT ?, 'generating', ?
     WHERE NOT EXISTS(SELECT 1 FROM blog_queue WHERE notice_id=?)
       AND (SELECT value FROM ${store} WHERE key='engine_enabled')='true'
       AND (SELECT value FROM ${store} WHERE key='auto_blog')='true'
       AND (SELECT value FROM ${store} WHERE key='activation_at')=?`
  ).bind(noticeId, attempts, noticeId, activationAt).run();
  return Boolean(claim.meta.changes);
}

// Bounded retry: the row stays retryable until MAX_DRAFT_ATTEMPTS is reached,
// then it becomes a permanent failure so it is never claimed again.
export async function failDraftGeneration(db, table, noticeId, message, now, state) {
  const store = settingsTable(table);
  const entry = retryEntry(state, noticeId);
  const attempts = Math.max(1, entry?.attempts || 0);
  const error = String(message || 'Unknown error').slice(0, 300);
  if (attempts >= MAX_DRAFT_ATTEMPTS) {
    await db.prepare("UPDATE blog_queue SET status='failed',attempts=?,error_message=? WHERE notice_id=?").bind(attempts, error, noticeId).run();
    await db.prepare("UPDATE notices SET blog_status='failed' WHERE id=? AND blog_status='blocked'").bind(noticeId).run();
    delete state[noticeId];
    await saveQueueRetryState(db, store, state);
    return { status: 'failed', attempts, permanent: true, error };
  }
  const backoff = RETRY_BACKOFF_MS[attempts - 1] ?? RETRY_BACKOFF_MS[RETRY_BACKOFF_MS.length - 1];
  const due = now + backoff;
  await db.prepare("UPDATE blog_queue SET status='error',attempts=?,error_message=? WHERE notice_id=?").bind(attempts, error, noticeId).run();
  state[noticeId] = { attempts, at: entry?.at || now, due, error };
  await saveQueueRetryState(db, store, state);
  return { status: 'error', attempts, due, permanent: false, error };
}

export async function markDraftQueued(db, table, noticeId, content, audit, blogId) {
  const store = settingsTable(table);
  await db.batch([
    db.prepare("UPDATE blog_queue SET status='draft',generated_content=?,seo_json=? WHERE notice_id=?").bind(content, JSON.stringify(audit), noticeId),
    db.prepare("UPDATE notices SET blog_status='draft',blog_id=? WHERE id=?").bind(blogId, noticeId)
  ]);
  await clearQueueEntry(db, store, noticeId);
}

export async function markDraftPublished(db, table, noticeId) {
  const store = settingsTable(table);
  await db.batch([
    db.prepare("UPDATE blog_queue SET status='published' WHERE notice_id=?").bind(noticeId),
    db.prepare("UPDATE notices SET blog_status='published' WHERE id=?").bind(noticeId)
  ]);
  await clearQueueEntry(db, store, noticeId);
}

export async function markNoticeDuplicate(db, table, noticeId) {
  const store = settingsTable(table);
  await db.prepare("UPDATE notices SET blog_status='duplicate' WHERE id=?").bind(noticeId).run();
  await db.prepare("UPDATE blog_queue SET status='duplicate' WHERE notice_id=?").bind(noticeId).run();
  await clearQueueEntry(db, store, noticeId);
}

async function clearQueueEntry(db, table, noticeId) {
  const settings = await db.prepare("SELECT value FROM " + settingsTable(table) + " WHERE key=?").bind(QUEUE_RETRY_KEY).first();
  const state = queueRetryState({ [QUEUE_RETRY_KEY]: settings?.value });
  if (!state[noticeId]) return;
  delete state[noticeId];
  await saveQueueRetryState(db, table, state);
}

// ---------------------------------------------------------------------------
// Draft post persistence (idempotent)
// ---------------------------------------------------------------------------

// The deterministic post id + content marker make a retried cycle adopt the
// post it already created instead of writing a duplicate.
export async function saveDraftPost(db, post) {
  const existing = await db.prepare(
    "SELECT id,content,status FROM posts WHERE id=? OR lower(title)=lower(?) OR slug=? OR instr(content,?)>0 LIMIT 1"
  ).bind(post.id, post.title, post.slug, post.marker).first();
  if (existing) return { saved: false, existingId: existing.id, existingContent: existing.content, existingStatus: existing.status };
  const result = await db.prepare(
    `INSERT OR IGNORE INTO posts(id,title,slug,content,excerpt,meta_title,meta_description,og_image,tags,author_id,author_name,status,created_at,updated_at)
     SELECT ?,?,?,?,?,?,?,?,?,?,?,'draft',?,?
     WHERE NOT EXISTS(SELECT 1 FROM posts WHERE lower(title)=lower(?) OR slug=? OR instr(content,?)>0)`
  ).bind(
    post.id, post.title, post.slug, post.content, post.excerpt, post.metaTitle, post.metaDescription,
    post.ogImage, post.tags, post.authorId, post.authorName, post.now, post.now,
    post.title, post.slug, post.marker
  ).run();
  return { saved: Boolean(result.meta.changes), existingId: result.meta.changes ? post.id : null };
}

export async function publishDraftPost(db, post) {
  const result = await db.prepare(
    `UPDATE posts SET status='published',published_at=?,updated_at=?
     WHERE id=? AND status='draft' AND content=?
       AND NOT EXISTS(SELECT 1 FROM posts p WHERE p.id!=? AND (lower(p.title)=lower(?) OR p.slug=? OR instr(p.content,?)>0))`
  ).bind(post.now, post.now, post.id, post.content, post.id, post.title, post.slug, post.marker).run();
  return Boolean(result.meta.changes);
}
