import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';
import { createReaderIndex, searchBookIndex } from './reader-index.mjs';
import { DEFAULT_CONFIG } from '../src/adsmanagerx/config.js';
import { PDFDocument } from 'pdf-lib';
import { moduleDefaults } from './settings.mjs';
import { bookPrintDocument, renderBookPrint } from './pdf-print.mjs';

process.env.VITE_BOOKS_ENGINE_ENABLED = 'true';
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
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
    category: 'Science', version: 1, coverAssetId: 'a'.repeat(64),
    metadata: { author: 'Fixture Author', subtitle: 'An introduction to motion', coverAssetId: 'a'.repeat(64) },
    content: { schemaVersion: 1, bookType: 'textbook', settings: { contentsLabel: 'Navigate', theme: 'light',
      relatedCollections: ['science-pack'], relatedExams: [{ kind: 'mock', slug: 'motion-mock', title: 'Motion mock' }] }, units: [{ id: 'mechanics', title: 'Mechanics', topics: [
      { id: 'motion', title: 'Motion', blocks: [{ id: 'velocity', type: 'question',
        text: 'What is velocity?', answer: 'Rate of change of displacement.',
        answerBlocks: [{ id: 'answer-rich', type: 'rich-text', text: '<strong>Average velocity depends on elapsed time.</strong>' }] },
        { id: 'matrix', type: 'table', text: 'Units', rows: [['Quantity', 'Symbol'], ['Velocity', 'm/s']] },
        { id: 'steps', type: 'checklist', text: '', items: ['Check units', 'Compare values'] },
        { id: 'equation', type: 'equation', text: 'v=x/t' },
        { id: 'diagram', type: 'svg', text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="25"/></svg>' },
        { id: 'formatted', type: 'html', text: '<strong>Key idea</strong><img src="https://example.invalid/unsafe.png" onerror="alert(1)">' },
        { id: 'external', type: 'external-link', text: 'Further reading', url: 'https://example.invalid/' },
        { id: 'managed', type: 'managed-image', text: 'Managed figure', assetId: 'a'.repeat(64), caption: 'A caption', size: 'small' }] },
      { id: 'forces', title: 'Forces', blocks: [{ id: 'force', type: 'paragraph', text: 'A push or a pull.' }] },
    ] }] },
  };
  const indexed = createReaderIndex(book.content);
  let adminSave;
  let settingsSave;
  let catalogParams;
  const progressCalls = [];
  const topicCalls = [];
  let progressSave;
  let progressRevision = 1;
  let progressState = { notes: { topic: 'From another device' } };
  let conflict = true;
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== origin) return request.abort();
    if (['/books-admin-fixture.html', '/books-progress-fixture.html', '/books-settings-fixture.html'].includes(url.pathname)) return request.respond({ status: 200, contentType: 'text/html',
      body: '<!doctype html><div id="root"></div><script type="module">import RefreshRuntime from "/@react-refresh"; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;</script><script type="module" src="/booksenginex/browser-admin-fixture.jsx"></script>' });
    if (url.pathname === '/api/books' && url.searchParams.get('action') === 'progress-get') {
      progressCalls.push('get:' + progressRevision);
      return request.respond({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ progress: progressState, revision: progressRevision }) });
    }
    if (url.pathname === '/api/books' && url.searchParams.get('action') === 'progress-save') {
      progressSave = JSON.parse(request.postData());
      progressCalls.push('save:' + progressSave.revision);
      if (conflict) {
        progressRevision++;
        progressState = { ...progressState, bookmarks: { topic: true } };
        conflict = false;
        return request.respond({ status: 409, contentType: 'application/json', body: '{"error":"revision changed"}' });
      }
      assert.equal(progressSave.revision, progressRevision);
      progressRevision++;
      progressState = { ...progressState, ...progressSave.patch };
      return request.respond({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ progress: progressState, revision: progressRevision }) });
    }
    if (url.pathname === '/api/books' && ['media-public', 'cover-public'].includes(url.searchParams.get('action'))) {
      return request.respond({ status: 200, contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>' });
    }
    if (url.pathname === '/api/books' && url.searchParams.get('action') === 'save') {
      adminSave = JSON.parse(request.postData());
      return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ revision: adminSave.revision + 1 }) });
    }
    if (url.pathname === '/api/books' && url.searchParams.get('action') === 'topic') {
      topicCalls.push(url.searchParams.get('topic'));
      const topic = book.content.units.find(unit => unit.id === url.searchParams.get('unit'))?.topics
        .find(item => item.id === url.searchParams.get('topic'));
      return request.respond({ status: topic ? 200 : 404, contentType: 'application/json', body: JSON.stringify({ topic }) });
    }
    if (url.pathname === '/api/books' && url.searchParams.get('action') === 'search') {
      const results = searchBookIndex(indexed.search, url.searchParams.get('q'));
      return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ results }) });
    }
    if (url.pathname === '/api/books' && url.searchParams.get('action') === 'discover') {
      return request.respond({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ books: [{ id: book.id, title: book.title, slug: book.slug, category: book.category }] }) });
    }
    if (url.pathname === '/api/books' && url.searchParams.get('action') === 'module-settings') {
      return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ revision: 0, settings: moduleDefaults }) });
    }
    if (url.pathname === '/api/books' && url.searchParams.get('action') === 'module-settings-save') {
      settingsSave = JSON.parse(request.postData());
      return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...settingsSave, revision: 1 }) });
    }
    if (url.pathname === '/api/books' && url.searchParams.get('action') === 'analytics') {
      return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ days: 30, totals: { book_open: 2 } }) });
    }
    if (url.pathname === '/api/books' && url.searchParams.get('action') === 'catalog') {
      catalogParams = url.searchParams;
      return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ books: [book] }) });
    }
    if (url.pathname === '/api/books') return request.respond({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(url.searchParams.get('slug') === 'locked' ? { book: { slug: 'locked', title: 'Locked study book', reading_access: 'restricted',
          sample_text: 'An author-approved sample.' } } : url.searchParams.get('action') === 'manifest'
          ? { book: { ...book, content: indexed.manifest }, capabilities: { adsResolved: true, ads: { allowed: false } } } : { book }),
    });
    if (url.pathname === '/api/adsmanagerx') return request.respond({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ ...DEFAULT_CONFIG, enabled: true, placements: { ...DEFAULT_CONFIG.placements, books_reader: true } }) });
    if (url.pathname.startsWith('/api/')) return request.respond({ status: 503, body: '{}' });
    return request.continue();
  });
  await page.goto(origin + '/books?subject=Physics&sort=recent', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h2 a[href="/books/physics"]');
  assert.equal(catalogParams.get('subject'), 'Physics');
  assert.equal(catalogParams.get('sort'), 'recent');
  await page.waitForFunction(() => document.querySelector('.books-grid img.books-cover')?.naturalWidth > 0);
  await page.click('h2 a[href="/books/physics"]');
  await page.waitForSelector('a[href="/books/physics/read"]');
  await page.waitForSelector('p::-p-text(An introduction to motion)');
  await page.waitForSelector('a[href="/mock-test/motion-mock"]');
  await page.waitForSelector('a[href="/files/collections/science-pack"]');
  await page.click('a[href="/books/physics/read"]');
  await page.waitForSelector('#velocity details summary');
  await page.waitForSelector('.books-shell [data-ad-state]');
  await page.waitForSelector('#matrix th');
  await page.waitForSelector('.books-preferences[data-theme=light]');
  await page.waitForSelector('#managed .books-image-button');
  await page.click('#managed .books-image-button');
  await page.waitForSelector('#managed dialog[open]');
  await page.click('#managed dialog button');
  await page.waitForSelector('#managed dialog[open]', { hidden: true });
  await page.waitForSelector('#steps input[type=checkbox]');
  await page.waitForSelector('#equation .katex');
  await page.waitForSelector('#diagram img');
  assert.equal(await page.$eval('#formatted', node => node.innerHTML.includes('unsafe.png')), false);
  assert.equal(await page.$eval('#external a', node => node.href), 'https://example.invalid/');
  await page.click('#velocity details summary');
  assert.equal(await page.$eval('#velocity details', node => node.open), true);
  await page.waitForSelector('#answer-rich strong', { visible: true });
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
  await page.type('input[type=search]', 'elapsed time');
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
  const layout = await page.$eval('.books-shell', node => {
    const overflows = Math.max(0, node.scrollWidth - node.clientWidth);
    return { overflows, viewport: [document.documentElement.clientWidth, document.documentElement.scrollWidth],
      children: overflows ? [...node.querySelectorAll('*')].filter(el => el.scrollWidth - el.clientWidth > 10)
        .slice(0, 20).map(el => [el.tagName, String(el.className), el.clientWidth, el.scrollWidth, getComputedStyle(el).overflowX]) : [] };
  });
  assert.equal(layout.overflows, 0, JSON.stringify(layout));
  await page.select('select:has(option[value="continuous"])', 'continuous');
  await page.locator('button::-p-text(Continue with Forces)').click();
  await page.waitForSelector('#force');
  assert.ok(await page.$('#velocity'));
  assert.equal(await page.$eval('[data-reader-topic="forces"] h2', node => document.activeElement === node), true);
  await page.select('select:has(option[value="continuous"])', 'read');
  await page.waitForSelector('#force', { hidden: true });
  await page.locator('.books-reading a[href="/books/physics/read/mechanics/forces"]').click();
  try {
    await page.waitForSelector('#force', { timeout: 8000 });
  } catch (error) {
    throw new Error(JSON.stringify({ url: page.url(), topicCalls, scriptErrors,
      reader: await page.$eval('.books-shell', node => node.innerText) }), { cause: error });
  }
  await page.waitForSelector('#force [data-passage]');
  await page.$eval('#force [data-passage]', node => {
    const range = document.createRange();
    range.setStart(node.firstChild, 0);
    range.setEnd(node.firstChild, 6);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  });
  await page.locator('button::-p-text(Highlight selection)').click();
  await page.waitForSelector('#force mark');
  assert.equal(await page.$eval('#force mark', node => node.textContent), 'A push');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#force mark');
  await page.locator('summary::-p-text(Highlights in this topic)').click();
  await page.locator('button::-p-text(Remove highlight)').click();
  await page.waitForSelector('#force mark', { hidden: true });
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
  const printBook = { ...book, published_at: '2026-12-13 00:00:00',
    content: { ...book.content, settings: { paper: 'Letter', orientation: 'landscape',
      pdfTemplate: 'study-notes', pdfHeader: '{{title}} / {{date}} / {{author}}', pdfFooter: '{{page}} of {{pages}}' } } };
  const print = await bookPrintDocument(printBook);
  assert.ok(print.options.headerTemplate.includes('Physics fundamentals / 2026-12-13 / Fixture Author'));
  assert.match(print.html, /An introduction to motion/);
  assert.ok(print.options.footerTemplate.includes('pageNumber'));
  assert.equal(print.html.includes('unsafe.png'), false);
  assert.match(print.html, /<strong>Average velocity depends on elapsed time\.<\/strong>/);
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>');
  const pdf = await renderBookPrint(browser, printBook, [{ id: 'a'.repeat(64), mime: 'image/svg+xml', bytes: svg.byteLength }], {
    async get() { return { size: svg.byteLength, async arrayBuffer() { return svg.buffer; } }; },
  });
  const printed = await PDFDocument.load(pdf);
  assert.ok(printed.getPageCount() >= 2);
  assert.ok(printed.getPage(0).getWidth() > printed.getPage(0).getHeight());
  await page.goto(origin + '/books/locked/read', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('a::-p-text(Sign in to check access)');
  assert.equal(await page.$('.books-reading'), null);
  assert.equal(await page.$('.books-shell [data-ad-state]'), null);
  assert.equal(await page.$('input[type=search]'), null);
  await page.click('a[href="/books/locked"]');
  await page.waitForSelector('p::-p-text(An author-approved sample.)');
  await page.goto(origin + '/search?q=Phys&scope=books', { waitUntil:'domcontentloaded' });
  await page.waitForSelector('section[aria-label="Books"] a[href="/books/physics"]');
  await page.goto(origin + '/books-admin-fixture.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('button::-p-text(Add block)');
  await page.click('summary::-p-text(Bulk import)');
  const fileControl = await page.waitForSelector('section[aria-label="Bulk import"] input[type=file]');
  await fileControl.uploadFile(fileURLToPath(new URL('../public/books-import-sample.xlsx', import.meta.url)));
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent === 'Review import')
    || document.querySelector('section[aria-label="Bulk import"] [role="alert"]'));
  const importError = await page.$eval('section[aria-label="Bulk import"]', node => node.querySelector('[role="alert"]')?.textContent);
  assert.equal(importError, undefined);
  await page.click('button::-p-text(Review import)');
  await page.waitForSelector('p::-p-text(1 accepted rows, 0 skipped rows)');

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
  const firstBlock = adminSave.book.content.units[0].topics[0].blocks[0];
  const duplicateSaved = page.waitForResponse(response => response.url().includes('/api/books?action=save') && response.ok());
  await page.click('button::-p-text(Duplicate block)');
  await page.waitForFunction(() => document.querySelectorAll('input[aria-label="Header, column 1"]').length === 2);
  await duplicateSaved;
  const duplicated = adminSave.book.content.units[0].topics[0].blocks;
  assert.equal(duplicated[0].id, firstBlock.id);
  assert.notEqual(duplicated[1].id, firstBlock.id);
  assert.deepEqual(duplicated[1].rows, firstBlock.rows);
  const topicSaved = page.waitForResponse(response => response.url().includes('/api/books?action=save') && response.ok());
  await page.click('button::-p-text(Duplicate topic)');
  await topicSaved;
  const targetTopic = adminSave.book.content.units[0].topics[1].id;
  const blockMoved = page.waitForResponse(response => response.url().includes('/api/books?action=save') && response.ok());
  await page.select('select:has(option[value="' + targetTopic + '"])', targetTopic);
  await blockMoved;
  assert.equal(adminSave.book.content.units[0].topics[0].blocks.length, 1);
  assert.equal(adminSave.book.content.units[0].topics[1].blocks.at(-1).id, firstBlock.id);
  await page.click('summary::-p-text(Book activity)');
  await page.waitForSelector('dt::-p-text(Book opens)');
  assert.equal(await page.$eval('dt::-p-text(Book opens)', label => label.nextElementSibling.textContent), '2');
  await page.goto(origin + '/books-settings-fixture.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('button::-p-text(Save Books settings)');
  await page.select('select:has(option[value="sepia"])', 'sepia');
  await page.click('button::-p-text(Save Books settings)');
  await page.waitForSelector('p::-p-text(Books settings saved)');
  assert.equal(settingsSave.settings.theme, 'sepia');
  assert.equal(settingsSave.revision, 0);
  await page.goto(origin + '/books-progress-fixture.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('From another device') ||
    document.querySelector('[role="alert"]'), { timeout: 12000 }).catch(async error => {
    throw new Error(JSON.stringify({ progressCalls, scriptErrors, body: await page.$eval('body', node => node.innerText) }), { cause: error });
  });
  assert.equal(await page.$eval('body', node => node.innerText.includes('From another device')), true,
    JSON.stringify({ progressCalls, scriptErrors, body: await page.$eval('body', node => node.innerText) }));
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')];
    buttons.find(node => node.textContent === 'Toggle completion').click();
    buttons.find(node => node.textContent === 'Save fixture note').click();
    buttons.find(node => node.textContent === 'Save fixture highlight').click();
  });
  await page.waitForFunction(() => document.body.innerText.includes('Offline-safe fixture note'), { timeout: 10000 })
    .catch(async error => {
      throw new Error(JSON.stringify({ progressCalls, progressState, scriptErrors, body: await page.$eval('body', node => node.innerText) }), { cause: error });
    });
  await page.waitForFunction(() => new Promise(resolve => {
    const request = indexedDB.open('onlibry-books', 1);
    request.onsuccess = () => {
      const lookup = request.result.transaction('progress').objectStore('progress').get(JSON.stringify(['user:fixture','fixture']));
      lookup.onsuccess = () => { request.result.close(); resolve(lookup.result?.notes?.topic === 'Offline-safe fixture note' &&
        Object.keys(lookup.result?.pending ?? {}).length === 0); };
    };
  }));
  assert.equal(progressState.completed.topic, true);
  assert.equal(progressState.bookmarks.topic, true);
  assert.equal(progressState.notes.topic, 'Offline-safe fixture note');
  assert.equal(progressState.highlights.passage[0].quote, 'Save this');
  assert.deepEqual(scriptErrors, []);
  console.log('Books browser fixture passed: catalog, details, reader, reader progress and settings, rich blocks, HTML round-trip, XLSX preview, draft autosave and account sync');
} finally {
  await browser?.close();
  await server.close();
}
