const MINUTE = 60_000;
export const MAX_TIMEOUT_RENDER_ATTEMPTS = 6;
export const MAX_TRANSIENT_RENDER_ATTEMPTS = 6;

const TRANSIENT_MESSAGE = [
  /Rendering timed out/i,
  /Remote PDF unavailable \(HTTP (?:408|425|429|5\d\d)\)/i,
  /Drive download failed \(HTTP (?:408|425|429|5\d\d)\)/i,
  /\b(?:ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|UND_ERR_[A-Z_]+)\b/i,
  /\b(?:fetch failed|socket hang up|network error|operation was aborted due to timeout|aborted due to timeout)\b/i,
  /Protocol error \(/i,
  /No target with given id found/i,
  /Target (?:page, context or browser )?closed/i,
  /(?:Session|Connection|Browser) (?:closed|disconnected|has disconnected)/i,
  /WebSocket is not open|Attempted to use detached Frame|Execution context was destroyed|Cannot find context with specified id/i,
];
const TRANSIENT_CODE = /^(?:ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|UND_ERR_[A-Z_]+)$/i;

function backoff(attempt) {
  return Math.min(15 * MINUTE, 30_000 * 2 ** Math.min(Math.max(attempt - 1, 0), 5));
}

export function classifyRenderError(error, message = '') {
  const text = `${message || ''} ${String(error?.message || '')}`;
  const code = String(error?.code || error?.cause?.code || '');
  const name = String(error?.name || '');
  if (error?.code === 'BROWSER_CAPACITY' || code === 'BROWSER_CAPACITY' || error?.status === 429 ||
      /Rendering capacity is temporarily unavailable/i.test(text)) return 'capacity';
  if (error?.code === 'RENDER_TIMEOUT' || code === 'RENDER_TIMEOUT' || /Rendering timed out/i.test(text)) return 'timeout';
  if (/^(?:AbortError|TimeoutError)$/i.test(name) || TRANSIENT_CODE.test(code) ||
      TRANSIENT_MESSAGE.some(pattern => pattern.test(text))) return 'transient';
  return 'permanent';
}

export function isRetryableRenderErrorText(message = '') {
  return classifyRenderError(null, message) !== 'permanent';
}

/**
 * Decide the next state for a failed render attempt.
 * Capacity errors always defer. Timeouts and transient upstream errors retry
 * with bounded backoff, then fail with the real error. Permanent errors fail
 * immediately.
 */
export function renderRetryDecision(error, record = {}, now = Date.now()) {
  const attempts = (record.renderAttempts || 0) + 1;
  const kind = classifyRenderError(error);
  if (kind === 'capacity') {
    const hinted = Number(error?.retryAt || 0);
    return { status: 'pending', kind, attempts, retryAt: hinted > now ? hinted : now + backoff(attempts) };
  }
  if (kind === 'timeout') {
    const count = (record.renderTimeoutAttempts || 0) + 1;
    if (count > MAX_TIMEOUT_RENDER_ATTEMPTS) {
      return { status: 'failed', kind, attempts, retryAt: 0, timeoutAttempts: count };
    }
    const hinted = Number(error?.retryAt || 0);
    return {
      status: 'pending', kind, attempts, timeoutAttempts: count,
      retryAt: Math.max(hinted, now + backoff(count)),
    };
  }
  if (kind === 'transient') {
    const count = (record.renderTransientAttempts || 0) + 1;
    if (count > MAX_TRANSIENT_RENDER_ATTEMPTS) {
      return { status: 'failed', kind, attempts, retryAt: 0, transientAttempts: count };
    }
    return { status: 'pending', kind, attempts, transientAttempts: count, retryAt: now + backoff(count) };
  }
  return { status: 'failed', kind, attempts, retryAt: 0 };
}
