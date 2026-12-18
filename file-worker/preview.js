import { createPreviewPdf, PreviewUnsupportedError, PREVIEW_SOURCE_MAX_BYTES } from '../lib/preview-pdf.js';
import { PREVIEW_POLICY, previewCacheKey } from '../lib/file-preview-pattern.js';

export class PreviewNotFoundError extends Error {
  constructor(message = 'File not found') {
    super(message);
    this.name = 'PreviewNotFoundError';
    this.code = 'PREVIEW_NOT_FOUND';
    this.status = 404;
  }
}

// Concurrent requests in the same isolate share one generation. Across
// isolates the conditional R2 put keeps one cached object; losers read the
// winner's cache entry.
const inflight = new Map();

function cachedTotalPages(object) {
  const total = Number(object?.customMetadata?.totalPages);
  return Number.isSafeInteger(total) && total > 0 ? total : 0;
}

export async function ensurePreviewPdf(bucket, file, {
  generate = createPreviewPdf,
  policy = PREVIEW_POLICY,
} = {}) {
  const originalKey = `${file.objectKey}.pdf`;
  const original = await bucket.head(originalKey);
  if (!original) throw new PreviewNotFoundError();
  const version = String(original.etag || original.httpEtag || '');
  if (!version) throw new PreviewUnsupportedError('This PDF version could not be verified for preview', 'PREVIEW_UNVERSIONED', 502);
  const cacheKey = previewCacheKey({ id: file.id, version, policy });

  // A cached preview is served before the source-size limit so pre-generated
  // previews for existing large documents remain readable. New documents over
  // the limit still fail clearly on a cache miss without using Browser Run.
  const cached = await bucket.head(cacheKey);
  const cachedPages = cachedTotalPages(cached);
  if (cached && cachedPages) {
    return { totalPages: cachedPages, cacheKey, objectKey: file.objectKey, cached: true, generated: false };
  }
  if (Number(original.size) > PREVIEW_SOURCE_MAX_BYTES) {
    throw new PreviewUnsupportedError(
      'This PDF is too large to preview safely. It is not rendered in the browser on demand.',
      'PREVIEW_TOO_LARGE',
      413,
    );
  }

  let pending = inflight.get(cacheKey);
  if (!pending) {
    pending = (async () => {
      const source = await bucket.get(originalKey);
      if (!source) throw new PreviewNotFoundError();
      const sourceBytes = new Uint8Array(await source.arrayBuffer());
      if (sourceBytes.byteLength > PREVIEW_SOURCE_MAX_BYTES) {
        throw new PreviewUnsupportedError(
          'This PDF is too large to preview safely. It is not rendered in the browser on demand.',
          'PREVIEW_TOO_LARGE',
          413,
        );
      }
      const result = await generate(sourceBytes);
      const written = await bucket.put(cacheKey, result.bytes, {
        onlyIf: { etagDoesNotMatch: '*' },
        httpMetadata: { contentType: 'application/pdf', cacheControl: 'private, no-store' },
        customMetadata: {
          totalPages: String(result.totalPages),
          previewPolicy: policy,
          sourceEtag: version,
          fileId: String(file.id),
          previewPattern: '3-open-2-locked',
        },
      });
      if (!written) {
        const winner = await bucket.head(cacheKey);
        const winnerPages = cachedTotalPages(winner);
        if (winner && winnerPages) {
          return { totalPages: winnerPages, cacheKey, objectKey: file.objectKey, cached: true, generated: false };
        }
        throw new PreviewUnsupportedError('Preview cache could not be stored', 'PREVIEW_CACHE_FAILED', 503);
      }
      return {
        totalPages: result.totalPages,
        cacheKey,
        objectKey: file.objectKey,
        cached: false,
        generated: true,
        bytes: result.bytes,
      };
    })().finally(() => {
      inflight.delete(cacheKey);
    });
    inflight.set(cacheKey, pending);
  }
  const result = await pending;
  // Do not return generation bytes to other waiters through the shared promise.
  const { bytes: _bytes, ...metadata } = result;
  return metadata;
}
