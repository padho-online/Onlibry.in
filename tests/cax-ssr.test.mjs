// CurrentAffairsX SSR/SEO/sanitisation regression. Exercises the real
// lib/currentaffairs-public.js handler with a mocked public Worker feed and
// template. No network or production resources are touched.

import assert from 'node:assert/strict';
import handler, { sanitizeArticleHtml, renderArticleBody } from '../lib/currentaffairs-public.js';
import { ALL_CATEGORIES } from '../lib/currentaffairs-categories.js';

const TEMPLATE = '<!doctype html><html><head><!-- RENDERX_HEAD --></head><body><div id="root"></div></body></html>';

function mockResponse() {
  const out = { statusCode: 200, headers: {}, body: undefined };
  const res = {
    status(code) { out.statusCode = code; return res; },
    setHeader(name, value) { out.headers[name.toLowerCase()] = value; return res; },
    send(value) { out.body = value; return res; },
    json(value) { out.body = value; out.json = true; return res; },
    end() { return res; },
    redirect(code, location) { out.statusCode = code; out.headers.location = location; return res; }
  };
  return { res, out };
}

function query(values = {}) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

async function render({ path = '', query: values = {}, origin = 'https://cax.test', fetchPublic, method = 'GET' } = {}) {
  const { res, out } = mockResponse();
  const req = {
    method,
    query: { ...query(values), path },
    url: '/current-affairs' + (path ? '/' + path : ''),
    originalUrl: '/current-affairs' + (path ? '/' + path : '') + (values.slug ? '?slug=' + values.slug : ''),
    currentAffairsOrigin: origin,
    fetchPublic,
    loadRenderTemplate: async () => TEMPLATE
  };
  await handler(req, res);
  return out;
}

function workerJson(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload, text: async () => JSON.stringify(payload) };
}

const publishedArticle = {
  id: '101',
  slug: 'upsc-prelims-2027-notification',
  title: 'UPSC Prelims 2027 Notification & Analysis',
  description: 'Complete exam analysis with key dates and eligibility.',
  category: 'Polity & Governance',
  body: '## Why in News\n\nUPSC released the **notification** with [official link](https://upsc.gov.in/notification).\n\n- First point\n- Second point\n\n| Exam | Date |\n| --- | --- |\n| Prelims | 2027-05-23 |\n\n> Important note\n\n```js\nconst x = 1 < 2;\n```\n\n![Map](https://www.pib.gov.in/map.png)',
  mcqs: JSON.stringify([{ question: 'Who conducts UPSC?', options: ['UPSC', 'SSC', 'RBI', 'NITI'], answer: 'UPSC', explanation: 'UPSC conducts the civil services examination.' }]),
  source: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=101',
  source_tables: JSON.stringify([[['Exam', 'Date'], ['Prelims', '2027-05-23']]]),
  images: JSON.stringify(['https://www.pib.gov.in/photo.jpg', 'https://evil.example/x.jpg']),
  published: '2026-12-20 10:00:00',
  updated: '2026-12-21 11:30:00'
};

// Article SSR: one canonical metadata set, NewsArticle JSON-LD, rich safe
// Markdown, source tables, MCQs and bootstrap data.
const articleOut = await render({
  path: 'article/' + publishedArticle.slug,
  fetchPublic: async (url) => {
    assert.equal(url.origin, 'https://cax.test');
    assert.equal(url.searchParams.get('slug'), publishedArticle.slug);
    return workerJson(publishedArticle);
  }
});
assert.equal(articleOut.statusCode, 200);
assert.equal(articleOut.headers['content-type'], 'text/html; charset=utf-8');
const articleHtml = articleOut.body;
for (const marker of [
  '<title data-renderx data-cax-renderx data-cax-key="title">UPSC Prelims 2027 Notification &amp; Analysis | Onlibry</title>',
  'data-cax-key="description"',
  'data-cax-key="canonical" rel="canonical" href="https://onlibry.in/current-affairs/article/upsc-prelims-2027-notification"',
  'data-cax-key="og:title"',
  'data-cax-key="og:description"',
  'data-cax-key="og:image" property="og:image" content="https://www.pib.gov.in/photo.jpg"',
  'data-cax-key="twitter:card" name="twitter:card" content="summary_large_image"',
  'data-cax-key="article:published_time" property="article:published_time" content="2026-12-20T10:00:00Z"',
  'data-cax-key="article:modified_time" property="article:modified_time" content="2026-12-21T11:30:00Z"',
  'data-cax-key="ld+json"',
  '"@type":"NewsArticle"',
  '"url":"https://onlibry.in/current-affairs/article/upsc-prelims-2027-notification"'
]) {
  assert.ok(articleHtml.includes(marker), `missing marker: ${marker}`);
}
assert.equal((articleHtml.match(/rel="canonical"/g) || []).length, 1, 'canonical must not duplicate');
assert.equal((articleHtml.match(/name="description"/g) || []).length, 1, 'description must not duplicate');
assert.equal((articleHtml.match(/property="og:title"/g) || []).length, 1, 'og:title must not duplicate');
assert.equal((articleHtml.match(/property="og:image"/g) || []).length, 1, 'og:image must not duplicate');
assert.equal((articleHtml.match(/application\/ld\+json/g) || []).length, 1, 'JSON-LD must not duplicate');
assert.equal((articleHtml.match(/name="robots"/g) || []).length, 0, 'published article must not be noindex');
assert.ok(articleHtml.includes('<h2>Why in News</h2>'));
assert.ok(articleHtml.includes('<strong>notification</strong>'));
assert.ok(articleHtml.includes('<a href="https://upsc.gov.in/notification" rel="noopener noreferrer">official link</a>'));
assert.ok(articleHtml.includes('<ul><li>First point</li><li>Second point</li></ul>'));
assert.ok(articleHtml.includes('<table><thead><tr><th>Exam</th><th>Date</th></tr></thead>'));
assert.ok(articleHtml.includes('<blockquote>Important note</blockquote>'));
assert.ok(articleHtml.includes('<pre><code>const x = 1 &lt; 2;</code></pre>'));
assert.ok(articleHtml.includes('<img src="https://www.pib.gov.in/map.png" alt="Map" loading="lazy">'));
assert.ok(articleHtml.includes('Official source data 1'));
assert.ok(articleHtml.includes('cax-ssr-practice'));
assert.ok(articleHtml.includes('Who conducts UPSC?'));
assert.ok(articleHtml.includes('Answer: UPSC. UPSC conducts the civil services examination.'));
assert.equal(articleHtml.includes('<img src="https://evil.example'), false, 'non-PIB image hosts are rejected');

