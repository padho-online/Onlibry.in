import {
  buildExamNoticeR2Key,
  buildR2DeliveryHeaders,
  computeBackoffMs,
  fetchPdfSafely,
  resolveMirrorSourceUrl,
} from './exam-notice-mirror.js';

const PROCESSING_LEASE_MS = 120_000;
const DEFAULT_BATCH_SIZE = 10;
const MAX_BATCH_SIZE = 25;
const DEFAULT_CONCURRENCY = 3;

function parseHost(rawUrl) {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function buildMirroredPdfPath(notificationId) {
  return `/api/exam-updates?mirror=${encodeURIComponent(String(notificationId))}`;
}

/**
 * Syncs upstream ExamFetchX records into `exam_notice_mirrors` as pending/skipped.
 * Only inserts new records or resets records whose source_url changed.
 */
export async function syncMirrorCatalog(db, records) {
  if (!db || !Array.isArray(records) || records.length === 0) {
    return { inserted: 0, reset: 0, total: 0 };
  }
  const now = Date.now();
  const existingRows = await db
    .prepare('SELECT notification_id, source_url FROM exam_notice_mirrors')
    .all();
  const existingMap = new Map(
    (existingRows.results || []).map((row) => [String(row.notification_id), row.source_url])
  );

  let inserted = 0;
  let reset = 0;
  const statements = [];

  for (const rec of records) {
    if (!rec?.id || !rec?.title) continue;
    const id = String(rec.id);
    const sourceUrl = String(rec.url || '').trim();
    const host = parseHost(sourceUrl);
    const initialStatus = sourceUrl ? 'pending' : 'skipped';

    if (!existingMap.has(id)) {
      inserted += 1;
      statements.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO exam_notice_mirrors
             (notification_id, source_url, source_host, title, university, published, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            id,
            sourceUrl,
            host,
            String(rec.title).slice(0, 500),
            String(rec.university || '').slice(0, 200),
            String(rec.published || rec.sortDate || '').slice(0, 32),
            initialStatus,
            now,
            now
          )
      );
    } else if (sourceUrl && existingMap.get(id) !== sourceUrl) {
      reset += 1;
      statements.push(
        db
          .prepare(
            `UPDATE exam_notice_mirrors
             SET source_url = ?, source_host = ?, title = ?, university = ?, published = ?,
                 status = 'pending', attempts = 0, next_retry_at = NULL, error_reason = NULL, updated_at = ?
             WHERE notification_id = ?`
          )
          .bind(
            sourceUrl,
            host,
            String(rec.title).slice(0, 500),
            String(rec.university || '').slice(0, 200),
            String(rec.published || rec.sortDate || '').slice(0, 32),
            now,
            id
          )
      );
    }
  }

  for (let i = 0; i < statements.length; i += 50) {
    await db.batch(statements.slice(i, i + 50));
  }

  return { inserted, reset, total: records.length };
}

/**
 * Mirrors a single notification's PDF into R2 and updates D1 status.
 */
