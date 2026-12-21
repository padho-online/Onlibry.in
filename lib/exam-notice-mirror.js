const DEFAULT_MAX_BYTES = 15 * 1024 * 1024; // 15 MiB
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_REDIRECTS = 5;
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

export const ALLOWED_CORS_ORIGINS = new Set([
  'https://onlibry.in',
  'https://www.onlibry.in',
  'http://localhost:5173',
]);

function isPrivateIpv4(host) {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const octets = match.slice(1).map(Number);
  if (octets.some((n) => n < 0 || n > 255)) return true;
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateHostname(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) {
    return true;
  }
  if (isPrivateIpv4(h)) return true;
  if (h === '::1' || h === '::' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) {
    return true;
  }
  const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped && isPrivateIpv4(mapped[1])) return true;
  return false;
}

/**
 * Validates that a URL is a public HTTP/HTTPS URL and blocks SSRF targets.
 * @param {string} rawUrl
 * @returns {URL}
 */
export function validatePublicHttpUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw Object.assign(new Error('Invalid URL format'), { code: 'INVALID_URL', retryable: false });
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw Object.assign(new Error('Unsupported URL protocol'), { code: 'UNSUPPORTED_PROTOCOL', retryable: false });
  }
  if (parsed.username || parsed.password) {
    throw Object.assign(new Error('URL credentials are not allowed'), { code: 'UNSAFE_URL', retryable: false });
  }
  if (parsed.port && !['80', '443'].includes(parsed.port)) {
    throw Object.assign(new Error('Non-standard port is not allowed'), { code: 'UNSAFE_PORT', retryable: false });
  }
  if (isPrivateHostname(parsed.hostname)) {
    throw Object.assign(new Error('Private or internal network host is blocked'), { code: 'SSRF_BLOCKED', retryable: false });
  }
  return parsed;
}

/**
 * Resolves Google Drive viewer links to direct download URLs; returns validated URLs untouched otherwise.
 * @param {string} rawUrl
 * @returns {{ sourceUrl: string, resolvedUrl: string, host: string, isDrive: boolean }}
 */
