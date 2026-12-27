import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'vite';
import { PDFDocument } from 'pdf-lib';
import puppeteer from 'puppeteer-core';

const root = process.cwd();
const worker = (await import(pathToFileURL(resolve(root, 'subscriptionx/worker.js')))).default;
const sql = new DatabaseSync(':memory:');
for (const name of readdirSync(resolve(root, 'subscriptionx/migrations')).sort()) {
  if (name.endsWith('.sql')) sql.exec(readFileSync(resolve(root, 'subscriptionx/migrations', name), 'utf8'));
}
const db = { prepare(text) {
  const bind = (...params) => ({ first: async () => sql.prepare(text).get(...params),
    all: async () => ({ results: sql.prepare(text).all(...params) }), run: async () => ({ meta: sql.prepare(text).run(...params) }) });
  return { ...bind(), bind };
} };
const pdf = await PDFDocument.create();
pdf.addPage().drawText('Reading timer fixture');
const pdfBytes = Buffer.from(await pdf.save());
process.env.VITE_FIREBASE_API_KEY ||= 'local-reading-fixture';
process.env.VITE_BOOKS_ENGINE_ENABLED = 'true';
const server = await createServer({ root, server: { host: '127.0.0.1', port: 0, hmr: false } });
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
let browser;

try {
  browser = await puppeteer.launch({ executablePath: process.env.ONLIBRY_MANUAL_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => {
    errors.push(error.message);
    console.error(error.message);
  });
  // Shift only the reader's monotonic clock so background exclusion and checkpoints can be exercised without a long wait.
  await page.evaluateOnNewDocument(() => {
    const actual = performance.now.bind(performance);
    window.fixtureClock = 0;
    Object.defineProperty(performance, 'now', { value: () => actual() + window.fixtureClock });
  });
  const preamble = 'import RefreshRuntime from "/@react-refresh";RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;';
  await page.setRequestInterception(true);
  page.on('request', async request => {
    const url = new URL(request.url());
    const json = data => request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    if (url.origin !== origin) return request.abort();
    if (request.isNavigationRequest()) return request.respond({ status: 200, contentType: 'text/html',
      body: `<div id="root"></div><script type="module">${preamble}</script><script type="module" src="/tests/reading-activity.fixture.jsx"></script>` });
    if (url.pathname === '/fixture.pdf') return request.respond({ status: 200, contentType: 'application/pdf',
      headers: { 'Content-Length': String(pdfBytes.length) }, body: request.method() === 'HEAD' ? undefined : pdfBytes });
    const action = url.searchParams.get('action');
    if (url.pathname === '/api/subscriptionx' && action === 'file_delivery') {
      const { id } = JSON.parse(request.postData());
      return json({ url: origin + '/fixture.pdf', file: { id, name: id === 'sample' ? 'Pattern PDF fixture' : 'Full PDF fixture', category: 'Study' },
        ...(id === 'sample' ? { previewPattern: '3-open-2-locked', totalPages: 1 } : {}) });
    }
    if (url.pathname === '/api/indexx' && url.searchParams.get('engine') === 'users-admin') {
      const { query } = JSON.parse(request.postData());
      return json({ accounts: query === 'tester@example.test' ? [{ uid: 'test-reader' }] : [] });
    }
    if (url.pathname === '/api/loggerx' && ['log_event', 'admin_user_activity', 'admin_activity_exclusions'].includes(action)) {
      const response = await worker.fetch(new Request(url, { method: request.method(), headers: {
        'Content-Type': 'application/json', Authorization: 'Bearer local-reading-fixture',
        ...(action.startsWith('admin_') ? { 'X-Admin-Id': 'fixture-admin' } : {})
      }, body: request.postData() }), { DB: db, SUBSCRIPTION_GATEWAY_SECRET: 'local-reading-fixture' });
      return request.respond({ status: response.status, contentType: 'application/json', body: await response.text() });
    }
    if (url.pathname.startsWith('/api/')) return json({ success: true });
    return request.continue();
  });

  const advance = ms => page.evaluate(amount => { window.fixtureClock += amount; }, ms);
  function rows() {
    return sql.prepare("SELECT resource_id, metadata FROM sub_activity_events WHERE schema_version='reading_v1' ORDER BY rowid").all()
      .map(row => ({ id: row.resource_id, ...JSON.parse(row.metadata) }));
  }
  async function waitForRows(count) {
    for (let attempt = 0; attempt < 50; attempt++) {
      if (rows().length === count) return;
      await delay(100);
    }
    assert.equal(rows().length, count);
  }

  await page.goto(origin + '/fixture');
  await page.waitForSelector('#book');
  await page.click('#book');
  await page.waitForFunction(() => document.body.innerText.includes('First readable paragraph'));
  await advance(33000);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await waitForRows(1);
  assert.equal(rows()[0].closed_at_ms, null);
  await advance(15000);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.$eval('#next-topic', link => link.click());
  await page.waitForFunction(() => document.body.innerText.includes('Second readable paragraph'));
  await advance(4200);
  await page.$eval('#leave', link => link.click());
  for (let attempt = 0; rows()[0].closed_at_ms === null && attempt < 50; attempt++) await delay(100);
  await waitForRows(1);
  const [reading] = rows();
  assert.equal(reading.id, 'story');
  assert.ok(reading.duration_ms >= 37200 && reading.duration_ms < 40000, JSON.stringify(reading));
  assert.ok(reading.closed_at_ms - reading.opened_at_ms >= 52200);

  for (const id of ['pdf', 'preview', 'pdf']) {
    const next = rows().length + 1;
    await page.click('#' + id);
    await page.waitForFunction(() => [...document.querySelectorAll('canvas')].some(canvas => canvas.width > 300));
    await delay(400);
    await advance(2400);
    await page.click('[aria-label="Close viewer"]');
    await waitForRows(next);
    const reading = rows().at(-1);
    assert.ok(reading.duration_ms >= 2400, JSON.stringify(reading));
    assert.equal(reading.reading_mode, id === 'preview' ? 'preview' : 'full');
    assert.ok(reading.closed_at_ms > reading.opened_at_ms);
  }

  await page.click('#activity');
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 4);
  const rendered = await page.$$eval('tbody tr', records => records.map(record => record.innerText));
  assert.ok(rendered.every(row => row.includes('Opened') && row.includes('Closed') && /Duration 00:00:\d\d/.test(row)));
  assert.equal(rendered.filter(row => row.includes('PDF preview')).length, 1);
  assert.equal(rendered.filter(row => row.includes('Book read')).length, 1);
  const panel = '[aria-label="Excluded users"]';
  await page.type(`${panel} input`, 'tester@example.test');
  await page.click(`${panel} button[type="submit"]`);
  await page.waitForSelector(`${panel} button[aria-label="Remove exclusion for test-reader"]`);
  assert.equal(sql.prepare('SELECT user_id FROM sub_activity_exclusions WHERE resumed_at IS NULL').get().user_id, 'test-reader');
  await page.click(`${panel} button[aria-label="Remove exclusion for test-reader"]`);
  await page.waitForFunction(() => document.querySelector('[aria-label="Excluded users"]').innerText.includes('No excluded users.'));
  assert.equal(sql.prepare('SELECT COUNT(*) AS active FROM sub_activity_exclusions WHERE resumed_at IS NULL').get().active, 0);
  assert.deepEqual(errors, []);
  console.log('Readers, User Activity and adding and removing test accounts passed in Edge.');
} finally {
  if (browser) await browser.close();
  await server.close();
  sql.close();
}
