import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { routeBooks } from './api.mjs';

test('books lifecycle, publication isolation, authorization and stale updates', async () => {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../subscriptionx/migrations/0016_books.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../subscriptionx/migrations/0017_books_authoring.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../subscriptionx/migrations/0018_books_progress.sql', import.meta.url), 'utf8'));
  sql.exec('CREATE TABLE sub_packages(id TEXT); CREATE TABLE sub_entitlement_rules(id TEXT)');
  sql.exec(readFileSync(new URL('../subscriptionx/migrations/0019_books_commerce.sql', import.meta.url), 'utf8'));
  sql.exec(readFileSync(new URL('../subscriptionx/migrations/0020_books_reader_index.sql', import.meta.url), 'utf8'));
  const objects = new Map();
  const bucket = {
    async put(key, bytes) { objects.set(key, bytes); },
    async get(key) { return objects.has(key) ? { body: objects.get(key) } : null; },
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
  const call = async (action, { body, params, admin = true, enabled = true, blocked = false, method, raw, account } = {}) => {
    const query = new URLSearchParams({ action, ...params });
    const request = new Request('https://test.invalid/api/books?' + query, {
      method: method ?? (body || raw ? 'POST' : 'GET'),
      headers: { 'content-type': 'application/json', ...(account ? { authorization: 'Bearer ' + account } : {}) },
      body: raw ?? (body ? JSON.stringify(body) : undefined),
    });
    const response = await routeBooks(request, { db, bucket, enabled, blocked,
      verifyIdentity: async token => ({ uid: token }),
      verifyAccess: async uid => ({ version: 1, readingAccess: 'restricted', read: { allowed: uid === allowedReader } }),
      verifyAdmin: async () => admin ? { allowed: true, uid: 'test-admin' } : { allowed: false, status: 401 } });
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    return [response.status, response.headers.get('content-type')?.startsWith('image/') ? await response.text() : await response.json()];
  };
  const metadata = { title: 'Physics', slug: 'physics', category: 'Science', description: 'Sample', sample_text: 'Public introduction.' };
  const content = { schemaVersion: 1, bookType: 'textbook', units: [{
    id: 'unit', title: 'Mechanics', topics: [{ id: 'topic', title: 'Motion',
      blocks: [{ id: 'q1', type: 'question', text: 'What is velocity?', answer: 'Rate of change of position.' }] }],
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
  assert.equal((await call('publish', { body: { id, revision: 1 } }))[0], 422);
  const duplicate = structuredClone(content);
  duplicate.units[0].topics[0].id = 'unit';
  assert.equal((await call('save', { body: { id, revision: 1, book: { ...metadata, content: duplicate } } }))[0], 422);
  assert.equal((await call('save', { body: { id, revision: 1, book: { ...metadata, content } } }))[0], 200);
  assert.equal((await call('publish', { body: { id, revision: 1 } }))[0], 409);
  assert.equal((await call('publish', { body: { id, revision: 2 } }))[0], 200);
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
  assert.equal((await call('book', { params }))[1].book.title, metadata.title);
  assert.equal((await call('publish', { body: { id, revision: 4 } }))[0], 200);
  assert.equal((await call('topic', { params: firstTopic }))[0], 404);
  assert.equal((await call('book', { params }))[1].book.title, 'New title');
  assert.deepEqual((await call('versions', { params: { id } }))[1].versions.map(v => v.version), [2, 1]);
  assert.equal((await call('restore', { body: { id, revision: 5, version: 1 } }))[0], 200);
  assert.equal((await call('draft', { params: { id } }))[1].book.title, metadata.title);
  assert.equal((await call('book', { params }))[1].book.title, 'New title');
  assert.equal((await call('status', { body: { id, revision: 6, status: 'unpublished' } }))[0], 200);
  assert.equal((await call('book', { params }))[0], 404);
  assert.deepEqual((await call('catalog'))[1].books, []);
  const progressParams = { id };
  assert.equal((await call('progress-get', { params: progressParams }))[0], 401);
  // Republish a free snapshot before exercising the account path.
  assert.equal((await call('publish', { body: { id, revision: 7 } }))[0], 200);
  assert.deepEqual((await call('progress-get', { params: progressParams, account: 'reader1' }))[1], { progress: {}, revision: 0 });
  const progressBody = { id, revision: 0, patch: { saved: true, last: { unitId: 'unit', topicId: 'topic' },
    notes: { topic: 'Personal note' }, questions: { q1: true } } };
  assert.equal((await call('progress-save', { body: progressBody, account: 'reader1' }))[0], 200);
  assert.equal((await call('progress-save', { body: progressBody, account: 'reader1' }))[0], 409);
  assert.equal((await call('progress-get', { params: progressParams, account: 'reader2' }))[1].revision, 0);
  assert.equal((await call('my-books', { account: 'reader1' }))[1].books[0].id, id);
  assert.deepEqual((await call('my-books', { account: 'reader2' }))[1].books, []);
  assert.equal((await call('progress-save', { body: { id, revision: 1, patch: { completed: { bogus: true } } }, account: 'reader1' }))[0], 422);
  const [, merged] = await call('progress-save', { body: { id, revision: 1, patch: { completed: { topic: true }, notes: { topic: null } } }, account: 'reader1' });
  assert.equal(merged.revision, 2);
  assert.deepEqual(merged.progress.notes, {});
  assert.deepEqual(merged.progress.questions, { q1: true });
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
  const [createdBook, mediaBook] = await call('create', { body: { title: 'Media book', slug: 'media-book', templateId: savedTemplate.id } });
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
  assert.equal((await call('publish', { body: { id: mediaBook.id, revision: 1 } }))[0], 200);
  assert.equal((await call('media-public', { params: mediaParams, admin: false }))[0], 200);
  assert.equal((await call('media-public', { params: { ...mediaParams, slug: 'physics' }, admin: false }))[0], 404);
  const commerce = { id: mediaBook.id, revision: 2, readingAccess: 'restricted', pricePaise: 4100, permissions: 1 };
  assert.equal((await call('commerce', { body: commerce, admin: false }))[0], 401);
  assert.equal((await call('commerce', { body: { ...commerce, permissions: 2 } }))[0], 422);
  assert.equal((await call('commerce', { body: commerce }))[0], 200);
  assert.equal((await call('commerce', { body: commerce }))[0], 409);
  assert.equal((await call('media-public', { params: mediaParams, admin: false }))[0], 404);
  const lockedParams = { slug: 'media-book' };
  const [, locked] = await call('book', { params: lockedParams, admin: false, account: 'reader2' });
  assert.equal(locked.book.pricePaise, 4100);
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
  allowedReader = null;
  assert.equal((await call('topic', { params: restrictedTopicParams, account: 'reader1' }))[0], 404);
  assert.equal((await call('media-public', { params: mediaParams, account: 'reader1' }))[0], 404);
  assert.equal((await call('template-delete', { body: { id: savedTemplate.id, revision: 2 } }))[0], 200);
  const replacement = { title: 'Media book', slug: 'media-book', content };
  assert.equal((await call('save', { body: { id: mediaBook.id, revision: 3, book: replacement } }))[0], 200);
  assert.equal((await call('publish', { body: { id: mediaBook.id, revision: 4 } }))[0], 200);
  assert.equal((await call('media-retire', { params: mediaParams, body: {} }))[0], 409);
  const spare = (await call('media-upload', { raw: '<svg viewBox="0 0 1 1"><line x1="0" y1="0" x2="1" y2="1"/></svg>' }))[1].asset;
  assert.equal((await call('media-retire', { params: { asset: spare.id }, body: {} }))[0], 200);
  const retired = structuredClone(mediaContent);
  retired.units[0].topics[0].blocks.at(-1).assetId = spare.id;
  assert.equal((await call('create', { body: { title: 'Retired', slug: 'retired', content: retired } }))[0], 422);
  sql.close();
});
