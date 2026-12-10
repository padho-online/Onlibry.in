import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import renderPage, { PAGES } from '../lib/renderx-pages.js';
import { responseAdapter } from './http.js';

const origin = new URL(process.argv[2]).origin;
const get = path => fetch(new URL(path, origin), { redirect: 'manual', signal: AbortSignal.timeout(20000) });
const templateResponse = await get('/renderx-template.html');
assert.equal(templateResponse.status, 200);
const template = await templateResponse.text();

for (const path of Object.keys(PAGES)) {
  const url = 'https://onlibry.in' + path;
  const { res, response } = responseAdapter(new Request(url));
  await renderPage({ method: 'GET', query: { path }, loadRenderTemplate: () => template }, res);
  const expected = (await response().text()).match(/<!-- RenderX V1 -->[\s\S]+?(?=<!-- Google Cloud Service -->)/)?.[0].trim();
  const actual = await get(path);
  assert.equal(actual.status, 200, path);
  assert.match(actual.headers.get('x-robots-tag') || '', /noindex/);
  assert.match(actual.headers.get('x-content-type-options') || '', /nosniff/);
  assert.ok(expected && (await actual.text()).includes(expected), `Raw SEO metadata differs for ${path}`);
}

const knownRoutes = ['/login', '/saved-collections', '/files/collections/migration-fixture', '/mock-test/fixture',
  '/quiz/fixture', '/viewer/fixture', '/blog/dashboard', '/blog/create', '/blog/edit/fixture', '/admin/user-manual'];
for (const path of knownRoutes) {
  const response = await get(path);
  assert.equal(response.status, 200, path);
  assert.match(response.headers.get('x-robots-tag') || '', /noindex/);
}
for (const path of ['/onlibry-migration-nonexistent', '/onlibry-migration-missing.js', '/api/onlibry-migration-missing']) {
  const response = await get(path);
  assert.equal(response.status, 404, path);
  assert.equal(response.headers.get('content-security-policy'), "connect-src 'self'");
}
for (const path of ['/current-affairs/pdf', '/current-affairs/quiz']) {
  const response = await get(path);
  assert.equal(response.status, 301, path);
  assert.equal(response.headers.get('location'), '/current-affairs');
}
assert.equal((await get('/api/create-order')).status, 410);
assert.equal((await get('/api/file-admin/list')).status, 401);
assert.equal((await get('/api/indexx')).status, 503);
for (const path of ['/api/instagram-scheduler?action=tick', '/api/payments', '/api/sync-users']) {
  assert.equal((await fetch(new URL(path, origin), { method: 'POST', body: '{}' })).status, 503, path);
}
const webhook = await fetch(new URL('/api/razorpay-webhook', origin), { method: 'POST', body: '{}' });
assert.equal(webhook.status, 400);
assert.equal((await get('/api/render?og=1')).status, 400);
const imageHeaders = await fetch(new URL('/api/render?og=1&title=Migration%20fixture', origin), { method: 'HEAD' });
assert.equal(imageHeaders.status, 200);
assert.equal(imageHeaders.headers.get('content-type'), 'image/png');
assert.match(await (await get('/robots.txt')).text(), /Disallow: \/\s*$/m);
assert.match(await (await get('/ads.txt')).text(), /google\.com/);
for (const path of ['/sitemap.xml', '/sitemap-pages.xml', '/sitemap-blogs.xml', '/sitemap-current-affairs.xml',
  '/sitemap-files.xml', '/sitemap-exams.xml', '/sitemap-images.xml', '/sitemap-categories.xml']) {
  const response = await get(path);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /xml/);
  const xml = await response.text();
  assert.match(xml, /https:\/\/onlibry\.in\//);
  assert.ok(!xml.includes('hidden-paid-fixture'));
}