export function resolveMirrorSourceUrl(rawUrl) {
  const validated = validatePublicHttpUrl(rawUrl);
  const href = validated.href;
  const host = validated.hostname.toLowerCase();

  if (host === 'drive.google.com' || host === 'drive.usercontent.google.com') {
    const fileMatch = validated.pathname.match(/\/file\/d\/([\w-]+)/);
    const id = fileMatch?.[1] || validated.searchParams.get('id');
    if (id && /^[\w-]{1,200}$/.test(id)) {
      return {
        sourceUrl: href,
        resolvedUrl: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`,
        host,
        isDrive: true,
      };
    }
  }

  return { sourceUrl: href, resolvedUrl: href, host, isDrive: false };
}

/**
 * Checks whether the first 1024 bytes contain the `%PDF-` signature.
 * @param {Uint8Array} bytes
 * @returns {boolean}
 */
export function hasPdfSignature(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < PDF_MAGIC.length) return false;
  const limit = Math.min(bytes.length - PDF_MAGIC.length + 1, 1024);
  for (let i = 0; i < limit; i += 1) {
    let matched = true;
    for (let j = 0; j < PDF_MAGIC.length; j += 1) {
      if (bytes[i + j] !== PDF_MAGIC[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

/**
 * Computes lowercase SHA-256 hex digest using Web Crypto.
 * @param {Uint8Array} bytes
 * @returns {Promise<string>}
 */
export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Builds deterministic R2 object key: exam-notices/{year}/{month}/{sanitized-id}.pdf
 * @param {string} notificationId
 * @param {string} publishedDate
 * @returns {string}
 */
export function buildExamNoticeR2Key(notificationId, publishedDate = '') {
  const match = String(publishedDate || '').match(/^(\d{4})-(\d{2})/);
  const now = new Date();
  const year = match ? match[1] : String(now.getUTCFullYear());
  const month = match ? match[2] : String(now.getUTCMonth() + 1).padStart(2, '0');
  const safeId = String(notificationId || '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  if (!safeId) throw new Error('Invalid notification ID for R2 key');
  return `exam-notices/${year}/${month}/${safeId}.pdf`;
}

/**
 * Computes retry delay (ms) for temporary failures.
 * @param {number} attempts
 * @returns {number}
 */
export function computeBackoffMs(attempts) {
  const schedule = [5 * 60_000, 30 * 60_000, 2 * 3600_000, 12 * 3600_000, 24 * 3600_000];
  const idx = Math.max(0, Math.min(schedule.length - 1, (Number(attempts) || 1) - 1));
  return schedule[idx];
}

function classifyHtmlFailure(htmlSnippet, isDrive) {
  const lower = htmlSnippet.toLowerCase();
  if (isDrive) {
    if (lower.includes('quota') || lower.includes('too many users')) {
      return Object.assign(new Error('Google Drive download quota exceeded'), {
        code: 'DRIVE_QUOTA',
        retryable: true,
      });
    }
    if (lower.includes('access') || lower.includes('permission') || lower.includes('sign in')) {
      return Object.assign(new Error('Google Drive file is permission-restricted'), {
        code: 'DRIVE_PERMISSION_DENIED',
        retryable: false,
      });
    }
  }
  return Object.assign(new Error('Source returned HTML instead of a PDF'), {
    code: 'HTML_RESPONSE',
    retryable: false,
  });
}

/**
 * Safely downloads and verifies a public PDF URL with SSRF, redirect, size, and signature checks.
 * @param {string} rawUrl
 * @param {object} [options]
 * @returns {Promise<{ bytes: Uint8Array, size: number, sha256: string, contentType: string, sourceUrl: string, resolvedUrl: string, finalUrl: string, host: string }>}
 */
export async function fetchPdfSafely(rawUrl, options = {}) {
  const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : DEFAULT_MAX_BYTES;
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl || fetch;

  const { sourceUrl, resolvedUrl, host, isDrive } = resolveMirrorSourceUrl(rawUrl);
  let currentUrl = resolvedUrl;
  let response = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    validatePublicHttpUrl(currentUrl);
    try {
      response = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          Accept: 'application/pdf,*/*;q=0.8',
          'User-Agent': 'OnlibryExamMirror/1.0 (+https://onlibry.in)',
        },
      });
    } catch (err) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      throw Object.assign(
        new Error(isTimeout ? 'Upstream PDF request timed out' : `Network error: ${err?.message || 'fetch failed'}`),
        { code: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR', retryable: true }
      );
    }

    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      await response.body?.cancel?.().catch(() => {});
      if (!loc) {
        throw Object.assign(new Error('Redirect response missing Location header'), {
          code: 'INVALID_REDIRECT',
          retryable: false,
        });
      }
      if (hop === MAX_REDIRECTS) {
        throw Object.assign(new Error('Too many redirects'), {
          code: 'REDIRECT_LOOP',
          retryable: false,
        });
      }
      const nextUrl = new URL(loc, currentUrl);
      if (isDrive && nextUrl.hostname.toLowerCase() === 'accounts.google.com') {
        throw Object.assign(new Error('Google Drive file is permission-restricted (requires sign-in)'), {
          code: 'DRIVE_PERMISSION_DENIED',
          retryable: false,
        });
      }
      currentUrl = nextUrl.href;
      continue;
    }
    break;
  }

  if (!response) {
    throw Object.assign(new Error('No response from upstream server'), { code: 'EMPTY_RESPONSE', retryable: true });
  }

  if (!response.ok) {
    await response.body?.cancel?.().catch(() => {});
    const status = response.status;
    const retryable = status === 408 || status === 429 || status >= 500;
    const code = isDrive && (status === 401 || status === 403) ? 'DRIVE_PERMISSION_DENIED' : `HTTP_${status}`;
    throw Object.assign(new Error(`Upstream returned HTTP ${status}`), { code, retryable });
  }

  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel?.().catch(() => {});
    throw Object.assign(new Error(`PDF exceeds max size (${maxBytes} bytes)`), {
      code: 'OVERSIZED_PDF',
      retryable: false,
    });
  }

  if (!response.body) {
    throw Object.assign(new Error('Upstream response body is empty'), { code: 'EMPTY_PDF', retryable: false });
  }

  const reader = response.body.getReader();
  const chunks = [];
  let totalSize = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.length === 0) continue;
      totalSize += value.length;
      if (totalSize > maxBytes) {
        throw Object.assign(new Error(`PDF exceeds max size (${maxBytes} bytes)`), {
          code: 'OVERSIZED_PDF',
          retryable: false,
        });
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err?.code === 'OVERSIZED_PDF') throw err;
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw Object.assign(
      new Error(isTimeout ? 'PDF download timed out' : `Interrupted download: ${err?.message || 'stream error'}`),
      { code: isTimeout ? 'TIMEOUT' : 'INTERRUPTED_DOWNLOAD', retryable: true }
    );
  } finally {
    await reader.cancel().catch(() => {});
  }

  if (totalSize === 0) {
    throw Object.assign(new Error('Downloaded PDF file is empty (0 bytes)'), {
      code: 'EMPTY_PDF',
      retryable: false,
    });
  }

  const bytes = new Uint8Array(totalSize);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }

  if (!hasPdfSignature(bytes)) {
    const headText = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 1024));
    const ct = String(response.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || /<!doctype html|<html/i.test(headText)) {
      throw classifyHtmlFailure(headText, isDrive);
    }
    throw Object.assign(new Error('File does not have a valid %PDF- signature'), {
      code: 'INVALID_PDF_SIGNATURE',
      retryable: false,
    });
  }

  const sha256 = await sha256Hex(bytes);
  return {
    bytes,
    size: totalSize,
    sha256,
    contentType: 'application/pdf',
    sourceUrl,
    resolvedUrl,
    finalUrl: currentUrl,
    host,
  };
}

/**
 * Builds CORS + Range headers for serving a mirrored PDF from R2.
 * @param {string | null} requestOrigin
 * @returns {Record<string, string>}
 */
export function buildR2DeliveryHeaders(requestOrigin) {
  const headers = {
    'Content-Type': 'application/pdf',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=86400',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Length, Content-Range, Content-Type, ETag',
  };
  if (requestOrigin && ALLOWED_CORS_ORIGINS.has(requestOrigin)) {
    headers['Access-Control-Allow-Origin'] = requestOrigin;
    headers['Vary'] = 'Origin';
  }
  return headers;
}
