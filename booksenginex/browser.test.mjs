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
        text: 'What is velocity?', answer: 'Rate of change of displacement.' }] },
      { id: 'forces', title: 'Forces', blocks: [{ id: 'force', type: 'paragraph', text: 'A push or a pull.' }] },
    ] }] },
  };
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== origin) return request.abort();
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
  await page.click('#velocity details summary');
  assert.equal(await page.$eval('#velocity details', node => node.open), true);
  await page.type('input[type=search]', 'displacement');
  const match = 'a[href="/books/physics/read/mechanics/motion/velocity"]';
  await page.waitForSelector(match);
  await page.click(match);
  await page.waitForFunction(() => location.pathname.endsWith('/motion/velocity'));
  await page.setViewport({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#velocity');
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
  assert.deepEqual(scriptErrors, []);
  console.log('Books browser fixture passed: catalog, details, reader, answer search, deep link, back and mobile width');
} finally {
  await browser?.close();
  await server.close();
}
