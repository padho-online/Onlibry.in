import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  buildExamNoticeR2Key,
  buildR2DeliveryHeaders,
  computeBackoffMs,
  fetchPdfSafely,
  hasPdfSignature,
  resolveMirrorSourceUrl,
  sha256Hex,
  validatePublicHttpUrl,
} from './exam-notice-mirror.js';
import {
  attachMirroredUrls,
  getMirrorStats,
  mirrorSingleNotice,
  runMirrorBackfillBatch,
  serveMirroredPdf,
  syncMirrorCatalog,
} from './exam-notice-mirror-service.js';

function createD1Adapter() {
  const sqlite = new DatabaseSync(':memory:');
  const migration = fs.readFileSync('subscriptionx/migrations/0033_exam_notice_mirrors.sql', 'utf8');
  sqlite.exec(migration);
  return {
    sqlite,
    prepare(sql) {
      const stmt = sqlite.prepare(sql);
      let args = [];
      const bound = {
        bind(...params) {
          args = params;
          return bound;
        },
        async first() {
          return stmt.get(...args) || null;
        },
        async all() {
          return { results: stmt.all(...args) };
        },
        async run() {
          const info = stmt.run(...args);
          return { success: true, meta: { changes: info.changes } };
        },
      };
      return bound;
    },
    async batch(statements) {
      const out = [];
      for (const s of statements) out.push(await s.run());
      return out;
    },
  };
}

function createMockR2() {
  const store = new Map();
  let putCalls = 0;
  return {
    store,
    get putCalls() { return putCalls; },
    async head(key) {
      const entry = store.get(key);
      if (!entry) return null;
      return { key, size: entry.bytes.length, httpEtag: entry.etag };
    },
    async put(key, value, opts = {}) {
      putCalls += 1;
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      const etag = `"mock-${bytes.length}-${putCalls}"`;
      store.set(key, { bytes, opts, etag });
      return { key, size: bytes.length, httpEtag: etag };
    },
    async get(key, opts = {}) {
      const entry = store.get(key);
      if (!entry) return null;
      let slice = entry.bytes;
      if (opts.range) {
        const start = opts.range.offset || 0;
        const end = start + (opts.range.length ?? entry.bytes.length);
        slice = entry.bytes.subarray(start, end);
      }
      return {
        key,
        size: entry.bytes.length,
        httpEtag: entry.etag,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(slice);
            controller.close();
          },
        }),
      };
    },
  };
}

const SAMPLE_PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

// --- Unit Tests ---
assert.equal(hasPdfSignature(SAMPLE_PDF), true);
assert.equal(hasPdfSignature(new TextEncoder().encode('<html>Not a PDF</html>')), false);

assert.equal(
  resolveMirrorSourceUrl('https://drive.google.com/file/d/1AbCdEfGhIjK/view?usp=drivesdk').resolvedUrl,
  'https://drive.google.com/uc?export=download&id=1AbCdEfGhIjK'
);

for (const badUrl of [
  'ftp://example.com/a.pdf',
  'http://localhost/a.pdf',
  'http://127.0.0.1/a.pdf',
  'http://10.0.0.5/a.pdf',
  'http://172.16.0.1/a.pdf',
  'http://192.168.1.1/a.pdf',
  'http://169.254.169.254/latest/meta-data/',
  'http://[::1]/a.pdf',
  'https://user:pass@example.com/a.pdf',
  'https://example.com:8443/a.pdf',
]) {
  assert.throws(() => validatePublicHttpUrl(badUrl), /Invalid|Unsupported|Private|credentials|port/i);
}

// Redirect to SSRF blocked
await assert.rejects(
  () =>
    fetchPdfSafely('https://uni.edu/notice.pdf', {
      fetchImpl: async () =>
        new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/secret.pdf' } }),
    }),
  (err) => err.code === 'SSRF_BLOCKED' && err.retryable === false
);

// Redirect loop blocked
await assert.rejects(
  () =>
    fetchPdfSafely('https://uni.edu/loop.pdf', {
      fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://uni.edu/loop.pdf' } }),
    }),
  (err) => err.code === 'REDIRECT_LOOP'
);

// Oversized PDF blocked
await assert.rejects(
  () =>
    fetchPdfSafely('https://uni.edu/big.pdf', {
      maxBytes: 10,
      fetchImpl: async () => new Response(SAMPLE_PDF, { status: 200 }),
    }),
  (err) => err.code === 'OVERSIZED_PDF' && err.retryable === false
);

// Hash & R2 key
const hash = await sha256Hex(SAMPLE_PDF);
assert.equal(hash.length, 64);
assert.equal(buildExamNoticeR2Key('abc-123', '2026-12-21'), 'exam-notices/2026/12/abc-123.pdf');
assert.ok(computeBackoffMs(1) < computeBackoffMs(3));

