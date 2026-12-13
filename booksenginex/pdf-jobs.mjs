import { loadModuleSettings, moduleDefaults } from './settings.mjs';
import { recordBookActivity } from './activity.mjs';

const renderRevision = 1;
const queueSize = 24;
const claimMs = 90000;
const maxPdfBytes = 25 * 1024 * 1024;
const objectKey = (id, version) => `books/pdf/v${renderRevision}/${id}/${version}.pdf`;

export async function pdfRoute({ action, book, query, bucket, dispatch, reply, reject }) {
  if (!bucket) reject(503, 'Book PDF storage is unavailable');
  const key = objectKey(book.id, book.version);
  const job = () => query('SELECT state,due_at FROM books_pdf_jobs WHERE book_id=? AND version=? AND render_revision=?',
    book.id, book.version, renderRevision).first();
  if (action === 'pdf-download') {
    if ((await job())?.state !== 'ready') reject(404, 'Book PDF is not ready');
    const pdf = await bucket.get(key);
    if (!pdf) reject(404, 'Book PDF is unavailable');
    return new Response(pdf.body, { headers: {
      'Content-Type': 'application/pdf', 'Content-Length': String(pdf.size), 'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="${book.slug}.pdf"`, 'X-Content-Type-Options': 'nosniff',
    } });
  }
  const now = Date.now();
  let current = await job();
  if (action === 'pdf-request' && current?.state === 'ready' && !await bucket.head(key)) {
    await query(`UPDATE books_pdf_jobs SET state='queued',attempts=0,due_at=?,lease=NULL
      WHERE book_id=? AND version=? AND render_revision=? AND state='ready'`, now, book.id, book.version, renderRevision).run();
    current = await job();
  }
  if (action === 'pdf-request' && !current) {
    await query(`INSERT INTO books_pdf_jobs(book_id,version,render_revision,state,due_at)
      SELECT ?,?,?,'queued',? WHERE (SELECT count(*) FROM (
        SELECT 1 FROM books_pdf_jobs WHERE render_revision=? AND state IN ('queued','rendering') LIMIT ?
      )) < ? ON CONFLICT DO NOTHING`, book.id, book.version, renderRevision, now, renderRevision, queueSize, queueSize).run();
    current = await job();
    if (!current) return reply({ error: 'Book PDF queue is busy. Try again shortly.' }, 429, { 'Retry-After': '60' });
  }
  if (!current) reject(404, 'Book PDF is not queued');
  if (action === 'pdf-request' && current.due_at <= now && ['queued','rendering'].includes(current.state)) dispatch?.();
  const pending = ['queued','rendering'].includes(current.state);
  return reply({ state: current.state, ...(pending ? { retryAt: Math.max(now + 5000, current.due_at) } : {}) }, pending ? 202 : 200);
}

export async function processBookPdf({ db, bucket, render, now = Date.now }) {
  const query = (sql, ...params) => db.prepare(sql).bind(...params);
  const lease = crypto.randomUUID();
  const started = now();
  const job = await query(`UPDATE books_pdf_jobs SET state='rendering', attempts=attempts+1, lease=?, due_at=?
    WHERE rowid=(SELECT rowid FROM books_pdf_jobs WHERE render_revision=? AND state IN ('queued','rendering')
      AND due_at<=? ORDER BY due_at LIMIT 1)
    RETURNING book_id,version,attempts`, lease, started + claimMs, renderRevision, started).first();
  if (!job) return { completed: 0 };
  let maxAttempts = moduleDefaults.pdfAttempts;

  function finish(state, dueAt = now(), attemptCredit = 0) {
    return query(`UPDATE books_pdf_jobs SET state=?, due_at=?, lease=NULL, attempts=attempts-?
      WHERE book_id=? AND version=? AND render_revision=? AND lease=?`,
      state, dueAt, attemptCredit, job.book_id, job.version, renderRevision, lease).run();
  }
  try {
    const book = await query(`SELECT b.slug,v.title,v.category,v.description,v.version,v.published_at,v.content,v.metadata
      FROM books_catalog b JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
      WHERE b.id=? AND b.status='published' AND v.version=?`, job.book_id, job.version).first();
    if (!book) {
      await finish('failed');
      return { completed: 0 };
    }
    const key = objectKey(job.book_id, job.version);
    const needsRender = !await bucket.head(key);
    if (needsRender) {
      maxAttempts = (await loadModuleSettings(query)).settings.pdfAttempts;
      if (job.attempts > maxAttempts) {
        await finish('failed');
        return { completed: 0 };
      }
      const { results: assets } = await query(`SELECT m.id,m.mime,m.bytes FROM (
        SELECT asset_id FROM books_media_refs WHERE book_id=?1 AND version=?2
        UNION SELECT asset_id FROM books_cover_refs WHERE book_id=?1 AND version=?2
      ) r JOIN books_media m ON m.id=r.asset_id WHERE m.retired=0 LIMIT 41`, job.book_id, job.version).all();
      const pdf = await render({ ...book, content: JSON.parse(book.content), metadata: JSON.parse(book.metadata) }, assets);
      if (pdf.byteLength > maxPdfBytes) throw Object.assign(new Error('Book PDF exceeds the download limit'), { terminal: true });
      await bucket.put(key, pdf, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'application/pdf' } });
    }
    const completed = await finish('ready');
    if (needsRender && completed.meta.changes) {
      await recordBookActivity(query, job.book_id, 'pdf-worker', [['pdf_ready', String(job.version)]]);
    }
    return { completed: 1 };
  } catch (error) {
    if (error?.code === 'BROWSER_CAPACITY') {
      await finish('queued', Math.max(now() + 30000, error.retryAt || 0), 1);
      return { completed: 0, deferred: true };
    }
    await finish(error?.terminal || job.attempts >= maxAttempts ? 'failed' : 'queued', now() + (2 ** job.attempts) * 15000);
    return { completed: 0 };
  }
}
