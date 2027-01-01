import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import {
  backfillCollections,
  fileCollections,
  refreshCollectionsForFile,
  verifyCollectionEquivalence,
} from './file-collections.js';
import catalogWorker from './worker.js';

function makeDb(sqlite) {
  let statements = 0;
  return {
    getStatements: () => statements,
    resetStatements: () => { statements = 0; },
    prepare(sql) {
      const runStmt = (args) => {
        const stmt = sqlite.prepare(sql);
        return {
          all: () => { statements++; return { results: stmt.all(...args) }; },
          first: () => { statements++; return stmt.get(...args) ?? null; },
          run: () => {
            statements++;
            return /^WITH |^SELECT /i.test(sql.trim())
              ? { results: stmt.all(...args) }
              : { meta: stmt.run(...args) };
          },
        };
      };
      return {
        bind: (...args) => runStmt(args),
        all: () => runStmt([]).all(),
        first: () => runStmt([]).first(),
        run: () => runStmt([]).run(),
      };
    },
    batch(stmts) {
      sqlite.exec('BEGIN');
      try {
        const out = stmts.map(s => s.run());
        sqlite.exec('COMMIT');
        return out;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

function seedCatalog(sqlite, fileCount) {
  sqlite.exec(`
    CREATE TABLE files (
      id TEXT PRIMARY KEY, name TEXT, size INTEGER, mime_type TEXT, price INTEGER,
      is_premium INTEGER, show_on_website INTEGER, tags TEXT, cloudflare_key TEXT,
      category TEXT, created_at TEXT, updated_at TEXT, status TEXT
    );
    CREATE TABLE file_folder_membership(file_id TEXT, folder_id TEXT, PRIMARY KEY(file_id, folder_id));
    CREATE TABLE user_saved(user_id TEXT, file_id TEXT, saved_at INTEGER, action TEXT);
    CREATE TABLE notifications (id TEXT PRIMARY KEY, title TEXT, content TEXT, status TEXT, views INTEGER DEFAULT 0, category_id TEXT, is_pinned INTEGER DEFAULT 0, published_at TEXT);
    CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT, slug TEXT, color TEXT, icon TEXT, is_active INTEGER, "order" INTEGER);
  `);
  sqlite.exec(readFileSync(new URL('./migration-query-cost.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('./migration-file-collections.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('./migration-file-collections-v2.sql', import.meta.url), 'utf8'));

  const insFile = sqlite.prepare("INSERT INTO files VALUES (?, ?, 1024, 'application/pdf', ?, ?, 1, ?, ?, ?, '2026-01-01', '2026-01-01', 'active')");
  sqlite.exec('BEGIN');
  for (let i = 1; i <= fileCount; i++) {
    const pad = String(i).padStart(6, '0');
    const premium = i % 3 === 0 ? 1 : 0;
    const price = premium ? 49 : 0;
    const tags = i % 5 === 0 ? 'CPGET,Maths,PYQ' : i % 2 === 0 ? 'ICET,Notes' : 'General,Study';
    const cat = i % 5 === 0 ? 'CPGET' : 'General';
    insFile.run(`f-${pad}`, `File ${pad}`, price, premium, tags, `f-${pad}`, cat);
  }
  sqlite.exec('COMMIT');

  // Seed 8 collections (manual, dynamic, hybrid, include/require/exclude)
  const insCol = sqlite.prepare(`INSERT INTO file_collections
    (id, slug, name, description, category, parent_id, mode, match_mode, access_filter, published, featured, pinned, position, thumbnail, icon, accent, seo_title, seo_description, revision, created_at, updated_at)
    VALUES (?, ?, ?, '', 'Test', NULL, ?, ?, ?, 1, 0, 0, ?, '', '', '', '', '', 'r1', '2026-01-01', '2026-01-01')`);
  const insTag = sqlite.prepare('INSERT INTO file_collection_tags VALUES (?, ?, ?)');
  const insExp = sqlite.prepare('INSERT INTO file_collection_files VALUES (?, ?, ?, ?)');

  insCol.run('c-manual', 'manual-col', 'Manual', 'manual', 'all', 'all', 1);
  insExp.run('c-manual', 'f-000001', 0, 0);
  insExp.run('c-manual', 'f-000003', 0, 1);

  insCol.run('c-dyn-all', 'dyn-all', 'Dyn All', 'dynamic', 'all', 'all', 2);
  insTag.run('c-dyn-all', 'cpget', 'include');
  insTag.run('c-dyn-all', 'mathematics', 'require');

  insCol.run('c-dyn-paid', 'dyn-paid', 'Dyn Paid', 'dynamic', 'any', 'paid', 3);
  insTag.run('c-dyn-paid', 'cpget', 'include');
  insTag.run('c-dyn-paid', 'icet', 'include');

  insCol.run('c-hybrid', 'hybrid-col', 'Hybrid', 'hybrid', 'all', 'all', 4);
  insExp.run('c-hybrid', 'f-000002', 0, 0);
  insExp.run('c-hybrid', 'f-000005', 1, 0); // excluded
  insTag.run('c-hybrid', 'cpget', 'include');
  insTag.run('c-hybrid', 'notes', 'exclude');
}

test('Phase 2 FileCollectionsX backfill, equivalence, and incremental file refresh', async () => {
  const sqlite = new DatabaseSync(':memory:');
  seedCatalog(sqlite, 1326);
  const db = makeDb(sqlite);

  // Backfill in bounded chunks of 2
  let cursor = '';
  let totalProcessed = 0;
  while (true) {
    const res = await backfillCollections(db, { cursor, limit: 2 });
    totalProcessed += res.processed;
    if (res.done) break;
    cursor = res.nextCursor;
  }
  assert.equal(totalProcessed, 4);

  for (const cid of ['c-manual', 'c-dyn-all', 'c-dyn-paid', 'c-hybrid']) {
    const eq = await verifyCollectionEquivalence(db, cid);
    assert.equal(eq.ok, true, `Equivalence failed for ${cid}: ${JSON.stringify(eq)}`);
  }

  // Mutate a file: change f-000001 tags to CPGET,Maths (adds to c-dyn-all and c-hybrid)
  sqlite.prepare("UPDATE files SET tags='CPGET,Maths', is_premium=1, price=99 WHERE id='f-000001'").run();
  const refreshed = await refreshCollectionsForFile(db, 'f-000001', 'General,Study');
  assert.ok(refreshed >= 2);
  for (const cid of ['c-manual', 'c-dyn-all', 'c-dyn-paid', 'c-hybrid']) {
    const eq = await verifyCollectionEquivalence(db, cid);
    assert.equal(eq.ok, true, `Post-mutation equivalence failed for ${cid}: ${JSON.stringify(eq)}`);
  }

  // Unpublish f-000001
  sqlite.prepare("UPDATE files SET show_on_website=0 WHERE id='f-000001'").run();
  await refreshCollectionsForFile(db, 'f-000001');
  for (const cid of ['c-manual', 'c-dyn-all', 'c-dyn-paid', 'c-hybrid']) {
    const eq = await verifyCollectionEquivalence(db, cid);
    assert.equal(eq.ok, true, `Post-hide equivalence failed for ${cid}: ${JSON.stringify(eq)}`);
  }
});

test('Phase 2 benchmarks across 1326, 5000, 10000, and 50000 files', async () => {
  for (const size of [1326, 5000, 10000, 50000]) {
    const sqlite = new DatabaseSync(':memory:');
    seedCatalog(sqlite, size);
    const db = makeDb(sqlite);

    // Measure index() BEFORE backfill (CTE path)
    db.resetStatements();
    const t0 = performance.now();
    const cteRes = await fileCollections(new Request('https://catalog.internal/api/collections'), db, new URL('https://catalog.internal/api/collections'), false);
    const cteMs = performance.now() - t0;
    const cteData = await cteRes.json();

    // Backfill
    const tb0 = performance.now();
    await backfillCollections(db, { cursor: '', limit: 10 });
    const backfillMs = performance.now() - tb0;

    // Measure index() AFTER backfill (materialized path)
    db.resetStatements();
    const t1 = performance.now();
    const matRes = await fileCollections(new Request('https://catalog.internal/api/collections'), db, new URL('https://catalog.internal/api/collections'), false);
    const matMs = performance.now() - t1;
    const matData = await matRes.json();

    assert.equal(matData.collections.length, cteData.collections.length);
    for (let i = 0; i < matData.collections.length; i++) {
      assert.equal(matData.collections[i].total, cteData.collections[i].total);
      assert.equal(matData.collections[i].free, cteData.collections[i].free);
      assert.equal(matData.collections[i].paid, cteData.collections[i].paid);
    }

    // Measure /api/files OFFSET vs cursor on last page
    const lastPage = Math.ceil(size / 1000);
    const offRes = await catalogWorker.fetch(new Request(`https://catalog.internal/api/files?page=${lastPage}&limit=1000&fresh=1`), { DB: db });
    const offJson = await offRes.json();
    assert.equal(offJson.success, true);

    const p1Res = await catalogWorker.fetch(new Request('https://catalog.internal/api/files?page=1&limit=1000&fresh=1'), { DB: db });
    const p1Json = await p1Res.json();
    assert.ok(p1Json.pagination.nextCursor);

    console.log(`BENCH size=${size}: cteMs=${cteMs.toFixed(2)} matMs=${matMs.toFixed(2)} backfillMs=${backfillMs.toFixed(2)} lastPageRows=${offJson.files.length}`);
  }
});

test('Phase 2 notice view deduplication and burst rate limiting', async () => {
  const sqlite = new DatabaseSync(':memory:');
  seedCatalog(sqlite, 10);
  sqlite.prepare("INSERT INTO notifications VALUES ('n1', 'Pub', 'Body', 'published', 5, 'c1', 0, '2026-01-01')").run();
  sqlite.prepare("INSERT INTO notifications VALUES ('n2', 'Draft', 'Body', 'draft', 0, 'c1', 0, '2026-01-01')").run();
  const db = makeDb(sqlite);

  const memCache = new Map();
  globalThis.caches = {
    default: {
      async match(req) {
        const key = typeof req === 'string' ? req : req.url;
        const entry = memCache.get(key);
        return entry ? entry.clone() : undefined;
      },
      async put(req, res) {
        const key = typeof req === 'string' ? req : req.url;
        memCache.set(key, res.clone());
      },
      async delete(req) {
        const key = typeof req === 'string' ? req : req.url;
        return memCache.delete(key);
      },
    },
  };

  // First view on published notice -> counted=true
  const r1 = await catalogWorker.fetch(new Request('https://catalog.internal/api/notifications/n1/view', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '1.2.3.4', 'User-Agent': 'TestBrowser' },
  }), { DB: db });
  const d1 = await r1.json();
  assert.equal(d1.counted, true);
  assert.equal(sqlite.prepare("SELECT views FROM notifications WHERE id='n1'").get().views, 6);

  // Second view from same visitor -> deduplicated
  const r2 = await catalogWorker.fetch(new Request('https://catalog.internal/api/notifications/n1/view', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '1.2.3.4', 'User-Agent': 'TestBrowser' },
  }), { DB: db });
  const d2 = await r2.json();
  assert.equal(d2.deduplicated, true);
  assert.equal(d2.counted, false);
  assert.equal(sqlite.prepare("SELECT views FROM notifications WHERE id='n1'").get().views, 6);

  // Draft notice -> not counted
  const rDraft = await catalogWorker.fetch(new Request('https://catalog.internal/api/notifications/n2/view', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '1.2.3.4', 'User-Agent': 'TestBrowser' },
  }), { DB: db });
  const dDraft = await rDraft.json();
  assert.equal(dDraft.counted, false);
  assert.equal(sqlite.prepare("SELECT views FROM notifications WHERE id='n2'").get().views, 0);

  // Burst 10 different notices -> 11th returns 429
  for (let i = 1; i <= 9; i++) {
    await catalogWorker.fetch(new Request(`https://catalog.internal/api/notifications/n-${i}/view`, {
      method: 'POST',
      headers: { 'CF-Connecting-IP': '1.2.3.4', 'User-Agent': 'TestBrowser' },
    }), { DB: db });
  }
  const r429 = await catalogWorker.fetch(new Request('https://catalog.internal/api/notifications/n-11/view', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '1.2.3.4', 'User-Agent': 'TestBrowser' },
  }), { DB: db });
  assert.equal(r429.status, 429);
});

