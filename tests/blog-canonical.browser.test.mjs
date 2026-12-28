// Browser + local Worker test for canonical blog tracking, public share UI,
// no public view counts, and admin canonical analytics.
// No production D1 or network resources are used.

import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

const root = process.cwd();
const worker = (await import(pathToFileURL(resolve(root, 'subscriptionx/worker.js')))).default;
const sql = new DatabaseSync(':memory:');
for (const name of readdirSync(resolve(root, 'subscriptionx/migrations')).sort()) {
  if (/^\d{4}_.+\.sql$/.test(name)) sql.exec(readFileSync(resolve(root, 'subscriptionx/migrations', name), 'utf8'));
}
const db = {
  prepare(text) {
    const bind = (...params) => ({
      first: async () => sql.prepare(text).get(...params) || null,
      all: async () => ({ results: sql.prepare(text).all(...params) }),
      run: async () => ({ meta: { changes: sql.prepare(text).run(...params).changes } })
    });
    return { ...bind(), bind };
  }
};

process.env.VITE_FIREBASE_API_KEY ||= 'local-blog-fixture';
process.env.VITE_BLOG_API_URL = '';
const server = await createServer({ root, server: { host: '127.0.0.1', port: 0, hmr: false } });
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;

const image = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
const posts = [
  {
    id: 'post_ibps_1',
    title: 'IBPS RRB Scale 2 & 3 Admit Card',
    slug: 'ibps-rrb-scale-2-3-admit-card',
    excerpt: 'IBPS RRB admit card details.',
    content: '<p>IBPS article body paragraph one with enough words for a readable article.</p><h2>Exam details</h2><p>More details for candidates.</p>',
    meta: { title: 'IBPS RRB Scale 2 & 3 Admit Card', description: 'IBPS RRB admit card details.', tags: 'Recruitment,IBPS', ogImage: image, category: 'Recruitment' },
    publishedAt: '2026-12-20T10:00:00.000Z',
    createdAt: '2026-12-20T10:00:00.000Z',
    authorName: 'Onlibry Team',
    views: 7924,
    legacyViews: 7924
  },
  {
    id: 'post_ugc_2',
    title: 'UGC NET Dec 2026 Schedule',
    slug: 'ugc-net-dec-2026-schedule',
    excerpt: 'UGC NET schedule details.',
    content: '<p>UGC NET article body paragraph with schedule information for readers.</p>',
    meta: { title: 'UGC NET Dec 2026 Schedule', description: 'UGC NET schedule details.', tags: 'UGC NET', ogImage: image, category: 'Exams' },
    publishedAt: '2026-12-19T10:00:00.000Z',
    createdAt: '2026-12-19T10:00:00.000Z',
    authorName: 'Onlibry Team',
    views: 450,
    legacyViews: 450
  },
  {
    id: 'post_hidden_3',
    title: 'Hidden Tab Article',
    slug: 'hidden-tab-article',
    excerpt: 'Hidden tab fixture.',
    content: '<p>Hidden tab fixture article body with enough words to read.</p>',
    meta: { title: 'Hidden Tab Article', description: 'Hidden tab fixture.', tags: 'Tests', ogImage: image, category: 'Tests' },
    publishedAt: '2026-12-18T10:00:00.000Z',
    createdAt: '2026-12-18T10:00:00.000Z',
    authorName: 'Onlibry Team',
    views: 77,
    legacyViews: 77
  }
];
const bySlug = new Map(posts.map(post => [post.slug, post]));
const byId = new Map(posts.map(post => [post.id, post]));

const logBatches = [];
const logEvents = () => logBatches.flat();
const canonicalRows = () => sql.prepare('SELECT post_id, slug, title, confirmed, duration_seconds FROM blog_canonical_views ORDER BY rowid').all();
const canonicalCount = (postId) => Number(sql.prepare('SELECT COUNT(*) AS n FROM blog_canonical_views WHERE post_id=?').get(postId).n);
const activityCount = (postId) => Number(sql.prepare("SELECT COUNT(*) AS n FROM sub_activity_events WHERE event_type='blog_view' AND resource_id=?").get(postId).n);
const durationOf = (postId) => Number(sql.prepare('SELECT COALESCE(SUM(duration_seconds),0) AS seconds FROM blog_canonical_views WHERE post_id=?').get(postId).seconds);
const loggedViews = (postId) => logEvents().filter(event => event?.event_type === 'blog_view' && event?.resource_id === postId);

