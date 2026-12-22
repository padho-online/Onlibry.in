import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdir, mkdtemp, readdir } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
import { fixture } from './fixture.mjs';
import { builtInTemplates } from '../src/homesliderx/templates.js';
import { emptyLayout, newElement, validateBanner } from '../src/homesliderx/model.js';

const { sql, route, call } = fixture();
let dropSaveResponse = false;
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
      if (dropSaveResponse && response.ok && new URL(req.url, origin).searchParams.get('action') === 'save') {
        dropSaveResponse = false;
        res.writeHead(502, { 'Content-Type': 'text/plain' });
        res.end('Fixture dropped the successful save response');
        return;
      }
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
design.layouts.custom = emptyLayout('custom');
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
  await page.setCacheEnabled(false);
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
    await page.waitForFunction(expected => {
      const slider = document.querySelector('.hs-slider');
      return innerWidth === expected && slider?.hasAttribute('data-mobile') === (expected < 768);
    }, {}, width);
    const geometry = await page.evaluate(() => {
      const banner = document.querySelector('.hs-banner');
      const links = [...banner.querySelectorAll('a[href="/books"], a[href="/quizzes"]')];
      const base = banner.getBoundingClientRect();
      const nav = document.querySelector('.hs-slider-nav');
      const boxes = [...banner.querySelectorAll('.hs-element-content')].map(item => item.getBoundingClientRect());
      const overlaps = boxes.some((a, index) => boxes.slice(index + 1).some(b =>
        a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1));
      const contentBoxes = [...banner.querySelectorAll('.hs-element-content')].filter(item =>
        item.textContent.trim() || item.hasAttribute('data-button')).map(item => item.getBoundingClientRect());
      const contentOverlaps = contentBoxes.some((a, index) => contentBoxes.slice(index + 1).some(b =>
        a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1));
      const clippedText = [...banner.querySelectorAll('h2,p,a.hs-element-content,.hs-element-content[data-button]')]
        .some(item => item.scrollHeight > item.clientHeight + 1 || item.scrollWidth > item.clientWidth + 1);
      return { overflow: document.documentElement.scrollWidth - innerWidth, height: base.height, width: base.width,
        navPosition: nav.dataset.position, navSeparate: nav.getBoundingClientRect().top >= base.bottom - .5, overlaps,
        contentOverlaps, clippedText, containsLinks: links.length === 2 && links.every(link => {
          const rect = link.getBoundingClientRect();
          return rect.top >= base.top - 1 && rect.left >= base.left - 1 && rect.right <= base.right + 1 && rect.bottom <= base.bottom + 1;
        }) };
    });
    assert.ok(geometry.overflow <= 1, 'Public carousel overflows at ' + width);
    assert.ok(geometry.height > 100 && geometry.containsLinks, 'Device links are clipped at ' + width + ': ' + JSON.stringify(geometry));
    assert.ok(!geometry.clippedText, 'Banner text is clipped at ' + width + ': ' + JSON.stringify(geometry));
    assert.ok(!geometry.contentOverlaps, 'Banner content overlaps at ' + width + ': ' + JSON.stringify(geometry));
    if (width < 768) {
      assert.ok(Math.abs(geometry.height - geometry.width * 192 / 390) < .7, 'Unexpected mobile ratio at ' + width);
      assert.equal(geometry.navPosition, 'outside');
      assert.ok(geometry.navSeparate && !geometry.overlaps, 'Mobile overlap or clipping at ' + width + ': ' + JSON.stringify(geometry));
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
    } else {
      assert.ok(Math.abs(geometry.width / geometry.height - 2.69) < .02,
        'Desktop, laptop and tablet must share the 2.69:1 ratio at ' + width + ': ' + geometry.width + 'x' + geometry.height);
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
  dropSaveResponse = true;
  await page.locator('::-p-aria(Paragraph)').click();
  await page.waitForFunction(() => document.querySelector('.hs-save-state').textContent === 'Draft saved', { timeout: 12000 });
  assert.equal(dropSaveResponse, false, 'The autosave recovered from a dropped response');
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
  const setSetting = (label, value) => page.evaluate((label, value) => {
    const field = [...document.querySelectorAll('.hs-settings .hs-field')]
      .find(node => node.querySelector('span')?.textContent.trim() === label);
    if (!field) throw new Error('Setting field not found: ' + label);
    const control = field.querySelector('select,input');
    if (control.type === 'checkbox') {
      if (control.checked !== Boolean(value)) control.click();
      return;
    }
    const prototype = control instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(control, String(value));
    control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  }, label, value);
  const toggleCheck = (label, checked) => page.evaluate((label, checked) => {
    const node = [...document.querySelectorAll('.hs-settings label')].find(item => {
      const text = item.textContent.replace(/\s+/g, ' ').trim();
      return text === label || text.endsWith(label);
    });
    if (!node) throw new Error('Setting checkbox not found: ' + label + ' — have: ' +
      [...document.querySelectorAll('.hs-settings label')].map(item => item.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
    const control = node.querySelector('input[type="checkbox"]');
    if (control.checked !== checked) control.click();
  }, label, checked);
  const getSetting = label => page.evaluate(label => {
    const field = [...document.querySelectorAll('.hs-settings .hs-field')]
      .find(node => node.querySelector('span')?.textContent.trim() === label);
    if (!field) throw new Error('Setting field not found: ' + label);
    const control = field.querySelector('select,input');
    if (control.type === 'checkbox') return control.checked;
    return control.type === 'number' ? Number(control.value) : control.value;
  }, label);
  const previewMeta = () => page.$eval('.hs-preview-meta', node => node.textContent.replace(/\s+/g, ' ').trim());
  const previewRatio = () => page.$eval('.hs-preview-viewport .hs-banner', node => {
    const rect = node.getBoundingClientRect();
    return rect.width / rect.height;
  });
  const openSection = async title => {
    await page.evaluate(title => {
      const details = [...document.querySelectorAll('.hs-settings .hs-disclosure')]
        .find(node => node.querySelector(':scope > summary')?.textContent.trim() === title);
      if (details && !details.open) details.querySelector(':scope > summary').click();
    }, title);
    await page.waitForFunction(title => [...document.querySelectorAll('.hs-settings .hs-disclosure')]
      .some(node => node.querySelector(':scope > summary')?.textContent.trim() === title && node.open), {}, title);
  };
  const clickAction = label => page.evaluate(label => {
    const button = [...document.querySelectorAll('.hs-settings-actions button')]
      .find(node => node.textContent.trim() === label);
    if (!button) throw new Error('Setting action not found: ' + label);
    button.click();
  }, label);
  const openSettings = async () => {
    await page.waitForSelector('.hs-workspace-nav button:not([disabled])');
    await page.locator('::-p-aria(Slider Settings)').click();
    await page.waitForSelector('.hs-settings');
    await page.waitForFunction(() => document.querySelector('.hs-settings-state')?.textContent === 'Saved settings loaded');
  };
  await page.goto(origin + '/__homesliderx?studio', { waitUntil: 'networkidle0' });
  await openSettings();
  await page.waitForSelector('.hs-settings .hs-live-preview .hs-banner');
  await page.waitForFunction(() => /rendered 1440/.test(document.querySelector('.hs-preview-meta')?.textContent || ''));
  assert.deepEqual(await page.$$eval('.hs-settings .hs-disclosure > summary', nodes => nodes.map(node => node.textContent.trim())),
    ['Live device preview', 'Responsive dimensions', 'Device visibility and columns', 'Slider behaviour',
      'Navigation controls', 'Advanced appearance', 'Mobile layout']);
  assert.equal(await page.$$eval('.hs-settings .hs-disclosure[open]', nodes => nodes.length), 2);
  await page.evaluate(() => [...document.querySelectorAll('.hs-settings summary')]
    .find(node => node.textContent.trim() === 'Slider behaviour').click());
  await page.waitForFunction(() => document.querySelectorAll('.hs-settings .hs-disclosure[open]').length === 3);
  await toggleCheck('Autoplay', true);
  const controls = '.hs-live-preview .hs-slider-nav';
  await page.waitForSelector(controls + ' .hs-slider-arrow');
  assert.equal(await page.$$eval(controls + ' .hs-slider-arrow', buttons => buttons.length), 2);
  assert.equal(await page.$$eval(controls + ' button:not(.hs-slider-arrow, .hs-slider-dot)', buttons => buttons.length), 0);
  await page.click(controls + ' .hs-slider-arrow[data-direction="next"]');
  await page.waitForSelector(controls + ' .hs-slider-dot:nth-child(2)[aria-current="true"]');
  await toggleCheck('Autoplay', false);
  assert.match(await previewMeta(), /^1440 px · Desktop · rendered 1440 × [\d.]+ px · ratio 2\.69:1 \(configured 2\.69:1\)$/);
  assert.deepEqual(await page.$$eval('.hs-preview-controls button', nodes => nodes.map(node => node.textContent.trim())),
    ['Desktop', 'Laptop', 'Tablet landscape', 'Tablet portrait', 'Mobile landscape', 'Mobile']);
  for (const [label, width] of [['Laptop', 1100], ['Tablet landscape', 1024], ['Tablet portrait', 820],
    ['Mobile landscape', 430], ['Mobile', 390], ['Desktop', 1440]]) {
    await page.locator('::-p-aria(' + label + ')').click();
    await page.waitForFunction(expected => (document.querySelector('.hs-preview-meta')?.textContent || '').trim().startsWith(expected + ' px'), {}, width);
  }
  await page.$eval('input[aria-label="Custom preview width"]', input => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '1200');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForFunction(() => (document.querySelector('.hs-preview-meta')?.textContent || '').trim().startsWith('1200 px · Laptop'));
  await page.locator('::-p-aria(Tablet portrait)').click();
  await page.waitForFunction(() => /^820 px · Tablet · rendered 820/.test(document.querySelector('.hs-preview-meta')?.textContent || ''));
  assert.ok(Math.abs(await previewRatio() - 2.69) < .02);
  assert.deepEqual(await page.evaluate(() => [...[...document.querySelectorAll('.hs-settings .hs-field')]
    .find(node => node.querySelector('span')?.textContent.trim() === 'Ratio Preset').querySelectorAll('option')]
    .map(option => option.value)), ['16:9', '21:9', '3:1', '2.69:1', '4:1', 'custom']);
  await setSetting('Ratio Preset', '16:9');
  await page.waitForFunction(() => /configured 1\.78:1/.test(document.querySelector('.hs-preview-meta')?.textContent || ''));
  assert.ok(Math.abs(await previewRatio() - 16 / 9) < .02);
  assert.match(await previewMeta(), /ratio 1\.78:1 \(configured 1\.78:1\)/);
  await setSetting('Link Ratios', false);
  await page.waitForFunction(() => [...document.querySelectorAll('.hs-settings .hs-field span')]
    .some(node => node.textContent.trim() === 'Ratio Tablet'));
  assert.equal(await getSetting('Ratio Laptop'), 1.778);
  await setSetting('Ratio Tablet', 3);
  await page.waitForFunction(() => /configured 3\.00:1/.test(document.querySelector('.hs-preview-meta')?.textContent || ''));
  assert.ok(Math.abs(await previewRatio() - 3) < .02);
  await setSetting('Ratio Preset', 'custom');
  await page.waitForFunction(() => [...document.querySelectorAll('.hs-settings .hs-field span')]
    .some(node => node.textContent.trim() === 'Ratio Custom'));
  await setSetting('Ratio Custom', 0.5);
  await page.waitForSelector('.hs-settings [role="alert"]');
  assert.match(await page.$eval('.hs-settings [role="alert"]', node => node.textContent), /ratioCustom/);
  assert.equal(await page.$eval('.hs-settings-actions .hs-primary', node => node.disabled), true);
  await setSetting('Ratio Custom', 2.5);
  await page.waitForFunction(() => !document.querySelector('.hs-settings [role="alert"]'));
  assert.equal(await page.$eval('.hs-settings-actions .hs-primary', node => node.disabled), false);
  assert.match(await previewMeta(), /ratio 3\.00:1 \(configured 3\.00:1\)/);
  await clickAction('Save slider settings');
  await page.waitForFunction(() => document.querySelector('.hs-status')?.textContent === 'Slider settings saved.');
  const stored = (await call('slides')).data.settings;
  assert.equal(stored.ratioPreset, 'custom');
  assert.equal(stored.ratioCustom, 2.5);
  assert.equal(stored.linkRatios, false);
  assert.equal(stored.ratioTablet, 3);
  assert.equal(stored.ratioDesktop, 1.778);
  assert.equal(stored.autoplay, false);

  await page.reload({ waitUntil: 'networkidle0' });
  await openSettings();
  assert.equal(await getSetting('Ratio Preset'), 'custom');
  assert.equal(await getSetting('Ratio Custom'), 2.5);
  assert.equal(await getSetting('Link Ratios'), false);
  assert.equal(await getSetting('Ratio Tablet'), 3);
  assert.equal(await getSetting('Ratio Laptop'), 1.778);

  await page.locator('::-p-aria(Laptop)').click();
  await page.waitForFunction(() => (document.querySelector('.hs-preview-meta')?.textContent || '').trim().startsWith('1100 px · Laptop'));
  await openSection('Device visibility and columns');
  await toggleCheck('Show on Laptop', false);
  await page.waitForSelector('.hs-preview-empty');
  assert.equal(await page.$('.hs-preview-viewport .hs-banner'), null);
  assert.match(await previewMeta(), /hidden on this device/);
  await toggleCheck('Show on Laptop', true);
  await page.waitForSelector('.hs-preview-viewport .hs-banner');
  await openSection('Advanced appearance');
  await setSetting('Image Fit', 'contain');
  await openSection('Navigation controls');
  await setSetting('Nav Size', 40);
  await openSection('Slider behaviour');
  await setSetting('Respect Motion', false);
  await page.waitForFunction(() => document.querySelector('.hs-settings-state')?.textContent === 'Unsaved changes');
  assert.equal(await page.$eval('.hs-settings .hs-live-preview', node => node.style.getPropertyValue('--hs-image-fit')), 'contain');
  assert.equal(await page.$eval('.hs-settings .hs-live-preview', node => node.style.getPropertyValue('--hs-nav-size')), '40px');
  page.once('dialog', dialog => dialog.accept());
  await clickAction('Restore last saved');
  await page.waitForFunction(() => document.querySelector('.hs-settings-state')?.textContent === 'Saved settings loaded');
  assert.equal(await getSetting('Image Fit'), 'cover');
  assert.equal(await getSetting('Nav Size'), 32);
  assert.equal(await getSetting('Respect Motion'), true);

  await page.setViewport({ width: 820, height: 1180 });
  await page.goto(origin + '/__homesliderx', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.hs-slider-frame .hs-banner');
  const publicTabletRatio = await page.$eval('.hs-slider-frame .hs-banner', node => {
    const rect = node.getBoundingClientRect();
    return rect.width / rect.height;
  });
  assert.ok(Math.abs(publicTabletRatio - 3) < .03, 'Saved tablet ratio should apply on the public homepage: ' + publicTabletRatio);

  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(origin + '/__homesliderx?studio', { waitUntil: 'networkidle0' });
  await openSettings();
  await setSetting('Ratio Preset', '4:1');
  await page.waitForFunction(() => document.querySelector('.hs-settings-state')?.textContent === 'Unsaved changes');
  page.once('dialog', dialog => dialog.accept());
  await clickAction('Restore last saved');
  await page.waitForFunction(() => document.querySelector('.hs-settings-state')?.textContent === 'Saved settings loaded');
  assert.equal(await getSetting('Ratio Preset'), 'custom');
  assert.equal(await getSetting('Ratio Tablet'), 3);
  page.once('dialog', dialog => dialog.accept());
  await clickAction('Reset to defaults');
  await page.waitForFunction(() => document.querySelector('.hs-settings-state')?.textContent === 'Unsaved changes');
  assert.equal(await getSetting('Ratio Preset'), '2.69:1');
  assert.equal(await getSetting('Link Ratios'), true);
  assert.equal(await page.$eval('.hs-settings-actions .hs-primary', node => node.disabled), false);
  await page.waitForFunction(() => /configured 2\.69:1/.test(document.querySelector('.hs-preview-meta')?.textContent || ''));
  page.once('dialog', dialog => dialog.accept());
  await clickAction('Restore last saved');
  await page.waitForFunction(() => document.querySelector('.hs-settings-state')?.textContent === 'Saved settings loaded');
  assert.equal(await getSetting('Ratio Preset'), 'custom');
  // Save a wide frame, then publish distinct artboards with the older tall proportions.
  await setSetting('Ratio Preset', '4:1');
  await setSetting('Link Ratios', true);
  await clickAction('Save slider settings');
  await page.waitForFunction(() => document.querySelector('.hs-status')?.textContent === 'Slider settings saved.');
  await page.locator('.hs-workspace-nav ::-p-aria(Manage Slides)').click();
  await page.waitForSelector('.hs-record h3');
  await page.evaluate(title => {
    const row = [...document.querySelectorAll('.hs-record')].find(record => record.querySelector('h3')?.textContent === title);
    const edit = [...row.querySelectorAll('button')].find(button => button.textContent === 'Edit');
    edit.click();
  }, design.title);
  await page.waitForFunction(title => document.querySelector('.hs-title-input')?.value === title, {}, design.title);
  const revised = structuredClone(design);
  for (const device of ['desktop', 'laptop', 'tablet']) {
    const layout = revised.layouts[device];
    layout.elements.push(newElement('heading', { id: 'edge-' + device, text: device.toUpperCase(),
      x: layout.width * .87, y: layout.height * .87, w: layout.width * .13, h: layout.height * .13, fontSize: 12 }));
  }
  await page.locator('::-p-aria(JSON)').click();
  await page.$eval('textarea[aria-label="JSON source code"]', (input, json) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, json);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, JSON.stringify(revised));
  await page.locator('::-p-aria(Apply JSON to draft)').click();
  await page.waitForFunction(() => document.querySelector('.hs-source-editor [role="status"]')?.textContent === 'Applied to the visual draft');
  await page.locator('::-p-aria(Publish / schedule)').click();
  await page.waitForFunction(() => document.querySelector('.hs-status')?.textContent === 'Banner published.');
  const published = (await call('public')).data.slides.find(slide => slide.id === created.id);
  assert.equal(published.banner.layouts.laptop.height, revised.layouts.laptop.height);
  assert.ok(published.banner.layouts.tablet.elements.some(element => element.id === 'edge-tablet'));

  for (const [width, device] of [[1920, 'desktop'], [1100, 'laptop'], [820, 'tablet']]) {
    await view(width);
    await page.goto(origin + '/__homesliderx', { waitUntil: 'networkidle0' });
    const marker = '.hs-slider .hs-banner [data-hs-element="edge-' + device + '"]';
    await page.waitForSelector(marker);
    const sizes = await page.$eval(marker, node => {
      const frame = node.closest('.hs-banner').getBoundingClientRect();
      const art = node.closest('.hs-artboard').getBoundingClientRect();
      const layer = node.getBoundingClientRect();
      return { ratio: frame.width / frame.height, artGap: frame.width - art.width,
        rightGap: frame.right - layer.right, bottomGap: frame.bottom - layer.bottom };
    });
    assert.ok(Math.abs(sizes.ratio - 4) < .02, device + ' did not use the saved ratio');
    for (const delta of [sizes.artGap, sizes.rightGap, sizes.bottomGap]) {
      assert.ok(Math.abs(delta) < 1, device + ' geometry drift: ' + JSON.stringify(sizes));
    }
    assert.equal(await page.$$eval('.hs-slider-nav-controls button:not(.hs-slider-arrow, .hs-slider-dot)', buttons => buttons.length), 0);
  }
  assert.deepEqual(errors, []);
  console.log('HomeSliderX Chromium passed eleven widths, saved and published device layouts, swipe, inside navigation, preview parity and conversion.');
} finally {
  await browser?.close();
  await server.close();
  sql.close();
}