export async function mirrorSingleNotice(db, bucket, record, options = {}) {
  const id = String(record?.id || record?.notification_id || '');
  const sourceUrl = String(record?.url || record?.source_url || '').trim();
  const published = String(record?.published || record?.sortDate || '');
  if (!id) return { id, status: 'skipped', reason: 'missing_id' };

  const now = Date.now();
  const existing = await db
    .prepare('SELECT * FROM exam_notice_mirrors WHERE notification_id = ?')
    .bind(id)
    .first();

  if (!sourceUrl) {
    await db
      .prepare(
        `UPDATE exam_notice_mirrors
         SET status = 'skipped', error_reason = 'No document URL provided', updated_at = ?
         WHERE notification_id = ?`
      )
      .bind(now, id)
      .run();
    return { id, status: 'skipped', reason: 'no_url' };
  }

  if (existing?.status === 'success' && existing.source_url === sourceUrl && existing.r2_key) {
    const head = await bucket.head(existing.r2_key).catch(() => null);
    if (head) {
      return { id, status: 'skipped', reason: 'already_mirrored', r2Key: existing.r2_key };
    }
  }

  if (
    existing?.status === 'processing' &&
    existing.updated_at &&
    now - Number(existing.updated_at) < PROCESSING_LEASE_MS
  ) {
    return { id, status: 'skipped', reason: 'already_processing' };
  }

  await db
    .prepare(
      `UPDATE exam_notice_mirrors
       SET status = 'processing', last_attempt_at = ?, updated_at = ?
       WHERE notification_id = ?`
    )
    .bind(now, now, id)
    .run();

  const attempts = Number(existing?.attempts || 0) + 1;

  try {
    const { resolvedUrl, host } = resolveMirrorSourceUrl(sourceUrl);
    const fetched = await fetchPdfSafely(sourceUrl, options);
    const r2Key = buildExamNoticeR2Key(id, published);
    const mirroredUrl = buildMirroredPdfPath(id);

    const sameHash =
      existing?.content_hash === fetched.sha256 &&
      existing?.r2_key === r2Key &&
      Boolean(await bucket.head(r2Key).catch(() => null));

    if (!sameHash) {
      try {
        await bucket.put(r2Key, fetched.bytes, {
          httpMetadata: { contentType: 'application/pdf' },
          customMetadata: {
            sha256: fetched.sha256,
            notificationId: id,
            sourceHost: host,
          },
        });
      } catch (r2Err) {
        throw Object.assign(new Error(`R2 upload failed: ${r2Err?.message || 'storage error'}`), {
          code: 'R2_UPLOAD_FAILED',
          retryable: true,
        });
      }
    }

    const doneAt = Date.now();
    await db
      .prepare(
        `UPDATE exam_notice_mirrors
         SET resolved_url = ?, source_host = ?, r2_key = ?, mirrored_url = ?,
             file_size = ?, content_hash = ?, mime_type = 'application/pdf',
             status = 'success', attempts = ?, next_retry_at = NULL,
             last_success_at = ?, error_reason = NULL, updated_at = ?
         WHERE notification_id = ?`
      )
      .bind(
        resolvedUrl,
        host,
        r2Key,
        mirroredUrl,
        fetched.size,
        fetched.sha256,
        attempts,
        doneAt,
        doneAt,
        id
      )
      .run();

    return { id, status: 'success', r2Key, mirroredUrl, fileSize: fetched.size, sha256: fetched.sha256 };
  } catch (err) {
    const retryable = Boolean(err?.retryable);
    const nextStatus = retryable ? 'failed' : 'unsupported';
    const nextRetryAt = retryable ? Date.now() + computeBackoffMs(attempts) : null;
    const reason = String(err?.message || 'Mirroring failed').slice(0, 400);

    await db
      .prepare(
        `UPDATE exam_notice_mirrors
         SET status = ?, attempts = ?, next_retry_at = ?, error_reason = ?, updated_at = ?
         WHERE notification_id = ?`
      )
      .bind(nextStatus, attempts, nextRetryAt, reason, Date.now(), id)
      .run();

    return { id, status: nextStatus, error: reason, retryable };
  }
}

/**
 * Processes one resumable backfill batch with bounded concurrency.
 */
