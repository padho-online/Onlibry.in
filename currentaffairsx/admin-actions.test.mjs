// CurrentAffairsX admin API regression: revisions that never unpublish live
// content, explicit confirmation for unpublishing, structured state errors,
// keyset logs and active-tab reads. In-memory SQLite only.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.js';

function openDatabase() {
  const sql = new DatabaseSync(':memory:');
  for (const file of ['schema.sql', 'migration-v5.sql', 'migration-daily-generation.sql', 'migration-retention.sql', 'migration-canonical-v6.sql']) {
    sql.exec(readFileSync(new URL(file, import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
  }
  const db = {
    prepare(query) {
      const bind = (...args) => ({
        first: async () => sql.prepare(query).get(...args) ?? null,
        all: async () => ({ results: sql.prepare(query).all(...args) }),
        run: async () => ({ meta: { changes: sql.prepare(query).run(...args).changes } })
      });
      return { ...bind(), bind };
    },
    batch: async (statements) => {
      sql.exec('BEGIN');
      try {
        const results = await Promise.all(statements.map((statement) => statement.run()));
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    }
  };
  return { sql, db };
}

const { sql, db } = openDatabase();
const SECRET = 'cax_admin_local_test';
const env = { DB: db, ADMIN_SECRET: SECRET };
const ctx = { waitUntil() {} };

async function api(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) headers.Authorization = 'Bearer ' + SECRET;
  const response = await worker.fetch(new Request('https://cax.test' + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  }), env, ctx);
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: response.status, data };
}

const post = (payload) => api('/admin', { method: 'POST', body: payload });

function insertArticle({ id, slug, title = 'Article ' + id, status = 'draft', published = null, scheduled = null, category = 'Polity & Governance' }) {
  sql.prepare(`INSERT INTO articles(id,slug,title,description,category,body,mcqs,source,status,scheduled,published,updated)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`)
    .run(id, slug, title, 'Description ' + id, category, '## Body\n\nContent for ' + id, '[]', 'admin', status, scheduled, published);
}
function insertRelease(id, status = 'new') {
  sql.prepare('INSERT INTO releases(id,url,title,status) VALUES(?,?,?,?)')
    .run(id, 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=' + id, 'Release ' + id, status);
}

insertArticle({ id: 'pub1', slug: 'published-one', title: 'Published One', status: 'published', published: '2026-12-01 10:00:00' });
insertRelease('pub1', 'generated');
insertArticle({ id: 'draft1', slug: 'draft-one', title: 'Draft One', status: 'draft' });
insertRelease('draft1', 'generated');
insertArticle({ id: 'draft2', slug: 'draft-two', title: 'Draft Two', status: 'draft' });
insertRelease('draft2', 'generated');
insertArticle({ id: 'approved1', slug: 'approved-one', title: 'Approved One', status: 'approved' });
insertRelease('approved1', 'generated');
insertArticle({ id: 'scheduled1', slug: 'scheduled-one', title: 'Scheduled One', status: 'scheduled', scheduled: '2027-01-01T10:00:00.000Z' });
insertRelease('scheduled1', 'generated');
insertRelease('new1', 'new');
insertRelease('ignored1', 'ignored');
for (let i = 1; i <= 45; i += 1) sql.prepare('INSERT INTO logs(message) VALUES(?)').run('log entry ' + i);

// Authorization is enforced.
let result = await api('/admin?view=active', { auth: false });
assert.equal(result.status, 401);
assert.equal(result.data.code, 'UNAUTHORIZED');

// Keyset log pagination: no duplicate rows, nextBefore advances, final page
// reports null. Only 50 rows by default even when more exist.
sql.exec('BEGIN');
for (let i = 46; i <= 70; i += 1) sql.prepare('INSERT INTO logs(message) VALUES(?)').run('log entry ' + i);
sql.exec('COMMIT');
result = await api('/admin?view=logs&limit=20');
assert.equal(result.status, 200);
assert.equal(result.data.logs.length, 20);
assert.equal(typeof result.data.nextBefore, 'number');
assert.ok(result.data.logs.every((row) => row.message.startsWith('log entry')));
let allLogIds = new Set(result.data.logs.map((row) => row.id));
let before = result.data.nextBefore;
for (let guard = 0; guard < 10 && before; guard += 1) {
  const page = await api(`/admin?view=logs&limit=20&before=${before}`);
  assert.equal(page.status, 200);
  assert.ok(page.data.logs.every((row) => row.id < before));
  assert.ok(page.data.logs.every((row) => !allLogIds.has(row.id)));
  for (const row of page.data.logs) allLogIds.add(row.id);
  before = page.data.nextBefore;
  if (!before) break;
}
assert.equal(allLogIds.size, 70);
const defaultGet = await api('/admin');
assert.equal(defaultGet.status, 200);
assert.equal(defaultGet.data.bounded, true);
assert.equal(defaultGet.data.logs.length, 50);
let automation = await api('/admin?view=automation');
assert.equal(automation.status, 200);
assert.ok(automation.data.settings);
assert.ok(automation.data.counts);
assert.ok(automation.data.generation);

// Editing a published article stores a private revision. Live content, slug,
// publication date and analytics identity stay unchanged and public.
const liveBefore = { ...sql.prepare("SELECT * FROM articles WHERE id='pub1'").get() };
result = await post({
  action: 'save', id: 'pub1', title: 'Updated Published', description: 'Updated description',
  body: '## Updated\n\nUpdated body', category: 'Polity & Governance', mcqs: []
});
assert.equal(result.status, 200);
assert.deepEqual(result.data, { ok: true, success: true, revision: true, published: true });
let live = sql.prepare("SELECT * FROM articles WHERE id='pub1'").get();
assert.equal(live.title, 'Published One');
assert.equal(live.status, 'published');
assert.equal(live.published, liveBefore.published);
assert.equal(live.slug, 'published-one');
let draftRow = sql.prepare("SELECT * FROM article_drafts WHERE article_id='pub1'").get();
assert.equal(draftRow.title, 'Updated Published');
let detail = await api('/admin?view=detail&id=pub1');
assert.equal(detail.data.article.title, 'Published One');
assert.equal(detail.data.draft.title, 'Updated Published');
let publicArticle = await api('/public?slug=published-one');
assert.equal(publicArticle.status, 200);
assert.equal(publicArticle.data.title, 'Published One');
const publishedList = await api('/admin?view=published&limit=20');
assert.equal(publishedList.data.items.find((row) => row.id === 'pub1').has_draft, 1);
let versions = sql.prepare("SELECT COUNT(*) AS c FROM versions WHERE article_id='pub1'").get().c;
assert.equal(versions, 1);

// Publishing the revision promotes fields while keeping the stable published
// date and slug, and removes the private revision.
result = await post({ action: 'publish', id: 'pub1' });
assert.equal(result.status, 200);
assert.deepEqual(result.data, { ok: true, success: true, revision: true });
live = sql.prepare("SELECT * FROM articles WHERE id='pub1'").get();
assert.equal(live.title, 'Updated Published');
assert.equal(live.status, 'published');
assert.equal(live.published, liveBefore.published);
assert.equal(live.slug, 'published-one');
assert.equal(sql.prepare("SELECT COUNT(*) AS c FROM article_drafts WHERE article_id='pub1'").get().c, 0);
publicArticle = await api('/public?slug=published-one');
assert.equal(publicArticle.data.title, 'Updated Published');
result = await post({ action: 'publish', id: 'pub1' });
assert.equal(result.status, 409);
assert.equal(result.data.code, 'ALREADY_PUBLISHED');

// Restoring on a published article also writes a private revision instead of
// replacing or unpublishing live content; discard removes it.
result = await post({
  action: 'save', id: 'pub1', title: 'Second Revision', description: 'd2', body: 'b2',
  category: 'Polity & Governance', mcqs: []
});
assert.equal(result.data.revision, true);
result = await post({ action: 'restore', id: 'pub1' });
assert.equal(result.status, 200);
assert.equal(result.data.revision, true);
assert.equal(result.data.published, true);
assert.equal(sql.prepare("SELECT title FROM articles WHERE id='pub1'").get().title, 'Updated Published');
assert.equal(sql.prepare("SELECT title FROM article_drafts WHERE article_id='pub1'").get().title, 'Updated Published');
result = await post({ action: 'discard_revision', id: 'pub1' });
assert.equal(result.status, 200);
assert.equal(sql.prepare("SELECT COUNT(*) AS c FROM article_drafts WHERE article_id='pub1'").get().c, 0);
result = await post({ action: 'discard_revision', id: 'pub1' });
assert.equal(result.status, 404);
assert.equal(result.data.code, 'NOT_FOUND');

// Draft save updates in place, and restore uses the latest version snapshot.
sql.prepare('INSERT INTO versions(article_id,snapshot) VALUES(?,?)').run('draft1',
  JSON.stringify({ ...sql.prepare("SELECT * FROM articles WHERE id='draft1'").get(), title: 'Restored Draft' }));
result = await post({ action: 'restore', id: 'draft1' });
assert.equal(result.status, 200);
assert.equal(result.data.revision, undefined);
assert.equal(sql.prepare("SELECT title FROM articles WHERE id='draft1'").get().title, 'Restored Draft');
result = await post({
  action: 'save', id: 'draft1', title: 'Draft One Edited', description: 'd', body: 'b',
  category: 'Polity & Governance', mcqs: []
});
assert.equal(result.status, 200);
assert.equal(sql.prepare("SELECT title FROM articles WHERE id='draft1'").get().title, 'Draft One Edited');
result = await post({ action: 'save', id: 'draft1', title: '', description: 'd', body: 'b' });
assert.equal(result.status, 400);
assert.equal(result.data.code, 'VALIDATION');
result = await post({ action: 'save', id: 'draft1', title: 'T', description: 'd', body: 'b', mcqs: 'not-json' });
assert.equal(result.status, 400);
assert.equal(result.data.code, 'INVALID_MCQS');
result = await post({ action: 'save', id: 'missing', title: 'T', description: 'd', body: 'b' });
assert.equal(result.status, 404);
assert.equal(result.data.code, 'NOT_FOUND');

// Approve, schedule, publish and unpublish state errors are actionable.
result = await post({ action: 'approve', id: 'draft1' });
assert.equal(result.status, 200);
result = await post({ action: 'approve', id: 'draft1' });
assert.equal(result.status, 409);
assert.equal(result.data.code, 'INVALID_STATE_APPROVED');
result = await post({ action: 'publish', id: 'draft1' });
assert.equal(result.status, 200);
assert.equal(sql.prepare("SELECT status FROM articles WHERE id='draft1'").get().status, 'published');
assert.equal(sql.prepare("SELECT published FROM articles WHERE id='draft1'").get().published !== null, true);

result = await post({ action: 'schedule', id: 'draft2', date: '2027-02-01T10:00:00.000Z' });
assert.equal(result.status, 409);
assert.equal(result.data.code, 'INVALID_STATE_DRAFT');
result = await post({ action: 'approve', id: 'draft2' });
assert.equal(result.status, 200);
result = await post({ action: 'schedule', id: 'draft2', date: '2020-01-01T00:00:00.000Z' });
assert.equal(result.status, 400);
assert.equal(result.data.code, 'INVALID_DATE');
result = await post({ action: 'schedule', id: 'draft2', date: '2027-02-01T10:00:00.000Z' });
assert.equal(result.status, 200);
const scheduled = sql.prepare("SELECT status,scheduled FROM articles WHERE id='draft2'").get();
assert.equal(scheduled.status, 'scheduled');
assert.equal(scheduled.scheduled, '2027-02-01T10:00:00.000Z');
result = await post({ action: 'schedule', id: 'draft2', date: '2027-02-01T10:00:00.000Z' });
assert.equal(result.status, 409);

result = await post({ action: 'publish', id: 'draft2' });
assert.equal(result.status, 200);
result = await post({ action: 'unpublish', id: 'draft2' });
assert.equal(result.status, 400);
assert.equal(result.data.code, 'CONFIRMATION_REQUIRED');
result = await post({ action: 'unpublish', id: 'draft2', confirm: false });
assert.equal(result.status, 400);
assert.equal(result.data.code, 'CONFIRMATION_REQUIRED');
assert.equal(sql.prepare("SELECT status FROM articles WHERE id='draft2'").get().status, 'published');
result = await post({ action: 'unpublish', id: 'draft2', confirm: true });
assert.equal(result.status, 200);
assert.equal(sql.prepare("SELECT status FROM articles WHERE id='draft2'").get().status, 'draft');
result = await post({ action: 'unpublish', id: 'draft2', confirm: true });
assert.equal(result.status, 409);
assert.equal(result.data.code, 'INVALID_STATE_DRAFT');

// Create returns stable id/slug and validates required fields and MCQs.
result = await post({ action: 'create', title: '', description: 'd', body: 'b' });
assert.equal(result.status, 400);
assert.equal(result.data.code, 'VALIDATION');
result = await post({ action: 'create', title: 'Exam Update', description: 'd', body: 'b', mcqs: [{ question: 'q', options: ['a', 'a', 'b', 'c'], answer: 'a', explanation: 'e' }] });
assert.equal(result.status, 400);
assert.equal(result.data.code, 'INVALID_MCQS');
result = await post({
  action: 'create', title: 'Exam Update 2027', description: 'd', body: '## Body', category: 'Polity & Governance',
  mcqs: [{ question: 'q', options: ['a', 'b', 'c', 'd'], answer: 'a', explanation: 'e' }]
});
assert.equal(result.status, 200);
assert.equal(result.data.ok, true);
assert.match(result.data.id, /^ca_/);
assert.ok(result.data.slug.startsWith('exam-update-2027-'));
assert.equal(sql.prepare('SELECT status FROM articles WHERE id=?').get(result.data.id).status, 'draft');

// Ignore/retry enforce transitions and return not found for missing rows.
result = await post({ action: 'ignore', id: 'new1' });
assert.equal(result.status, 200);
assert.equal(sql.prepare("SELECT status FROM releases WHERE id='new1'").get().status, 'ignored');
result = await post({ action: 'ignore', id: 'new1' });
assert.equal(result.status, 409);
assert.equal(result.data.code, 'INVALID_STATE_IGNORED');
result = await post({ action: 'ignore', id: 'missing' });
assert.equal(result.status, 404);
result = await post({ action: 'ignore', id: 'pub1' });
assert.equal(result.status, 409);
result = await post({ action: 'retry', id: 'ignored1' });
assert.equal(result.status, 200);
assert.equal(sql.prepare("SELECT status FROM releases WHERE id='ignored1'").get().status, 'new');
result = await post({ action: 'retry', id: 'pub1' });
assert.equal(result.status, 409);
assert.equal(result.data.code, 'INVALID_STATE_GENERATED');
result = await post({ action: 'retry', id: 'missing' });
assert.equal(result.status, 404);
result = await post({ action: 'not_real', id: 'pub1' });
assert.equal(result.status, 400);
assert.equal(result.data.code, 'UNKNOWN_ACTION');

// Detail view returns both live and private revision records.
detail = await api('/admin?view=detail&id=pub1');
assert.equal(detail.status, 200);
assert.equal(detail.data.article.id, 'pub1');
assert.equal(detail.data.draft, null);

console.log('CurrentAffairsX admin revisions, errors, logs and active-tab tests passed');
