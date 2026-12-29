// subscriptionx/current affairs-analytics.js
// Canonical CurrentAffairsX view qualification, deduplication, incremental
// summaries and bounded analytics queries. Raw history stays in
// sub_activity_events and legacy current_affairs_view rows are never mixed.

export const CURRENT_AFFAIRS_DEDUP_MS = 30 * 60 * 1000;
const MAX_VIEW_DURATION_SECONDS = 4 * 60 * 60;
const MAX_DURATION_DELTA_SECONDS = 60 * 60;

const BOT_UA = /(bot|crawler|spider|crawling|slurp|bingpreview|facebookexternalhit|facebot|instagrambot|twitterbot|linkedinbot|whatsapp|telegrambot|discordbot|headlesschrome|phantomjs|puppeteer|playwright|lighthouse|pagespeed|python-requests|python-urllib|curl\/|wget\/|go-http-client|okhttp|node-fetch|undici|monitoring|uptime|preview)/i;

const slugPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const idPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const eventKeyPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,119}$/;
const visitorPattern = /^g_[A-Za-z0-9_-]{8,80}$/;

const first = (db, sql, ...params) => db.prepare(sql).bind(...params).first();
const all = (db, sql, ...params) => db.prepare(sql).bind(...params).all().then((res) => res.results || []);
const run = (db, sql, ...params) => db.prepare(sql).bind(...params).run();

export function istDate(ts) {
  return new Date(Number(ts) + 19800000).toISOString().slice(0, 10);
}

async function hashVisitor(prefix, value) {
  const encoder = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(prefix + value));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return (prefix === 'auth:' ? 'a_' : 'g_') + hex.slice(0, 48);
}

async function visitorKeyFor(metadata, userId) {
  if (userId) return hashVisitor('auth:', String(userId));
  const visitor = metadata && typeof metadata.visitor_id === 'string' ? metadata.visitor_id.trim() : '';
  if (!visitorPattern.test(visitor)) return null;
  return hashVisitor('guest:', visitor);
}

function headerReader(headers) {
  if (typeof headers === 'function') return headers;
  if (headers && typeof headers.get === 'function') return (name) => headers.get(name) || '';
  return () => '';
}

function rejectedByEnvironment(headers, metadata) {
  const h = headerReader(headers);
  const ua = String(h('X-Client-User-Agent') || h('user-agent') || h('User-Agent') || '').trim();
  if (!ua || BOT_UA.test(ua)) return true;
  const purpose = [
    h('X-Client-Sec-Purpose'), h('sec-purpose'),
    h('X-Client-Purpose'), h('purpose'),
    h('X-Client-X-Purpose'), h('x-purpose'),
    h('X-Client-X-Moz'), h('x-moz')
  ].join(' ').toLowerCase();
  if (/prefetch|prerender|preview|prerender/.test(purpose)) return true;
  for (const key of ['preview', 'internal', 'admin', 'bot', 'crawler', 'automated', 'prefetch', 'prerender', 'is_preview']) {
    if (metadata[key] === true || metadata[key] === 'true' || metadata[key] === 1) return true;
  }
  return false;
}

