import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import puppeteer from 'puppeteer-core';
import { createReaderIndex } from './reader-index.mjs';

const dist = resolve('dist');
const book = {
  id: 'offline-fixture', slug: 'offline-fixture-book', title: 'Offline fixture book', description: '',
  category: 'Science', reading_access: 'free', version: 1,
  content: { schemaVersion: 1, bookType: 'textbook', units: [{ id: 'unit', title: 'Study', topics: [
    { id: 'one', title: 'First topic', blocks: [{ id: 'offline-text', type: 'paragraph', text: 'Verified offline paragraph' }] },
    { id: 'two', title: 'Second topic', blocks: [
      { id: 'offline-answer', type: 'question', text: 'What is the result?', answer: 'The offline answer is retained.' },
      { id: 'offline-image', type: 'managed-image', text: 'Offline image', assetId: 'a'.repeat(64) },
    ] },
  ] }] },
};
const manifest = createReaderIndex(book.content).manifest;
const assets = [{ id: 'a'.repeat(64), mime: 'image/svg+xml',
  bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>').toString('base64') }];
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2' };
let withdrawn = false;
let packages = 0;
const misses = [];
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://local.test');
  function json(value, status = 200) {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(value));
  }
  if (url.pathname.startsWith('/api/')) {
    if (url.pathname !== '/api/books') return json({}, 503);
    const action = url.searchParams.get('action');
    const lease = { uid: null, issuedAt: Date.now(), expiresAt: Date.now() + 60000, version: 1 };
    if (action === 'offline-package') { packages++; return json({ book, lease, assets }); }
    if (action === 'offline-status') return withdrawn ? json({ error: 'Withdrawn' }, 403) : json({ lease });
    if (action === 'manifest') return json({ book: { ...book, content: manifest }, capabilities: { offline: { allowed: true } } });
    return json({}, 404);
  }
  const route = url.pathname === '/books/' + book.slug ? '/renderx-template.html' : url.pathname;
  const file = resolve(dist, '.' + route);
  if (!file.startsWith(dist + sep)) { response.writeHead(404).end(); return; }
  try {
    const contents = await readFile(file);
    response.writeHead(200, { 'Content-Type': mime[file.split('.').at(-1)] ?? 'application/octet-stream' }).end(contents);
  } catch { misses.push(route); response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: process.env.ONLIBRY_MANUAL_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox', '--disable-gpu'],
  });
  const page = await browser.newPage();
  const consoleErrors = [];
  browser.on('targetcreated', async target => {
    if (target.type() !== 'service_worker') return;
    const session = await target.createCDPSession().catch(() => null);
    if (!session) return;
    session.on('Runtime.exceptionThrown', event => consoleErrors.push(event.exceptionDetails.exception?.description || event.exceptionDetails.text));
    await session.send('Runtime.enable').catch(() => {});
  });
  page.on('pageerror', error => consoleErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.setRequestInterception(true);
  page.on('request', request => {
    if (request.url().startsWith(origin + '/') || request.url().startsWith('blob:')) return request.continue();
    return request.abort();
  });
  await page.goto(origin + '/books/' + book.slug, { waitUntil: 'domcontentloaded' });
  try {
    await page.locator('button::-p-text(Save for offline reading)').setTimeout(8000).click();
    await page.locator('a::-p-text(Open offline copy)').setTimeout(12000).click();
  } catch (error) {
    throw new Error(JSON.stringify({ url: page.url(), consoleErrors, misses, packages, body: await page.$eval('body', element => element.innerText) }),
      { cause: error });
  }
  await page.waitForSelector('#offline-text');
  assert.equal(packages, 1);
  await page.setOfflineMode(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#offline-text');
  if (!await page.$('select:has(option[value="continuous"])')) await page.locator('button::-p-text(Show contents)').click();
  await page.select('select:has(option[value="continuous"])', 'continuous');
  await page.locator('button::-p-text(Continue with Second topic)').click();
  await page.waitForSelector('#offline-answer');
  assert.ok(await page.$('#offline-text'));
  await page.select('select:has(option[value="continuous"])', 'read');
  await page.waitForSelector('#offline-answer', { hidden: true });
  await page.locator('a::-p-text(Next topic)').click();
  await page.waitForSelector('#offline-answer');
  await page.waitForSelector('#offline-image img[src^="blob:"]');
  await page.locator('button::-p-text(Mark topic complete)').click();
  await page.waitForSelector('button::-p-text(Mark as incomplete)');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('button::-p-text(Mark as incomplete)');
  assert.equal(packages, 1);
  const apiInCache = await page.evaluate(async () => {
    const cachesForBooks = (await caches.keys()).filter(name => name.startsWith('onlibry-books-shell-'));
    const items = await Promise.all(cachesForBooks.map(async name => (await (await caches.open(name)).keys()).map(item => item.url)));
    return items.flat().some(url => new URL(url).pathname.startsWith('/api/'));
  });
  assert.equal(apiInCache, false);
  withdrawn = true;
  await page.setOfflineMode(false);
  await page.waitForFunction(() => navigator.onLine);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForSelector('p::-p-text(This offline copy was withdrawn or replaced)');
  assert.equal(await page.$('#offline-answer'), null);
  console.log('Offline Books Chromium fixture passed: local copy, networkless reload, image, progress and online withdrawal');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
