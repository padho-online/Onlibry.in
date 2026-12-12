import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';

process.env.VITE_BOOKS_ENGINE_ENABLED = 'true';
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: process.env.ONLIBRY_MANUAL_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox', '--disable-gpu'],
  });
  const page = await browser.newPage();
  const scriptErrors = [];
  page.on('pageerror', error => scriptErrors.push(error.message));
  const book = {
    id: 'test-book', slug: 'physics', title: 'Physics fundamentals', description: 'A sample reader book.',
    category: 'Science', version: 1,
    content: { schemaVersion: 1, bookType: 'textbook', units: [{ id: 'mechanics', title: 'Mechanics', topics: [
      { id: 'motion', title: 'Motion', blocks: [{ id: 'velocity', type: 'question',
        text: 'What is velocity?', answer: 'Rate of change of displacement.' },
        { id: 'matrix', type: 'table', text: 'Units', rows: [['Quantity', 'Symbol'], ['Velocity', 'm/s']] },
        { id: 'steps', type: 'checklist', text: '', items: ['Check units', 'Compare values'] },
        { id: 'equation', type: 'equation', text: 'v=x/t' },
        { id: 'diagram', type: 'svg', text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="25"/></svg>' },
        { id: 'formatted', type: 'html', text: '<strong>Key idea</strong><img src="https://example.invalid/unsafe.png" onerror="alert(1)">' },
        { id: 'external', type: 'external-link', text: 'Further reading', url: 'https://example.invalid/' }] },
      { id: 'forces', title: 'Forces', blocks: [{ id: 'force', type: 'paragraph', text: 'A push or a pull.' }] },
    ] }] },
  };
  let adminSave;
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== origin) return request.abort();
    if (url.pathname === '/books-admin-fixture.html') return request.respond({ status: 200, contentType: 'text/html',
      body: '<!doctype html><div id="root"></div><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;</script><script type="module" src="/booksenginex/browser-admin-fixture.jsx"></script>' });
    if (url.pathname === '/api/books' && url.searchParams.get('action') === 'save') {
      adminSave = JSON.parse(request.postData());
      return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ revision: adminSave.revision + 1 }) });
    }
    if (url.pathname === '/api/books') return request.respond({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(url.searchParams.get('action') === 'catalog' ? { books: [book] } : { book }),
    });
    if (url.pathname.startsWith('/api/')) return request.respond({ status: 503, body: '{}' });
    return request.continue();
  });
  await page.goto(origin + '/books', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h2 a[href="/books/physics"]');
  await page.click('h2 a[href="/books/physics"]');
  await page.waitForSelector('a[href="/books/physics/read"]');
  await page.click('a[href="/books/physics/read"]');
  await page.waitForSelector('#velocity details summary');
  await page.waitForSelector('#matrix th');
  await page.waitForSelector('#steps input[type=checkbox]');
  await page.waitForSelector('#equation .katex');
  await page.waitForSelector('#diagram img');
  assert.equal(await page.$eval('#formatted', node => node.innerHTML.includes('unsafe.png')), false);
  assert.equal(await page.$eval('#external a', node => node.href), 'https://example.invalid/');
  await page.click('#velocity details summary');
  assert.equal(await page.$eval('#velocity details', node => node.open), true);
  const complete = 'button::-p-text(Mark topic complete)';
  await page.waitForSelector(complete);
  await page.click(complete);
  await page.waitForSelector('button::-p-text(Mark as incomplete)');
  await page.click('button::-p-text(Bookmark topic)');
  await page.waitForSelector('button::-p-text(Remove bookmark)');
  await page.click('button::-p-text(Mark question difficult)');
  await page.waitForSelector('button::-p-text(Remove difficult mark)');
  await page.click('summary::-p-text(Reader settings)');
  await page.select('.books-settings select', 'sepia');
  await page.waitForSelector('.books-preferences[data-theme=sepia]');
  await page.type('input[type=search]', 'displacement');
  const match = 'a[href="/books/physics/read/mechanics/motion/velocity"]';
  await page.waitForSelector(match);
  await page.click(match);
  await page.waitForFunction(() => location.pathname.endsWith('/motion/velocity'));
  await page.setViewport({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#velocity');
  await page.waitForSelector('.books-preferences[data-theme=sepia]');
  await page.waitForSelector('button::-p-text(Mark as incomplete)');
  await page.waitForSelector('button::-p-text(Remove difficult mark)');
  assert.equal(await page.$eval('.books-shell', node => node.scrollWidth <= node.clientWidth), true);
  await page.click('a[href="/books/physics/read/mechanics/forces"]');
  await page.waitForSelector('#force');
  await page.goBack();
  await page.waitForSelector('#velocity');
  const htmlResult = await page.evaluate(async content => {
    const url = '/src/booksenginex/html.js';
    const { contentToHtml, htmlToContent } = await import(url);
    const html = contentToHtml(content);
    let rejected = false;
    try {
      htmlToContent(html.replace('<p>', '<p onclick="alert(1)">'));
    } catch {
      rejected = true;
    }
    return { content: htmlToContent(html), rejected };
  }, book.content);
  assert.deepEqual(htmlResult.content, book.content);
  assert.equal(htmlResult.rejected, true);
  await page.goto(origin + '/books-admin-fixture.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('button::-p-text(Add block)');
  await page.click('button::-p-text(Add block)');
  await page.select('select:has(option[value="table"])', 'table');
  await page.type('input[aria-label="Header, column 1"]', 'Quantity');
  await page.click('button::-p-text(Undo edit)');
  assert.equal(await page.$eval('input[aria-label="Header, column 1"]', node => node.value), 'Quantit');
  await page.click('button::-p-text(Redo edit)');
  assert.equal(await page.$eval('input[aria-label="Header, column 1"]', node => node.value), 'Quantity');
  await page.click('.books-check input');
  await page.waitForSelector('p::-p-text(Draft saved)');
  assert.deepEqual(adminSave.book.content.units[0].topics[0].blocks[0].rows, [['Quantity', ''], ['', '']]);
  assert.equal(adminSave.revision, 1);
  assert.deepEqual(scriptErrors, []);
  console.log('Books browser fixture passed: catalog, details, reader, reader progress and settings, rich blocks, HTML round-trip and draft editor autosave');
} finally {
  await browser?.close();
  await server.close();
}
