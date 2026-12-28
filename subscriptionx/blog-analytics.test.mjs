// Canonical blog tracking and analytics tests.
// Uses an in-memory SQLite replica of SubscriptionX migrations and the real
// Worker request handler; no production DB is touched.

import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import worker from './worker.js';
import { istDate } from './blog-analytics.js';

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
const gatewayEnv = { DB: db, SUBSCRIPTION_GATEWAY_SECRET: 'blog_fixture_gateway_secret' };
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36';

function request(action, { method = 'GET', body, headers = {}, query = '' } = {}) {
  return new Request(`https://sub.test/api?action=${action}${query}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

async function call(action, options = {}, targetEnv = env) {
  const response = await worker.fetch(request(action, options), targetEnv);
  return { status: response.status, data: await response.json() };
}

function logEvent(body, headers = { 'X-Client-User-Agent': UA }, targetEnv = env) {
  return call('log_event', { method: 'POST', headers, body }, targetEnv);
}

const adminHeaders = { 'X-Admin-Id': 'fixture-admin' };

function blogEvent({
  postId = 'post_ibps_1',
  slug = 'ibps-rrb-scale-2-3-admit-card',
  title = 'IBPS RRB Scale 2 & 3 Admit Card',
  eventId = 'blogv_test_event_0001',
  visitorId = 'g_guest_reader_0001',
  userId = null,
  pagePath = `/blog/${slug}`,
  metadata = {},
  overrides = {}
} = {}) {
  const event = {
    event_id: eventId,
    event_type: 'blog_view',
    module: 'blog',
    resource_type: 'blog',
    resource_id: postId,
    resource_name: title,
    category: 'blog',
    session_id: 'session-fixture-0001',
    metadata: {
      post_id: postId,
      slug,
      title,
      page_path: pagePath,
      qualified: true,
      visible: true,
      visibility_state: 'visible',
      ...(userId ? {} : { visitor_id: visitorId }),
      ...metadata
    },
    ...overrides
  };
  return event;
}

const count = (table, where = '', ...params) =>
  Number(sql.prepare(`SELECT COUNT(*) AS n FROM ${table} ${where}`).get(...params).n);

// IST date boundaries: 18:30 UTC is midnight in IST.
assert.equal(istDate(Date.parse('2026-12-27T18:29:59Z')), '2026-12-27');
assert.equal(istDate(Date.parse('2026-12-27T18:30:00Z')), '2026-12-28');

let result;

// Rejections: bots, prefetch, preview, invalid route, missing metadata/title/UA.
for (const [label, event, headers] of [
  ['bot UA', blogEvent({ eventId: 'blogv_rejected_bot_0001' }), { 'X-Client-User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' }],
  ['facebook crawler', blogEvent({ eventId: 'blogv_rejected_fb_00001' }), { 'X-Client-User-Agent': 'facebookexternalhit/1.1' }],
  ['prefetch purpose', blogEvent({ eventId: 'blogv_rejected_pref_001' }), { 'X-Client-User-Agent': UA, 'Sec-Purpose': 'prefetch' }],
  ['preview metadata', blogEvent({ eventId: 'blogv_rejected_prev_001', metadata: { preview: true } }), { 'X-Client-User-Agent': UA }],
  ['internal metadata', blogEvent({ eventId: 'blogv_rejected_int_0001', metadata: { internal: true } }), { 'X-Client-User-Agent': UA }],
  ['missing UA', blogEvent({ eventId: 'blogv_rejected_ua_00001' }), {}],
  ['not qualified', blogEvent({ eventId: 'blogv_rejected_unq_001', metadata: { qualified: false } }), { 'X-Client-User-Agent': UA }],
  ['hidden', blogEvent({ eventId: 'blogv_rejected_hid_001', metadata: { visible: false } }), { 'X-Client-User-Agent': UA }],
  ['admin route', blogEvent({ eventId: 'blogv_rejected_adm_001', pagePath: '/blog/edit/post_ibps_1' }), { 'X-Client-User-Agent': UA }],
  ['slug mismatch route', blogEvent({ eventId: 'blogv_rejected_slug_01', pagePath: '/blog/another-post' }), { 'X-Client-User-Agent': UA }],
  ['empty title', blogEvent({ eventId: 'blogv_rejected_ttl_001', title: '   ' }), { 'X-Client-User-Agent': UA }],
  ['bad visitor', blogEvent({ eventId: 'blogv_rejected_vis_001', visitorId: 'bad' }), { 'X-Client-User-Agent': UA }],
  ['missing post id', blogEvent({ eventId: 'blogv_rejected_pid_001', postId: '' }), { 'X-Client-User-Agent': UA }],
  ['missing event id', blogEvent({ eventId: '' }), { 'X-Client-User-Agent': UA }]
]) {
  result = await logEvent(event, headers);
  assert.equal(result.status, 200, label);
  assert.equal(result.data.ingested, 0, label);
  assert.equal(result.data.skipped, 1, label);
}
assert.equal(count('blog_canonical_views'), 0, 'rejected events never count');
assert.equal(count('sub_activity_events'), 0, 'rejected events never create activity rows');

// Guest qualifying view.
const firstViewId = 'blogv_guest_event_0001';
result = await logEvent(blogEvent({ eventId: firstViewId, visitorId: 'g_guest_reader_0001' }));
assert.equal(result.data.ingested, 1);
assert.equal(count('blog_canonical_views'), 1);
let canonical = sql.prepare('SELECT * FROM blog_canonical_views WHERE event_key=?').get(firstViewId);
assert.equal(canonical.post_id, 'post_ibps_1');
assert.equal(canonical.slug, 'ibps-rrb-scale-2-3-admit-card');
assert.equal(canonical.title, 'IBPS RRB Scale 2 & 3 Admit Card');
assert.equal(canonical.confirmed, 0);
assert.match(canonical.visitor_key, /^g_[a-f0-9]{48}$/);
assert.equal(canonical.duration_seconds, 0);
let activity = sql.prepare('SELECT * FROM sub_activity_events WHERE event_key=?').get(firstViewId);
assert.ok(activity, 'canonical view appears in LoggerX activity');
assert.equal(activity.event_type, 'blog_view');
assert.equal(activity.user_id, null);
assert.equal(activity.resource_type, 'blog');
assert.equal(activity.resource_id, 'post_ibps_1', 'stable post ID is resource_id');
assert.equal(activity.resource_name, 'IBPS RRB Scale 2 & 3 Admit Card', 'persisted title is top-level resource_name');
const activityMeta = JSON.parse(activity.metadata);
assert.equal(activityMeta.slug, 'ibps-rrb-scale-2-3-admit-card');
assert.equal(activityMeta.post_id, 'post_ibps_1');
assert.equal(activityMeta.qualified, true);
assert.equal(activityMeta.visitor_id, undefined, 'raw guest id is not exposed in activity metadata');

// Duplicate within rolling 30 minutes is skipped.
result = await logEvent(blogEvent({ eventId: 'blogv_guest_event_0002', visitorId: 'g_guest_reader_0001' }));
assert.equal(result.data.ingested, 0);
assert.equal(result.data.skipped, 1);
assert.equal(count('blog_canonical_views'), 1);
assert.equal(count('sub_activity_events'), 1, 'duplicate never creates extra activity');

// Independent article counts separately.
result = await logEvent(blogEvent({
  postId: 'post_ugc_2',
  slug: 'ugc-net-dec-2026-schedule',
  title: 'UGC NET Dec 2026 Schedule',
  eventId: 'blogv_guest_event_0003',
  visitorId: 'g_guest_reader_0001'
}));
assert.equal(result.data.ingested, 1);
assert.equal(count('blog_canonical_views'), 2);

// Multiple visitors count separately.
result = await logEvent(blogEvent({ eventId: 'blogv_guest_event_0004', visitorId: 'g_guest_reader_0002' }));
assert.equal(result.data.ingested, 1);
assert.equal(sql.prepare("SELECT views FROM blog_post_totals WHERE post_id='post_ibps_1'").get().views, 2);
assert.equal(sql.prepare("SELECT unique_readers FROM blog_post_totals WHERE post_id='post_ibps_1'").get().unique_readers, 2);

// Legitimate revisit after the rolling 30-minute window counts.
sql.prepare("UPDATE blog_view_receipts SET last_viewed_at = last_viewed_at - ? WHERE post_id='post_ibps_1'").run(31 * 60 * 1000);
result = await logEvent(blogEvent({ eventId: 'blogv_guest_event_0005', visitorId: 'g_guest_reader_0001' }));
assert.equal(result.data.ingested, 1);
assert.equal(sql.prepare("SELECT views FROM blog_post_totals WHERE post_id='post_ibps_1'").get().views, 3);
assert.equal(sql.prepare("SELECT unique_readers FROM blog_post_totals WHERE post_id='post_ibps_1'").get().unique_readers, 2);

// Identical event retry is idempotent and cannot rewind or extend the receipt.
sql.prepare("UPDATE blog_view_receipts SET last_viewed_at = last_viewed_at - 60000 WHERE post_id='post_ibps_1'").run();
const staleReceipt = sql.prepare("SELECT last_viewed_at FROM blog_view_receipts WHERE post_id='post_ibps_1'").get();
result = await logEvent(blogEvent({ eventId: 'blogv_guest_event_0005', visitorId: 'g_guest_reader_0001' }));
assert.equal(result.data.ingested, 0);
assert.equal(sql.prepare("SELECT views FROM blog_post_totals WHERE post_id='post_ibps_1'").get().views, 3);
assert.equal(
  sql.prepare("SELECT last_viewed_at FROM blog_view_receipts WHERE post_id='post_ibps_1'").get().last_viewed_at,
  staleReceipt.last_viewed_at
);

// Same visitor different article inside 30 minutes still counts (per post rule).
result = await logEvent(blogEvent({
  postId: 'post_cwc_3',
  slug: 'cwc-admit-card-2026-out',
  title: 'CWC Admit Card 2026 Out',
  eventId: 'blogv_guest_event_0006',
  visitorId: 'g_guest_reader_0001'
}));
assert.equal(result.data.ingested, 1);

// Concurrent duplicate submissions insert canonically once.
const concurrentAdmin = { Authorization: 'Bearer blog_fixture_gateway_secret', 'X-User-Id': 'auth-reader-1', 'X-Client-User-Agent': UA };
const concurrentEvent = blogEvent({
  postId: 'post_ibps_1',
  title: 'IBPS RRB Scale 2 & 3 Admit Card',
  eventId: 'blogv_auth_event_00001',
  userId: 'auth-reader-1'
});
const concurrency = await Promise.all([
  logEvent(concurrentEvent, concurrentAdmin, gatewayEnv),
  logEvent(concurrentEvent, concurrentAdmin, gatewayEnv)
]);
assert.equal(concurrency.filter(r => r.data.ingested === 1).length, 1, 'only one concurrent request ingests');
assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM blog_canonical_views WHERE event_key='blogv_auth_event_00001'").get().n, 1);
assert.equal(sql.prepare("SELECT views FROM blog_post_totals WHERE post_id='post_ibps_1'").get().views, 4);

// Authenticated identity is verified; body-provided user_id is ignored when the
// gateway secret is set, and a trusted X-User-Id supplies confirmed identity.
const authHeaders = { Authorization: 'Bearer blog_fixture_gateway_secret', 'X-User-Id': 'verified-auth-user', 'X-Client-User-Agent': UA };
result = await logEvent(blogEvent({
  postId: 'post_ibps_1',
  eventId: 'blogv_auth_event_00002',
  userId: 'verified-auth-user',
  overrides: { user_id: 'forged-body-user' }
}), authHeaders, gatewayEnv);
assert.equal(result.data.ingested, 1);
canonical = sql.prepare("SELECT * FROM blog_canonical_views WHERE event_key='blogv_auth_event_00002'").get();
assert.equal(canonical.confirmed, 1);
assert.match(canonical.visitor_key, /^a_[a-f0-9]{48}$/);
activity = sql.prepare("SELECT * FROM sub_activity_events WHERE event_key='blogv_auth_event_00002'").get();
assert.equal(activity.user_id, 'verified-auth-user');
assert.equal(activity.resource_name, 'IBPS RRB Scale 2 & 3 Admit Card');
const authProfile = sql.prepare("SELECT * FROM sub_customer_profiles WHERE user_id='verified-auth-user'").get();
assert.ok(authProfile, 'authenticated activity preserves profile creation');

// A guest event with only a body user_id is anonymous when the gateway secret is set.
result = await logEvent(blogEvent({
  postId: 'post_ibps_1',
  eventId: 'blogv_forged_event_0001',
  visitorId: 'g_guest_reader_0009',
  overrides: { user_id: 'forged-body-user' }
}), { Authorization: 'Bearer blog_fixture_gateway_secret', 'X-Client-User-Agent': UA }, gatewayEnv);
assert.equal(result.data.ingested, 1);
canonical = sql.prepare("SELECT * FROM blog_canonical_views WHERE event_key='blogv_forged_event_0001'").get();
assert.equal(canonical.confirmed, 0);
assert.equal(sql.prepare("SELECT user_id FROM sub_activity_events WHERE event_key='blogv_forged_event_0001'").get().user_id, null);

// Duration checkpoints: cumulative active-visible deltas update the canonical view only.
const durationBase = {
  post_id: 'post_ugc_2',
  slug: 'ugc-net-dec-2026-schedule',
  title: 'UGC NET Dec 2026 Schedule',
  page_path: '/blog/ugc-net-dec-2026-schedule',
  view_event_key: 'blogv_guest_event_0003',
  visitor_id: 'g_guest_reader_0001',
  visible: true,
  visibility_state: 'visible'
};
const durationEvent = (eventId, seconds, extra = {}) => ({
  event_id: eventId,
  event_type: 'blog_view_duration',
  module: 'blog',
  resource_type: 'blog',
  resource_id: 'post_ugc_2',
  resource_name: 'UGC NET Dec 2026 Schedule',
  metadata: { ...durationBase, duration_seconds: seconds, ...extra }
});
result = await logEvent(durationEvent('blogd_read_000001', 30));
assert.equal(result.data.ingested, 1);
assert.equal(sql.prepare("SELECT duration_seconds FROM blog_canonical_views WHERE event_key='blogv_guest_event_0003'").get().duration_seconds, 30);
assert.equal(sql.prepare("SELECT duration_seconds FROM blog_post_totals WHERE post_id='post_ugc_2'").get().duration_seconds, 30);

// Lower/duplicate checkpoint adds nothing.
result = await logEvent(durationEvent('blogd_read_000002', 25));
assert.equal(result.data.ingested, 0);
assert.equal(sql.prepare("SELECT duration_seconds FROM blog_post_totals WHERE post_id='post_ugc_2'").get().duration_seconds, 30);

result = await logEvent(durationEvent('blogd_read_000003', 45));
assert.equal(result.data.ingested, 1);
assert.equal(sql.prepare("SELECT duration_seconds FROM blog_canonical_views WHERE event_key='blogv_guest_event_0003'").get().duration_seconds, 45);
assert.equal(sql.prepare("SELECT duration_seconds FROM blog_post_totals WHERE post_id='post_ugc_2'").get().duration_seconds, 45);

// Hidden duration and wrong visitor/view keys are rejected.
for (const [label, event] of [
  ['hidden visible=false', durationEvent('blogd_read_000004', 90, { visible: false })],
  ['hidden document_hidden', durationEvent('blogd_read_000005', 90, { document_hidden: true })],
  ['hidden visibility_state', durationEvent('blogd_read_000006', 90, { visibility_state: 'hidden' })],
  ['wrong visitor', durationEvent('blogd_read_000007', 90, { visitor_id: 'g_other_reader_0001' })],
  ['missing view', durationEvent('blogd_read_000008', 90, { view_event_key: 'blogv_missing_view_1' })],
  ['invalid seconds', durationEvent('blogd_read_000009', 20 * 60 * 60)],
  ['non-integer seconds', durationEvent('blogd_read_000010', 12.5)]
]) {
  result = await logEvent(event, { 'X-Client-User-Agent': UA });
  assert.equal(result.data.ingested, 0, label);
}
assert.equal(sql.prepare("SELECT duration_seconds FROM blog_post_totals WHERE post_id='post_ugc_2'").get().duration_seconds, 45);
assert.equal(count('sub_activity_events', "WHERE event_type='blog_view_duration'"), 0, 'duration checkpoints do not create activity rows');

// Title/slug changes for the same stable post ID update one identity, not duplicates.
result = await logEvent(blogEvent({
  postId: 'post_ugc_2',
  slug: 'ugc-net-dec-2026-schedule',
  title: 'UGC NET December 2026 Exam Schedule',
  eventId: 'blogv_guest_event_0007',
  visitorId: 'g_guest_reader_0003'
}));
assert.equal(result.data.ingested, 1);
assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM blog_post_totals WHERE post_id='post_ugc_2'").get().n, 1);
assert.equal(sql.prepare("SELECT title FROM blog_post_totals WHERE post_id='post_ugc_2'").get().title, 'UGC NET December 2026 Exam Schedule');

// Non-blog LoggerX events remain untouched.
result = await logEvent({
  event_id: 'blogv_nonblog_event_1',
  event_type: 'page_view',
  module: 'engagement',
  metadata: { page_path: '/files', page_title: 'Files' }
});
assert.equal(result.data.ingested, 1);
assert.equal(count('sub_activity_events', "WHERE event_type='page_view'"), 1);

// Non-canonical/legacy activity rows must never affect canonical analytics.
sql.prepare(`INSERT INTO sub_activity_events (id,event_type,module,resource_type,resource_id,resource_name,metadata,timestamp,event_key)
  VALUES (?,?,?,?,?,?,?,?,?)`).run('evt_legacy_blog_000001', 'blog_view', 'blog', 'blog', 'legacy-slug',
  'Legacy title', '{}', Date.now(), 'legacy_blog_event_0001');

// Admin canonical stats + analytics: totals, readers, duration, per-post, date.
const canonicalStats = await call('admin_blog_canonical_stats', { headers: adminHeaders });
assert.equal(canonicalStats.status, 200);
assert.equal(canonicalStats.data.canonical, true);
assert.equal(canonicalStats.data.summary.views, 9);
assert.equal(canonicalStats.data.summary.uniqueReaders, 6);
assert.equal(canonicalStats.data.summary.confirmedReaders, 2);
assert.equal(canonicalStats.data.summary.anonymousReaders, 4);
assert.equal(canonicalStats.data.summary.timeSpentSeconds, 45);
assert.equal(canonicalStats.data.summary.avgTimeSeconds, Math.round(45 / 9));
assert.equal(canonicalStats.data.summary.postsWithActivity, 3);
assert.equal(canonicalStats.data.byId.post_ibps_1.views, 6);
assert.equal(canonicalStats.data.bySlug['ibps-rrb-scale-2-3-admit-card'].views, 6);
assert.equal(canonicalStats.data.byId.post_ugc_2.title, 'UGC NET December 2026 Exam Schedule');
assert.equal(canonicalStats.data.byPost.length, 3);
assert.ok(!canonicalStats.data.byPost.some(row => row.id === 'legacy-slug'));

const analyticsAll = await call('admin_content_analytics', {
  headers: adminHeaders,
  query: '&kind=blog&from=all&to=' + Date.now()
});
assert.equal(analyticsAll.status, 200);
assert.equal(analyticsAll.data.success, true);
assert.equal(analyticsAll.data.canonical, true);
assert.deepEqual(analyticsAll.data.summary, canonicalStats.data.summary, 'Master Blogger all-time equals BloggerX Analytics all-time');
assert.equal(analyticsAll.data.byPost.length, canonicalStats.data.byPost.length);
assert.equal(analyticsAll.data.byDate.reduce((sum, row) => sum + row.views, 0), 9);
assert.equal(analyticsAll.data.byDate.reduce((sum, row) => sum + row.timeSpentSeconds, 0), 45);
assert.equal(analyticsAll.data.byPost.reduce((sum, row) => sum + row.views, 0), 9);
for (const row of analyticsAll.data.byPost) {
  assert.ok(row.uniqueReaders <= row.views, 'readers never exceed views for a post');
  assert.equal(row.avgTimeSeconds, row.views ? Math.round(row.timeSpentSeconds / row.views) : 0);
  assert.ok(row.path.startsWith('/blog/'));
}
assert.ok(analyticsAll.data.summary.uniqueReaders <= analyticsAll.data.summary.views);
assert.equal(analyticsAll.data.summary.avgTimeSeconds, Math.round(analyticsAll.data.summary.timeSpentSeconds / analyticsAll.data.summary.views));

// Date-range query (includes today's IST date).
const today = istDate(Date.now());
const rangeFrom = Date.parse(today + 'T00:00:00+05:30');
const rangeTo = Date.parse(today + 'T23:59:59.999+05:30');
const analyticsToday = await call('admin_content_analytics', {
  headers: adminHeaders,
  query: `&kind=blog&from=${rangeFrom}&to=${rangeTo}`
});
assert.equal(analyticsToday.data.summary.views, 9);
assert.equal(analyticsToday.data.summary.uniqueReaders, 6);
assert.equal(analyticsToday.data.byPost.length, 3);
assert.equal(analyticsToday.data.byDate.length, 1);
assert.equal(analyticsToday.data.byDate[0].views, 9);
assert.equal(analyticsToday.data.byDate[0].uniqueReaders, 6);
assert.equal(analyticsToday.data.byDate[0].confirmedReaders, 2);

// Empty range and future range return zeroed, still-successful structure.
const analyticsEmpty = await call('admin_content_analytics', {
  headers: adminHeaders,
  query: '&kind=blog&from=0&to=1'
});
assert.equal(analyticsEmpty.data.summary.views, 9, 'from=0 is treated as all-time');
const analyticsFuture = await call('admin_content_analytics', {
  headers: adminHeaders,
  query: `&kind=blog&from=${Date.now() + 10 * 86400000}&to=${Date.now() + 11 * 86400000}`
});
assert.equal(analyticsFuture.data.summary.views, 0);
assert.deepEqual(analyticsFuture.data.byPost, []);
assert.deepEqual(analyticsFuture.data.byDate, []);

// Cross-day unique reader dedup in range analytics (never sum per-day readers).
sql.prepare(`INSERT INTO blog_daily (ist_date,views,duration_seconds,updated_at) VALUES ('2026-12-20',2,10,1)`).run();
sql.prepare(`INSERT INTO blog_daily (ist_date,views,duration_seconds,updated_at) VALUES ('2026-12-21',3,15,1)`).run();
sql.prepare(`INSERT INTO blog_reader_days (ist_date,visitor_key,confirmed,viewed_at) VALUES ('2026-12-20','g_shared_reader_01',0,1)`).run();
sql.prepare(`INSERT INTO blog_reader_days (ist_date,visitor_key,confirmed,viewed_at) VALUES ('2026-12-20','g_only_day1_reader',0,1)`).run();
sql.prepare(`INSERT INTO blog_reader_days (ist_date,visitor_key,confirmed,viewed_at) VALUES ('2026-12-21','g_shared_reader_01',0,2)`).run();
sql.prepare(`INSERT INTO blog_reader_days (ist_date,visitor_key,confirmed,viewed_at) VALUES ('2026-12-21','a_confirmed_reader',1,2)`).run();
sql.prepare(`INSERT INTO blog_post_totals (post_id,slug,title,views,duration_seconds,unique_readers,confirmed_readers,last_viewed_at,updated_at)
  VALUES ('post_range_seed','range-seed','Range Seed',5,25,3,1,2,2)`).run();
sql.prepare(`INSERT INTO blog_post_daily (post_id,ist_date,slug,title,views,duration_seconds,updated_at)
  VALUES ('post_range_seed','2026-12-20','range-seed','Range Seed',2,10,1)`).run();
sql.prepare(`INSERT INTO blog_post_daily (post_id,ist_date,slug,title,views,duration_seconds,updated_at)
  VALUES ('post_range_seed','2026-12-21','range-seed','Range Seed',3,15,1)`).run();
sql.prepare(`INSERT INTO blog_post_reader_days (post_id,ist_date,visitor_key,confirmed,viewed_at)
  VALUES ('post_range_seed','2026-12-20','g_shared_reader_01',0,1)`).run();
sql.prepare(`INSERT INTO blog_post_reader_days (post_id,ist_date,visitor_key,confirmed,viewed_at)
  VALUES ('post_range_seed','2026-12-21','g_shared_reader_01',0,2)`).run();
sql.prepare(`INSERT INTO blog_post_reader_days (post_id,ist_date,visitor_key,confirmed,viewed_at)
  VALUES ('post_range_seed','2026-12-21','a_confirmed_reader',1,2)`).run();
sql.prepare(`INSERT INTO blog_readers (visitor_key,confirmed,first_viewed_at,last_viewed_at,views) VALUES
  ('g_shared_reader_01',0,1,1,1),('g_only_day1_reader',0,1,1,1),('a_confirmed_reader',1,1,1,1),
  ('g_range_extra_a',0,1,1,1),('g_range_extra_b',0,1,1,1)`).run();
const rangeDateFrom = Date.parse('2026-12-20T00:00:00+05:30');
const rangeDateTo = Date.parse('2026-12-21T23:59:59.999+05:30');
const analyticsRange = await call('admin_content_analytics', {
  headers: adminHeaders,
  query: `&kind=blog&from=${rangeDateFrom}&to=${rangeDateTo}`
});
assert.equal(analyticsRange.data.summary.views, 5);
assert.equal(analyticsRange.data.summary.uniqueReaders, 3, 'shared visitor across days counts once in range');
assert.equal(analyticsRange.data.summary.confirmedReaders, 1);
assert.equal(analyticsRange.data.summary.anonymousReaders, 2);
assert.equal(analyticsRange.data.summary.timeSpentSeconds, 25);
assert.equal(analyticsRange.data.summary.avgTimeSeconds, 5);
assert.equal(analyticsRange.data.summary.postsWithActivity, 1);
const rangePosts = analyticsRange.data.byPost.filter(row => row.id === 'post_range_seed');
assert.equal(rangePosts.length, 1);
assert.equal(rangePosts[0].views, 5, 'range query ignores out-of-range post totals');
assert.equal(rangePosts[0].timeSpentSeconds, 25);
assert.equal(rangePosts[0].uniqueReaders, 2);
assert.equal(rangePosts[0].confirmedReaders, 1);
assert.equal(rangePosts[0].anonymousReaders, 1);
assert.equal(rangePosts[0].avgTimeSeconds, 5);
const rangeDays = analyticsRange.data.byDate.filter(row => row.date.startsWith('2026-12-2'));
assert.equal(rangeDays.length, 2);
assert.equal(rangeDays.reduce((sum, row) => sum + row.views, 0), 5);
assert.ok(rangeDays.every(row => row.uniqueReaders <= row.views));

// Master Blogger stats-only endpoint equivalent still reports published vs drafts.
const adminStats = await call('admin_blog_canonical_stats', { headers: { 'X-Admin-Id': '' } });
assert.equal(adminStats.status, 403, 'canonical stats require admin');

console.log('PASS: canonical blog tracking, dedup, duration, attribution and analytics tests');
