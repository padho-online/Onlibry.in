import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdir, mkdtemp, readdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
import { fixture } from './fixture.mjs';
import { builtInTemplates } from '../src/homesliderx/templates.js';
import { newElement, validateBanner } from '../src/homesliderx/model.js';

const { sql, route, call } = fixture();
const server = await createServer({ mode: 'production', server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{ name: 'homesliderx-fixture', configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
  try {
    if (req.url.startsWith('/__homesliderx')) {
      res.setHeader('Content-Type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, '<!doctype html><html><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/homesliderx/browser-fixture.jsx"></script></html>'));
    } else if (req.url.startsWith('/api/homesliderx')) {
      const buffer = [];
      for await (const chunk of req) buffer.push(chunk);
      const response = await route(new Request('http://' + req.headers.host + req.url, {
        method: req.method, headers: req.headers, body: buffer.length ? Buffer.concat(buffer) : undefined
      }));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) Readable.fromWeb(response.body).pipe(res);
      else res.end();
    } else next();
  } catch (error) { next(error); }
    });
  } }]
});
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
const design = structuredClone(builtInTemplates()[16].content);
design.title = 'Fixture campaign';
design.slide.href = '/current-affairs';
design.layouts.desktop.elements.push(newElement('rich', { name: 'Rich extra', text: 'unused text', y: 2, h: 18,
  runs: [{ text: 'Browse', bold: true, href: '/files' }, { text: ' library', italic: true }] }));
