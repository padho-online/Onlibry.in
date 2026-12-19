import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';
import { createReaderIndex, searchBookIndex } from './reader-index.mjs';
import { DEFAULT_CONFIG } from '../src/adsmanagerx/config.js';

process.env.VITE_BOOKS_ENGINE_ENABLED = 'true';
const browserPath = process.env.ONLIBRY_MANUAL_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const fixtureDir = process.env.ONLIBRY_ECONOMICS_DIR || '';
const investmentPath = process.env.ONLIBRY_INVESTMENT_FILE || '';

function syntheticContent(topicCount, questionsPerTopic, extraQuestions, prefix = 'syn') {
  const unitCount = 5;
  const topicCounts = Array.from({ length: unitCount }, (_, index) =>
    Math.floor(topicCount / unitCount) + (index < topicCount % unitCount ? 1 : 0));
  const units = [];
  let topicIndex = 0;
  let questionCount = 0;
  for (let unitIndex = 0; unitIndex < unitCount; unitIndex++) {
    const topics = [];
    for (let t = 0; t < topicCounts[unitIndex]; t++, topicIndex++) {
      const blocks = [
        { id: `${prefix}-${topicIndex}-intro`, type: 'paragraph',
          text: `Topic ${topicIndex + 1} introduces the main concepts and definitions used in this unit. ` +
            `Read each section carefully before continuing to the next topic. This paragraph adds enough vertical content to make the reader scroll.` },
        { id: `${prefix}-${topicIndex}-rich`, type: 'html',
          text: `<p data-type="subheading">Key idea ${topicIndex + 1}</p>` +
            `<p>A <strong>structured</strong> explanation with <em>emphasis</em> and a short list of ideas.</p>` +
            `<ul><li>First consideration for topic ${topicIndex + 1}.</li><li>Second consideration with a little more detail.</li></ul>` },
        { id: `${prefix}-${topicIndex}-table`, type: 'table', text: `Comparison table ${topicIndex + 1}`,
          rows: [['Term', 'Meaning', 'Example'], ['Alpha', `First concept in topic ${topicIndex + 1}`, 'A'],
            ['Beta', 'Second concept with a longer explanation that wraps in narrow layout.', 'B']] },
      ];
      if (topicIndex % 4 === 0) blocks.push({ id: `${prefix}-${topicIndex}-equation`, type: 'equation',
        text: String.raw`\text{Value}_{${topicIndex}} = \frac{a + b}{c}` });
      if (topicIndex % 6 === 0) blocks.push({ id: `${prefix}-${topicIndex}-svg`, type: 'svg',
        text: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect x="4" y="4" width="312" height="172" fill="#edf5f0" stroke="#24664e" stroke-width="2"/><line x1="30" y1="140" x2="290" y2="40" stroke="#24664e" stroke-width="3"/><text x="30" y="30" font-size="16">Figure ${topicIndex + 1}</text></svg>` });
      const count = questionsPerTopic + (topicIndex < extraQuestions ? 1 : 0);
      for (let q = 0; q < count; q++) {
        const mcq = q % 4 === 3;
        const block = { id: `${prefix}-${topicIndex}-q${q}`, type: mcq ? 'mcq' : 'question',
          text: mcq ? `Which option best describes concept ${topicIndex + 1}.${q}?` :
            `Explain concept ${topicIndex + 1}.${q} and give one example.`,
          answer: mcq ? 'The first option matches the definition.' :
            `Concept ${topicIndex + 1}.${q} is explained by its definition, scope and a practical example in management.`,
          answerBlocks: q % 2 === 0 ? [{ id: `${prefix}-${topicIndex}-q${q}-note`, type: 'rich-text',
            text: `<p><strong>Explanation ${topicIndex + 1}.${q}</strong> — review the key terms and their application.</p>` }] : undefined };
        if (mcq) { block.options = ['First option', 'Second option', 'Third option']; block.correct = 0; }
        blocks.push(block);
        questionCount++;
      }
      topics.push({ id: `${prefix}-unit-${unitIndex + 1}-topic-${t}`, title: `Topic ${topicIndex + 1}: Core concepts and worked examples`, blocks });
    }
    units.push({ id: `${prefix}-unit-${unitIndex + 1}`, title: `Unit ${unitIndex + 1}: Foundations`, topics });
  }
  assert.equal(questionCount, topicCount * questionsPerTopic + extraQuestions);
  return { schemaVersion: 1, bookType: 'textbook', settings: { allowAds: false }, units };
}

function dynamicContent() {
  const paragraph = (id, text) => ({ id, type: 'paragraph', text });
  return {
    schemaVersion: 1, bookType: 'textbook', settings: { allowAds: false },
    units: [{ id: 'dynamic-unit', title: 'Dynamic layout unit', topics: [
      { id: 'dynamic-before', title: 'Before the image', blocks: [
        paragraph('dyn-before-1', 'The first topic sits before the large figure and gives context for the delayed image test.'),
        paragraph('dyn-before-2', 'Additional text ensures the topic has a meaningful height before prepending.'),
        paragraph('dyn-before-3', 'More text keeps the layout stable while the reader scrolls through the page.'),
      ] },
      { id: 'dynamic-image', title: 'Topic with delayed image', blocks: [
        paragraph('dyn-img-p1', 'This topic contains a managed image whose response is deliberately delayed.'),
        { id: 'dyn-img', type: 'managed-image', text: 'Delayed large figure', assetId: 'b'.repeat(64),
          caption: 'Delayed figure caption', size: 'medium' },
        paragraph('dyn-img-p2', 'This paragraph appears below the image and is used to check that the layout remains stable.'),
        paragraph('dyn-img-p3', 'The figure grows after the image finishes loading from the media endpoint.'),
        { id: 'dyn-table', type: 'table', text: 'Dynamic height comparison',
          rows: [['Component', 'Height source', 'Expected behavior'], ['Math', 'KaTeX layout', 'Keep anchor stable'],
            ['Diagram', 'Measured SVG', 'Keep anchor stable'], ['Image', 'Network response', 'Keep anchor stable']] },
        { id: 'dyn-eq', type: 'equation', text: String.raw`E = mc^2` },
        { id: 'dyn-svg', type: 'svg', text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160"><rect x="4" y="4" width="232" height="152" fill="#edf5f0" stroke="#24664e" stroke-width="2"/><circle cx="120" cy="80" r="40" fill="none" stroke="#24664e" stroke-width="2"/></svg>' },
      ] },
      { id: 'dynamic-after', title: 'After the image', blocks: [
        paragraph('dyn-after-1', 'This topic is opened first so the previous topic with the delayed image is prepended. Its heading should stay at the same viewport position while the image above loads.'),
        paragraph('dyn-after-2', 'A taller topic keeps the reader away from the end of the page so automatic loading does not fire before the explicit test action. It also gives enough vertical space to detect any unwanted jump.'),
        ...Array.from({ length: 18 }, (_, index) => paragraph('dyn-after-flow-' + index,
          `Reading paragraph ${index + 1} adds realistic vertical height to the current topic. It contains enough words to wrap onto several lines in a standard reading width and repeated sentences confirm that the visible anchor must remain steady. ` +
          'The continuous reader should preserve the exact reading position when earlier content changes height above the viewport. Without a stable anchor the text would jump while the reader is studying it.')),
        { id: 'dyn-after-q', type: 'question', text: 'Why should content above the viewport not move the reader?',
          answer: 'Scroll anchoring keeps the visible reading position stable.' },
      ] },
      { id: 'dynamic-final', title: 'Final topic', blocks: [
        paragraph('dyn-final-1', 'The final topic confirms forward continuation still works in the dynamic book.'),
        paragraph('dyn-final-2', 'Additional paragraph for reading height.'),
      ] },
    ] }],
  };
}

function flattenTopics(content) {
  return content.units.flatMap(unit => unit.topics.map(topic => ({ unit, topic })));
}

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await server.listen();
const origin = new URL(server.resolvedUrls.local[0]).origin;
const fixtures = new Map();
const catalog = [];
let browser;
const openPages = [];

function registerFixture({ id, slug, title, category, description, metadata, content }) {
  const indexed = createReaderIndex(content);
  const entry = { id, slug, title, category: category || 'Management',
    description: description || 'A large fixture book for continuous-reader verification.',
    version: 1, reading_access: 'free', metadata: metadata || { author: 'Fixture Author' } };
  const fixture = { id, slug, title, category: entry.category, entry, content, manifest: indexed.manifest, search: indexed.search };
  fixtures.set(slug, fixture);
  const summary = { units: content.units.length, topics: flattenTopics(content).length,
    questions: flattenTopics(content).reduce((sum, { topic }) =>
      sum + topic.blocks.filter(block => ['question', 'mcq'].includes(block.type)).length, 0) };
  catalog.push({ ...entry, ...summary, status: 'published', revision: 1 });
  return Object.assign(fixture, summary);
}

function routeFor(fixture, { unit, topic }) {
  return origin + '/books/' + fixture.slug + '/read/' + unit.id + '/' + topic.id;
}

function attachRequestHandler(page, session) {
  page.on('request', request => {
    handleRequest(request, session).catch(() => {});
  });
}

async function handleRequest(request, session) {
  const url = new URL(request.url());
  if (url.origin !== origin) return request.abort();
  const json = (status, data) => request.respond({ status, contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(data) });
  if (url.pathname === '/api/books') {
    const action = url.searchParams.get('action');
    const slug = url.searchParams.get('slug');
    const fixture = fixtures.get(slug);
    if (action === 'topic') {
      const unitId = url.searchParams.get('unit');
      const topicId = url.searchParams.get('topic');
      session.topicCalls.push({ slug, unit: unitId, topic: topicId });
      if (session.topicDelay) await sleep(session.topicDelay);
      const topic = fixture?.content.units.find(unit => unit.id === unitId)?.topics.find(item => item.id === topicId);
      return json(topic ? 200 : 404, topic ? { topic } : { error: 'Topic not found' });
    }
    if (action === 'manifest') {
      if (!fixture) return json(404, { error: 'Book not found' });
      return json(200, {
        book: { ...fixture.entry, content: fixture.manifest },
        capabilities: { adsResolved: true, ads: { allowed: false }, read: { allowed: true } },
      });
    }
    if (action === 'search') {
      const q = url.searchParams.get('q') || '';
      session.searchCalls.push({ slug, q });
      return json(200, { results: fixture ? searchBookIndex(fixture.search, q) : [] });
    }
    if (action === 'media-public' || action === 'cover-public') {
      session.mediaCalls = (session.mediaCalls || 0) + 1;
      if (session.mediaGate) await session.mediaGate;
      if (session.mediaDelay) await sleep(session.mediaDelay);
      const svg = action === 'cover-public'
        ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 320"><rect width="240" height="320" fill="#164c3e"/></svg>'
        : '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><rect width="800" height="600" fill="#edf5f0"/><rect x="40" y="40" width="720" height="520" fill="none" stroke="#24664e" stroke-width="8"/><text x="80" y="300" font-size="64" fill="#164c3e">Delayed figure</text></svg>';
      return request.respond({ status: 200, contentType: 'image/svg+xml', headers: { 'cache-control': 'no-store' }, body: svg });
    }
    if (action === 'module-settings') return json(200, { revision: 0, settings: {} });
    if (action === 'catalog' || action === 'list') return json(200, { books: catalog });
    if (action === 'collections') return json(200, { collections: [] });
    if (action === 'analytics') return json(200, { days: 30, totals: {} });
    if (action === 'my-books') return json(200, { books: [] });
    return json(503, {});
  }
  if (url.pathname === '/api/adsmanagerx') return json(200, { ...DEFAULT_CONFIG, enabled: false });
  if (url.pathname.startsWith('/api/')) return json(503, {});
  return request.continue();
}

async function newReaderPage(viewport = { width: 1440, height: 900 }, options = {}) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.setDefaultNavigationTimeout(30000);
  await page.setViewport(viewport);
  const session = { topicCalls: [], searchCalls: [], topicDelay: 0, mediaDelay: 0 };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setRequestInterception(true);
  attachRequestHandler(page, session);
  openPages.push({ page, context, errors });
  if (options.navigate !== false) await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  return { page, session, errors };
}

async function readState(page) {
  return page.evaluate(() => {
    const scroll = document.querySelector('.books-canvas-scroll');
    const rect = scroll?.getBoundingClientRect();
    const nodes = [...document.querySelectorAll('[data-reader-topic]')];
    return {
      ids: nodes.map(node => node.dataset.readerTopic),
      scrollTop: scroll?.scrollTop ?? 0,
      scrollHeight: scroll?.scrollHeight ?? 0,
      clientHeight: scroll?.clientHeight ?? 0,
      position: document.querySelector('.books-reader-position')?.textContent ?? '',
      alerts: [...document.querySelectorAll('[role="alert"]')].map(node => node.textContent.trim()).filter(Boolean),
      rectTop: rect?.top ?? 0,
    };
  });
}

function assertNoAlerts(state, context = '') {
  assert.deepEqual(state.alerts, [], (context ? context + ': ' : '') + 'reader alerts: ' + state.alerts.join(' | '));
}

function assertOrderedSubset(ids, allIds, context = '') {
  assert.equal(new Set(ids).size, ids.length, (context ? context + ': ' : '') + 'duplicate topic IDs rendered: ' + ids.join(', '));
  let previous = -1;
  for (const id of ids) {
    const index = allIds.indexOf(id);
    assert.ok(index >= 0, (context ? context + ': ' : '') + 'unknown topic ID rendered: ' + id);
    assert.ok(index > previous, (context ? context + ': ' : '') + 'topic IDs are out of book order: ' + ids.join(', '));
    previous = index;
  }
}

function assertFullOrder(ids, allIds, context = '') {
  assert.deepEqual(ids, allIds, (context ? context + ': ' : '') + 'full traversal mismatch');
  assert.equal(new Set(ids).size, ids.length, context + ': duplicate topic IDs');
}

async function waitFor(page, selector, timeout = 15000) {
  await page.waitForSelector(selector, { timeout });
}

async function waitForTopic(page, topicId, timeout = 15000) {
  await page.waitForSelector(`[data-reader-topic="${topicId}"]`, { timeout });
}

async function waitIdsLonger(page, count, timeout = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const state = await readState(page);
    if (state.ids.length > count) return state;
    assertNoAlerts(state, 'waiting for topic');
    await sleep(20);
  }
  return null;
}

async function waitFrames(page, frames = 2) {
  await page.evaluate(count => new Promise(resolve => {
    let remaining = count;
    const step = () => (--remaining <= 0 ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  }), frames);
}

async function anchorOf(page, id) {
  return page.evaluate(topicId => {
    const scroll = document.querySelector('.books-canvas-scroll');
    const node = document.querySelector(`[data-reader-topic="${CSS.escape(topicId)}"]`);
    return { top: scroll && node ? node.getBoundingClientRect().top - scroll.getBoundingClientRect().top : null,
      scrollTop: scroll?.scrollTop ?? 0 };
  }, id);
}

async function triggerAppend(page, timeout = 9000) {
  const before = await readState(page);
  assertNoAlerts(before, 'before append');
  const trigger = await page.evaluate(() => {
    const scroll = document.querySelector('.books-canvas-scroll');
    scroll.scrollTop = scroll.scrollHeight;
    const scrollRect = scroll.getBoundingClientRect();
    const node = [...document.querySelectorAll('[data-reader-topic]')]
      .find(item => item.getBoundingClientRect().bottom > scrollRect.top + 1);
    const anchor = node ? { id: node.dataset.readerTopic, top: node.getBoundingClientRect().top - scrollRect.top } : null;
    scroll.dispatchEvent(new Event('scroll'));
    return { anchor, scrollTop: scroll.scrollTop };
  });
  const after = await waitIdsLonger(page, before.ids.length, timeout);
  assert.ok(after, 'forward continuation did not load a topic. IDs=' + before.ids.length);
  assertNoAlerts(after, 'after append');
  const anchorAfter = trigger.anchor ? await anchorOf(page, trigger.anchor.id) : null;
  if (trigger.anchor && anchorAfter?.top != null) {
    assert.ok(Math.abs(anchorAfter.top - trigger.anchor.top) <= 2,
      `appending moved the viewport anchor (${trigger.anchor.id}: ${trigger.anchor.top} -> ${anchorAfter.top})`);
  }
  assert.ok(Math.abs(after.scrollTop - trigger.scrollTop) <= 1,
    `appending changed scrollTop (${trigger.scrollTop} -> ${after.scrollTop})`);
  return after;
}

async function triggerPrepend(page, timeout = 9000) {
  const before = await readState(page);
  assertNoAlerts(before, 'before prepend');
  const trigger = await page.evaluate(() => {
    const scroll = document.querySelector('.books-canvas-scroll');
    scroll.scrollTop = 0;
    const scrollRect = scroll.getBoundingClientRect();
    const node = [...document.querySelectorAll('[data-reader-topic]')]
      .find(item => item.getBoundingClientRect().bottom > scrollRect.top + 1);
    const anchor = node ? { id: node.dataset.readerTopic, top: node.getBoundingClientRect().top - scrollRect.top } : null;
    scroll.dispatchEvent(new Event('scroll'));
    return { anchor, scrollTop: scroll.scrollTop };
  });
  const after = await waitIdsLonger(page, before.ids.length, timeout);
  assert.ok(after, 'previous topic did not load. IDs=' + before.ids.length);
  assertNoAlerts(after, 'after prepend');
  await waitFrames(page, 2);
  const anchorAfter = trigger.anchor ? await anchorOf(page, trigger.anchor.id) : null;
  if (trigger.anchor && anchorAfter?.top != null) {
    assert.ok(Math.abs(anchorAfter.top - trigger.anchor.top) <= 2,
      `prepending moved the viewport anchor (${trigger.anchor.id}: ${trigger.anchor.top} -> ${anchorAfter.top})`);
  }
  return after;
}

async function traverseForward(page, fixture, step = 900) {
  const topics = flattenTopics(fixture.content);
  const allIds = topics.map(({ topic }) => topic.id);
  await page.goto(routeFor(fixture, topics[0]), { waitUntil: 'domcontentloaded' });
  await waitForTopic(page, allIds[0]);
  await waitFrames(page, 2);
  let state = await readState(page);
  assertOrderedSubset(state.ids, allIds, 'forward initial');
  let iterations = 0;
  while (state.ids.length < allIds.length) {
    if (++iterations > allIds.length * 40) throw new Error('Forward traversal did not converge');
    assertNoAlerts(state, 'forward');
    assertOrderedSubset(state.ids, allIds, 'forward');
    const remaining = state.scrollHeight - state.scrollTop - state.clientHeight;
    if (remaining > step + 320) {
      await page.evaluate(amount => {
        const scroll = document.querySelector('.books-canvas-scroll');
        scroll.scrollTop = Math.min(scroll.scrollHeight - scroll.clientHeight, scroll.scrollTop + amount);
      }, step);
      await sleep(12);
      state = await readState(page);
      continue;
    }
    state = await triggerAppend(page);
    assertOrderedSubset(state.ids, allIds, 'forward after append');
    assert.deepEqual(state.ids.slice(0, state.ids.length), allIds.slice(0, state.ids.length),
      'forward rendered topics must be a canonical prefix');
    await waitFrames(page, 1);
  }
  await page.evaluate(() => {
    const scroll = document.querySelector('.books-canvas-scroll');
    scroll.scrollTop = scroll.scrollHeight;
    scroll.dispatchEvent(new Event('scroll'));
  });
  await waitFrames(page, 2);
  state = await readState(page);
  assertFullOrder(state.ids, allIds, 'forward complete');
  assertNoAlerts(state, 'forward complete');
  return state;
}

async function traverseReverse(page, fixture, session, step = 900, { initialDelay = 140, reverseDelay = 80 } = {}) {
  const topics = flattenTopics(fixture.content);
  const allIds = topics.map(({ topic }) => topic.id);
  const lastTopic = topics.at(-1).topic;
  session.topicDelay = initialDelay;
  await page.goto(routeFor(fixture, topics.at(-1)), { waitUntil: 'domcontentloaded' });
  await waitForTopic(page, lastTopic.id);
  const initial = await anchorOf(page, lastTopic.id);
  assert.ok(initial.top != null, 'last topic did not render');
  // The reader automatically prepends the previous topic when opened at the top.
  const firstGrowth = await waitIdsLonger(page, 1, 9000);
  assert.ok(firstGrowth, 'initial previous topic did not load');
  assertNoAlerts(firstGrowth, 'reverse initial prepend');
  await waitFrames(page, 2);
  const initialAfter = await anchorOf(page, lastTopic.id);
  assert.ok(Math.abs(initialAfter.top - initial.top) <= 2,
    `initial auto-prepend moved the opened topic (${initial.top} -> ${initialAfter.top})`);
  assertOrderedSubset(firstGrowth.ids, allIds, 'reverse initial');
  assert.deepEqual(firstGrowth.ids, allIds.slice(-firstGrowth.ids.length), 'reverse initial topics must be a canonical suffix');
  session.topicDelay = reverseDelay;
  let state = await readState(page);
  let iterations = 0;
  while (state.ids.length < allIds.length) {
    if (++iterations > allIds.length * 50) throw new Error('Reverse traversal did not converge at ' + state.ids.length + ' topics');
    assertNoAlerts(state, 'reverse');
    assertOrderedSubset(state.ids, allIds, 'reverse');
    const result = await page.evaluate(amount => {
      const scroll = document.querySelector('.books-canvas-scroll');
      const previousTop = scroll.scrollTop;
      scroll.scrollTop = Math.max(0, previousTop - amount);
      const scrollRect = scroll.getBoundingClientRect();
      const node = [...document.querySelectorAll('[data-reader-topic]')]
        .find(item => item.getBoundingClientRect().bottom > scrollRect.top + 1);
      return { scrollTop: scroll.scrollTop, anchor: node ? { id: node.dataset.readerTopic, top: node.getBoundingClientRect().top - scrollRect.top } : null };
    }, step);
    await sleep(12);
    state = await readState(page);
    assertOrderedSubset(state.ids, allIds, 'reverse scrolling');
    if (result.scrollTop < 180 && state.ids.length < allIds.length) {
      const beforeCount = state.ids.length;
      const growth = await waitIdsLonger(page, beforeCount, 9000);
      assert.ok(growth, 'reverse continuation did not load at scrollTop ' + result.scrollTop + ' with ' + beforeCount + ' topics');
      assertNoAlerts(growth, 'reverse prepend');
      await waitFrames(page, 2);
      const anchorAfter = result.anchor ? await anchorOf(page, result.anchor.id) : null;
      if (result.anchor && anchorAfter?.top != null) {
        assert.ok(Math.abs(anchorAfter.top - result.anchor.top) <= 2,
          `reverse prepend moved the viewport anchor (${result.anchor.id}: ${result.anchor.top} -> ${anchorAfter.top}); loaded ${beforeCount} -> ${growth.ids.length}`);
      }
      assertOrderedSubset(growth.ids, allIds, 'reverse after prepend');
      assert.deepEqual(growth.ids, allIds.slice(-growth.ids.length), 'reverse topics must be a canonical suffix');
      state = growth;
    }
  }
  await page.evaluate(() => {
    const scroll = document.querySelector('.books-canvas-scroll');
    scroll.scrollTop = 0;
    scroll.dispatchEvent(new Event('scroll'));
  });
  await waitFrames(page, 2);
  state = await readState(page);
  assertFullOrder(state.ids, allIds, 'reverse complete');
  assertNoAlerts(state, 'reverse complete');
  return state;
}

async function parseSourceFixtures(page, sources) {
  return page.evaluate(rawSources => {
    function parseBlock(node) {
      const type = node.getAttribute('data-type');
      const block = { id: node.getAttribute('data-block'), type };
      const children = [...node.children];
      const body = children.shift();
      block.text = (body?.textContent ?? '').trim();
      if (node.hasAttribute('data-question')) block.questionMeta = JSON.parse(node.getAttribute('data-question'));
      if (type === 'managed-image') {
        for (const field of ['assetId', 'caption', 'alignment', 'size']) {
          if (children[0]?.getAttribute('data-media') === field) block[field] = children.shift().textContent.trim();
        }
      }
      if (['external-link', 'internal-link', 'image', 'video', 'audio'].includes(type)) {
        const urlNode = children.shift();
        block.url = (urlNode?.textContent || node.getAttribute('data-url') || '').trim();
      }
      if (['ordered-list', 'unordered-list', 'checklist'].includes(type)) {
        const list = children.shift();
        block.items = list ? [...list.querySelectorAll(':scope > li')].map(item => item.textContent.trim()) : [];
      }
      if (type === 'table') {
        const table = children.shift();
        if (table) {
          const caption = table.querySelector(':scope > caption');
          if (caption) block.text = block.text ? block.text + '\n' + caption.textContent.trim() : caption.textContent.trim();
          block.rows = [...table.querySelectorAll('tr')].map(row =>
            [...row.querySelectorAll(':scope > th, :scope > td')].map(cell => cell.textContent.trim()));
        } else block.rows = [];
      }
      if (type === 'mcq') {
        const choices = children.shift();
        if (choices) {
          const correct = choices.getAttribute('data-correct');
          block.correct = correct == null ? 0 : Number(correct);
          block.options = [...choices.querySelectorAll(':scope > li')].map(item => item.textContent.trim());
        }
      }
      if (type === 'question' || type === 'mcq') {
        if (children[0]?.hasAttribute('data-answer')) block.answer = children.shift().textContent.trim();
        if (children[0]?.hasAttribute('data-prompt-blocks')) block.promptBlocks = [...children.shift().children].map(parseBlock);
        if (children[0]?.hasAttribute('data-answer-blocks')) block.answerBlocks = [...children.shift().children].map(parseBlock);
      }
      return block;
    }
    const parser = new DOMParser();
    return rawSources.map(source => {
      const cleaned = source.replace(/^\uFEFF?\s*<\?xml[^>]*\?>\s*/i, '');
      const doc = parser.parseFromString(cleaned, 'text/html');
      const article = doc.querySelector('article');
      const unitElements = article
        ? [...article.querySelectorAll(':scope > section[data-unit]')]
        : [...doc.querySelectorAll('section[data-unit]')];
      const parseUnit = unit => ({
        id: unit.getAttribute('data-unit'),
        title: unit.querySelector(':scope > h2')?.textContent.trim() || '',
        topics: [...unit.querySelectorAll(':scope > section[data-topic]')].map(topic => ({
          id: topic.getAttribute('data-topic'),
          title: topic.querySelector(':scope > h3')?.textContent.trim() || '',
          blocks: [...topic.children].filter(child => child.matches('div[data-block]')).map(parseBlock),
        })),
      });
      let book = null;
      let settings = null;
      try { book = article?.getAttribute('data-book') ? JSON.parse(article.getAttribute('data-book')) : null; } catch { book = null; }
      try { settings = article?.getAttribute('data-settings') ? JSON.parse(article.getAttribute('data-settings')) : null; } catch { settings = null; }
      return { units: unitElements.map(parseUnit), book, settings };
    });
  }, sources);
}

async function buildRealFixtures(page) {
  const economicsSources = [];
  for (let unitNumber = 1; unitNumber <= 5; unitNumber++) {
    economicsSources.push(await readFile(join(fixtureDir, `economics-for-management-unit-${unitNumber}.html`), 'utf8'));
  }
  const investmentSource = investmentPath ? await readFile(investmentPath, 'utf8') : null;
  const raw = await parseSourceFixtures(page, investmentSource ? [...economicsSources, investmentSource] : economicsSources);
  const economicsUnits = raw.slice(0, 5).flatMap(item => item.units);
  const economics = registerFixture({
    id: 'economics-book', slug: 'economics-for-management', title: 'Economics for Management',
    category: 'Management', content: { schemaVersion: 1, bookType: 'textbook', settings: { allowAds: false }, units: economicsUnits },
  });
  let investment = null;
  if (investmentSource) {
    const parsed = raw[5];
    investment = registerFixture({
      id: 'investment-book', slug: parsed.book?.slug || 'investment-analysis-and-portfolio-management',
      title: parsed.book?.title || 'Investment Analysis and Portfolio Management', category: parsed.book?.category || 'Management',
      description: parsed.book?.description || 'Investment analysis and portfolio management.',
      metadata: { author: parsed.book?.author || 'Fixture Author' },
      content: { schemaVersion: 1, bookType: 'textbook', ...(parsed.settings ? { settings: { ...parsed.settings, allowAds: false } } : { settings: { allowAds: false } }), units: parsed.units },
    });
    investment.searchQuery = 'portfolio';
  }
  economics.searchQuery = 'elasticity';
  return { economics, investment };
}

async function buildSyntheticFixtures() {
  const economics = registerFixture({
    id: 'synthetic-book', slug: 'synthetic-large', title: 'Synthetic Large Textbook', category: 'Management',
    content: syntheticContent(64, 5, 6, 'syn'),
  });
  economics.searchQuery = 'concept';
  const extra = registerFixture({
    id: 'synthetic-extra', slug: 'synthetic-extra', title: 'Synthetic Extra Textbook', category: 'Management',
    content: syntheticContent(48, 3, 4, 'extra'),
  });
  extra.searchQuery = 'concept';
  return { economics, investment: extra };
}

try {
  browser = await puppeteer.launch({ executablePath: browserPath, headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
  const parsePage = await browser.newPage();
  let primary, investment;
  if (fixtureDir) {
    const real = await buildRealFixtures(parsePage);
    primary = real.economics;
    investment = real.investment;
    console.log(`Real fixtures loaded: ${primary.title}: ${primary.units} units, ${primary.topics} topics, ${primary.questions} questions` +
      (investment ? `; ${investment.title}: ${investment.units} units, ${investment.topics} topics, ${investment.questions} questions` : ''));
    assert.equal(primary.units, 5);
    assert.equal(primary.topics, 64);
    assert.equal(primary.questions, 326);
    if (investment) { assert.equal(investment.topics, 99); assert.equal(investment.questions, 211); }
  } else {
    const synthetic = await buildSyntheticFixtures();
    primary = synthetic.economics;
    investment = synthetic.investment;
    console.log(`Synthetic fixtures loaded: primary ${primary.units} units, ${primary.topics} topics, ${primary.questions} questions; ` +
      `extra ${investment.units} units, ${investment.topics} topics, ${investment.questions} questions`);
  }
  await parsePage.close();
  registerFixture({ id: 'dynamic-book', slug: 'dynamic-heights', title: 'Dynamic Heights Book', category: 'Management',
    content: dynamicContent() });
  const dynamicFixture = fixtures.get('dynamic-heights');
  const primaryTopics = flattenTopics(primary.content);
  const primaryIds = primaryTopics.map(({ topic }) => topic.id);
  const primaryUnit = primaryTopics[0].unit;
  const only = process.env.ONLIBRY_SCROLL_ONLY?.split(',') ?? null;
  const run = name => !only || only.includes(name);

  // 1. Full forward traversal on the 64-topic Economics book.
  if (run('forward')) {
    const started = Date.now();
    const { page, session, errors } = await newReaderPage();
    const state = await traverseForward(page, primary, 1400);
    assert.equal(state.position, '64/64');
    assert.equal(session.topicCalls.length, 64, 'forward traversal should request each topic once');
    assert.equal(new Set(session.topicCalls.map(call => call.topic)).size, 64);
    assert.deepEqual(errors, []);
    console.log(`PASS forward traversal: 64 topics, 326 questions, unique ordered IDs, no jumps (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  }

  // 2. Full reverse traversal on the 64-topic book, with slow network and auto-prepend anchoring.
  if (run('reverse')) {
    const started = Date.now();
    const { page, session, errors } = await newReaderPage();
    const state = await traverseReverse(page, primary, session, 1400);
    assert.equal(state.position, '1/64');
    assert.equal(session.topicCalls.length, 64, 'reverse traversal should request each topic once');
    assert.equal(new Set(session.topicCalls.map(call => call.topic)).size, 64);
    assert.deepEqual(errors, []);
    console.log(`PASS reverse traversal: 64 -> 1 with slow network, ordered unique IDs, anchored prepends (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  }

  // 3. Repeated bidirectional loading and rapid scroll around the middle of the book.
  if (run('bidirectional')) {
    const started = Date.now();
    const { page, session, errors } = await newReaderPage();
    session.topicDelay = 65;
    const middleIndex = Math.floor(primaryTopics.length / 2);
    const middle = primaryTopics[middleIndex];
    await page.goto(routeFor(primary, middle), { waitUntil: 'domcontentloaded' });
    await waitForTopic(page, middle.topic.id);
    const initialGrowth = await waitIdsLonger(page, 1, 9000);
    assert.ok(initialGrowth, 'middle topic did not auto-prepend its previous topic');
    await waitFrames(page, 2);
    assertOrderedSubset(initialGrowth.ids, primaryIds, 'bidirectional initial');
    let state = initialGrowth;
    let sawForward = false;
    let sawBackward = false;
    for (let cycle = 0; cycle < 3; cycle++) {
      const forward = await triggerAppend(page, 9000);
      assertOrderedSubset(forward.ids, primaryIds, 'bidirectional append');
      assert.ok(forward.ids.length > state.ids.length);
      sawForward = true;
      state = forward;
      const backward = await triggerPrepend(page, 9000);
      assertOrderedSubset(backward.ids, primaryIds, 'bidirectional prepend');
      assert.ok(backward.ids.length > state.ids.length);
      sawBackward = true;
      state = backward;
    }
    assert.ok(sawForward && sawBackward);
    assertNoAlerts(state, 'bidirectional cycles');
    // Rapid alternating scroll while responses are slow.
    session.topicDelay = 140;
    await page.evaluate(async () => {
      const scroll = document.querySelector('.books-canvas-scroll');
      for (let i = 0; i < 10; i++) {
        scroll.scrollTop = i % 2 ? 0 : scroll.scrollHeight;
        scroll.dispatchEvent(new Event('scroll'));
        await new Promise(resolve => setTimeout(resolve, 6));
      }
    });
    await sleep(350);
    const settled = await readState(page);
    assertOrderedSubset(settled.ids, primaryIds, 'rapid scroll settled');
    assertNoAlerts(settled, 'rapid scroll settled');
    // The reader must still be able to load in both directions after the rapid burst.
    session.topicDelay = 40;
    await page.evaluate(() => {
      const scroll = document.querySelector('.books-canvas-scroll');
      scroll.scrollTop = scroll.scrollHeight;
      scroll.dispatchEvent(new Event('scroll'));
    });
    const afterRapidForward = await waitIdsLonger(page, settled.ids.length, 6000);
    assert.ok(afterRapidForward, 'forward loading stuck after rapid bidirectional scrolling');
    assertOrderedSubset(afterRapidForward.ids, primaryIds, 'after rapid forward');
    await page.evaluate(() => {
      const scroll = document.querySelector('.books-canvas-scroll');
      scroll.scrollTop = 0;
      scroll.dispatchEvent(new Event('scroll'));
    });
    const afterRapidBackward = await waitIdsLonger(page, afterRapidForward.ids.length, 6000);
    assert.ok(afterRapidBackward, 'previous-topic loading stuck after rapid bidirectional scrolling');
    assertOrderedSubset(afterRapidBackward.ids, primaryIds, 'after rapid backward');
    const calls = session.topicCalls.map(call => call.topic);
    assert.equal(new Set(calls).size, calls.length, 'rapid scrolling requested a topic more than once: ' + calls.join(', '));
    assert.deepEqual(errors, []);
    console.log(`PASS repeated bidirectional + rapid scroll: ${state.ids.length} -> ${afterRapidBackward.ids.length} topics, no duplicates or stuck loading (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  }

  // 4. Additional large book (Investment Management in local verification, or synthetic fallback).
  if (run('large')) {
    const started = Date.now();
    const { page: forwardPage, session: forwardSession, errors: forwardErrors } = await newReaderPage();
    const forward = await traverseForward(forwardPage, investment, 1500);
    const total = investment.topics;
    assert.equal(forward.position, `${total}/${total}`);
    assert.equal(forwardSession.topicCalls.length, total);
    assert.deepEqual(forwardErrors, []);
    await waitFor(forwardPage, '.books-reading table');
    const dynamic = await forwardPage.evaluate(() => ({
      katex: document.querySelectorAll('.books-reading .katex').length,
      svg: document.querySelectorAll('.books-reading .books-svg-diagram-image').length,
      tables: document.querySelectorAll('.books-reading table').length,
      questions: document.querySelectorAll('.books-reading .books-question').length,
    }));
    assert.ok(dynamic.tables > 0, 'large book did not render tables');
    if (investment.slug === 'investment-analysis-and-portfolio-management') {
      assert.ok(dynamic.katex > 0, 'Investment Management did not render KaTeX equations');
      assert.ok(dynamic.svg > 0, 'Investment Management did not render SVG diagrams');
    }
    const { page: reversePage, session: reverseSession, errors: reverseErrors } = await newReaderPage();
    const reverse = await traverseReverse(reversePage, investment, reverseSession, 1500, { initialDelay: 100, reverseDelay: 35 });
    assert.equal(reverse.position, `1/${total}`);
    assert.equal(reverseSession.topicCalls.length, total);
    assert.deepEqual(reverseErrors, []);
    console.log(`PASS additional large book (${investment.title}): ${total} topics forward and reverse, dynamic blocks ` +
      `${JSON.stringify(dynamic)} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  }

  // 5. Delayed managed image and asynchronous SVG layout growth above the viewport.
  if (run('dynamic')) {
    const started = Date.now();
    const { page, session, errors } = await newReaderPage();
    let releaseMedia;
    session.mediaGate = new Promise(resolve => { releaseMedia = resolve; });
    const topics = flattenTopics(dynamicFixture.content);
    const afterImage = topics.find(({ topic }) => topic.id === 'dynamic-after');
    const imageTopic = topics.find(({ topic }) => topic.id === 'dynamic-image');
    await page.goto(routeFor(dynamicFixture, afterImage), { waitUntil: 'domcontentloaded' });
    await waitForTopic(page, afterImage.topic.id);
    await page.waitForSelector(`[data-reader-topic="${imageTopic.topic.id}"]`, { timeout: 8000 });
    await page.waitForFunction(imageId => !!document.querySelector(`[data-reader-topic="${imageId}"] img`),
      { timeout: 8000 }, imageTopic.topic.id);
    const beforeImage = await page.evaluate((topicId, imageTopicId) => {
      const scroll = document.querySelector('.books-canvas-scroll');
      const anchor = document.querySelector(`[data-reader-topic="${CSS.escape(topicId)}"]`);
      const image = document.querySelector(`[data-reader-topic="${CSS.escape(imageTopicId)}"] img`);
      return { anchorTop: anchor?.getBoundingClientRect().top ?? null, imageHeight: image?.getBoundingClientRect().height ?? 0,
        scrollTop: scroll.scrollTop, scrollHeight: scroll.scrollHeight };
    }, afterImage.topic.id, imageTopic.topic.id);
    assert.ok(beforeImage.scrollHeight > 0, 'dynamic reader did not lay out');
    releaseMedia();
    await page.waitForFunction(imageId =>
      [...document.querySelectorAll(`[data-reader-topic="${imageId}"] img`)]
        .some(image => image.complete && image.naturalWidth > 0), { timeout: 8000 }, imageTopic.topic.id);
    await page.waitForFunction(imageId => {
      const topic = document.querySelector(`[data-reader-topic="${imageId}"]`);
      const svg = topic?.querySelector('.books-svg-diagram-image');
      return !!(svg && svg.complete && svg.naturalWidth > 0 && topic.querySelector('.katex') && topic.querySelector('table'));
    }, { timeout: 8000 }, imageTopic.topic.id);
    await waitFrames(page, 3);
    const dynamicBlocks = await page.$eval(`[data-reader-topic="${imageTopic.topic.id}"]`, topic => ({
      katex: topic.querySelectorAll('.katex').length,
      svg: topic.querySelectorAll('.books-svg-diagram-image').length,
      tables: topic.querySelectorAll('table').length,
      images: topic.querySelectorAll('img').length,
    }));
    assert.ok(dynamicBlocks.katex > 0 && dynamicBlocks.svg > 0 && dynamicBlocks.tables > 0 && dynamicBlocks.images > 0,
      'dynamic fixture did not render all resizing blocks: ' + JSON.stringify(dynamicBlocks));
    const afterImageLoad = await page.evaluate((topicId, imageTopicId) => {
      const scroll = document.querySelector('.books-canvas-scroll');
      const anchor = document.querySelector(`[data-reader-topic="${CSS.escape(topicId)}"]`);
      const image = document.querySelector(`[data-reader-topic="${CSS.escape(imageTopicId)}"] img`);
      return { anchorTop: anchor?.getBoundingClientRect().top ?? null, imageHeight: image?.getBoundingClientRect().height ?? 0,
        scrollTop: scroll.scrollTop, scrollHeight: scroll.scrollHeight };
    }, afterImage.topic.id, imageTopic.topic.id);
    assert.ok(Math.abs(afterImageLoad.anchorTop - beforeImage.anchorTop) <= 2,
      `delayed image above viewport moved the anchored topic (${beforeImage.anchorTop} -> ${afterImageLoad.anchorTop})`);
    assert.ok(afterImageLoad.imageHeight > beforeImage.imageHeight + 100,
      `delayed image did not grow (${beforeImage.imageHeight} -> ${afterImageLoad.imageHeight})`);
    assert.ok(afterImageLoad.scrollHeight > beforeImage.scrollHeight + 100,
      `delayed image did not grow the prepended topic (scrollHeight ${beforeImage.scrollHeight} -> ${afterImageLoad.scrollHeight})`);
    assert.ok(afterImageLoad.scrollTop > beforeImage.scrollTop + 100,
      `delayed image did not preserve the anchor by adjusting scrollTop (scrollTop ${beforeImage.scrollTop} -> ${afterImageLoad.scrollTop})`);
    const forward = await triggerAppend(page, 8000);
    assertOrderedSubset(forward.ids, topics.map(({ topic }) => topic.id), 'dynamic append');
    assertNoAlerts(forward, 'dynamic append');
    assert.deepEqual(errors, []);
    console.log(`PASS dynamic heights: delayed managed image, KaTeX, SVG measurement and table above viewport kept anchor stable (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  }

  // 6. Search, bookmarks, highlights, notes, topic navigation, progress restoration and appearance/zoom.
  if (run('controls')) {
    const started = Date.now();
    const { page, session, errors } = await newReaderPage();
    const topicEntry = primaryTopics[4];
    const route = routeFor(primary, topicEntry);
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    await waitForTopic(page, topicEntry.topic.id);
    await waitFrames(page, 2);
    const currentIds = (await readState(page)).ids;
    assertOrderedSubset(currentIds, primaryIds, 'controls initial');

    // Bookmark current topic from the reader menu.
    await page.click('summary[aria-label="More reader options"]');
    await page.locator('.books-reader-more button::-p-text(Bookmark topic)').click();
    await page.waitForFunction(() => [...document.querySelectorAll('.books-reader-more button')]
      .some(button => button.textContent.includes('Remove topic bookmark')));
    await page.evaluate(() => { document.querySelector('.books-reader-more')?.removeAttribute('open'); });

    // Open study tools, save a personal topic note and verify the bookmark appears.
    await page.click('button[aria-label="Study tools"]');
    await page.waitForSelector('aside.books-study-panel');
    await page.waitForFunction(() => !!document.querySelector('aside.books-study-panel section[aria-label="Bookmarks"] a'));
    await page.click('aside.books-study-panel > details summary');
    await page.$eval('aside.books-study-panel > details textarea[name="note"]', input => { input.value = ''; });
    await page.type('aside.books-study-panel > details textarea[name="note"]', 'Remember this topic for revision.');
    await page.click('aside.books-study-panel > details button[type="submit"]');
    await page.waitForFunction(() =>
      [...document.querySelectorAll('aside.books-study-panel section[aria-label="Notes"] textarea')]
        .some(input => input.value === 'Remember this topic for revision.'));

    // Highlight a passage and anchor a note to another passage.
    const highlightQuote = await page.evaluate(topicId => {
      const passages = [...document.querySelectorAll(`[data-reader-topic="${CSS.escape(topicId)}"] [data-passage]`)]
        .filter(node => node.textContent.trim().length >= 8);
      const node = passages[0];
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      let textNode = walker.nextNode();
      while (textNode && !textNode.textContent.trim()) textNode = walker.nextNode();
      const start = textNode.textContent.search(/\S/);
      const end = Math.min(textNode.textContent.length, start + 7);
      const range = document.createRange();
      range.setStart(textNode, start); range.setEnd(textNode, Math.max(end, start + 1));
      const selection = window.getSelection();
      selection.removeAllRanges(); selection.addRange(range);
      return range.toString();
    }, topicEntry.topic.id);
    await page.waitForSelector('.books-selection-tools');
    await page.locator('.books-selection-tools button::-p-text(Highlight)').click();
    await page.waitForFunction(topicId => !!document.querySelector(`[data-reader-topic="${CSS.escape(topicId)}"] mark`), {}, topicEntry.topic.id);
    const anchoredQuote = await page.evaluate(topicId => {
      const passages = [...document.querySelectorAll(`[data-reader-topic="${CSS.escape(topicId)}"] [data-passage]`)]
        .filter(node => node.textContent.trim().length >= 8);
      const node = passages[1] || passages[0];
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      let textNode = walker.nextNode();
      while (textNode && !textNode.textContent.trim()) textNode = walker.nextNode();
      const start = textNode.textContent.search(/\S/);
      const end = Math.min(textNode.textContent.length, start + 6);
      const range = document.createRange();
      range.setStart(textNode, start); range.setEnd(textNode, Math.max(end, start + 1));
      const selection = window.getSelection();
      selection.removeAllRanges(); selection.addRange(range);
      return range.toString();
    }, topicEntry.topic.id);
    await page.waitForSelector('.books-selection-tools');
    await page.locator('.books-selection-tools button::-p-text(Add note)').click();
    await page.type('#books-selection-note', 'Anchored study note.');
    await page.click('.books-selection-tools button::-p-text(Save note)');
    await page.waitForFunction(() =>
      [...document.querySelectorAll('aside.books-study-panel section[aria-label="Notes"] textarea')]
        .some(input => input.value === 'Anchored study note.'));
    await page.click('aside.books-study-panel button::-p-text(Close study tools)');

    // Search and navigate from a search result.
    await page.click('button[aria-label="Search this book"]');
    const searchInput = 'nav[aria-label="Book contents"] .books-search input[type="search"]';
    await page.click(searchInput);
    await page.type(searchInput, primary.searchQuery);
    await page.waitForSelector('nav[aria-label="Book contents"] [aria-label="Book search results"] a', { timeout: 8000 });
    const searchHref = await page.$eval('nav[aria-label="Book contents"] [aria-label="Book search results"] a', link => link.getAttribute('href'));
    await page.click('nav[aria-label="Book contents"] [aria-label="Book search results"] a');
    await page.waitForFunction(href => location.pathname === new URL(href, location.origin).pathname, {}, searchHref);
    const searchUrl = new URL(searchHref, origin);
    const searchParts = searchUrl.pathname.split('/').filter(Boolean);
    const searchTopicId = searchParts[4];
    assert.equal(searchParts[2], 'read', 'search result did not link to a reader route: ' + searchHref);
    await waitForTopic(page, searchTopicId, 12000);

    // Topic navigation from the contents sidebar and the previous/next toolbar links.
    const navHref = `/books/${primary.slug}/read/${topicEntry.unit.id}/${topicEntry.topic.id}`;
    await page.click(`nav[aria-label="Book contents"] a[href="${navHref}"]`);
    await waitForTopic(page, topicEntry.topic.id, 12000);
    const nextTopic = primaryTopics[5].topic;
    await page.click('.books-reader-bottom a[aria-label="Next topic"]');
    await page.waitForFunction(nextId => location.pathname.endsWith('/' + nextId), {}, nextTopic.id);
    await waitForTopic(page, nextTopic.id, 12000);
    await page.click('.books-reader-bottom a[aria-label="Previous topic"]');
    await page.waitForFunction(previousId => location.pathname.endsWith('/' + previousId), {}, topicEntry.topic.id);
    await waitForTopic(page, topicEntry.topic.id, 12000);
    await waitFrames(page, 2);
    const beforeReload = await readState(page);
    assertNoAlerts(beforeReload, 'before reload');

    // Refresh restores bookmark, notes, highlights and progress.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForTopic(page, topicEntry.topic.id, 12000);
    await page.waitForFunction(topicId => !!document.querySelector(`[data-reader-topic="${CSS.escape(topicId)}"] mark`), {}, topicEntry.topic.id);
    await page.click('button[aria-label="Study tools"]');
    await page.waitForFunction(() =>
      [...document.querySelectorAll('aside.books-study-panel section[aria-label="Notes"] textarea')]
        .some(input => input.value === 'Remember this topic for revision.') &&
      [...document.querySelectorAll('aside.books-study-panel section[aria-label="Notes"] textarea')]
        .some(input => input.value === 'Anchored study note.') &&
      !!document.querySelector('aside.books-study-panel section[aria-label="Bookmarks"] a'));
    await page.click('aside.books-study-panel button::-p-text(Close study tools)');
    await page.click('summary[aria-label="More reader options"]');
    await page.waitForFunction(() => [...document.querySelectorAll('.books-reader-more button')]
      .some(button => button.textContent.includes('Remove topic bookmark')));
    await page.evaluate(() => { document.querySelector('.books-reader-more')?.removeAttribute('open'); });

    // The book details page restores the last reading position.
    await page.goto(origin + '/books/' + primary.slug, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(`a[href="${navHref}"]::-p-text(Continue reading)`, { timeout: 10000 });
    const resumeHref = await page.$eval('a::-p-text(Continue reading)', link => link.getAttribute('href'));
    assert.equal(resumeHref, navHref);
    await page.click('a::-p-text(Continue reading)');
    await waitForTopic(page, topicEntry.topic.id, 12000);

    // Theme/font/width/zoom changes keep the continuous reader intact.
    await page.click('.books-settings summary');
    await page.select('.books-settings select:has(option[value="dark"])', 'dark');
    await page.select('.books-settings select:has(option[value="larger"])', 'larger');
    await page.select('.books-settings select:has(option[value="serif"])', 'serif');
    await page.select('.books-settings select:has(option[value="narrow"])', 'narrow');
    await page.select('.books-settings select:has(option[value="loose"])', 'loose');
    await page.waitForSelector('.books-preferences[data-theme="dark"][data-font="larger"][data-family="serif"][data-width="narrow"][data-spacing="loose"]');
    await page.click('.books-settings summary');
    await page.$eval('.books-canvas-scroll', scroll => { scroll.scrollTop = Math.max(200, scroll.scrollHeight / 3); });
    const zoomBefore = await page.$eval('.books-reader .books-reading', node => parseFloat(getComputedStyle(node).fontSize));
    const ratioBefore = await page.$eval('.books-canvas-scroll', node => node.scrollTop / Math.max(node.scrollHeight - node.clientHeight, 1));
    await page.click('button[aria-label="Zoom in"]');
    await waitFrames(page, 3);
    const zoomAfter = await page.$eval('.books-reader .books-reading', node => parseFloat(getComputedStyle(node).fontSize));
    const ratioAfter = await page.$eval('.books-canvas-scroll', node => node.scrollTop / Math.max(node.scrollHeight - node.clientHeight, 1));
    assert.ok(zoomAfter > zoomBefore, `zoom did not enlarge text (${zoomBefore} -> ${zoomAfter})`);
    assert.ok(Math.abs(ratioAfter - ratioBefore) < 0.06, `zoom changed scroll ratio (${ratioBefore} -> ${ratioAfter})`);
    const appearanceState = await readState(page);
    assertOrderedSubset(appearanceState.ids, primaryIds, 'after appearance changes');
    assertNoAlerts(appearanceState, 'after appearance changes');
    const appended = await triggerAppend(page, 8000);
    assertOrderedSubset(appended.ids, primaryIds, 'append after appearance changes');
    const prepended = await triggerPrepend(page, 8000);
    assertOrderedSubset(prepended.ids, primaryIds, 'prepend after appearance changes');
    assertNoAlerts(prepended, 'after appearance changes');
    assert.deepEqual(errors, []);
    console.log(`PASS search/bookmarks/highlights/notes/navigation/refresh progress + appearance/zoom (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  }

  // 7. Mobile 390x844 continuous reader and responsive controls.
  if (run('mobile')) {
    const started = Date.now();
    const { page, session, errors } = await newReaderPage({ width: 390, height: 844, isMobile: true, hasTouch: true });
    session.topicDelay = 50;
    const middle = primaryTopics[Math.min(12, primaryTopics.length - 2)];
    await page.goto(routeFor(primary, middle), { waitUntil: 'domcontentloaded' });
    await waitForTopic(page, middle.topic.id, 15000);
    const initialGrowth = await waitIdsLonger(page, 1, 9000);
    assert.ok(initialGrowth, 'mobile initial prepend failed');
    await waitFrames(page, 2);
    assertOrderedSubset(initialGrowth.ids, primaryIds, 'mobile initial');
    // Scroll near the end first so the mobile toolbar settles into its hidden reading state
    // before the append check; this mirrors normal downward reading instead of a sudden
    // top-to-bottom jump while the toolbar is still visible.
    await page.evaluate(() => {
      const scroll = document.querySelector('.books-canvas-scroll');
      scroll.scrollTop = Math.max(0, scroll.scrollHeight - scroll.clientHeight - 300);
      scroll.dispatchEvent(new Event('scroll'));
    });
    await waitFrames(page, 3);
    const append = await triggerAppend(page, 9000);
    assertOrderedSubset(append.ids, primaryIds, 'mobile append');
    const prepend = await triggerPrepend(page, 9000);
    assertOrderedSubset(prepend.ids, primaryIds, 'mobile prepend');
    assertNoAlerts(prepend, 'mobile');
    const layout = await page.evaluate(() => ({
      documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      shellOverflow: document.querySelector('.books-shell').scrollWidth - document.querySelector('.books-shell').clientWidth,
      navOpen: !!document.querySelector('nav[aria-label="Book contents"]'),
      mobileContents: !!document.querySelector('.books-mobile-contents'),
    }));
    assert.ok(layout.documentOverflow <= 1, 'mobile document overflows horizontally: ' + layout.documentOverflow);
    assert.ok(layout.shellOverflow <= 1, 'mobile shell overflows horizontally: ' + layout.shellOverflow);
    assert.equal(layout.navOpen, false, 'mobile contents should start collapsed');
    assert.equal(layout.mobileContents, true);
    await page.click('.books-mobile-contents');
    await page.waitForSelector('nav[aria-label="Book contents"]');
    await page.click('.books-mobile-contents');
    await page.waitForFunction(() => !document.querySelector('nav[aria-label="Book contents"]'));
    assert.deepEqual(errors, []);
    console.log(`PASS mobile 390x844: continuous append/prepend, collapsed/expandable contents, no overflow (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  }

  console.log('BooksEngineX continuous-reader scroll stress passed.');
} finally {
  for (const { context } of openPages) await context.close().catch(() => {});
  await browser?.close().catch(() => {});
  await server.close();
}
