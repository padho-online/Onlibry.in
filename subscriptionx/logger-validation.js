// subscriptionx/logger-validation.js
// Shared validation and sanitisation for browser-originated LoggerX events.
// The allowlist intentionally covers every documented producer family while
// rejecting malformed, oversized or unknown payloads before any D1 write.

const EVENT_TYPES = new Set([
  'article_open', 'article_read', 'book_read', 'blog_view', 'blog_view_duration',
  'current_affairs_view', 'current_affairs_view_duration', 'file_view', 'file_read',
  'file_saved', 'file_unsaved', 'file_download', 'file_purchased', 'saved_state_synced',
  'mock_start', 'quiz_start', 'mock_complete', 'quiz_complete', 'mock_result_verified',
  'quiz_result_verified', 'explanation_requested', 'search_query', 'page_view', 'page_leave',
  'session_started', 'login', 'logout', 'registration', 'payment_initiated', 'payment_success',
  'payment_failed', 'payment_cancelled', 'payment_pending', 'payment_event', 'purchase_complete',
  'checkout_opened', 'checkout_started', 'checkout_abandoned', 'coupon_applied', 'coupon_invalid',
  'coupon_redeemed', 'cart_action', 'cart_add', 'cart_remove', 'cart_clear', 'cart_restore',
  'subscription_activated', 'subscription_renewed', 'subscription_expired', 'subscription_expiring',
  'subscription_cancelled', 'subscription_suspended', 'subscription_resumed',
  'recommendation_click', 'reading_progress', 'category_explored', 'collection_saved',
  'collection_unsaved', 'collection_open', 'collection_revisit', 'package_purchased',
  'individual_product_purchased', 'benefit_purchased', 'order_created', 'late_legacy_settlement',
  'ad_free', 'ad_request', 'ad_impression', 'ad_no_fill', 'ad_click', 'ad_closed', 'ad_error',
  'ad_blocked', 'ad_rendered', 'ad_eligible', 'ad_timeout', 'ad_skipped'
]);

// Dynamic producer families that append a short status/action suffix.
const EVENT_FAMILY = /^(?:payment|checkout|subscription|ad|cart|file|book|blog|current_affairs|mock|quiz|collection|recommendation|package|order|purchase|reading|explanation|category)_[a-z0-9_]{1,48}$/;

const MODULES = new Set([
  'account', 'engagement', 'files', 'books', 'exams', 'quizzes', 'search', 'commerce',
  'blog', 'current_affairs', 'algorithmx', 'ads', 'notifications', 'catalog', 'system'
]);

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SAFE_EVENT_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,119}$/;
const SAFE_SCHEMA = /^[a-z0-9_]{1,24}$/;
const CONTROL = /[\x00-\x1f\x7f]/;
const MAX_TIMESTAMP_AGE = 30 * 86400000;
const MAX_TIMESTAMP_SKEW = 5 * 60 * 1000;
const MAX_METADATA_JSON = 4000;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const cleanText = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';

function safeMetadata(value, depth = 0) {
  if (value === null) return depth === 0 ? {} : null;
  if (value === undefined) return depth === 0 ? {} : undefined;
  if (typeof value === 'string') return value.replace(CONTROL, ' ').slice(0, 1000);
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'boolean') return value;
  if (depth >= 4) return undefined;
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => safeMetadata(item, depth + 1)).filter((item) => item !== undefined);
  }
  if (!isObject(value)) return undefined;
  const out = {};
  let count = 0;
  for (const [rawKey, raw] of Object.entries(value)) {
    if (count >= 60) break;
    if (typeof rawKey !== 'string' || rawKey.length > 80 || RESERVED_KEYS.has(rawKey) || CONTROL.test(rawKey)) continue;
    const clean = safeMetadata(raw, depth + 1);
    if (clean === undefined) continue;
    out[rawKey] = clean;
    count += 1;
  }
  return out;
}