// --- Integration Tests ---
const db = createD1Adapter();
const r2 = createMockR2();

const testRecords = [
  { id: 'u1', university: 'MGU', title: 'Uni PDF', published: '2026-12-21', url: 'https://mguniversity.in/n1.pdf' },
  { id: 'd1', university: 'OU', title: 'Drive PDF', published: '2026-12-21', url: 'https://drive.google.com/file/d/DRIVE123/view' },
  { id: 'h1', university: 'JNTUH', title: 'HTML Error', published: '2026-12-21', url: 'https://exams1.jntuh.ac.in/err.pdf' },
  { id: 'p1', university: 'OU', title: 'Drive Denied', published: '2026-12-21', url: 'https://drive.google.com/file/d/DENIED1/view' },
  { id: 'n1', university: 'KU', title: 'No URL', published: '2026-12-21', url: '' },
];

const sync1 = await syncMirrorCatalog(db, testRecords);
assert.equal(sync1.inserted, 5);
const sync2 = await syncMirrorCatalog(db, testRecords);
assert.equal(sync2.inserted, 0);

const mockFetch = async (url) => {
  if (url.includes('mguniversity.in') || url.includes('DRIVE123')) {
    return new Response(SAMPLE_PDF, { status: 200, headers: { 'content-type': 'application/pdf' } });
  }
  if (url.includes('err.pdf')) {
    return new Response('<html><body>404 Not Found</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
  }
  if (url.includes('DENIED1')) {
    return new Response('<html><body>You need access. Sign in.</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
  }
  return new Response(null, { status: 500 });
};

const batch1 = await runMirrorBackfillBatch(db, r2, { batchSize: 10, fetchImpl: mockFetch });
assert.equal(batch1.succeeded, 2);
assert.equal(batch1.unsupported, 2);
assert.equal(r2.putCalls, 2);

// Duplicate backfill skips already-mirrored records
const batch2 = await runMirrorBackfillBatch(db, r2, { batchSize: 10, fetchImpl: mockFetch });
assert.equal(batch2.processed, 0);
assert.equal(r2.putCalls, 2);

// Stats & attachMirroredUrls
const stats = await getMirrorStats(db);
assert.equal(stats.counts.success, 2);
assert.equal(stats.counts.unsupported, 2);
assert.equal(stats.counts.skipped, 1);

const attached = await attachMirroredUrls(db, testRecords);
assert.equal(attached[0].mirroredUrl, '/api/exam-updates?mirror=u1');
assert.equal(attached[0].url, 'https://mguniversity.in/n1.pdf');
assert.equal(attached[2].mirroredUrl, undefined);

// R2 delivery + CORS + Range request
const getRes = await serveMirroredPdf(
  db,
  r2,
  'u1',
  new Request('https://onlibry.in/api/exam-updates?mirror=u1', {
    headers: { Origin: 'https://onlibry.in' },
  })
);
assert.equal(getRes.status, 200);
assert.equal(getRes.headers.get('Access-Control-Allow-Origin'), 'https://onlibry.in');
assert.equal(getRes.headers.get('Content-Type'), 'application/pdf');
assert.equal((await getRes.arrayBuffer()).byteLength, SAMPLE_PDF.length);

const rangeRes = await serveMirroredPdf(
  db,
  r2,
  'u1',
  new Request('https://onlibry.in/api/exam-updates?mirror=u1', {
    headers: { Origin: 'https://www.onlibry.in', Range: 'bytes=0-4' },
  })
);
assert.equal(rangeRes.status, 206);
assert.equal(rangeRes.headers.get('Content-Range'), `bytes 0-4/${SAMPLE_PDF.length}`);
assert.equal(await rangeRes.text(), '%PDF-');

// R2 upload failure -> retryable 'failed'
await syncMirrorCatalog(db, [{ id: 'r2fail', university: 'KU', title: 'R2 Fail', published: '2026-12-21', url: 'https://mguniversity.in/r2fail.pdf' }]);
const failingR2 = {
  ...r2,
  async head() { return null; },
  async put() { throw new Error('R2 temporary outage'); },
};
const r2FailRes = await mirrorSingleNotice(db, failingR2, { id: 'r2fail', url: 'https://mguniversity.in/r2fail.pdf', published: '2026-12-21' }, { fetchImpl: mockFetch });
assert.equal(r2FailRes.status, 'failed');
assert.equal(r2FailRes.retryable, true);

// CORS headers helper check
const corsHeaders = buildR2DeliveryHeaders('https://evil.example');
assert.equal(corsHeaders['Access-Control-Allow-Origin'], undefined);

console.log('ExamNoticeMirror unit & integration tests passed');
