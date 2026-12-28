import { fileURLToPath } from 'node:url';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';
import { createReaderIndex, searchBookIndex } from './reader-index.mjs';
import { DEFAULT_CONFIG } from '../src/adsmanagerx/config.js';
import { PDFDocument } from 'pdf-lib';
import { moduleDefaults } from './settings.mjs';
import { bookPrintDocument, renderBookPrint } from './pdf-print.mjs';
import { contentToHtml } from '../src/booksenginex/html.js';

process.env.VITE_BOOKS_ENGINE_ENABLED = 'true';
process.env.VITE_FIREBASE_API_KEY ||= 'local-books-browser-fixture';
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: process.env.ONLIBRY_MANUAL_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(9000);
  page.setDefaultNavigationTimeout(20000);
  await page.setViewport({ width: 1440, height: 900 });
  const screenshots = process.env.ONLIBRY_BOOKS_SCREENSHOTS;
  if (screenshots) await mkdir(screenshots, { recursive: true });
  const sizes = [[2560, 1440], [1920, 1080], [1536, 864], [1440, 900], [1366, 768],
    [1024, 768], [768, 1024], [430, 932], [390, 844], [360, 800]];
  async function capture(name) {
    if (!screenshots) return;
    for (const [width, height] of sizes) {
      await page.setViewport({ width, height });
      const overflow = await page.evaluate(async () => {
        await document.fonts.ready;
        return document.documentElement.scrollWidth - document.documentElement.clientWidth;
      });
      assert.ok(overflow <= 1, name + ' overflows at ' + width + ': ' + overflow + 'px');
      await page.screenshot({ path: join(screenshots, name + '-' + width + 'x' + height + '.png') });
    }
    await page.setViewport({ width: 1440, height: 900 });
  }
  const scriptErrors = [];
  page.on('pageerror', error => scriptErrors.push(error.message));
  const book = {
    id: 'test-book', slug: 'physics', title: 'Physics fundamentals', description: 'A sample reader book.',
    category: 'Science', version: 1, reading_access: 'free', coverAssetId: 'a'.repeat(64),
    metadata: { author: 'Fixture Author', subtitle: 'An introduction to motion', coverAssetId: 'a'.repeat(64) },
    content: { schemaVersion: 1, bookType: 'textbook', settings: { contentsLabel: 'Navigate', theme: 'light',
      relatedCollections: ['science-pack'], relatedExams: [{ kind: 'mock', slug: 'motion-mock', title: 'Motion mock' }] }, units: [{ id: 'mechanics', title: 'Mechanics', topics: [
      { id: 'motion', title: 'Motion', blocks: [{ id: 'velocity', type: 'question',
        text: 'What is velocity?', answer: 'Rate of change of displacement.',
        answerBlocks: [{ id: 'answer-rich', type: 'rich-text', text: '<p data-type="subheading">Explanation</p><strong>Average velocity depends on elapsed time.</strong>' }] },
        { id: 'matrix', type: 'table', text: 'Units', rows: [['Quantity', 'Symbol'], ['Velocity', 'm/s']] },
        { id: 'steps', type: 'checklist', text: '', items: ['Check units', 'Compare values'] },
        { id: 'equation', type: 'equation', text: 'v=x/t' },
        { id: 'diagram', type: 'svg', text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="25"/></svg>' },
        { id: 'formatted', type: 'html', text: '<p data-type="subheading">Key idea</p><p>Definition:</p><p><strong>Bold</strong>, <em>italic</em>, <u>underlined</u>, H<sub>2</sub>O, x<sup>2</sup>.</p><p>(3) First preserved number.</p><p>(4) Second number.</p><p>a. First letter.</p><p>b. Second letter.</p><ul><li>Origination — activities begin here.</li><li>Definition: a clear explanation.</li><li>This sentence, despite its length, has no point-title separator.</li></ul><img src="https://example.invalid/unsafe.png" onerror="alert(1)">' },
        { id: 'json-list-one', type: 'paragraph', text: '5. Origination — first JSON paragraph item.' },
        { id: 'json-list-two', type: 'paragraph', text: '6. Valuation: second JSON paragraph item.' },
        { id: 'external', type: 'external-link', text: 'Further reading', url: 'https://example.invalid/' },
        { id: 'managed', type: 'managed-image', text: 'Managed figure', assetId: 'a'.repeat(64), caption: 'A caption', size: 'small' }] },
      { id: 'forces', title: 'Forces', blocks: [
        { id: 'force', type: 'paragraph', text: 'A push or a pull.' },
        { id: 'force-definition', type: 'definition', text: 'A force is an interaction that can change an object’s motion. Acceleration depends on the net force and the mass.' },
        { id: 'force-practice', type: 'mcq', text: 'What is the acceleration of a 4 kg object under a net force of 12 N?',
          options: ['0.33 m/s²', '3 m/s²', '16 m/s²'], correct: 1, answer: 'Use Newton’s second law and divide the net force by mass.' },
      ] },
    ] }, { id: 'energy', title: 'Energy and work', topics: [{ id: 'work', title: 'Work and energy transfer', blocks: [
      { id: 'work-theory', type: 'paragraph', text: 'Work measures energy transferred by a force over a displacement. For constant force, multiply the displacement by the component of force along the direction of the displacement.' },
      { id: 'work-steps', type: 'ordered-list', text: 'Solve a work problem', items: ['Identify the displacement.', 'Resolve the force along the displacement.', 'Multiply to find work in joules.'] },
      { id: 'work-summary', type: 'summary', text: 'A force perpendicular to the displacement does no work.' },
    ] }] }] },
  };
  const indexed = createReaderIndex(book.content);
  const catalog = [book, ...['Applied Mechanics', 'Measurement and Units', 'Waves and Sound', 'Electric Circuits', 'Exam Practice'].map((title, index) =>
    ({ ...book, title, id: 'catalog-' + index, slug: 'catalog-' + index, coverAssetId: null, reading_access: index % 2 ? 'free' : 'restricted' }))];
  const flatCollection = catalog.map((item, index) => ({
    ...item, semester: 'Semester 3', subject: 'Subject ' + (index + 1),
  }));
  const groupedCollection = catalog.map((item, index) => ({
    ...item, semester: index < 4 ? 'Semester 1' : index === 4 ? 'Semester 3' : null,
  }));
  const draft = { ...book, revision: 1, status: 'draft', reading_access: 'free' };
  let adminSave;
  let adminPublish;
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
    if (url.pathname.startsWith('/admin/books') || url.searchParams.has('signed-fixture') ||
        ['/books-admin-fixture.html', '/books-progress-fixture.html', '/books-settings-fixture.html'].includes(url.pathname)) return request.respond({ status: 200, contentType: 'text/html',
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
        body: url.searchParams.get('action') === 'cover-public' ?
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 320"><rect width="240" height="320" fill="#164c3e"/><path d="M30 250h184M50 276V174M50 244C100 238 138 215 194 182" fill="none" stroke="#93ddbb" stroke-width="3"/><text fill="white" font-family="Georgia" x="24" y="84" font-size="35">Physics</text><text fill="white" font-family="Georgia" x="23" y="116" font-size="25">Fundamentals</text><text x="25" y="148" fill="#9adbbf" font-size="12" letter-spacing="2">MECHANICS AND ENERGY</text></svg>' :
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 132"><rect width="340" height="132" rx="6" fill="#edf5f0"/><path d="M32 96H304M55 102V26M57 90L270 38" fill="none" stroke="#24664e" stroke-width="2"/><text x="184" y="43" font-size="11">Slope = velocity</text><text x="278" y="113" font-size="11">Time</text></svg>' });
    }
    if (url.pathname === '/api/books' && url.searchParams.get('action') === 'save') {
      adminSave = JSON.parse(request.postData());
      return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ revision: adminSave.revision + 1 }) });
    }
    if (url.pathname === '/api/books') {
      const action = url.searchParams.get('action');
      const send = data => request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
      if (action === 'list') return send({ books: catalog.map(item => ({ ...item, status: 'draft', revision: 1,
        units: item.content.units.length, questions: 2 })) });
      if (action === 'admin-counts') return send({ total: catalog.length, counts: { draft: catalog.length } });
      if (action === 'draft') return send({ book: adminPublish ?
        { ...draft, ...adminSave.book, status: 'published', published_version: 1, revision: adminPublish.revision + 1 } : draft });
      if (action === 'create') return send({ id: draft.id });
      if (action === 'publish') {
        adminPublish = JSON.parse(request.postData());
        return send({ revision: adminPublish.revision + 1 });
      }
      if (action === 'templates') return send({ templates: [] });
      if (action === 'collections') return send({
        collections: [{ slug: 'science-pack', books: 6 }, { slug: 'exam-practice', books: 2 }],
        groups: [{ field: 'semester', value: 'Semester 1', books: 6 }, { field: 'semester', value: 'Semester 3', books: 7 }],
      });
      if (action === 'collection-books') return send({ books: groupedCollection });
      if (action === 'my-books') return send({ books: catalog.map(item => ({ ...item, resumeUnit: 'mechanics', resumeTopic: 'motion' })) });
      if (action === 'delete-impact') return send({ ...draft, versions: 0, pdfs: 0, units: 2, topics: 3, questions: 2 });
      if (action === 'delete') return send({ deleted: true });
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
      return request.respond({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ books: catalogParams.has('semester') ? flatCollection : catalog }) });
    }
    const guestUsed = () => request.respond({
      status: 403, contentType: 'application/json',
      body: JSON.stringify({ code: 'GUEST_SAMPLE_USED', error: 'Sign in to continue' }),
    });
    if (url.pathname === '/api/books' && url.searchParams.get('slug') === 'guest-used') return guestUsed();
    if (url.pathname === '/api/subscriptionx' && url.searchParams.get('action') === 'file_delivery' &&
        JSON.parse(request.postData() || '{}').id === 'guest-used') return guestUsed();
    if (url.pathname === '/api/exam-engine' && url.searchParams.get('action') === 'catalog') {
      const kind = url.searchParams.get('kind');
      return request.respond({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ items: [{ id: 'guest-' + kind, slug: 'guest-' + kind, title: 'Guest ' + kind, kind, free: true }] }) });
    }
    if (url.pathname === '/api/exam-engine' && JSON.parse(request.postData() || '{}').action === 'start') return guestUsed();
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
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('button::-p-text(Search Onlibry)').click();
  await page.type('dialog input[name="q"]', 'pricing');
  await page.click('dialog button[type="submit"]');
  await page.waitForSelector('dialog[open] a[href="/subscriptionx"]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog[open]', { hidden: true });
  assert.equal(await page.$('header nav a[href="/search"], header nav a[href="/pricing"], header nav a[href="/subscriptionx"]'), null);
  await page.click('header button[aria-label="Commercial menu"]');
  await page.waitForSelector('header a[href="/pricing?tab=cart"]');
  await page.click('header button[aria-label="Commercial menu"]');
  await page.locator('button::-p-text(Search Onlibry)').click();
  await page.$eval('dialog input[name="q"]', input => { input.value = 'physics'; });
  await page.click('dialog button[type="submit"]');
  await page.waitForSelector('dialog[open] a[href="/books/physics"]');
  await page.keyboard.press('Escape');

  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await page.goto(origin + '/files', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('nav[aria-label="Library"]');
  assert.equal(await page.$eval('nav[aria-label="Library"]', element => getComputedStyle(element).colorScheme), 'light');
  await page.goto(origin + '/books', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.books-shelf-row .books-card');
  assert.equal(await page.$eval('.books-card', element => getComputedStyle(element).backgroundColor), 'rgb(18, 26, 22)');
  await page.emulateMediaFeatures([]);
  await page.waitForSelector('.books-shelf-row .books-card');
  await capture('books-library');
  await page.goto(origin + '/books?tab=collections', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.books-collection-card');
  await capture('collections');
  await page.setViewport({ width: 390, height: 844 });
  await page.click('button[aria-label="Next Semesters"]');
  await page.waitForFunction(() => document.querySelector('ul[aria-label="Semesters"]').scrollLeft > 0);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.click('a[aria-label="See all Semesters"]');
  await page.waitForSelector('.books-collection-grid .books-collection-card');
  assert.equal((await page.$$('.books-collection-grid .books-collection-card')).length, 2);
  await page.click('.books-collection-card[href*="semester=Semester+3"]');
  const collectionGrid = '.books-collection-book-grid';
  await page.waitForSelector(collectionGrid + ' .onlibry-book-card');
  assert.equal(catalogParams.get('semester'), 'Semester 3');
  assert.equal(catalogParams.get('limit'), '200');
  assert.equal(await page.$('.books-shelf-row'), null);
  let narrowDesktopColumns;
  for (const width of [320, 390, 767, 800, 1440]) {
    await page.setViewport({ width, height: 844 });
    const layout = await page.$eval(collectionGrid, grid => ({
      columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      firstRow: [...grid.children].filter(card => card.offsetTop === grid.firstElementChild.offsetTop).length,
      cards: grid.children.length,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    assert.equal(layout.cards, flatCollection.length);
    assert.ok(layout.overflow <= 1, 'Flat collection overflows at ' + width);
    assert.equal(layout.firstRow, Math.min(layout.columns, layout.cards));
    if (width < 768) assert.equal(layout.columns, 2);
    if (width === 800) {
      assert.ok(layout.columns > 2);
      narrowDesktopColumns = layout.columns;
    }
    if (width === 1440) assert.ok(layout.columns > narrowDesktopColumns);
  }
  await page.setViewport({ width: 390, height: 844 });
  await page.click('nav[aria-label="Breadcrumb"] a[href="/books?tab=collections"]');
  await page.waitForSelector('.books-collection-card[href*="collection=science-pack"]');
  await page.click('.books-collection-card[href*="collection=science-pack"]');
  await page.waitForSelector('ul[aria-label="Semester 1"] .onlibry-book-card');
  assert.equal(await page.$eval('.books-collection-hero h1', title => title.textContent), 'Science Pack');
  assert.equal(await page.$(collectionGrid), null);
  assert.deepEqual(await page.$$eval('.books-shelf-row', rows => rows.map(row => [
    row.getAttribute('aria-label'), row.querySelectorAll('.onlibry-book-card').length,
  ])), [['Semester 1', 4], ['Semester 3', 1], ['Other books', 1]]);
  await page.click('button[aria-label="Next Semester 1"]');
  await page.waitForFunction(() => document.querySelector('ul[aria-label="Semester 1"]').scrollLeft > 0);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  console.log('Collection layout passed: responsive leaf grid and horizontal subcollection shelves');
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(origin + '/books?view=saved&signed-fixture', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.books-card .books-resume-link');
  await capture('my-books');
  await page.goto(origin + '/books?subject=Physics&sort=recent', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.books-card h3 a[href="/books/physics"]');
  assert.equal(catalogParams.get('subject'), 'Physics');
  assert.equal(catalogParams.get('sort'), 'recent');
  assert.equal(await page.$('.books-grid img.books-cover'), null);
  await capture('all-books');
  await page.click('.books-card h3 a[href="/books/physics"]');
  await page.waitForFunction(() => document.querySelector('.books-detail-cover img.books-cover')?.naturalWidth > 0);
  await page.waitForSelector('a[href="/books/physics/read"]');
  await page.waitForSelector('p::-p-text(An introduction to motion)');
  await page.waitForSelector('a[href="/mock-test/motion-mock"]');
  await page.waitForSelector('a[href="/files/collections/science-pack"]');
  await capture('book-details');
  await page.click('a[href="/books/physics/read"]');
  await page.waitForSelector('#diagram .books-svg-diagram-image');
  const adaptive = await page.evaluate(async () => {
    const { measureBookSvg, inspectBookSvg } = await import('/src/booksenginex/adaptive-svg.js');
    const svg = body => '<svg viewBox="0 0 100 80">' + body + '</svg>';
    const cases = {
      small: svg('<rect x="5" y="8" width="5" height="7"/>'),
      large: svg('<circle cx="3200" cy="1800" r="2700"/>'),
      wide: svg('<line x1="-120" y1="1" x2="620" y2="1" stroke="black" stroke-width="12"/>'),
      tall: svg('<rect x="10" y="-150" width="20" height="700"/>'),
      overflowing: svg('<g transform="translate(-80 135)"><text x="5" y="30" font-size="28">Overflowing text</text></g>'),
      reference: svg('<defs><rect id="box" width="35" height="60"/></defs><use href="#box" x="-80" y="120"/>'),
    };
    const boxes = Object.fromEntries(Object.entries(cases).map(([name, input]) => [name, measureBookSvg(input).viewBox]));
    const warnings = inspectBookSvg(svg('<rect x="0" y="0" width="15" height="15"/><rect x="85" y="65" width="15" height="15"/>' +
      '<text x="28" y="21">First</text><text x="28" y="21">Second</text>' +
      '<line x1="15" y1="15" x2="85" y2="65" stroke="black"/><line x1="0" y1="70" x2="90" y2="0" stroke="black"/>'));
    const data = measureBookSvg(svg('<rect onload="alert(1)" width="20" height="20"/><script>alert(1)</script>' +
      '<use href="https://example.invalid/foreign.svg#box"/>')).src;
    const clean = decodeURIComponent(data.slice(data.indexOf(',') + 1));
    return { boxes, warnings: warnings.map(issue => issue.code), clean, malformed: measureBookSvg('<svg>') };
  });
  assert.ok(adaptive.boxes.small[2] < 20 && adaptive.boxes.small[3] < 20);
  assert.ok(adaptive.boxes.large[2] > 5400);
  assert.ok(adaptive.boxes.wide[0] < -126 && adaptive.boxes.wide[2] > 752);
  assert.ok(adaptive.boxes.tall[1] < -150 && adaptive.boxes.tall[3] > 700);
  assert.ok(adaptive.boxes.overflowing[0] < -75 && adaptive.boxes.overflowing[1] > 80 && adaptive.boxes.overflowing[2] > 100);
  assert.ok(adaptive.boxes.reference[0] < -80 && adaptive.boxes.reference[3] >= 60);
  assert.equal(adaptive.malformed, null);
  assert.doesNotMatch(adaptive.clean, /<script|onload=|example\.invalid/);
  assert.match(adaptive.clean, /preserveAspectRatio="xMidYMid meet"/);
  for (const code of ['SVG_LABEL_OVERLAP', 'SVG_CONNECTOR_INTERSECTION', 'SVG_DISCONNECTED_CONNECTOR']) {
    assert.ok(adaptive.warnings.includes(code), code);
  }
  assert.equal(await page.$eval('#diagram img', node => getComputedStyle(node).maxHeight), '500px');
  await page.setViewport({ width: 390, height: 800 });
  assert.equal(await page.$eval('#diagram img', node => getComputedStyle(node).maxHeight), '350px');
  assert.ok(await page.$eval('#diagram img', node => node.getBoundingClientRect().width <= node.closest('figure').clientWidth + 1));
  await page.locator('#diagram button[aria-label="Expand book diagram"]').click();
  await page.locator('dialog[open] button::-p-text(Zoom in)').click();
  assert.equal(await page.$eval('dialog[open] output', node => node.value), '150%');
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog[aria-label="Book diagram"]', { hidden: true });
  await page.setViewport({ width: 1440, height: 900 });
  await page.waitForSelector('#velocity details summary');
  await page.waitForSelector('.books-shell [data-ad-state]');
  await page.waitForSelector('#matrix th');
  await page.waitForSelector('.books-preferences[data-theme=sepia][data-font=auto][data-family=sans]');
  assert.equal(await page.$eval('.books-preferences', node => node.dataset.alignment), 'justify');
  await page.waitForSelector('#managed .books-image-button');
  await page.click('#managed .books-image-button');
  await page.waitForSelector('#managed dialog[open]');
  await page.click('#managed dialog button');
  await page.waitForSelector('#managed dialog[open]', { hidden: true });
  await page.waitForSelector('#steps input[type=checkbox]');
  await page.waitForSelector('#equation .katex');
  await page.waitForSelector('#diagram img');
  assert.equal(await page.$eval('#formatted', node => node.innerHTML.includes('unsafe.png')), false);
  await page.waitForSelector('#formatted .books-rendered-subheading[data-type="subheading"]');
  assert.equal(await page.$eval('#formatted [data-type="subheading"]', node => node.textContent.trim()), 'Key idea');
  assert.equal(await page.$eval('#formatted ol.books-rendered-numbered-list', node => [node.getAttribute('type'), node.start, node.querySelectorAll('li').length].join(':')), ':3:2');
  assert.equal(await page.$eval('#formatted ol.books-rendered-numbered-list + ol', node => [node.type, node.start, node.querySelectorAll('li').length].join(':')), 'a:1:2');
  assert.equal(await page.$eval('#formatted ul li:first-child strong', node => node.textContent), 'Origination');
  assert.equal(await page.$eval('#formatted ul li:nth-child(2) strong', node => node.textContent), 'Definition');
  assert.equal(await page.evaluate(() => document.querySelector('#formatted ul li:nth-child(3) strong')?.textContent ?? null), null);
  assert.equal(await page.$eval('#formatted', node => [node.querySelector('strong')?.textContent, node.querySelector('em')?.textContent, node.querySelector('u')?.textContent, node.querySelector('sub')?.textContent, node.querySelector('sup')?.textContent].join('|')), 'Bold|italic|underlined|2|2');
  assert.equal(await page.$eval('#velocity .books-answer-content .books-rendered-subheading', node => node.textContent.trim()), 'Explanation');
  assert.equal(await page.$eval('#json-list-one', node => node.tagName + ':' + node.parentElement.start + ':' + node.parentElement.querySelectorAll('li').length + ':' + node.querySelector('strong')?.textContent), 'LI:5:2:Origination');
  await page.$eval('#formatted [data-passage]', origin => {
    const strongText = origin.querySelector('strong').firstChild;
    const trailingText = origin.querySelector('strong').nextSibling;
    const range = document.createRange(); range.setStart(strongText, 0); range.setEnd(trailingText, 2);
    window.getSelection().removeAllRanges(); window.getSelection().addRange(range);
  });
  await page.select('.books-selection-tools select', 'purple');
  await page.click('.books-selection-tools button::-p-text(Highlight)');
  await page.waitForSelector('#formatted mark[data-highlight-color="purple"]');
  const normalized = await page.evaluate(async () => {
    const { normalizeBookMarkup } = await import('/src/booksenginex/reading-normalize.js');
    const source = '<h1 id="title">Nested reading</h1><table><tbody><tr><td>' +
      '<p>Definition:</p><p id="first">3. Assets — <em>first detail</em>.</p>\n' +
      '<p id="second">4. <mark>Second detail</mark>.</p>Standalone text' +
      '<p>5. Standalone paragraph.</p><ul><li><p><strong>Existing</strong>: keep this bold.</p>' +
      '<ul><li>Nested: bold this title.</li></ul></li></ul>' +
      '<pre><code>1. literal code\n2. still code</code></pre></td></tr></tbody></table>';
    const html = normalizeBookMarkup(source);
    const root = document.createElement('template');
    root.innerHTML = html;
    return {
      idempotent: normalizeBookMarkup(html) === html,
      heading: root.content.querySelector('h3#title')?.textContent,
      list: root.content.querySelector('td > ol')?.outerHTML,
      standalone: root.content.querySelector('td > ol')?.nextSibling?.textContent,
      titles: [...root.content.querySelectorAll('li strong')].map(node => node.textContent),
      code: root.content.querySelector('pre')?.textContent,
    };
  });
  assert.equal(normalized.idempotent, true);
  assert.equal(normalized.heading, 'Nested reading');
  assert.match(normalized.list, /start="3"/);
  assert.match(normalized.list, /books-rendered-definition/);
  assert.match(normalized.list, /<li id="first" [^>]*>.*<em>first detail<\/em>/);
  assert.match(normalized.list, /<li id="second">.*<mark>Second detail<\/mark>/);
  assert.equal(normalized.standalone, 'Standalone text');
  assert.deepEqual(normalized.titles, ['Assets', 'Existing', 'Nested']);
  assert.equal(normalized.code, '1. literal code\n2. still code');
  assert.equal(await page.$eval('#external a', node => node.href), 'https://example.invalid/');
  assert.equal(await page.$eval('#velocity details', node => node.open), true);
  assert.equal(await page.$('.onlibry-reading-layout .books-document-frame') !== null, true);
  assert.equal(await page.$('.onlibry-reading-layout header:not(.books-canvas-toolbar)'), null);
  const zoomBefore = await page.$eval('.books-canvas-scroll .books-reading', node => parseFloat(getComputedStyle(node).fontSize));
  await page.click('button[aria-label="Zoom in"]');
  const zoomAfter = await page.$eval('.books-canvas-scroll .books-reading', node => parseFloat(getComputedStyle(node).fontSize));
  assert.ok(zoomAfter > zoomBefore);
  await page.click('button[aria-label="Fit width"]');
  assert.equal(await page.$eval('.books-canvas-scroll', node => node.dataset.fit), 'true');
  await page.click('button[aria-label="Fit width"]');
  await page.$eval('.books-canvas-scroll', node => { node.scrollTop = 0; });
  await capture('reader');
  await page.click('button[aria-label="Study tools"]');
  await page.waitForSelector('#answer-rich strong', { visible: true });
  const complete = 'button::-p-text(Mark topic complete)';
  await page.waitForSelector(complete);
  await page.click(complete);
  await page.waitForSelector('button::-p-text(Mark as incomplete)');
  await page.locator('.books-study-panel button::-p-text(Bookmark topic)').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.books-study-panel button')].some(button => button.textContent.trim() === 'Remove bookmark'));
  await page.click('#velocity button[aria-label="Bookmark question"]');
  await page.waitForSelector('#velocity button[aria-label="Remove question bookmark"][aria-pressed="true"]');
  await page.waitForSelector('.books-question-bookmarks h2');
  assert.match(await page.$eval('.books-question-bookmarks h2', node => node.textContent), /\(1\)/);
  await page.type('.books-question-bookmarks input[type=search]', 'velocity');
  await page.waitForSelector('.books-question-bookmarks a[href="/books/physics/read/mechanics/motion/velocity"]');
  await page.click('.books-question-bookmarks a[href="/books/physics/read/mechanics/motion/velocity"]');
  await page.waitForFunction(() => location.pathname.endsWith('/motion/velocity') && document.querySelector('#velocity details')?.open);
  await page.click('button::-p-text(Close study tools)');
  await page.click('.books-settings summary');
  await page.select('.books-settings select:has(option[value="sepia"])', 'light');
  await page.waitForSelector('.books-preferences[data-theme=light]');
  await page.select('.books-settings select:has(option[value="justify"])', 'justify');
  assert.equal(await page.$eval('.books-reading p', node => getComputedStyle(node).textAlign), 'justify');
  assert.equal(await page.$eval('.books-reading h2', node => getComputedStyle(node).textAlign), 'start');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('onlibry-books-reader')).alignment), 'justify');
  await page.select('.books-settings select:has(option[value="justify"])', 'left');
  await capture('reader-appearance');
  await page.click('.books-settings summary');
  await page.click('button[aria-label="Search this book"]');
  await page.type('input[type=search]', 'elapsed time');
  const match = '[aria-label="Book search results"] a[href="/books/physics/read/mechanics/motion/velocity"]';
  await page.waitForSelector(match);
  await page.click(match);
  await page.waitForFunction(() => location.pathname.endsWith('/motion/velocity'));
  await page.setViewport({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#velocity');
  await page.waitForSelector('.books-preferences[data-theme=light][data-font=smaller][data-family=sans]');
  await page.waitForSelector('#velocity button[aria-label="Remove question bookmark"][aria-pressed="true"]');
  const layout = await page.$eval('.books-shell', node => {
    const overflows = Math.max(0, node.scrollWidth - node.clientWidth);
    return { overflows, viewport: [document.documentElement.clientWidth, document.documentElement.scrollWidth],
      children: overflows ? [...node.querySelectorAll('*')].filter(el => el.scrollWidth - el.clientWidth > 10)
        .slice(0, 20).map(el => [el.tagName, String(el.className), el.clientWidth, el.scrollWidth, getComputedStyle(el).overflowX]) : [] };
  });
  assert.equal(layout.overflows, 0, JSON.stringify(layout));
  await page.click('summary[aria-label="More reader options"]');
  await page.select('select:has(option[value="study"])', 'study');
  assert.equal(await page.$eval('#velocity details', node => node.open), false);
  await capture('self-study');
  await page.click('summary[aria-label="More reader options"]');
  await page.select('.books-reader-more select', 'continuous');
  if (!await page.$('#force')) {
    await page.waitForFunction(() => document.querySelector('#force') ||
      [...document.querySelectorAll('.books-actions button')].some(button => button.textContent.includes('Continue with Forces')));
    if (!await page.$('#force')) {
      const beforeContinue = await page.$eval('.books-canvas-scroll', node => node.scrollTop);
      await page.evaluate(() => [...document.querySelectorAll('.books-actions button')]
        .find(button => button.textContent.includes('Continue with Forces'))?.click());
      await page.waitForFunction(() => document.querySelector('#force') ||
        document.querySelector('.books-actions [role="alert"]'));
      assert.ok(await page.$('#force'), await page.$eval('.books-actions', node => node.innerText));
      const afterContinue = await page.$eval('.books-canvas-scroll', node => node.scrollTop);
      assert.ok(Math.abs(afterContinue - beforeContinue) < 2,
        `appending a topic changed the scroll position (${beforeContinue} -> ${afterContinue})`);
    }
  }
  await page.waitForSelector('#force');
  assert.ok(await page.$('#velocity'));
  assert.ok(await page.$('[data-reader-topic="forces"] h2'));
  const continuousIds = await page.$$eval('[data-reader-topic]', nodes => nodes.map(node => node.dataset.readerTopic));
  assert.deepEqual(continuousIds, ['motion', 'forces']);
  assert.equal(new Set(continuousIds).size, continuousIds.length, 'continuous reader topic IDs must be unique');
  await page.$eval('.books-canvas-scroll', node => { node.scrollTop = 0; });
  await page.waitForSelector('.books-document-frame[data-toolbar-hidden]', { hidden: true });
  await page.click('summary[aria-label="More reader options"]');
  await page.select('.books-reader-more select', 'read');
  await page.waitForSelector('#force', { hidden: true });
  await page.click('.books-reader-bottom a[aria-label="Next topic"]');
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
  await page.locator('button::-p-text(Highlight)').click();
  await page.waitForSelector('#force mark');
  assert.equal(await page.$eval('#force mark', node => node.textContent), 'A push');
  assert.equal(await page.$eval('#force mark', node => node.dataset.highlightColor), 'yellow');
  await page.$eval('#force [data-passage]', origin => {
    const walker = document.createTreeWalker(origin, NodeFilter.SHOW_TEXT);
    const first = walker.nextNode();
    const range = document.createRange();
    range.setStart(first, 0); range.setEnd(first, 6);
    window.getSelection().removeAllRanges(); window.getSelection().addRange(range);
  });
  await page.click('.books-selection-tools button::-p-text(Add note)');
  await page.type('#books-selection-note', 'Remember this definition.');
  await page.click('.books-selection-tools button::-p-text(Save note)');
  await page.click('button[aria-label="Study tools"]');
  await page.waitForSelector('.books-study-panel section[aria-label="Notes"] li:has(a[href$="#force~0"]) textarea');
  assert.equal(await page.$eval('.books-study-panel section[aria-label="Notes"] li:has(a[href$="#force~0"]) textarea', node => node.value), 'Remember this definition.');
  await page.select('.books-study-panel section[aria-label="Highlights"] li:has(a[href$="#force~0"]) select', 'green');
  await page.waitForSelector('#force mark[data-highlight-color="green"]');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#force mark[data-highlight-color="green"]');
  await page.click('button[aria-label="Study tools"]');
  await page.waitForFunction(() => document.querySelector('.books-study-panel section[aria-label="Notes"] li:has(a[href$="#force~0"]) textarea')?.value === 'Remember this definition.');
  await page.goBack();
  await page.waitForSelector('#velocity');
  const htmlResult = await page.evaluate(async content => {
    const url = '/src/booksenginex/html.js';
    const { contentToHtml, htmlToContent } = await import(url);
    const original = contentToHtml(content);
    let unsafeRejected = false;
    try { htmlToContent(original); } catch { unsafeRejected = true; }
    const formatted = content.units[0].topics[0].blocks.find(block => block.id === 'formatted');
    formatted.text = formatted.text.replace(/<img[^>]+unsafe\.png[^>]+>/, '');
    const html = contentToHtml(content);
    let rejected = false;
    try {
      htmlToContent(html.replace('<p>', '<p onclick="alert(1)">'));
    } catch {
      rejected = true;
    }
    return { roundTripped: htmlToContent(html), safeContent: content, rejected, unsafeRejected };
  }, book.content);
  assert.deepEqual(htmlResult.roundTripped, htmlResult.safeContent);
  assert.equal(htmlResult.rejected, true);
  assert.equal(htmlResult.unsafeRejected, true);
  const publishedFixturePath = process.env.ONLIBRY_BOOKS_IMPORT_FIXTURE;
  const publishedBook = publishedFixturePath
    ? JSON.parse((await readFile(publishedFixturePath, 'utf8')).replace(/^\uFEFF/, ''))
      .find(entry => entry.book.slug === 'economics-for-management').book : null;
  const sourceRoundTrip = await page.evaluate(async published => {
    const { bookToSource, bookFromSource, checkedDraft, nodeToSource, nodeFromSource, answerToSource, answerFromSource } =
      await import('/src/booksenginex/authoring.js');
    const { validateContentDiagnostics, applyAllSafeFixes, inspectAndNormalizeHtmlSource } =
      await import('/booksenginex/smart-validator.mjs');
    const { htmlToContent } = await import('/src/booksenginex/html.js');
    const code = { id: 'code', type: 'code', text: 'if (a < b && b > 1) {\r\n  # π & literal &nbsp;\n}\n' };
    const svg = { id: 'svg', type: 'svg', text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">\n  <circle fill="#3A8" cx="2" cy="2" r="1"/>\n  <text>R &amp; D</text>\n</svg>' };
    const math = { id: 'math', type: 'equation', text: String.raw`\frac{α}{2} & β` };
    const table = { id: 'table', type: 'table', text: 'Comparison\n2026', rows: [['A', 'B'], ['x & y', '≤ 20']] };
    const mcq = { id: 'mcq', type: 'mcq', text: 'A or B?', options: ['α', '≤'], correct: 0,
      questionMeta: { number: 'Q2', kind: 'mcq', marks: 2 } };
    const question = { id: 'q1', type: 'question', text: 'Calculate "α".\n  Show work.', answer: 'Line 1\n  Line 2',
      questionMeta: { number: 'Q1', marks: 4, tags: ['A & B'] }, promptBlocks: [code], answerBlocks: [table, svg, math] };
    const answer = { answer: question.answer, answerBlocks: question.answerBlocks };
    const topic = { id: 'topic', title: 'Inputs & outputs', blocks: [question, mcq, { id: 'list', type: 'ordered-list', text: '', items: ['α', 'A & B'] }] };
    const chapter = { id: 'chapter', title: 'Methods', topics: [topic] };
    const draft = { title: 'A & B', slug: 'a-b', metadata: { author: 'A & B' }, content: {
      schemaVersion: 1, bookType: 'question-answer', settings: { theme: 'sepia', paper: 'A4' }, units: [chapter],
    } };
    const ordered = value => Array.isArray(value) ? value.map(ordered) :
      value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value;
    const equivalent = (left, right) => JSON.stringify(ordered(left)) === JSON.stringify(ordered(right));
    const bookJson = value => JSON.stringify(ordered(checkedDraft(value)));
    let imported = bookFromSource(bookToSource(draft, 'json'), 'json', {});
    const html = bookToSource(imported, 'html');
    for (let i = 0; i < 3; i++) imported = bookFromSource(bookToSource(imported, 'html'), 'html', {});
    const scopes = { chapter, topic, question, blocks: topic.blocks };
    const fragments = Object.fromEntries(Object.entries(scopes).map(([scope, value]) => [
      scope, nodeFromSource(nodeToSource(value, scope, 'html'), scope, 'html'),
    ]));
    const answerHtml = answerToSource(answer, 'html');
    const alternateAnswer = answerHtml.replace('<div data-answer-scope="">', "<div\n data-answer-scope = ''>");
    const native = `<div data-type="table" data-block="native"><p/><table>
      <caption>Rates &amp; ratios</caption><thead><tr><th><strong>Year</strong></th><th>Measure</th></tr></thead>
      <tbody><tr><td><em>2026</em></td><td>5&thinsp;±<br>3 &lt; 6</td></tr></tbody></table></div>`;
    const nativeTable = nodeFromSource(native, 'question', 'html');
    const rejected = fn => {
      try { fn(); return null; } catch (error) { return { message: error.message, line: error.line, offset: error.offset, blockId: error.blockId }; }
    };
    const wrongScope = rejected(() => nodeFromSource(nodeToSource(chapter, 'chapter', 'html'), 'question', 'html'));
    const malformed = rejected(() => nodeFromSource(native.replace('</strong>', '</em>'), 'question', 'html'));
    const unsafe = rejected(() => nodeFromSource('<div data-block="unsafe" data-type="html"><p>&lt;script&gt;bad()&lt;/script&gt;</p></div>', 'question', 'html'));
    const invalidCell = native.replace('<em>2026</em>', '<img/>');
    const badCell = rejected(() => nodeFromSource(invalidCell, 'question', 'html'));
    const large = { ...draft, content: { ...draft.content, units: [{ ...chapter, topics: [{ ...topic, blocks:
      Array.from({ length: 85 }, (_, i) => ({ ...code, id: 'large-' + i, text: 'α'.repeat(5970) + '\n  end' })) }] }] } };
    const largeBytes = new TextEncoder().encode(JSON.stringify(large.content)).byteLength;
    const largeRoundTrip = bookJson(large) === bookJson(bookFromSource(bookToSource(large, 'html'), 'html', {}));
    const publishedRoundTrip = !published || (
      bookJson(bookFromSource(bookToSource(published, 'json'), 'json', {})) === bookJson(bookFromSource(bookToSource(published, 'html'), 'html', {})) &&
      equivalent(htmlToContent(bookToSource(published, 'html')), published.content)
    );
    const mixed = `<section data-topic="repair"><h3>Rates</h3>
      <div data-block="one" data-type="paragraph"><p>A <em>formatted</em> line.</p></div>
      <div data-block="two" data-type="paragraph"><p>Another <strong>line</strong>.</p></div></section>`;
    const issue = inspectAndNormalizeHtmlSource(mixed).issues.find(item => item.blockId === 'one');
    const singleRepair = inspectAndNormalizeHtmlSource(mixed, { onlyIssue: issue }).source;
    const allRepair = inspectAndNormalizeHtmlSource(mixed).source;
    const tableDraft = { ...draft.content, units: [{ ...chapter, topics: [{ ...topic, blocks: [{ ...table, rows: [['', 'B'], ['', '20']] }] }] }] };
    const headerIssue = validateContentDiagnostics(tableDraft, { format: 'html' }).issues.find(item => item.code === 'EMPTY_TABLE_HEADER');
    const { value } = applyAllSafeFixes(tableDraft, { onlyIssue: headerIssue, fillEmptyTableHeaders: true });
    return {
      bookEqual: bookJson(draft) === bookJson(imported), htmlEqual: bookToSource(imported, 'html') === html,
      scopesEqual: equivalent(scopes, fragments),
      answerEqual: equivalent(answer, answerFromSource(alternateAnswer, 'html')),
      nativeTable, wrongScope, malformed, unsafe, badCell, badCellOffset: invalidCell.indexOf('<img'),
      largeBytes, largeRoundTrip, publishedRoundTrip,
      singleRepair: singleRepair.includes('&lt;em&gt;') && singleRepair.includes('<strong>line</strong>'),
      allRepair: nodeFromSource(allRepair, 'topic', 'html').blocks.map(block => block.text),
      rows: value.units[0].topics[0].blocks[0].rows,
    };
  }, publishedBook);
  assert.equal(sourceRoundTrip.bookEqual, true);
  assert.equal(sourceRoundTrip.htmlEqual, true);
  assert.equal(sourceRoundTrip.scopesEqual, true);
  assert.equal(sourceRoundTrip.answerEqual, true);
  assert.deepEqual(sourceRoundTrip.nativeTable, { id: 'native', type: 'table', text: 'Rates & ratios', rows: [['Year', 'Measure'], ['2026', '5\u2009±\n3 < 6']] });
  assert.match(sourceRoundTrip.wrongScope?.message, /expects one block.*contains a chapter/);
  assert.match(sourceRoundTrip.malformed?.message, /Malformed BooksEngineX HTML/);
  assert.equal(sourceRoundTrip.malformed.line, 2);
  assert.match(sourceRoundTrip.unsafe?.message, /unsafe markup/);
  assert.equal(sourceRoundTrip.badCell?.blockId, 'native');
  assert.equal(sourceRoundTrip.badCell.offset, sourceRoundTrip.badCellOffset);
  assert.ok(sourceRoundTrip.largeBytes > 990 * 1024 && sourceRoundTrip.largeBytes < 1000 * 1024);
  assert.equal(sourceRoundTrip.largeRoundTrip, true);
  assert.equal(sourceRoundTrip.publishedRoundTrip, true);
  assert.equal(sourceRoundTrip.singleRepair, true);
  assert.deepEqual(sourceRoundTrip.allRepair, ['A <em>formatted</em> line.', 'Another <strong>line</strong>.']);
  assert.deepEqual(sourceRoundTrip.rows, [['—', 'B'], ['', '20']]);
  console.log('Books source round-trips passed for all scopes, ' + sourceRoundTrip.largeBytes + ' content bytes' +
    (publishedBook ? ', and the Economics for Management fixture' : ''));

  const pasted = await page.evaluate(async () => {
    const { bookFromSource, checkedDraft } = await import('/src/booksenginex/authoring.js');
    const html = '<!doctype html><html><head><title>Source title</title></head><body><h1>Motion notes</h1>' +
      '<p onclick="bad()">A <strong>constant</strong> velocity.</p><script>bad()</script><ul><li>Speed</li></ul></body></html>';
    return {
      html: checkedDraft(bookFromSource('```html\n' + html + '\n```', 'html', {})),
      json: checkedDraft(bookFromSource('```json\n{"title":"Motion","units":[]}\n```', 'json', {})),
    };
  });
  assert.equal(pasted.html.title, 'Motion notes');
  assert.equal(pasted.html.slug, 'motion-notes');
  assert.ok(pasted.html.content.units[0].topics[0].blocks.some(block => block.text.includes('<strong>constant</strong>')));
  assert.doesNotMatch(JSON.stringify(pasted.html), /onclick|bad\(\)/);
  assert.equal(pasted.json.content.schemaVersion, 1);
  assert.equal(pasted.json.content.bookType, 'textbook');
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
  await page.goto(origin + '/admin/books', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.books-table-grid tbody a');
  await capture('admin-dashboard');
  await page.click('button[aria-label="Actions for Physics fundamentals"]');
  await page.click('dialog button::-p-text(Delete book)');
  await page.waitForSelector('.books-impact');
  await capture('delete-confirmation');
  assert.equal(await page.$eval('dialog button[type="submit"]', button => button.disabled), true);
  await page.type('dialog input', 'physics');
  assert.equal(await page.$eval('dialog button[type="submit"]', button => button.disabled), false);
  await page.click('dialog button[type="submit"]');
  await page.waitForSelector('dialog[open]', { hidden: true });
  await page.goto(origin + '/admin/books/create', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('button::-p-text(Create draft)');
  await capture('create-book');
  await page.click('button::-p-text(Paste JSON or HTML)');
  await page.$eval('dialog textarea[aria-label="Canonical content JSON"]', input => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', '<h1>Fixture book</h1><p>Imported from ordinary HTML.</p>');
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  await page.waitForSelector('dialog textarea[aria-label="Structured book HTML"]');
  await page.click('dialog button::-p-text(Import content)');
  await page.waitForSelector('dialog[open]', { hidden: true });
  assert.equal(await page.$eval('fieldset input[required]', input => input.value), 'Fixture book');
  await page.click('button::-p-text(Create draft)');
  await page.waitForSelector('.books-author-workspace');
  await capture('visual-editor');
  await page.goto(origin + '/books-admin-fixture.html', { waitUntil: 'domcontentloaded' });
  await page.locator('.books-outline button::-p-text(Motion)').click();
  await capture('chapter-editor');
  await page.click('button::-p-text(Add chapter / unit)');
  await page.type('dialog input[required]', 'Second chapter');
  await page.click('dialog button[type="submit"]');
  await page.waitForSelector('h2::-p-text(Second chapter)');
  await page.click('button::-p-text(Add topic)');
  await page.click('.books-editor-toolbar button::-p-text(Add question)');
  await page.waitForSelector('dialog[open] h2::-p-text(Add question)');
  await capture('add-question');
  await page.type('dialog textarea', 'How does acceleration change?');
  await page.click('dialog button::-p-text(Save & add another)');
  await page.type('dialog textarea', 'Define momentum.');
  await page.click('dialog button[type="submit"]');
  await page.waitForSelector('h3::-p-text(Define momentum.)');
  await page.click('button::-p-text(Edit question)');
  await page.type('dialog textarea', ' Include the unit.');
  await page.click('dialog button[type="submit"]');
  await page.waitForSelector('h3::-p-text(Include the unit.)');
  await page.click('button::-p-text(JSON Editor)');
  await page.waitForSelector('textarea[aria-label="Canonical content JSON"]');
  await capture('json-editor');
  const changeSource = async value => {
    const selector = '.books-source-input textarea';
    await page.$eval(selector, (node, input) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(node, input);
      node.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
  };
  const original = await page.$eval('.books-source-input textarea', node => node.value);
  await changeSource('{');
  await page.click('button::-p-text(Validate)');
  await page.waitForSelector('.books-source-workspace [role="alert"]');
  const originalQuestion = JSON.parse(original);
  await changeSource('```json\n' + JSON.stringify({ ...originalQuestion, id: 'foreign-question', text: 'Define linear momentum.\n  Include the unit.' }) + '\n```');
  await page.click('button::-p-text(Validate)');
  await page.waitForSelector('p[role="status"]::-p-text(Source is valid with 1 warning)');
  await page.click('button::-p-text(Apply Validated Content)');
  await page.click('button::-p-text(HTML Editor)');
  await capture('html-editor');
  const markup = await page.$eval('.books-source-input textarea', node => node.value);
  assert.match(markup, /Define linear momentum\.\n  Include the unit\./);
  await changeSource(markup.replace(/data-block="[^"]+"/, 'data-block="foreign-html-question"')
    .replace('Define linear momentum.', 'What is linear momentum?'));
  await page.click('button::-p-text(Validate)');
  await page.waitForSelector('p[role="status"]::-p-text(Source is valid)');
  await page.click('button::-p-text(Apply changes)');
  await page.click('button::-p-text(JSON Editor)');
  const returnedJson = await page.$eval('.books-source-input textarea', node => JSON.parse(node.value));
  assert.equal(returnedJson.text, 'What is linear momentum?\n  Include the unit.');
  await page.click('button::-p-text(Visual Editor)');
  await page.waitForSelector('h3::-p-text(What is linear momentum?)');
  await page.click('button::-p-text(Answer HTML)');
  await page.waitForSelector('h2::-p-text(Answer source)');
  const answer = await page.$eval('.books-source-input textarea', node => node.value);
  const answerSource = answer.replace('<p data-answer=""></p>', '<p data-answer="">Mass times velocity.</p>')
    .replace(/<\/div>$/, `  <div data-answer-blocks="">
    <div data-block="answer-table" data-type="table"><p/><table><thead><tr><th></th><th>Units</th></tr></thead>
      <tbody><tr><td><strong>1.5</strong></td><td>kg m/s</td></tr></tbody></table></div>
    <div data-block="answer-formatted" data-type="paragraph"><p>Keep <strong>all text</strong>.</p></div>
  </div>
</div>`);
  await changeSource(answerSource);
  await page.click('button::-p-text(Validate)');
  await page.waitForFunction(() => [...document.querySelectorAll('.books-diag-card')]
    .some(card => card.querySelector('strong')?.textContent === 'Use plain text inside <p>'));
  await page.evaluate(() => [...document.querySelectorAll('.books-diag-card')]
    .find(card => card.querySelector('strong')?.textContent === 'Use plain text inside <p>')
    .querySelector('.books-fix-btn').click());
  await page.waitForFunction(() => document.querySelector('.books-source-input textarea').value.includes('&lt;strong&gt;all text'));
  await page.click('button::-p-text(Fix All Safe Issues)');
  await page.waitForFunction(() => document.querySelector('.books-source-input textarea').value.includes('<td>—</td>'));
  await page.click('button::-p-text(Apply changes)');
  await page.click('button::-p-text(Visual Editor)');
  await page.click('.books-editor-toolbar button::-p-text(Import)');
  await capture('import-dialog');
  await page.select('dialog select:has(option[value="spreadsheet"])', 'spreadsheet');
  const fileControl = await page.waitForSelector('section[aria-label="Bulk import"] input[type=file]');
  await fileControl.uploadFile(fileURLToPath(new URL('../public/books-import-sample.xlsx', import.meta.url)));
  await page.waitForSelector('button::-p-text(Review import)');
  await page.click('button::-p-text(Review import)');
  await page.waitForSelector('p::-p-text(1 accepted rows, 0 skipped rows)');
  await page.click('button::-p-text(Append accepted content)');
  await page.waitForSelector('dialog[open]', { hidden: true });

  await page.click('button::-p-text(Save draft)');
  await page.waitForSelector('p::-p-text(Draft saved)');
  assert.equal(adminSave.revision, 1);
  const fixtureBookId = adminSave.id;
  const questions = adminSave.book.content.units[1].topics[0].blocks;
  assert.equal(questions.length, 2);
  assert.equal(questions[1].id, originalQuestion.id);
  assert.equal(questions[1].text, 'What is linear momentum?\n  Include the unit.');
  assert.equal(questions[1].answer, 'Mass times velocity.');
  assert.deepEqual(questions[1].answerBlocks[0].rows, [['—', 'Units'], ['1.5', 'kg m/s']]);
  assert.equal(questions[1].answerBlocks[1].text, 'Keep <strong>all text</strong>.');
  const chapter = adminSave.book.content.units[1];
  await page.click('.books-editor-toolbar button::-p-text(Import)');
  await page.select('dialog select:has(option[value="chapter"])', 'chapter');
  await page.select('dialog select:has(option[value="replace"])', 'replace');
  await changeSource(JSON.stringify({ ...chapter, id: 'foreign-chapter', title: 'Revised chapter',
    topics: chapter.topics.map(topic => ({ ...topic, id: 'foreign-topic' })) }));
  await page.click('dialog button::-p-text(Validate)');
  await page.waitForSelector('dialog p[role="status"]::-p-text(Source is valid)');
  page.once('dialog', dialog => void dialog.accept());
  await page.click('dialog button::-p-text(Import content)');
  await page.waitForSelector('dialog[open]', { hidden: true });
  await page.click('button::-p-text(Save draft)');
  await page.waitForSelector('p::-p-text(Draft saved)');
  assert.equal(adminSave.id, fixtureBookId);
  assert.equal(adminSave.book.content.units[1].id, chapter.id);
  assert.equal(adminSave.book.content.units[1].topics[0].id, chapter.topics[0].id);
  assert.equal(adminSave.book.content.units[1].title, 'Revised chapter');
  const replacementHtml = contentToHtml(adminSave.book.content, {
    id: 'foreign-book', slug: 'foreign-slug', title: 'Revised physics',
  }).replace(`data-unit="${chapter.id}"`, 'data-unit="foreign-unit"')
    .replace(` data-topic="${chapter.topics[0].id}"`, '').replace(` data-block="${originalQuestion.id}"`, '');
  await page.click('.books-editor-toolbar button::-p-text(Import)');
  await page.select('dialog select:has(option[value="spreadsheet"])', 'html');
  await page.select('dialog select:has(option[value="chapter"])', 'book');
  await page.select('dialog select:has(option[value="replace"])', 'replace');
  await changeSource(replacementHtml);
  await page.click('dialog button::-p-text(Validate)');
  await page.waitForSelector('dialog p[role="status"]::-p-text(Source is valid)');
  page.once('dialog', dialog => void dialog.accept());
  await page.click('dialog button::-p-text(Import content)');
  await page.waitForSelector('dialog[open]', { hidden: true });
  await page.click('button::-p-text(Save draft)');
  await page.waitForSelector('p::-p-text(Draft saved)');
  assert.equal(adminSave.book.slug, draft.slug);
  assert.equal(adminSave.book.title, 'Revised physics');
  const revised = adminSave.book.content.units[1];
  assert.deepEqual([revised.id, revised.topics[0].id, revised.topics[0].blocks[1].id],
    [chapter.id, chapter.topics[0].id, originalQuestion.id]);
  await page.click('button::-p-text(Publish saved draft)');
  await page.waitForSelector('p::-p-text(Book published)');
  assert.deepEqual(adminPublish, { id: fixtureBookId, revision: 4 });
  await page.click('.books-editor-toolbar button::-p-text(Settings)');
  await page.click('button::-p-text(Analytics)');
  await page.click('summary::-p-text(Book activity)');
  await page.waitForSelector('.books-stat-label::-p-text(Book opens)');
  assert.equal(await page.$eval('.books-stat-label::-p-text(Book opens)', label => label.nextElementSibling.textContent), '2');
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
  for (const path of ['/books/guest-used/read#chapter', '/viewer/guest-used?preview=true', '/mock-test/guest-mock', '/quiz/guest-quiz']) {
    await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('h1::-p-text(Sign in to continue)');
    await page.click('section:has(h1) a[href="/login"]');
    await page.waitForFunction(() => location.pathname === '/login');
    assert.equal(await page.evaluate(() => history.state.usr.from.pathname), path);
  }
  console.log('Guest login gates and return URLs passed for book, PDF, mock and quiz');
  assert.deepEqual(scriptErrors, []);
  console.log('Books browser fixture passed: catalog, details, reader, reader progress and settings, rich blocks, HTML round-trip, XLSX preview, draft autosave and account sync');
} finally {
  await browser?.close();
  await server.close();
}
