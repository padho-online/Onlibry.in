import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { routeBooks } from './api.mjs';
import { bookSitemapRows, catalogBooks } from './discovery.mjs';

function createBookTestHarness() {
  const sql = new DatabaseSync(':memory:');
  const migrations = new URL('../subscriptionx/migrations/', import.meta.url);
  for (const name of readdirSync(migrations).filter(n => /^\d{4}_.+\.sql$/.test(n)).sort()) {
    sql.exec(readFileSync(new URL(name, migrations), 'utf8'));
  }
  const db = {
    prepare(statement) {
      const prepared = sql.prepare(statement);
      return {
        bind: (...params) => ({
          first: async () => prepared.get(...params),
          all: async () => ({ results: prepared.all(...params) }),
          run: async () => ({ meta: prepared.run(...params) }),
        }),
      };
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = [];
        for (const s of statements) results.push(await s.run());
        sql.exec('COMMIT');
        return results;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
  };
  const adminToken = 'admin-token';
  const call = (action, body = null, method = body ? 'POST' : 'GET') =>
    routeBooks(
      new Request('https://onlibry.test/api/books?action=' + action, {
        method,
        headers: {
          Authorization: 'Bearer ' + adminToken,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      {
        db,
        enabled: true,
        blocked: false,
        verifyAdmin: async () => ({ allowed: true, uid: 'admin-1' }),
        verifyIdentity: async () => ({ uid: 'admin-1' }),
      }
    );
  return { sql, db, call };
}

test('BookBulkX end-to-end reliability, price preservation, and content protection', async () => {
  const { sql, db, call } = createBookTestHarness();

  // 1. Create a book with units, topics, KaTeX, SVG, and MCQ blocks
  const bookContent = {
    schemaVersion: 1,
    bookType: 'textbook',
    units: [
      {
        id: 'unit-1',
        title: 'Unit 1',
        topics: [
          {
            id: 'topic-1',
            title: 'Topic 1',
            blocks: [
              { id: 'blk-1', type: 'paragraph', text: 'Formula $E = mc^2$' },
              { id: 'blk-2', type: 'svg', text: '<svg viewBox="0 0 10 10"><rect width="8" height="8"/></svg>' },
              {
                id: 'blk-3',
                type: 'mcq',
                text: 'Pick one',
                options: ['A', 'B'],
                correct: 0,
              },
            ],
          },
        ],
      },
    ],
  };

  let res = await call('create', {
    title: '=HYPERLINK("http://evil") Quantum Notes',
    slug: 'quantum-notes',
    category: 'Physics',
    description: 'Intro book',
    content: bookContent,
    metadata: { tags: ['physics'], subject: 'Physics' },
  });
  assert.equal(res.status, 201);
  const { id: bookId } = await res.json();

  // Set premium price ₹249 and publish
  let draftRes = await (await call(`draft&id=${bookId}`, null, 'GET')).json();
  res = await call('commerce', {
    id: bookId,
    revision: draftRes.book.revision,
    readingAccess: 'restricted',
    pricePaise: 24900,
    permissions: 3,
  });
  assert.equal(res.status, 200);
  draftRes = await (await call(`draft&id=${bookId}`, null, 'GET')).json();
  res = await call('publish', { id: bookId, revision: draftRes.book.revision });
  assert.equal(res.status, 200);

  // Add reader progress to verify preservation
  sql.prepare(`INSERT INTO books_account_progress (uid, book_id, state)
    VALUES ('user-1', ?, '{"percent":45}')`).run(bookId);

  // Create disposable draft book for archive/restore/delete
  res = await call('create', {
    title: 'Disposable Book',
    slug: 'disposable-book',
    category: 'Notes',
    content: bookContent,
  });
  const { id: delBookId } = await res.json();

  // 2. Canonical taxonomy
  res = await call('bulk-taxonomy-save', {
    field: 'university',
    value: 'Kakatiya University',
    aliases: ['KU', 'kakatiya univ'],
  });
  assert.equal(res.status, 200);

  // 3. Export & verify formula escaping and read-only counts
  res = await call('bulk-export', null, 'GET');
  assert.equal(res.status, 200);
  const exported = await res.json();
  assert.equal(exported.items.length, 2);
  const sheetBook = exported.sheetRows.find(b => b.id === bookId);
  assert.equal(sheetBook.title, '\'=HYPERLINK("http://evil") Quantum Notes');
  const item1 = exported.items.find(b => b.id === bookId);
  assert.equal(item1.unitCount, 1);
  assert.equal(item1.topicCount, 1);
  assert.equal(item1.questionCount, 1);
  assert.equal(item1.price, 249);

  // 4. Bulk update: blank cell preservation, taxonomy normalization, ADD_TAGS
  res = await call('bulk-apply', {
    rows: [
      {
        id: bookId,
        revision: item1.revision,
        operation: 'ADD_TAGS',
        title: 'Quantum Notes V2',
        university: 'ku',
        tags: 'Quantum, physics',
        category: '', // blank -> keep Physics
      },
    ],
    idempotencyKey: 'idem-book-1',
  });
  assert.equal(res.status, 200);
  const apply1 = await res.json();
  assert.equal(apply1.succeeded, 1);

  // Stale conflict check
  res = await call('bulk-preview', {
    rows: [{ id: bookId, revision: item1.revision, operation: 'UPDATE', title: 'Stale' }],
  });
  const stalePrev = await res.json();
  assert.equal(stalePrev.conflictCount, 1);

  // 5. MAKE_FREE preserves price in lastPricePaise, MAKE_PREMIUM restores 24900!
  res = await call('bulk-apply', {
    rows: [{ id: bookId, operation: 'MAKE_FREE' }],
    idempotencyKey: 'idem-book-free',
  });
  assert.equal((await res.json()).succeeded, 1);
  let rowAfterFree = sql.prepare('SELECT reading_access, sale_price_paise, metadata FROM books_catalog WHERE id = ?').get(bookId);
  assert.equal(rowAfterFree.reading_access, 'free');
  assert.equal(rowAfterFree.sale_price_paise, 0);
  assert.equal(JSON.parse(rowAfterFree.metadata).lastPricePaise, 24900);

  res = await call('bulk-apply', {
    rows: [{ id: bookId, operation: 'MAKE_PREMIUM' }],
    idempotencyKey: 'idem-book-prem',
  });
  assert.equal((await res.json()).succeeded, 1);
  let rowAfterPrem = sql.prepare('SELECT reading_access, sale_price_paise FROM books_catalog WHERE id = ?').get(bookId);
  assert.equal(rowAfterPrem.reading_access, 'restricted');
  assert.equal(rowAfterPrem.sale_price_paise, 24900);

  // 6. HIDE removes from public catalogBooks & sitemap, SHOW restores
  res = await call('bulk-apply', {
    rows: [{ id: bookId, operation: 'HIDE' }],
    idempotencyKey: 'idem-book-hide',
  });
  assert.equal((await res.json()).succeeded, 1);
  const query = (s, ...p) => db.prepare(s).bind(...p);
  const hiddenCatalog = await catalogBooks({ query, params: new URLSearchParams(), pageSize: 24, reject: (c, m) => { throw Error(m); } });
  assert.equal(hiddenCatalog.books.some(b => b.id === bookId), false);
  const hiddenSitemap = await bookSitemapRows(db);
  assert.equal(hiddenSitemap.some(r => r.path === '/books/quantum-notes'), false);

  res = await call('bulk-apply', {
    rows: [{ id: bookId, operation: 'SHOW' }],
    idempotencyKey: 'idem-book-show',
  });
  assert.equal((await res.json()).succeeded, 1);
  const shownCatalog = await catalogBooks({ query, params: new URLSearchParams(), pageSize: 24, reject: (c, m) => { throw Error(m); } });
  assert.equal(shownCatalog.books.some(b => b.id === bookId), true);

  // 7. Verify book content IDs and reader progress are 100% intact
  const updatedBookRow = sql.prepare('SELECT draft FROM books_catalog WHERE id = ?').get(bookId);
  const parsedDraft = JSON.parse(updatedBookRow.draft);
  assert.equal(parsedDraft.units[0].id, 'unit-1');
  assert.equal(parsedDraft.units[0].topics[0].id, 'topic-1');
  assert.equal(parsedDraft.units[0].topics[0].blocks[0].id, 'blk-1');
  const progressRow = sql.prepare('SELECT state FROM books_account_progress WHERE book_id = ?').get(bookId);
  assert.equal(progressRow.state, '{"percent":45}');

  // 8. Protected deletion: book with progress/published fails, disposable draft succeeds
  res = await call('bulk-apply', {
    rows: [
      { id: bookId, operation: 'DELETE', confirmation: 'quantum-notes' },
      { id: delBookId, operation: 'DELETE', confirmation: 'disposable-book' },
    ],
    idempotencyKey: 'idem-book-del',
  });
  const delRes = await res.json();
  assert.equal(delRes.failed, 1);
  assert.equal(delRes.succeeded, 1);

  // 9. Rollback
  res = await call('bulk-history', null, 'GET');
  const hist = await res.json();
  const backup = hist.backups.find(b => b.book_id === bookId);
  assert.ok(backup);
  res = await call('bulk-rollback', { backupId: backup.id });
  assert.equal(res.status, 200);
});