test('Phase 2 Bug 1 fix: admin file deletion refreshes affected collection counts accurately', async () => {
  const sqlite = new DatabaseSync(':memory:');
  seedCatalog(sqlite, 10);
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS user_purchases (user_id TEXT, file_id TEXT);
    CREATE TABLE IF NOT EXISTS cart_logs (user_id TEXT, file_id TEXT);
    CREATE TABLE IF NOT EXISTS catalog_deleted_files (id TEXT PRIMARY KEY, cloudflare_key TEXT, deleted_at TEXT, reason TEXT);
  `);
  const db = makeDb(sqlite);
  // Backfill only 3 of 4 collections (leave c-hybrid unbackfilled to test partial backfill)
  await backfillCollections(db, { cursor: '', limit: 3 });

  // f-000005 is paid (i=5? i%3!==0 so free) and has tags CPGET,Maths,PYQ -> in c-dyn-all.
  // Also add f-000005 to c-manual explicitly and make f-000003 (paid) in c-manual.
  sqlite.prepare("INSERT OR IGNORE INTO file_collection_files VALUES ('c-manual', 'f-000005', 0, 2)").run();
  await backfillCollections(db, { cursor: '', limit: 3 });

  const env = { DB: db, ADMIN_SECRET_KEY: 'test-admin-secret-key' };
  const delRes = await catalogWorker.fetch(new Request('https://catalog.internal/api/admin/files/f-000005', {
    method: 'DELETE',
    headers: { 'X-Admin-Key': 'test-admin-secret-key' },
  }), env);
  assert.equal(delRes.status, 200);
  const delJson = await delRes.json();
  assert.equal(delJson.deleted, true);

  for (const cid of ['c-manual', 'c-dyn-all', 'c-dyn-paid']) {
    const eq = await verifyCollectionEquivalence(db, cid);
    assert.equal(eq.ok, true, `Post-delete equivalence failed for ${cid}: ${JSON.stringify(eq)}`);
  }

  // Delete final remaining files from c-manual (f-000001 and f-000003) -> total=0, free=0, paid=0
  for (const fid of ['f-000001', 'f-000003']) {
    const res = await catalogWorker.fetch(new Request(`https://catalog.internal/api/admin/files/${fid}`, {
      method: 'DELETE',
      headers: { 'X-Admin-Key': 'test-admin-secret-key' },
    }), env);
    assert.equal(res.status, 200);
  }
  const manualCounts = sqlite.prepare("SELECT total, free, paid FROM file_collection_counts WHERE collection_id='c-manual'").get();
  assert.deepEqual({ ...manualCounts }, { total: 0, free: 0, paid: 0 });
  const eqManualEmpty = await verifyCollectionEquivalence(db, 'c-manual');
  assert.equal(eqManualEmpty.ok, true);
});