const created = (await call('create', { body: { banner: design } })).data;
assert.equal((await call('publish', { id: created.id, body: { revision: 1 } })).status, 200);
assert.equal((await call('settings', { body: { revision: 0, settings: { autoplay: false } } })).status, 200);
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: process.env.ONLIBRY_MANUAL_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  const requests = [];
  const screenshotDir = process.env.ONLIBRY_HOMESLIDER_SCREENSHOTS;
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
  page.on('pageerror', error => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', request => {
    requests.push(request.url());
    if (request.url().startsWith(origin) || request.url().startsWith('data:') || request.url().startsWith('blob:')) {
      request.continue();
    } else if (new URL(request.url()).pathname === '/api/slider-cards') {
      request.respond({ status: request.method() === 'OPTIONS' ? 204 : 200, contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Allow-Methods': 'GET, OPTIONS' }, body: request.method() === 'OPTIONS' ? undefined : JSON.stringify({
        success: true, cards: [{ id: 'legacy1', order: 1, title: 'Legacy card', description: 'Existing record',
          image_url: 'template:emerald', link: '/files', button_text: 'Browse' }]
      }) });
    } else request.abort();
  });
  const view = width => page.setViewport({ width, height: 900 });
  await view(1440);
  await page.goto(origin + '/__homesliderx', { waitUntil: 'networkidle0' });
  await page.waitForSelector('a[href="/quizzes"]', { visible: true });
  assert.ok(!requests.some(url => /Workspace\.jsx|html2canvas|Studio\.jsx/.test(url)));
  const clean = config => JSON.parse(JSON.stringify(config));
  const result = await page.evaluate(async config => {
    const { exportHtml, importHtml } = await import('/src/homesliderx/formats.js');
    const html = exportHtml(config);
    let rejected = false;
    try { importHtml(html.replace('<h2 ', '<h2 style="display:none" ')); } catch { rejected = true; }
    return { restored: importHtml(html), rejected };
  }, design);
  assert.equal(result.rejected, true);
  assert.deepEqual(result.restored, clean(validateBanner(design)));
  const widths = [320, 360, 390, 414, 768, 1024, 1280, 1440, 1920];
  for (const width of widths) {
    await view(width);
    await page.waitForFunction(expected => window.innerWidth === expected, {}, width);
    const geometry = await page.evaluate(() => {
      const banner = document.querySelector('.hs-banner');
      const links = [...banner.querySelectorAll('a[href="/books"], a[href="/quizzes"]')];
      const base = banner.getBoundingClientRect();
      return { overflow: document.documentElement.scrollWidth - innerWidth, height: base.height,
        containsLinks: links.length === 2 && links.every(link => {
          const rect = link.getBoundingClientRect();
          return rect.top >= base.top - 1 && rect.left >= base.left - 1 && rect.right <= base.right + 1 && rect.bottom <= base.bottom + 1;
        }) };
    });
    assert.ok(geometry.overflow <= 1, 'Public carousel overflows at ' + width);
    assert.ok(geometry.height > 100 && geometry.containsLinks, 'Device links are clipped at ' + width + ': ' + JSON.stringify(geometry));
    if (screenshotDir && [390, 1440].includes(width)) {
      await (await page.$('.hs-slider')).screenshot({ path: path.join(screenshotDir, 'homesliderx-public-' + width + '.png') });
    }
  }
  await page.waitForSelector('button[aria-label="Next banner"]');
  await page.click('button[aria-label="Next banner"]');
  await page.waitForSelector('.hs-slider-legacy a[href="/files"]');
  await page.click('button[aria-label="Previous banner"]');
  await page.waitForSelector('.hs-banner a[href="/quizzes"]');
  await page.waitForFunction(() => sessionStorage.getItem([...Object.keys(sessionStorage)].find(key => key.startsWith('homesliderx:'))) === '1');
  await page.goto(origin + '/__homesliderx?studio', { waitUntil: 'networkidle0' });
  await page.locator('::-p-aria(Manage Slides)').click();
  await page.locator('::-p-aria(Edit)').click();
  await page.waitForSelector('.hs-canvas');
  await page.locator('::-p-aria(Heading)').click();
  await page.waitForSelector('.hs-hit.is-selected');
  const beforeDrag = await page.$eval('.hs-hit.is-selected', item => item.style.left);
  const handle = await page.$('.hs-hit.is-selected .hs-hit-target');
  const box = await handle.boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + 8, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + 38, box.y + 22, { steps: 5 });
  await page.mouse.up();
  assert.notEqual(await page.$eval('.hs-hit.is-selected', item => item.style.left), beforeDrag);
  await page.locator('::-p-aria(Undo)').click();
  assert.equal(await page.$eval('.hs-hit.is-selected', item => item.style.left), beforeDrag);
  await page.locator('::-p-aria(Redo)').click();
  assert.notEqual(await page.$eval('.hs-hit.is-selected', item => item.style.left), beforeDrag);
  await page.locator('::-p-aria(Mobile)').click();
  await page.locator('::-p-aria(Paragraph)').click();
  await page.waitForFunction(() => document.querySelector('.hs-save-state').textContent === 'Draft saved', { timeout: 12000 });
  const saved = (await call('slides')).data.slides[0].banner;
  assert.equal(saved.layouts.mobile.elements.length, design.layouts.mobile.elements.length + 1);
  assert.equal(saved.layouts.desktop.elements.length, design.layouts.desktop.elements.length + 1);
  await page.locator('::-p-aria(JSON)').click();
  await page.locator('::-p-aria(Format JSON)').click();
  await page.locator('::-p-aria(Apply JSON to draft)').click();
  await page.locator('::-p-aria(HTML)').click();
  await page.locator('::-p-aria(Apply HTML to draft)').click();
  await page.locator('::-p-aria([name="Visual"][role="button"])').click();
  await page.waitForSelector('.hs-canvas');
  for (const width of [320, 390, 768, 1440]) {
    await view(width);
    await page.waitForFunction(expected => window.innerWidth === expected, {}, width);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Studio overflows at ' + width);
    assert.ok(await page.$('.hs-canvas'), 'The studio must stay open at ' + width);
    if (screenshotDir && [390, 1440].includes(width)) {
      await page.screenshot({ path: path.join(screenshotDir, 'homesliderx-studio-' + width + '.png') });
    }
  }
  const directory = await mkdtemp(path.join(tmpdir(), 'homesliderx-browser-'));
  const devtools = await page.createCDPSession();
  await devtools.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  for (const [label, extension] of [['PNG', '.png'], ['WebP', '.webp']]) {
    await page.locator('::-p-aria(' + label + ')').click();
    for (let attempt = 0; attempt < 50 && !(await readdir(directory)).some(name => name.endsWith(extension)); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.ok((await readdir(directory)).some(name => name.endsWith(extension)), label + ' download did not complete: ' +
      await page.evaluate(() => document.querySelector('.hs-status')?.textContent));
  }
  assert.deepEqual(errors, []);
  console.log('HomeSliderX Chromium passed at all nine public widths and four studio widths.');
} finally {
  await browser?.close();
  await server.close();
  sql.close();
}
