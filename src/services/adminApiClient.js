const TRANSIENT_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;

function createRequestId() {
  try { return globalThis.crypto.randomUUID(); }
  catch { return `ol-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; }
}

function endpointPath(input) {
  try {
    const base = globalThis.location?.origin || 'https://onlibry.invalid';
    const path = new URL(typeof input === 'string' ? input : input.url, base).pathname;
    return path
      .replace(/\/delete\/[^/]+/i, '/delete/:file')
      .replace(/\/[0-9a-f]{24,}/gi, '/:id')
      .replace(/\/\d{8,}(?:_[^/]*)?/g, '/:id');
  } catch { return '/unknown'; }
}

function contentTypeOf(response) {
  return (response.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
}

function isJsonType(type) {
  return type === 'application/json' || type.endsWith('+json');
}

function retryAfterMs(value, now) {
  if (!value) return null;
  const seconds = Number(value);
  const ms = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : Date.parse(value) - now;
  return Number.isFinite(ms) ? Math.max(0, Math.min(5000, ms)) : null;
}

function friendlyError(status, issue) {
  if (status === 401) return 'Your admin session expired. Sign in again and retry.';
  if (status === 403) return 'Your account does not have permission to do this.';
  if (status === 413) return 'The request is too large for the service to accept.';
  if (status === 429) return 'The service is busy. Wait a moment and try again.';
  if (issue === 'network') return 'Could not reach the service. Check your connection and retry.';
  if (issue === 'empty') return 'The service returned an empty response. Retry the request.';
  if (issue === 'content-type' || issue === 'invalid-json') return 'The service returned an unexpected response. Retry; if it continues, share the request ID with support.';
  if (status >= 500) return 'The service is temporarily unavailable. Retry in a moment.';
  return `The request could not be completed (HTTP ${status || 'unknown'}).`;
}

function diagnostics({ requestId, module, endpoint, status, contentType, durationMs, attempts, rayId, issue }) {
  return {
    requestId,
    timestamp: new Date().toISOString(),
    module,
    endpoint,
    status,
    contentType: contentType || 'unknown',
    durationMs,
    retryAttempts: Math.max(0, attempts - 1),
    rayId: rayId || null,
    issue
  };
}

function logFailure(details) {
  try {
    console.warn('[Onlibry admin API]', details);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('onlibry-admin-api-error', { detail: details }));
    }
  } catch { /* diagnostics must not mask the request result */ }
}

function jsonResponse(payload, status, headers = {}) {
  const safeHeaders = new Headers(headers);
  safeHeaders.set('Content-Type', 'application/json; charset=utf-8');
  safeHeaders.set('Cache-Control', 'no-store');
  safeHeaders.delete('Content-Length');
  safeHeaders.delete('Content-Encoding');
  safeHeaders.delete('Transfer-Encoding');
  return new Response(JSON.stringify(payload), { status, headers: safeHeaders });
}

/**
 * Fetch an admin JSON endpoint, normalize non-JSON edge/runtime responses and
 * retry only transient GET/HEAD requests. Mutations are never retried here.
 */
export async function adminApiFetch(input, init = {}, options = {}, runtime = {}) {
  const fetchImpl = runtime.fetchImpl || globalThis.fetch;
  const sleep = runtime.sleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const random = runtime.random || Math.random;
  const now = runtime.now || Date.now;
  const method = String(init.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const idempotentPost = method === 'POST' && options.idempotent === true && /^[a-z0-9_-]{8,200}$/i.test(options.idempotencyKey || '');
  const retryable = options.retry !== false && (['GET', 'HEAD'].includes(method) || idempotentPost);
  const maxAttempts = retryable ? Math.max(1, Math.min(idempotentPost ? 2 : MAX_ATTEMPTS, options.maxAttempts || (idempotentPost ? 2 : MAX_ATTEMPTS))) : 1;
  const requestId = options.requestId || init.headers?.get?.('X-Request-ID') || createRequestId();
  const module = options.module || 'admin';
  const endpoint = endpointPath(input);
  const base = globalThis.location?.origin || 'https://onlibry.invalid';
  let sameOrigin = false;
  try { sameOrigin = new URL(typeof input === 'string' ? input : input.url, base).origin === base; } catch { /* keep fetch defaults */ }
  const rawHeaders = init.headers || (input instanceof Request ? input.headers : undefined);
  const headers = sameOrigin ? new Headers(rawHeaders) : (rawHeaders ? new Headers(rawHeaders) : undefined);
  // Cross-origin endpoints (e.g. Google Apps Script) reject custom headers like X-Request-ID in CORS preflight.
  if (sameOrigin) {
    headers.set('X-Request-ID', requestId);
    if (idempotentPost) headers.set('Idempotency-Key', options.idempotencyKey);
  }
  const requestInit = {
    ...init,
    ...(headers ? { headers } : {}),
    ...(sameOrigin ? { redirect: 'error' } : {})
  };
  const started = now();
  let response;
  let networkError = false;
  let attempts = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    attempts = attempt;
    try {
      response = await fetchImpl(input, requestInit);
      if (!TRANSIENT_STATUSES.has(response.status) || attempt === maxAttempts) break;
      const retryDelay = retryAfterMs(response.headers.get('Retry-After'), now()) ?? Math.min(1200, 200 * (2 ** (attempt - 1))) + Math.floor(random() * 150);
      try { await response.body?.cancel(); } catch { /* discarded retry response */ }
      await sleep(retryDelay);
    } catch (error) {
      if (init.signal?.aborted || error?.name === 'AbortError') throw error;
      networkError = true;
      if (attempt === maxAttempts) break;
      await sleep(Math.min(1200, 200 * (2 ** (attempt - 1))) + Math.floor(random() * 150));
    }
  }

  const durationMs = Math.max(0, now() - started);
  const rayId = response?.headers.get('cf-ray') || null;
  const responseType = response ? contentTypeOf(response) : '';
  if (!response) {
    const detail = diagnostics({ requestId, module, endpoint, status: 503, contentType: '', durationMs, attempts, rayId, issue: 'network' });
    logFailure(detail);
    return jsonResponse({ error: friendlyError(503, 'network'), diagnostics: detail }, 503, { 'X-Request-ID': requestId });
  }

  let text;
  try { text = await response.text(); }
  catch {
    const detail = diagnostics({ requestId, module, endpoint, status: response.status, contentType: responseType, durationMs, attempts, rayId, issue: 'body-read' });
    logFailure(detail);
    return jsonResponse({ error: friendlyError(response.status, 'invalid-json'), diagnostics: detail }, response.status >= 400 ? response.status : 502, {
      'X-Request-ID': requestId, ...(rayId ? { 'CF-Ray': rayId } : {})
    });
  }

  if (response.status === 204 || response.status === 205 || !text.trim()) {
    const status = response.ok ? 502 : response.status;
    const issue = response.ok ? 'empty' : 'content-type';
    const detail = diagnostics({ requestId, module, endpoint, status, contentType: responseType, durationMs, attempts, rayId, issue });
    logFailure(detail);
    return jsonResponse({ error: friendlyError(status, issue), diagnostics: detail }, status, {
      'X-Request-ID': requestId, ...(rayId ? { 'CF-Ray': rayId } : {})
    });
  }

  let parsed;
  let issue = null;
  if (!isJsonType(responseType)) issue = 'content-type';
  else {
    try { parsed = JSON.parse(text); }
    catch { issue = 'invalid-json'; }
  }
  if (issue) {
    const status = response.ok ? 502 : response.status;
    const detail = diagnostics({ requestId, module, endpoint, status, contentType: responseType, durationMs, attempts, rayId, issue });
    logFailure(detail);
    return jsonResponse({ error: friendlyError(status, issue), diagnostics: detail }, status, {
      'X-Request-ID': requestId, ...(rayId ? { 'CF-Ray': rayId } : {})
    });
  }

  if (!response.ok || parsed?.success === false) {
    const detail = diagnostics({ requestId, module, endpoint, status: response.status, contentType: responseType, durationMs, attempts, rayId, issue: 'http' });
    logFailure(detail);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      parsed = { ...parsed, diagnostics: parsed.diagnostics || detail };
      if (!parsed.error) parsed.error = friendlyError(response.status, 'http');
    }
    return jsonResponse(parsed, response.status, { 'X-Request-ID': requestId, ...(rayId ? { 'CF-Ray': rayId } : {}) });
  }

  if (attempts > 1) {
    logFailure(diagnostics({ requestId, module, endpoint, status: response.status, contentType: responseType, durationMs, attempts, rayId, issue: 'recovered' }));
  }
  return jsonResponse(parsed, response.status, { 'X-Request-ID': requestId, ...(rayId ? { 'CF-Ray': rayId } : {}) });
}

export function readAdminJson(response) {
  return response.json().catch(() => ({ error: 'The service returned an invalid response.' }));
}

export function adminApiFetchForTest(input, init, options, runtime) {
  return adminApiFetch(input, init, options, runtime);
}