test('Phase 2 Bug 2 fix: row-value cursor uses indexed SEARCH and handles duplicates & deep pages', async () => {
  const sqlite = new DatabaseSync(':memory:');
  seedCatalog(sqlite, 1326);
  // Insert duplicate names across free/paid
  sqlite.prepare("INSERT INTO files VALUES ('dup-1', 'Duplicate Name', 1024, 'application/pdf', 0, 0, 1, 'General', 'dup-1', 'General', '2026-01-01', '2026-01-01', 'active')").run();
  sqlite.prepare("INSERT INTO files VALUES ('dup-2', 'Duplicate Name', 1024, 'application/pdf', 0, 0, 1, 'General', 'dup-2', 'General', '2026-01-01', '2026-01-01', 'active')").run();

  const plan = sqlite.prepare('EXPLAIN QUERY PLAN SELECT * FROM files WHERE show_on_website = 1 AND (is_premium, name, id) > (?, ?, ?) ORDER BY is_premium ASC, name ASC, id ASC LIMIT 21').all(0, 'Duplicate Name', 'dup-1');
  const planText = plan.map(r => r.detail).join(' ');
  assert.match(planText, /SEARCH files USING INDEX files_visible_order/);
  assert.doesNotMatch(planText, /SCAN files/);

  const db = makeDb(sqlite);
  // Walk all pages using cursor (limit=500) and verify zero duplicates and exact total
  const seen = new Set();
  let cursor = '';
  let page = 1;
  while (true) {
    const q = new URLSearchParams({ page: String(page), limit: '500', fresh: '1', ...(cursor ? { cursor } : {}) });
    const res = await catalogWorker.fetch(new Request(`https://catalog.internal/api/files?${q}`), { DB: db });
    const data = await res.json();
    assert.equal(data.success, true);
    for (const f of data.files) {
      assert.equal(seen.has(f.id), false, `Duplicate file ${f.id} across cursor pages`);
      seen.add(f.id);
    }
    if (!data.pagination.hasNext) break;
    cursor = data.pagination.nextCursor;
    assert.ok(cursor);
    page++;
  }
  assert.equal(seen.size, 1328);

  // Malformed cursor safely falls back to page=1 without crashing
  const badRes = await catalogWorker.fetch(new Request('https://catalog.internal/api/files?page=1&limit=10&fresh=1&cursor=not-valid-base64!!!'), { DB: db });
  assert.equal(badRes.status, 200);
  const badData = await badRes.json();
  assert.equal(badData.files.length, 10);
});