const dynamic = [
  ['/blog/migration-fixture', 'Migration fixture blog', null],
  ['/current-affairs/article/migration-fixture', 'Migration fixture current affairs', 'Article'],
  ['/study-file/migration-fixture', 'Migration fixture file', 'WebPage'],
  ['/practice/mock-test/migration-fixture', 'Migration fixture mock', 'WebPage'],
  ['/practice/quiz/migration-fixture', 'Migration fixture quiz', 'WebPage'],
  ['/study/category/economy', 'Economy', 'CollectionPage'],
];
for (const [path, title, type] of dynamic) {
  const response = await get(path);
  assert.equal(response.status, 200, path);
  assert.match(response.headers.get('x-robots-tag') || '', /noindex/);
  const html = await response.text();
  assert.ok(html.includes(title), path);
  assert.ok(html.includes(`href="https://onlibry.in${path}"`), path);
  if (type) assert.ok(html.includes(`"@type":"${type}"`), path);
}
for (const path of ['/blog/unknown', '/current-affairs/article/unknown', '/study-file/hidden-paid-fixture']) {
  assert.equal((await get(path)).status, 404, path);
}
console.log('HTTP parity checks passed for static metadata, dynamic fixture HTML, canonicals, structured data, redirects, 404, ads and all eight sitemap endpoints');

if (process.env.BROWSER_EXECUTABLE) {
  const fixtures = {
    '/api/slider-cards': { success: true, cards: [{ id: 'fixture', title: 'Migration preview fixture', description: 'Synthetic content for layout checks', link: '/files', button_text: 'Open library' }] },
    '/api/quick-access': { success: true, buttons: [
      { id: 'files', label: 'Library', path: '/files', icon: 'BookOpen' },
      { id: 'mock-tests', label: 'Mock tests', path: '/mock-tests', icon: 'FileText' },
      { id: 'quizzes', label: 'Quizzes', path: '/quizzes', icon: 'FileQuestion' },
    ] },
    '/api/posts': { success: true, posts: [{ id: 'fixture', slug: 'migration-fixture', title: 'Migration fixture blog' }] },
    '/api/notifications/latest': { success: true, notifications: [{ id: 'fixture', title: 'Migration fixture notice' }] },
    '/api/exam-updates': { records: [] },
  };
  const browser = await puppeteer.launch({ executablePath: process.env.BROWSER_EXECUTABLE, headless: true });
  try {
    await mkdir('.wrangler/onlibry-evidence', { recursive: true });
    for (const width of [390, 1440]) {
      const page = await browser.newPage();
      await page.setViewport({ width, height: 900, isMobile: width < 600 });
      await page.setRequestInterception(true);
      // Allow synthetic cross-origin responses. Interception denies unmatched requests.
      await page.setBypassCSP(true);
      page.on('request', request => {
        const url = new URL(request.url());
        if (Object.hasOwn(fixtures, url.pathname)) return request.respond({
          status: 200, contentType: 'application/json', body: JSON.stringify(fixtures[url.pathname]),
          headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' },
        });
        if (url.origin !== origin) return request.abort();
        if (url.pathname === '/api/render' && url.searchParams.get('engine') === 'currentaffairsx') return request.continue();
        if (url.pathname.startsWith('/api/')) return request.abort();
        return request.continue();
      });
      await page.goto(origin + '/login', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.body.innerText.includes('Continue with Google'));
      const overflows = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      assert.equal(overflows, false, `${width}px login overflows`);
      await page.screenshot({ path: `.wrangler/onlibry-evidence/login-${width}.png` });
      await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => ['Migration preview fixture', 'Migration fixture notice', 'Migration fixture blog',
        'Migration fixture current affairs', 'Ready to start learning?'].every(label => document.body.innerText.includes(label)));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}px home overflows`);
      await page.screenshot({ path: `.wrangler/onlibry-evidence/home-${width}.png` });
      await page.goto(origin + '/admin/user-manual', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => location.pathname === '/login');
      await page.close();
    }
    console.log('390px and 1440px browser checks passed for homepage, sign-in UI and anonymous admin guard with backend traffic blocked');
  } finally {
    await browser.close();
  }
}