function validCurrentAffairsPath(path, slug) {
  if (typeof path !== 'string' || !path.startsWith('/current-affairs/article/') || path.length > 500) return false;
  if (/^\/current-affairs\/(?:admin|edit|create)(?:\/|$)/.test(path)) return false;
  const clean = path.split(/[?#]/)[0].replace(/\/+$/, '');
  let decoded;
  try { decoded = decodeURIComponent(clean.slice('/current-affairs/article/'.length)); } catch { return false; }
  return decoded === slug && decoded.length > 0;
}

/**
 * Validate a canonical current_affairs_view event. Returns canonical fields or null when
 * the event must not be counted. `ctx` = { now, userId, headers }.
 */
export async function validateCurrentAffairsView(event, ctx) {
  if (!event || event.event_type !== 'current_affairs_view') return null;
  if (event.module !== 'current_affairs' || event.resource_type !== 'current_affairs') return null;
  const metadata = event.metadata && typeof event.metadata === 'object' ? event.metadata : {};
  if (rejectedByEnvironment(ctx.headers, metadata)) return null;
  if (metadata.qualified !== true) return null;
  if (metadata.visible !== true) return null;
  if (metadata.visibility_state !== undefined && metadata.visibility_state !== 'visible') return null;
  if (metadata.document_hidden === true || metadata.page_hidden === true) return null;

  const articleId = String(event.resource_id || '').trim();
  if (!idPattern.test(articleId)) return null;
  if (typeof metadata.article_id !== 'string' || metadata.article_id.trim() !== articleId) return null;

  const title = String(event.resource_name || '').trim().slice(0, 300);
  if (!title) return null;
  if (metadata.title !== undefined && String(metadata.title).trim() && String(metadata.title).trim().slice(0, 300) !== title) return null;

  const slug = String(metadata.slug ?? metadata.article_slug ?? '').trim();
  if (!slug) return null;
  if (!slugPattern.test(slug)) return null;
  const pagePath = String(metadata.page_path || '').trim();
  if (!validCurrentAffairsPath(pagePath, slug)) return null;

  const eventId = String(event.event_id || event.event_key || '').trim();
  if (!eventKeyPattern.test(eventId)) return null;

  const visitorKey = await visitorKeyFor(metadata, ctx.userId);
  if (!visitorKey) return null;
  const confirmed = ctx.userId ? 1 : 0;
  const sessionId = typeof event.session_id === 'string' && event.session_id.trim()
    ? event.session_id.trim().slice(0, 120) : null;

  return {
    eventId,
    articleId,
    slug,
    title,
    visitorKey,
    confirmed,
    sessionId,
    pagePath: pagePath.split(/[?#]/)[0].slice(0, 500),
    viewedAt: ctx.now,
    istDate: istDate(ctx.now)
  };
}

/**
 * Atomically claim a visitor's rolling 30-minute receipt. Returns false when the
 * view is a duplicate or when the event key was already recorded.
 */
export async function claimCurrentAffairsViewReceipt(db, view, now) {
  // The conditional upsert is the atomic claim. An event already stored in
  // current_affairs_canonical_views must not rewind or extend the rolling receipt, while a
  // retry of an interrupted event may re-claim its own receipt so recovery can
  // complete. The unique-index lookup keeps this a single statement.
  const result = await run(
    db,
    `INSERT INTO current_affairs_view_receipts (article_id, visitor_key, last_viewed_at, last_event_key, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(article_id, visitor_key) DO UPDATE SET
       last_viewed_at = excluded.last_viewed_at,
       last_event_key = excluded.last_event_key,
       updated_at = excluded.updated_at
     WHERE NOT EXISTS (
             SELECT 1 FROM current_affairs_canonical_views WHERE event_key = excluded.last_event_key
           )
       AND (
             excluded.last_viewed_at - current_affairs_view_receipts.last_viewed_at >= ?
             OR current_affairs_view_receipts.last_event_key = excluded.last_event_key
           )`,
    view.articleId, view.visitorKey, view.viewedAt, view.eventId, now, CURRENT_AFFAIRS_DEDUP_MS
  );
  return Number(result?.meta?.changes || 0) > 0;
}

export async function recordCurrentAffairsView(db, view, now) {
  // A single INSERT is the idempotency gate. Summary tables are maintained by
  // the AFTER INSERT triggers in migration 0037, so increments are all-or-none.
  const inserted = await run(
    db,
    `INSERT INTO current_affairs_canonical_views
      (event_key, event_id, article_id, slug, title, visitor_key, confirmed, session_id,
       viewed_at, ist_date, duration_seconds, page_path, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
     ON CONFLICT(event_key) DO NOTHING`,
    view.eventId, view.eventId, view.articleId, view.slug, view.title, view.visitorKey,
    view.confirmed, view.sessionId, view.viewedAt, view.istDate, view.pagePath, now, now
  );
  return Number(inserted?.meta?.changes || 0) > 0;
}

function validDuration(event, now) {
  if (!event || event.event_type !== 'current_affairs_view_duration') return null;
  if (event.module !== 'current_affairs' || event.resource_type !== 'current_affairs') return null;
  const metadata = event.metadata && typeof event.metadata === 'object' ? event.metadata : {};
  const articleId = String(event.resource_id || '').trim();
  if (!idPattern.test(articleId)) return null;
  if (typeof metadata.article_id !== 'string' || metadata.article_id.trim() !== articleId) return null;
  const viewEventKey = String(metadata.view_event_key || '').trim();
  if (!eventKeyPattern.test(viewEventKey)) return null;
  const seconds = Number(metadata.duration_seconds);
  if (!Number.isFinite(seconds) || !Number.isSafeInteger(seconds) || seconds < 0 || seconds > MAX_VIEW_DURATION_SECONDS) return null;
  if (metadata.visible === false || metadata.visibility_state === 'hidden' || metadata.document_hidden === true) return null;
  if (now < 0) return null;
  return { articleId, viewEventKey, seconds, metadata };
}

/**
 * Apply a cumulative active-visible reading duration checkpoint to an existing
 * canonical view. Hidden-tab time is excluded by construction, and only the
 * positive delta is added to summary counters.
 */
export async function applyCurrentAffairsDuration(db, event, ctx) {
  const parsed = validDuration(event, ctx.now);
  if (!parsed) return false;
  const metadata = parsed.metadata;
  if (rejectedByEnvironment(ctx.headers, metadata)) return false;
  const visitorKey = await visitorKeyFor(metadata, ctx.userId);
  if (!visitorKey) return false;
  const row = await first(
    db,
    `SELECT event_key, article_id, visitor_key, ist_date, duration_seconds
     FROM current_affairs_canonical_views WHERE event_key = ? AND article_id = ? AND visitor_key = ? LIMIT 1`,
    parsed.viewEventKey, parsed.articleId, visitorKey
  );
  if (!row) return false;
  const previous = Number(row.duration_seconds || 0);
  const target = Math.min(previous + MAX_DURATION_DELTA_SECONDS, parsed.seconds);
  const delta = target - previous;
  if (delta <= 0) return false;
  // The UPDATE trigger atomically applies the positive delta to compact totals.
  const updated = await run(
    db,
    'UPDATE current_affairs_canonical_views SET duration_seconds = ?, updated_at = ? WHERE event_key = ? AND article_id = ? AND visitor_key = ? AND duration_seconds < ?',
    target, ctx.now, parsed.viewEventKey, parsed.articleId, visitorKey, target
  );
  return Number(updated?.meta?.changes || 0) > 0;
}

const emptySummary = () => ({
  views: 0, timeSpentSeconds: 0, avgTimeSeconds: 0,
  uniqueReaders: 0, confirmedReaders: 0, anonymousReaders: 0,
  activePosts: 0, postsWithActivity: 0
});

async function allTimePostRows(db) {
  return all(
    db,
    `SELECT article_id AS id, slug, title, views,
            duration_seconds AS timeSpentSeconds,
            unique_readers AS uniqueReaders,
            confirmed_readers AS confirmedReaders,
            last_viewed_at AS lastViewedAt
     FROM current_affairs_article_totals
     WHERE views > 0
     ORDER BY views DESC, duration_seconds DESC, article_id ASC`
  );
}

function decoratePost(row) {
  const views = Number(row.views || 0);
  const timeSpentSeconds = Number(row.timeSpentSeconds || 0);
  const uniqueReaders = Number(row.uniqueReaders || 0);
  const confirmedReaders = Math.min(uniqueReaders, Number(row.confirmedReaders || 0));
  return {
    key: row.id,
    id: row.id,
    slug: row.slug || '',
    title: row.title || row.slug || row.id,
    path: `/current-affairs/article/${encodeURIComponent(row.slug || '')}`,
    views,
    timeSpentSeconds,
    avgTimeSeconds: views ? Math.round(timeSpentSeconds / views) : 0,
    uniqueReaders,
    confirmedReaders,
    anonymousReaders: Math.max(0, uniqueReaders - confirmedReaders),
    lastViewedAt: Number(row.lastViewedAt || 0)
  };
}

function viewsByIdMap(rows) {
  const map = {};
  for (const row of rows) {
    map[row.id] = row.views;
    if (row.slug && row.slug !== row.id) map[row.slug] = row.views;
  }
  return map;
}

export async function currentAffairsAnalytics(db, { from = 0, to = Date.now(), allTime = false } = {}) {
  const fromDate = allTime ? '' : istDate(from);
  const toDate = istDate(to);
  if (!allTime && fromDate > toDate) {
    return {
      canonical: true, kind: 'current_affairs', from, to,
      summary: emptySummary(), byDate: [], byPost: [], viewsById: {}
    };
  }

  let summary;
  let byDate;
  let byPost;

  if (allTime) {
    const totals = await first(
      db,
      `SELECT COALESCE(SUM(views),0) AS views, COALESCE(SUM(duration_seconds),0) AS timeSpentSeconds
       FROM current_affairs_article_totals`
    );
    const readers = await first(
      db,
      `SELECT COUNT(*) AS uniqueReaders, COALESCE(SUM(confirmed),0) AS confirmedReaders FROM current_affairs_readers`
    );
    const postRows = await allTimePostRows(db);
    byPost = postRows.map((row) => decoratePost({
      ...row,
      uniqueReaders: row.uniqueReaders,
      confirmedReaders: row.confirmedReaders
    }));
    const views = Number(totals?.views || 0);
    const timeSpentSeconds = Number(totals?.timeSpentSeconds || 0);
    const uniqueReaders = Number(readers?.uniqueReaders || 0);
    const confirmedReaders = Math.min(uniqueReaders, Number(readers?.confirmedReaders || 0));
    summary = {
      views,
      timeSpentSeconds,
      avgTimeSeconds: views ? Math.round(timeSpentSeconds / views) : 0,
      uniqueReaders,
      confirmedReaders,
      anonymousReaders: Math.max(0, uniqueReaders - confirmedReaders),
      activePosts: byPost.length,
      postsWithActivity: byPost.length
    };
    const dateRows = await all(db, 'SELECT ist_date, views, duration_seconds AS timeSpentSeconds FROM current_affairs_daily ORDER BY ist_date DESC');
    byDate = dateRows.map((row) => ({
      date: row.ist_date,
      views: Number(row.views || 0),
      timeSpentSeconds: Number(row.timeSpentSeconds || 0),
      avgTimeSeconds: Number(row.views || 0) ? Math.round(Number(row.timeSpentSeconds || 0) / Number(row.views)) : 0
    }));
  } else {
    const range = [fromDate, toDate];
    const daily = await all(
      db,
      `SELECT ist_date AS date, views, duration_seconds AS timeSpentSeconds
       FROM current_affairs_daily WHERE ist_date >= ? AND ist_date <= ? ORDER BY ist_date DESC`,
      ...range
    );
    const dailyReaders = await all(
      db,
      `SELECT ist_date AS date, COUNT(*) AS uniqueReaders, COALESCE(SUM(confirmed),0) AS confirmedReaders
       FROM current_affairs_reader_days WHERE ist_date >= ? AND ist_date <= ? GROUP BY ist_date`,
      ...range
    );
    const dailyReaderMap = new Map(dailyReaders.map((row) => [row.date, row]));
    byDate = daily.map((row) => {
      const readers = dailyReaderMap.get(row.date) || {};
      const views = Number(row.views || 0);
      const time = Number(row.timeSpentSeconds || 0);
      return {
        date: row.date,
        views,
        timeSpentSeconds: time,
        avgTimeSeconds: views ? Math.round(time / views) : 0,
        uniqueReaders: Number(readers.uniqueReaders || 0),
        confirmedReaders: Number(readers.confirmedReaders || 0),
        anonymousReaders: Math.max(0, Number(readers.uniqueReaders || 0) - Number(readers.confirmedReaders || 0))
      };
    });

    const postRows = await all(
      db,
      `SELECT d.article_id AS id,
              COALESCE(NULLIF(t.slug,''), MAX(d.slug)) AS slug,
              COALESCE(NULLIF(t.title,''), MAX(d.title)) AS title,
              SUM(d.views) AS views,
              SUM(d.duration_seconds) AS timeSpentSeconds,
              COALESCE(MAX(t.last_viewed_at), MAX(d.updated_at)) AS lastViewedAt
       FROM current_affairs_article_daily d
       LEFT JOIN current_affairs_article_totals t ON t.article_id = d.article_id
       WHERE d.ist_date >= ? AND d.ist_date <= ?
       GROUP BY d.article_id
       HAVING SUM(d.views) > 0
       ORDER BY views DESC, timeSpentSeconds DESC, id ASC`,
      ...range
    );
    const postReaderRows = await all(
      db,
      `SELECT article_id AS id, COUNT(DISTINCT visitor_key) AS uniqueReaders,
              COUNT(DISTINCT CASE WHEN confirmed = 1 THEN visitor_key END) AS confirmedReaders
       FROM current_affairs_article_reader_days
       WHERE ist_date >= ? AND ist_date <= ?
       GROUP BY article_id`,
      ...range
    );
    const postReaderMap = new Map(postReaderRows.map((row) => [row.id, row]));
    byPost = postRows.map((row) => {
      const readers = postReaderMap.get(row.id) || {};
      return decoratePost({
        ...row,
        uniqueReaders: readers.uniqueReaders || 0,
        confirmedReaders: readers.confirmedReaders || 0
      });
    });

    const totals = await first(
      db,
      `SELECT COALESCE(SUM(views),0) AS views, COALESCE(SUM(duration_seconds),0) AS timeSpentSeconds
       FROM current_affairs_daily WHERE ist_date >= ? AND ist_date <= ?`,
      ...range
    );
    const readerTotals = await first(
      db,
      `SELECT COUNT(DISTINCT visitor_key) AS uniqueReaders,
              COUNT(DISTINCT CASE WHEN confirmed = 1 THEN visitor_key END) AS confirmedReaders
       FROM current_affairs_reader_days WHERE ist_date >= ? AND ist_date <= ?`,
      ...range
    );
    const views = Number(totals?.views || 0);
    const timeSpentSeconds = Number(totals?.timeSpentSeconds || 0);
    const uniqueReaders = Number(readerTotals?.uniqueReaders || 0);
    const confirmedReaders = Math.min(uniqueReaders, Number(readerTotals?.confirmedReaders || 0));
    summary = {
      views,
      timeSpentSeconds,
      avgTimeSeconds: views ? Math.round(timeSpentSeconds / views) : 0,
      uniqueReaders,
      confirmedReaders,
      anonymousReaders: Math.max(0, uniqueReaders - confirmedReaders),
      activePosts: byPost.length,
      postsWithActivity: byPost.length
    };
  }

  return {
    success: true,
    canonical: true,
    kind: 'current_affairs',
    from,
    to,
    summary,
    byDate,
    byPost,
    viewsById: viewsByIdMap(byPost)
  };
}

export async function currentAffairsCanonicalStats(db) {
  const totals = await first(
    db,
    `SELECT COALESCE(SUM(views),0) AS views, COALESCE(SUM(duration_seconds),0) AS timeSpentSeconds
     FROM current_affairs_article_totals`
  );
  const readers = await first(
    db,
    `SELECT COUNT(*) AS uniqueReaders, COALESCE(SUM(confirmed),0) AS confirmedReaders FROM current_affairs_readers`
  );
  const postRows = await allTimePostRows(db);
  const byPost = postRows.map((row) => decoratePost(row));
  const views = Number(totals?.views || 0);
  const timeSpentSeconds = Number(totals?.timeSpentSeconds || 0);
  const uniqueReaders = Number(readers?.uniqueReaders || 0);
  const confirmedReaders = Math.min(uniqueReaders, Number(readers?.confirmedReaders || 0));
  const byId = {};
  const bySlug = {};
  for (const row of byPost) {
    byId[row.id] = row;
    if (row.slug) bySlug[row.slug] = row;
  }
  return {
    success: true,
    canonical: true,
    allTime: true,
    summary: {
      views,
      timeSpentSeconds,
      avgTimeSeconds: views ? Math.round(timeSpentSeconds / views) : 0,
      uniqueReaders,
      confirmedReaders,
      anonymousReaders: Math.max(0, uniqueReaders - confirmedReaders),
      activePosts: byPost.length,
      postsWithActivity: byPost.length
    },
    byPost,
    byId,
    bySlug,
    viewsById: viewsByIdMap(byPost)
  };
}

// Indexed top-N from compact totals; only canonical qualifying views are counted.
export async function currentAffairsTopViewed(db, limit = 20) {
  const safeLimit = Math.max(1, Math.min(200, Math.trunc(Number(limit) || 20)));
  const rows = await all(
    db,
    `SELECT article_id AS id, slug, title, views, duration_seconds AS timeSpentSeconds,
            unique_readers AS uniqueReaders, last_viewed_at AS lastViewedAt
     FROM current_affairs_article_totals
     WHERE views > 0
     ORDER BY views DESC, duration_seconds DESC, article_id ASC
     LIMIT ?`,
    safeLimit
  );
  return rows.map((row) => ({
    id: String(row.id),
    slug: row.slug || '',
    title: row.title || row.slug || String(row.id),
    views: Number(row.views || 0),
    timeSpentSeconds: Number(row.timeSpentSeconds || 0),
    uniqueReaders: Number(row.uniqueReaders || 0),
    lastViewedAt: Number(row.lastViewedAt || 0)
  }));
}