function safePagePath(value) {
  if (typeof value !== 'string') return null;
  if (!value || value.length > 500 || value.includes('\\') || CONTROL.test(value)) return null;
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  let decoded;
  try { decoded = decodeURIComponent(value.split(/[?#]/)[0]); } catch { return null; }
  if (CONTROL.test(decoded) || decoded.includes('\\') || /%2f|%5c/i.test(value)) return null;
  if (/(^|\/)\.\.(\/|$)/.test(decoded)) return null;
  return value;
}

function safeResourceId(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  if (!text || text.length > 160 || CONTROL.test(text) || /[<>]/.test(text)) return null;
  if (/(^|\/)\.\.(\/|$)/.test(text)) return null;
  return text;
}

/**
 * Validate and normalise one LoggerX event. Returns null when the event must be
 * skipped. `now` is server time in ms.
 */
export function validateLoggerEvent(input, now = Date.now()) {
  if (!isObject(input)) return null;
  const eventType = cleanText(input.event_type, 80);
  const module = cleanText(input.module, 60);
  if (!eventType || !module) return null;
  if (!EVENT_TYPES.has(eventType) && !EVENT_FAMILY.test(eventType)) return null;
  if (!MODULES.has(module)) return null;

  let eventId = null;
  if (input.event_id !== undefined && input.event_id !== null && input.event_id !== '') {
    if (typeof input.event_id !== 'string') return null;
    eventId = input.event_id.trim();
    if (!SAFE_EVENT_ID.test(eventId)) return null;
  }

  const schemaVersion = input.schema_version === undefined || input.schema_version === null || input.schema_version === ''
    ? 'v1' : String(input.schema_version).trim();
  if (!SAFE_SCHEMA.test(schemaVersion)) return null;

  let timestamp = now;
  if (input.timestamp !== undefined && input.timestamp !== null && input.timestamp !== '') {
    const raw = Number(input.timestamp);
    if (!Number.isFinite(raw) || raw <= 0) return null;
    if (raw < now - MAX_TIMESTAMP_AGE || raw > now + MAX_TIMESTAMP_SKEW) return null;
    timestamp = Math.trunc(raw);
  }

  let sessionId = null;
  if (input.session_id !== undefined && input.session_id !== null && input.session_id !== '') {
    if (typeof input.session_id !== 'string' || input.session_id.length > 120 || CONTROL.test(input.session_id)) return null;
    sessionId = input.session_id.trim() || null;
  }

  const resourceType = input.resource_type === null || input.resource_type === undefined || input.resource_type === ''
    ? null : cleanText(String(input.resource_type), 40);
  if (input.resource_type && !resourceType) return null;
  const resourceId = safeResourceId(input.resource_id);
  if (input.resource_id !== undefined && input.resource_id !== null && input.resource_id !== '' && resourceId === null) return null;
  const resourceName = input.resource_name === undefined || input.resource_name === null ? null : cleanText(String(input.resource_name), 300).replace(CONTROL, ' ');
  const category = input.category === undefined || input.category === null ? null : cleanText(String(input.category), 80).replace(CONTROL, ' ');
  const status = input.status === undefined || input.status === null ? 'ok' : String(input.status);

  if (input.metadata !== undefined && input.metadata !== null && !isObject(input.metadata)) return null;
  const metadata = safeMetadata(input.metadata || {}, 0);
  if (!isObject(metadata)) return null;
  if (metadata.page_path !== undefined) {
    const pagePath = safePagePath(metadata.page_path);
    if (!pagePath) return null;
    metadata.page_path = pagePath;
  }
  const encoded = JSON.stringify(metadata);
  if (encoded.length > MAX_METADATA_JSON) {
    return {
      eventId, eventType, module, schemaVersion, sessionId, timestamp,
      resourceType, resourceId, resourceName, category, status,
      metadata: { page_path: metadata.page_path || '', truncated: true }
    };
  }

  return {
    eventId, eventType, module, schemaVersion, sessionId, timestamp,
    resourceType, resourceId, resourceName, category, status, metadata
  };
}
