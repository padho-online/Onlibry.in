import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
import { createReaderIndex } from './reader-index.mjs';

process.env.VITE_BOOKS_ENGINE_ENABLED = 'true';
process.env.VITE_FIREBASE_API_KEY ||= 'local-browser-fixture';

// Reproduce the reported healthcare table shape using fixture text.
const paragraph = 'Patient feedback helps teams evaluate access communication and the quality of care. '.repeat(84).trim();
const longUrl = 'https://example.invalid/' + 'registration'.repeat(65) + '?amount=$value$';
const columns = Array.from({ length: 10 }, (_, index) => `Column ${index + 1}`);
const topics = [
  { id: 'layout', title: 'Table layouts', blocks: [
    { id: 'two', type: 'table', text: 'Abbreviations', rows: [['Term', 'Symbol'], ['Velocity', 'm/s']] },
    { id: 'academic', type: 'html', text: `<table><caption>Healthcare service quality</caption>
      <thead><tr><th scope="col">Area</th><th scope="col">Problem</th><th scope="col">Requirements</th></tr></thead>
      <tbody><tr><td>Intangibility</td><td><p>${paragraph}</p><p>Second paragraph.</p></td><td><p>${paragraph}</p></td></tr></tbody></table>` },
    { id: 'complex', type: 'html', text: `<table border="1" style="border-collapse:separate">
      <caption>Merged cells</caption><colgroup><col width="120"><col span="2"></colgroup>
      <thead><tr><th rowspan="2" scope="col">Region</th><th colspan="2" style="background-color:rgb(224, 245, 230);position:fixed">Long heading with multiple meaningful words</th></tr>
      <tr><th>Evidence</th><th>Notes</th></tr></thead><tbody>
      <tr><td rowspan="2" align="right">East</td><td><ol start="3"><li><strong>Step</strong><ul><li><em>Detail</em></li></ul></li></ol></td>
        <td><img src="/responsive-table-fixture.svg" alt="Evidence illustration" width="850" height="100" onerror="alert(1)"></td></tr>
      <tr><td><a href="${longUrl}">${longUrl}</a><p>$x^2$</p></td><td><p>${'Identifier'.repeat(100)}</p><a href="javascript:alert(1)">Unsafe link</a></td></tr>
      </tbody><tfoot><tr><td colspan="3"><table><tbody><tr><td>Nested table</td></tr></tbody></table></td></tr></tfoot></table>
      <img src="/responsive-table-fixture.svg" alt="Outside cell"><script>throw Error('unsafe')</script>` },
    { id: 'many', type: 'table', text: 'Ten columns', rows: [columns, ...Array.from({ length: 45 }, () => columns)] },
  ] },
  { id: 'loaded', title: 'Loaded later', blocks: [
    { id: 'answer', type: 'question', text: 'Read the next table.', answerBlocks: [
      { id: 'dynamic', type: 'html', text: '<table><tr><td>New topic</td><td>Loaded table</td></tr></table>' },
    ] },
  ] },
];
const content = { schemaVersion: 1, bookType: 'textbook', units: [{ id: 'unit', title: 'Tables', topics }] };
const { manifest } = createReaderIndex(content);
const book = {
  id: 'responsive-tables', slug: 'responsive-tables', title: 'Responsive tables', category: 'Study',
  version: 1, reading_access: 'free', content: manifest,
};
const server = await createServer({
  cacheDir: 'node_modules/.vite-responsive-table',
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
const requestedTopics = new Set();
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: process.env.ONLIBRY_MANUAL_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 320, height: 700, hasTouch: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== origin) return request.abort();
    const json = data => request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    if (url.pathname === '/api/books') {
      switch (url.searchParams.get('action')) {
        case 'manifest': return json({ book, capabilities: { adsResolved: true, ads: { allowed: false }, read: { allowed: true } } });
        case 'topic': {
          const id = url.searchParams.get('topic');
          requestedTopics.add(id);
          return json({ topic: topics.find(topic => topic.id === id) });
        }
        case 'module-settings': return json({ revision: 0, settings: {} });
        default: return json({ book });
      }
    }
    if (url.pathname === '/responsive-table-fixture.svg') return request.respond({
      status: 200, contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="850" height="100"><rect width="850" height="100"/></svg>',
    });
    if (url.pathname.startsWith('/api/')) return json({});
    return request.continue();
  });

  const reader = origin + '/books/responsive-tables/read/unit/';
  await page.goto(reader + 'layout', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#academic .books-responsive-table');
  for (const [width, height] of [[320, 700], [360, 800], [375, 812], [390, 844], [430, 932], [768, 1024], [1024, 768], [1440, 900]]) {
    await page.setViewport({ width, height, hasTouch: true });
    await page.waitForSelector('#academic .books-responsive-table');
    const sizes = await page.evaluate(async () => {
      await document.fonts.ready;
      const scrollRange = element => element.scrollWidth - element.clientWidth;
      const element = id => document.querySelector(`#${id}.books-responsive-table, #${id} .books-responsive-table`);
      const academic = element('academic');
      const [label, problem, requirements] = academic.querySelector('tbody tr').cells;
      const text = document.createRange();
      text.selectNodeContents(label);
      const canvas = document.querySelector('.books-canvas-scroll');
      return {
        document: scrollRange(document.documentElement), canvas: scrollRange(canvas),
        academic: scrollRange(academic), complex: scrollRange(element('complex')),
        two: scrollRange(element('two')), many: scrollRange(element('many')),
        labelLines: text.getClientRects().length,
        columnWidths: [label, problem, requirements].map(cell => Math.round(cell.getBoundingClientRect().width)),
        paragraphHeight: problem.querySelector('p').getBoundingClientRect().height,
        wrap: getComputedStyle(problem.querySelector('p')).whiteSpace,
      };
    });
    assert.ok(sizes.document <= 1 && sizes.canvas <= 1, `Reader overflow at ${width}: ${JSON.stringify(sizes)}`);
    assert.ok(sizes.two <= 1 && sizes.many > 1, `Short or wide table at ${width}: ${JSON.stringify(sizes)}`);
    if (width < 768) assert.ok(sizes.academic > 1 && sizes.complex > 1, `Mobile tables must scroll at ${width}`);
    if (width === 1440) assert.ok(sizes.academic <= 1, `Desktop healthcare table should fit: ${JSON.stringify(sizes)}`);
    assert.equal(sizes.labelLines, 1);
    assert.ok(sizes.columnWidths[0] < sizes.columnWidths[1] && sizes.columnWidths[0] < sizes.columnWidths[2]);
    assert.ok(sizes.columnWidths.every(column => column < 540) && sizes.paragraphHeight > 200 && sizes.wrap === 'normal');
    console.log(`${width}×${height}`, sizes);
  }

  await page.$eval('#complex', (element, expectedUrl) => {
    const assert = (condition, message) => { if (!condition) throw new Error(message); };
    const scroll = element.querySelector('.books-responsive-table');
    assert(element.querySelectorAll('.books-responsive-table').length === 1, 'Duplicate or nested scrollbar');
    assert(scroll.querySelector('[rowspan="2"]') && scroll.querySelector('[colspan="2"]'), 'Merged cells');
    assert(scroll.querySelector('col').getAttribute('width') === '120', 'Declared column width');
    assert(scroll.querySelector('ol[start="3"] li ul em') && scroll.querySelector('strong'), 'List and emphasis');
    assert(scroll.querySelector('a').getAttribute('href') === expectedUrl && scroll.querySelectorAll('a').length === 1, 'Safe links');
    assert(scroll.querySelector('.katex'), 'Inline math');
    assert(scroll.querySelector('img[width="850"]') && element.querySelectorAll('img').length === 1, 'Safe image');
    assert(!scroll.querySelector('[onerror]') && !element.querySelector('script'), 'Executable markup removed');
    const spanning = scroll.querySelector('[colspan="2"]');
    assert(getComputedStyle(spanning).backgroundColor === 'rgb(224, 245, 230)' && !spanning.style.position, 'Safe presentation rules');
    assert(getComputedStyle(scroll.querySelector('[align="right"]')).textAlign.endsWith('right'), 'Cell alignment');
    const longWord = [...scroll.querySelectorAll('p')].find(node => node.textContent.startsWith('Identifier'));
    assert(getComputedStyle(longWord).overflowWrap === 'anywhere' && longWord.scrollWidth <= longWord.clientWidth + 1, 'Long word wraps');
  }, longUrl);

  await page.setViewport({ width: 390, height: 844, hasTouch: true });
  await page.goto(reader + 'layout', { waitUntil: 'domcontentloaded' });
  const tableSelector = '#academic .books-responsive-table';
  await page.waitForSelector(tableSelector);
  const focus = await page.$eval(tableSelector, element => {
    element.focus({ preventScroll: true });
    return { focused: document.activeElement === element, tabIndex: element.tabIndex };
  });
  assert.deepEqual(focus, { focused: true, tabIndex: 0 });
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(selector => document.querySelector(selector)?.scrollLeft > 0, { timeout: 5000 }, tableSelector);
  await page.$eval(tableSelector, element => {
    element.scrollLeft = 0;
    element.scrollIntoView({ block: 'start' });
  });
  const point = await page.$eval(tableSelector, element => {
    const bounds = element.getBoundingClientRect();
    const x = Math.floor(bounds.right - 25);
    const y = Math.floor(Math.max(bounds.top + 60, innerHeight / 2));
    return { x, y, hit: element.contains(document.elementFromPoint(x, y)) };
  });
  assert.ok(point.hit);
  await page.touchscreen.touchStart(point.x, point.y);
  await page.touchscreen.touchMove(point.x - 80, point.y);
  await page.touchscreen.touchMove(point.x - 185, point.y);
  await page.touchscreen.touchEnd();
  await page.waitForFunction(() => document.querySelector('#academic .books-responsive-table')?.scrollLeft > 0, { timeout: 5000 });
  const verticalPoint = await page.$eval(tableSelector, element => {
    const bounds = element.getBoundingClientRect();
    const x = Math.floor((bounds.left + bounds.right) / 2);
    const y = Math.floor(innerHeight / 2);
    return { x, y, hit: element.contains(document.elementFromPoint(x, y)) };
  });
  assert.ok(verticalPoint.hit);
  const scrollTop = await page.$eval('.books-canvas-scroll', canvas => canvas.scrollTop);
  await page.touchscreen.touchStart(verticalPoint.x, verticalPoint.y);
  await page.touchscreen.touchMove(verticalPoint.x, verticalPoint.y - 65);
  await page.touchscreen.touchMove(verticalPoint.x, verticalPoint.y - 145);
  await page.touchscreen.touchEnd();
  await page.waitForFunction(previous => document.querySelector('.books-canvas-scroll')?.scrollTop > previous + 10, { timeout: 5000 }, scrollTop);

  await page.$eval('#complex img', image => image.scrollIntoView({ block: 'center', inline: 'nearest' }));
  await page.waitForFunction(() => document.querySelector('#complex img')?.naturalWidth === 850);
  assert.ok(await page.$eval('#complex img', image => image.offsetWidth <= image.closest('td').clientWidth));

  await page.goto(reader + 'loaded', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#dynamic .books-responsive-table');
  assert.ok(requestedTopics.has('loaded'));
  assert.deepEqual(errors, []);
  console.log('ResponsiveTableX reader regression passed.');
} finally {
  await browser?.close();
  await server.close();
}
