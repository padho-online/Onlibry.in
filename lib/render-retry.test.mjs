import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyRenderError,
  isRetryableRenderErrorText,
  renderRetryDecision,
  MAX_TIMEOUT_RENDER_ATTEMPTS,
  MAX_TRANSIENT_RENDER_ATTEMPTS,
} from './render-retry.js';

test('classifies capacity, timeout, transient and permanent render errors', () => {
  assert.equal(classifyRenderError({ code: 'BROWSER_CAPACITY', status: 429, message: 'Rendering capacity is temporarily unavailable' }), 'capacity');
  assert.equal(classifyRenderError({ code: 'RENDER_TIMEOUT', status: 504, message: 'Rendering timed out; it will retry' }), 'timeout');
  assert.equal(classifyRenderError(Object.assign(new Error('queryA ENOTFOUND www.knruhs.telangana.gov.in'), { code: 'ENOTFOUND' })), 'transient');
  assert.equal(classifyRenderError(new Error('Remote PDF unavailable (HTTP 500)')), 'transient');
  assert.equal(classifyRenderError(new Error('Drive download failed (HTTP 503)')), 'transient');
  assert.equal(classifyRenderError(new Error('The operation was aborted due to timeout')), 'transient');
  assert.equal(classifyRenderError(new Error('Protocol error (Target.closeTarget): No target with given id found')), 'transient');
  assert.equal(classifyRenderError(new Error('Protocol error (Runtime.callFunctionOn): Target closed')), 'transient');
  assert.equal(classifyRenderError(new Error('Remote PDF unavailable (HTTP 404)')), 'permanent');
  assert.equal(classifyRenderError(new Error('Unsupported notice host on Cloudflare')), 'permanent');
  assert.equal(classifyRenderError(new Error('PDF exceeds 60 pages')), 'permanent');
  assert.equal(classifyRenderError(null, ''), 'permanent');
});

test('capacity deferral never fails the post and keeps the queue retry time', () => {
  const now = Date.UTC(2026, 11, 18, 9);
  const decision = renderRetryDecision({ code: 'BROWSER_CAPACITY', status: 429, message: 'Rendering capacity is temporarily unavailable', retryAt: Date.UTC(2026, 11, 19) }, { renderAttempts: 20 }, now);
  assert.equal(decision.status, 'pending');
  assert.equal(decision.attempts, 21);
  assert.equal(decision.retryAt, Date.UTC(2026, 11, 19));
});

test('timeouts retry with backoff and fail only after the timeout limit', () => {
  const now = Date.UTC(2026, 11, 18, 9);
  const error = { code: 'RENDER_TIMEOUT', status: 504, message: 'Rendering timed out; it will retry' };
  let record = {};
  for (let i = 1; i <= MAX_TIMEOUT_RENDER_ATTEMPTS; i++) {
    const decision = renderRetryDecision(error, record, now);
    assert.equal(decision.status, 'pending');
    assert.equal(decision.timeoutAttempts, i);
    assert.ok(decision.retryAt > now);
    record = { renderAttempts: decision.attempts, renderTimeoutAttempts: decision.timeoutAttempts };
  }
  const failed = renderRetryDecision(error, record, now);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.timeoutAttempts, MAX_TIMEOUT_RENDER_ATTEMPTS + 1);
});

test('transient upstream errors retry with backoff and then fail', () => {
  const now = Date.UTC(2026, 11, 18, 9);
  const error = new Error('Remote PDF unavailable (HTTP 500)');
  let record = {};
  for (let i = 1; i <= MAX_TRANSIENT_RENDER_ATTEMPTS; i++) {
    const decision = renderRetryDecision(error, record, now);
    assert.equal(decision.status, 'pending');
    assert.equal(decision.transientAttempts, i);
    assert.ok(decision.retryAt > now);
    record = { renderAttempts: decision.attempts, renderTransientAttempts: decision.transientAttempts };
  }
  const failed = renderRetryDecision(error, record, now);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.transientAttempts, MAX_TRANSIENT_RENDER_ATTEMPTS + 1);
});

test('permanent errors fail immediately and old transient failures can retry', () => {
  const now = Date.UTC(2026, 11, 18, 9);
  const decision = renderRetryDecision(new Error('Unsupported notice host on Cloudflare'), { renderAttempts: 0 }, now);
  assert.equal(decision.status, 'failed');
  assert.equal(decision.retryAt, 0);
  assert.equal(isRetryableRenderErrorText('Remote PDF unavailable (HTTP 500)'), true);
  assert.equal(isRetryableRenderErrorText('Rendering capacity is temporarily unavailable'), true);
  assert.equal(isRetryableRenderErrorText('Rendering timed out; it will retry'), true);
  assert.equal(isRetryableRenderErrorText('PDF exceeds 60 pages'), false);
  assert.equal(isRetryableRenderErrorText(''), false);
});