// Bootstrap JSON safely escapes closing script tags and round-trips.
const bootstrapMatch = articleHtml.match(/<script id="cax-initial-data" type="application\/json">([\s\S]*?)<\/script>/);
assert.ok(bootstrapMatch);
assert.equal(bootstrapMatch[1].includes('</script>'), false);
const bootstrap = JSON.parse(bootstrapMatch[1]);
assert.equal(bootstrap.view, 'article');
assert.equal(bootstrap.slug, publishedArticle.slug);
assert.equal(bootstrap.status, 200);
assert.equal(bootstrap.payload.slug, publishedArticle.slug);

// HTML body sanitisation: scripts, event handlers, unsafe URLs and embeds are
// removed while safe formatting and links remain.
const dirty = sanitizeArticleHtml(`
  <p onclick="steal()">Hello <strong>world</strong><script>alert(1)</script></p>
  <iframe src="https://evil.test"></iframe>
  <svg><circle onload="x()"></circle></svg>
  <a href="javascript:alert(1)" target="_blank">Bad link</a>
  <a href="https://upsc.gov.in" onmouseover="x()">Good link</a>
  <img src="https://www.pib.gov.in/a.jpg" onerror="alert(1)" style="position:fixed">
  <img src="javascript:alert(1)" alt="bad">
  <div style="color:red">Styled</div>
  <!-- hidden --><table><tr><td colspan="2">Cell</td></tr></table>
`);
assert.ok(dirty.includes('<p>Hello <strong>world</strong></p>'));
assert.ok(dirty.includes('<a href="https://upsc.gov.in/" rel="noopener noreferrer">Good link</a>'));
assert.ok(dirty.includes('<img src="https://www.pib.gov.in/a.jpg" loading="lazy">'));
assert.ok(dirty.includes('<div>Styled</div>'));
assert.ok(dirty.includes('<td colspan="2">Cell</td>'));
for (const bad of ['<script', 'alert(1)', 'onclick', 'onerror', 'onmouseover', 'onload', 'javascript:', '<iframe', '<svg', 'style=', 'target=']) {
  assert.equal(dirty.includes(bad), false, `sanitizer leaked ${bad}`);
}
assert.equal(renderArticleBody('<p>Safe</p><script>x</script>').includes('x'), false);
assert.ok(renderArticleBody('## Heading\n\nParagraph').includes('<h2>Heading</h2>'));

