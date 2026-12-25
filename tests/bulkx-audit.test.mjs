import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import vm from 'node:vm';
import examWorker from '../examenginex/worker.js';
import { routeBooks } from '../booksenginex/api.mjs';

function makeD1(sql) {
  return {
    prepare(statement) {
      const prepared = sql.prepare(statement);
      return {
        bind: (...params) => ({
          first: async () => prepared.get(...params) || null,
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
}

test('Migrations 0011 and 0034 are backward-compatible and preserve existing data', async () => {
  // ExamEngineX 0001..0010 -> populate -> apply 0011
  const examSql = new DatabaseSync(':memory:');
  for (const file of [
    '0001_exams.sql', '0002_mockcreator.sql', '0003_explanation_batches.sql',
    '0004_legacy_result_guard.sql', '0005_ondemand_explanations.sql', '0006_explanation_run_claim.sql',
    '0007_user_activity.sql', '0008_exam_archives.sql', '0009_published_question_counts.sql',
    '0010_deleted_drafts.sql',
  ]) {
    examSql.exec(readFileSync(new URL('../examenginex/migrations/' + file, import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
  }
  examSql.prepare("INSERT INTO exam_papers (kind, id, slug, title, free) VALUES ('mock', 'p1', 'p1', 'Existing Mock', 1)").run();
  examSql.exec(readFileSync(new URL('../examenginex/migrations/0011_exambulkx.sql', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
  assert.equal(examSql.prepare('SELECT title FROM exam_papers WHERE id = ?').get('p1').title, 'Existing Mock');

  // BooksEngineX 0001..0033 -> populate -> apply 0034
  const bookSql = new DatabaseSync(':memory:');
  const migDir = new URL('../subscriptionx/migrations/', import.meta.url);
  for (const name of readdirSync(migDir).filter(n => /^\d{4}_.+\.sql$/.test(n) && !n.startsWith('0034_')).sort()) {
    bookSql.exec(readFileSync(new URL(name, migDir), 'utf8'));
  }
  bookSql.prepare(`INSERT INTO books_catalog (id, slug, title, description, category, status, draft, updated_by, updated_at)
    VALUES ('b1', 'existing-book', 'Existing Book', 'Desc', 'Cat', 'draft', '{"schemaVersion":1,"bookType":"textbook","units":[]}', 'admin', '2026-12-01 00:00:00')`).run();
  bookSql.exec(readFileSync(new URL('../subscriptionx/migrations/0034_bookbulkx.sql', import.meta.url), 'utf8'));
  const migratedBook = bookSql.prepare('SELECT title, created_at, updated_at FROM books_catalog WHERE id = ?').get('b1');
  assert.equal(migratedBook.title, 'Existing Book');
  assert.equal(migratedBook.created_at, migratedBook.updated_at);
});

test('Simultaneous ExamBulkX & BookBulkX sync and auth enforcement', async () => {
  const examSql = new DatabaseSync(':memory:');
  for (const file of [
    '0001_exams.sql', '0002_mockcreator.sql', '0003_explanation_batches.sql',
    '0004_legacy_result_guard.sql', '0005_ondemand_explanations.sql', '0006_explanation_run_claim.sql',
    '0007_user_activity.sql', '0008_exam_archives.sql', '0009_published_question_counts.sql',
    '0010_deleted_drafts.sql', '0011_exambulkx.sql',
  ]) {
    examSql.exec(readFileSync(new URL('../examenginex/migrations/' + file, import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
  }
  const bookSql = new DatabaseSync(':memory:');
  const migDir = new URL('../subscriptionx/migrations/', import.meta.url);
  for (const name of readdirSync(migDir).filter(n => /^\d{4}_.+\.sql$/.test(n)).sort()) {
    bookSql.exec(readFileSync(new URL(name, migDir), 'utf8'));
  }

  const EXAM_SECRET = 'local-audit-secret-0000000000000000000';
  const examEnv = { EXAMS: makeD1(examSql), EXAM_GATEWAY_SECRET: EXAM_SECRET };
  const owner = 'firebase:' + 'b'.repeat(64);
  const bookDb = makeD1(bookSql);

  // Unauthenticated checks
  const unauthExam = await examWorker.fetch(new Request('https://exam.test/admin/bulk/export'), examEnv);
  assert.equal(unauthExam.status, 401);
  const unauthBook = await routeBooks(new Request('https://book.test/api/books?action=bulk-export'), {
    db: bookDb, enabled: true, blocked: false, verifyAdmin: async () => ({ allowed: false, status: 401 }),
  });
  assert.equal(unauthBook.status, 401);

  // Seed one exam + one book
  await examWorker.fetch(new Request('https://exam.test/admin/drafts', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + EXAM_SECRET, 'X-Exam-Owner': owner },
    body: JSON.stringify({
      kind: 'quiz', paperId: 'sim-exam-1', slug: 'sim-exam-1', title: 'Sim Exam', free: true,
      durationSeconds: 600, origin: 'ai', expectedQuestions: 1,
      scheme: { scoreFloor: 'zero', sectionSelection: 'all', default: { correct: 1, incorrect: 0, unanswered: 0 }, sections: [{ id: 's1', title: 'S1', marking: {} }], metadata: {} },
      questions: [{ id: 'q1', sectionId: 's1', text: 'Q1', options: [{ id: 'A', text: '1' }, { id: 'B', text: '2' }], correctOptionId: 'A', reviewStatus: 'approved' }],
    }),
  }), examEnv);

  const createBookRes = await routeBooks(new Request('https://book.test/api/books?action=create', {
    method: 'POST',
    headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Sim Book', slug: 'sim-book', content: { schemaVersion: 1, bookType: 'textbook', units: [] } }),
  }), { db: bookDb, enabled: true, blocked: false, verifyAdmin: async () => ({ allowed: true, uid: 'adm' }) });
  const { id: simBookId } = await createBookRes.json();

  // Simultaneous bulk apply!
  const [examApplyRes, bookApplyRes] = await Promise.all([
    examWorker.fetch(new Request('https://exam.test/admin/bulk/apply', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + EXAM_SECRET, 'X-Exam-Owner': owner },
      body: JSON.stringify({ rows: [{ paperId: 'sim-exam-1', operation: 'UPDATE', category: 'SSC' }], idempotencyKey: 'sim-e-1' }),
    }), examEnv),
    routeBooks(new Request('https://book.test/api/books?action=bulk-apply', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows: [{ id: simBookId, operation: 'UPDATE', category: 'UPSC' }], idempotencyKey: 'sim-b-1' }),
    }), { db: bookDb, enabled: true, blocked: false, verifyAdmin: async () => ({ allowed: true, uid: 'adm' }) }),
  ]);

  assert.equal((await examApplyRes.json()).succeeded, 1);
  assert.equal((await bookApplyRes.json()).succeeded, 1);
  assert.equal(examSql.prepare('SELECT count(*) AS c FROM exam_bulk_logs').get().c, 1);
  assert.equal(bookSql.prepare('SELECT count(*) AS c FROM book_bulk_logs').get().c, 1);
});

test('Google Apps Script VM verification for ExamBulkX-Code.gs and BookBulkX-Code.gs', () => {
  for (const [label, relPath, setupFn, idCol] of [
    ['ExamBulkX', '../docs/exambulkx/ExamBulkX-Code.gs', 'setupExamBulkXSheets', 'paperId'],
    ['BookBulkX', '../docs/bookbulkx/BookBulkX-Code.gs', 'setupBookBulkXSheets', 'id'],
  ]) {
    const sheets = new Map();
    const makeSheet = (name) => {
      const data = [];
      let filterSet = false;
      return {
        name,
        data,
        getLastRow: () => data.length,
        getMaxRows: () => Math.max(100, data.length),
        getFilter: () => (filterSet ? {} : null),
        setFrozenRows: () => {},
        setConditionalFormatRules: () => {},
        deleteRow: (rowNum) => { data.splice(rowNum - 1, 1); },
        getRange: (r, c, nr = 1, nc = 1) => ({
          getValues: () => Array.from({ length: nr }, (_, ri) => Array.from({ length: nc }, (_, ci) => data[r - 1 + ri]?.[c - 1 + ci] ?? '')),
          setValues: (vals) => {
            vals.forEach((rowVals, ri) => {
              const targetRow = r - 1 + ri;
              if (!data[targetRow]) data[targetRow] = [];
              rowVals.forEach((v, ci) => { data[targetRow][c - 1 + ci] = v; });
            });
          },
          clearContent: () => { data.splice(r - 1, nr); },
          setFontWeight: () => ({ setBackground: () => ({ setFontColor: () => {} }) }),
          setBackground: () => {},
          setDataValidation: () => {},
          createFilter: () => { filterSet = true; },
        }),
      };
    };
    const ss = {
      getName: () => `${label} Sheet`,
      getUrl: () => 'https://docs.google.com/spreadsheets/d/test/edit',
      getSheetByName: (name) => sheets.get(name) || null,
      insertSheet: (name) => { const s = makeSheet(name); sheets.set(name, s); return s; },
    };
    const context = {
      SpreadsheetApp: {
        getActiveSpreadsheet: () => ss,
        getUi: () => ({ createMenu: () => ({ addItem: () => ({ addItem: () => ({ addToUi: () => {} }) }) }) }),
        newDataValidation: () => ({ requireValueInList: () => ({ setAllowInvalid: () => ({ build: () => ({}) }) }) }),
        newConditionalFormatRule: () => ({ whenTextEqualTo: () => ({ setBackground: () => ({ setFontColor: () => ({ setRanges: () => ({ build: () => ({}) }) }) }) }) }),
      },
      PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === 'BULK_SECRET' ? 'top-secret' : null) }) },
      ContentService: {
        MimeType: { JSON: 'application/json' },
        createTextOutput: (txt) => ({ setMimeType: () => txt }),
      },
    };
    vm.runInNewContext(readFileSync(new URL(relPath, import.meta.url), 'utf8'), context);
    context[setupFn]();
    for (const tab of ['Catalog', 'Editor', 'Taxonomy', 'Settings', 'Sync Logs', 'Errors', 'Trash', 'Backup']) {
      assert.ok(sheets.has(tab), `${label} missing ${tab}`);
    }

    // Reject wrong secret
    const badAuth = JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ action: 'ping', secret: 'wrong' }) } }));
    assert.equal(badAuth.success, false);

    // Export catalog (must escape formulas and keep Editor intact)
    const editor = sheets.get('Editor');
    editor.data.push(['UPDATE', '', '', 'rec-1']);
    const expRes = JSON.parse(context.doPost({
      postData: {
        contents: JSON.stringify({
          action: 'exportCatalog',
          secret: 'top-secret',
          rows: [{ [idCol]: 'rec-1', title: '=1+1', status: 'published' }],
          taxonomy: { category: [{ value: 'SSC', aliases: [] }] },
        }),
      },
    }));
    assert.equal(expRes.success, true);
    assert.equal(expRes.exported, 1);
    assert.equal(editor.data.length, 2, 'Export must never overwrite pending Editor rows');

    // Read editor & acknowledge
    const readRes = JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ action: 'readEditor', secret: 'top-secret' }) } }));
    assert.equal(readRes.rows.length, 1);
    const ackRes = JSON.parse(context.doPost({
      postData: {
        contents: JSON.stringify({
          action: 'acknowledgeEditor',
          secret: 'top-secret',
          succeededSheetRows: [2],
          logs: [{ jobId: 'j1', [idCol]: 'rec-1', operation: 'UPDATE', status: 'success', message: 'ok' }],
          errors: [],
        }),
      },
    }));
    assert.equal(ackRes.cleared, 1);
    assert.equal(editor.data.length, 1);
  }
});
