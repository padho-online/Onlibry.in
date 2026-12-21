import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';
import { fixture, sizedBanner } from './fixture.mjs';
import { builtInTemplates } from '../src/homesliderx/templates.js';
import { defaults } from '../algorithmx/rank.js';

const { sql, route, call } = fixture();
process.env.VITE_D1_API_URL = '/__catalog';
const banner = structuredClone(builtInTemplates()[16].content);
banner.title = 'Editor test campaign';
await call('create', { body: { banner } });
const records = {
  'quick-access': [{ id: 'qa1', label: 'Study files', path: '/files', icon: 'Folder', order: 1 },
    { id: 'qa2', label: 'Compact library', path: '/books', icon: '__compact_link__', order: 1 },
    { id: 'qa3', label: 'Compact semester', path: 'https://onlibry.in/books?semester=MBA+-+3', icon: '__compact_link__', order: 2 }],
  categories: [{ id: 'cat1', name: 'Updates', slug: 'updates', color: 'blue', icon: 'Bell', order: 1 }],
  notifications: Array.from({ length: 12 }, (_, i) => ({ id: 'notice-' + i, title: 'Fixture notification ' + i,
    content: 'A notice from the isolated test catalog.', category_id: 'cat1', category_name: 'Updates',
    status: 'published', created_at: '2026-12-01T10:00:00Z', is_pinned: 0 })),
  'slider-cards': [{ id: 'legacy1', title: 'Existing banner', is_active: 1, order: 2, link: '/files' }]
};
const responseKeys = { 'quick-access': 'buttons', categories: 'categories', notifications: 'notifications', 'slider-cards': 'cards' };
const counts = new Map();
let nextId = 0;
let algorithm = structuredClone(defaults);
const mediaId = 'a'.repeat(64);
const logo = await readFile(new URL('../public/favicon.png', import.meta.url));
const server = await createServer({
  mode: 'production', server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: [{ name: 'home-editor-fixtures', enforce: 'pre',
    resolveId(id) {
      if (/(?:^|\/)config\/firebase(?:\.js)?$/.test(id)) return '\0home-editor-firebase';
    },
    load(id) {
      if (id === '\0home-editor-firebase') return "export const auth={currentUser:{uid:'fixture-admin',getIdToken:async()=> 'admin'}}; export const db={}; export const app={}; export default app;";
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, 'http://' + req.headers.host);
        try {
          if (url.pathname === '/__home-editor') {
            res.setHeader('Content-Type', 'text/html');
            res.end(await server.transformIndexHtml(req.url, '<!doctype html><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="/favicon.png"><div id="root"></div><script type="module" src="/homesliderx/browser-fixture.jsx"></script>'));
            return;
          }
          if (url.pathname === '/__catalog/api/quick-access') {
            counts.set('public quick links', (counts.get('public quick links') || 0) + 1);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, buttons: records['quick-access'] }));
            return;
          }
          if (!url.pathname.startsWith('/api/')) return next();
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const raw = chunks.length ? Buffer.concat(chunks) : undefined;
          const action = url.searchParams.get('action');
          const target = url.searchParams.get('route');
          const key = req.method + ' ' + (target || action || url.pathname);
          counts.set(key, (counts.get(key) || 0) + 1);
          if (url.pathname === '/api/homesliderx') {
            const result = await route(new Request(url, { method: req.method, headers: req.headers, body: raw }));
            res.writeHead(result.status, Object.fromEntries(result.headers));
            if (result.body) Readable.fromWeb(result.body).pipe(res);
            else res.end();
            return;
          }
          if (action === 'media-admin') {
            res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(logo); return;
          }
          let body = { success: true };
          if (target) {
            const [, , , group, id] = target.split('/');
            const list = records[group];
            assert.ok(list, target);
            if (req.method === 'GET') body[responseKeys[group]] = list;
            if (req.method === 'POST' && id !== 'reorder') list.unshift({ ...JSON.parse(raw), id: 'fixture-' + ++nextId });
            if (req.method === 'PUT') Object.assign(list.find(item => item.id === id), JSON.parse(raw));
            if (req.method === 'DELETE') list.splice(list.findIndex(item => item.id === id), 1);
          } else if (action === 'admin_algorithm_settings') {
            if (raw) algorithm = JSON.parse(raw);
            body = { config: algorithm, metrics: { profiles: 0, checkpoints: 0, trending: 0 } };
          } else if (action === 'admin_algorithm_preview') body = { recommended: [] };
          else if (action === 'media-list') body = { assets: [{ id: mediaId, name: 'Fixture image', mime: 'image/png' }] };
          else if (action === 'media-upload') body = { asset: { id: mediaId, name: 'Fixture image', mime: 'image/png' } };
          else if (action === 'catalog') body = { books: [{ title: 'Fixture book', slug: 'fixture-book' }] };
          else if (action === 'variables') body = { values: {} };
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(body));
        } catch (error) { next(error); }
      });
    }
  }]
});
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
const browser = await puppeteer.launch({ executablePath: process.env.ONLIBRY_MANUAL_BROWSER ||
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
headless: true, args: ['--no-sandbox', '--disable-gpu'] });
const screenshots = process.env.ONLIBRY_HOME_EDITOR_SCREENSHOTS;
if (screenshots) await mkdir(screenshots, { recursive: true });
const page = await browser.newPage();
page.setDefaultTimeout(12000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', entry => { if (entry.type() === 'error') errors.push(entry.text()); });
page.on('response', response => { if (response.status() >= 400) errors.push(response.status() + ' ' + response.url()); });
await page.setRequestInterception(true);
page.on('request', request => request.url().startsWith(origin) || /^(blob|data):/.test(request.url()) ? request.continue() : request.abort());
const app = origin + '/__home-editor?homeeditor';
const button = name => page.locator('::-p-aria([name="' + name + '"][role="button"])');
const capture = async name => {
  if (screenshots) await page.screenshot({ path: path.join(screenshots, name + '.png') });
};
try {
  if (process.argv.includes('--baseline')) {
    await page.setViewport({ width: 390, height: 600 });
    await page.goto(app);
    await button('📢 Notifications').click();
    await button('+ Create New Notification').click();
    const geometry = await page.$eval('.admin-modal', node => {
      const rect = node.getBoundingClientRect(), form = node.firstElementChild;
      return { top: rect.top, bottom: rect.bottom, viewport: innerHeight, scroll: node.scrollHeight - node.clientHeight,
        formScroll: form.scrollHeight - form.clientHeight };
    });
    console.log('Before notification overlay', geometry);
    await capture('home-editor-before-mobile');
    await button('Cancel').click();
    await page.setViewport({ width: 820, height: 780 });
    await button('HomeSliderX V2.0').click();
    await button('Manage Slides').click();
    await button('Edit').click();
    await page.waitForSelector('.hs-canvas');
    await capture('home-editor-before-tablet');
  } else {
    const assertFits = async () => assert.equal(await page.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth), true, 'document fits viewport');
    const dialog = 'dialog.home-editor-dialog[open]';
    const waitClosed = () => page.waitForSelector(dialog, { hidden: true });
    const assertDialog = async () => {
      await page.waitForSelector(dialog);
      assert.equal(await page.$eval(dialog, node => {
        const rect = node.getBoundingClientRect();
        const footer = node.querySelector('footer')?.getBoundingClientRect();
        return node.parentElement === document.body && rect.top >= 0 && rect.bottom <= innerHeight &&
          rect.left >= 0 && rect.right <= innerWidth && (!footer || footer.bottom <= innerHeight) &&
          getComputedStyle(node).opacity === '1' && getComputedStyle(node).transform === 'none' &&
          getComputedStyle(document.documentElement).overflow === 'hidden';
      }), true);
    };
    const mainTabs = ['🔘 Quick Access Buttons', '🔗 Small Links', '🏷️ Categories', '📢 Notifications', 'HomeSliderX V2.0'];
    const workspaceTabs = ['Dashboard', 'Manage Slides', 'Visual Banner Studio', 'Template Library', 'Media Library',
      'Brand Kit', 'Slider Settings', 'Scheduling and Targeting', 'Analytics', 'Version History'];
    for (const [width, height] of [[390, 600], [820, 780], [1440, 900]]) {
      await page.setViewport({ width, height });
      await page.goto(app);
      for (let pass = 0; pass < 2; pass++) {
        for (const name of mainTabs) {
          await button(name).click();
          await assertFits();
        }
      }
      await button('Manage Slides').click();
      await button('Edit').click();
      await page.waitForSelector('.hs-canvas', { visible: true });
      if (width === 820) await capture('home-editor-after-tablet');
      for (const name of ['Laptop', 'Tablet', 'Mobile', 'Desktop']) {
        await button(name).click();
        await assertFits();
      }
      if (width === 1440) {
        const target = await page.$('.hs-hit-target');
        await target.focus();
        await page.keyboard.press('Enter');
        const handle = await page.waitForSelector('.hs-resize', { visible: true });
        await handle.evaluate(node => node.scrollIntoView({ block: 'center', inline: 'center' }));
        const beforeWidth = await target.evaluate(node => node.getBoundingClientRect().width);
        const box = await handle.boundingBox();
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        assert.equal(await handle.evaluate((node, left, top) => document.elementFromPoint(left, top) === node, x, y), true);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 24, y + 16, { steps: 5 });
        await page.mouse.up();
        await page.waitForFunction((node, previous) => node.getBoundingClientRect().width > previous, {}, target, beforeWidth);
        console.log('Canvas resizing updated the selected layer width.');
      }
      await button('Mobile').click();
      const title = await page.$('input[aria-label="Banner title"]');
      const requestCount = [counts.get('GET slides'), counts.get('GET library'), counts.get('GET /api/admin/slider-cards/all')];
      for (const name of workspaceTabs) {
        await page.locator('.hs-workspace-nav button').filter(`el => el.textContent === ${JSON.stringify(name)}`).click();
        await assertFits();
      }
      await button('📢 Notifications').click();
      await button('HomeSliderX V2.0').click();
      await button('Visual Banner Studio').click();
      assert.equal(await title.evaluate(el => el === document.querySelector('input[aria-label="Banner title"]')), true);
      assert.equal(await page.$eval('[aria-label="Editing device"] button[aria-pressed=true]', el => el.textContent), 'Mobile');
      assert.deepEqual([counts.get('GET slides'), counts.get('GET library'), counts.get('GET /api/admin/slider-cards/all')], requestCount);
      await button('Reset layout').click();
      await assertDialog();
      await page.keyboard.press('Escape');
      await waitClosed();
      await button('Template Library').click();
      await button('Save current draft as template').click();
      await assertDialog();
      if (width === 1440) {
        await page.locator('#hs-library-form input').fill('Browser test template');
        await button('Save').click();
        await page.waitForFunction(() => document.querySelector('.hs-template-library h3')?.textContent === 'Browser test template');
        await button('Visual Banner Studio').click();
        await button('JSON').click();
        const source = sizedBanner(250 * 1024);
        await page.waitForSelector('textarea[aria-label="JSON source code"]');
        await page.$eval('textarea[aria-label="JSON source code"]', (input, value) => {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, value);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }, JSON.stringify(source));
        await page.waitForFunction(() => document.querySelector('.hs-source-editor [role="status"]')?.textContent === 'Source is valid');
        await button('Apply JSON to draft').click();
        await page.waitForFunction(() => document.querySelector('.hs-save-state')?.textContent === 'Draft saved');
        await button('Publish / schedule').click();
        await page.waitForFunction(() => document.querySelector('.hs-status')?.textContent === 'Banner published.');
        const lists = (await call('slides')).data.slides;
        const large = lists.find(row => row.banner.title === source.title && row.status === 'published');
        assert.equal(Buffer.byteLength(JSON.stringify(large.banner)), 250 * 1024);
        console.log('Pasted, autosaved and published a 250 KiB banner.');
      } else await button('Cancel').click();
      await waitClosed();
      await button('🔘 Quick Access Buttons').click();
      await button('Folder').click();
      await assertDialog();
      await page.type('input[placeholder="Search icons..."]', 'bell');
      await button('Bell').click();
      await waitClosed();
      await button('🏷️ Categories').click();
      await button('Bell').click();
      await assertDialog();
      await page.mouse.click(2, 2);
      await waitClosed();
      await button('📢 Notifications').click();
      await button('+ Create New Notification').click();
      await assertDialog();
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Title');
      if (width === 390) {
        assert.equal(await page.$eval(dialog + ' .home-editor-dialog-content', el => {
          el.scrollTop = el.scrollHeight;
          return el.scrollTop > 0;
        }), true);
        await page.$eval(dialog + ' .home-editor-dialog-content', el => { el.scrollTop = 0; });
        await capture('home-editor-after-mobile');
      }
      await page.keyboard.press('Escape');
      await waitClosed();
      assert.match(await page.evaluate(() => document.activeElement.textContent), /Create New Notification/);
      await button('+ Create New Notification').click();
      await page.type('input[aria-label="Title"]', 'Test notice ' + width);
      await page.type('textarea[aria-label="Content"]', 'An isolated browser test.');
      await page.select('select[aria-label="Category"]', 'cat1');
      await button('Create').click();
      await waitClosed();
      await page.waitForFunction(label => document.body.textContent.includes(label), {}, 'Test notice ' + width);
      if (width === 1440) {
        await page.evaluate(() => {
          const row = [...document.querySelectorAll('tr')].find(item => item.cells[0]?.textContent === 'Test notice 1440');
          row.querySelector('td[data-label="Actions"] button').click();
        });
        await assertDialog();
        await page.focus(dialog + ' input[aria-label="Title"]');
        await page.$eval(dialog + ' input[aria-label="Title"]', input => input.select());
        await page.keyboard.type('Edited notice 1440');
        await button('Update').click();
        await waitClosed();
        await page.waitForFunction(() => document.body.textContent.includes('Edited notice 1440'));
      }
      await page.locator('a[href="/admin/algorithmx"]').click();
      await page.waitForSelector('input[type=number]', { visible: true });
      await button('Save settings').click();
      await page.waitForFunction(() => document.body.textContent.includes('Settings saved.'));
      await assertFits();
      console.log(`Home Editor and layout settings passed at ${width} × ${height}`);
    }
    await page.evaluateOnNewDocument(() => localStorage.setItem('cache_quick_access', JSON.stringify({
      value: { success: true, buttons: [{ id: 'qa2', icon: '__compact_link__', label: 'Old compact library', path: '/books' }] },
      expiry: Date.now() + 600000
    })));
    await page.goto(origin + '/__home-editor?quicklinks');
    await page.waitForSelector('section[aria-label="Small Links"] a');
    assert.deepEqual(await page.$$eval('section[aria-label="Small Links"] a', links => links.map(link => link.textContent)),
      ['Compact library', 'Compact semester']);
    assert.equal(counts.get('public quick links'), 1, 'both homepage sections share one request');
    assert.deepEqual(errors, []);
    console.log('Both Small Links rendered despite the old browser cache. No browser errors.');
  }
} finally {
  await browser.close();
  await server.close();
  sql.close();
}