// Malicious metadata/listing HTML is escaped in HTML and safely encoded in the
// bootstrap JSON.
const listingPayload = {
  success: true,
  view: 'cax-listing',
  items: Array.from({ length: 24 }, (_, index) => ({
    id: String(index + 1),
    slug: `story-${index + 1}`,
    title: index === 0 ? 'Story </script><script>alert(1)</script> & more' : `Story ${index + 1}`,
    description: index === 0 ? '<img src=x onerror=alert(1)>' : `Description ${index + 1}`,
    category: ALL_CATEGORIES[0],
    published: '2026-12-20 10:00:00',
    updated: '2026-12-20 10:00:00',
    images: JSON.stringify(['https://www.pib.gov.in/a.jpg'])
  })),
  page: 2,
  pageSize: 24,
  total: 1100,
  totalPages: 46,
  hasMore: true,
  categories: ALL_CATEGORIES
};
const listingOut = await render({
  path: 'articles',
  query: { page: '2', q: 'scheme', sort: 'newest' },
  fetchPublic: async (url) => {
    assert.equal(url.searchParams.get('view'), 'cax-listing');
    assert.equal(url.searchParams.get('page'), '2');
    assert.equal(url.searchParams.get('search'), 'scheme');
    assert.equal(url.searchParams.get('sort'), 'newest');
    return workerJson(listingPayload);
  }
});
assert.equal(listingOut.statusCode, 200);
const listingHtml = listingOut.body;
assert.ok(listingHtml.includes('"@type":"CollectionPage"'));
assert.ok(listingHtml.includes('content="https://onlibry.in/current-affairs/articles"') || listingHtml.includes('rel="canonical" href="https://onlibry.in/current-affairs/articles"'));
assert.ok(listingHtml.includes('1100 articles'));
assert.ok(listingHtml.includes('Page 2 of 46'));
assert.ok(listingHtml.includes('href="/current-affairs?q=scheme&amp;sort=newest&amp;page=3"'), 'pagination preserves query and sort');
assert.ok(listingHtml.includes('&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt; &amp; more'), 'listing title escaped');
assert.ok(listingHtml.includes('&lt;img src=x onerror=alert(1)&gt;'), 'listing description escaped');
assert.equal(listingHtml.includes('<script>alert(1)</script>'), false);
assert.equal(listingHtml.includes('<img src=x'), false);
const listingBootstrapRaw = listingHtml.match(/<script id="cax-initial-data" type="application\/json">([\s\S]*?)<\/script>/)[1];
assert.equal(listingBootstrapRaw.includes('</script>'), false);
const listingBootstrap = JSON.parse(listingBootstrapRaw);
assert.equal(listingBootstrap.payload.total, 1100);
assert.equal(listingBootstrap.payload.page, 2);
assert.ok(listingHtml.includes('Most viewed') && listingHtml.includes('data-cax-most-viewed'));

// Legacy array-shaped listing fallback also renders safely.
const legacyOut = await render({
  path: '',
  fetchPublic: async () => workerJson(listingPayload.items.slice(0, 2))
});
assert.equal(legacyOut.statusCode, 200);
assert.ok(legacyOut.body.includes('Story 2'));

// 404 slugs and unknown routes render noindex once and never leak metadata
// from a missing article.
const missingOut = await render({
  path: 'article/missing-story',
  fetchPublic: async () => workerJson(null, 404)
});
assert.equal(missingOut.statusCode, 404);
assert.equal((missingOut.body.match(/name="robots"/g) || []).length, 1);
assert.ok(missingOut.body.includes('content="noindex, follow"'));
assert.ok(missingOut.body.includes('<h1>Page not found</h1>'));
assert.ok(missingOut.body.includes('"status":404'));

const unknownOut = await render({
  path: 'not-a-real-section',
  fetchPublic: async () => workerJson({ success: true, items: [], total: 0 })
});
assert.equal(unknownOut.statusCode, 404);
assert.equal((unknownOut.body.match(/name="robots"/g) || []).length, 1);

// JSON pass-through contracts for cax-listing/sitemap and legacy listing.
const jsonListing = await render({
  query: { format: 'json', view: 'cax-listing', page: '3', search: 'upsc', category: 'Polity & Governance' },
  fetchPublic: async (url) => {
    assert.equal(url.searchParams.get('view'), 'cax-listing');
    assert.equal(url.searchParams.get('page'), '3');
    assert.equal(url.searchParams.get('search'), 'upsc');
    return workerJson(listingPayload);
  }
});
assert.equal(jsonListing.statusCode, 200);
assert.equal(jsonListing.json, true);
assert.equal(jsonListing.body.total, 1100);

const jsonSitemap = await render({
  query: { format: 'json', view: 'sitemap', afterPublished: '2026-12-20 10:00:00', afterId: '101', limit: '500' },
  fetchPublic: async (url) => {
    assert.equal(url.searchParams.get('view'), 'sitemap');
    assert.equal(url.searchParams.get('afterId'), '101');
    return workerJson({ success: true, items: [], next: null });
  }
});
assert.equal(jsonSitemap.statusCode, 200);
assert.equal(jsonSitemap.body.items.length, 0);

const legacyJson = await render({
  path: '',
  query: { format: 'json', view: 'listing', search: 'upsc' },
  fetchPublic: async (url) => {
    assert.equal(url.searchParams.get('view'), 'listing');
    assert.equal(url.searchParams.get('search'), 'upsc');
    return workerJson([{ id: '1', slug: 'a', title: 'A', description: 'D', category: 'General Current Affairs', published: '2026-12-20 10:00:00', images: '[]', body: 'not exposed' }]);
  }
});
assert.equal(legacyJson.statusCode, 200);
assert.equal(legacyJson.body[0].slug, 'a');
assert.equal('body' in legacyJson.body[0], false);

const missingJson = await render({
  path: 'article/missing',
  query: { format: 'json', slug: 'missing' },
  fetchPublic: async () => workerJson(null, 404)
});
assert.equal(missingJson.statusCode, 404);
assert.equal(missingJson.body, null);

console.log('Current Affairs SSR, SEO metadata and sanitisation tests passed');
