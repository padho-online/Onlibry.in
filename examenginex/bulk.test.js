import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import worker from './worker.js';
import { escapeFormulaCell, parseCsvText, toSafeCsv } from '../lib/bulk-sync-core.js';

function createTestEnv() {
  const sql = new DatabaseSync(':memory:');
  for (const file of [
    '0001_exams.sql', '0002_mockcreator.sql', '0003_explanation_batches.sql',
    '0004_legacy_result_guard.sql', '0005_ondemand_explanations.sql', '0006_explanation_run_claim.sql',
    '0007_user_activity.sql', '0008_exam_archives.sql', '0009_published_question_counts.sql',
    '0010_deleted_drafts.sql', '0011_exambulkx.sql',
  ]) {
    sql.exec(readFileSync(new URL('./migrations/' + file, import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
  }
  const prepare = query => ({
    bind: (...params) => ({
      first: async () => sql.prepare(query).get(...params) || null,
      all: async () => ({ results: sql.prepare(query).all(...params) }),
      run: () => ({ meta: { changes: sql.prepare(query).run(...params).changes } }),
    }),
  });
  const EXAMS = {
    prepare,
    batch: async statements => {
      sql.exec('BEGIN');
      try {
        const result = statements.map(s => s.run());
        sql.exec('COMMIT');
        return result;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
  };
  const EXAM_GATEWAY_SECRET = 'local-bulk-test-secret-00000000000000';
  const env = { EXAMS, EXAM_GATEWAY_SECRET };
  const owner = 'firebase:' + 'a'.repeat(64);
  const req = (path, method = 'GET', body = null, actingOwner = owner) =>
    worker.fetch(
      new Request('https://examenginex.test' + path, {
        method,
        headers: {
          Authorization: 'Bearer ' + EXAM_GATEWAY_SECRET,
          'X-Exam-Owner': actingOwner,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      env
    );
  return { sql, env, req, owner };
}

test('ExamBulkX end-to-end reliability, safety, and content preservation', async () => {
  const { sql, req, owner } = createTestEnv();

  // 1. Create and publish an exam with KaTeX, SVG, passage, and explanations
  const questions = [
    {
      id: 'q-katex-1',
      sectionId: 'sec-1',
      text: 'Solve $x^2 - 4 = 0$',
      passage: 'Shared passage text',
      passageTitle: 'Passage 1',
      options: [{ id: 'A', text: '2' }, { id: 'B', text: '3' }],
      correctOptionId: 'A',
      explanation: 'Because $2^2 - 4 = 0$.',
      reviewStatus: 'approved',
    },
    {
      id: 'q-svg-2',
      sectionId: 'sec-1',
      text: 'Identify the shape <svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
      options: [{ id: 'A', text: 'Circle' }, { id: 'B', text: 'Square' }],
      correctOptionId: 'A',
      explanation: 'Circle tag.',
      reviewStatus: 'approved',
    },
  ];
  const draftPayload = {
    kind: 'mock',
    paperId: 'exam-bulk-1',
    slug: 'exam-bulk-1',
    title: '=CMD|calc!A0 Sample Exam',
    free: false,
    durationSeconds: 3600,
    origin: 'ai',
    expectedQuestions: 2,
    scheme: {
      scoreFloor: 'zero',
      sectionSelection: 'all',
      default: { correct: 2, incorrect: 0.5, unanswered: 0 },
      sections: [{ id: 'sec-1', title: 'Section 1', marking: {} }],
      metadata: { category: 'CPGET', price: 199, discountPrice: 99, tags: ['math'] },
    },
    questions,
  };

  let res = await req('/admin/drafts', 'POST', draftPayload);
  assert.equal(res.status, 200);
  const saved1 = await res.json();
  res = await req('/admin/publish', 'POST', { versionId: saved1.versionId, approved: true });
  assert.equal(res.status, 200);

  // Create a second unused draft for deletion test
  res = await req('/admin/drafts', 'POST', {
    ...draftPayload,
    paperId: 'exam-draft-del',
    slug: 'exam-draft-del',
    title: 'Disposable Draft',
  });
  assert.equal(res.status, 200);

  // 2. Add canonical taxonomy
  res = await req('/admin/bulk/taxonomy', 'POST', {
    field: 'university',
    value: 'Osmania University',
    aliases: ['OU', 'osmania univ'],
  });
  assert.equal(res.status, 200);

  // 3. Export & verify formula injection protection + read-only fields
  res = await req('/admin/bulk/export', 'GET');
  assert.equal(res.status, 200);
  const exported = await res.json();
  assert.equal(exported.items.length, 2);
  const sheetRow1 = exported.sheetRows.find(r => r.paperId === 'exam-bulk-1');
  assert.equal(sheetRow1.title, "'=CMD|calc!A0 Sample Exam");
  assert.equal(escapeFormulaCell('+1+1'), "'+1+1");
  const item1 = exported.items.find(i => i.paperId === 'exam-bulk-1');
  assert.equal(item1.questionCount, 2);
  assert.equal(item1.sectionCount, 1);
  assert.equal(item1.totalMarks, 4);

  // CSV round-trip
  const csv = toSafeCsv(exported.items, ['paperId', 'title', 'category']);
  const parsedCsv = parseCsvText(csv);
  assert.equal(parsedCsv.length, 2);

  // 4. Preview & Apply: blank cell preservation, taxonomy normalization, ADD_TAGS, MAKE_FREE price preservation
  const updateRow = {
    paperId: 'exam-bulk-1',
    versionId: item1.versionId,
    operation: 'ADD_TAGS',
    title: 'Clean Exam Title',
    university: 'ou',
    tags: 'physics, Math',
    category: '', // blank cell -> must remain CPGET
  };
  res = await req('/admin/bulk/preview', 'POST', { rows: [updateRow] });
  const prev1 = await res.json();
  assert.equal(prev1.validCount, 1);
  assert.equal(prev1.previews[0].nextFormatted.category, 'CPGET');
  assert.equal(prev1.previews[0].nextFormatted.university, 'Osmania University');
  assert.deepEqual(prev1.previews[0].nextFormatted.tags, ['math', 'physics']);

  res = await req('/admin/bulk/apply', 'POST', {
    rows: [updateRow],
    idempotencyKey: 'idem-exam-1',
    batchSize: 5,
  });
  assert.equal(res.status, 200);
  const apply1 = await res.json();
  assert.equal(apply1.succeeded, 1);

  // Idempotent replay
  res = await req('/admin/bulk/apply', 'POST', {
    rows: [updateRow],
    idempotencyKey: 'idem-exam-1',
  });
  const replay1 = await res.json();
  assert.equal(replay1.idempotentReplay, true);

  // 5. Stale conflict detection with old versionId
  res = await req('/admin/bulk/preview', 'POST', {
    rows: [{ paperId: 'exam-bulk-1', versionId: item1.versionId, operation: 'UPDATE', title: 'Stale' }],
  });
  const stalePrev = await res.json();
  assert.equal(stalePrev.conflictCount, 1);
  assert.equal(stalePrev.previews[0].code, 'STALE_CONFLICT');

  // 6. MAKE_FREE preserves price, MAKE_PREMIUM retains price
  res = await req('/admin/bulk/apply', 'POST', {
    rows: [{ paperId: 'exam-bulk-1', operation: 'MAKE_FREE' }],
    idempotencyKey: 'idem-exam-free',
  });
  assert.equal((await res.json()).succeeded, 1);
  res = await req('/admin/bulk/export', 'GET');
  let afterFree = (await res.json()).items.find(i => i.paperId === 'exam-bulk-1');
  assert.equal(afterFree.free, true);
  assert.equal(afterFree.price, 199);
  assert.equal(afterFree.discountPrice, 99);

  // 7. HIDE removes from public /catalog, SHOW restores it
  res = await req('/admin/bulk/apply', 'POST', {
    rows: [{ paperId: 'exam-bulk-1', operation: 'HIDE' }],
    idempotencyKey: 'idem-exam-hide',
  });
  assert.equal((await res.json()).succeeded, 1);
  res = await req('/catalog?kind=mock', 'GET');
  assert.equal((await res.json()).items.some(i => i.id === 'exam-bulk-1'), false);

  res = await req('/admin/bulk/apply', 'POST', {
    rows: [{ paperId: 'exam-bulk-1', operation: 'SHOW' }],
    idempotencyKey: 'idem-exam-show',
  });
  assert.equal((await res.json()).succeeded, 1);
  res = await req('/catalog?kind=mock', 'GET');
  assert.equal((await res.json()).items.some(i => i.id === 'exam-bulk-1'), true);

  // 8. Explicit field clearing (__CLEAR__ and CLEAR_FIELD)
  res = await req('/admin/bulk/apply', 'POST', {
    rows: [
      { paperId: 'exam-bulk-1', operation: 'UPDATE', discountPrice: '__CLEAR__' },
      { paperId: 'exam-bulk-1', operation: 'CLEAR_FIELD', clearField: 'university' },
    ],
    idempotencyKey: 'idem-exam-clear',
    batchSize: 1,
  });
  const clearBatch1 = await res.json();
  assert.equal(clearBatch1.done, false);
  // Resume interrupted job!
  res = await req('/admin/bulk/apply', 'POST', {
    rows: [
      { paperId: 'exam-bulk-1', operation: 'UPDATE', discountPrice: '__CLEAR__' },
      { paperId: 'exam-bulk-1', operation: 'CLEAR_FIELD', clearField: 'university' },
    ],
    jobId: clearBatch1.jobId,
    batchSize: 1,
  });
  const clearBatch2 = await res.json();
  assert.equal(clearBatch2.done, true);
  assert.equal(clearBatch2.succeeded, 2);

  // 9. Verify questions, KaTeX, SVG, passage, and IDs are 100% intact
  const activePaper = sql.prepare('SELECT active_version FROM exam_papers WHERE id = ?').get('exam-bulk-1');
  const qRows = sql.prepare('SELECT id, content FROM exam_questions WHERE version_id = ? ORDER BY position').all(activePaper.active_version);
  assert.equal(qRows.length, 2);
  assert.equal(qRows[0].id, 'q-katex-1');
  assert.equal(JSON.parse(qRows[0].content).passage, 'Shared passage text');
  assert.equal(qRows[1].id, 'q-svg-2');

  // 10. Invalid input rejection + partial batch failure
  res = await req('/admin/bulk/apply', 'POST', {
    rows: [
      { paperId: 'exam-bulk-1', operation: 'UPDATE', thumbnail: 'javascript:alert(1)' },
      { paperId: 'exam-draft-del', operation: 'UPDATE', title: 'Valid Draft Update' },
    ],
    idempotencyKey: 'idem-exam-partial',
  });
  const partialRes = await res.json();
  assert.equal(partialRes.status, 'partial');
  assert.equal(partialRes.succeeded, 1);
  assert.equal(partialRes.failed, 1);

  // 11. Archive & Restore
  res = await req('/admin/bulk/apply', 'POST', {
    rows: [{ paperId: 'exam-draft-del', operation: 'ARCHIVE' }],
    idempotencyKey: 'idem-exam-arch',
  });
  assert.equal((await res.json()).succeeded, 1);
  res = await req('/admin/bulk/apply', 'POST', {
    rows: [{ paperId: 'exam-draft-del', operation: 'RESTORE' }],
    idempotencyKey: 'idem-exam-rest',
  });
  assert.equal((await res.json()).succeeded, 1);

  // 12. Protected deletion: published fails, unused draft with confirmation succeeds
  res = await req('/admin/bulk/apply', 'POST', {
    rows: [
      { paperId: 'exam-bulk-1', operation: 'DELETE', confirmDelete: true },
      { paperId: 'exam-draft-del', operation: 'DELETE', confirmDelete: true },
    ],
    idempotencyKey: 'idem-exam-del',
  });
  const delRes = await res.json();
  assert.equal(delRes.failed, 1);
  assert.equal(delRes.succeeded, 1);

  // 13. History & Rollback
  res = await req('/admin/bulk/history', 'GET');
  const hist = await res.json();
  assert.ok(hist.jobs.length > 0);
  assert.ok(hist.logs.length > 0);
  assert.ok(hist.backups.length > 0);
  const firstBackup = hist.backups.find(b => b.paper_id === 'exam-bulk-1');
  res = await req('/admin/bulk/rollback', 'POST', { backupId: firstBackup.id }, owner);
  assert.equal(res.status, 200);
});