export async function runMirrorBackfillBatch(db, bucket, options = {}) {
  const state = await db
    .prepare('SELECT paused FROM exam_notice_mirror_state WHERE id = 1')
    .first();

  if (state?.paused && !options.ignorePause) {
    return { paused: true, processed: 0, succeeded: 0, failed: 0, unsupported: 0, skipped: 0, items: [] };
  }

  const batchSize = Math.max(
    1,
    Math.min(MAX_BATCH_SIZE, Number(options.batchSize) || DEFAULT_BATCH_SIZE)
  );
  const concurrency = Math.max(1, Math.min(5, Number(options.concurrency) || DEFAULT_CONCURRENCY));
  const now = Date.now();

  const due = await db
    .prepare(
      `SELECT notification_id, source_url, published
       FROM exam_notice_mirrors
       WHERE status = 'pending'
          OR (status = 'failed' AND (next_retry_at IS NULL OR next_retry_at <= ?))
       ORDER BY created_at DESC, notification_id ASC
       LIMIT ?`
    )
    .bind(now, batchSize)
    .all();

  const rows = due.results || [];
  if (rows.length === 0) {
    return { paused: false, processed: 0, succeeded: 0, failed: 0, unsupported: 0, skipped: 0, items: [] };
  }

  const items = [];
  let cursor = 0;
  async function worker() {
    while (cursor < rows.length) {
      const idx = cursor;
      cursor += 1;
      const row = rows[idx];
      const res = await mirrorSingleNotice(db, bucket, row, options);
      items.push(res);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, rows.length) }, () => worker()));

  const succeeded = items.filter((i) => i.status === 'success').length;
  const failed = items.filter((i) => i.status === 'failed').length;
  const unsupported = items.filter((i) => i.status === 'unsupported').length;
  const skipped = items.filter((i) => i.status === 'skipped').length;
  const finishedAt = Date.now();

  await db
    .prepare(
      `UPDATE exam_notice_mirror_state
       SET last_run_at = ?, last_batch_processed = ?, last_batch_succeeded = ?, last_batch_failed = ?, updated_at = ?
       WHERE id = 1`
    )
    .bind(finishedAt, items.length, succeeded, failed + unsupported, finishedAt)
    .run();

  return {
    paused: false,
    processed: items.length,
    succeeded,
    failed,
    unsupported,
    skipped,
    items,
  };
}

/**
 * Computes global mirror statistics server-side and returns paginated rows/errors.
 */