async function waitFor(predicate, label = 'condition', timeout = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await predicate()) return;
    await delay(50);
  }
  assert.fail(`Timed out waiting for ${label}`);
}

async function flush(page) {
  await page.$eval('#flush-log', button => button.click());
  await delay(250);
}

let browser;
try {
  browser = await puppeteer.launch({
    executablePath: process.env.ONLIBRY_MANUAL_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu']
  });
  const browserUA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0';
  const page = await browser.newPage();
  await page.setUserAgent(browserUA);
  await page.setViewport({ width: 1280, height: 900 });
  const errors = [];
  page.on('pageerror', error => {
    errors.push(error.message);
    console.error(error.message);
  });
  // Shift only the monotonic clock so reading-duration checkpoints can be
  // exercised without waiting 30 real seconds.
  await page.evaluateOnNewDocument(() => {
    const actual = Date.now.bind(Date);
    window.fixtureClock = 0;
    Date.now = () => actual() + window.fixtureClock;
  });
  const preamble = 'import RefreshRuntime from "/@react-refresh";RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;';
  let failPostSlug = '';
  await page.setRequestInterception(true);
  page.on('request', async request => {
    try {
      const url = new URL(request.url());
      const json = (data, status = 200) => request.respond({ status, contentType: 'application/json', body: JSON.stringify(data) });
      if (url.origin !== origin) return request.abort();
      if (request.isNavigationRequest()) {
        return request.respond({ status: 200, contentType: 'text/html',
          body: `<div id="root"></div><script type="module">${preamble}</script><script type="module" src="/tests/blog-canonical.fixture.jsx"></script>` });
      }
      if (url.pathname === '/api/posts') return json({ success: true, posts });
      if (url.pathname.startsWith('/api/post/')) {
        const slug = decodeURIComponent(url.pathname.slice('/api/post/'.length));
        if (slug === failPostSlug) return json({ success: false, error: 'Service unavailable' }, 503);
        const post = bySlug.get(slug);
        return json(post ? { success: true, post } : { success: false, error: 'Post not found' }, post ? 200 : 404);
      }
      if (url.pathname === '/api/blog-author/api/admin/posts') {
        return json({ success: true, stats: { total: 3, published: 2, drafts: 1, legacyViews: 8451 }, total: 3, page: 0 });
      }
      if (url.pathname === '/api/loggerx') {
        const action = url.searchParams.get('action');
        if (action === 'log_event') {
          const body = JSON.parse(request.postData() || '[]');
          if (Array.isArray(body)) logBatches.push(body);
          const headers = {
            'Content-Type': 'application/json',
            'X-Client-User-Agent': request.headers()['user-agent'] || ''
          };
          if (request.headers().authorization) headers.Authorization = request.headers().authorization;
          const response = await worker.fetch(new Request(url.toString(), {
            method: request.method(),
            headers,
            body: request.postData()
          }), { DB: db });
          return request.respond({ status: response.status, contentType: 'application/json', body: await response.text() });
        }
        if (action === 'admin_content_analytics') {
          const response = await worker.fetch(new Request(url.toString(), {
            method: 'GET',
            headers: { Authorization: 'Bearer local-blog-fixture', 'X-Admin-Id': 'fixture-admin' }
          }), { DB: db, SUBSCRIPTION_GATEWAY_SECRET: 'local-blog-fixture' });
          return request.respond({ status: response.status, contentType: 'application/json', body: await response.text() });
        }
      }
      if (url.pathname.startsWith('/api/')) return json({ success: true });
      return request.continue();
    } catch (error) {
      console.error('Intercept failure:', error);
      try { return request.abort(); } catch { /* already handled */ }
    }
  });

  // Public listing: no view counts, functional share controls, responsive layout.
  await page.goto(origin + '/', { waitUntil: 'networkidle0' });
  await page.waitForSelector('article.blog-card');
  assert.equal(await page.$$eval('article.blog-card', cards => cards.length), posts.length * 2, 'listing grid plus recent-posts sidebar');
  let homeText = await page.evaluate(() => document.body.innerText);
  for (const raw of ['7,924', '7924', '450', '77']) assert.equal(homeText.includes(raw), false, `raw count ${raw} is hidden`);
  assert.equal(/\bviews?\b/i.test(homeText), false, 'public listing has no view-count text');
  const cardStructure = await page.$$eval('article.blog-card', cards => cards.map(card => ({
    hasCopyLink: Boolean(card.querySelector('a.blog-card-copy')),
    hasShareButton: Boolean(card.querySelector('button.blog-card-share')),
    shareOutsideLink: Boolean(card.querySelector('button.blog-card-share')) && !card.querySelector('a.blog-card-copy button'),
    shareLabel: card.querySelector('button.blog-card-share')?.getAttribute('aria-label') || ''
  })));
  assert.ok(cardStructure.every(card => card.hasCopyLink && card.hasShareButton && card.shareOutsideLink && card.shareLabel.startsWith('Share ')));

  await page.setViewport({ width: 390, height: 844 });
  await delay(100);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2), true, 'mobile listing has no overflow');
  assert.equal(await page.$eval('button.blog-card-share', button => {
    const rect = button.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.right <= window.innerWidth;
  }), true, 'mobile share button is visible');
  await page.setViewport({ width: 1280, height: 900 });

  // Fallback share dialog: canonical URL, copy feedback, WhatsApp, no navigation.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    window.__copied = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async text => { window.__copied = text; } }
    });
  });
  await page.click('article.blog-card:nth-of-type(1) button.blog-card-share');
  await page.waitForSelector('dialog.blog-share-dialog[open]');
  assert.equal(new URL(page.url()).pathname, '/');
  const canonical = 'https://onlibry.in/blog/ibps-rrb-scale-2-3-admit-card';
  const dialog = await page.$eval('dialog.blog-share-dialog', node => ({
    link: node.querySelector('input[aria-label="Article link"]')?.value,
    whatsapp: node.querySelector('a[aria-label="Share on WhatsApp"]')?.getAttribute('href') || ''
  }));
  assert.equal(dialog.link, canonical);
  assert.ok(dialog.whatsapp.startsWith('https://wa.me/?text='));
  assert.ok(dialog.whatsapp.includes(encodeURIComponent(canonical)));
  assert.ok(dialog.whatsapp.includes(encodeURIComponent('IBPS RRB Scale 2 & 3 Admit Card')));
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('dialog.blog-share-dialog button')].find(el => el.textContent.trim() === 'Copy link');
    button.click();
  });
  await page.waitForFunction(() => document.querySelector('dialog.blog-share-dialog [role="status"]')?.textContent.includes('Link copied'));
  assert.equal(await page.evaluate(() => window.__copied), canonical);
  await page.click('dialog.blog-share-dialog button[aria-label="Close"]');
  await page.waitForFunction(() => !document.querySelector('dialog.blog-share-dialog'));
  assert.equal(new URL(page.url()).pathname, '/');

  // Native share and user cancellation never navigate or raise errors.
  await page.evaluate(() => {
    window.__shared = [];
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async data => { window.__shared.push(data); }
    });
  });
  await page.click('article.blog-card:nth-of-type(2) button.blog-card-share');
  await page.waitForFunction(() => window.__shared.length === 1);
  const shared = await page.evaluate(() => window.__shared[0]);
  assert.equal(shared.url, 'https://onlibry.in/blog/ugc-net-dec-2026-schedule');
  assert.equal(shared.title, 'UGC NET Dec 2026 Schedule');
  assert.equal(new URL(page.url()).pathname, '/');
  assert.equal(await page.$('dialog.blog-share-dialog'), null);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async () => { throw new DOMException('Share canceled', 'AbortError'); }
    });
  });
  await page.click('article.blog-card:nth-of-type(1) button.blog-card-share');
  await delay(100);
  assert.equal(new URL(page.url()).pathname, '/');
  assert.equal(await page.$('dialog.blog-share-dialog'), null);

  // Card link navigates and the article page displays no view counts.
  await page.click('article.blog-card:nth-of-type(1) a.blog-card-copy');
  await page.waitForFunction(() => location.pathname === '/blog/ibps-rrb-scale-2-3-admit-card');
  await page.waitForSelector('article.blog-reading h1');
  assert.equal(await page.$eval('article.blog-reading h1', el => el.textContent), 'IBPS RRB Scale 2 & 3 Admit Card');
  const articleText = await page.evaluate(() => document.body.innerText);
  assert.equal(articleText.includes('7,924') || articleText.includes('7924'), false);
  assert.equal(/\bviews?\b/i.test(articleText), false);
  await flush(page);
  await waitFor(() => canonicalCount('post_ibps_1') === 1, 'first canonical view');
  assert.deepEqual({ ...canonicalRows()[0] }, {
    post_id: 'post_ibps_1',
    slug: 'ibps-rrb-scale-2-3-admit-card',
    title: 'IBPS RRB Scale 2 & 3 Admit Card',
    confirmed: 0,
    duration_seconds: 0
  });
  assert.equal(activityCount('post_ibps_1'), 1);
  const activity = sql.prepare("SELECT resource_id, resource_name, event_type, metadata, user_id FROM sub_activity_events WHERE event_type='blog_view' AND resource_id='post_ibps_1'").get();
  assert.equal(activity.resource_name, 'IBPS RRB Scale 2 & 3 Admit Card');
  assert.equal(activity.user_id, null);
  const activityMeta = JSON.parse(activity.metadata);
  assert.equal(activityMeta.post_id, 'post_ibps_1');
  assert.equal(activityMeta.slug, 'ibps-rrb-scale-2-3-admit-card');
  assert.equal(activityMeta.visitor_id, undefined);
  assert.equal(loggedViews('post_ibps_1').length, 1, 'StrictMode does not emit duplicate blog_view events');

  // Article share button fallback dialog.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });
  await page.click('button[title="Share this post"]');
  await page.waitForSelector('dialog.blog-share-dialog[open]');
  assert.equal(await page.$eval('dialog.blog-share-dialog input[aria-label="Article link"]', input => input.value), canonical);
  await page.click('dialog.blog-share-dialog button[aria-label="Close"]');
  await page.waitForFunction(() => !document.querySelector('dialog.blog-share-dialog'));

  // Active-visible reading duration excludes hidden-tab time and does not
  // create extra views.
  await page.evaluate(() => { window.fixtureClock += 45000; });
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await waitFor(() => durationOf('post_ibps_1') >= 45, 'visible duration checkpoint');
  await page.evaluate(() => { window.fixtureClock += 10000; });
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.evaluate(() => { window.fixtureClock += 12000; });
  await page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); });
  await waitFor(() => durationOf('post_ibps_1') >= 57, 'final visible duration');
  await flush(page);
  const duration = durationOf('post_ibps_1');
  assert.ok(duration >= 57 && duration < 67, `hidden 10s excluded, got ${duration}`);
  assert.equal(canonicalCount('post_ibps_1'), 1, 'duration never counts as another view');
  assert.equal(activityCount('post_ibps_1'), 1, 'duration never adds duplicate activity');
  assert.equal(loggedViews('post_ibps_1').length, 1, 'duration never emits another blog_view');

  // Independent article counts separately; previous tracker stops.
  await page.evaluate(() => {
    const link = [...document.querySelectorAll('aside a[href^="/blog/"]')].find(a => a.getAttribute('href') === '/blog/ugc-net-dec-2026-schedule');
    link.click();
  });
  await page.waitForFunction(() => location.pathname === '/blog/ugc-net-dec-2026-schedule');
  await page.waitForFunction(() => document.querySelector('article.blog-reading h1')?.textContent === 'UGC NET Dec 2026 Schedule');
  await flush(page);
  await waitFor(() => canonicalCount('post_ugc_2') === 1, 'second article view');
  assert.equal(canonicalCount('post_ibps_1'), 1);
  assert.equal(activityCount('post_ugc_2'), 1);

  // Reloading the same article within 30 minutes is deduplicated server-side.
  const beforeReloadViews = loggedViews('post_ugc_2').length;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('article.blog-reading h1')?.textContent === 'UGC NET Dec 2026 Schedule');
  await flush(page);
  await waitFor(() => loggedViews('post_ugc_2').length > beforeReloadViews, 'reload sends a qualifying attempt');
  await delay(200);
  assert.equal(canonicalCount('post_ugc_2'), 1, '30 minute dedup keeps one canonical view');
  assert.equal(activityCount('post_ugc_2'), 1, 'duplicate never adds LoggerX activity');

  // Preview query, invalid route and failed API never count.
  const totalBefore = canonicalRows().length;
  const viewsBefore = logEvents().filter(event => event?.event_type === 'blog_view').length;
  await page.goto(origin + '/blog/ibps-rrb-scale-2-3-admit-card?preview=1', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('article.blog-reading h1');
  await flush(page);
  await delay(150);
  await page.goto(origin + '/blog/not-a-real-post', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('Post Not Found'));
  await flush(page);
  failPostSlug = 'api-failure-post';
  await page.goto(origin + '/blog/api-failure-post', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('Post Not Found'));
  await flush(page);
  await delay(150);
  assert.equal(canonicalRows().length, totalBefore, 'preview/invalid/failed loads do not create views');
  assert.equal(logEvents().filter(event => event?.event_type === 'blog_view').length, viewsBefore, 'non-qualifying pages emit no canonical views');

  // A tab that starts hidden does not count until it becomes visible.
  const hiddenPage = await browser.newPage();
  await hiddenPage.setUserAgent(browserUA);
  await hiddenPage.evaluateOnNewDocument(() => {
    window.__vis = 'hidden';
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => window.__vis });
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => window.__vis !== 'visible' });
  });
  hiddenPage.on('pageerror', error => {
    errors.push(error.message);
    console.error(error.message);
  });
  await hiddenPage.setRequestInterception(true);
  hiddenPage.on('request', async request => {
    try {
      const url = new URL(request.url());
      const json = (data, status = 200) => request.respond({ status, contentType: 'application/json', body: JSON.stringify(data) });
      if (url.origin !== origin) return request.abort();
      if (request.isNavigationRequest()) {
        return request.respond({ status: 200, contentType: 'text/html',
          body: `<div id="root"></div><script type="module">${preamble}</script><script type="module" src="/tests/blog-canonical.fixture.jsx"></script>` });
      }
      if (url.pathname === '/api/posts') return json({ success: true, posts });
      if (url.pathname.startsWith('/api/post/')) {
        const slug = decodeURIComponent(url.pathname.slice('/api/post/'.length));
        const post = bySlug.get(slug);
        return json(post ? { success: true, post } : { success: false, error: 'Post not found' }, post ? 200 : 404);
      }
      if (url.pathname === '/api/loggerx' && url.searchParams.get('action') === 'log_event') {
        const body = JSON.parse(request.postData() || '[]');
        if (Array.isArray(body)) logBatches.push(body);
        const response = await worker.fetch(new Request(url.toString(), {
          method: request.method(),
          headers: { 'Content-Type': 'application/json', 'X-Client-User-Agent': request.headers()['user-agent'] || '' },
          body: request.postData()
        }), { DB: db });
        return request.respond({ status: response.status, contentType: 'application/json', body: await response.text() });
      }
      if (url.pathname.startsWith('/api/')) return json({ success: true });
      return request.continue();
    } catch (error) {
      console.error('Hidden page intercept failure:', error);
      try { return request.abort(); } catch { /* already handled */ }
    }
  });
  await hiddenPage.goto(origin + '/blog/hidden-tab-article', { waitUntil: 'domcontentloaded' });
  await hiddenPage.waitForFunction(() => document.querySelector('article.blog-reading h1')?.textContent === 'Hidden Tab Article');
  await flush(hiddenPage);
  await delay(200);
  assert.equal(canonicalCount('post_hidden_3'), 0, 'hidden initial tab does not qualify');
  await hiddenPage.evaluate(() => {
    window.__vis = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await flush(hiddenPage);
  await waitFor(() => canonicalCount('post_hidden_3') === 1, 'visible transition qualifies view');
  await hiddenPage.close();

  // Admin BloggerX Analytics shows canonical values, labels, and separate counts.
  await page.goto(origin + '/admin/analytics', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('Total Views (Canonical)'));
  await page.waitForFunction(() => document.body.innerText.includes('Posts with Activity'));
  await page.waitForFunction(() => document.body.innerText.includes('Published Posts'));
  const adminText = await page.evaluate(() => document.body.innerText);
  assert.equal(adminText.includes('Active Posts'), false);
  assert.equal(adminText.includes('7,924') || adminText.includes('7924'), false, 'legacy raw count is not mixed into analytics');
  assert.ok(adminText.includes('IBPS RRB Scale 2 & 3 Admit Card'));
  assert.ok(adminText.includes('UGC NET Dec 2026 Schedule'));
  assert.ok(adminText.includes('Hidden Tab Article'));
  assert.ok(adminText.includes('confirmed') && adminText.includes('anonymous'));
  const analyticsSummary = await callWorker('admin_content_analytics', origin + '/api/loggerx?action=admin_content_analytics&kind=blog&from=all');
  assert.equal(analyticsSummary.summary.views, 3);
  assert.equal(analyticsSummary.summary.postsWithActivity, 3);
  const distinctReaders = Number(sql.prepare('SELECT COUNT(*) AS n FROM blog_readers').get().n);
  assert.equal(analyticsSummary.summary.uniqueReaders, distinctReaders, 'readers are de-duplicated globally');
  assert.equal(analyticsSummary.summary.confirmedReaders + analyticsSummary.summary.anonymousReaders, analyticsSummary.summary.uniqueReaders);
  assert.ok(analyticsSummary.summary.uniqueReaders <= analyticsSummary.summary.views);
  const ibpsRow = analyticsSummary.byPost.find(row => row.id === 'post_ibps_1');
  assert.equal(ibpsRow.views, 1);
  assert.equal(ibpsRow.slug, 'ibps-rrb-scale-2-3-admit-card');
  assert.ok(ibpsRow.avgTimeSeconds >= 57 && ibpsRow.avgTimeSeconds < 67);
  assert.equal(analyticsSummary.summary.avgTimeSeconds, Math.round(analyticsSummary.summary.timeSpentSeconds / analyticsSummary.summary.views));
  const canonicalAll = await callWorker('admin_blog_canonical_stats', origin + '/api/loggerx?action=admin_blog_canonical_stats');
  assert.equal(canonicalAll.summary.views, analyticsSummary.summary.views);
  assert.equal(canonicalAll.summary.postsWithActivity, analyticsSummary.summary.postsWithActivity);

  assert.deepEqual(errors, []);
  console.log('Canonical blog tracking, share UI, public hiding and admin analytics passed in Edge.');
} finally {
  if (browser) await browser.close();
  await server.close();
  sql.close();
}

async function callWorker(action, url) {
  const response = await worker.fetch(new Request(url, {
    method: 'GET',
    headers: { Authorization: 'Bearer local-blog-fixture', 'X-Admin-Id': 'fixture-admin' }
  }), { DB: db, SUBSCRIPTION_GATEWAY_SECRET: 'local-blog-fixture' });
  assert.equal(response.status, 200, `${action} status`);
  return response.json();
}
