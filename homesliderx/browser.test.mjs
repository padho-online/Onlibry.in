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
  page.setDefaultNavigationTimeout(45000);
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
  const widths = [320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440, 1920];
  let publicMobile;
  for (const width of widths) {
    await view(width);
    await page.waitForFunction(expected => window.innerWidth === expected, {}, width);
    const geometry = await page.evaluate(() => {
      const banner = document.querySelector('.hs-banner');
      const links = [...banner.querySelectorAll('a[href="/books"], a[href="/quizzes"]')];
      const base = banner.getBoundingClientRect();
      const nav = document.querySelector('.hs-slider-nav');
      const boxes = [...banner.querySelectorAll('.hs-element-content')].map(item => item.getBoundingClientRect());
      const overlaps = boxes.some((a, index) => boxes.slice(index + 1).some(b =>
        a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1));
      const clippedText = [...banner.querySelectorAll('h2,p,a.hs-element-content,.hs-element-content[data-button]')]
        .some(item => item.scrollHeight > item.clientHeight + 1 || item.scrollWidth > item.clientWidth + 1);
      return { overflow: document.documentElement.scrollWidth - innerWidth, height: base.height, width: base.width,
        navPosition: nav.dataset.position, navSeparate: nav.getBoundingClientRect().top >= base.bottom - .5, overlaps, clippedText,
        containsLinks: links.length === 2 && links.every(link => {
          const rect = link.getBoundingClientRect();
          return rect.top >= base.top - 1 && rect.left >= base.left - 1 && rect.right <= base.right + 1 && rect.bottom <= base.bottom + 1;
        }) };
    });
    assert.ok(geometry.overflow <= 1, 'Public carousel overflows at ' + width);
    assert.ok(geometry.height > 100 && geometry.containsLinks, 'Device links are clipped at ' + width + ': ' + JSON.stringify(geometry));
    if (width < 768) {
      assert.ok(Math.abs(geometry.height - geometry.width * 192 / 390) < .7, 'Unexpected mobile ratio at ' + width);
      assert.equal(geometry.navPosition, 'outside');
      assert.ok(geometry.navSeparate && !geometry.overlaps && !geometry.clippedText, 'Mobile overlap or clipping at ' + width + ': ' + JSON.stringify(geometry));
      await page.evaluate(() => {
        window.testClicks = [];
        document.addEventListener('click', event => {
          const link = event.target.closest('.hs-banner a.hs-element-content');
          if (link) { event.preventDefault(); window.testClicks.push(link.getAttribute('href')); }
        }, { once: true });
      });
      await page.click('.hs-banner a[href="/books"]');
      await page.evaluate(() => document.addEventListener('click', event => {
        const link = event.target.closest('.hs-banner a.hs-element-content');
        if (link) { event.preventDefault(); window.testClicks.push(link.getAttribute('href')); }
      }, { once: true }));
      await page.click('.hs-banner a[href="/quizzes"]');
      assert.deepEqual(await page.evaluate(() => window.testClicks), ['/books', '/quizzes']);
    }
    if (width === 390) publicMobile = geometry;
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
  await page.locator('::-p-aria(Mobile)').click();
  await page.locator('::-p-aria([name="Preview"][role="button"])').click();
  await page.$eval('input[min="240"]', (input, width) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, String(Math.round(width)));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, publicMobile.width);
  await page.waitForFunction(height => Math.abs(document.querySelector('.hs-canvas .hs-banner').getBoundingClientRect().height - height) < 1,
    {}, publicMobile.height);
  await page.locator('::-p-aria([name="Preview"][role="button"])').click();
  await page.locator('::-p-aria(Desktop)').click();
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
  const old = structuredClone(design);
  old.title = 'An existing 320 px layout';
  old.layouts.mobile.height = 320;
  old.slide.mobileHeight = 196;
  old.layouts.mobile.elements.filter(item => item.type === 'button').forEach(item => { item.y = 265; });
  const added = (await call('create', { body: { banner: old } })).data;
  assert.equal((await call('publish', { id: added.id, body: { revision: 1 } })).status, 200);
  assert.equal((await call('settings', { body: { revision: 1, settings: {
    autoplay: false, mobileNavPosition: 'inside', mobileHeight: 160, mobileMinHeight: 145, mobileMaxHeight: 190, transition: 'crossfade'
  } } })).status, 200);
  await page.setViewport({ width: 390, height: 900, hasTouch: true });
  await page.goto(origin + '/__homesliderx', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.hs-slider[data-mobile] .hs-banner');
  const stageHeight = () => page.$eval('.hs-slider-stage', node => node.getBoundingClientRect().height);
  const height = await stageHeight();
  assert.ok(Math.abs(height - 184) < 1, 'Slide override must take priority and honor the bounds');
  const swipe = await page.$eval('.hs-slider-stage', node => {
    const bounds = node.getBoundingClientRect();
    return { x: Math.round(bounds.right - 12), y: Math.round(bounds.top + 12) };
  });
  await page.touchscreen.touchStart(swipe.x, swipe.y);
  await page.touchscreen.touchMove(swipe.x - 85, swipe.y);
  await page.touchscreen.touchEnd();
  await page.waitForSelector('.hs-slider-frame:not([data-leaving]) .hs-slider-legacy');
  assert.equal(await stageHeight(), height);
  await page.click('button[aria-label="Next banner"]');
  await page.waitForSelector('.hs-banner[aria-label="An existing 320 px layout"]');
  assert.equal(await stageHeight(), height);
  assert.ok(await page.$eval('.hs-slider-window', node => {
    const nav = node.querySelector('.hs-slider-nav');
    const art = node.querySelector('.hs-slider-frame:not([data-leaving]) .hs-banner');
    const cta = art.querySelector('a[href="/quizzes"]');
    return nav.dataset.position === 'inside' && nav.getBoundingClientRect().top >= art.getBoundingClientRect().bottom - .5 &&
      cta.getBoundingClientRect().bottom <= art.getBoundingClientRect().bottom + .5 &&
      Math.abs(art.getBoundingClientRect().height / art.getBoundingClientRect().width - 320 / 390) < .01;
  }), 'Inside controls and a constrained legacy artboard must keep both CTA and aspect ratio');

  await view(1440);
  await page.goto(origin + '/__homesliderx?studio', { waitUntil: 'networkidle0' });
  await page.locator('::-p-aria(Manage Slides)').click();
  await page.evaluate(() => [...document.querySelectorAll('.hs-record')].find(item =>
    item.querySelector('h3')?.textContent === 'An existing 320 px layout').querySelector('button').click());
  await page.locator('::-p-aria(Mobile)').click();
  await page.locator('::-p-aria(Optimize Mobile Layout)').click();
  await page.waitForSelector('[aria-label="Mobile optimization preview"]');
  await page.locator('::-p-aria(Show original)').click();
  assert.match(await page.$eval('[aria-label="Mobile optimization preview"]', node => node.textContent), /390 × 320/);
  await page.locator('::-p-aria(Show optimized)').click();
  assert.match(await page.$eval('[aria-label="Mobile optimization preview"]', node => node.textContent), /390 × 192/);
  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, 'homesliderx-optimization-1440.png') });
  assert.equal((await call('slides')).data.slides.find(row => row.id === added.id).banner.layouts.mobile.height, 320);
  await page.locator('::-p-aria(Apply optimized layout)').click();
  await page.waitForFunction(() => document.querySelector('.hs-layout-tools small')?.textContent.includes('390 × 192'));
  await page.locator('::-p-aria(Undo)').click();
  await page.waitForFunction(() => document.querySelector('.hs-layout-tools small')?.textContent.includes('390 × 320'));
  await page.locator('::-p-aria(Reset layout)').click();
  await page.locator('::-p-aria([name="Confirm"][role="button"])').click();
  await page.waitForFunction(() => document.querySelector('.hs-layout-tools small')?.textContent.includes('390 × 192 · inherited'));
  await page.goto(origin + '/__homesliderx?homeeditor', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.admin-home .admin-tabs');
  assert.equal(await page.$eval('.admin-home .admin-tabs', node => node.textContent.includes('Legacy Slider Cards')), false);
  await page.locator('::-p-aria([name="HomeSliderX V2.0"][role="button"])').click();
  await page.waitForSelector('.hs-workspace');
  assert.deepEqual(errors, []);
  console.log('HomeSliderX Chromium passed six mobile and five larger widths, plus swipe, inside navigation, preview parity and conversion.');
} finally {
  await browser?.close();
  await server.close();
  sql.close();
}