export async function getMirrorStats(db, query = {}) {
  const countsResult = await db
    .prepare(
      `SELECT status, COUNT(*) AS cnt, COALESCE(SUM(file_size), 0) AS bytes
       FROM exam_notice_mirrors
       GROUP BY status`
    )
    .all();

  const counts = {
    total: 0,
    success: 0,
    pending: 0,
    processing: 0,
    failed: 0,
    unsupported: 0,
    skipped: 0,
  };
  let totalStorageBytes = 0;

  for (const row of countsResult.results || []) {
    const c = Number(row.cnt || 0);
    counts.total += c;
    if (Object.hasOwn(counts, row.status)) {
      counts[row.status] = c;
    }
    if (row.status === 'success') {
      totalStorageBytes = Number(row.bytes || 0);
    }
  }

  const lastSuccessRow = await db
    .prepare('SELECT MAX(last_success_at) AS last_success_at FROM exam_notice_mirrors')
    .first();
  const stateRow = await db
    .prepare('SELECT * FROM exam_notice_mirror_state WHERE id = 1')
    .first();

  const filterStatus = String(query.status || 'failed,unsupported');
  const allowedStatuses = filterStatus
    .split(',')
    .map((s) => s.trim())
    .filter((s) => ['pending', 'processing', 'success', 'failed', 'unsupported', 'skipped'].includes(s));

  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.max(1, Math.min(50, Number(query.limit) || 20));
  const offset = (page - 1) * limit;

  let records = [];
  if (allowedStatuses.length > 0) {
    const placeholders = allowedStatuses.map(() => '?').join(',');
    const listResult = await db
      .prepare(
        `SELECT notification_id, source_host, source_url, status, attempts, file_size,
                last_attempt_at, last_success_at, error_reason
         FROM exam_notice_mirrors
         WHERE status IN (${placeholders})
         ORDER BY updated_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...allowedStatuses, limit, offset)
      .all();
    records = listResult.results || [];
  }

  return {
    counts,
    totalStorageBytes,
    lastSuccessAt: lastSuccessRow?.last_success_at || null,
    paused: Boolean(stateRow?.paused),
    lastRunAt: stateRow?.last_run_at || null,
    lastBatch: {
      processed: Number(stateRow?.last_batch_processed || 0),
      succeeded: Number(stateRow?.last_batch_succeeded || 0),
      failed: Number(stateRow?.last_batch_failed || 0),
    },
    page,
    limit,
    records,
  };
}

/**
 * Attaches mirroredUrl to `/api/exam-updates` records when a verified R2 copy exists.
 */
export async function attachMirroredUrls(db, records) {
  if (!db || !Array.isArray(records) || records.length === 0) return records;
  try {
    const rows = await db
      .prepare("SELECT notification_id, mirrored_url FROM exam_notice_mirrors WHERE status = 'success'")
      .all();
    const map = new Map(
      (rows.results || []).map((r) => [String(r.notification_id), r.mirrored_url])
    );
    return records.map((rec) => {
      const mirroredUrl = map.get(String(rec.id));
      return mirroredUrl ? { ...rec, mirroredUrl } : rec;
    });
  } catch {
    return records;
  }
}

/**
 * Serves a mirrored PDF from R2 with CORS and HTTP Range support.
 * If not yet mirrored and `options.lookupRecord` is provided, mirrors on-demand once and caches in R2.
 */
export async function serveMirroredPdf(db, bucket, notificationId, request, options = {}) {
  const origin = request.headers.get('Origin');
  const baseHeaders = buildR2DeliveryHeaders(origin);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: baseHeaders });
  }
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response('Method not allowed', { status: 405, headers: { ...baseHeaders, Allow: 'GET, HEAD, OPTIONS' } });
  }

  const id = String(notificationId || '');
  let row = await db
    .prepare("SELECT r2_key, file_size FROM exam_notice_mirrors WHERE notification_id = ? AND status = 'success'")
    .bind(id)
    .first();

  if (!row?.r2_key && typeof options.lookupRecord === 'function') {
    const record = await options.lookupRecord(id).catch(() => null);
    if (record?.url) {
      await syncMirrorCatalog(db, [record]);
      const result = await mirrorSingleNotice(db, bucket, record, options);
      if (result.status === 'success' || result.r2Key) {
        row = await db
          .prepare("SELECT r2_key, file_size FROM exam_notice_mirrors WHERE notification_id = ? AND status = 'success'")
          .bind(id)
          .first();
      } else if (result.error) {
        return new Response(JSON.stringify({ error: result.error }), {
          status: 422,
          headers: { ...baseHeaders, 'Content-Type': 'application/json' },
        });
      }
    }
  }

  if (!row?.r2_key) {
    return new Response(JSON.stringify({ error: 'Mirrored PDF not found' }), {
      status: 404,
      headers: { ...baseHeaders, 'Content-Type': 'application/json' },
    });
  }

  const rangeHeader = request.headers.get('Range');
  if (request.method === 'HEAD') {
    const head = await bucket.head(row.r2_key);
    if (!head) {
      return new Response(null, { status: 404, headers: baseHeaders });
    }
    return new Response(null, {
      status: 200,
      headers: {
        ...baseHeaders,
        'Content-Length': String(head.size),
        ...(head.httpEtag ? { ETag: head.httpEtag } : {}),
      },
    });
  }

  if (rangeHeader) {
    const match = rangeHeader.match(/^bytes=(\d+)-(\d*)$/);
    if (match) {
      const start = Number(match[1]);
      const head = await bucket.head(row.r2_key);
      if (!head) return new Response(null, { status: 404, headers: baseHeaders });
      const end = match[2] ? Math.min(Number(match[2]), head.size - 1) : head.size - 1;
      if (start >= head.size || end < start) {
        return new Response(null, {
          status: 416,
          headers: { ...baseHeaders, 'Content-Range': `bytes */${head.size}` },
        });
      }
      const length = end - start + 1;
      const obj = await bucket.get(row.r2_key, { range: { offset: start, length } });
      if (!obj) return new Response(null, { status: 404, headers: baseHeaders });
      return new Response(obj.body, {
        status: 206,
        headers: {
          ...baseHeaders,
          'Content-Length': String(length),
          'Content-Range': `bytes ${start}-${end}/${head.size}`,
          ...(obj.httpEtag ? { ETag: obj.httpEtag } : {}),
        },
      });
    }
  }

  const obj = await bucket.get(row.r2_key);
  if (!obj) {
    return new Response(JSON.stringify({ error: 'Mirrored PDF missing in R2' }), {
      status: 404,
      headers: { ...baseHeaders, 'Content-Type': 'application/json' },
    });
  }

  return new Response(obj.body, {
    status: 200,
    headers: {
      ...baseHeaders,
      'Content-Length': String(obj.size),
      ...(obj.httpEtag ? { ETag: obj.httpEtag } : {}),
    },
  });
}
