import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { routeBooks } from './api.mjs';
import { processBookPdf } from './pdf-jobs.mjs';
import { bookSeoRow, bookSitemapRows, catalogBooks } from './discovery.mjs';
import renderPage from '../lib/renderx-pages.js';
import renderSitemap from '../api/sitemap.js';
import { responseAdapter } from '../cloudflare/http.js';
import { guestSamples } from '../cloudflare/guest-samples.js';
import { bookFromSource, checkedDraft } from '../src/booksenginex/authoring.js';

test('books lifecycle, publication isolation, authorization and stale updates', async t => {
  const sql = new DatabaseSync(':memory:');
  const migrations = new URL('../subscriptionx/migrations/', import.meta.url);
  for (const name of readdirSync(migrations).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()) {
    sql.exec(readFileSync(new URL(name, migrations), 'utf8'));
  }
  const objects = new Map();
  const bucket = {
    async put(key, bytes) { objects.set(key, bytes); },
    async get(key) {
      const bytes = objects.get(key);
      return bytes ? { body: bytes, size: bytes.byteLength, async arrayBuffer() {
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      } } : null;
    },
    async head(key) { return objects.has(key) ? { size: objects.get(key).byteLength } : null; },
  };
  const db = {
    prepare(statement) {
      const prepared = sql.prepare(statement);
      return { bind: (...params) => ({
        first: async () => prepared.get(...params),
        all: async () => ({ results: prepared.all(...params) }),
        run: async () => ({ meta: prepared.run(...params) }),
      }) };
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
  let allowedReader = 'reader1';
  let allowedPdf = 'pdf-only';
  let allowedOffline = 'offline-only';
  const offlineExpiry = Date.now() + 120000;
  const call = async (action, { body, params, admin = true, enabled = true, blocked = false, method, raw, account, guestCookie } = {}) => {
    const query = new URLSearchParams({ action, ...params });
    const request = new Request('https://test.invalid/api/books?' + query, {
      method: method ?? (body || raw ? 'POST' : 'GET'),
      headers: { 'content-type': 'application/json', ...(account ? { authorization: 'Bearer ' + account } : {}) },
      body: raw ?? (body ? JSON.stringify(body) : undefined),
    });
    const response = await routeBooks(request, { db, bucket, enabled, blocked,
      guestSample: guestCookie === undefined ? null : guestSamples(db, guestCookie),
      verifyIdentity: async token => ({ uid: token }),
      verifyAccess: async uid => ({ version: 1, readingAccess: 'restricted', read: { allowed: uid === allowedReader },
        pdf: { allowed: uid === allowedPdf }, offline: { allowed: uid === allowedOffline, expiresAt: offlineExpiry } }),
      verifyAdmin: async () => admin ? { allowed: true, uid: 'test-admin' } : { allowed: false, status: 401 } });
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const type = response.headers.get('content-type');
    return [response.status, type?.startsWith('image/') || type === 'application/pdf' ? await response.text() : await response.json(),
      ...(guestCookie === undefined ? [] : [response.headers.get('set-cookie')])];
  };
  const metadata = { title: 'Physics', slug: 'physics', category: 'Science', description: 'Sample', sample_text: 'Public introduction.' };
  const content = { schemaVersion: 1, bookType: 'textbook', settings: {
    relatedCollections: ['science-pack'], relatedExams: [{ kind: 'mock', slug: 'motion-mock', title: 'Motion mock' }],
  }, units: [{
    id: 'unit', title: 'Mechanics', topics: [{ id: 'topic', title: 'Motion',
      blocks: [{ id: 'q1', type: 'question', text: 'What is velocity?', answer: 'Rate of change of position.',
        answerBlocks: [{ id: 'answer-passage', type: 'rich-text', text: '<p><strong>Rate changes with time.</strong></p>' }] },
        { id: 'passage', type: 'paragraph', text: 'Linear motion keeps the same direction.' }] }],
  }] };
  const params = { slug: metadata.slug };
  assert.equal((await call('catalog', { enabled: false }))[0], 503);
  assert.equal((await call('create', { body: metadata, blocked: true }))[0], 503);
  assert.equal((await call('create', { body: metadata, admin: false }))[0], 401);
  assert.equal((await call('catalog', { method: 'PUT' }))[0], 405);
  const [created, { id }] = await call('create', { body: metadata });
  assert.equal(created, 201);
  assert.equal((await call('create', { body: metadata }))[0], 409);
  assert.equal((await call('draft', { params: { id }, admin: false }))[0], 401);
  assert.equal((await call('book', { params, admin: false }))[0], 404);
  assert.deepEqual((await call('discover', { params: { q: 'Ph' } }))[1].books, []);
  assert.equal((await call('publish', { body: { id, revision: 1 } }))[0], 422);
  const duplicate = structuredClone(content);
  duplicate.units[0].topics[0].id = 'unit';
  assert.equal((await call('save', { body: { id, revision: 1, book: { ...metadata, content: duplicate } } }))[0], 422);
  assert.equal((await call('save', { body: { id, revision: 1, book: { ...metadata, content } } }))[0], 200);
  assert.equal((await call('publish', { body: { id, revision: 1 } }))[0], 409);
  assert.equal((await call('publish', { body: { id, revision: 2 } }))[0], 200);
  assert.deepEqual((await call('admin-counts'))[1], { counts: { published: 1 }, total: 1 });
  assert.equal((await call('admin-counts', { admin: false }))[0], 401);
  const [discoveryStatus, discovery] = await call('discover', { params: { q: 'phys' }, admin: false });
  assert.equal(discoveryStatus, 200);
  assert.equal(discovery.books[0].title, 'Physics');
  assert.equal(discovery.books[0].content, undefined);
  assert.equal((await call('collection-books', { params: { collection: 'science-pack' } }))[1].books[0].slug, 'physics');
  assert.equal((await bookSeoRow(db, 'physics')).sample_text, metadata.sample_text);
  assert.deepEqual((await bookSitemapRows(db)).map(row => row.path), ['/books/physics']);
  const rendered = responseAdapter(new Request('https://onlibry.in/books/physics'));
  await renderPage({ method:'GET',query:{path:'/books/physics'},bookSeo:slug => bookSeoRow(db,slug),
    loadRenderTemplate:async () => '<html><head><!-- RENDERX_HEAD --></head></html>' }, rendered.res);
  const html = await rendered.response().text();
  assert.match(html, /Physics \| Onlibry Books/);
  assert.match(html, /"@type":"Book"/);
  assert.doesNotMatch(html, /What is velocity/);
  const sitemap = responseAdapter(new Request('https://onlibry.in/sitemap-books.xml'));
  await renderSitemap({ method:'GET', query:{section:'books'}, bookSitemap: () => bookSitemapRows(db) }, sitemap.res);
  assert.match(await sitemap.response().text(), /https:\/\/onlibry\.in\/books\/physics/);
  assert.deepEqual((await call('book', { params, admin: false }))[1].book.content, content);
  const firstTopic = { ...params, version: '1', unit: 'unit', topic: 'topic' };
  const [, manifest] = await call('manifest', { params });
  assert.equal(manifest.book.sample_text, metadata.sample_text);
  assert.equal(manifest.book.content.units[0].topics[0].blocks, undefined);
  assert.equal((await call('topic', { params: firstTopic }))[1].topic.blocks[0].id, 'q1');
  assert.equal((await call('search', { params: { ...firstTopic, q: 'CHANGE' } }))[1].results[0].blockId, 'q1');
  assert.equal((await call('topic', { params: { ...firstTopic, unit: 'wrong' } }))[0], 404);
  sql.exec('UPDATE books_versions SET reader_manifest=NULL,search_index=NULL');
  assert.equal((await call('search', { params: { ...firstTopic, q: 'velocity' } }))[1].results.length, 1);
  assert.equal((await call('catalog', { admin: false }))[1].books[0].title, metadata.title);
  assert.equal((await call('save', { body: { id, revision: 3, book: { ...metadata, title: 'New title', content } } }))[0], 200);
  assert.deepEqual((await call('discover', { params: { q: 'New' } }))[1].books, []);
  assert.equal((await call('book', { params }))[1].book.title, metadata.title);
  assert.equal((await call('publish', { body: { id, revision: 4 } }))[0], 200);
  assert.equal((await call('topic', { params: firstTopic }))[0], 404);
  assert.equal((await call('book', { params }))[1].book.title, 'New title');
  assert.deepEqual((await call('versions', { params: { id } }))[1].versions.map(v => v.version), [2, 1]);
  assert.equal((await call('restore', { body: { id, revision: 5, version: 1 } }))[0], 200);
  assert.equal((await call('draft', { params: { id } }))[1].book.title, metadata.title);
  assert.equal((await call('book', { params }))[1].book.title, 'New title');
  assert.equal((await call('status', { body: { id, revision: 6, status: 'unpublished' } }))[0], 200);
  assert.deepEqual((await call('collection-books', { params: { collection: 'science-pack' } }))[1].books, []);
  assert.deepEqual(await bookSitemapRows(db), []);
  assert.equal((await call('book', { params }))[0], 404);
  assert.deepEqual((await call('catalog'))[1].books, []);
  const progressParams = { id };
  assert.equal((await call('progress-get', { params: progressParams }))[0], 401);
  // Republish a free snapshot before exercising the account path.
  assert.equal((await call('publish', { body: { id, revision: 7 } }))[0], 200);
  const report = { slug: 'physics', version: 3, unit: 'unit', topic: 'topic', message: 'Check the sample definition.' };
  assert.equal((await call('report', { body: report }))[0], 401);
  assert.equal((await call('report', { body: { ...report, topic:'unknown' }, account:'reader1' }))[0], 404);
  for (let retry=0; retry<2; retry++) assert.equal((await call('report', { body: report, account: 'reader1' }))[0], 201);
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM sub_admin_inbox WHERE feedback_type='book_issue'").get().count, 1);
  assert.deepEqual((await call('progress-get', { params: progressParams, account: 'reader1' }))[1], { progress: {}, revision: 0 });
  const progressBody = { id, revision: 0, patch: { saved: true, reading: { topic: 35 }, last: { unitId: 'unit', topicId: 'topic' },
    notes: { topic: 'Personal note' }, questions: { q1: true }, difficult: { q1: true }, questionBookmarks: { q1: true },
    anchoredNotes: { passage: [{ start: 7, end: 13, quote: 'motion', note: 'Recall the fixed direction.' }],
      'answer-passage': [{ start: 5, end: 12, quote: 'changes', note: 'Review the rate.' }] },
    highlights: { passage: [{ start: 0, end: 13, quote: 'Linear motion', color: 'blue' }],
      'answer-passage': [{ start: 5, end: 12, quote: 'changes', color: 'purple' }] } } };
  assert.equal((await call('progress-save', { account: 'reader1', body: { id, revision: 0,
    patch: { highlights: { passage: [{ start: 0, end: 13, quote: 'Changed text' }] } } } }))[0], 422);
  assert.equal((await call('progress-save', { body: progressBody, account: 'reader1' }))[0], 200);
  assert.equal((await call('progress-get', { params: progressParams, account: 'reader1' }))[1].progress.highlights.passage[0].quote, 'Linear motion');
  assert.equal((await call('progress-get', { params: progressParams, account: 'reader1' }))[1].progress.highlights.passage[0].color, 'blue');
  assert.equal((await call('progress-get', { params: progressParams, account: 'reader1' }))[1].progress.highlights['answer-passage'][0].quote, 'changes');
  assert.equal((await call('progress-get', { params: progressParams, account: 'reader1' }))[1].progress.questionBookmarks.q1, true);
  assert.equal((await call('progress-get', { params: progressParams, account: 'reader1' }))[1].progress.anchoredNotes.passage[0].note, 'Recall the fixed direction.');
  assert.equal((await call('progress-get', { params: progressParams, account: 'reader1' }))[1].progress.anchoredNotes['answer-passage'][0].quote, 'changes');
  assert.equal((await call('progress-save', { body: progressBody, account: 'reader1' }))[0], 409);
  assert.equal((await call('progress-get', { params: progressParams, account: 'reader2' }))[1].revision, 0);
  assert.equal((await call('my-books', { account: 'reader1' }))[1].books[0].id, id);
  const [, resumeList] = await call('my-books', { account: 'reader1', params: { view: 'continue' } });
  assert.deepEqual(resumeList.books.map(book => [book.id, book.resumeUnit, book.resumeTopic]), [[id, 'unit', 'topic']]);
  assert.equal(resumeList.books[0].readingPoints, 35);
  assert.equal(resumeList.books[0].completedTopics, 0);
  assert.deepEqual((await call('my-books', { account: 'reader2', params: { view: 'continue' } }))[1].books, []);
  assert.deepEqual((await call('my-books', { account: 'reader2' }))[1].books, []);
  assert.equal((await call('progress-save', { body: { id, revision: 1, patch: { completed: { bogus: true } } }, account: 'reader1' }))[0], 422);
  const [, merged] = await call('progress-save', { body: { id, revision: 1, patch: { completed: { topic: true }, reading: { topic: 10 }, notes: { topic: null } } }, account: 'reader1' });
  assert.equal(merged.revision, 2);
  assert.deepEqual(merged.progress.notes, {});
  assert.equal(merged.progress.reading.topic, 35);
  assert.deepEqual(merged.progress.questions, { q1: true });
  assert.equal((await call('analytics', { params: { id }, admin: false }))[0], 401);
  const { days, totals } = (await call('analytics', { params: { id } }))[1];
  assert.equal(days, 30);
  assert.equal(totals.questions, 1);
  assert.equal(totals.completed, 1);
  assert.equal(totals.issue_report, 1);
  assert.equal(totals.study, 4);
  const [, unbookmarked] = await call('progress-save', { account: 'reader1', body: { id, revision: 2,
    patch: { questionBookmarks: { q1: false } } } });
  assert.equal(unbookmarked.progress.questionBookmarks.q1, false);
  assert.equal(unbookmarked.progress.difficult.q1, true);
  assert.ok(sql.prepare('SELECT actor,location FROM books_activity_events').all().every(row => /^[a-f0-9]{64}$/.test(row.actor)
    && !row.location.includes('Personal note') && !row.location.includes('Linear motion')));
  const svg = '<svg viewBox="0 0 100 100"><script>unsafe_marker</script><circle onclick="bad()" fill="url(#other)" r="25"/></svg>';
  assert.equal((await call('media-upload', { raw: svg, admin: false }))[0], 401);
  const [uploaded, { asset }] = await call('media-upload', { raw: svg, params: { name: 'Circle' } });
  assert.equal(uploaded, 201);
  assert.equal((await call('media-upload', { raw: svg }))[1].asset.id, asset.id);
  assert.equal(objects.size, 1);
  assert.equal((await call('media-list', { params: { q: 'circle', mime: 'image/svg+xml' } }))[1].assets.length, 1);
  const mediaParams = { asset: asset.id, slug: 'media-book' };
  assert.equal((await call('media-admin', { params: mediaParams, admin: false }))[0], 401);
  const [, cleanSvg] = await call('media-admin', { params: mediaParams });
  assert.match(cleanSvg, /circle/);
  assert.doesNotMatch(cleanSvg, /onclick|url\(|unsafe_marker/);
  assert.equal((await call('media-public', { params: mediaParams, admin: false }))[0], 404);

  assert.equal((await call('templates', { admin: false }))[0], 401);
  assert.equal((await call('templates'))[1].templates.length, 9);
  const mediaContent = structuredClone(content);
  mediaContent.settings = { theme: 'sepia', contentsLabel: 'Navigation', paper: 'Letter' };
  mediaContent.units[0].topics[0].blocks.push({ id: 'image-1', type: 'managed-image', text: 'A circle', assetId: asset.id });
  const [createdTemplate, savedTemplate] = await call('template-save', { body: { name: 'Physics template', content: mediaContent } });
  assert.equal(createdTemplate, 201);
  const cover = (await call('media-upload', { raw: '<svg viewBox="0 0 20 20"><rect width="20" height="20"/></svg>' }))[1].asset;
  const coverParams = { asset: cover.id, slug: 'media-book', version: 1 };
  const publicationMetadata = { author: 'Sample Author', subject: 'Physics', course: 'BSc', university: 'Sample University',
    examination: 'Final', language: 'English', year: 2026, academicYear: '2026–27', semester: '1',
    difficulty: 'Introductory', tags: ['Motion', 'Mechanics'], coverAssetId: cover.id };
  const [createdBook, mediaBook] = await call('create', { body: { title: 'Media book', slug: 'media-book', category: 'Science',
    metadata: publicationMetadata, templateId: savedTemplate.id } });
  assert.equal(createdBook, 201);
  const [, draft] = await call('draft', { params: { id: mediaBook.id } });
  assert.notEqual(draft.book.content.units[0].id, mediaContent.units[0].id);
  assert.deepEqual(draft.book.content.settings, mediaContent.settings);
  const editedTemplate = { ...savedTemplate, name: 'Physics revision template',
    content: { ...mediaContent, settings: { ...mediaContent.settings, theme: 'dark' } } };
  assert.equal((await call('template-save', { body: editedTemplate }))[0], 200);
  assert.equal((await call('template-save', { body: editedTemplate }))[0], 409);
  assert.equal((await call('draft', { params: { id: mediaBook.id } }))[1].book.content.settings.theme, 'sepia');
  assert.equal((await call('media-retire', { params: mediaParams, body: {} }))[0], 409);
  assert.equal((await call('media-public', { params: mediaParams, admin: false }))[0], 404);
  assert.equal((await call('cover-public', { params: coverParams, admin: false }))[0], 404);
  assert.equal((await call('media-retire', { params: coverParams, body: {} }))[0], 409);
  assert.equal((await call('publish', { body: { id: mediaBook.id, revision: 1 } }))[0], 200);
  assert.equal((await call('media-public', { params: mediaParams, admin: false }))[0], 200);
  assert.equal((await call('media-public', { params: { ...mediaParams, slug: 'physics' }, admin: false }))[0], 404);
  const commerce = { id: mediaBook.id, revision: 2, readingAccess: 'restricted', pricePaise: 4100, permissions: 1 };
  assert.equal((await call('commerce', { body: commerce, admin: false }))[0], 401);
  assert.equal((await call('commerce', { body: { ...commerce, permissions: 2 } }))[0], 422);
  assert.equal((await call('commerce', { body: commerce }))[0], 200);
  assert.ok(!(await bookSitemapRows(db)).some(row => row.path === '/books/media-book'));
  assert.equal((await call('commerce', { body: commerce }))[0], 409);
  assert.equal((await call('media-public', { params: mediaParams, admin: false }))[0], 404);
  assert.equal((await call('cover-public', { params: coverParams, admin: false }))[0], 200);
  assert.equal((await call('cover-public', { params: { ...coverParams, version: 2 }, admin: false }))[0], 404);
  assert.equal((await call('cover-public', { params: { ...coverParams, asset: asset.id }, admin: false }))[0], 404);
  assert.equal((await call('cover-public', { params: { slug: 'media-book', asset: cover.id }, admin: false }))[0], 404);
  const [, filtered] = await call('catalog', { params: { category: 'science', access: 'restricted' }, admin: false });
  assert.deepEqual(filtered.books.map(book => [book.id, book.author, book.coverAssetId]), [[mediaBook.id, publicationMetadata.author, cover.id]]);
  const matchingFacets = { q: 'Med', category: 'science', subject: 'physics', course: 'BSC', university: 'Sample University',
    examination: 'final', language: 'English', year: 2026, academicYear: '2026–27', semester: '1',
    difficulty: 'introductory', tag: 'mechanics', access: 'restricted', sort: 'title' };
  assert.deepEqual((await call('catalog', { params: matchingFacets }))[1].books.map(book => book.id), [mediaBook.id]);
  assert.deepEqual((await call('catalog', { params: { ...matchingFacets, tag: 'mech' } }))[1].books, []);
  assert.equal((await call('catalog', { params: { year: '202x' } }))[0], 400);
  assert.equal((await call('catalog', { params: { sort: 'recent', after: 'media-book' } }))[0], 400);
  assert.equal((await call('catalog', { params: { access: 'invalid' }, admin: false }))[0], 400);
  const lockedParams = { slug: 'media-book' };
  const [, locked] = await call('book', { params: lockedParams, admin: false, account: 'reader2' });
  assert.equal(locked.book.pricePaise, 4100);
  assert.deepEqual(locked.book.metadata, publicationMetadata);
  assert.equal(locked.book.content, undefined);
  assert.equal((await call('manifest', { params: lockedParams, account: 'reader2' }))[1].book.content, undefined);
  assert.equal((await call('search', { params: { ...lockedParams, version: '1', q: 'motion' }, account: 'reader2' }))[0], 404);
  assert.equal((await call('topic', { params: { ...lockedParams, version: '1' }, account: 'reader2' }))[0], 404);
  assert.equal((await call('progress-get', { params: { id: mediaBook.id }, account: 'reader2' }))[0], 404);
  assert.ok((await call('book', { params: lockedParams, account: 'reader1' }))[1].book.content);
  const [, restrictedManifest] = await call('manifest', { params: lockedParams, account: 'reader1' });
  const restrictedUnit = restrictedManifest.book.content.units[0];
  const restrictedTopicParams = { ...lockedParams, version: '1', unit: restrictedUnit.id, topic: restrictedUnit.topics[0].id };
  assert.ok((await call('topic', { params: restrictedTopicParams, account: 'reader1' }))[1].topic.blocks.length);
  assert.equal((await call('media-public', { params: { ...mediaParams, version: '2' }, account: 'reader1' }))[0], 404);
  assert.equal((await call('media-public', { params: mediaParams, account: 'reader1' }))[0], 200);
  assert.equal((await call('offline-package', { params: { ...lockedParams, version: 1 }, account: 'reader1' }))[0], 403);
  const [offlineStatus, pack] = await call('offline-package', { params: { ...lockedParams, version: 1 }, account: 'offline-only' });
  assert.equal(offlineStatus, 200);
  assert.equal(pack.lease.uid, 'offline-only');
  assert.equal(pack.lease.expiresAt, offlineExpiry);
  assert.equal(pack.assets[0].id, asset.id);
  assert.equal((await call('book', { params: lockedParams, account: 'offline-only' }))[1].book.content, undefined);
  assert.equal((await call('progress-get', { params: { id: mediaBook.id, mode: 'offline' }, account: 'offline-only' }))[0], 200);
  assert.equal((await call('progress-get', { params: { id: mediaBook.id }, account: 'offline-only' }))[0], 404);
  allowedOffline = null;
  assert.equal((await call('offline-status', { params: { ...lockedParams, version: 1 }, account: 'offline-only' }))[0], 403);
  const physicsBefore = (await call('draft', { params: { id } }))[1].book;
  assert.equal((await call('offline-package', { params: { slug: 'physics', version: physicsBefore.published_version } }))[0], 401);
  assert.equal((await call('commerce', { body: { id, revision: physicsBefore.revision, readingAccess: 'free', pricePaise: 0,
    permissions: 1, freeOffline: true } }))[0], 200);
  assert.equal((await call('offline-package', { params: { slug: 'physics', version: physicsBefore.published_version } }))[1].lease.uid, null);
  const pdfParams = { ...lockedParams, version: 1 };
  assert.equal((await call('pdf-request', { body: pdfParams }))[0], 401);
  assert.equal((await call('pdf-request', { body: pdfParams, account: 'reader1' }))[0], 403);
  assert.equal((await call('pdf-request', { body: pdfParams, account: 'pdf-only' }))[0], 202);
  assert.equal((await call('pdf-download', { params: pdfParams, account: 'pdf-only' }))[0], 404);
  assert.equal((await call('book', { params: lockedParams, account: 'pdf-only' }))[1].book.content, undefined);
  const pdfFixture = new TextEncoder().encode('%PDF-local-test');
  const pdfJob = { db, bucket, async render(book, assets) {
    assert.equal(book.version, 1);
    assert.deepEqual(new Set(assets.map(image => image.id)), new Set([asset.id, cover.id]));
    assert.deepEqual(book.metadata, publicationMetadata);
    return pdfFixture;
  } };
  assert.equal((await processBookPdf({ ...pdfJob, render: async () => {
    throw Object.assign(new Error('capacity'), { code: 'BROWSER_CAPACITY', retryAt: Date.now() + 30000 });
  } })).deferred, true);
  assert.equal((await processBookPdf(pdfJob)).completed, 0);
  assert.equal((await processBookPdf({ ...pdfJob, now: () => Date.now() + 31000 })).completed, 1);
  assert.equal((await processBookPdf(pdfJob)).completed, 0);
  assert.equal((await call('pdf-request', { body: pdfParams, account: 'pdf-only' }))[1].state, 'ready');
  assert.deepEqual(await call('pdf-download', { params: pdfParams, account: 'pdf-only' }), [200, '%PDF-local-test']);
  assert.deepEqual(await call('pdf-download', { params: pdfParams, account: 'pdf-only' }), [200, '%PDF-local-test']);
  const mediaAnalytics = (await call('analytics', { params: { id: mediaBook.id } }))[1].totals;
  assert.equal(mediaAnalytics.pdf_ready, 1);
  assert.equal(mediaAnalytics.pdf_download, 1);
  assert.equal(mediaAnalytics.offline_copy, 1);
  assert.equal(mediaAnalytics.topic_read, 1);
  allowedPdf = null;
  assert.equal((await call('pdf-download', { params: pdfParams, account: 'pdf-only' }))[0], 403);
  allowedReader = null;
  assert.equal((await call('topic', { params: restrictedTopicParams, account: 'reader1' }))[0], 404);
  assert.equal((await call('media-public', { params: mediaParams, account: 'reader1' }))[0], 404);
  assert.equal((await call('template-delete', { body: { id: savedTemplate.id, revision: 2 } }))[0], 200);
  const replacement = { title: 'Media book', slug: 'media-book', content, metadata: {} };
  assert.equal((await call('save', { body: { id: mediaBook.id, revision: 3, book: replacement } }))[0], 200);
  assert.equal((await call('cover-public', { params: coverParams, admin: false }))[0], 200);
  assert.equal((await call('publish', { body: { id: mediaBook.id, revision: 4 } }))[0], 200);
  assert.equal((await call('cover-public', { params: coverParams, admin: false }))[0], 404);
  assert.equal((await call('media-retire', { params: coverParams, body: {} }))[0], 409);
  assert.equal((await call('restore', { body: { id: mediaBook.id, revision: 5, version: 1 } }))[0], 200);
  assert.deepEqual((await call('draft', { params: { id: mediaBook.id } }))[1].book.metadata, publicationMetadata);
  assert.equal((await call('pdf-download', { params: pdfParams, account: 'pdf-only' }))[0], 404);
  assert.equal((await call('media-retire', { params: mediaParams, body: {} }))[0], 409);
  const spare = (await call('media-upload', { raw: '<svg viewBox="0 0 1 1"><line x1="0" y1="0" x2="1" y2="1"/></svg>' }))[1].asset;
  assert.equal((await call('media-retire', { params: { asset: spare.id }, body: {} }))[0], 200);
  const retired = structuredClone(mediaContent);
  retired.units[0].topics[0].blocks.at(-1).assetId = spare.id;
  assert.equal((await call('create', { body: { title: 'Retired', slug: 'retired', content: retired } }))[0], 422);

  const largeContent = { schemaVersion: 1, bookType: 'textbook', units: [{
    id: 'unit-large', title: 'Large unit', topics: Array.from({ length: 100 }, (_, index) => ({
      id: 'topic-' + index, title: 'Topic ' + index,
      blocks: Array.from({ length: 2 }, (_, part) => ({ id: 'block-' + index + '-' + part, type: 'paragraph', text: 'A worked example. '.repeat(478).trimEnd() })),
    })),
  }] };
  const size = data => Buffer.byteLength(JSON.stringify(data));
  assert.ok(size(largeContent) > 1650 * 1024 && size(largeContent) <= 1700 * 1024);
  const [largeStatus, large] = await call('create', { body: { title: 'Large book', slug: 'large-book', content: largeContent } });
  assert.equal(largeStatus, 201);
  // Verify editing & saving the ~1,690 KiB draft works without truncation or 413
  const [saveLargeStatus] = await call('save', { body: {
    id: large.id,
    revision: 1,
    book: { title: 'Large book updated', slug: 'large-book', description: 'Near 1700 KiB test', category: 'Physics', content: largeContent },
  } });
  assert.equal(saveLargeStatus, 200);
  assert.equal((await call('publish', { body: { id: large.id, revision: 2 } }))[0], 200);
  const [, guestDetails, detailCookie] = await call('manifest', { params: { slug: 'large-book', details: '1' }, guestCookie: '' });
  assert.equal(detailCookie, null);
  assert.equal(guestDetails.book.content.units[0].topics[0].questions, undefined);
  const [guestStatus, , sampleCookie] = await call('manifest', { params: { slug: 'large-book' }, guestCookie: '' });
  assert.equal(guestStatus, 200);
  assert.match(sampleCookie, /HttpOnly/);
  const guestCookie = sampleCookie.split(';')[0];
  assert.equal((await call('manifest', { params: { slug: 'large-book' }, guestCookie }))[0], 200);
  const [blockedStatus, blockedBook] = await call('book', { params: { slug: 'physics' }, guestCookie });
  assert.equal(blockedStatus, 403);
  assert.equal(blockedBook.code, 'GUEST_SAMPLE_USED');
  assert.equal((await call('book', { params: { slug: 'physics' }, guestCookie, account: 'reader1' }))[0], 200);
  const [, largeManifest] = await call('manifest', { params: { slug: 'large-book' } });
  assert.equal(largeManifest.book.content.units[0].topics.length, 100);
  assert.ok(size(largeManifest) < 16 * 1024);
  const [, largeTopic] = await call('topic', { params: { slug: 'large-book', version: 1, unit: 'unit-large', topic: 'topic-81' } });
  assert.equal(largeTopic.topic.blocks[0].id, 'block-81-0');
  assert.ok(size(largeTopic) < 20 * 1024);
  t.diagnostic(`Large fixture JSON bytes: ${size(largeContent)} stored, ${size(largeManifest)} manifest, ${size(largeTopic)} topic`);

  assert.equal((await call('module-settings', { admin: false }))[0], 401);
  assert.equal((await call('module-settings-save', { admin: false, body: {} }))[0], 401);
  const [, initialSettings] = await call('module-settings');
  assert.equal(initialSettings.revision, 0);
  assert.equal((await call('module-settings-save', { body: { revision: 0, settings: { readingAccess: 'restricted', freeOffline: true } } }))[0], 422);
  const settings = { ...initialSettings.settings, templateId: 'formula', theme: 'sepia', font: 'larger',
    paper: 'Letter', publicPreview: false, allowAds: false, readingAccess: 'restricted', includePdf: true,
    syncDelayMs: 1250, mediaUploadKiB: 64, pdfAttempts: 1 };
  assert.deepEqual(await call('module-settings-save', { body: { revision: 0, settings } }), [200, { revision: 1, settings }]);
  assert.equal((await call('module-settings-save', { body: { revision: 0, settings } }))[0], 409);
  assert.equal((await call('media-upload', { raw: 'x'.repeat(65 * 1024) }))[0], 413);
  const [fromTemplateStatus, fromTemplate] = await call('create', { body: { title: 'Formula default', slug: 'formula-default' } });
  assert.equal(fromTemplateStatus, 201);
  const { book: formula } = (await call('draft', { params: { id: fromTemplate.id } }))[1];
  assert.equal(formula.content.bookType, 'formula');
  assert.equal(formula.content.settings.theme, 'sepia');
  assert.equal(formula.content.settings.syncDelayMs, 1250);
  assert.equal(formula.purchase_permissions, 3);
  const noSampleBody = { title: 'Hidden sample', slug: 'hidden-sample', sample_text: 'Author draft excerpt',
    content: { ...content, settings: { theme: 'dark' } } };
  const [, noSample] = await call('create', { body: noSampleBody });
  const { book: hiddenDraft } = (await call('draft', { params: { id: noSample.id } }))[1];
  assert.equal(hiddenDraft.content.settings.theme, 'dark');
  assert.equal(hiddenDraft.content.settings.allowAds, false);
  assert.equal((await call('publish', { body: { id: noSample.id, revision: 1 } }))[0], 200);
  assert.equal((await call('book', { params: { slug: 'hidden-sample' } }))[1].book.sample_text, '');
  assert.equal((await bookSeoRow(db, 'hidden-sample')).indexable, 0);
  assert.equal((await call('restore', { body: { id: noSample.id, revision: 2, version: 1 } }))[0], 200);
  assert.equal((await call('draft', { params: { id: noSample.id } }))[1].book.sample_text, noSampleBody.sample_text);
  for (const sort of ['title', 'recent']) {
    const seen = [];
    const params = new URLSearchParams({ sort });
    do {
      const page = await catalogBooks({ query: (statement, ...values) => db.prepare(statement).bind(...values), params,
        pageSize: 1, reject: (_, message) => assert.fail(message) });
      assert.equal(page.books.length, 1);
      assert.ok(!seen.includes(page.books[0].slug));
      seen.push(page.books[0].slug);
      if (!page.next) break;
      params.set('after', page.next);
    } while (seen.length < 12);
    const order = sort === 'title' ? 'title COLLATE NOCASE,slug' : 'published_at DESC,slug DESC';
    assert.deepEqual(seen, sql.prepare('SELECT slug FROM books_discovery ORDER BY ' + order).all().map(row => row.slug));
  }
  // Version retention keeps the newest published snapshots and prunes older
  // history together with its dependent rows.
  assert.equal((await call('module-settings-save', { body: { revision: 1, settings: { ...settings, versionRetention: 201 } } }))[0], 422);
  assert.equal((await call('module-settings-save', { body: { revision: 1, settings: { ...settings, versionRetention: 2 } } }))[0], 200);
  const [, retention] = await call('create', { body: { title: 'Retention', slug: 'retention', content } });
  for (let revision = 1; revision <= 4; revision += 1) {
    assert.equal((await call('publish', { body: { id: retention.id, revision } }))[0], 200);
  }
  assert.deepEqual((await call('versions', { params: { id: retention.id } }))[1].versions.map(v => v.version), [4, 3]);
  assert.equal(sql.prepare('SELECT MIN(version) AS n FROM books_collection_refs WHERE book_id=?').get(retention.id).n, 3);
  await t.test('imported replacement publishes under the selected ID without changing progress or purchases', async () => {
    const [, other] = await call('create', { body: { title: 'Other import', slug: 'other-import', id, content } });
    assert.notEqual(other.id, id);
    const [, existing] = await call('draft', { params: { id } });
    const imported = structuredClone(content);
    imported.units[0].id = 'different-unit';
    imported.units[0].topics[0].id = 'different-topic';
    imported.units[0].topics[0].blocks[0].id = 'different-question';
    imported.units[0].topics[0].blocks[0].answer = 'Displacement per unit time.';
    delete imported.units[0].topics[0].blocks[0].answerBlocks[0].id;
    delete imported.units[0].topics[0].blocks[1].id;
    const source = { ...metadata, id: other.id, slug: 'other-import', content: imported };
    const replacement = checkedDraft(bookFromSource(JSON.stringify(source), 'json', existing.book, 'replace'));
    assert.equal(replacement.slug, 'physics');
    const [, before] = await call('progress-get', { params: progressParams, account: 'reader1' });
    const conditions = [{ field: 'type', operator: 'equals', values: ['book'] }, { field: 'book_id', operator: 'in', values: [id] }];
    sql.prepare(`INSERT INTO sub_entitlement_rules
      (id,user_id,source_type,source_id,conditions,book_permissions,starts_at,created_at,updated_at)
      VALUES ('book-replacement-grant','reader1','individual',?,?,1,0,0,0)`).run('book:' + id, JSON.stringify(conditions));
    const entitlement = () => sql.prepare("SELECT * FROM sub_entitlement_rules WHERE id='book-replacement-grant'").get();
    const grant = entitlement();
    const catalogCount = () => sql.prepare('SELECT count(*) AS n FROM books_catalog').get().n;
    const count = catalogCount();
    const otherDraft = (await call('draft', { params: { id: other.id } }))[1];
    const body = { id, revision: existing.book.revision, book: { ...replacement, id: other.id, slug: source.slug } };
    assert.equal((await call('save', { body }))[0], 200);
    assert.equal((await call('save', { body }))[0], 409);
    assert.equal((await call('publish', { body: { id, revision: body.revision + 1 } }))[0], 200);
    const [topicStatus, topicResult] = await call('topic', {
      params: { ...params, version: existing.book.published_version + 1, unit: 'unit', topic: 'topic' }, account: 'reader1',
    });
    assert.equal(topicStatus, 200);
    assert.deepEqual(topicResult.topic.blocks.map(block => block.id), ['q1', 'passage']);
    assert.equal(topicResult.topic.blocks[0].answerBlocks[0].id, 'answer-passage');
    assert.equal(topicResult.topic.blocks[0].answer, 'Displacement per unit time.');
    assert.deepEqual((await call('progress-get', { params: progressParams, account: 'reader1' }))[1], before);
    assert.deepEqual(entitlement(), grant);
    assert.deepEqual((await call('draft', { params: { id: other.id } }))[1], otherDraft);
    assert.equal(catalogCount(), count);
  });
  await t.test('permanent deletion protects commerce and removes only book-owned records', async () => {
    const [created, disposable] = await call('create', { body: { title: 'Deletion fixture', slug: 'delete-fixture',
      content: mediaContent, templateId: '' } });
    assert.equal(created, 201);
    const id = disposable.id;
    const body = { id, revision: 1, confirmation: 'delete-fixture' };
    assert.equal((await call('delete-impact', { params: { id }, admin: false }))[0], 401);
    assert.equal((await call('delete', { body: { ...body, confirmation: 'other' } }))[0], 422);
    assert.equal((await call('publish', { body }))[0], 200);
    assert.equal((await call('delete', { body: { ...body, revision: 2 } }))[0], 409);
    assert.equal((await call('status', { body: { id, revision: 2, status: 'unpublished' } }))[0], 200);
    const deletion = { ...body, revision: 3 };
    const impact = await call('delete-impact', { params: { id } });
    assert.equal(impact[0], 200, JSON.stringify(impact));
    assert.equal(impact[1].versions, 1);
    sql.prepare("INSERT INTO sub_orders(id,user_id,item_type,item_id,amount,status,snapshot,created_at,updated_at) VALUES('book-order','fixture','individual',?,1,'paid','{}',1,1)")
      .run('book:' + id);
    assert.equal((await call('delete-impact', { params: { id } }))[1].commercial, 1);
    assert.equal((await call('delete', { body: deletion }))[0], 409);
    assert.equal(sql.prepare("SELECT status FROM sub_orders WHERE id='book-order'").get().status, 'paid');
    const [, eligible] = await call('create', { body: { title: 'Clean fixture', slug: 'clean-fixture', content: mediaContent, templateId: '' } });
    assert.equal((await call('publish', { body: { id: eligible.id, revision: 1 } }))[0], 200);
    const [, visible] = await call('manifest', { params: { slug: 'clean-fixture' } });
    assert.equal(visible.book.counts.units, 1);
    assert.equal((await call('status', { body: { id: eligible.id, revision: 2, status: 'unpublished' } }))[0], 200);
    sql.prepare("INSERT INTO books_pdf_jobs(book_id,version,render_revision,state,due_at) VALUES(?,1,1,'ready',1)").run(eligible.id);
    assert.equal((await call('delete-impact', { params: { id: eligible.id } }))[1].pdfs, 1);
    assert.equal((await call('delete', { body: { id: eligible.id, revision: 3, confirmation: 'clean-fixture' } }))[0], 200);
    assert.equal((await call('draft', { params: { id: eligible.id } }))[0], 404);
    assert.equal((await call('manifest', { params: { slug: 'clean-fixture' } }))[0], 404);
    assert.equal(sql.prepare('SELECT count(*) AS n FROM books_media_refs WHERE book_id=?').get(eligible.id).n, 0);
    assert.equal(sql.prepare('SELECT count(*) AS n FROM books_pdf_jobs WHERE book_id=?').get(eligible.id).n, 0);
    assert.ok(sql.prepare('SELECT count(*) AS n FROM books_media_refs WHERE book_id=?').get(id).n > 0);
  });
  assert.equal(sql.prepare('PRAGMA foreign_key_check').all().length, 0);
  sql.close();
});
