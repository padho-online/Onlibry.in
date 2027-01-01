import { algorithmAction, rebuildTrends } from '../algorithmx/worker.js';
import { activityPage, deleteActivity, isActivityExcluded, listActivityExclusions, readingEvent, readingSchema,
  setActivityExclusion, updateReadingEvent } from './user-activity.js';
import { validateBlogView, claimBlogViewReceipt, recordBlogView, applyBlogDuration,
  blogAnalytics, blogCanonicalStats } from './blog-analytics.js';
import { validateCurrentAffairsView, claimCurrentAffairsViewReceipt, recordCurrentAffairsView,
  applyCurrentAffairsDuration, currentAffairsAnalytics, currentAffairsCanonicalStats,
  currentAffairsTopViewed } from './current-affairs-analytics.js';
import { validateLoggerEvent } from './logger-validation.js';
import { bookIdPattern, bookPermissions, bookPurchasePrice } from '../booksenginex/permissions.mjs';
import { evaluateBookAccess, publishedBook } from './book-access.js';
import { activeGrants, activeSubscription } from './active-grants.js';
// subscriptionx/worker.js
// Cloudflare Worker for SubscriptionX: plans, packages, entitlement engine,
// Razorpay lifecycle, LoggerX, CRMX, analytics, recommendations and notifications.
//
// Security model:
// - Vercel (`lib/subscriptionx-core.js`) verifies Firebase users/admins and injects
//   X-User-Id / X-Admin-Id. The worker never trusts a client-supplied userId when
//   SUBSCRIPTION_GATEWAY_SECRET is configured.
// - Razorpay signatures and webhooks are verified with HMAC-SHA256 before any
//   entitlement is granted. Amounts always come from D1, never from the browser.

const NO_CACHE = { 'Cache-Control': 'no-store' };
const JSON_HEADERS = { 'Content-Type': 'application/json', ...NO_CACHE };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const nowMs = () => Date.now();
const newId = (prefix, length = 18) => prefix + crypto.randomUUID().replace(/-/g, '').slice(0, length);
const anonymousRateBuckets = new Map();
const round2 = (value) => Math.round(Number(value || 0) * 100) / 100;
const toPaise = (value) => Math.round(Number(value || 0) * 100);
const fromPaise = (value) => Math.round(Number(value || 0)) / 100;
const bookBenefitPermissions = { book_read: bookPermissions.read, book_pdf: bookPermissions.pdf, book_offline: bookPermissions.offline };
const booksCheckoutReady = env => env.BOOKS_ENGINE_ENABLED === 'true' && env.BOOKS_CHECKOUT_ENABLED === 'true' &&
  Boolean(env.SUBSCRIPTION_GATEWAY_SECRET);

// ---------------------------------------------------------------------------
// Fresh commercial generation
// ---------------------------------------------------------------------------
// A commercial generation isolates the current commercial system from every
// record written before the cutover. Only rows stamped with the active
// generation can authorize access, appear in My Purchases / My Subscriptions,
// or count as owned. Legacy rows are preserved untouched for support, refund
// and audit purposes.
//
// `legacy` is the default for unstamped writes, so a missed stamp fails closed
// (no access) instead of silently inheriting fresh access.
const LEGACY_GENERATION = 'legacy';
const DEFAULT_GENERATION = 'fresh-1';

function commercialGeneration(env) {
  const override = env?.COMMERCIAL_GENERATION;
  return typeof override === 'string' && /^[a-z0-9][a-z0-9-]{1,31}$/.test(override)
    ? override
    : DEFAULT_GENERATION;
}

// SQL fragment for the active generation. The value is validated above, so it
// is safe to interpolate (and keeps the many existing bind lists unchanged).
function generationSql(env) {
  return `generation='${commercialGeneration(env)}'`;
}

const first = (db, sql, ...params) => db.prepare(sql).bind(...params).first();
const all = (db, sql, ...params) => db.prepare(sql).bind(...params).all().then((res) => res.results || []);
const run = (db, sql, ...params) => db.prepare(sql).bind(...params).run();

function parseJson(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function arrayFrom(value) {
  if (Array.isArray(value)) return value;
  const parsed = parseJson(value, []);
  return Array.isArray(parsed) ? parsed : [];
}

function bool(value) {
  return value === true || value === 1 || value === '1' || value === 'true';
}

function int(value, fallback = 0) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clampLimit(value, fallback = 100, max = 500) {
  const parsed = int(value, fallback);
  if (parsed <= 0) return fallback;
  return Math.min(parsed, max);
}

function normalizeResourceType(type) {
  const value = String(type || '').trim().toLowerCase();
  if (value === 'mocktest' || value === 'mock-test' || value === 'test') return 'mock';
  if (value === 'pdf') return 'file';
  return value;
}

function normalizeContentItems(content) {
  const list = [];
  const seen = new Set();
  const push = (type, id) => {
    const resourceType = normalizeResourceType(type);
    const resourceId = String(id ?? '').trim();
    if (!resourceType || (['all','all_website'].includes(resourceType) && resourceId !== '*')) return;
    if (resourceType !== 'all_website' && resourceType !== 'all' && !resourceId) return;
    const finalType = resourceType === 'all' ? 'all_website' : resourceType;
    const finalId = finalType === 'all_website' ? '*' : resourceId;
    const key = finalType + ':' + finalId.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push({ type: finalType, id: finalId });
  };

  for (const raw of Array.isArray(content) ? content : []) {
    if (typeof raw === 'string') {
      const [type, ...rest] = raw.split(':');
      push(type, rest.join(':'));
      continue;
    }
    if (!raw || typeof raw !== 'object') continue;
    const type = raw.type || raw.resource_type || raw.resourceType;
    const id = raw.id ?? raw.resource_id ?? raw.resourceId ?? raw.value;
    push(type, id);
  }
  return list;
}

// Dynamic package conditions are stored as [{field,operator,values}]. They are
// evaluated against live catalog metadata at request time, never against the
// browser. Supported fields are intentionally limited to values the catalog
// actually exposes.
const CONDITION_FIELDS = new Set(['type', 'category', 'subject', 'subcategory', 'folder', 'tag', 'year', 'free', 'title', 'book_id',
  'course', 'university', 'examination', 'language']);
const CONDITION_OPERATORS = new Set(['in', 'not_in', 'equals', 'contains']);

export function normalizeConditions(value) {
  const raw = Array.isArray(value) ? value : [];
  const out = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const field = String(entry.field || '').trim().toLowerCase();
    if (!CONDITION_FIELDS.has(field)) continue;
    const operator = CONDITION_OPERATORS.has(entry.operator) ? entry.operator : 'in';
    const values = (Array.isArray(entry.values) ? entry.values : [entry.value])
      .map((item) => String(item ?? '').trim())
      .filter(Boolean)
      .slice(0, 50);
    if (!values.length) continue;
    out.push({ field, operator, values });
  }
  return out;
}

function conditionValues(resource, field) {
  if (field === 'type') return [normalizeResourceType(resource.type)];
  if (field === 'book_id') return resource.type === 'book' ? [resource.id] : [];
  if (field === 'category') return [resource.category];
  if (field === 'subject') return [resource.subject];
  if (field === 'subcategory') return [resource.subcategory];
  if (field === 'folder') return [...(resource.folders || []),resource.folderId];
  if (field === 'tag' || field === 'tags') return arrayFrom(resource.tags);
  if (field === 'year') return [resource.year, String(resource.title || '').match(/(?:19|20)\d{2}/)?.[0]];
  if (field === 'free') return [resource.free === true || resource.free === 1 ? 'true' : resource.free === false || resource.free === 0 ? 'false' : ''];
  if (field === 'title') return [resource.title, resource.name];
  if (['course','university','examination','language'].includes(field)) return [resource[field]];
  return [];
}

export function conditionMatches(conditions, operator, resource) {
  const list = normalizeConditions(conditions);
  if (!list.length || list.length !== conditions.length ||
      !['AND', 'OR'].includes(String(operator || 'AND').toUpperCase()) ||
      conditions.some(condition => condition.operator && !CONDITION_OPERATORS.has(condition.operator))) return false;
  const matches = list.map((condition) => {
    const available = conditionValues(resource, condition.field)
      .filter((value) => value !== undefined && value !== null)
      .map((value) => String(value).trim().toLowerCase())
      .filter(Boolean);
    const wanted = condition.values.map((value) => value.toLowerCase());
    const partial = condition.operator === 'contains' && (resource.type !== 'book' || condition.field !== 'tag');
    const hit = wanted.some((value) => available.some((candidate) => partial ? candidate.includes(value) : candidate === value));
    if (condition.operator === 'not_in') return available.length > 0 && !hit;
    return hit;
  });
  return String(operator || 'AND').toUpperCase() === 'OR' ? matches.some(Boolean) : matches.every(Boolean);
}

export function scopeMatches(resource, scope) {
  return normalizeContentItems(scope).some((selector) => {
    if (selector.type === 'all_website') return true;
    if (selector.type === normalizeResourceType(resource.type)) {
      return selector.id === '*' || selector.id === String(resource.id || '');
    }
    if (selector.type === 'folder') return normalizeResourceType(resource.type) === 'file' && conditionValues(resource,'folder').some(folder => folder != null && String(folder) === selector.id);
    if (selector.type === 'category') return selector.id.toLowerCase() === String(resource.category || '').toLowerCase();
    if (selector.type === 'subcategory') return selector.id.toLowerCase() === String(resource.subcategory || '').toLowerCase();
    if (selector.type === 'subject') return selector.id.toLowerCase() === String(resource.subject || '').toLowerCase();
    return false;
  });
}

export function filePackageCovers(pkg, resource, folders = []) {
  const context = {...resource,folders:[...(resource.folders || []),...folders]};
  if (scopeMatches(context, arrayFrom(pkg.excluded_content))) return false;
  return scopeMatches(context, arrayFrom(pkg.included_content)) ||
    (pkg.inclusion_mode === 'dynamic' && conditionMatches(arrayFrom(pkg.conditions), pkg.condition_operator, context));
}

export function explanationPeriodStart(policy, now = nowMs()) {
  const date = new Date(now);
  if (policy === 'daily') return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  if (policy === 'weekly') {
    const day = date.getUTCDay();
    const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    return start - ((day + 6) % 7) * 86400000;
  }
  if (policy === 'monthly') return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  return 0;
}

export function priceReview(freeMark, price) {
  if (freeMark !== 0 && freeMark !== 1) return 'missing_mark';
  if (freeMark === 1) return 'ok';
  if (price === null || price === undefined || price === '') return 'missing_price';
  const value = Number(price);
  if (!Number.isFinite(value) || value <= 0) return 'invalid_price';
  return 'ok';
}

export function expiryFrom(duration, unit, base = nowMs()) {
  if (unit === 'lifetime') return null;
  if (!['days', 'weeks', 'months', 'years'].includes(unit) ||
      !['number', 'string'].includes(typeof duration) ||
      !Number.isSafeInteger(Number(duration)) || Number(duration) < 1) {
    throw new RequestError('Enter a positive whole duration and supported validity unit');
  }
  const count = Number(duration);
  const date = new Date(base);
  if (unit === 'days' || unit === 'weeks') {
    date.setUTCDate(date.getUTCDate() + count * (unit === 'weeks' ? 7 : 1));
  } else {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + count * (unit === 'years' ? 12 : 1));
    const last = new Date(date);
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    date.setUTCDate(Math.min(day, last.getUTCDate()));
  }
  if (!Number.isFinite(date.getTime())) throw new RequestError('Validity exceeds the supported date range');
  return date.getTime();
}

function maxExpiry(a, b) {
  if (a === null || b === null) return null;
  return Math.max(Number(a || 0), Number(b || 0));
}

function longestGrant(grants) {
  return grants.reduce((best, grant) => {
    if (!best || (best.access_expires_at !== null &&
      (grant.access_expires_at === null || grant.access_expires_at > best.access_expires_at))) return grant;
    return best;
  }, null);
}

function isActiveWindow(row, now = nowMs()) {
  if (!row) return false;
  const start = row.start_date ? Date.parse(row.start_date) : null;
  const end = row.end_date ? Date.parse(row.end_date) : null;
  if (start && !Number.isNaN(start) && now < start) return false;
  if (end && !Number.isNaN(end) && now > end) return false;
  return row.expires_at === null || row.expires_at === undefined || Number(row.expires_at) > now;
}

function hashKey(text) {
  let hash = 2166136261;
  const input = String(text || '');
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function timingSafeEqual(a, b) {
  const left = String(a || '');
  const right = String(b || '');
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

function bytesToHex(buffer) {
  return Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hmacSha256Hex(secret, message) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(String(message)));
  return bytesToHex(signature);
}

export async function verifyRazorpaySignature({ orderId, paymentId, signature, secret }) {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const expected = await hmacSha256Hex(secret, `${orderId}|${paymentId}`);
  return timingSafeEqual(expected, signature);
}

export async function verifyWebhookSignature({ body, signature, secret }) {
  if (!body || !signature || !secret) return false;
  const expected = await hmacSha256Hex(secret, body);
  return timingSafeEqual(expected, signature);
}

// The caller credential is rotated in place. Both the existing binding and the
// overlap binding authenticate the gateway so a caller can move before the
// previous value is retired. See
// docs/CLOUDFLARE_MIGRATION.md#gateway-credential-recovery-and-rotation-plan.
function gatewaySecrets(env) {
  const primary = env.SUBSCRIPTION_GATEWAY_SECRET;
  const overlap = env.SUBSCRIPTION_GATEWAY_SECRET_NEXT;
  return [
    ...(typeof primary === 'string' && primary ? [primary] : []),
    ...(typeof overlap === 'string' && overlap.length >= 32 ? [overlap] : []),
  ];
}

function verifyGateway(request, env) {
  const secrets = gatewaySecrets(env);
  if (!secrets.length) return env.REQUIRE_GATEWAY !== 'true';
  const authHeader = request.headers.get('Authorization') || '';
  return secrets.some(secret => timingSafeEqual(authHeader, 'Bearer ' + secret));
}

function actorIds(request, env, body, url) {
  const trustedOnly = gatewaySecrets(env).length > 0;
  const userId = request.headers.get('X-User-Id') ||
    (trustedOnly ? null : (body?.userId || url.searchParams.get('userId')));
  const adminId = request.headers.get('X-Admin-Id') ||
    (trustedOnly ? null : (body?.adminId || url.searchParams.get('adminId')));
  return { userId: userId || null, adminId: adminId || null };
}

// LoggerX identity. In production the Vercel proxy forwards the verified Firebase
// display name and email. Client-supplied names/emails are ignored whenever the
// shared gateway secret is configured, so a browser cannot impersonate a user.
function trustedIdentity(request, env, ev) {
  const trustedOnly = gatewaySecrets(env).length > 0;
  const rawName = request.headers.get('X-User-Name') || (trustedOnly ? null : ev?.user_name);
  const rawEmail = request.headers.get('X-User-Email') || (trustedOnly ? null : ev?.user_email);
  return {
    name: rawName ? String(rawName).trim().slice(0, 120) || null : null,
    email: rawEmail ? String(rawEmail).trim().slice(0, 200) || null : null
  };
}

function requireUser(userId) {
  if (!userId) throw new RequestError('Sign in required', 401);
  return userId;
}

function requireAdmin(adminId) {
  if (!adminId) throw new RequestError('Admin authorization required', 403);
  return adminId;
}

// ---------------------------------------------------------------------------
// Settings & coupons
// ---------------------------------------------------------------------------

export async function loadSettings(db) {
  const rows = await all(db, 'SELECT key, value FROM sub_settings');
  const settings = {};
  for (const row of rows) settings[row.key] = row.value;
  return settings;
}

export function computeCouponDiscount(coupon, price) {
  const amount = Number(price || 0);
  if (!coupon || amount <= 0) return 0;
  let discount = 0;
  if (coupon.discount_type === 'percentage') {
    discount = (amount * Number(coupon.discount_value || 0)) / 100;
    const max = Number(coupon.max_discount || 0);
    if (max > 0 && discount > max) discount = max;
  } else {
    discount = Number(coupon.discount_value || 0);
  }
  if (!Number.isFinite(discount) || discount < 0) return 0;
  return Math.min(round2(discount), round2(amount));
}

function couponApplies(stored, itemType, itemId) {
  const parsed = parseJson(stored, stored);
  if (parsed === '*' || parsed === '' || parsed === null || parsed === undefined) return true;
  const list = Array.isArray(parsed) ? parsed.map(String) : [String(parsed)];
  if (list.includes('*')) return true;
  return list.includes(String(itemId));
}

export async function validateCoupon(db, { code, itemType, itemId, price, userId, now = nowMs() }) {
  const normalized = String(code || '').trim().toUpperCase();
  if (!normalized) return { valid: false, reason: 'Enter a coupon code', discount: 0 };

  const coupon = await first(db, 'SELECT * FROM sub_coupons WHERE code=?', normalized);
  if (!coupon) return { valid: false, reason: 'Coupon not found', discount: 0 };
  if (coupon.status !== 'active') return { valid: false, reason: 'Coupon is inactive', discount: 0 };
  if (coupon.valid_from && now < Number(coupon.valid_from)) return { valid: false, reason: 'Coupon is not active yet', discount: 0 };
  if (coupon.valid_until && now > Number(coupon.valid_until)) return { valid: false, reason: 'Coupon has expired', discount: 0 };
  if (Number(price || 0) < Number(coupon.min_order_amount || 0)) {
    return { valid: false, reason: `Minimum order is ₹${coupon.min_order_amount}`, discount: 0 };
  }
  if (coupon.total_limit !== null && coupon.total_limit !== undefined && Number(coupon.used_count || 0) >= Number(coupon.total_limit)) {
    return { valid: false, reason: 'Coupon usage limit reached', discount: 0 };
  }
  if (!couponApplies(coupon.applicable_plans, itemType, itemId) && itemType === 'plan') {
    return { valid: false, reason: 'Coupon is not valid for this plan', discount: 0 };
  }
  if (!couponApplies(coupon.applicable_packages, itemType, itemId) && itemType === 'package') {
    return { valid: false, reason: 'Coupon is not valid for this package', discount: 0 };
  }

  if (userId) {
    const used = await first(
      db,
      'SELECT count(*) AS count FROM sub_coupon_redemptions WHERE coupon_id=? AND user_id=?',
      coupon.id, userId
    );
    const userLimit = Number(coupon.user_limit || 1);
    if (userLimit > 0 && Number(used?.count || 0) >= userLimit) {
      return { valid: false, reason: 'You have already used this coupon', discount: 0 };
    }
  }

  const discount = computeCouponDiscount(coupon, price);
  if (discount <= 0) return { valid: false, reason: 'Coupon gives no discount on this order', discount: 0 };

  return { valid: true, reason: 'Coupon applied', discount, coupon };
}

// ---------------------------------------------------------------------------
// Entitlement engine
// ---------------------------------------------------------------------------

export async function evaluateAccessBatch(db, {
  userId,
  resourceType,
  items = [],
  generation = DEFAULT_GENERATION
}) {
  const type = normalizeResourceType(resourceType);
  const gen = /^[a-z0-9][a-z0-9-]{1,31}$/.test(String(generation))
    ? String(generation) : DEFAULT_GENERATION;
  const now = nowMs();
  const [entitlements, activeRules] = userId
    ? await Promise.all([
        all(db, activeGrants('sub_entitlements'), userId, gen, now),
        all(db, activeGrants('sub_entitlement_rules'), userId, gen, now),
      ])
    : [[], []];

  const decisions = {};
  for (const item of items) {
    const id = String(item.resourceId ?? '');
    if (item.isFreeResource) {
      decisions[id] = true;
      continue;
    }
    if (!userId) {
      decisions[id] = false;
      continue;
    }
    const resource = {
      type,
      id,
      category: item.category,
      subject: item.subject,
      folderId: item.folderId,
      folders: item.folders || [],
      subcategory: item.subcategory,
      tags: item.tags || [],
      year: item.year ?? null,
      title: item.title ?? null,
      free: false,
    };
    const directMatches = entitlements.filter(grant => {
      if (scopeMatches(resource, arrayFrom(grant.excluded_content))) return false;
      if (grant.resource_type === 'all_website') return true;
      if (grant.resource_type === type && (grant.resource_id === id || grant.resource_id === '*')) return true;
      if (grant.resource_type === 'category' && String(grant.resource_id || '').toLowerCase() === String(item.category || '').toLowerCase()) return true;
      if (grant.resource_type === 'subject' && String(grant.resource_id || '').toLowerCase() === String(item.subject || '').toLowerCase()) return true;
      if (grant.resource_type === 'subcategory' && String(grant.resource_id || '').toLowerCase() === String(item.subcategory || '').toLowerCase()) return true;
      if (grant.source_type === 'individual' && grant.resource_type === type && grant.resource_id === id) return true;
      return false;
    });
    if (directMatches.length > 0) {
      decisions[id] = true;
      continue;
    }
    const ruleMatch = activeRules.some(rule => {
      if (scopeMatches(resource, arrayFrom(rule.excluded_content))) return false;
      return conditionMatches(arrayFrom(rule.conditions), rule.condition_operator, resource);
    });
    decisions[id] = ruleMatch;
  }
  return decisions;
}

export async function evaluateAccess(db, {
  userId,
  resourceType,
  resourceId,
  category,
  subject,
  folderId,
  folders = [], subcategory,
  identityResourceType,
  isFreeResource = false,
  tags = [],
  year = null,
  title = null,
  generation = DEFAULT_GENERATION
}) {
  const type = normalizeResourceType(resourceType);
  if (type === 'book') {
    const book = typeof resourceId === 'string' && bookIdPattern.test(resourceId) ? await publishedBook(db, resourceId) : null;
    return book ? evaluateBookAccess(db, { book, userId, generation, scopeMatches, conditionMatches })
      : { allowed: false, reason: 'not_found' };
  }
  const id = String(resourceId ?? '');
  const resource = { type, id, category, subject, folderId, folders, subcategory, tags, year, title, free: isFreeResource };
  const gen = /^[a-z0-9][a-z0-9-]{1,31}$/.test(String(generation))
    ? String(generation) : DEFAULT_GENERATION;

  const now=nowMs();
  if (type === 'mock_explanation' || type === 'quiz_explanation') {
    const grant = userId && await matchingExplanation(db, userId, type, id, now, gen);
    return {allowed:!!grant,reason:grant?'active_entitlement':'explanation_access_required',
      expiresAt:grant?.access_expires_at ?? null,downloadAllowed:false,adFree:false};
  }
  const adGrants = userId ? await all(db, `SELECT resource_type,resource_id,excluded_content,access_expires_at
    FROM (${activeGrants('sub_entitlements')}) WHERE ad_free=1`,
    userId, gen, now) : [];
  const matchingAds = adGrants.filter(grant => {
    if (scopeMatches(resource, arrayFrom(grant.excluded_content))) return false;
    if (grant.resource_type !== 'ad_free') return scopeMatches(resource, [grant]);
    return grant.resource_id === '*' || scopeMatches(resource, arrayFrom(grant.resource_id));
  });
  const activeRules = userId ? await all(db, activeGrants('sub_entitlement_rules'), userId, gen, now) : [];
  const ruleMatches = activeRules.filter((rule) => {
    if (scopeMatches(resource,arrayFrom(rule.excluded_content))) return false;
    return conditionMatches(arrayFrom(rule.conditions), rule.condition_operator, resource);
  });
  const ruleDownloads = ruleMatches.filter(rule => bool(rule.download_allowed));
  const adRules = ruleMatches.filter(rule => bool(rule.ad_free));
  let standaloneDownloads = [];
  if (userId && type === 'file') {
    const permissions = await all(db, activeGrants('sub_download_permissions'), userId, gen, now);
    standaloneDownloads = permissions.filter(row => scopeMatches(resource, arrayFrom(row.scope)));
  }
  const plans = userId ? await all(db, `SELECT s.plan_id,
    CASE WHEN COUNT(s.expires_at)=COUNT(*) THEN MAX(s.expires_at) END AS expires_at
    FROM sub_subscriptions s JOIN (SELECT ? AS uid, ? AS generation, ? AS now) request
      ON s.user_id=request.uid AND s.generation=request.generation
    WHERE ${activeSubscription('s', 'request.now')} GROUP BY s.plan_id`, userId, gen, now) : [];
  const activePlanIds = plans.map(row => row.plan_id).filter(Boolean);
  const activePlanExpiries = Object.fromEntries(plans.map(row => [row.plan_id, row.expires_at]));

  if (isFreeResource) {
    const download = longestGrant([...ruleDownloads, ...standaloneDownloads]);
    const adFree = longestGrant([...matchingAds, ...adRules]);
    return {allowed:true,reason:'free_content',entitlementSource:'free',
      expiresAt:null,downloadAllowed:!!download,downloadExpiresAt:download?.access_expires_at ?? null,
      adFree:!!adFree,adFreeExpiresAt:adFree?.access_expires_at ?? null,activePlanIds,activePlanExpiries};
  }
  if(!userId)return {allowed:false,reason:'login_required',entitlementSource:null,
    expiresAt:null,downloadAllowed:false,adFree:false,activePlanIds:[]};

  const direct=await all(db,`SELECT * FROM (${activeGrants('sub_entitlements')})
    WHERE (resource_type='all_website' OR (resource_type=? AND (resource_id=? OR resource_id='*'))
        OR (resource_type='category' AND lower(resource_id)=lower(?))
        OR (resource_type='subject' AND lower(resource_id)=lower(?))
        OR (resource_type='subcategory' AND lower(resource_id)=lower(?))
        OR (resource_type='folder' AND resource_id IN (SELECT value FROM json_each(?)))
        OR (source_type='individual' AND resource_type=? AND resource_id=?))`,
    userId,gen,now,type,id,category||'',subject||'',subcategory||'',JSON.stringify(type==='file'?conditionValues(resource,'folder').filter(Boolean):[]),identityResourceType||'',id);
  const excludesRequestedResource = grant => scopeMatches(resource,arrayFrom(grant.excluded_content));
  const matches = direct.filter(grant => !excludesRequestedResource(grant));
  const winner = longestGrant([...matches, ...ruleMatches]);
  const download = winner && longestGrant([...matches.filter(grant => bool(grant.download_allowed)),
    ...ruleDownloads, ...standaloneDownloads]);
  const adFree = longestGrant([...matchingAds, ...adRules, ...matches.filter(grant => bool(grant.ad_free))]);
  return {allowed:!!winner,reason:winner ? (winner.source_type === 'subscription' ? 'active_subscription' : 'active_entitlement') : 'subscription_required',
    entitlementSource:winner ? winner.source_type + ':' + winner.source_id : null,expiresAt:winner?.access_expires_at ?? null,
    downloadAllowed:!!download,downloadExpiresAt:download?.access_expires_at ?? null,
    adFree:!!adFree,adFreeExpiresAt:adFree?.access_expires_at ?? null,activePlanIds,activePlanExpiries};
}

async function grantEntitlements(db, {
  userId,
  sourceType,
  sourceId,
  orderId = null,
  content,
  startsAt,
  expiresAt,
  excludedContent = [],
  downloadAllowed = true,
  adFree = false,
  bookPermissions = 0,
  generation = DEFAULT_GENERATION
}) {
  const exclusions = JSON.stringify(normalizeContentItems(excludedContent));
  const items = normalizeContentItems(content);
  const granted = [];
  const bookIds = items.filter(item => item.type === 'book').map(item => item.id);
  if (bookIds.length && (bookPermissions || adFree)) {
    const base = { userId, sourceType, sourceId, orderId, startsAt, expiresAt, excludedContent, adFree, generation };
    const typeCondition = { field: 'type', operator: 'equals', values: ['book'] };
    const scopes = bookIds.includes('*') ? [[]] : Array.from({ length: Math.ceil(bookIds.length / 50) },
      (_, index) => bookIds.slice(index * 50, (index + 1) * 50));
    for (const ids of scopes) {
      const conditions = ids.length ? [typeCondition, { field: 'book_id', operator: 'in', values: ids }] : [typeCondition];
      const rule = await grantDynamicRule(db, { ...base, conditions, bookPermissions: bookPermissions ?? 0 });
      if (rule) granted.push(rule);
    }
  }

  for (const item of items.filter(item => item.type !== 'book')) {
    const existing = await first(
      db,
      `SELECT * FROM sub_entitlements
       WHERE user_id=? AND source_type=? AND source_id=? AND resource_type=? AND resource_id=?
         AND status='active' AND order_id IS ? AND excluded_content=? AND generation=?
       ORDER BY (expires_at IS NULL) DESC, expires_at DESC LIMIT 1`,
      userId, sourceType, sourceId, item.type, item.id, orderId, exclusions, generation
    );

    if (existing) {
      const nextExpiry = maxExpiry(existing.expires_at, expiresAt);
      await run(
        db,
        `UPDATE sub_entitlements
         SET expires_at=?, status='active', download_allowed=MAX(download_allowed,?), ad_free=MAX(ad_free,?),
             order_id=COALESCE(order_id, ?), updated_at=?
         WHERE id=?`,
        nextExpiry, downloadAllowed ? 1 : 0, adFree ? 1 : 0, orderId, nowMs(), existing.id
      );
      granted.push({ id: existing.id, resourceType: item.type, resourceId: item.id });
      continue;
    }

    const entitlementId = 'ent_' + hashKey(`${userId}|${sourceId}|${orderId}|${exclusions}|${item.type}|${item.id}`);
    await run(
      db,
      `INSERT INTO sub_entitlements
       (id, user_id, source_type, source_id, resource_type, resource_id, starts_at, expires_at,
        download_allowed, ad_free, status, order_id, created_at, updated_at, excluded_content, generation)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         expires_at=excluded.expires_at, status='active',
         download_allowed=excluded.download_allowed, ad_free=excluded.ad_free,
         order_id=COALESCE(sub_entitlements.order_id, excluded.order_id),
         updated_at=excluded.updated_at`,
      entitlementId, userId, sourceType, sourceId, item.type, item.id, startsAt, expiresAt,
      downloadAllowed ? 1 : 0, adFree ? 1 : 0, orderId, nowMs(), nowMs(), exclusions, generation
    );
    granted.push({ id: entitlementId, resourceType: item.type, resourceId: item.id });
  }

  return granted;
}

// A dynamic package is stored as a rule version. The rule is evaluated at
// request time, so content published later is covered without a new purchase.
async function grantDynamicRule(db, {
  userId,
  sourceType,
  sourceId,
  orderId = null,
  ruleVersion = null,
  conditions,
  conditionOperator = 'AND',
  excludedContent = [],
  downloadAllowed = false,
  adFree = false,
  explanationAllowed = false,
  bookPermissions = null,
  startsAt,
  expiresAt,
  generation = DEFAULT_GENERATION
}) {
  const normalized = normalizeConditions(conditions);
  if (!normalized.length || normalized.length !== conditions.length || conditions.some(c => c.operator && !CONDITION_OPERATORS.has(c.operator))) return null;
  const exclusions = JSON.stringify(normalizeContentItems(excludedContent));
  const id = 'rule_' + hashKey(`${userId}|${sourceId}|${orderId}|${JSON.stringify(normalized)}|${conditionOperator}|${exclusions}` +
    (bookPermissions === null ? '' : '|books'));
  await run(
    db,
    `INSERT INTO sub_entitlement_rules
     (id, user_id, source_type, source_id, order_id, rule_version, conditions, condition_operator,
      excluded_content, starts_at, expires_at, download_allowed, ad_free, explanation_allowed,
      status, created_at, updated_at, generation, book_permissions)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       expires_at=excluded.expires_at, status='active',
       download_allowed=MAX(sub_entitlement_rules.download_allowed, excluded.download_allowed),
       ad_free=MAX(sub_entitlement_rules.ad_free, excluded.ad_free),
       explanation_allowed=MAX(sub_entitlement_rules.explanation_allowed, excluded.explanation_allowed),
       book_permissions=CASE WHEN excluded.book_permissions IS NULL THEN sub_entitlement_rules.book_permissions
         ELSE COALESCE(sub_entitlement_rules.book_permissions,0) | excluded.book_permissions END,
       updated_at=excluded.updated_at`,
    id, userId, sourceType, sourceId, orderId, ruleVersion,
    JSON.stringify(normalized), String(conditionOperator || 'AND').toUpperCase() === 'OR' ? 'OR' : 'AND',
    exclusions, startsAt, expiresAt, downloadAllowed ? 1 : 0, adFree ? 1 : 0,
    explanationAllowed ? 1 : 0, nowMs(), nowMs(), generation, bookPermissions
  );
  return { id, conditions: normalized };
}

async function grantDownloadPermission(db, {
  userId, sourceType, sourceId, orderId = null, scope = [], startsAt, expiresAt,
  generation = DEFAULT_GENERATION
}) {
  const normalized = normalizeContentItems(scope);
  const id = 'dl_' + hashKey(`${userId}|${sourceId}|${orderId}|${JSON.stringify(normalized)}`);
  await run(
    db,
    `INSERT INTO sub_download_permissions
     (id, user_id, source_type, source_id, order_id, scope, starts_at, expires_at, status, created_at, updated_at, generation)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       expires_at=excluded.expires_at, status='active', updated_at=excluded.updated_at`,
    id, userId, sourceType, sourceId, orderId, JSON.stringify(normalized),
    startsAt, expiresAt, nowMs(), nowMs(), generation
  );
  return { id };
}

export function explanationTargets(scope) {
  return normalizeContentItems(scope).flatMap(({ type, id }) => {
    if (type === 'all_website') return ['mock', 'quiz'].map(kind => ({type: kind + '_explanation', id: '*'}));
    if (!['mock', 'quiz', 'mock_explanation', 'quiz_explanation'].includes(type)) return [];
    return [{type: type.endsWith('_explanation') ? type : type + '_explanation', id: id === 'all' ? '*' : id}];
  });
}

export async function grantExplanationPermission(db, {
  userId, sourceId, orderId = null, scope, pkg, startsAt, expiresAt,
  generation = DEFAULT_GENERATION
}) {
  const granted = [];
  const terms = {
    included_content: pkg ? arrayFrom(pkg.included_content) : scope,
    excluded_content: arrayFrom(pkg?.excluded_content),
    inclusion_mode: pkg?.inclusion_mode || 'static',
    conditions: arrayFrom(pkg?.conditions),
    condition_operator: pkg?.condition_operator || 'AND'
  };
  const selectors = arrayFrom(terms.included_content);
  const contextual = normalizeContentItems(selectors).some(item => ['category','subject','subcategory'].includes(item.type)) || terms.inclusion_mode === 'dynamic';
  const targets = contextual ? explanationTargets(['all:*']) : explanationTargets(selectors);
  for (const {type, id: resourceId} of targets) {
    const id = 'exp_' + hashKey((pkg ? pkg.id + '|' : '') + `${userId}|${sourceId}|${orderId}|${type}|${resourceId}`);
    await run(
      db,
      `INSERT INTO sub_explanation_permissions
       (id, user_id, resource_type, resource_id, source_id, starts_at, expires_at, status, created_at, updated_at, scope_terms, order_id, generation)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         expires_at=excluded.expires_at, status='active', updated_at=excluded.updated_at`,
      id, userId, type, resourceId, sourceId, startsAt, expiresAt, nowMs(), nowMs(), JSON.stringify(terms), orderId, generation
    );
    granted.push({ id, resourceType: type, resourceId });
  }
  return granted;
}

// ---------------------------------------------------------------------------
// Catalog snapshot for individual sales
// ---------------------------------------------------------------------------

async function catalogFetch(env, path) {
  const base = env.CATALOG_API_URL || 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
  const request = new Request(new URL(path, base), { signal: AbortSignal.timeout(15000) });
  const response = await (env.CATALOG_SERVICE ? env.CATALOG_SERVICE.fetch(request) : fetch(request));
  if (!response.ok) throw new RequestError('Content catalog is unavailable', 502);
  const data = await response.json();
  if (data.success !== true) throw new RequestError('Content catalog returned invalid data', 502);
  return data;
}

async function collectionQuote(db, env, userId, slug, { permanentAccess } = {}, includePlans = false) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120) {
    throw new RequestError('Invalid collection', 400);
  }
  const base = env.CATALOG_API_URL || 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
  const request = new Request(new URL('/api/collections/' + slug + '?view=checkout',base), { signal: AbortSignal.timeout(10000) });
  const response = await (env.CATALOG_SERVICE ? env.CATALOG_SERVICE.fetch(request) : fetch(request));
  if (response.status === 404) throw new RequestError('Collection unavailable',404);
  if (!response.ok) throw new RequestError('Collection pricing unavailable',502);
  const catalog = await response.json();
  if (!catalog.eligible) throw new RequestError('This collection is too large for one checkout',409);
  const now = nowMs();
  const generation = commercialGeneration(env);
  const [grants, rules, settings, sellable] = await Promise.all([
    userId ? all(db,activeGrants('sub_entitlements'),userId,generation,now) : [],
    userId ? all(db,activeGrants('sub_entitlement_rules'),userId,generation,now) : [],
    loadSettings(db),
    all(db,`SELECT content_id FROM sub_content_prices WHERE content_type='file' AND sellable=1
      AND content_id IN (SELECT value FROM json_each(?))`,JSON.stringify(catalog.files.map(file => file.id)))
  ]);
  const saleIds = new Set(sellable.map(row => row.content_id));
  const files = catalog.files.map(file => {
    const resource = { type:'file', id:file.id, title:file.name, category:file.category, folders:file.folders,
      year:file.createdAt ? String(file.createdAt).slice(0,4) : null,
      free:false, tags:String(file.tags||'').split(',').map(tag => tag.trim()).filter(Boolean) };
    const direct = grants.filter(grant =>
      scopeMatches(resource,[{type:grant.resource_type,id:grant.resource_id}]) &&
      !scopeMatches(resource,arrayFrom(grant.excluded_content)));
    const dynamic = rules.filter(rule => !scopeMatches(resource,arrayFrom(rule.excluded_content)) &&
      conditionMatches(arrayFrom(rule.conditions),rule.condition_operator,resource));
    const access = [...direct,...dynamic];
    const permanent = access.some(grant => grant.access_expires_at == null);
    const state = permanent
      ? 'owned'
      : access.length
        ? 'covered'
        : 'locked';
    return { id:file.id, name:file.name, amountPaise:toPaise(file.price), state, resource, sellable:saleIds.has(file.id) };
  });
  const eligible = files.filter(file => file.sellable && Number.isSafeInteger(file.amountPaise) && file.amountPaise > 0 &&
    (file.state === 'locked' || permanentAccess === true && file.state === 'covered'));
  const ownershipVerificationPending = false;
  const amountPaise = eligible.reduce((sum,file) => sum + file.amountPaise,0);
  const quoteBytes = await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(JSON.stringify([userId,catalog.collection.id,eligible.map(file => [file.id,file.amountPaise])])));
  const quoteKey = Array.from(new Uint8Array(quoteBytes), byte => byte.toString(16).padStart(2,'0')).join('');
  const plans = [];
  if (includePlans && files.length && String(settings.recommendations_enabled) !== 'false') {
    const [products, packages, links] = await Promise.all([
      all(db,"SELECT * FROM sub_plans WHERE status='active' AND visibility='public' AND id<>?",env.VERIFICATION_PLAN_ID || ''),
      all(db,"SELECT * FROM sub_packages WHERE status='active'"),
      all(db,'SELECT plan_id,package_id FROM sub_plan_packages')
    ]);
    const byPackage = new Map(packages.map(pkg => [pkg.id,pkg]));
    for (const plan of products) {
      if (!isActiveWindow(plan, now) || plan.selling_price == null || !Number.isFinite(Number(plan.selling_price))) continue;
      try {
        if (!bool(plan.is_lifetime)) expiryFrom(plan.validity_duration,plan.validity_unit,now);
        await enforceProductBenefits(db,env,'plan',plan);
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        continue;
      }
      const included = links.filter(link => link.plan_id === plan.id).map(link => byPackage.get(link.package_id)).filter(Boolean);
      const coveredFiles = files.filter(({resource}) => ['complete','all_website'].includes(plan.plan_type) ||
        plan.plan_type === 'category' && plan.category && plan.category.toLowerCase() === String(resource.category).toLowerCase() ||
        included.some(pkg => filePackageCovers(pkg,resource)));
      const covered = coveredFiles.length;
      if (covered) plans.push({ id:plan.id, name:plan.name, price:Number(plan.selling_price), covered, paid:files.length,
        newlyUnlocked:coveredFiles.filter(file => file.state === 'locked').length,
        validity:bool(plan.is_lifetime) ? 'Lifetime' : `${plan.validity_duration} ${plan.validity_unit}` });
    }
    plans.sort((a,b) => b.covered-a.covered || a.price/a.covered-b.price/b.covered || a.id.localeCompare(b.id));
  }
  const unavailableReason = ownershipVerificationPending ? 'ownership_pending'
    : env.COMMERCIAL_CHECKOUT_PAUSED === 'true' ? 'checkout_paused'
    : String(settings.individual_sales_enabled || 'true') === 'false' ? 'individual_sales_disabled' : null;
  return { collectionId:catalog.collection.id, name:catalog.collection.name, free:catalog.collection.free,
    files:files.map(({resource,...file}) => file),
    items:ownershipVerificationPending ? [] : eligible.map(({id,name,amountPaise}) => ({id,name,amountPaise})),
    ownershipVerificationPending,
    amountPaise:ownershipVerificationPending ? null : amountPaise,
    quoteKey:ownershipVerificationPending ? null : quoteKey,
    plans:plans.slice(0,6),
    available:!unavailableReason, unavailableReason };
}

async function examCatalogItems(env, kind) {
  if (!env.EXAM_SERVICE) return [];
  const internal = env.SUBSCRIPTION_INTERNAL_SECRET || '';
  const gateway = env.EXAM_GATEWAY_SECRET || '';
  if (!internal && !gateway) return [];
  const request = new Request(new URL('/catalog?kind=' + encodeURIComponent(kind), 'https://examenginex'), {
    headers: internal
      ? { 'X-Subscription-Service': internal }
      : { Authorization: 'Bearer ' + gateway },
    signal: AbortSignal.timeout(15000)
  });
  const response = await env.EXAM_SERVICE.fetch(request);
  if (!response.ok) throw new RequestError('Exam catalog is unavailable', 502);
  const data = await response.json();
  return Array.isArray(data.items) ? data.items : [];
}

// Authoritative free/paid mark for a single published exam.
// The cached `sub_content_prices` row can lag an admin change, which previously
// produced a "₹29" label on an exam that opened without payment. The published
// ExamEngineX version is the source of truth; the cached row is only a fallback
// when the exam service cannot be reached.
const examFreeCache = new Map();

async function authoritativeExamFree(env, type, id, fallbackMark = null) {
  if (!['mock', 'quiz'].includes(type) || !env?.EXAM_SERVICE) return fallbackMark;
  const paperId = String(id || '');
  if (!paperId) return fallbackMark;
  const key = type + ':' + paperId;
  const cached = examFreeCache.get(key);
  if (cached && Date.now() < cached.expiresAt) return cached.mark;
  const internal = env.SUBSCRIPTION_INTERNAL_SECRET || '';
  const gateway = env.EXAM_GATEWAY_SECRET || '';
  if (!internal && !gateway) return fallbackMark;
  try {
    const url = new URL('/access/paper', 'https://examenginex');
    url.search = new URLSearchParams({ kind: type, id: paperId });
    const response = await env.EXAM_SERVICE.fetch(new Request(url, {
      headers: internal
        ? { 'X-Subscription-Service': internal }
        : { Authorization: 'Bearer ' + gateway },
      signal: AbortSignal.timeout(6000)
    }));
    if (!response.ok) return fallbackMark;
    const paper = await response.json();
    const mark = paper?.free === true ? 1 : paper?.free === false ? 0 : fallbackMark;
    examFreeCache.set(key, { mark, expiresAt: Date.now() + 60000 });
    return mark;
  } catch {
    return fallbackMark;
  }
}

export function scopeMetadata(item) {
  const metadata = item.metadata || item;
  const tags = Array.isArray(metadata.tags) ? metadata.tags : String(metadata.tags || '').split(',').map(tag=>tag.trim()).filter(Boolean);
  // ExamEngineX stores the field as `subCategory`; catalog conditions use
  // `subcategory`. Normalize both so exam metadata is not silently dropped.
  return {tags, subcategory:metadata.subcategory || metadata.subCategory || null, year:metadata.year || null,
    folders:Array.isArray(metadata.folders) ? metadata.folders : []};
}

async function syncContentPrices(db, env) {
  const now = nowMs();
  const rows = [];
  const warnings = [];
  // Exams first: the exam catalogs are small and authoritative, so they still
  // sync even if the much larger file catalog is slow or unavailable.
  for (const [type, kind] of [['mock', 'mock'], ['quiz', 'quiz']]) {
    let items = [];
    try { items = await examCatalogItems(env, kind); }
    catch (error) { warnings.push(`${kind} catalog: ${error?.message || 'unavailable'}`); }
    for (const item of items) {
      const freeMark = item.free === true ? 1 : item.free === false ? 0 : null;
      const price = item.metadata?.price === null || item.metadata?.price === undefined ? null : Number(item.metadata.price);
      rows.push({ metadata:scopeMetadata(item), type, id: String(item.id), name: item.title || item.slug || item.id,
        category: item.metadata?.category || null, subject: item.metadata?.subject || null,
        freeMark, price, review: priceReview(freeMark, price) });
    }
  }
  try {
    const files = [];
    let page = 1;
    let catalog;
    do {
      catalog = await catalogFetch(env, '/api/files?page=' + page + '&limit=1000');
      if (catalog.success === false || !Array.isArray(catalog.files)) throw new Error('Invalid file catalog');
      files.push(...catalog.files);
      page++;
    } while (page <= Number(catalog.pagination?.totalPages || 1));
    for (const file of files) {
      const mark = String(file.is_premium ?? file.isPremium).toLowerCase();
      const freeMark = ['0', 'false'].includes(mark) ? 1 : ['1', 'true'].includes(mark) ? 0 : null;
      const price = file.price === null || file.price === undefined || file.price === '' ? null : Number(file.price);
      rows.push({ metadata:scopeMetadata(file), type: 'file', id: file.id, name: file.display_name || file.name || file.id,
        category: file.category || null, subject: null, freeMark, price,
        review: priceReview(freeMark, price) });
    }
  } catch (error) {
    warnings.push(`file catalog: ${error?.message || 'unavailable'}`);
  }

  // Upsert in bounded JSON batches. Sending one statement per row exhausted the
  // Worker request budget before the mock/quiz catalogs were reached, and large
  // multi-value inserts run into D1's bound-parameter limit.
  const CHUNK = 80;
  for (let offset = 0; offset < rows.length; offset += CHUNK) {
    const chunk = rows.slice(offset, offset + CHUNK);
    await run(
      db,
      `INSERT INTO sub_content_prices
       (content_type, content_id, name, category, subject, free_mark, source_price, individual_price,
        sellable, review, synced_at, updated_at, scope_metadata)
       SELECT json_extract(value,'$.type'), json_extract(value,'$.id'), json_extract(value,'$.name'),
         json_extract(value,'$.category'), json_extract(value,'$.subject'), json_extract(value,'$.freeMark'),
         json_extract(value,'$.price'), NULL,
         CASE WHEN json_extract(value,'$.type')='file' AND json_extract(value,'$.freeMark')=0
              AND json_extract(value,'$.review')='ok' THEN 1 ELSE 0 END, json_extract(value,'$.review'), ?, ?, json_extract(value,'$.metadata')
       FROM json_each(?) WHERE true
       ON CONFLICT(content_type, content_id) DO UPDATE SET
         name=excluded.name, category=excluded.category, subject=excluded.subject,
         free_mark=excluded.free_mark, source_price=excluded.source_price,
         sellable=CASE WHEN excluded.content_type='file' THEN excluded.sellable ELSE sub_content_prices.sellable END,
         individual_price=CASE WHEN excluded.content_type='file' THEN NULL ELSE sub_content_prices.individual_price END,
         scope_metadata=excluded.scope_metadata, review=excluded.review, synced_at=excluded.synced_at, updated_at=excluded.updated_at`,
      now, now, JSON.stringify(chunk)
    );
  }
  const counts = { file: 0, mock: 0, quiz: 0 };
  for (const row of rows) counts[row.type] += 1;
  return { synced: rows.length, counts, warnings, at: now };
}


// Fresh catalog lookup for combined cart checkout.
// Never use client-supplied prices or stale catalog snapshots.

async function loadFreshCartCatalog(env, resourceTypes) {
  const types = new Set(resourceTypes);
  const catalog = new Map();

  for (const type of ['mock', 'quiz']) {
    if (!types.has(type)) continue;

    if (!env.EXAM_SERVICE) {
      throw new RequestError(
        'Exam catalog is unavailable', 503
      );
    }

    if (!env.SUBSCRIPTION_INTERNAL_SECRET &&
        !env.EXAM_GATEWAY_SECRET) {
      throw new RequestError(
        'Exam catalog authorization unavailable', 503
      );
    }

    const items = await examCatalogItems(env, type);

    for (const item of items) {
      if (!item.id) continue;

      const freeMark =
        item.free === true ? 1 :
        item.free === false ? 0 : null;

      const rawPrice = item.metadata?.price;

      const price =
        rawPrice == null || rawPrice === ''
          ? null
          : Number(rawPrice);

      catalog.set(
        JSON.stringify([type, String(item.id)]),
        {
          type,
          id: String(item.id),
          name: item.title || item.slug || item.id,
          freeMark,
          price,
          category: item.metadata?.category || null,
          subject: item.metadata?.subject || null,
          ...scopeMetadata(item)
        }
      );
    }
  }

  if (types.has('file')) {
    let page = 1;
    let totalPages = 1;

    do {
      const data = await catalogFetch(
        env,
        '/api/files?page=' + page + '&limit=1000'
      );

      if (!Array.isArray(data.files)) {
        throw new RequestError(
          'Invalid file catalog', 502
        );
      }

      totalPages = Number(
        data.pagination?.totalPages || 1
      );

      if (!Number.isSafeInteger(totalPages) ||
          totalPages < 1 ||
          totalPages > 100) {
        throw new RequestError(
          'Invalid catalog pagination', 502
        );
      }

      for (const file of data.files) {
        if (!file.id) continue;

        const mark = String(
          file.is_premium ?? file.isPremium
        ).toLowerCase();

        const freeMark =
          ['0', 'false'].includes(mark) ? 1 :
          ['1', 'true'].includes(mark) ? 0 : null;

        const price =
          file.price == null || file.price === ''
            ? null
            : Number(file.price);

        catalog.set(
          JSON.stringify(['file', String(file.id)]),
          {
            type: 'file',
            id: String(file.id),
            name: file.display_name ||
                  file.name ||
                  file.id,
            freeMark,
            price,
            category: file.category || null,
            subject: file.subject || null,
            ...scopeMetadata(file)
          }
        );
      }

      page++;
    } while (page <= totalPages);
  }

  return catalog;
}

async function resolveFreshCartProduct(
  db, catalog, resourceType, resourceId
) {
  const type = normalizeResourceType(resourceType);

  if (!['file', 'mock', 'quiz'].includes(type)) {
    throw new RequestError(
      'Unsupported cart item type', 400
    );
  }

  const id = String(resourceId || '');

  if (!id || id.length > 250) {
    throw new RequestError(
      'Invalid cart item ID', 400
    );
  }

  const item = catalog.get(
    JSON.stringify([type, id])
  );

  if (!item) {
    return {
      type,
      id,
      state: 'unavailable',
      amountPaise: 0
    };
  }

  if (item.freeMark === 1) {
    return {
      ...item,
      state: 'free',
      amountPaise: 0
    };
  }

  if (item.freeMark !== 0) {
    return {
      ...item,
      state: 'price_review',
      amountPaise: 0
    };
  }

  const row = await first(
    db,
    `SELECT sellable, individual_price
     FROM sub_content_prices
     WHERE content_type=? AND content_id=?`,
    type,
    id
  );

  // Files use their current catalog price.
  // Exams retain administrator-configured
  // SubscriptionX individual-sale settings.

  if (type !== 'file' &&
      (!row || !bool(row.sellable))) {
    return {
      ...item,
      state: 'unavailable',
      amountPaise: 0
    };
  }

  const price = type === 'file'
    ? item.price
    : (row.individual_price ?? item.price);

  if (price == null ||
      !Number.isFinite(Number(price)) ||
      Number(price) <= 0 ||
      priceReview(item.freeMark, Number(price)) !== 'ok') {
    return {
      ...item,
      state: 'price_review',
      amountPaise: 0
    };
  }

  const amountPaise = toPaise(Number(price));

  if (!Number.isSafeInteger(amountPaise) ||
      amountPaise <= 0) {
    return {
      ...item,
      state: 'price_review',
      amountPaise: 0
    };
  }

  return {
    ...item,
    state: 'priced',
    amountPaise
  };
}


// Server-authoritative quotation for mixed Cart items.

// ---------------------------------------------------------------------------
// Concurrency-safe purchase reservations
// ---------------------------------------------------------------------------
// A permanent-access purchase reserves its canonical resources before a
// Razorpay order is created. Overlapping checkouts (individual file vs a
// collection/cart that contains the same file, or two different carts) cannot
// both be charged for the same permanent access.
//
// Reservations are keyed by (user, resource type, resource id) and are never
// released merely because time passed: a Razorpay order can still be paid.
// `held` -> `consumed` on settlement, or `released` only when the Worker knows
// the order can no longer be paid (failed/refunded order, verified no captured
// payment and explicitly abandoned, or a stale order that never reached the
// gateway).

function reservationResources(snapshot) {
  const out = new Map();
  const add = (type, id) => {
    const t = String(type || '').toLowerCase();
    const value = String(id || '');
    if (!['file', 'mock', 'quiz', 'book'].includes(t) || !value || value.length > 250) return;
    out.set(t + '\u0000' + value, { type: t, id: value });
  };
  if (!snapshot || typeof snapshot !== 'object') return [];
  if (snapshot.productType === 'cart' && Array.isArray(snapshot.items)) {
    for (const item of snapshot.items) if (item && item.amountPaise > 0) add(item.type, item.id);
  } else if (snapshot.productType === 'collection' && Array.isArray(snapshot.files)) {
    for (const item of snapshot.files) if (item && item.amountPaise > 0) add('file', item.id);
  } else if (snapshot.productType === 'individual' && snapshot.resourceType) {
    add(snapshot.resourceType, snapshot.resourceId);
  }
  return [...out.values()];
}

async function reservePurchaseResources(db, { userId, orderId, resources, now = nowMs() }) {
  const unique = [];
  for (const resource of resources || []) {
    if (!resource || !['file', 'mock', 'quiz', 'book'].includes(resource.type)) continue;
    if (!resource.id || String(resource.id).length > 250) continue;
    unique.push({ type: resource.type, id: String(resource.id) });
  }
  if (!unique.length) return { reserved: true, resources: [] };

  // Keep the reservation set small and bounded: one order can never reserve
  // more than the checkout limits allow.
  if (unique.length > 60) throw new RequestError('Too many items in one purchase', 400);

  // A fresh reservation only needs to consider held reservations belonging to
  // another order for the same user. Existing entitlements are already excluded
  // from chargeable items by the quote, so they need no reservation.
  const rows = await all(db, `SELECT resource_type, resource_id, order_id FROM sub_purchase_reservations
    WHERE user_id=? AND status='held' AND order_id<>?`, userId, orderId);
  const blocked = rows.filter((row) => unique.some((r) => r.type === row.resource_type && r.id === row.resource_id));
  if (blocked.length) {
    return { reserved: false, conflict: blocked.map((row) => ({ type: row.resource_type, id: row.resource_id })) };
  }

  const payload = unique.map((r) => ({ ...r, orderId }));
  await run(db, `INSERT INTO sub_purchase_reservations
    (user_id, resource_type, resource_id, order_id, status, created_at, updated_at)
    SELECT ?, json_extract(value,'$.type'), json_extract(value,'$.id'), ?, 'held', ?, ?
    FROM json_each(?) WHERE 1
    ON CONFLICT(user_id, resource_type, resource_id) DO UPDATE SET
      order_id=excluded.order_id, status='held', updated_at=excluded.updated_at
    WHERE sub_purchase_reservations.order_id=excluded.order_id OR sub_purchase_reservations.status<>'held'`,
    userId, orderId, now, now, JSON.stringify(payload));

  // Verify the whole set landed. A concurrent request may have won a subset;
  // in that case release our own rows so no partial reservation is left behind.
  const held = await all(db, `SELECT resource_type, resource_id FROM sub_purchase_reservations
    WHERE user_id=? AND order_id=? AND status='held'`, userId, orderId);
  const complete = unique.every((r) => held.some((row) => row.resource_type === r.type && row.resource_id === r.id));
  if (!complete) {
    await releasePurchaseReservations(db, orderId, 'released', now);
    return { reserved: false, conflict: unique };
  }
  return { reserved: true, resources: unique };
}

async function releasePurchaseReservations(db, orderId, status = 'released', now = nowMs()) {
  await run(db, `UPDATE sub_purchase_reservations SET status=?, updated_at=?
    WHERE order_id=? AND status='held'`, status, now, orderId);
}

async function consumePurchaseReservations(db, orderId, now = nowMs()) {
  await releasePurchaseReservations(db, orderId, 'consumed', now);
}

// Remove an order row this request created but could not hand to the gateway.
// Without this a failed checkout would leave a `created` row that blocks the
// deterministic order id forever.
async function discardUnpaidOrder(db, orderId) {
  try {
    await run(db, `DELETE FROM sub_orders
      WHERE id=? AND status='created' AND razorpay_order_id IS NULL`, orderId);
  } catch (error) {
    console.error('Checkout cleanup failed:', error);
  }
}

async function reservationsBlocking(db, userId, resources) {
  if (!resources.length) return [];
  const rows = await all(db, `SELECT resource_type, resource_id, order_id FROM sub_purchase_reservations
    WHERE user_id=? AND status='held'`, userId);
  return rows.filter((row) => resources.some((r) => r.type === row.resource_type && r.id === row.resource_id));
}

// Confirm with Razorpay that a pending order has no payment before releasing
// its reservation. A populated list is left alone so a captured-but-unverified
// payment can still be settled (and can never be lost to a timer).
async function razorpayOrderHasPayment(env, razorpayOrderId) {
  if (!razorpayOrderId) return false;
  const result = await razorpayRequest(env, `/orders/${encodeURIComponent(razorpayOrderId)}/payments`);
  const items = Array.isArray(result?.items) ? result.items : [];
  return items.length > 0;
}

async function sweepPurchaseReservations(db, env, limit = 15) {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) return { checked: 0, released: 0 };
  const now = nowMs();
  const staleBefore = now - 24 * 3600000;
  const rows = await all(db, `SELECT r.order_id, MIN(r.created_at) AS held_since, o.status, o.razorpay_order_id
    FROM sub_purchase_reservations r LEFT JOIN sub_orders o ON o.id=r.order_id
    WHERE r.status='held' AND r.created_at<?
    GROUP BY r.order_id ORDER BY held_since ASC LIMIT ?`, staleBefore, limit);
  let released = 0;
  for (const row of rows) {
    try {
      if (['refunded', 'partially_refunded'].includes(row.status)) {
        await releasePurchaseReservations(db, row.order_id, 'released', now);
        released++;
        continue;
      }
      if (row.status === 'paid') {
        await consumePurchaseReservations(db, row.order_id, now);
        continue;
      }
      if (!row.razorpay_order_id) {
        await releasePurchaseReservations(db, row.order_id, 'released', now);
        released++;
        continue;
      }
      // `failed` is not proof that the order can no longer be paid: a new
      // attempt can be made against the same Razorpay order. Only release when
      // the gateway confirms it has no payment at all.
      if (!await razorpayOrderHasPayment(env, row.razorpay_order_id)) {
        await releasePurchaseReservations(db, row.order_id, 'released', now);
        released++;
      }
    } catch {
      // Leave the reservation held: an unverified gateway read must not release
      // access protection.
    }
  }
  return { checked: rows.length, released };
}

async function cartQuote(db, env, userId, body) {
  requireUser(userId);

  if (!Array.isArray(body.items) ||
      body.items.length < 1 ||
      body.items.length > 30) {
    throw new RequestError(
      'Cart must contain between 1 and 30 items', 400
    );
  }

  const unique = new Map();

  for (const raw of body.items) {
    if (!raw || typeof raw !== 'object') {
      throw new RequestError('Invalid cart item', 400);
    }

    const type = normalizeResourceType(
      raw.type === 'subscriptionx-file'
        ? 'file'
        : raw.type
    );

    const id = raw.id;

    if (!['file', 'mock', 'quiz'].includes(type) ||
        typeof id !== 'string' ||
        !id.trim() ||
        id.length > 250) {
      throw new RequestError('Invalid cart item', 400);
    }

    unique.set(
      JSON.stringify([type, id]),
      {type, id}
    );
  }

  const requested = Array.from(unique.values())
    .sort((a, b) =>
      a.type.localeCompare(b.type) ||
      a.id.localeCompare(b.id)
    );

  const settings = await loadSettings(db);

  const checkoutEnabled =
    env.COMMERCIAL_CHECKOUT_PAUSED !== 'true' &&
    String(settings.individual_sales_enabled || 'true')
      !== 'false';

  const catalog = await loadFreshCartCatalog(
    env,
    requested.map(item => item.type)
  );

  const items = [];
  const payable = [];

  for (const request of requested) {
    const product = await resolveFreshCartProduct(
      db,
      catalog,
      request.type,
      request.id
    );

    let state = product.state;
    let amountPaise = 0;

    if (state === 'priced') {
      const access = await evaluateAccess(db, {
        userId,
        resourceType: product.type,
        resourceId: product.id,
        category: product.category,
        subject: product.subject,
        subcategory: product.subcategory,
        folders: product.folders || [],
        tags: product.tags || [],
        year: product.year,
        title: product.name,
        isFreeResource: false
      });

      if (access.allowed) {
        state = access.expiresAt == null
          ? 'owned'
          : 'covered';
      } else {
        state = 'payable';
        amountPaise = product.amountPaise;
      }
    }

    const item = {
      id: request.id,
      type: request.type,
      name: product.name || request.id,
      state,
      amountPaise
    };

    items.push(item);

    if (state === 'payable') {
      payable.push(item);
    }
  }

  const amountPaise = payable.reduce(
    (sum, item) => sum + item.amountPaise,
    0
  );

  if (!Number.isSafeInteger(amountPaise)) {
    throw new RequestError(
      'Invalid Cart total', 409
    );
  }

  const blocked = items.some(item =>
    ['unavailable', 'price_review'].includes(item.state)
  );

  const quoteData = JSON.stringify({
    userId,
    items: items.map(item => ({
      type: item.type,
      id: item.id,
      state: item.state,
      amountPaise: item.amountPaise
    }))
  });

  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(quoteData)
  );

  const quoteKey = Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');

  return {
    items,
    payable,
    totalItems: items.length,
    payableCount: payable.length,
    freeCount: items.filter(
      item => item.state === 'free'
    ).length,
    ownedCount: items.filter(
      item => item.state === 'owned'
    ).length,
    coveredCount: items.filter(
      item => item.state === 'covered'
    ).length,
    unavailableCount: items.filter(
      item => item.state === 'unavailable'
    ).length,
    priceReviewCount: items.filter(
      item => item.state === 'price_review'
    ).length,
    amountPaise,
    amount: amountPaise / 100,
    currency: 'INR',
    quoteKey,
    available:
      checkoutEnabled &&
      !blocked &&
      amountPaise >= 100
  };
}

async function resolveIndividualProduct(db, env, resourceType, resourceId) {
  const type = normalizeResourceType(resourceType);
  if (!['file', 'mock', 'quiz', 'book'].includes(type) || !resourceId) {
    throw new RequestError('Unsupported individual content type', 400);
  }
  const settings = await loadSettings(db);
  if (String(settings.individual_sales_enabled || 'true') === 'false') {
    throw new RequestError('Individual purchases are currently unavailable', 404);
  }
  if (type === 'book') {
    if (!booksCheckoutReady(env) || !bookIdPattern.test(resourceId)) {
      throw new RequestError('Book is not available for purchase', 404);
    }
    const book = await publishedBook(db, resourceId);
    const price = book && bookPurchasePrice(book);
    if (!price) throw new RequestError('Book is not available for purchase', 404);
    return { id: 'book:' + resourceId, resourceType: 'book', resourceId, name: book.title,
      category: book.category, selling_price: fromPaise(price), currency: 'INR', bookPermissions: book.purchase_permissions };
  }
  let row = await first(db, 'SELECT * FROM sub_content_prices WHERE content_type=? AND content_id=?', type, resourceId);
  const stale = !row || Number(row.synced_at || 0) < nowMs() - 6 * 3600000;
  if (stale) {
    try {
      await syncContentPrices(db, env);
      row = await first(db, 'SELECT * FROM sub_content_prices WHERE content_type=? AND content_id=?', type, resourceId);
    } catch {
      // Keep the last verified snapshot when the catalog is temporarily down.
    }
  }
  if (!row) throw new RequestError('Content is not available for purchase', 404);
  if (!bool(row.sellable)) throw new RequestError('This content is not sold individually', 404);
  const price = round2(row.individual_price ?? row.source_price ?? 0);
  if (row.review === 'missing_mark' || priceReview(row.free_mark, price) !== 'ok') {
    throw new RequestError('This content needs an administrator price review', 409);
  }
  if (Number(row.free_mark) === 1) throw new RequestError('This content is free', 409);
  if (!(price > 0)) throw new RequestError('This content needs an administrator price review', 409);
  return {
    id: type + ':' + resourceId,
    resourceType: type,
    resourceId,
    name: row.name || resourceId,
    category: row.category || null,
    selling_price: price,
    original_price: price,
    currency: 'INR',
    ...(type === 'file' ? {downloadAllowed:false} : {})
  };
}

// ---------------------------------------------------------------------------
// Explanation allowance
// ---------------------------------------------------------------------------

async function matchingExplanation(db, userId, type, id, now, generation = DEFAULT_GENERATION) {
  const grants = await all(db, `SELECT * FROM (${activeGrants('sub_explanation_permissions')})
    WHERE resource_type=? AND resource_id IN (?, '*')
    ORDER BY access_expires_at IS NULL DESC, access_expires_at DESC`, userId, generation, now, type, id);
  if (!grants.length) return null;
  const kind = type.replace('_explanation', '');
  const catalog = await first(db, 'SELECT category,subject,name AS title,scope_metadata FROM sub_content_prices WHERE content_type=? AND content_id=?', kind, id);
  const resource = {...catalog,...parseJson(catalog?.scope_metadata,{}), type:kind, id};
  return grants.find(grant => {
    if (grant.scope_terms == null) return true;
    const terms = parseJson(grant.scope_terms, {});
    if (scopeMatches(resource, arrayFrom(terms.excluded_content))) return false;
    return filePackageCovers(terms, resource) || explanationTargets(arrayFrom(terms.included_content))
      .some(target => target.type === type && (target.id === '*' || target.id === id));
  });
}

async function explanationState(db, userId, kind, paperId, questionId = '', generation = DEFAULT_GENERATION) {
  const type = normalizeResourceType(kind) + '_explanation';
  if (!['mock_explanation', 'quiz_explanation'].includes(type) || !paperId) {
    throw new RequestError('Invalid explanation request', 400);
  }
  const settings = await loadSettings(db);
  const now = nowMs();
  const purchased = await matchingExplanation(db, userId, type, paperId, now, generation);
  const limit = Math.max(0, Number(settings.explanation_free_allowance ?? 5) || 0);
  const policy = ['daily', 'weekly', 'monthly'].includes(settings.explanation_reset_policy)
    ? settings.explanation_reset_policy : 'lifetime';
  const periodStart = explanationPeriodStart(policy, now);
  const used = await first(db, `SELECT COUNT(*) AS count FROM sub_explanation_usage
    WHERE user_id=? AND consumed_at>=?`, userId, periodStart);
  const questionKey = String(questionId || '').slice(0, 240);
  const already = questionKey ? await first(db, `SELECT id FROM sub_explanation_usage
    WHERE user_id=? AND resource_type=? AND resource_id=? AND question_id=?`, userId, normalizeResourceType(kind), paperId, questionKey) : null;
  const usedCount = Number(used?.count || 0);
  const remaining = Math.max(0, limit - usedCount);
  return {
    purchased: !!purchased,
    purchasedExpiresAt: purchased?.access_expires_at ?? null,
    freeAllowance: limit,
    resetPolicy: policy,
    used: usedCount,
    remaining,
    alreadyUnlocked: !!already,
    allowed: !!purchased || !!already || remaining > 0
  };
}

async function consumeExplanationAllowance(db, userId, kind, paperId, questionId, generation = DEFAULT_GENERATION) {
  const state = await explanationState(db, userId, kind, paperId, questionId, generation);
  if (state.purchased || state.alreadyUnlocked) return { ...state, consumed: false };
  if (state.remaining <= 0) return { ...state, consumed: false };
  const questionKey = String(questionId || '').slice(0, 240);
  if (!questionKey) throw new RequestError('Invalid explanation question', 400);
  const now = nowMs();
  const resourceType = normalizeResourceType(kind);
  const id = 'expu_' + hashKey(JSON.stringify([userId, resourceType, paperId, questionKey]));
  const result = await run(db, `INSERT INTO sub_explanation_usage
    (id, user_id, resource_type, resource_id, question_id, consumed_at)
    SELECT ?, ?, ?, ?, ?, ?
    WHERE (SELECT COUNT(*) FROM sub_explanation_usage WHERE user_id=? AND consumed_at>=?) < ?
    ON CONFLICT DO NOTHING`,
    id, userId, resourceType, paperId, questionKey, now,
    userId, explanationPeriodStart(state.resetPolicy, now), state.freeAllowance);
  return { ...(await explanationState(db, userId, kind, paperId, questionId, generation)), consumed: Number(result?.meta?.changes || 0) > 0 };
}

// ---------------------------------------------------------------------------
// Contextual unlock options
// ---------------------------------------------------------------------------

async function unlockOptions(db, env, { userId = null, resourceType, resourceId, action = 'access', category, subject, subcategory, folderId, folders = [], tags, year, title, questionId, isFreeResource = false }) {
  const settings = await loadSettings(db);
  if (String(settings.recommendations_enabled || 'true') === 'false') return { options: [], message: 'Recommendations are currently disabled.' };
  const type = normalizeResourceType(resourceType);
  const id = String(resourceId || '');
  const resource = { type, id, category, subject, subcategory, folderId, folders, title, tags, year, free: isFreeResource };
  const options = [];
  const now = nowMs();

  const push = (entry) => {
    if (!entry || Number(entry.price) < 0) return;
    options.push(entry);
  };

  const [benefits, packages, plans, planLinks] = await Promise.all([
    all(db, `SELECT * FROM sub_benefits WHERE status='active' AND visibility='public' ORDER BY display_order ASC, price ASC`),
    all(db, `SELECT * FROM sub_packages WHERE status='active' AND visibility='public' ORDER BY display_order ASC, selling_price ASC`),
    all(db, `SELECT * FROM sub_plans WHERE status='active' AND visibility='public' ORDER BY display_order ASC, selling_price ASC`),
    all(db, `SELECT pp.plan_id, pp.package_id FROM sub_plan_packages pp`)
  ]);
  const packagesByPlan = new Map();
  for (const link of planLinks) {
    if (!packagesByPlan.has(link.plan_id)) packagesByPlan.set(link.plan_id, new Set());
    packagesByPlan.get(link.plan_id).add(link.package_id);
  }

  if (action === 'download') {
    for (const benefit of benefits.filter((b) => b.benefit_type === 'download')) {
      const scope = arrayFrom(benefit.scope);
      if (scopeMatches(resource, scope)) push({
        kind: 'benefit', id: benefit.id, name: benefit.name, price: Number(benefit.price),
        validity: benefit.is_lifetime ? 'lifetime' : `${benefit.validity_duration} ${benefit.validity_unit}`,
        unlocks: 'Download access for this content'
      });
    }
  } else if (action === 'ads') {
    for (const benefit of benefits.filter((b) => b.benefit_type === 'ad_free' && scopeMatches(resource, arrayFrom(b.scope)))) push({
      kind: 'benefit', id: benefit.id, name: benefit.name, price: Number(benefit.price),
      validity: benefit.is_lifetime ? 'lifetime' : `${benefit.validity_duration} ${benefit.validity_unit}`,
      unlocks: 'Removes applicable advertisements'
    });
  } else if (action === 'explanation') {
    if (!['mock','quiz'].includes(type) || !id) return { options:[], message:'No explanation offers are available.' };
    if (env.COMMERCIAL_CHECKOUT_PAUSED === 'true' || String(settings.storefront_enabled) === 'false')
      return { options:[], message:'Checkout is temporarily unavailable.' };

    const capablePackages = await all(db, "SELECT * FROM sub_packages WHERE status='active' AND explanation_benefits=1");
    const capableIds = new Set(capablePackages.filter(pkg => filePackageCovers(pkg, resource, folders)).map(pkg => pkg.id));
    const offer = async (kind, item) => {
      const rawPrice = kind === 'benefit' ? item.price : item.selling_price;
      if (rawPrice == null || !Number.isFinite(Number(rawPrice)) || !isActiveWindow(item, now) ||
          (kind === 'plan' && item.id === env.VERIFICATION_PLAN_ID)) return;
      try {
        if (!bool(item.is_lifetime)) expiryFrom(item.validity_duration, item.validity_unit, now);
        if (kind !== 'benefit') await enforceProductBenefits(db, env, kind, item);
      } catch (error) {
        if (error instanceof RequestError) return;
        throw error;
      }
      push({ kind, id:item.id, name:item.name, price:Number(rawPrice),
        validity:bool(item.is_lifetime) ? 'lifetime' : item.validity_duration + ' ' + item.validity_unit,
        unlocks: type === 'mock' ? 'Mock test explanations for this paper' : 'Quiz explanations for this paper' });
    };
    if (String(settings.benefits_enabled) !== 'false') {
      for (const benefit of benefits.filter(item => item.benefit_type === 'explanation' && (scopeMatches(resource,arrayFrom(item.scope)) || explanationTargets(arrayFrom(item.scope)).some(target => target.type === type + '_explanation' && (target.id === '*' || target.id === id))))) await offer('benefit', benefit);
    }
    for (const pkg of packages.filter(item => capableIds.has(item.id))) await offer('package', pkg);
    for (const plan of plans) {
      if ([...(packagesByPlan.get(plan.id)||[])].some(packageId => capableIds.has(packageId))) await offer('plan', plan);
    }
  } else {
    const individual = !isFreeResource && (userId || type === 'file') && String(settings.individual_sales_enabled || 'true') !== 'false'
      ? await first(db, `SELECT * FROM sub_content_prices
      WHERE content_type=? AND content_id=? AND sellable=1`, type, id) : null;
    if (individual && (type !== 'file' || individual.review !== 'missing_mark') && Number(individual.free_mark) === 0) {
      const price = Number(individual.individual_price ?? individual.source_price ?? 0);
      if (price > 0) push({ kind: 'individual', id: type + ':' + id, name: individual.name || id, price, validity: 'lifetime', unlocks: 'This item only' });
    }
    const covers = pkg => filePackageCovers(pkg, resource, folders);
    for (const pkg of packages) {
      if (covers(pkg) && isActiveWindow(pkg, now)) push({
        kind: 'package', id: pkg.id, name: pkg.name, price: Number(pkg.selling_price),
        validity: pkg.is_lifetime ? 'lifetime' : `${pkg.validity_duration} ${pkg.validity_unit}`,
        unlocks: 'This item and the rest of ' + pkg.name
      });
    }
    for (const plan of plans) {
      const linked = packagesByPlan.get(plan.id) || new Set();
      const covered = ['complete', 'all_website'].includes(plan.plan_type) ||
        (plan.plan_type === 'category' && plan.category && String(plan.category || '').toLowerCase() === String(category || '').toLowerCase()) ||
        packages.some((pkg) => linked.has(pkg.id) && covers(pkg));
      if (covered && isActiveWindow(plan, now)) push({
        kind: 'plan', id: plan.id, name: plan.name, price: Number(plan.selling_price),
        validity: plan.is_lifetime ? 'lifetime' : `${plan.validity_duration} ${plan.validity_unit}`,
        unlocks: 'This item and everything in ' + plan.name
      });
    }
  }

  if (userId) {
    const owned = new Set();
    const rows = await all(db, `SELECT source_id FROM (${activeGrants('sub_entitlements')})`,
      userId, commercialGeneration(env), now);
    for (const row of rows) owned.add(row.source_id);
    for (const option of options) if (owned.has(option.id)) option.owned = true;
  }
  if (type === 'file' && action === 'access') {
    if (env.COMMERCIAL_CHECKOUT_PAUSED === 'true') return {options:[],message:'Checkout is temporarily unavailable.'};
    for (let i = options.length - 1; i >= 0; i--) {
      const offer = options[i];
      if (offer.kind === 'individual') {
        offer.unlocks = 'Read this PDF';
        continue;
      }
      const item = (offer.kind === 'package' ? packages : plans).find(row => row.id === offer.id);
      try {
        if (!item || item.selling_price == null || !Number.isFinite(offer.price) ||
            (offer.kind === 'plan' && item.id === env.VERIFICATION_PLAN_ID)) {
          options.splice(i, 1);
          continue;
        }
        if (!bool(item.is_lifetime)) expiryFrom(item.validity_duration, item.validity_unit, now);
        await enforceProductBenefits(db, env, offer.kind, item);
        const direct = offer.kind === 'plan' && (['complete','all_website'].includes(item.plan_type) ||
          (item.plan_type === 'category' && item.category &&
            String(item.category).toLowerCase() === String(category || '').toLowerCase()));
        const linked = offer.kind === 'package' ? [item] : packages.filter(pkg =>
          packagesByPlan.get(item.id)?.has(pkg.id) && filePackageCovers(pkg, resource, Array.isArray(folders) ? folders.slice(0,100) : []));
        offer.unlocks = 'Read every page of this PDF';
        offer.permissions = [
          ...(direct || linked.some(pkg => bool(pkg.download_permissions)) ? ['Download this PDF'] : []),
          ...(['complete','all_website'].includes(item.plan_type) || linked.some(pkg => bool(pkg.ad_free_benefits)) ? ['Ad-free access'] : []),
          ...(linked.some(pkg => bool(pkg.explanation_benefits)) ? ['Explanations in the included scope'] : [])
        ];
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        options.splice(i, 1);
      }
    }
  }
  options.sort((a, b) => Number(a.price) - Number(b.price));
  return {
    options,
    message: options.length ? 'Choose an option that unlocks this action.' : 'No applicable offer is configured for this action yet.'
  };
}


async function sweepExpired(db, settings = null, generation = DEFAULT_GENERATION) {
  const now = nowMs();
  const soonDays = Number(settings?.expiring_soon_days || 7);
  await run(
    db,
    `UPDATE sub_subscriptions SET status='expired', updated_at=?
     WHERE status IN ('active','trial','expiring_soon') AND is_lifetime=0
       AND expires_at IS NOT NULL AND expires_at<=? AND generation=?`,
    now, now, generation
  );
  await run(
    db,
    `UPDATE sub_entitlements SET status='expired', updated_at=?
     WHERE status='active' AND expires_at IS NOT NULL AND expires_at<=? AND generation=?`,
    now, now, generation
  );
  await run(
    db,
    `UPDATE sub_entitlement_rules SET status='expired', updated_at=?
     WHERE status='active' AND expires_at IS NOT NULL AND expires_at<=? AND generation=?`,
    now, now, generation
  );
  await run(
    db,
    `UPDATE sub_download_permissions SET status='expired', updated_at=?
     WHERE status='active' AND expires_at IS NOT NULL AND expires_at<=? AND generation=?`,
    now, now, generation
  );
  await run(
    db,
    `UPDATE sub_explanation_permissions SET status='revoked', updated_at=?
     WHERE status='active' AND expires_at IS NOT NULL AND expires_at<=? AND generation=?`,
    now, now, generation
  );
  await run(
    db,
    `UPDATE sub_subscriptions SET status='expiring_soon', updated_at=?
     WHERE status IN ('active','trial') AND is_lifetime=0
       AND expires_at IS NOT NULL AND expires_at>? AND expires_at<=? AND generation=?`,
    now, now, now + soonDays * 86400000, generation
  );
}

// ---------------------------------------------------------------------------
// Razorpay
// ---------------------------------------------------------------------------

function razorpayCredentials(env) {
  const keyId = env.RAZORPAY_KEY_ID;
  const keySecret = env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new RequestError('Payment gateway is not configured', 503);
  if (env.RAZORPAY_TEST_ONLY === 'true' && !keyId.startsWith('rzp_test_')) {
    throw new RequestError('This Worker only accepts Razorpay test credentials', 503);
  }
  return { keyId, keySecret };
}

function basicAuth(credentials) {
  return 'Basic ' + btoa(`${credentials.keyId}:${credentials.keySecret}`);
}

async function razorpayRequest(env, path, { method = 'GET', body } = {}) {
  const credentials = razorpayCredentials(env);
  const response = await fetch('https://api.razorpay.com/v1' + path, {
    method,
    headers: {
      Authorization: basicAuth(credentials),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error('Razorpay error:', response.status, payload?.error?.description || payload);
    throw new RequestError(payload?.error?.description || 'Payment gateway request failed', 502);
  }
  return payload;
}

async function createRazorpayOrder(env, { amountPaise, receipt, notes }) {
  const credentials = razorpayCredentials(env);
  const order = await razorpayRequest(env, '/orders', {
    method: 'POST',
    body: {
      amount: amountPaise,
      currency: 'INR',
      receipt,
      payment_capture: 1,
      notes
    }
  });
  if (!order?.id) throw new RequestError('Unable to start the payment order', 502);
  return { order, keyId: credentials.keyId };
}

async function fetchRazorpayPayment(env, paymentId) {
  return razorpayRequest(env, `/payments/${encodeURIComponent(paymentId)}`);
}

async function captureIfAuthorized(env, payment) {
  if (payment?.status !== 'authorized' || env.RAZORPAY_DISABLE_MANUAL_CAPTURE === 'true') return payment;
  try {
    return await razorpayRequest(env, `/payments/${encodeURIComponent(payment.id)}/capture`, {
      method: 'POST',
      body: { amount: payment.amount, currency: payment.currency || 'INR' }
    });
  } catch {
    return payment;
  }
}

function assertPaymentMatchesOrder(payment, order) {
  if (!payment || payment.order_id !== order.razorpay_order_id) {
    throw new RequestError('Payment is for a different order', 409);
  }
  if (Number(payment.amount) !== toPaise(order.amount) || payment.currency !== order.currency) {
    throw new RequestError('Payment amount or currency mismatch', 409);
  }
}

async function requireCapturedPayment(env, order, payment) {
  assertPaymentMatchesOrder(payment, order);
  const captured = await captureIfAuthorized(env, payment);
  assertPaymentMatchesOrder(captured, order);
  if (captured.status !== 'captured') throw new RequestError('Payment is not captured', 409);
  if (Number(captured.amount_refunded || 0) > 0)
    throw new RequestError('Payment has a refund; contact support', 409);
  return captured;
}

// ---------------------------------------------------------------------------
// Fulfillment
// ---------------------------------------------------------------------------

async function revokeOrderCapabilities(db, subscription, now) {
  const orderId = subscription.order_id;
  const statements = ['sub_entitlements','sub_entitlement_rules','sub_download_permissions','sub_explanation_permissions']
    .map(table => db.prepare("UPDATE " + table + " SET status='revoked',updated_at=? WHERE order_id=? AND status='active'").bind(now,orderId));
  // Earlier explanation rows had deterministic IDs but no order_id column.
  const order = orderId && await first(db,'SELECT user_id,snapshot FROM sub_orders WHERE id=?',orderId);
  const snapshot = parseJson(order?.snapshot,{});
  if (snapshot.productType === 'benefit' && snapshot.product?.benefit_type === 'explanation') {
    const source = snapshot.product.id;
    for (const target of [...explanationTargets(arrayFrom(snapshot.product.scope)),...explanationTargets(['all:*'])]) {
      const id = 'exp_' + hashKey([order.user_id,source,orderId,target.type,target.id].join('|'));
      statements.push(db.prepare("UPDATE sub_explanation_permissions SET status='revoked',updated_at=? WHERE id=? AND user_id=? AND source_id=? AND order_id IS NULL AND status='active'").bind(now,id,order.user_id,source));
    }
  }
  if (subscription.id) statements.push(db.prepare("UPDATE sub_explanation_permissions SET status='revoked',updated_at=? WHERE source_id=? AND status='active'").bind(now,subscription.id));
  await db.batch(statements);
}

async function grantForOrder(db, order, now, settings) {
  const snapshot = parseJson(order.snapshot, {});
  const userId = order.user_id;
  // Grants inherit their order's commercial generation. A pre-cutover order can
  // therefore never mint fresh access, even if its entitlement rows are written
  // after the cutover. Callers may pass a partially loaded order, so fall back
  // to the stored row before assuming legacy.
  let generation = order.generation;
  if (!generation && order.id) {
    const stored = await first(db, 'SELECT generation FROM sub_orders WHERE id=?', order.id);
    generation = stored?.generation;
  }
  generation = generation || LEGACY_GENERATION;

  if (order.item_type === 'plan') {
    const plan = snapshot.product;
    if (!plan) throw new RequestError('Plan no longer exists', 409);

    const existingForOrder = await first(db, 'SELECT * FROM sub_subscriptions WHERE order_id=? LIMIT 1', order.id);
    if (existingForOrder) {
      return { subscriptionId: existingForOrder.id, expiresAt: existingForOrder.expires_at, granted: [] };
    }

    const activeCurrent = await first(
      db,
      `SELECT MAX(expires_at) AS expires_at FROM sub_subscriptions
       WHERE user_id=? AND plan_id=? AND status IN ('active','trial','expiring_soon') AND is_lifetime=0
         AND expires_at IS NOT NULL AND generation=?`,
      userId, plan.id, generation
    );
    const base = Math.max(now, Number(activeCurrent?.expires_at || 0));
    const expiresAt = bool(plan.is_lifetime) ? null : expiryFrom(plan.validity_duration, plan.validity_unit, base);
    const subscriptionId = 'sub_' + hashKey(order.id + '|' + userId + '|' + plan.id);

    await run(
      db,
      `INSERT INTO sub_subscriptions
       (id, user_id, plan_id, plan_version_id, status, starts_at, expires_at, is_lifetime, auto_renew, order_id, created_at, updated_at, generation)
       VALUES (?, ?, ?, ?, 'active', ?, ?, ?, 0, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         status='active', expires_at=excluded.expires_at, updated_at=excluded.updated_at`,
      subscriptionId, userId, plan.id, plan.active_version_id || null,
      now, expiresAt, bool(plan.is_lifetime) ? 1 : 0, order.id, now, now, generation
    );

    const content = [];
    if (plan.plan_type === 'complete' || plan.plan_type === 'all_website') {
      content.push({ type: 'all', id: '*' });
    } else if (plan.plan_type === 'category' && plan.category) {
      content.push({ type: 'category', id: plan.category });
    }

    const packages = snapshot.packages;
    if (!Array.isArray(packages)) throw new RequestError('Missing purchased package terms', 409);

    const granted=await grantEntitlements(db,{userId,sourceType:'subscription',sourceId:subscriptionId,
      orderId:order.id,content,startsAt:now,expiresAt,downloadAllowed:bool(plan.download_permissions),
      adFree:bool(plan.ad_free_benefits),generation});
    for(const pkg of packages){
      const items=normalizeContentItems(parseJson(pkg.included_content,[]));
      const content=items;

      granted.push(...await grantEntitlements(db,{userId,sourceType:'subscription',sourceId:subscriptionId,
        orderId:order.id,content,startsAt:now,expiresAt,excludedContent:arrayFrom(pkg.excluded_content),downloadAllowed:bool(pkg.download_permissions),
        adFree:bool(pkg.ad_free_benefits),bookPermissions:pkg.book_permissions,generation}));
      if (pkg.inclusion_mode === 'dynamic') {
        const rule = await grantDynamicRule(db, {
          userId, sourceType: 'subscription', sourceId: subscriptionId, orderId: order.id,
          ruleVersion: pkg.active_version_id || pkg.version_id || null,
          conditions: parseJson(pkg.conditions, []),
          conditionOperator: pkg.condition_operator,
          excludedContent: parseJson(pkg.excluded_content, []),
          downloadAllowed: bool(pkg.download_permissions),
          adFree: bool(pkg.ad_free_benefits),
          explanationAllowed: bool(pkg.explanation_benefits),
          bookPermissions: pkg.book_permissions,
          startsAt: now, expiresAt, generation
        });
        if (rule) granted.push(rule);
      }
      if (bool(pkg.explanation_benefits)) {
        granted.push(...await grantExplanationPermission(db, {
          pkg, userId, sourceType: 'subscription', sourceId: subscriptionId, orderId: order.id,
          startsAt: now, expiresAt, generation
        }));
      }
    }

    return { subscriptionId, expiresAt, granted, plan, snapshot, settings, renewal: Number(activeCurrent?.expires_at || 0) > now };
  }

  if (order.item_type === 'package') {
    const pkg = snapshot.product;
    if (!pkg) throw new RequestError('Package no longer exists', 409);

    const activeCurrent = await first(
      db,
      `SELECT MAX(expires_at) AS expires_at FROM (
        SELECT expires_at FROM sub_entitlements WHERE user_id=?1 AND source_type='package' AND source_id=?2 AND status='active' AND generation=?3
        UNION ALL
        SELECT expires_at FROM sub_entitlement_rules WHERE user_id=?1 AND source_type='package' AND source_id=?2 AND status='active' AND generation=?3
      )`,
      userId, pkg.id, generation
    );
    const base = Math.max(now, Number(activeCurrent?.expires_at || 0));
    const expiresAt = bool(pkg.is_lifetime) ? null : expiryFrom(pkg.validity_duration, pkg.validity_unit, base);

    const content = normalizeContentItems(parseJson(pkg.included_content, []));

    const granted = await grantEntitlements(db, {
      userId,
      sourceType: 'package',
      sourceId: pkg.id,
      orderId: order.id,
      content,
      startsAt: now,
      expiresAt,
      excludedContent: arrayFrom(pkg.excluded_content),
      downloadAllowed: bool(pkg.download_permissions),
      adFree: bool(pkg.ad_free_benefits),
      bookPermissions: pkg.book_permissions,
      generation
    });
    if (pkg.inclusion_mode === 'dynamic') {
      const rule = await grantDynamicRule(db, {
        userId, sourceType: 'package', sourceId: pkg.id, orderId: order.id,
        ruleVersion: pkg.active_version_id || pkg.version_id || null,
        conditions: parseJson(pkg.conditions, []),
        conditionOperator: pkg.condition_operator,
        excludedContent: parseJson(pkg.excluded_content, []),
        downloadAllowed: bool(pkg.download_permissions),
        adFree: bool(pkg.ad_free_benefits),
        explanationAllowed: bool(pkg.explanation_benefits),
        bookPermissions: pkg.book_permissions,
        startsAt: now, expiresAt, generation
      });
      if (rule) granted.push(rule);
    }
    if (bool(pkg.explanation_benefits)) {
      granted.push(...await grantExplanationPermission(db, {
        pkg, userId, sourceType: 'package', sourceId: pkg.id, orderId: order.id, startsAt: now, expiresAt, generation
      }));
    }

    return { packageId: pkg.id, expiresAt, granted, package: pkg, snapshot, settings, renewal: Number(activeCurrent?.expires_at || 0) > now };
  }

  if (order.item_type === 'individual') {
    const product = snapshot.product || {};

    // Mixed Cart purchase fulfillment.
    // Use only the verified server-side order snapshot.

    if (snapshot.productType === 'cart') {
      const items = snapshot.items;

      if (!Array.isArray(items) ||
          items.length < 1 ||
          items.length > 30) {
        throw new RequestError(
          'Invalid Cart order snapshot', 409
        );
      }

      const identities = new Set();
      let totalPaise = 0;

      for (const item of items) {
        if (!item ||
            !['file', 'mock', 'quiz'].includes(item.type) ||
            typeof item.id !== 'string' ||
            !item.id.trim() ||
            item.id.length > 250 ||
            !Number.isSafeInteger(item.amountPaise) ||
            item.amountPaise <= 0) {
          throw new RequestError(
            'Invalid Cart order item', 409
          );
        }

        const key = JSON.stringify([
          item.type,
          item.id
        ]);

        if (identities.has(key)) {
          throw new RequestError(
            'Duplicate Cart order item', 409
          );
        }

        identities.add(key);
        totalPaise += item.amountPaise;
      }

      if (!Number.isSafeInteger(totalPaise) ||
          totalPaise !== toPaise(order.amount)) {
        throw new RequestError(
          'Cart order amount mismatch', 409
        );
      }

      const granted = items.map((item, index) => ({
        id: 'ent_cart_' + order.id + ':' + index,
        resourceType: item.type,
        resourceId: item.id
      }));

      // Atomic insertion of all purchased entitlements.
      // Repeated fulfillment does not duplicate grants.

      await run(db, `
        INSERT INTO sub_entitlements (
          id,
          user_id,
          source_type,
          source_id,
          resource_type,
          resource_id,
          starts_at,
          expires_at,
          download_allowed,
          ad_free,
          status,
          order_id,
          created_at,
          updated_at,
          excluded_content,
          generation
        )
        SELECT
          json_extract(value,'$.id'),
          ?,
          'individual',
          ?,
          json_extract(value,'$.resourceType'),
          json_extract(value,'$.resourceId'),
          ?,
          NULL,
          0,
          0,
          'active',
          ?,
          ?,
          ?,
          '[]',
          ?
        FROM json_each(?)
        WHERE 1
        ON CONFLICT(id) DO NOTHING
      `,
        userId,
        order.item_id,
        now,
        order.id,
        now,
        now,
        generation,
        JSON.stringify(granted)
      );

      return {
        individualId: order.item_id,
        expiresAt: null,
        granted,
        snapshot,
        settings,
        renewal: false
      };
    }

    if (snapshot.productType === 'collection') {
      const items = Array.isArray(snapshot.files) ? snapshot.files : [];
      if (!items.length || items.some(item => !item.id || !Number.isSafeInteger(item.amountPaise) || item.amountPaise <= 0) ||
          items.reduce((sum,item) => sum + item.amountPaise,0) !== toPaise(order.amount)) {
        throw new RequestError('Invalid collection order snapshot',409);
      }
      const granted = items.map(item => ({id:'ent_collection_'+order.id+':'+item.id,resourceType:'file',resourceId:item.id}));
      await run(db,`INSERT INTO sub_entitlements
        (id,user_id,source_type,source_id,resource_type,resource_id,starts_at,expires_at,
          download_allowed,ad_free,status,order_id,created_at,updated_at,excluded_content,generation)
        SELECT json_extract(value,'$.id'),?,'individual',?,'file',json_extract(value,'$.resourceId'),?,
          NULL,0,0,'active',?,?,?,'[]',? FROM json_each(?) WHERE 1 ON CONFLICT(id) DO NOTHING`,
        userId,order.item_id,now,order.id,now,now,generation,JSON.stringify(granted));
      return { individualId:order.item_id, expiresAt:null, granted, snapshot, settings, renewal:false };
    }
    if (snapshot.productType === 'benefit') {
      const benefit = product;
      if (!benefit?.id) throw new RequestError('Benefit no longer exists', 409);
      const bookPermission = bookBenefitPermissions[benefit.benefit_type];
      const previous = bookPermission
        ? await first(db, `SELECT MAX(expires_at) AS expires_at FROM sub_entitlement_rules
            WHERE user_id=? AND source_type='benefit' AND source_id=? AND status='active' AND generation=?`, userId, benefit.id, generation)
        : benefit.benefit_type === 'download'
        ? await first(db, `SELECT MAX(expires_at) AS expires_at FROM sub_download_permissions
             WHERE user_id=? AND source_type='benefit' AND source_id=? AND status='active' AND generation=?`, userId, benefit.id, generation)
        : benefit.benefit_type === 'explanation'
          ? await first(db, `SELECT MAX(expires_at) AS expires_at FROM sub_explanation_permissions
               WHERE user_id=? AND source_id=? AND status='active' AND generation=?`, userId, benefit.id, generation)
          : await first(db, `SELECT MAX(expires_at) AS expires_at FROM sub_entitlements
               WHERE user_id=? AND source_type='benefit' AND source_id=? AND status='active' AND generation=?`, userId, benefit.id, generation);
      const base = Math.max(now, Number(previous?.expires_at || 0));
      const expiresAt = bool(benefit.is_lifetime) ? null : expiryFrom(benefit.validity_duration, benefit.validity_unit, base);
      const granted = [];
      if (bookPermission) {
        const scope = arrayFrom(benefit.scope);
        if (!scope.length || scope.some(item => item.type !== 'book' || (item.id !== '*' && !bookIdPattern.test(item.id)))) {
          throw new RequestError('Invalid book benefit scope', 409);
        }
        granted.push(...await grantEntitlements(db, {
          userId, sourceType: 'benefit', sourceId: benefit.id, orderId: order.id, content: scope,
          startsAt: now, expiresAt, bookPermissions: bookPermission, generation
        }));
      } else if (benefit.benefit_type === 'download') {
        granted.push(await grantDownloadPermission(db, {
          userId, sourceType: 'benefit', sourceId: benefit.id, orderId: order.id,
          scope: parseJson(benefit.scope, []), startsAt: now, expiresAt, generation
        }));
      } else if (benefit.benefit_type === 'ad_free') {
        granted.push(...await grantEntitlements(db, {
          userId, sourceType: 'individual', sourceId: benefit.id, orderId: order.id,
          content: [{ type: 'ad_free', id: JSON.stringify(arrayFrom(benefit.scope)) }], startsAt: now, expiresAt,
          downloadAllowed: false, adFree: true, generation
        }));
      } else if (benefit.benefit_type === 'explanation') {
        granted.push(...await grantExplanationPermission(db, {
          scope: arrayFrom(benefit.scope), userId, sourceType: 'benefit', sourceId: benefit.id, orderId: order.id, startsAt: now, expiresAt, generation
        }));
      }
      return { benefitId: benefit.id, expiresAt, granted, benefit, snapshot, settings, renewal: false };
    }

    const resourceType = normalizeResourceType(snapshot.resourceType || order.item_id.split(':')[0]);
    const resourceId = String(snapshot.resourceId || order.item_id.split(':').slice(1).join(':'));
    if (!['file', 'mock', 'quiz', 'book'].includes(resourceType) || !resourceId) {
      throw new RequestError('Unsupported individual product', 400);
    }
    if (resourceType === 'book' && (![1,3,5,7].includes(product.bookPermissions) || !bookIdPattern.test(resourceId))) {
      throw new RequestError('Missing purchased book permissions', 409);
    }
    const granted = await grantEntitlements(db, {
      userId,
      sourceType: 'individual',
      sourceId: `${resourceType}:${resourceId}`,
      orderId: order.id,
      content: [{ type: resourceType, id: resourceId }],
      startsAt: now,
      expiresAt: null,
      downloadAllowed: resourceType === 'file' && bool(product.downloadAllowed),
      adFree: false,
      bookPermissions: resourceType === 'book' ? product.bookPermissions : 0,
      generation
    });
    return { individualId: `${resourceType}:${resourceId}`, expiresAt: null, granted, snapshot, settings, renewal: false };
  }

  throw new RequestError('Unsupported order item type', 400);
}

const EVENT_STATUSES = new Set(['ok', 'success', 'failed', 'pending', 'abandoned', 'cached', 'generated', 'served']);

function cleanStatus(value) {
  const status = String(value || 'ok').toLowerCase();
  return EVENT_STATUSES.has(status) ? status : 'ok';
}

// Server-side activity writer used by checkout, fulfillment, refunds and expiry.
// Client-side events arrive through the log_event action instead.
async function recordEvent(db, {
  userId = null,
  userName = null,
  userEmail = null,
  eventType,
  module = 'commerce',
  resourceType = null,
  resourceId = null,
  resourceName = null,
  category = null,
  status = 'ok',
  source = 'server',
  sessionId = null,
  metadata = {},
  timestamp = Date.now()
}) {
  if (!eventType || !module) return false;
  await run(
    db,
    `INSERT INTO sub_activity_events
     (id, event_type, schema_version, user_id, user_name, user_email, session_id,
      resource_type, resource_id, resource_name, category, module, source, status, metadata, timestamp)
     VALUES (?, ?, 'v1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId('evt_'), eventType, userId || null, userName || null, userEmail || null,
    sessionId || null, resourceType || null, resourceId || null, resourceName || null,
    category || null, module, source, cleanStatus(status),
    JSON.stringify(metadata || {}).slice(0, 4000), Number(timestamp) || Date.now()
  );
  return true;
}

async function upsertSavedFileState(db, {
  userId,
  fileId,
  fileName = null,
  category = null,
  isSaved = true,
  savedAt = null,
  timestamp = Date.now()
}) {
  if (!userId || !fileId) return false;
  if (isSaved) {
    await run(
      db,
      `INSERT INTO sub_customer_saved_files
       (user_id, file_id, file_name, category, is_saved, first_seen_at, saved_at, unsaved_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, NULL, ?)
       ON CONFLICT(user_id, file_id) DO UPDATE SET
         file_name=COALESCE(excluded.file_name, sub_customer_saved_files.file_name),
         category=COALESCE(excluded.category, sub_customer_saved_files.category),
         is_saved=1,
         saved_at=COALESCE(sub_customer_saved_files.saved_at, excluded.saved_at),
         unsaved_at=NULL,
         updated_at=excluded.updated_at`,
      userId, fileId, fileName, category, timestamp, savedAt || timestamp, timestamp
    );
  } else {
    await run(
      db,
      `INSERT INTO sub_customer_saved_files
       (user_id, file_id, file_name, category, is_saved, first_seen_at, saved_at, unsaved_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, NULL, ?, ?)
       ON CONFLICT(user_id, file_id) DO UPDATE SET
         file_name=COALESCE(excluded.file_name, sub_customer_saved_files.file_name),
         category=COALESCE(excluded.category, sub_customer_saved_files.category),
         is_saved=0,
         unsaved_at=excluded.unsaved_at,
         updated_at=excluded.updated_at`,
      userId, fileId, fileName, category, timestamp, timestamp, timestamp
    );
  }
  return true;
}


async function logAudit(db, adminId, action, targetType = null, targetId = null, details = {}) {
  await run(
    db,
    `INSERT INTO sub_audit_logs (id, admin_id, action, target_type, target_id, details, timestamp)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    newId('audit_'), adminId || 'system', action, targetType, targetId,
    JSON.stringify(details || {}), Date.now()
  );
}

async function notify(db, userId, { title, message, type = 'system', link = null }) {
  const id = 'notif_' + hashKey(`${userId}|${type}|${title}|${message}|${Date.now()}`);
  await run(
    db,
    `INSERT INTO sub_notifications (id, user_id, title, message, type, link, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    id, userId, title, message, type, link, Date.now()
  );
}

export async function fulfillOrder(db, env, order, {
  paymentId,
  signature = null,
  method = 'razorpay',
  paymentStatus = 'captured'
}) {
  if (!order) throw new RequestError('Order not found', 404);
  if (['refunded','partially_refunded'].includes(order.status)) throw new RequestError('Order was refunded',409);
  if (order.status === 'paid') {
    return { alreadyPaid: true, orderId: order.id, amount: order.amount };
  }

  const now = nowMs();
  const generation = commercialGeneration(env);
  // Resolve the order's stored generation when the caller passed a partially
  // loaded order (webhook recovery, tests). Absent on the row means legacy.
  let orderGeneration = order.generation;
  if (!orderGeneration && order.id) {
    const stored = await first(db, 'SELECT generation FROM sub_orders WHERE id=?', order.id);
    orderGeneration = stored?.generation;
  }
  orderGeneration = orderGeneration || LEGACY_GENERATION;
  // A pre-cutover order can still be paid late by Razorpay (delayed webhook,
  // retried verification, interrupted settlement). The money is real, so the
  // payment and order are preserved, but it must not mint fresh commercial
  // access. It is flagged for support/refund resolution instead.
  const legacySettlement = orderGeneration !== generation;
  const payment = await run(
    db,
    `INSERT INTO sub_payments
     (id, order_id, razorpay_payment_id, razorpay_signature, amount, currency, method, status, created_at, generation)
     VALUES (?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?)
     ON CONFLICT(razorpay_payment_id) DO UPDATE SET
       status=excluded.status, razorpay_signature=COALESCE(sub_payments.razorpay_signature,excluded.razorpay_signature)
     WHERE sub_payments.order_id=excluded.order_id`,
    newId('subpay_'), order.id, paymentId, signature, order.amount,
    method, paymentStatus, now, orderGeneration
  );
  if (!payment.meta?.changes) {
    throw new RequestError('Payment already used for another order', 409);
  }

  const settings = await loadSettings(db);
  const grant = legacySettlement
    ? { granted: [], legacySettlement: true, snapshot: parseJson(order.snapshot, {}) }
    : await grantForOrder(db, order, now, settings);

  if (order.coupon_code) {
    const coupon = await first(db, 'SELECT * FROM sub_coupons WHERE code=?', order.coupon_code);
    if (coupon) {
      const redemptionId = 'red_' + hashKey(order.id + '|' + coupon.id);
      const redemption = await run(
        db,
        `INSERT INTO sub_coupon_redemptions (id, coupon_id, user_id, order_id, discount_amount, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
        redemptionId, coupon.id, order.user_id, order.id, order.discount_amount || 0, now
      );
      if (Number(redemption?.meta?.changes || 0) > 0) {
        await run(db, 'UPDATE sub_coupons SET used_count=used_count+1 WHERE id=?', coupon.id);
        await recordEvent(db, {
          userId: order.user_id,
          eventType: 'coupon_redeemed',
          module: 'commerce',
          resourceType: order.item_type,
          resourceId: order.item_id,
          category: null,
          status: 'success',
          metadata: {
            coupon_code: order.coupon_code,
            coupon_id: coupon.id,
            order_id: order.id,
            discount_amount: order.discount_amount || 0
          }
        });
      }
    }
  }

  const settled = await run(
    db,
    `UPDATE sub_orders
     SET status='paid', razorpay_payment_id=?, fulfilled_at=COALESCE(fulfilled_at, ?), updated_at=?,
         legacy_settlement=?
     WHERE id=? AND status IN ('created','failed')`,
    paymentId, now, now, legacySettlement ? 1 : 0, order.id
  );
  if (!settled.meta?.changes) {
    const current = await first(db,'SELECT status,razorpay_payment_id FROM sub_orders WHERE id=?',order.id);
    if (current?.status==='paid' && current.razorpay_payment_id===paymentId) {
      return {alreadyPaid:true,orderId:order.id,amount:order.amount};
    }
    throw new RequestError('Order state changed during settlement',409);
  }

  const spend = await first(
    db,
    `SELECT COALESCE(SUM(amount),0) AS total FROM sub_orders WHERE user_id=? AND status='paid'`,
    order.user_id
  );
  await run(
    db,
    `INSERT INTO sub_customer_profiles (user_id, total_spend, last_active_at, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       total_spend=excluded.total_spend,
       last_active_at=excluded.last_active_at,
       updated_at=excluded.updated_at`,
    order.user_id, round2(spend?.total || 0), now, now
  );

  await run(
    db,
    `INSERT INTO sub_notifications (id, user_id, title, message, type, link, is_read, created_at)
     VALUES (?, ?, ?, ?, 'payment', '/my-subscriptions', 0, ?)
     ON CONFLICT(id) DO NOTHING`,
    'notif_pay_' + order.id, order.user_id,
    legacySettlement ? 'Payment received for an earlier order' : 'Payment successful',
    legacySettlement
      ? 'Your payment was captured for an order placed before the current commercial system went live. Support will confirm access or a refund. No duplicate charge was made.'
      : `Your purchase was verified. ${grant.subscriptionId ? 'Your subscription is now active.' : 'Your content access is now active.'}`,
    now
  );

  if (legacySettlement) {
    // Preserve the financial record and give support a clear resolution path
    // without silently granting fresh access or issuing an automatic refund.
    try {
      await run(db, `INSERT INTO sub_ops_alerts
        (id, kind, reference, user_id, title, details, created_at)
        VALUES (?, 'late_legacy_settlement', ?, ?, 'Late settlement for a pre-cutover order', ?, ?)
        ON CONFLICT(kind, reference) DO NOTHING`,
        'alert_late_' + order.id, order.id, order.user_id,
        JSON.stringify({ orderId: order.id, paymentId, amount: order.amount, generation: orderGeneration }),
        now);
    } catch (error) {
      console.error('Late settlement alert write failed:', error);
    }
    await recordEvent(db, {
      userId: order.user_id, eventType: 'late_legacy_settlement', module: 'commerce',
      resourceType: order.item_type, resourceId: order.item_id, status: 'pending',
      metadata: { order_id: order.id, payment_id: paymentId, amount: order.amount, generation: orderGeneration }
    });
    await releasePurchaseReservations(db, order.id, 'released', now).catch(() => null);
    return {
      success: true,
      orderId: order.id,
      amount: order.amount,
      access: 'legacy_settlement_review',
      message: 'Payment recorded. Support will confirm access or a refund for this earlier order.'
    };
  }

  await consumePurchaseReservations(db, order.id, now).catch(() => null);

  const orderSnapshot = parseJson(order.snapshot, {});
  const itemName = grant?.benefit?.name || grant?.plan?.name || grant?.package?.name || orderSnapshot?.name || order.item_id;
  const itemCategory = grant?.plan?.category || grant?.package?.category || orderSnapshot?.category || null;
  if (order.item_type === 'individual' && orderSnapshot.resourceType === 'file' && orderSnapshot.resourceId) {
    await recordEvent(db,{userId:order.user_id,eventType:'file_purchased',
      resourceType:'file',resourceId:orderSnapshot.resourceId,category:itemCategory});
  }

  if (orderSnapshot.productType === 'cart') {
    await run(db, `
      INSERT INTO sub_activity_events (
        id,
        event_type,
        schema_version,
        user_id,
        resource_type,
        resource_id,
        module,
        source,
        status,
        metadata,
        timestamp
      )
      SELECT
        ? || ':' || key,
        CASE
          WHEN json_extract(value,'$.type') = 'file'
            THEN 'file_purchased'
          ELSE 'purchase_complete'
        END,
        'v1',
        ?,
        json_extract(value,'$.type'),
        json_extract(value,'$.id'),
        'commerce',
        'server',
        'success',
        '{}',
        ?
      FROM json_each(?)
      WHERE 1
      ON CONFLICT(id) DO NOTHING
    `,
      'evt_cart_' + order.id,
      order.user_id,
      now,
      JSON.stringify(orderSnapshot.items)
    );
  }

  if (orderSnapshot.productType === 'collection') {
    await run(db,`INSERT INTO sub_activity_events
      (id,event_type,schema_version,user_id,resource_type,resource_id,module,source,status,metadata,timestamp)
      SELECT ? || ':' || json_extract(value,'$.id'),'file_purchased','v1',?,'file',json_extract(value,'$.id'),
        'commerce','server','success','{}',? FROM json_each(?) WHERE 1 ON CONFLICT(id) DO NOTHING`,
      'evt_collection_'+order.id,order.user_id,now,JSON.stringify(orderSnapshot.files));
  }
  await recordEvent(db, {
    userId: order.user_id,
    eventType: 'payment_success',
    module: 'commerce',
    resourceType: order.item_type,
    resourceId: order.item_id,
    resourceName: itemName,
    category: itemCategory,
    status: 'success',
    metadata: {
      order_id: order.id,
      payment_id: paymentId,
      amount: order.amount,
      currency: order.currency || 'INR',
      method
    }
  });
  await recordEvent(db, {
    userId: order.user_id,
    eventType: 'purchase_complete',
    module: 'commerce',
    resourceType: order.item_type,
    resourceId: order.item_id,
    resourceName: itemName,
    category: itemCategory,
    status: 'success',
    metadata: {
      order_id: order.id,
      payment_id: paymentId,
      item_type: order.item_type,
      item_id: order.item_id,
      amount: order.amount
    }
  });
  if (grant?.subscriptionId) {
    await recordEvent(db, {
      userId: order.user_id,
      eventType: grant.renewal ? 'subscription_renewed' : 'subscription_activated',
      module: 'subscriptions',
      resourceType: 'plan',
      resourceId: order.item_id,
      resourceName: itemName,
      category: itemCategory,
      status: 'success',
      metadata: {
        subscription_id: grant.subscriptionId,
        order_id: order.id,
        expires_at: grant.expiresAt ?? null
      }
    });
  }
  if (grant?.packageId) {
    await recordEvent(db, {
      userId: order.user_id,
      eventType: 'package_purchased',
      module: 'subscriptions',
      resourceType: 'package',
      resourceId: grant.packageId,
      resourceName: itemName,
      category: itemCategory,
      status: 'success',
      metadata: { order_id: order.id, expires_at: grant.expiresAt ?? null }
    });
  }
  if (order.item_type === 'individual') {
    const isBenefit = orderSnapshot?.productType === 'benefit';
    await recordEvent(db, {
      userId: order.user_id,
      eventType: isBenefit ? 'benefit_purchased' : 'individual_product_purchased',
      module: 'commerce',
      resourceType: isBenefit ? 'benefit' : (orderSnapshot?.resourceType || 'file'),
      resourceId: order.item_id,
      resourceName: itemName,
      status: 'success',
      metadata: { order_id: order.id }
    });
  }

  return {
    alreadyPaid: false,
    orderId: order.id,
    paymentId,
    amount: order.amount,
    subscriptionId: grant.subscriptionId || null,
    packageId: grant.packageId || null,
    benefitId: grant.benefitId || null,
    individualId: grant.individualId || null,
    expiresAt: grant.expiresAt ?? null,
    entitlements: grant.granted?.length || 0
  };
}

// ---------------------------------------------------------------------------
// Recommendations
// ---------------------------------------------------------------------------

export async function generateRecommendations(db, { userId, limit = 8, now = nowMs() }) {
  let userEvents = [];
  let savedFiles = [];
  if (userId) {
    [userEvents, savedFiles] = await Promise.all([
      all(
        db,
        `SELECT category, resource_type, resource_id, event_type, timestamp, metadata
         FROM sub_activity_events
         WHERE user_id=? AND timestamp > ?
         ORDER BY timestamp DESC LIMIT 300`,
        userId, now - 45 * 86400000
      ),
      all(
        db,
        'SELECT file_id, category, is_saved, updated_at FROM sub_customer_saved_files WHERE user_id=? ORDER BY updated_at DESC LIMIT 300',
        userId
      )
    ]);
  }

  const categoryScores = {};
  const subjectScores = {};
  // Saves are the strongest explicit signal and sit above passive page views.
  // Unsave subtracts so a removed interest fades immediately.
  const eventWeights = {
    file_saved: 6,
    saved_file_added: 6,
    file_unsaved: -3,
    saved_file_removed: -3,
    purchase_complete: 5,
    file_download: 4,
    mock_complete: 3.5,
    quiz_complete: 3.5,
    mock_start: 3,
    quiz_start: 3,
    file_read: 2,
    file_view: 1.5,
    search_query: 1,
    page_view: 0.4
  };

  const bump = (target, rawKey, weight) => {
    const key = String(rawKey || '').trim().toLowerCase();
    if (!key || !Number.isFinite(weight)) return;
    target[key] = (target[key] || 0) + weight;
  };

  for (const ev of userEvents) {
    const ageDays = Math.max(0, (now - Number(ev.timestamp || now)) / 86400000);
    const decay = Math.exp(-0.08 * ageDays);
    const weight = (eventWeights[ev.event_type] || 0.5) * decay;
    if (ev.category) bump(categoryScores, ev.category, weight);
    const meta = parseJson(ev.metadata, {});
    if (meta.subject) bump(subjectScores, meta.subject, weight);
  }

  // Current saved files are already the strongest explicit signal; apply a
  // recency-weighted bonus so saving is not double counted from the event log.
  for (const file of savedFiles) {
    const ageDays = Math.max(0, (now - Number(file.updated_at || now)) / 86400000);
    const decay = Math.exp(-0.08 * ageDays);
    if (file.is_saved) {
      if (file.category) bump(categoryScores, file.category, 3 * decay);
    } else if (file.category) {
      bump(categoryScores, file.category, -1.5 * decay);
    }
  }

  for (const key of Object.keys(categoryScores)) {
    if (categoryScores[key] < 0) categoryScores[key] = 0;
  }
  for (const key of Object.keys(subjectScores)) {
    if (subjectScores[key] < 0) subjectScores[key] = 0;
  }

  const topCategories = Object.entries(categoryScores)
    .sort((a, b) => b[1] - a[1])
    .map(([category, score]) => ({ category, score: round2(score) }));

  const topSubjects = Object.entries(subjectScores)
    .sort((a, b) => b[1] - a[1])
    .map(([subject, score]) => ({ subject, score: round2(score) }));

  // Never recommend something the customer already owns or is subscribed to.
  const ownedPlanIds = new Set();
  const ownedPackageIds = new Set();
  if (userId) {
    const owned = await all(
      db,
      `SELECT 'plan' AS item_type, plan_id AS item_id FROM sub_subscriptions
       WHERE user_id=? AND status IN ('active','trial','expiring_soon','lifetime')
       UNION
       SELECT item_type, item_id FROM sub_orders WHERE user_id=? AND status='paid'`,
      userId, userId
    );
    for (const row of owned) {
      if (row.item_type === 'plan') ownedPlanIds.add(row.item_id);
      if (row.item_type === 'package') ownedPackageIds.add(row.item_id);
    }
  }

  const rawPackages = await all(
    db,
    `SELECT p.*,
       (SELECT COUNT(*) FROM sub_orders o WHERE o.item_type='package' AND o.item_id=p.id AND o.status='paid') AS sales
     FROM sub_packages p
     WHERE p.status='active' AND p.visibility='public'
     ORDER BY p.is_featured DESC, p.display_order ASC LIMIT 40`
  );
  const rawPlans = await all(
    db,
    `SELECT p.*,
       (SELECT COUNT(*) FROM sub_orders o WHERE o.item_type='plan' AND o.item_id=p.id AND o.status='paid') AS sales
     FROM sub_plans p
     WHERE p.status='active' AND p.visibility='public'
     ORDER BY p.is_featured DESC, p.display_order ASC LIMIT 40`
  );
  const packages = rawPackages.filter((p) => !ownedPackageIds.has(p.id));
  const plans = rawPlans.filter((p) => !ownedPlanIds.has(p.id));

  const maxSales = Math.max(1, ...packages.map((p) => Number(p.sales || 0)), ...plans.map((p) => Number(p.sales || 0)));
  const maxCategory = Math.max(1, ...Object.values(categoryScores));
  const maxSubject = Math.max(1, ...topSubjects.map((s) => Number(s.score || 0)));
  const recency = userEvents.length
    ? Math.max(0, 1 - (now - Number(userEvents[0].timestamp || now)) / (45 * 86400000))
    : 0.2;

  function affinityFor(item) {
    const categories = new Set();
    const subjects = new Set();
    const add = (value, target) => {
      const key = String(value || '').trim().toLowerCase();
      if (key) target.add(key);
    };
    add(item.category, categories);
    add(item.plan_category, categories);
    for (const entry of arrayFrom(parseJson(item.included_content, []))) {
      const type = normalizeResourceType(entry?.type);
      if (type === 'all_website') categories.add('*');
      if (type === 'category') add(entry.id, categories);
      if (type === 'subject') add(entry.id, subjects);
    }
    return { categories, subjects };
  }

  function scoreItem(item) {
    const affinity = affinityFor(item);
    const categoryScore = affinity.categories.has('*')
      ? 1
      : Math.max(0, ...[...affinity.categories].map((category) => (categoryScores[category] || 0) / maxCategory));
    const subjectScore = Math.max(0, ...[...affinity.subjects].map((subject) => (subjectScores[subject] || 0) / maxSubject));
    const popularity = Number(item.sales || 0) / maxSales;
    const freshness = Math.max(0, 1 - (now - Number(item.updated_at || item.created_at || now)) / (90 * 86400000));
    return round2(
      categoryScore * 35 +
      recency * 25 +
      subjectScore * 20 +
      popularity * 10 +
      freshness * 10
    );
  }

  const recommendedPlans = plans
    .map((item) => ({ ...item, score: scoreItem(item), is_featured: bool(item.is_featured) }))
    .sort((a, b) => b.score - a.score || Number(b.is_featured) - Number(a.is_featured))
    .slice(0, 4);
  const recommendedPackages = packages
    .map((item) => ({ ...item, score: scoreItem(item), is_featured: bool(item.is_featured) }))
    .sort((a, b) => b.score - a.score || Number(b.is_featured) - Number(a.is_featured))
    .slice(0, Number(limit) || 8);

  const primary = topCategories[0]?.category;
  const reason = primary
    ? `Recommended from your recent interest in ${primary.toUpperCase()}`
    : 'Popular plans and packages from Onlibry';

  return {
    reason,
    topCategory: primary ? primary.toUpperCase() : 'ALL',
    topCategories,
    topSubjects,
    recommendedPlans,
    recommendedPackages
  };
}

// ---------------------------------------------------------------------------
// Analytics helpers
// ---------------------------------------------------------------------------

function dateStart(days) {
  return new Date(Date.now() - Number(days || 30) * 86400000).toISOString().slice(0, 10);
}

async function analyticsOverview(db) {
  const now = nowMs();
  const since30 = now - 30 * 86400000;
  const [revenue, revenue30, orders, paidOrders, activeSubs, customers, newCustomers, refunds, events30, expiring] = await Promise.all([
    first(db, "SELECT COALESCE(SUM(amount),0) AS value FROM sub_orders WHERE status='paid'"),
    first(db, "SELECT COALESCE(SUM(amount),0) AS value FROM sub_orders WHERE status='paid' AND created_at>=?", since30),
    first(db, 'SELECT COUNT(*) AS value FROM sub_orders'),
    first(db, "SELECT COUNT(*) AS value FROM sub_orders WHERE status='paid'"),
    first(db, "SELECT COUNT(*) AS value FROM sub_subscriptions WHERE status IN ('active','trial','expiring_soon')"),
    first(db, 'SELECT COUNT(*) AS value FROM sub_customer_profiles'),
    first(db, 'SELECT COUNT(*) AS value FROM sub_customer_profiles WHERE registered_at>=?', since30),
    first(db, "SELECT COALESCE(SUM(amount),0) AS value FROM sub_refunds"),
    first(db, 'SELECT COUNT(*) AS value FROM sub_activity_events WHERE timestamp>=?', since30),
    first(db, "SELECT COUNT(*) AS value FROM sub_subscriptions WHERE status='expiring_soon'")
  ]);

  const paid = Number(paidOrders?.value || 0);
  const totalRevenue = Number(revenue?.value || 0);
  return {
    totalRevenue: round2(totalRevenue),
    revenue30d: round2(revenue30?.value || 0),
    orders: Number(orders?.value || 0),
    paidOrders: paid,
    averageOrderValue: paid ? round2(totalRevenue / paid) : 0,
    activeSubscriptions: Number(activeSubs?.value || 0),
    expiringSoon: Number(expiring?.value || 0),
    customers: Number(customers?.value || 0),
    newCustomers30d: Number(newCustomers?.value || 0),
    refunds: round2(refunds?.value || 0),
    events30d: Number(events30?.value || 0),
    conversionRate: Number(orders?.value || 0) ? round2((paid / Number(orders.value)) * 100) : 0
  };
}

async function analyticsAds(db, days) {
  const rangeDays = Math.max(1, Math.min(90, Number(days) || 30));
  const since = nowMs() - rangeDays * 86400000;
  const events = await all(
    db,
    `SELECT event_type, resource_id, status, metadata, timestamp
     FROM sub_activity_events
     WHERE module='ads' AND timestamp>=?
     ORDER BY timestamp DESC LIMIT 20000`,
    since
  );
  const totals = { requests: 0, impressions: 0, clicks: 0, noFill: 0, timeouts: 0, fillRate: 0, ctr: 0 };
  const placementMap = new Map();
  const providerMap = new Map();
  const dailyMap = new Map();
  const variantMap = new Map();
  const touchPlacement = key => {
    if (!placementMap.has(key)) placementMap.set(key, { placement: key, requests: 0, impressions: 0, clicks: 0, noFill: 0, timeouts: 0 });
    return placementMap.get(key);
  };
  const touchProvider = key => {
    if (!providerMap.has(key)) providerMap.set(key, { provider: key, requests: 0, impressions: 0, clicks: 0, noFill: 0, timeouts: 0 });
    return providerMap.get(key);
  };
  const touchDay = key => {
    if (!dailyMap.has(key)) dailyMap.set(key, { date: key, requests: 0, impressions: 0, clicks: 0, noFill: 0 });
    return dailyMap.get(key);
  };
  for (const ev of events) {
    const type = String(ev.event_type || '');
    if (!['ad_request', 'ad_impression', 'ad_click', 'ad_no_fill'].includes(type)) continue;
    const meta = parseJson(ev.metadata, {});
    const placement = String(ev.resource_id || 'unknown');
    const provider = String(meta.provider || (type === 'ad_no_fill' ? 'unknown' : 'unattributed'));
    const placementRow = touchPlacement(placement);
    const providerRow = touchProvider(provider);
    const timestamp = Number(ev.timestamp) || nowMs();
    const dayRow = touchDay(new Date(timestamp).toISOString().slice(0, 10));
    if (type === 'ad_request') {
      totals.requests += 1; placementRow.requests += 1; providerRow.requests += 1; dayRow.requests += 1;
    } else if (type === 'ad_impression') {
      totals.impressions += 1; placementRow.impressions += 1; providerRow.impressions += 1; dayRow.impressions += 1;
    } else if (type === 'ad_click') {
      totals.clicks += 1; placementRow.clicks += 1; providerRow.clicks += 1; dayRow.clicks += 1;
    } else {
      const timeout = meta.timeout === true || ev.status === 'timeout' || meta.reason === 'timeout';
      totals.noFill += 1; placementRow.noFill += 1; providerRow.noFill += 1; dayRow.noFill += 1;
      if (timeout) {
        totals.timeouts += 1; placementRow.timeouts += 1; providerRow.timeouts += 1;
      }
    }
    if (type === 'ad_impression' || type === 'ad_click') {
      const campaignId = String(meta.campaignId || '');
      const creativeId = String(meta.creativeId || '');
      const key = [provider, placement, campaignId, creativeId].join('|');
      if (!variantMap.has(key)) {
        variantMap.set(key, { provider, placement, campaignId: campaignId || null, creativeId: creativeId || null, impressions: 0, clicks: 0 });
      }
      const variant = variantMap.get(key);
      if (type === 'ad_impression') variant.impressions += 1;
      else variant.clicks += 1;
    }
  }
  totals.fillRate = totals.requests ? round2((totals.impressions / totals.requests) * 100) : 0;
  totals.ctr = totals.impressions ? round2((totals.clicks / totals.impressions) * 100) : 0;
  const byPlacement = [...placementMap.values()]
    .map(row => ({
      ...row,
      fillRate: row.requests ? round2((row.impressions / row.requests) * 100) : 0,
      ctr: row.impressions ? round2((row.clicks / row.impressions) * 100) : 0
    }))
    .sort((a, b) => b.impressions - a.impressions || b.requests - a.requests)
    .slice(0, 100);
  const byProvider = [...providerMap.values()]
    .map(row => ({
      ...row,
      fillRate: row.requests ? round2((row.impressions / row.requests) * 100) : 0,
      ctr: row.impressions ? round2((row.clicks / row.impressions) * 100) : 0
    }))
    .sort((a, b) => b.impressions - a.impressions || b.requests - a.requests);
  const daily = [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  const topCreatives = [...variantMap.values()]
    .map(row => ({ ...row, ctr: row.impressions ? round2((row.clicks / row.impressions) * 100) : 0 }))
    .sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks)
    .slice(0, 25);
  return { rangeDays, source: 'loggerx', totals, byPlacement, byProvider, daily, topCreatives };
}

async function analyticsRevenue(db) {
  const daily = await all(
    db,
    `SELECT date(created_at/1000, 'unixepoch') AS day,
            COUNT(*) AS orders, COALESCE(SUM(amount),0) AS revenue
     FROM sub_orders WHERE status='paid' AND created_at>=?
     GROUP BY day ORDER BY day ASC`,
    Date.now() - 60 * 86400000
  );
  const items = await all(
    db,
    `SELECT item_type, item_id, COUNT(*) AS orders, COALESCE(SUM(amount),0) AS revenue,
            COALESCE(SUM(discount_amount),0) AS discounts
     FROM sub_orders WHERE status='paid'
     GROUP BY item_type, item_id ORDER BY revenue DESC LIMIT 50`
  );
  const coupons = await all(
    db,
    `SELECT coupon_code, COUNT(*) AS uses, COALESCE(SUM(discount_amount),0) AS discount
     FROM sub_orders WHERE status='paid' AND coupon_code IS NOT NULL AND coupon_code!=''
     GROUP BY coupon_code ORDER BY uses DESC LIMIT 50`
  );
  const refunds = await all(
    db,
    `SELECT date(created_at/1000, 'unixepoch') AS day, COUNT(*) AS count, COALESCE(SUM(amount),0) AS amount
     FROM sub_refunds GROUP BY day ORDER BY day DESC LIMIT 30`
  );
  return { daily, items, coupons, refunds };
}

async function analyticsCrm(db) {
  const profiles = await all(db, 'SELECT * FROM sub_customer_profiles ORDER BY total_spend DESC LIMIT 500');
  const subscriptions = await all(db, "SELECT user_id, COUNT(*) AS count FROM sub_subscriptions WHERE status IN ('active','trial','expiring_soon') GROUP BY user_id");
  const subMap = new Map(subscriptions.map((s) => [s.user_id, Number(s.count || 0)]));
  const now = nowMs();
  const segments = { vip: 0, active: 0, at_risk: 0, churned: 0, new: 0 };
  const customers = profiles.map((profile) => {
    let segment = 'active';
    const lastActive = Number(profile.last_active_at || 0);
    if (Number(profile.total_spend || 0) >= 1000) segment = 'vip';
    else if (!lastActive || now - lastActive > 90 * 86400000) segment = 'churned';
    else if (now - lastActive > 30 * 86400000) segment = 'at_risk';
    else if (subMap.get(profile.user_id) === 0 && now - Number(profile.registered_at || lastActive) < 30 * 86400000) segment = 'new';
    segments[segment] += 1;
    return {
      ...profile,
      segment,
      activeSubscriptions: subMap.get(profile.user_id) || 0,
      preferred_categories: arrayFrom(profile.preferred_categories)
    };
  });
  return { segments, customers: customers.slice(0, 100), total: customers.length };
}

async function analyticsContent(db) {
  const since = Date.now() - 60 * 86400000;
  const events = await all(
    db,
    `SELECT event_type, resource_type, resource_id, resource_name, category, user_id, timestamp, status, metadata
     FROM sub_activity_events
     WHERE event_type IN ('file_view','file_read','file_download','file_saved','file_unsaved','search_query')
       AND timestamp>=?
     ORDER BY timestamp DESC LIMIT 8000`,
    since
  );
  const files = Object.create(null);
  const categories = Object.create(null);
  const subjects = Object.create(null);
  const searches = Object.create(null);
  const noResultSearches = Object.create(null);
  let saved = 0;
  let unsaved = 0;
  let views = 0;
  let downloads = 0;

  for (const ev of events) {
    if (ev.event_type === 'search_query') {
      const meta = parseJson(ev.metadata, {});
      const query = String(ev.resource_id || meta.search_query || '').trim().toLowerCase();
      if (!query) continue;
      searches[query] = (searches[query] || 0) + 1;
      if (ev.status === 'no_results' || (meta.result_count!=null&&meta.result_count!==''&&Number(meta.result_count)===0)) {
        noResultSearches[query] = (noResultSearches[query] || 0) + 1;
      }
      continue;
    }
    const key = ev.resource_id || 'unknown';
    if (!files[key]) files[key] = {
      resource_id: key, resource_name: ev.resource_name || null,
      type: ev.resource_type, category: ev.category || null,
      views: 0, reads: 0, downloads: 0, saves: 0, unsaves: 0, users: new Set()
    };
    if (ev.resource_name && !files[key].resource_name) files[key].resource_name = ev.resource_name;
    if (ev.event_type === 'file_view') { files[key].views += 1; views += 1; }
    if (ev.event_type === 'file_read') files[key].reads += 1;
    if (ev.event_type === 'file_download') { files[key].downloads += 1; downloads += 1; }
    if (ev.event_type === 'file_saved') { files[key].saves += 1; saved += 1; }
    if (ev.event_type === 'file_unsaved') { files[key].unsaves += 1; unsaved += 1; }
    if (ev.user_id) files[key].users.add(ev.user_id);
    if (ev.category) categories[ev.category] = (categories[ev.category] || 0) + 1;
    const meta = parseJson(ev.metadata, {});
    if (meta.subject) subjects[meta.subject] = (subjects[meta.subject] || 0) + 1;
  }

  const currentSaved = await first(
    db,
    'SELECT COUNT(*) AS count FROM sub_customer_saved_files WHERE is_saved=1'
  );

  const materialized = Object.values(files)
    .map((f) => ({ ...f, uniqueUsers: f.users.size, users: undefined, engagement: f.views + f.reads + f.downloads + f.saves }))
    .sort((a, b) => b.engagement - a.engagement);
  const topFiles = materialized.slice(0, 25);
  const mostViewed = [...materialized].sort((a, b) => b.views - a.views).slice(0, 20);
  const mostDownloaded = [...materialized].sort((a, b) => b.downloads - a.downloads).slice(0, 20);
  const mostSaved = [...materialized].sort((a, b) => b.saves - a.saves).slice(0, 20);
  const topCategories = Object.entries(categories).map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count).slice(0, 20);
  const topSubjects = Object.entries(subjects).map(([subject, count]) => ({ subject, count })).sort((a, b) => b.count - a.count).slice(0, 20);
  const topSearches = Object.entries(searches).map(([query, count]) => ({ query, count })).sort((a, b) => b.count - a.count).slice(0, 25);
  const noResults = Object.entries(noResultSearches).map(([query, count]) => ({ query, count })).sort((a, b) => b.count - a.count).slice(0, 25);

  return {
    topFiles,
    mostViewed,
    mostDownloaded,
    mostSaved,
    topCategories,
    topSubjects,
    topSearches,
    noResultSearches: noResults,
    totals: {
      views,
      downloads,
      saves: saved,
      unsaves: unsaved,
      currentSavedFiles: Number(currentSaved?.count || 0),
      saveToDownloadConversion: saved > 0 ? round2((downloads / saved) * 100) : 0,
      searchCount: Object.values(searches).reduce((a, b) => a + b, 0),
      noResultSearchCount: Object.values(noResultSearches).reduce((a, b) => a + b, 0)
    }
  };
}

async function analyticsExams(db) {
  const rows = await all(
    db,
    `SELECT event_type, COUNT(*) AS count, COUNT(DISTINCT user_id) AS users
     FROM sub_activity_events
     WHERE event_type IN ('mock_start','mock_complete','quiz_start','quiz_complete')
       AND timestamp>=?
     GROUP BY event_type`,
    Date.now() - 60 * 86400000
  );
  const events = await all(
    db,
    `SELECT event_type, metadata, category, user_id FROM sub_activity_events
     WHERE event_type IN ('mock_complete','quiz_complete') AND timestamp>=?
     ORDER BY timestamp DESC LIMIT 2000`,
    Date.now() - 60 * 86400000
  );
  let scoreSum = 0;
  let scoreCount = 0;
  const byCategory = {};
  for (const ev of events) {
    const meta = parseJson(ev.metadata, {});
    const score = Number(meta.score);
    if (Number.isFinite(score)) {
      scoreSum += score;
      scoreCount += 1;
      const key = ev.category || 'unknown';
      if (!byCategory[key]) byCategory[key] = { attempts: 0, score: 0 };
      byCategory[key].attempts += 1;
      byCategory[key].score += score;
    }
  }
  return {
    events: rows,
    averageScore: scoreCount ? round2(scoreSum / scoreCount) : 0,
    byCategory: Object.entries(byCategory).map(([category, value]) => ({
      category,
      attempts: value.attempts,
      averageScore: round2(value.score / value.attempts)
    }))
  };
}

async function analyticsFunnel(db) {
  const since = Date.now() - 30 * 86400000;
  const steps = [
    { key: 'visitors', events: ['page_view'] },
    { key: 'content', events: ['file_view'] },
    { key: 'search', events: ['search_query'] },
    { key: 'saved', events: ['file_saved'] },
    { key: 'checkout', events: ['checkout_started', 'checkout_start', 'order_created'] },
    { key: 'purchase', events: ['purchase_complete'] }
  ];
  const result = [];
  for (const step of steps) {
    const placeholders = step.events.map(() => '?').join(',');
    const key = step.events.length === 1 ? 'event_type=?' : `event_type IN (${placeholders})`;
    const row = await first(
      db,
      `SELECT COUNT(DISTINCT COALESCE(user_id, session_id)) AS users
       FROM sub_activity_events WHERE ${key} AND timestamp>=?`,
      ...step.events, since
    );
    result.push({ step: step.key, users: Number(row?.users || 0) });
  }
  const orders = await first(db, 'SELECT COUNT(*) AS count FROM sub_orders WHERE created_at>=?', since);
  const paid = await first(db, "SELECT COUNT(*) AS count FROM sub_orders WHERE status='paid' AND created_at>=?", since);
  result.push({ step: 'orders_created', users: Number(orders?.count || 0) });
  result.push({ step: 'orders_paid', users: Number(paid?.count || 0) });

  const created=Number(orders?.count||0);
  result.at(-1).conversion=created?round2((Number(paid?.count||0)/created)*100):null;
  return { steps: result };
}

async function analyticsRetention(db) {
  const orders = await all(
    db,
    `SELECT user_id, created_at FROM sub_orders WHERE status='paid' ORDER BY created_at ASC`
  );
  const cohorts = {};
  const userFirstMonth = {};
  for (const order of orders) {
    const month = new Date(Number(order.created_at)).toISOString().slice(0, 7);
    if (!userFirstMonth[order.user_id]) userFirstMonth[order.user_id] = month;
    const cohort = userFirstMonth[order.user_id];
    if (!cohorts[cohort]) cohorts[cohort] = { cohort, users: new Set(), months: {} };
    cohorts[cohort].users.add(order.user_id);
    const offset = monthDiff(cohort, month);
    if (!cohorts[cohort].months[offset]) cohorts[cohort].months[offset] = new Set();
    cohorts[cohort].months[offset].add(order.user_id);
  }
  const rows = Object.values(cohorts).map((entry) => {
    const total = entry.users.size;
    const months = {};
    for (const [offset, users] of Object.entries(entry.months)) {
      months[offset] = { users: users.size, percent: total ? round2((users.size / total) * 100) : 0 };
    }
    return { cohort: entry.cohort, users: total, months };
  }).sort((a, b) => b.cohort.localeCompare(a.cohort));

  const repeatBuyers = Object.values(userFirstMonth).length
    ? Object.values(orders.reduce((acc, order) => {
      acc[order.user_id] = (acc[order.user_id] || 0) + 1;
      return acc;
    }, {})).filter((count) => count > 1).length
    : 0;
  return { cohorts: rows, repeatBuyers, totalBuyers: Object.keys(userFirstMonth).length };
}

function monthDiff(a, b) {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
}

async function analyticsRecommendations(db) {
  const recs = await generateRecommendations(db, { userId: null, limit: 10 });
  const purchases = await all(
    db,
    `SELECT item_type, item_id, COUNT(*) AS count, COALESCE(SUM(amount),0) AS revenue
     FROM sub_orders WHERE status='paid' GROUP BY item_type, item_id ORDER BY count DESC LIMIT 20`
  );
  return { topCategories: recs.topCategories, recommendedPlans: recs.recommendedPlans, recommendedPackages: recs.recommendedPackages, purchases };
}

// ---------------------------------------------------------------------------
// Admin handlers
// ---------------------------------------------------------------------------

async function savePlan(db, adminId, body) {
  const id = body.id || newId('plan_', 12);
  const name = String(body.name || '').trim();
  if (!name) throw new RequestError('Plan name is required');
  const existing = await first(db, 'SELECT * FROM sub_plans WHERE id=?', id);
  const now = nowMs();
  expiryFrom(body.validity_duration, body.validity_unit);
  const validityUnit = body.validity_unit === 'weeks' ? 'days' : body.validity_unit;
  const duration = validityUnit === 'lifetime' ? 1 : Number(body.validity_duration) * (body.validity_unit === 'weeks' ? 7 : 1);
  const plan = {
    id,
    name,
    description: String(body.description || ''),
    icon: String(body.icon || ''),
    category: String(body.category || 'website'),
    plan_type: ['complete', 'category', 'custom', 'all_website'].includes(body.plan_type) ? body.plan_type : 'custom',
    original_price: round2(body.original_price || 0),
    selling_price: round2(body.selling_price || 0),
    validity_duration: duration,
    validity_unit: validityUnit,
    is_lifetime: bool(body.is_lifetime) || validityUnit === 'lifetime' ? 1 : 0,
    is_renewable: body.is_renewable === false ? 0 : 1,
    is_featured: bool(body.is_featured) ? 1 : 0,
    popular_label: String(body.popular_label || ''),
    display_order: int(body.display_order, 0),
    status: ['active', 'inactive', 'archived'].includes(body.status) ? body.status : 'active',
    visibility: body.visibility === 'hidden' ? 'hidden' : 'public',
    included_benefits: JSON.stringify(Array.isArray(body.included_benefits) ? body.included_benefits : []),
    excluded_benefits: JSON.stringify(Array.isArray(body.excluded_benefits) ? body.excluded_benefits : []),
    terms_conditions: String(body.terms_conditions || ''),
    start_date: body.start_date ? String(body.start_date) : null,
    end_date: body.end_date ? String(body.end_date) : null
  };

  await run(
    db,
    `INSERT INTO sub_plans
     (id, name, description, icon, category, plan_type, original_price, selling_price, currency,
      validity_duration, validity_unit, is_lifetime, is_renewable, is_featured, popular_label,
      display_order, status, visibility, start_date, end_date, included_benefits, excluded_benefits,
      terms_conditions, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name=excluded.name, description=excluded.description, icon=excluded.icon,
       category=excluded.category, plan_type=excluded.plan_type,
       original_price=excluded.original_price, selling_price=excluded.selling_price,
       validity_duration=excluded.validity_duration, validity_unit=excluded.validity_unit,
       is_lifetime=excluded.is_lifetime, is_renewable=excluded.is_renewable,
       is_featured=excluded.is_featured, popular_label=excluded.popular_label,
       display_order=excluded.display_order, status=excluded.status,
       visibility=excluded.visibility, start_date=excluded.start_date, end_date=excluded.end_date,
       included_benefits=excluded.included_benefits, excluded_benefits=excluded.excluded_benefits,
       terms_conditions=excluded.terms_conditions, updated_at=excluded.updated_at`,
    plan.id, plan.name, plan.description, plan.icon, plan.category, plan.plan_type,
    plan.original_price, plan.selling_price, plan.validity_duration, plan.validity_unit,
    plan.is_lifetime, plan.is_renewable, plan.is_featured, plan.popular_label,
    plan.display_order, plan.status, plan.visibility, plan.start_date, plan.end_date,
    plan.included_benefits, plan.excluded_benefits, plan.terms_conditions, now, now
  );

  if (Array.isArray(body.packageIds)) {
    await run(db, 'DELETE FROM sub_plan_packages WHERE plan_id=?', id);
    for (const packageId of body.packageIds) {
      if (!packageId) continue;
      await run(
        db,
        'INSERT OR IGNORE INTO sub_plan_packages (plan_id, package_id) VALUES (?, ?)',
        id, String(packageId)
      );
    }
  }

  const versionRow = await first(
    db,
    'SELECT COALESCE(MAX(version_number),0) AS version FROM sub_plan_versions WHERE plan_id=?',
    id
  );
  const versionNumber = Number(versionRow?.version || 0) + 1;
  const versionId = newId('planv_', 14);
  const snapshot = await first(db, 'SELECT * FROM sub_plans WHERE id=?', id);
  await run(
    db,
    'INSERT INTO sub_plan_versions (id, plan_id, version_number, snapshot, created_at) VALUES (?, ?, ?, ?, ?)',
    versionId, id, versionNumber, JSON.stringify(snapshot), now
  );
  await run(db, 'UPDATE sub_plans SET active_version_id=? WHERE id=?', versionId, id);

  await logAudit(db, adminId, existing ? 'plan_updated' : 'plan_created', 'plan', id, {
    name: plan.name,
    selling_price: plan.selling_price,
    version: versionNumber
  });

  return { planId: id, versionId, versionNumber };
}

function containsFolderBenefit(content) {
  return normalizeContentItems(arrayFrom(content)).some(item => item.type === 'folder');
}

async function enforceProductBenefits(db, env, itemType, item) {
  const packages = itemType === 'package' ? [item] : await all(db,
    "SELECT pkg.* FROM sub_packages pkg JOIN sub_plan_packages pp ON pp.package_id=pkg.id WHERE pp.plan_id=? AND pkg.status='active'",
    item.id);
  if (!booksCheckoutReady(env) && packages.some(pkg => pkg.book_permissions != null)) {
    throw new RequestError('Onlibry Books sales are unavailable', 409);
  }
  if (env.FOLDER_SALES_ENABLED !== 'true' && packages.some(pkg => containsFolderBenefit(pkg.included_content))) {
    throw new RequestError('Folder access sales are paused until the file catalog is verified', 409);
  }
  if (env.REQUIRE_VERIFIED_BENEFITS !== 'true') return;
  const supported = new Set(['file','mock','quiz','book','category','subject','folder','all_website','ad_free']);
  const hasUnimplementedRules = packages.some(pkg=>{
    const included = normalizeContentItems(arrayFrom(pkg.included_content));
    return arrayFrom(pkg.excluded_content).some(entry => {
      const normalized = normalizeContentItems([entry]);
      return normalized.length !== 1 || !supported.has(normalized[0].type);
    }) ||
      included.some(entry=>!supported.has(entry.type)) ||
      (!included.length && (!bool(pkg.ad_free_benefits) || pkg.inclusion_mode==='dynamic') &&
        !(pkg.book_permissions != null && pkg.inclusion_mode==='dynamic' && arrayFrom(pkg.conditions).length));
  });
  if (hasUnimplementedRules) {
    throw new RequestError('This product includes benefits that are unavailable for checkout', 409);
  }
  if (itemType==='plan' && (item.plan_type==='category' && !item.category ||
       item.plan_type==='custom' && packages.length===0)) {
    throw new RequestError('This plan has no configured customer access', 409);
  }
}

async function savePackage(db, adminId, body) {
  const id = body.id || newId('pkg_', 12);
  const name = String(body.name || '').trim();
  if (!name) throw new RequestError('Package name is required');
  const existing = await first(db, 'SELECT * FROM sub_packages WHERE id=?', id);
  const now = nowMs();
  expiryFrom(body.validity_duration, body.validity_unit);
  const validityUnit = body.validity_unit === 'weeks' ? 'days' : body.validity_unit;
  const duration = validityUnit === 'lifetime' ? 1 : Number(body.validity_duration) * (body.validity_unit === 'weeks' ? 7 : 1);
  const content = normalizeContentItems(body.included_content || []).map((item) => ({ type: item.type, id: item.id }));
  const exclusions = normalizeContentItems(body.excluded_content || []);
  const bookPermissions = body.book_permissions ?? null;
  const bookSelectors = content.filter(item => item.type === 'book');
  if ((bookPermissions !== null && (!Number.isInteger(bookPermissions) || bookPermissions < 0 || bookPermissions > 7 ||
      (!bookPermissions && !bool(body.ad_free_benefits)) || (!bookSelectors.length && body.inclusion_mode !== 'dynamic'))) ||
      (bookSelectors.length && bookPermissions === null) ||
      [...bookSelectors, ...exclusions.filter(item => item.type === 'book')].some(item => item.id !== '*' && !bookIdPattern.test(item.id))) {
    throw new RequestError('Select valid book scopes and at least one book benefit');
  }
  const conditions = normalizeConditions(body.conditions || []);
  if (bookPermissions !== null && body.inclusion_mode === 'dynamic' && !conditions.length) {
    throw new RequestError('Add at least one dynamic book condition');
  }
  const conditionOperator = String(body.condition_operator || 'AND').toUpperCase();
  if (!['AND','OR'].includes(conditionOperator) || (body.conditions != null &&
      (!Array.isArray(body.conditions) || conditions.length !== body.conditions.length ||
       body.conditions.some(term => term.operator && !CONDITION_OPERATORS.has(term.operator)))))
    throw new RequestError('Invalid package conditions',400);

  await run(
    db,
    `INSERT INTO sub_packages
     (id, name, description, thumbnail, original_price, selling_price, currency,
      validity_duration, validity_unit, is_lifetime, is_featured, display_order, status, visibility,
      inclusion_mode, included_content, excluded_content, ad_free_benefits, download_permissions,
      conditions, condition_operator, explanation_benefits, book_permissions,
      created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name=excluded.name, description=excluded.description, thumbnail=excluded.thumbnail,
       original_price=excluded.original_price, selling_price=excluded.selling_price,
       validity_duration=excluded.validity_duration, validity_unit=excluded.validity_unit,
       is_lifetime=excluded.is_lifetime, is_featured=excluded.is_featured,
       display_order=excluded.display_order, status=excluded.status, visibility=excluded.visibility,
       inclusion_mode=excluded.inclusion_mode, included_content=excluded.included_content,
       excluded_content=excluded.excluded_content, ad_free_benefits=excluded.ad_free_benefits,
       download_permissions=excluded.download_permissions,
       conditions=excluded.conditions, condition_operator=excluded.condition_operator,
       explanation_benefits=excluded.explanation_benefits, book_permissions=excluded.book_permissions, updated_at=excluded.updated_at`,
    id, name, String(body.description || ''), String(body.thumbnail || ''),
    round2(body.original_price || 0), round2(body.selling_price || 0),
    duration, validityUnit,
    bool(body.is_lifetime) || validityUnit === 'lifetime' ? 1 : 0,
    bool(body.is_featured) ? 1 : 0, int(body.display_order, 0),
    ['active', 'inactive', 'archived'].includes(body.status) ? body.status : 'active',
    body.visibility === 'hidden' ? 'hidden' : 'public',
    body.inclusion_mode === 'dynamic' ? 'dynamic' : 'static',
    JSON.stringify(content),
    JSON.stringify(exclusions),
    bool(body.ad_free_benefits) ? 1 : 0,
    body.download_permissions === false ? 0 : 1,
    JSON.stringify(conditions),
    conditionOperator,
    bool(body.explanation_benefits) ? 1 : 0,
    bookPermissions,
    now, now
  );

  const versionRow = await first(
    db,
    'SELECT COALESCE(MAX(version_number),0) AS version FROM sub_package_versions WHERE package_id=?',
    id
  );
  const versionNumber = Number(versionRow?.version || 0) + 1;
  const versionId = newId('pkgv_', 14);
  const snapshot = await first(db, 'SELECT * FROM sub_packages WHERE id=?', id);
  await run(
    db,
    'INSERT INTO sub_package_versions (id, package_id, version_number, snapshot, created_at) VALUES (?, ?, ?, ?, ?)',
    versionId, id, versionNumber, JSON.stringify(snapshot), now
  );
  await run(db, 'UPDATE sub_packages SET active_version_id=? WHERE id=?', versionId, id);

  await logAudit(db, adminId, existing ? 'package_updated' : 'package_created', 'package', id, {
    name,
    content_items: content.length,
    version: versionNumber
  });

  return { packageId: id, versionId, versionNumber };
}

async function saveBenefit(db, adminId, body) {
  const id = body.id || newId('bnf_', 12);
  const name = String(body.name || '').trim();
  if (!name) throw new RequestError('Benefit name is required');
  const benefitType = ['download', 'ad_free', 'explanation', ...Object.keys(bookBenefitPermissions)].includes(body.benefit_type)
    ? body.benefit_type : '';
  if (!benefitType) throw new RequestError('Select a supported benefit type');
  const existing = await first(db, 'SELECT * FROM sub_benefits WHERE id=?', id);
  expiryFrom(body.validity_duration, body.validity_unit);
  const validityUnit = body.validity_unit === 'weeks' ? 'days' : body.validity_unit;
  const duration = validityUnit === 'lifetime' ? 1 : Number(body.validity_duration) * (body.validity_unit === 'weeks' ? 7 : 1);
  const scope = normalizeContentItems(body.scope || []);
  if (bookBenefitPermissions[benefitType] && (!scope.length ||
    scope.some(item => item.type !== 'book' || (item.id !== '*' && !bookIdPattern.test(item.id))))) {
    throw new RequestError('Select all books or a valid book ID for this benefit');
  }
  const now = nowMs();
  await run(
    db,
    `INSERT INTO sub_benefits
     (id, name, description, benefit_type, price, original_price, currency, validity_duration,
      validity_unit, is_lifetime, scope, free_allowance, reset_policy, status, visibility,
      display_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name=excluded.name, description=excluded.description, benefit_type=excluded.benefit_type,
       price=excluded.price, original_price=excluded.original_price,
       validity_duration=excluded.validity_duration, validity_unit=excluded.validity_unit,
       is_lifetime=excluded.is_lifetime, scope=excluded.scope,
       free_allowance=excluded.free_allowance, reset_policy=excluded.reset_policy,
       status=excluded.status, visibility=excluded.visibility,
       display_order=excluded.display_order, updated_at=excluded.updated_at`,
    id, name, String(body.description || ''), benefitType,
    round2(body.price || 0), round2(body.original_price || 0),
    duration, validityUnit,
    bool(body.is_lifetime) || validityUnit === 'lifetime' ? 1 : 0,
    JSON.stringify(scope),
    int(body.free_allowance, 0),
    ['lifetime', 'daily', 'weekly', 'monthly'].includes(body.reset_policy) ? body.reset_policy : 'lifetime',
    ['active', 'inactive', 'archived'].includes(body.status) ? body.status : 'inactive',
    body.visibility === 'public' ? 'public' : 'hidden',
    int(body.display_order, 0), now, now
  );
  await logAudit(db, adminId, existing ? 'benefit_updated' : 'benefit_created', 'benefit', id, {
    name, benefit_type: benefitType, price: round2(body.price || 0)
  });
  return { benefitId: id };
}

async function saveCoupon(db, adminId, body) {
  const id = body.id || newId('coupon_', 12);
  const code = String(body.code || '').trim().toUpperCase();
  if (!code) throw new RequestError('Coupon code is required');
  const existing = await first(db, 'SELECT * FROM sub_coupons WHERE id=?', id);
  await run(
    db,
    `INSERT INTO sub_coupons
     (id, code, description, discount_type, discount_value, min_order_amount, max_discount,
      valid_from, valid_until, total_limit, user_limit, used_count, applicable_plans,
      applicable_packages, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       code=excluded.code, description=excluded.description, discount_type=excluded.discount_type,
       discount_value=excluded.discount_value, min_order_amount=excluded.min_order_amount,
       max_discount=excluded.max_discount, valid_from=excluded.valid_from, valid_until=excluded.valid_until,
       total_limit=excluded.total_limit, user_limit=excluded.user_limit,
       applicable_plans=excluded.applicable_plans, applicable_packages=excluded.applicable_packages,
       status=excluded.status`,
    id, code, String(body.description || ''),
    body.discount_type === 'fixed' ? 'fixed' : 'percentage',
    round2(body.discount_value || 0), round2(body.min_order_amount || 0),
    body.max_discount ? round2(body.max_discount) : null,
    body.valid_from ? Number(body.valid_from) : null,
    body.valid_until ? Number(body.valid_until) : null,
    body.total_limit ? int(body.total_limit) : null,
    int(body.user_limit, 1),
    int(body.used_count, existing?.used_count || 0),
    JSON.stringify(body.applicable_plans || ['*']),
    JSON.stringify(body.applicable_packages || ['*']),
    body.status === 'inactive' ? 'inactive' : 'active',
    existing?.created_at || nowMs()
  );
  await logAudit(db, adminId, existing ? 'coupon_updated' : 'coupon_created', 'coupon', id, { code });
  return { couponId: id, code };
}

// ---------------------------------------------------------------------------
// Worker handler
// ---------------------------------------------------------------------------

async function handleWebhook(request, env, db) {
  const raw = await request.text();
  const signature = request.headers.get('X-Razorpay-Signature') || '';
  const secret = env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return json({ error: 'Webhook secret is not configured' }, 503);
  const valid = await verifyWebhookSignature({ body: raw, signature, secret });
  if (!valid) return json({ error: 'Invalid webhook signature' }, 401);

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ error: 'Invalid webhook body' }, 400);
  }

  const event = String(payload.event || '');
  const entity = (event.startsWith('refund.') ? payload.payload?.refund?.entity : payload.payload?.payment?.entity) || {};
  const now = nowMs();

  try {
    if (['payment.captured', 'payment.authorized'].includes(event)) {
      const order = await first(db, 'SELECT * FROM sub_orders WHERE razorpay_order_id=?', entity.order_id);
      if (!order) return json({ success: true, ignored: 'unknown_order' });
      if (order.status === 'paid') {
        return json({ success: true, alreadyPaid: true, handled: event });
      }
      if (Number(entity.amount) !== toPaise(order.amount) || entity.currency !== order.currency) {
        await logAudit(db, 'razorpay', 'webhook_amount_mismatch', 'order', order.id, {
          expected: toPaise(order.amount), received: entity.amount
        });
        return json({ error: 'Amount mismatch' }, 400);
      }
      // An authorized payment is not money yet. Try to capture it and grant only
      // after Razorpay confirms `captured`; the later captured webhook retries.
      let payment = entity;
      if (event === 'payment.authorized') {
        payment = await captureIfAuthorized(env, entity);
      }
      if (payment?.status !== 'captured') {
        await logAudit(db, 'razorpay', 'webhook_payment_pending_capture', 'order', order.id, {
          payment_id: entity.id || null,
          status: payment?.status || 'unknown'
        });
        return json({ success: true, pending: 'capture' });
      }
      assertPaymentMatchesOrder(payment, order);
      await fulfillOrder(db, env, order, {
        paymentId: entity.id,
        signature: null,
        method: payment.method || entity.method || 'razorpay',
        paymentStatus: 'captured'
      });
      await run(db, `INSERT INTO sub_audit_logs
        (id, admin_id, action, target_type, target_id, details, timestamp)
        VALUES (?, 'razorpay', 'webhook_captured', 'order', ?, ?, ?)
        ON CONFLICT(id) DO NOTHING`,
        'webhook:' + event + ':' + entity.id, order.id, JSON.stringify({event}), now);
      return json({ success: true, handled: event });
    }

    if (event === 'payment.failed') {
      const order = await first(db, 'SELECT * FROM sub_orders WHERE razorpay_order_id=?', entity.order_id);
      if (order && ['created','failed'].includes(order.status)) {
        await run(db, "UPDATE sub_orders SET status='failed', updated_at=? WHERE id=? AND status='created'", now, order.id);
        const inserted = await run(
          db,
          `INSERT INTO sub_payments (id, order_id, razorpay_payment_id, amount, currency, method, status, created_at, generation)
           SELECT ?, ?, ?, ?, 'INR', ?, 'failed', ?,
             COALESCE((SELECT generation FROM sub_orders WHERE id=?), 'legacy')
           WHERE EXISTS(SELECT 1 FROM sub_orders WHERE id=? AND status='failed')
           ON CONFLICT(razorpay_payment_id) DO NOTHING`,
          newId('subpay_'), order.id, entity.id, order.amount, entity.method || 'razorpay', now, order.id, order.id
        );
        if (inserted.meta?.changes) {
          await notify(db, order.user_id, {
            title: 'Payment failed',
            message: 'The payment attempt failed. You can retry the order.',
            type: 'payment',
            link: '/subscriptionx'
          });
        }
      }
      return json({ success: true, handled: event });
    }

    if (['refund.created', 'refund.processed'].includes(event)) {
      const order = await first(db,'SELECT * FROM sub_orders WHERE razorpay_payment_id=?',entity.payment_id || '');
      if (!order || !entity.id || !Number.isSafeInteger(entity.amount) || entity.amount<=0 ||
          entity.amount>toPaise(order.amount) || (entity.currency && entity.currency!==order.currency))
        return json({success:true,ignored:'unmatched_refund'});
      const status = event==='refund.processed' ? 'processed' : entity.status || 'pending';
      await run(db,`INSERT INTO sub_refunds (id,payment_id,order_id,user_id,amount,status,razorpay_refund_id,created_at)
        SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM sub_refunds WHERE razorpay_refund_id=?)`,
        'gateway:'+entity.id,entity.payment_id,order.id,order.user_id,entity.amount/100,status,entity.id,now,entity.id);
      if (status==='processed') {
        await run(db,"UPDATE sub_refunds SET status='processed' WHERE razorpay_refund_id=?",entity.id);
        const total=await first(db,`SELECT SUM(paise) AS amount FROM
          (SELECT MAX(ROUND(amount*100)) AS paise FROM sub_refunds WHERE order_id=? AND status='processed'
           GROUP BY COALESCE(razorpay_refund_id,id))`,order.id);
        const full=total.amount>=toPaise(order.amount);
        if (full) {
          await revokeOrderCapabilities(db,{order_id:order.id},now);
          await run(db,"UPDATE sub_subscriptions SET status='refunded',updated_at=? WHERE order_id=?",now,order.id);
        }
        await run(db,"UPDATE sub_orders SET status=?,updated_at=? WHERE id=? AND status IN ('paid','partially_refunded')",
          full?'refunded':'partially_refunded',now,order.id);
      }
      return json({ success: true, handled: event });
    }

    return json({ success: true, ignored: event || 'unknown_event' });
  } catch (error) {
    console.error('Webhook handling error:', error);
    return json({ error: 'Webhook processing failed' }, 500);
  }
}

function orderValidity(order,snapshot,purchaseGrant,activityExpiry) {
  const terms=snapshot.product||{};
  const purchasedAt=Number(order.paid_at||order.updated_at||order.created_at)||null;
  const duration=Number(terms.validity_duration)||null;
  const unit=terms.validity_unit||null;
  const lifetime=order.item_type==='individual'&&snapshot.productType!=='benefit'||
    (order.item_type==='plan'&&purchaseGrant?bool(purchaseGrant.is_lifetime):bool(terms.is_lifetime));
  if(lifetime)return {lifetime:true};
  let expiresAt=Number(activityExpiry||purchaseGrant?.expires_at)||null;
  if(!expiresAt&&purchasedAt&&duration&&unit){
    try{expiresAt=expiryFrom(duration,unit,purchasedAt);}catch{/* Older purchases may lack term data. */}
  }
  return {lifetime:false,purchasedAt,duration,unit,expiresAt};
}

async function handleRequest(request, env) {
  const db = env.DB;
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || '';
  const method = request.method;

  // Razorpay webhooks are authenticated by their own HMAC signature, not by
  // the internal gateway secret (Razorpay cannot send our Bearer token).
  if (action === 'razorpay_webhook') return handleWebhook(request, env, db);

  if (env.REQUIRE_SUBSCRIPTION_GATEWAY === 'true' && !env.SUBSCRIPTION_GATEWAY_SECRET) {
    return json({error:'Subscription gateway is unavailable'}, 503);
  }
  if (!verifyGateway(request, env)) return json({ error: 'Unauthorized gateway' }, 401);
  if (['request_file_access','request_exam_access','submit_feedback','record_explanation_review','admin_file_access_requests','admin_inbox','admin_inbox_count','admin_inbox_read',
    'saved_collections','save_collection','collection_quote','cart_quote'].includes(action) && !env.SUBSCRIPTION_GATEWAY_SECRET)
    return json({error:'File request gateway unavailable'}, 503);

  let body = {};
  if (['POST', 'PUT', 'PATCH'].includes(method)) {
    body = await request.json().catch(() => null);
    if (body === null) return json({ error: 'Invalid JSON body' }, 400);
  }

  const { userId, adminId } = actorIds(request, env, body, url);

  try {
    if (action === 'internal_activity_excluded') {
      if (method !== 'GET' || !env.SUBSCRIPTION_GATEWAY_SECRET || !userId) return json({ error: 'Forbidden' }, 403);
      return json({ excluded: await isActivityExcluded(db, userId) });
    }
    if (action==='internal_algorithm_verified_activity') {
      if (method!=='POST' || !env.SUBSCRIPTION_GATEWAY_SECRET || !userId) return json({error:'Forbidden'},403);
      const ids=Array.isArray(body.ids)?[...new Set(body.ids.filter(id=>typeof id==='string'&&id.length>0&&id.length<=160))].slice(0,40):[];
      const event={file:'file_purchased',mock:'mock_result_verified',quiz:'quiz_result_verified'}[body.type];
      if (!['file','mock','quiz'].includes(body.type)||!/^[a-f0-9]{64}$/.test(body.receipt || '')||!ids.length) return json({error:'Invalid receipt'},400);
      const metadata=JSON.stringify({
        score:Number.isFinite(body.score?.score)?body.score.score:undefined,
        max_marks:Number.isFinite(body.score?.maxMarks)?body.score.maxMarks:undefined
      });
      await db.batch(ids.map(id=>db.prepare(`INSERT INTO sub_activity_events
        (id,event_type,user_id,resource_type,resource_id,resource_name,metadata,module,source,status,timestamp,event_key)
        VALUES (?,?,?,?,?,?,?,'algorithmx','server','success',?,?)
        ON CONFLICT(event_key) DO NOTHING`).bind(newId('evt_'),event,userId,body.type,id,
          typeof body.title==='string'?body.title.slice(0,300):null,metadata,Date.now(),
          'ax_verified_'+hashKey(JSON.stringify([userId,body.type,body.receipt,id])))));
      return json({success:true});
    }
    if (/^(admin_)?algorithm_/.test(action)) {
      return await algorithmAction({db,env,action,method,userId,adminId,query:url.searchParams,body,json,examCatalogItems});
    }
    // ------------------------------------------------------------------
    // Public catalog / storefront
    // ------------------------------------------------------------------
    if (method === 'GET' && action === 'public_settings') {
      const settings = await loadSettings(db);
      return json({
        success: true,
        settings: {
          storefront_enabled: settings.storefront_enabled !== 'false',
          support_email: settings.support_email || 'support@onlibry.in',
          currency: settings.currency || 'INR'
        }
      });
    }

    if ((action === 'request_file_access' || action === 'request_exam_access') && method === 'POST') {
      const uid = requireUser(userId);
      const kind = action === 'request_file_access' ? 'file' : body.resourceType;
      const resourceId = action === 'request_file_access' ? body.fileId : body.resourceId;
      if (!['file','mock','quiz'].includes(kind) || typeof resourceId !== 'string' || !resourceId || resourceId.length > 255)
        throw new RequestError('Invalid access request', 400);
      let title = body.fileName;
      if (kind !== 'file') {
        const row = await first(db, 'SELECT name,free_mark FROM sub_content_prices WHERE content_type=? AND content_id=?', kind, resourceId);
        if (row?.free_mark === 0) title = row.name;
        else if (row?.free_mark === 1) throw new RequestError('This test is already free to access', 409);
        else {
          const exam = (await examCatalogItems(env, kind)).find(item => item.id === resourceId && item.free === false);
          if (!exam) throw new RequestError('Paid test not found', 404);
          title = exam.title || exam.slug;
        }
      }
      if (typeof title !== 'string' || !title.trim()) throw new RequestError('Content title is unavailable', 400);
      const identity = trustedIdentity(request, env, null);
      const created = nowMs();
      const result = await run(db, `INSERT INTO sub_admin_inbox
        (kind, actor_key, user_id, resource_id, title, requester_name, requester_email, created_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?
        WHERE (SELECT COUNT(*) FROM sub_admin_inbox WHERE actor_key=? AND kind!='feedback' AND created_at>=?) < 10
        ON CONFLICT(actor_key,kind,resource_id) DO NOTHING`,
        kind, uid, uid, resourceId, title.trim().slice(0,240), identity.name, identity.email, created, uid, created - 86400000);
      if (Number(result.meta.changes) > 0) return json({success:true}, 201);
      if (await first(db, 'SELECT id FROM sub_admin_inbox WHERE actor_key=? AND kind=? AND resource_id=?', uid, kind, resourceId))
        return json({success:true, alreadyRequested:true});
      throw new RequestError('You can send up to 10 access requests per day. Please try again tomorrow.', 429);
    }

    if (action === 'record_explanation_review' && method === 'POST') {
      const uid = requireUser(userId);
      const {examKind, examId, examName, questionId, questionNumber} = body;
      if (!['mock','quiz'].includes(examKind) || typeof examId!=='string' || !examId.trim() || examId.length>240 ||
          typeof questionId!=='string' || !questionId.trim() || questionId.length>180 ||
          typeof examName!=='string' || !examName.trim() ||
          !Number.isSafeInteger(questionNumber) || questionNumber<1)
        throw new RequestError('Invalid explanation review',400);
      const identity = trustedIdentity(request,env,null);
      let name=identity.name;
      try{
        const encodedName=request.headers.get('X-User-Name-Encoded');
        if(encodedName)name=decodeURIComponent(encodedName).slice(0,120);
      }catch{/* Ignore an invalid identity header. */}
      const title = examName.trim().slice(0,240);
      const submissionKey = 'explanation:' + hashKey(JSON.stringify([uid,examKind,examId,questionId,questionNumber]));
      await run(db, `INSERT INTO sub_admin_inbox
        (kind,actor_key,user_id,resource_id,title,requester_name,message,feedback_type,submission_key,created_at)
        VALUES ('feedback',?,?,NULL,?,?,?,'explanation_review',?,?)
        ON CONFLICT(submission_key) DO NOTHING`,
        uid,uid,title,name,JSON.stringify({examKind,examId,questionNumber}),submissionKey,nowMs());
      return json({success:true});
    }

    if (action === 'submit_feedback' && method === 'POST') {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const email = typeof body.email === 'string' ? body.email.trim() : '';
      const feedback = typeof body.feedback === 'string' ? body.feedback.trim() : '';
      const { rating, userType, feedbackType, submissionId, guestKey } = body;
      if (!name || name.length > 120 || email.length > 200 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
          !feedback || feedback.length > 4000 || !Number.isInteger(rating) || rating < 1 || rating > 5 ||
          !['student','teacher','visitor'].includes(userType) || !['suggestion','issue','praise','general'].includes(feedbackType) ||
          typeof submissionId !== 'string' || !/^[a-f0-9-]{36}$/i.test(submissionId))
        throw new RequestError('Please check the feedback form and try again.', 400);
      if (!userId && (typeof guestKey !== 'string' || !/^[a-f0-9]{64}$/.test(guestKey)))
        throw new RequestError('Feedback gateway is unavailable', 503);
      const actor = userId || 'guest:' + guestKey;
      const submissionKey = actor + ':' + submissionId;
      const created = nowMs();
      const result = await run(db, `INSERT INTO sub_admin_inbox
        (kind, actor_key, user_id, title, requester_name, requester_email, message, rating, user_type, feedback_type, submission_key, created_at)
        SELECT 'feedback', ?, ?, 'Website feedback', ?, ?, ?, ?, ?, ?, ?, ?
        WHERE (SELECT COUNT(*) FROM sub_admin_inbox WHERE actor_key=? AND kind='feedback' AND created_at>=?) < 5
        ON CONFLICT(submission_key) DO NOTHING`,
        actor, userId, name, email || null, feedback, rating, userType, feedbackType,
        submissionKey, created, actor, created - 3600000);
      if (Number(result.meta.changes) > 0) return json({success:true}, 201);
      if (await first(db, 'SELECT id FROM sub_admin_inbox WHERE submission_key=?', submissionKey))
        return json({success:true, alreadySubmitted:true});
      throw new RequestError('Too many feedback submissions. Please try again later.', 429);
    }

    const verificationPlan = userId && userId===env.VERIFICATION_USER_UID
      ? env.VERIFICATION_PLAN_ID || ''
      : '';

    if (method === 'GET' && action === 'plans') {
      const plans = await all(
        db,
        `SELECT p.*,
          (SELECT json_group_array(json_object('id', pkg.id, 'name', pkg.name, 'inclusion_mode', pkg.inclusion_mode,
            'book_permissions',pkg.book_permissions))
           FROM sub_packages pkg JOIN sub_plan_packages pp ON pp.package_id = pkg.id
           WHERE pp.plan_id = p.id) AS packages
         FROM sub_plans p
         WHERE p.status='active' AND ((p.visibility='public' AND p.id<>?) OR p.id=?)
         ORDER BY p.display_order ASC, p.selling_price ASC`,
        env.VERIFICATION_PLAN_ID || '',verificationPlan
      );
      const now = nowMs();
      return json({
        success: true,
        plans: plans
          .filter((plan) => {
            if (!booksCheckoutReady(env) && parseJson(plan.packages, []).some(pkg => pkg.book_permissions != null)) return false;
            const start = plan.start_date ? Date.parse(plan.start_date) : null;
            const end = plan.end_date ? Date.parse(plan.end_date) : null;
            return (!start || Number.isNaN(start) || now >= start) && (!end || Number.isNaN(end) || now <= end);
          })
          .map((plan) => ({
            ...plan,
            included_benefits: arrayFrom(plan.included_benefits),
            excluded_benefits: arrayFrom(plan.excluded_benefits),
            packages: parseJson(plan.packages, []),
            is_lifetime: bool(plan.is_lifetime),
            is_featured: bool(plan.is_featured)
          }))
      });
    }

    if (method === 'GET' && action === 'benefits') {
      const settings = await loadSettings(db);
      if (String(settings.benefits_enabled || 'true') === 'false') {
        return json({ success: true, benefits: [] });
      }
      const benefits = await all(db, `SELECT * FROM sub_benefits
        WHERE status='active' AND visibility='public' ORDER BY display_order ASC, price ASC`);
      return json({
        success: true,
        benefits: benefits.filter(benefit => !bookBenefitPermissions[benefit.benefit_type] || booksCheckoutReady(env)).map((benefit) => ({
          ...benefit,
          scope: arrayFrom(benefit.scope),
          is_lifetime: bool(benefit.is_lifetime)
        }))
      });
    }

    if (method === 'GET' && action === 'packages') {
      const packages = await all(
        db,
        `SELECT * FROM sub_packages WHERE status='active' AND visibility='public'
         ORDER BY is_featured DESC, display_order ASC`
      );
      return json({
        success: true,
        packages: packages.filter(pkg => pkg.book_permissions == null || booksCheckoutReady(env)).map((pkg) => ({
          ...pkg,
          included_content: arrayFrom(pkg.included_content),
          excluded_content: arrayFrom(pkg.excluded_content),
          conditions: arrayFrom(pkg.conditions),
          condition_operator: pkg.condition_operator || 'AND',
          is_lifetime: bool(pkg.is_lifetime),
          is_featured: bool(pkg.is_featured),
          ad_free_benefits: bool(pkg.ad_free_benefits),
          download_permissions: bool(pkg.download_permissions),
          explanation_benefits: bool(pkg.explanation_benefits)
        }))
      });
    }

    if (method === 'POST' && action === 'validate_coupon') {
      const itemType = body.itemType === 'package' ? 'package' : 'plan';
      const itemTable = itemType === 'package' ? 'sub_packages' : 'sub_plans';
      const item = await first(db, `SELECT * FROM ${itemTable} WHERE id=? AND status='active'`, String(body.itemId || ''));
      if (!item) throw new RequestError('Item not found', 404);
      const result = await validateCoupon(db, {
        code: body.code,
        itemType,
        itemId: item.id,
        price: item.selling_price,
        userId
      });
      return json({
        success: true,
        coupon: {
          valid: result.valid,
          reason: result.reason,
          discount: result.discount,
          code: String(body.code || '').trim().toUpperCase(),
          finalAmount: round2(Math.max(0, Number(item.selling_price || 0) - result.discount))
        }
      });
    }

    if (body.lookupCatalog === true && ['evaluate_access','unlock_options'].includes(action)) {
      const type = normalizeResourceType(body.resourceType);
      const row = await first(db, 'SELECT name,category,subject,free_mark,scope_metadata FROM sub_content_prices WHERE content_type=? AND content_id=?',
        type, String(body.resourceId || ''));
      // The published exam configuration is authoritative for mock/quiz
      // free/paid status. A stale cached row must never decide whether a paid
      // exam is free (or the reverse) after an admin change.
      const freeMark = await authoritativeExamFree(env, type, body.resourceId, row?.free_mark ?? null);
      Object.assign(body,parseJson(row?.scope_metadata,{}),{category:row?.category,subject:row?.subject,title:row?.name,isFreeResource:freeMark===1});
    }
    if (method === 'POST' && action === 'evaluate_access_batch') {
      const uid = requireUser(userId);
      const type = normalizeResourceType(body.resourceType);
      if (!['mock', 'quiz'].includes(type)) {
        throw new RequestError('Batch evaluation is only supported for mock and quiz', 400);
      }
      const ids = Array.isArray(body.resourceIds)
        ? [...new Set(body.resourceIds.filter(id => typeof id === 'string' && id.trim() && id.length <= 160))].slice(0, 100)
        : [];
      if (!ids.length) return json({ success: true, decisions: {} });
      const rows = await all(
        db,
        'SELECT content_id,name,category,subject,free_mark,scope_metadata FROM sub_content_prices WHERE content_type=? AND content_id IN (SELECT value FROM json_each(?))',
        type,
        JSON.stringify(ids)
      );
      const byId = new Map(rows.map(row => [String(row.content_id), row]));
      const freeMarks = await Promise.all(ids.map(id => authoritativeExamFree(env, type, id, byId.get(id)?.free_mark ?? null)));
      const items = ids.map((id, idx) => {
        const row = byId.get(id);
        return {
          ...parseJson(row?.scope_metadata, {}),
          category: row?.category,
          subject: row?.subject,
          title: row?.name,
          isFreeResource: freeMarks[idx] === 1,
          resourceId: id,
        };
      });
      const decisions = await evaluateAccessBatch(db, {
        userId: uid,
        resourceType: type,
        items,
        generation: commercialGeneration(env),
      });
      return json({ success: true, decisions });
    }

    if (method === 'POST' && action === 'evaluate_access') {
      if (normalizeResourceType(body.resourceType) === 'book' &&
          (env.BOOKS_ENGINE_ENABLED !== 'true' || !env.SUBSCRIPTION_GATEWAY_SECRET)) {
        throw new RequestError('Onlibry Books access is unavailable', 503);
      }
      const decision = await evaluateAccess(db, {
        ...body,
        userId: request.headers.get('X-User-Id'),
        generation: commercialGeneration(env)
      });
      if (normalizeResourceType(body.resourceType) === 'book') {
        decision.checkoutAvailable = Boolean(decision.pricePaise) && booksCheckoutReady(env) &&
          env.COMMERCIAL_CHECKOUT_PAUSED !== 'true' && (await loadSettings(db)).individual_sales_enabled !== 'false';
      }
      return json({ success: true, decision });
    }

    if (method === 'GET' && action === 'explanation_status') {
      const uid = requireUser(userId);
      const state = await explanationState(db, uid,
        url.searchParams.get('kind'),
        url.searchParams.get('paperId') || url.searchParams.get('resourceId'),
        url.searchParams.get('questionId') || '',
        commercialGeneration(env));
      return json({ success: true, ...state });
    }

    if (method === 'POST' && action === 'consume_explanation') {
      const uid = requireUser(userId);
      const state = await consumeExplanationAllowance(db, uid,
        String(body.kind || ''), String(body.paperId || body.resourceId || ''), String(body.questionId || ''),
        commercialGeneration(env));
      return json({ success: true, ...state });
    }

    if (method === 'POST' && action === 'unlock_options') {
      const options = await unlockOptions(db, env, {
        userId: userId || null,
        resourceType: body.resourceType,
        resourceId: body.resourceId,
        action: body.action || 'access',
        category: body.category,
        subject: body.subject,
        subcategory:body.subcategory, folderId: body.folderId,
        questionId: body.questionId, folders: body.folders, tags: body.tags, year: body.year, title: body.title,
        isFreeResource: body.isFreeResource === true
      });
      return json({ success: true, ...options });
    }

    if (method === 'GET' && action === 'recommendations') {
      const recs = await generateRecommendations(db, { userId });
      return json({ success: true, recommendations: recs });
    }

    if (method === 'GET' && action === 'public_top_current_affairs') {
      const rawLimit = Number(url.searchParams.get('limit') || 20);
      const limit = Math.max(1, Math.min(200, Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : 20));
      const rows = await currentAffairsTopViewed(db, limit);
      const response = json({
        success: true,
        canonical: true,
        boundary: 'Canonical qualified views recorded after current-affairs canonical tables are deployed. Legacy raw current_affairs_view events are kept separately.',
        ids: rows.map(r => r.id),
        items: rows
      });
      response.headers.set('Cache-Control', 'public, max-age=45');
      return response;
    }

    // ------------------------------------------------------------------
    // LoggerX
    // ------------------------------------------------------------------
    if (method === 'POST' && action === 'log_event') {
      const rawList = Array.isArray(body) ? body : [body];
      const rawEvents = rawList.slice(0, 50);
      let ingested = 0;
      let skipped = Math.max(0, rawList.length - rawEvents.length);
      const now = nowMs();
      const settings = await loadSettings(db);
      const rateLimit = Math.max(30, Number(settings.logger_rate_limit_per_minute || 300));
      const identity = trustedIdentity(request, env, null);
      const requestHeaders = (name) => request.headers.get(name) || '';

      if (userId) {
        const recent = await first(
          db,
          'SELECT COUNT(*) AS count FROM sub_activity_events WHERE user_id=? AND timestamp>=?',
          userId, now - 60000
        );
        if (Number(recent?.count || 0) >= rateLimit) {
          return json({ success: false, error: 'LoggerX rate limit reached. Please slow down.' }, 429);
        }
      } else {
        // Anonymous ingestion is metered per browser session (and IP for
        // session-less traffic) so a guest cannot flood activity storage.
        const anonymousLimit = Math.max(20, Math.min(120, rateLimit));
        const sessions = [...new Set(rawEvents
          .map((ev) => ev && typeof ev === 'object' && typeof ev.session_id === 'string' ? ev.session_id.trim() : '')
          .filter((value) => value && value.length <= 120))];
        if (sessions.length) {
          const counts = await all(
            db,
            `SELECT session_id, COUNT(*) AS count FROM sub_activity_events
             WHERE user_id IS NULL AND session_id IN (SELECT value FROM json_each(?)) AND timestamp>=?
             GROUP BY session_id`,
            JSON.stringify(sessions), now - 60000
          );
          if (counts.some((row) => Number(row.count || 0) >= anonymousLimit)) {
            return json({ success: false, error: 'LoggerX rate limit reached. Please slow down.' }, 429);
          }
        }
        const ip = String(request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'local').split(',')[0].trim().slice(0, 80);
        const bucketKey = 'anon:' + ip;
        const bucket = anonymousRateBuckets.get(bucketKey);
        if (!bucket || now - bucket.startedAt >= 60000) anonymousRateBuckets.set(bucketKey, { startedAt: now, count: rawEvents.length });
        else {
          if (bucket.count + rawEvents.length > anonymousLimit) {
            return json({ success: false, error: 'LoggerX rate limit reached. Please slow down.' }, 429);
          }
          bucket.count += rawEvents.length;
        }
      }

      const existingProfile = userId
        ? await first(db, 'SELECT name, email, display_name, registered_at, first_seen_at, total_sessions FROM sub_customer_profiles WHERE user_id=?', userId)
        : null;
      const snapshotName = identity.name || existingProfile?.display_name || existingProfile?.name || null;
      const snapshotEmail = identity.email || existingProfile?.email || null;

      for (let index = 0; index < rawEvents.length; index += 1) {
        const raw = rawEvents[index];
        const validated = validateLoggerEvent(raw, now);
        if (!validated) { skipped += 1; continue; }
        const eventType = validated.eventType;
        const module = validated.module;
        const eventUserId = userId || (env.SUBSCRIPTION_GATEWAY_SECRET ? null : (typeof raw?.user_id === 'string' ? raw.user_id.slice(0, 128) : null));
        const eventKey = validated.eventId || null;
        const sourceEvent = {
          ...validated,
          event_type: eventType,
          event_id: validated.eventId,
          event_key: validated.eventId,
          schema_version: validated.schemaVersion,
          module,
          resource_type: validated.resourceType,
          resource_id: validated.resourceId,
          resource_name: validated.resourceName,
          category: validated.category,
          session_id: validated.sessionId,
          status: validated.status,
          metadata: validated.metadata
        };

        // Canonical analytics are validated and deduplicated before any
        // activity row is written. Duration checkpoints update the existing
        // canonical view only and never create extra activity rows.
        let canonicalBlog = null;
        let canonicalCurrentAffairs = null;
        if (eventType === 'blog_view') {
          canonicalBlog = await validateBlogView(sourceEvent, { now, userId: eventUserId, headers: requestHeaders });
          if (!canonicalBlog) { skipped += 1; continue; }
          const claimed = await claimBlogViewReceipt(db, canonicalBlog, now);
          if (!claimed) { skipped += 1; continue; }
        } else if (eventType === 'blog_view_duration') {
          const applied = await applyBlogDuration(db, sourceEvent, { now, userId: eventUserId, headers: requestHeaders });
          if (applied) ingested += 1; else skipped += 1;
          continue;
        } else if (eventType === 'current_affairs_view') {
          canonicalCurrentAffairs = await validateCurrentAffairsView(sourceEvent, { now, userId: eventUserId, headers: requestHeaders });
          if (!canonicalCurrentAffairs) { skipped += 1; continue; }
          const claimed = await claimCurrentAffairsViewReceipt(db, canonicalCurrentAffairs, now);
          if (!claimed) { skipped += 1; continue; }
        } else if (eventType === 'current_affairs_view_duration') {
          const applied = await applyCurrentAffairsDuration(db, sourceEvent, { now, userId: eventUserId, headers: requestHeaders });
          if (applied) ingested += 1; else skipped += 1;
          continue;
        }

        const id = newId('evt_', 18);
        const reading = validated.schemaVersion === readingSchema;
        const rawMetadata = reading ? readingEvent(sourceEvent, now) : validated.metadata;
        const metadata = canonicalBlog ? {
          post_id: canonicalBlog.postId,
          slug: canonicalBlog.slug,
          title: canonicalBlog.title,
          page_path: canonicalBlog.pagePath,
          qualified: true,
          visibility_state: 'visible',
          confirmed: canonicalBlog.confirmed === 1
        } : canonicalCurrentAffairs ? {
          article_id: canonicalCurrentAffairs.articleId,
          slug: canonicalCurrentAffairs.slug,
          title: canonicalCurrentAffairs.title,
          page_path: canonicalCurrentAffairs.pagePath,
          qualified: true,
          visibility_state: 'visible',
          confirmed: canonicalCurrentAffairs.confirmed === 1
        } : rawMetadata;
        if (!metadata) { skipped += 1; continue; }
        const eventName = identity.name || (env.SUBSCRIPTION_GATEWAY_SECRET ? snapshotName : (typeof raw?.user_name === 'string' ? raw.user_name.slice(0, 120) : snapshotName));
        const eventEmail = identity.email || (env.SUBSCRIPTION_GATEWAY_SECRET ? snapshotEmail : (typeof raw?.user_email === 'string' ? raw.user_email.slice(0, 200) : snapshotEmail));

        const result = await (reading ? first : run)(
          db,
          `INSERT INTO sub_activity_events
           (id, event_type, schema_version, user_id, user_name, user_email, session_id,
            resource_type, resource_id, resource_name, category, module, source, status, metadata,
            timestamp, event_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ${reading ? updateReadingEvent : 'ON CONFLICT(event_key) DO NOTHING'}`,
          id, eventType, validated.schemaVersion,
          eventUserId,
          eventName ? String(eventName).slice(0, 120) : null,
          eventEmail ? String(eventEmail).slice(0, 200) : null,
          validated.sessionId,
          validated.resourceType,
          validated.resourceId,
          validated.resourceName,
          validated.category,
          module, 'web', cleanStatus(validated.status),
          JSON.stringify(metadata),
          (canonicalBlog || canonicalCurrentAffairs) ? now : (reading ? metadata.opened_at_ms : validated.timestamp), eventKey
        );

        const insertedActivity = reading ? Boolean(result?.id) : Number(result?.meta?.changes || 0) > 0;
        if (canonicalBlog || canonicalCurrentAffairs) {
          const recordedCanonical = canonicalBlog
            ? await recordBlogView(db, canonicalBlog, now)
            : await recordCurrentAffairsView(db, canonicalCurrentAffairs, now);
          if (insertedActivity || recordedCanonical) ingested += 1;
          else skipped += 1;
        } else if (insertedActivity) {
          ingested += 1;
        } else {
          skipped += 1;
        }
        if (insertedActivity) {
          if (eventUserId && (!reading || result.id === id)) {
            const isRegistration = eventType === 'registration';
            const isSession = eventType === 'session_started';
            await run(
              db,
              `INSERT INTO sub_customer_profiles
                 (user_id, email, name, display_name, registered_at, first_seen_at,
                  last_active_at, total_sessions, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(user_id) DO UPDATE SET
                 email=COALESCE(excluded.email, sub_customer_profiles.email),
                 name=COALESCE(excluded.name, sub_customer_profiles.name),
                 display_name=COALESCE(excluded.display_name, sub_customer_profiles.display_name),
                 registered_at=COALESCE(sub_customer_profiles.registered_at, excluded.registered_at),
                 first_seen_at=COALESCE(sub_customer_profiles.first_seen_at, excluded.first_seen_at),
                 last_active_at=excluded.last_active_at,
                 total_sessions=COALESCE(sub_customer_profiles.total_sessions, 0) + ?,
                 updated_at=excluded.updated_at`,
              eventUserId,
              eventEmail ? String(eventEmail).slice(0, 200) : null,
              eventName ? String(eventName).slice(0, 120) : null,
              eventName ? String(eventName).slice(0, 120) : null,
              isRegistration ? now : (existingProfile?.registered_at || null),
              existingProfile?.first_seen_at || now,
              now,
              (existingProfile?.total_sessions || 0) + (isSession ? 1 : 0),
              now,
              isSession ? 1 : 0
            );
            if (isRegistration && !existingProfile?.registered_at) {
              await run(db, 'UPDATE sub_customer_profiles SET registered_at=? WHERE user_id=? AND registered_at IS NULL', now, eventUserId);
            }
          }
        }
      }

      return json({ success: true, ingested, skipped });
    }

    // The browser sends the authoritative current saved-file snapshot (Firestore
    // list or the main D1 saved table). This is display state for CRM, never a
    // source of entitlement or purchase truth.
    if (action === 'sync_saved_files' && method === 'POST') {
      const uid = requireUser(userId);
      const files = Array.isArray(body.files) ? body.files.slice(0, 500) : [];
      const now = nowMs();
      const keep = new Set();
      for (const file of files) {
        const fileId = String(file?.file_id || file?.id || '').trim();
        if (!fileId) continue;
        keep.add(fileId);
        await upsertSavedFileState(db, {
          userId: uid,
          fileId,
          fileName: file?.file_name || file?.name || null,
          category: file?.category || null,
          isSaved: true,
          savedAt: Number(file?.saved_at) || null,
          timestamp: now
        });
      }
      const rows = await all(db, 'SELECT file_id FROM sub_customer_saved_files WHERE user_id=? AND is_saved=1', uid);
      for (const row of rows) {
        if (!keep.has(row.file_id)) {
          await upsertSavedFileState(db, { userId: uid, fileId: row.file_id, isSaved: false, timestamp: now });
        }
      }
      return json({ success: true, synced: keep.size });
    }

    if (action === 'sync_saved_file' && method === 'POST') {
      const uid = requireUser(userId);
      const fileId = String(body.fileId || body.file_id || '').trim();
      if (!fileId) throw new RequestError('fileId is required');
      const isSaved = body.isSaved !== false && body.is_saved !== false;
      await upsertSavedFileState(db, {
        userId: uid,
        fileId,
        fileName: body.fileName || body.file_name || null,
        category: body.category || null,
        isSaved,
        savedAt: Number(body.savedAt) || null
      });
      return json({ success: true, isSaved });
    }

    // ------------------------------------------------------------------
    // Customer endpoints
    // ------------------------------------------------------------------
    if (action === 'cart_quote' && method === 'POST') {
      const uid = requireUser(userId);

      return json({
        success: true,
        ...await cartQuote(db, env, uid, body)
      });
    }

    if (action === 'collection_quote' && method === 'POST') {
      return json({success:true,...await collectionQuote(db,env,userId,String(body.slug || ''),body,true)});
    }
    if (action === 'admin_collection_activity' && method === 'GET') {
      requireAdmin(adminId);
      const rows = await all(db,`SELECT resource_id AS id,event_type AS event,COUNT(*) AS events,
        COUNT(DISTINCT CASE WHEN user_id IS NOT NULL THEN user_id ELSE session_id END) AS visitors
        FROM sub_activity_events WHERE resource_type='collection' AND timestamp>=?
        GROUP BY resource_id,event_type ORDER BY events DESC LIMIT 100`,nowMs()-30*86400000);
      return json({success:true,rows});
    }
    if (action === 'saved_collections' && method === 'GET') {
      const uid = requireUser(userId);
      const id = url.searchParams.get('id');
      if (id) return json({success:true,saved:Boolean(await first(db,
        'SELECT 1 FROM sub_saved_collections WHERE user_id=? AND collection_id=?',uid,id))});
      const offset = Math.max(0,Math.min(1000,int(url.searchParams.get('offset'))));
      const rows = await all(db,`SELECT collection_id AS id,slug FROM sub_saved_collections
        WHERE user_id=? ORDER BY saved_at DESC,collection_id LIMIT 25 OFFSET ?`,uid,offset);
      return json({success:true,collections:rows.slice(0,24),next:rows.length>24});
    }
    if (action === 'save_collection' && method === 'POST') {
      const uid = requireUser(userId);
      const id = String(body.id || '');
      const slug = String(body.slug || '');
      if (!/^[a-z0-9-]{1,80}$/.test(id) || !/^[a-z0-9-]{1,120}$/.test(slug) || typeof body.saved !== 'boolean') {
        throw new RequestError('Invalid saved collection');
      }
      let result;
      if (body.saved) {
        const base = env.CATALOG_API_URL || 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
        const request = new Request(new URL('/api/collections?ids='+id,base), {signal:AbortSignal.timeout(10000)});
        const response = await (env.CATALOG_SERVICE ? env.CATALOG_SERVICE.fetch(request) : fetch(request));
        if (!response.ok) throw new RequestError('Collection service unavailable',502);
        const catalog = await response.json();
        const row = catalog.collections?.find(collection => collection.id === id && collection.slug === slug);
        if (!row) throw new RequestError('Collection is unavailable',404);
        result = await run(db,`INSERT INTO sub_saved_collections (user_id,collection_id,slug,saved_at)
          SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM sub_saved_collections WHERE user_id=?)<1000
          ON CONFLICT(user_id,collection_id) DO NOTHING`,uid,id,slug,nowMs(),uid);
      } else {
        result = await run(db,'DELETE FROM sub_saved_collections WHERE user_id=? AND collection_id=?',uid,id);
      }
      if (result.meta?.changes) await recordEvent(db,{userId:uid,eventType:body.saved?'collection_saved':'collection_unsaved',
        module:'files',resourceType:'collection',resourceId:id});
      if (body.saved && !result.meta?.changes && !await first(db,
        'SELECT 1 FROM sub_saved_collections WHERE user_id=? AND collection_id=?',uid,id)) {
        throw new RequestError('Saved collection limit reached',409);
      }
      return json({success:true,saved:body.saved});
    }

    if (action === 'create_order' && method === 'POST') {
      const uid = requireUser(userId);
      if (env.COMMERCIAL_CHECKOUT_PAUSED === 'true') {
        throw new RequestError('Checkout is temporarily unavailable', 503);
      }
      const generation = commercialGeneration(env);
      const requestedType = String(body.itemType || 'plan');
      const productType = requestedType === 'benefit' ? 'benefit'
        : ['individual','collection','cart'].includes(requestedType) ? requestedType : null;
      const itemType = productType ? 'individual' : requestedType === 'package' ? 'package' : 'plan';
      let item = null;
      let itemId = String(body.itemId || '');
      if (productType === 'cart') {
        if (!env.SUBSCRIPTION_GATEWAY_SECRET) {
          throw new RequestError(
            'Cart checkout is not configured', 503
          );
        }

        const quote = await cartQuote(
          db, env, uid, body
        );

        if (!quote.available) {
          throw new RequestError(
            'Cart checkout is unavailable. Review your Cart.',
            409
          );
        }

        if (!quote.amountPaise ||
            body.quoteKey !== quote.quoteKey) {
          throw new RequestError(
            'Cart price or access changed. Refresh the quote.',
            409
          );
        }

        itemId = 'cart:' + quote.quoteKey;

        item = {
          name: 'Shopping Cart (' +
                quote.payableCount +
                ' items)',
          selling_price: fromPaise(
            quote.amountPaise
          ),
          quoteKey: quote.quoteKey,
          items: quote.payable
        };

      } else if (productType === 'collection') {
        if (!env.SUBSCRIPTION_GATEWAY_SECRET) throw new RequestError('Collection checkout is not configured',503);
        const quote = await collectionQuote(db,env,uid,itemId,body);
        if (!quote.available) throw new RequestError('Collection checkout is temporarily unavailable',503);
        if (!quote.amountPaise || body.quoteKey !== quote.quoteKey) {
          throw new RequestError('Collection pricing or access changed. Review the updated quote.',409);
        }
        itemId = 'collection:' + quote.collectionId;
        item = { name:quote.name, selling_price:fromPaise(quote.amountPaise), quoteKey:quote.quoteKey, files:quote.items };
      } else if (productType === 'benefit') {
        const settings = await loadSettings(db);
        if (String(settings.benefits_enabled || 'true') === 'false') {
          throw new RequestError('Benefit purchases are currently unavailable', 404);
        }
        item = await first(db, `SELECT * FROM sub_benefits WHERE id=? AND status='active'`, itemId);
        if (!item || item.visibility !== 'public' || (bookBenefitPermissions[item.benefit_type] && !booksCheckoutReady(env))) {
          throw new RequestError('Item is not available', 404);
        }
      } else if (productType === 'individual') {
        item = await resolveIndividualProduct(db, env, String(body.resourceType || ''), String(body.itemId || ''));
        if (item.resourceType === 'book') {
          const owned = await first(db, `SELECT 1 FROM sub_entitlement_rules WHERE user_id=? AND generation=? AND status='active'
            AND source_type='individual' AND source_id=? AND starts_at<=? AND expires_at IS NULL`,
            uid, commercialGeneration(env), item.id, nowMs());
          if (owned) throw new RequestError('You already purchased this book', 409);
          if (env.COMMERCIAL_CHECKOUT_PAUSED !== 'true') {
            const pending = await first(db, `SELECT o.id,o.razorpay_order_id,o.amount,o.currency,o.snapshot
              FROM sub_purchase_reservations r JOIN sub_orders o ON o.id=r.order_id
              WHERE r.user_id=? AND r.resource_type='book' AND r.resource_id=? AND r.status='held'
                AND o.user_id=r.user_id AND o.item_id=? AND o.status='created' AND o.generation=?`,
              uid, item.resourceId, item.id, commercialGeneration(env));
            if (pending?.razorpay_order_id && !body.couponCode && toPaise(pending.amount) === toPaise(item.selling_price) &&
                parseJson(pending.snapshot, {}).product?.bookPermissions === item.bookPermissions) {
              return json({ success: true, order: { id: pending.id, razorpayOrderId: pending.razorpay_order_id,
                keyId: razorpayCredentials(env).keyId, amount: pending.amount, amountPaise: toPaise(pending.amount),
                currency: pending.currency, itemName: item.name, itemType, itemId: item.id } });
            }
          }
        }
        itemId = item.id;
      } else {
        const itemTable = itemType === 'package' ? 'sub_packages' : 'sub_plans';
        item = await first(db, `SELECT * FROM ${itemTable} WHERE id=? AND status='active'`, itemId);
      }
      const restrictedItem = itemType==='plan' && itemId===env.VERIFICATION_PLAN_ID;
      const restrictedCheckout = restrictedItem && verificationPlan===itemId && Boolean(verificationPlan);
      if (restrictedItem && !restrictedCheckout) throw new RequestError('Item is not available', 404);
      if (env.COMMERCIAL_CHECKOUT_PAUSED==='true' && !restrictedCheckout) {
        throw new RequestError('Checkout is temporarily unavailable', 503);
      }
      if (!item) throw new RequestError('Item is not available', 404);
      if (item.visibility === 'hidden' && !restrictedCheckout) throw new RequestError('Item is not available', 404);
      if (!item.is_lifetime && item.validity_duration !== undefined) {
        expiryFrom(item.validity_duration, item.validity_unit);
      }
      if (!isActiveWindow(item)) throw new RequestError('Item is not available', 404);

      if (!productType) await enforceProductBenefits(db, env, itemType, item);
      const price = round2(productType === 'benefit' ? item.price : item.selling_price);
      if (price < 0) throw new RequestError('Invalid price', 400);

      let discount = 0;
      let coupon = null;
      const couponCode = String(body.couponCode || '').trim().toUpperCase();
      if (couponCode && productType) throw new RequestError('Coupons do not apply to this purchase', 400);
      if (couponCode) {
        const validation = await validateCoupon(db, {
          code: couponCode, itemType, itemId, price, userId: uid
        });
        if (!validation.valid) throw new RequestError(validation.reason, 400);
        discount = validation.discount;
        coupon = validation.coupon;
      }

      const finalAmount = round2(Math.max(0, price - discount));
      let createdOrderRow = false;
      const orderId = restrictedCheckout ? 'subverify_'+hashKey(uid+'|'+itemId)
        : productType === 'collection'
          ? 'subcart_' + item.quoteKey.slice(0,32)
          : productType === 'cart'
            ? 'submix_' + item.quoteKey.slice(0,32)
            : newId('subord_', 18);
      const now = nowMs();
      const packages = itemType === 'plan' ? await all(db,
        "SELECT pkg.* FROM sub_packages pkg JOIN sub_plan_packages pp ON pp.package_id=pkg.id WHERE pp.plan_id=? AND pkg.status='active'", itemId) : [];
      const snapshot = {
        product: item, packages,
        ...(productType === 'benefit'
          ? { productType: 'benefit' }
          : productType === 'individual'
            ? { productType: 'individual', resourceType: item.resourceType, resourceId: item.resourceId }
            : productType === 'collection'
              ? { productType:'collection', files:item.files }
              : productType === 'cart'
                ? { productType:'cart', items:item.items }
                : {}),
        name: item.name,
        itemType,
        itemId,
        originalPrice: price,
        discountAmount: discount,
        finalAmount,
        couponCode: coupon?.code || null
      };

      if (restrictedCheckout && (price!==1 || finalAmount!==1 || couponCode)) {
        throw new RequestError('Verification requires a single full-price payment',409);
      }
      if (finalAmount === 0) {
        await run(
          db,
          `INSERT INTO sub_orders
           (id, user_id, item_type, item_id, amount, currency, discount_amount, coupon_code,
            status, snapshot, created_at, updated_at, generation)
           VALUES (?, ?, ?, ?, 0, 'INR', ?, ?, 'created', ?, ?, ?, ?)`,
          orderId, uid, itemType, itemId, discount, coupon?.code || null, JSON.stringify(snapshot), now, now, generation
        );
        const result = await fulfillOrder(db, env, {
          id: orderId, user_id: uid, item_type: itemType, item_id: itemId,
          amount: 0, discount_amount: discount, coupon_code: coupon?.code || null,
          snapshot: JSON.stringify(snapshot), status: 'created', generation
        }, { paymentId: 'free_' + orderId, method: 'free', paymentStatus: 'free' });
        await recordEvent(db, {
          userId: uid, eventType: 'checkout_started', module: 'commerce',
          resourceType: itemType, resourceId: itemId, resourceName: item.name,
          category: item.category || null, status: 'success',
          metadata: { order_id: orderId, item_type: itemType, item_id: itemId, amount: 0 }
        });
        await recordEvent(db, {
          userId: uid, eventType: 'order_created', module: 'commerce',
          resourceType: itemType, resourceId: itemId, resourceName: item.name,
          category: item.category || null, status: 'success',
          metadata: { order_id: orderId, item_type: itemType, item_id: itemId, amount: 0, free: true }
        });
        return json({ success: true, order: { id: orderId, amount: 0, free: true, ...result } });
      }

      if (finalAmount < 1) throw new RequestError('Order amount is too small', 400);

      if (restrictedCheckout) {
        if (price!==1 || finalAmount!==1 || couponCode || item.visibility!=='hidden' ||
            (env.VERIFICATION_PAYMENT_MODE!=='live') || !env.RAZORPAY_KEY_ID?.startsWith('rzp_live_') ||
            !env.RAZORPAY_WEBHOOK_SECRET) {
          throw new RequestError('Restricted verification checkout is not configured', 503);
        }
        const existing = await first(db,'SELECT * FROM sub_orders WHERE id=?',orderId);
        if (existing?.status==='paid') throw new RequestError('This verification order is already paid',409);
        if (existing?.razorpay_order_id) {
          return json({success:true,order:{id:orderId,razorpayOrderId:existing.razorpay_order_id,
            keyId:env.RAZORPAY_KEY_ID,amount:1,amountPaise:100,currency:'INR',itemName:item.name,itemType,itemId}});
        }
        if (body.reuseVerificationOrderOnly === true) {
          throw new RequestError('The existing verification order is unavailable', 409);
        }
        const reservation=await run(db,`INSERT INTO sub_orders
          (id,user_id,item_type,item_id,amount,currency,status,snapshot,created_at,updated_at,generation)
          VALUES (?, ?, 'plan', ?, 1, 'INR', 'created', ?, ?, ?, ?)
          ON CONFLICT(id) DO NOTHING`,orderId,uid,itemId,JSON.stringify(snapshot),now,now,generation);
        if (!reservation?.meta?.changes) {
          throw new RequestError('Verification order is pending review. A second order was not started',409);
        }
        createdOrderRow = true;
      }

      if (['collection','cart'].includes(productType)) {
        const existing = await first(db,'SELECT * FROM sub_orders WHERE id=? AND user_id=?',orderId,uid);
        if (existing && !['created','failed'].includes(existing.status)) throw new RequestError('This order already has a payment record',409);

        if (existing && productType === 'cart') {
          if (existing.item_id !== itemId ||
              existing.item_type !== 'individual' ||
              existing.currency !== 'INR' ||
              toPaise(existing.amount) !== toPaise(finalAmount)) {
            throw new RequestError(
              'Existing Cart order mismatch', 409
            );
          }

          if (existing.status !== 'created') {
            throw new RequestError(
              'Previous Cart order requires payment review',
              409
            );
          }
        }

        if (existing?.razorpay_order_id) {
          return json({success:true,order:{id:orderId,razorpayOrderId:existing.razorpay_order_id,
            keyId:env.RAZORPAY_KEY_ID,amount:finalAmount,amountPaise:toPaise(finalAmount),currency:'INR',itemName:item.name,itemType,itemId}});
        }
        const reservation = await run(db,`INSERT INTO sub_orders
          (id,user_id,item_type,item_id,amount,currency,status,snapshot,created_at,updated_at,generation)
          VALUES (?,?,'individual',?,?,'INR','created',?,?,?,?) ON CONFLICT(id) DO NOTHING`,
          orderId,uid,itemId,finalAmount,JSON.stringify(snapshot),now,now,generation);
        if (!reservation?.meta?.changes) {
          throw new RequestError('Checkout preparation is pending. Retry shortly or contact support if it persists.',409);
        }
        createdOrderRow = true;
        const reserved = await reservePurchaseResources(db, {
          userId: uid, orderId, resources: reservationResources(snapshot), now
        });
        if (!reserved.reserved) {
          await discardUnpaidOrder(db, orderId);
          throw new RequestError(
            'Another checkout for the same content is still pending. Finish or abandon it before starting a new payment.',
            409
          );
        }
      }

      let gatewayOrder;
      try {
        if (productType === 'individual') {
          const resources = reservationResources(snapshot);
          const reserved = resources.length
            ? await reservePurchaseResources(db, { userId: uid, orderId, resources, now })
            : { reserved: true };
          if (!reserved.reserved) {
            throw new RequestError(
              'Another checkout for the same content is still pending. Finish or abandon it before starting a new payment.',
              409
            );
          }
        }
        gatewayOrder = await createRazorpayOrder(env, {
          amountPaise: toPaise(finalAmount),
          receipt: orderId,
          notes: { orderId, userId: uid, itemType, itemId }
        });
      } catch (error) {
        await releasePurchaseReservations(db, orderId, 'released', now).catch(() => null);
        if (createdOrderRow) await discardUnpaidOrder(db, orderId);
        throw error;
      }

      if (
        restrictedCheckout ||
        ['collection','cart'].includes(productType)
      ) {
        await run(db,'UPDATE sub_orders SET razorpay_order_id=?,updated_at=? WHERE id=?',
          gatewayOrder.order.id,now,orderId);
      } else {
        await run(
          db,
          `INSERT INTO sub_orders
           (id, user_id, razorpay_order_id, item_type, item_id, amount, currency, discount_amount,
            coupon_code, status, snapshot, created_at, updated_at, generation)
           VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, ?, 'created', ?, ?, ?, ?)`,
          orderId, uid, gatewayOrder.order.id, itemType, itemId, finalAmount, discount,
          coupon?.code || null, JSON.stringify(snapshot), now, now, generation
        );
      }

      await recordEvent(db, {
        userId: uid, eventType: 'checkout_started', module: 'commerce',
        resourceType: itemType, resourceId: itemId, resourceName: item.name,
        category: item.category || null, status: 'success',
        metadata: { order_id: orderId, item_type: itemType, item_id: itemId, amount: finalAmount }
      });
      await recordEvent(db, {
        userId: uid, eventType: 'order_created', module: 'commerce',
        resourceType: itemType, resourceId: itemId, resourceName: item.name,
        category: item.category || null, status: 'success',
        metadata: {
          order_id: orderId, razorpay_order_id: gatewayOrder.order.id,
          item_type: itemType, item_id: itemId, amount: finalAmount, coupon_code: coupon?.code || null
        }
      });

      return json({
        success: true,
        order: {
          id: orderId,
          razorpayOrderId: gatewayOrder.order.id,
          keyId: gatewayOrder.keyId,
          amount: finalAmount,
          amountPaise: toPaise(finalAmount),
          currency: 'INR',
          itemName: item.name,
          itemType,
          itemId,
          discount,
          couponCode: coupon?.code || null
        }
      });
    }

    if (action === 'verify_payment' && method === 'POST') {
      const uid = requireUser(userId);
      const order = await first(db, 'SELECT * FROM sub_orders WHERE id=?', String(body.orderId || ''));
      if (!order) throw new RequestError('Order not found', 404);
      if (order.user_id !== uid) throw new RequestError('Order does not belong to this user', 403);
      if (order.status === 'paid') {
        const paymentId = String(body.razorpayPaymentId || '');
        const razorpayOrderId = String(body.razorpayOrderId || '');
        const signature = String(body.razorpaySignature || '');
        if (paymentId && razorpayOrderId && signature
            && order.razorpay_order_id === razorpayOrderId
            && order.razorpay_payment_id === paymentId) {
          const credentials = razorpayCredentials(env);
          const valid = await verifyRazorpaySignature({
            orderId: razorpayOrderId,
            paymentId,
            signature,
            secret: credentials.keySecret
          });
          if (valid) {
            await run(
              db,
              `UPDATE sub_payments SET razorpay_signature=COALESCE(razorpay_signature, ?)
               WHERE order_id=? AND razorpay_payment_id=?`,
              signature, order.id, paymentId
            );
          }
        }
        return json({ success: true, alreadyPaid: true, orderId: order.id, amount: order.amount });
      }

      const paymentId = String(body.razorpayPaymentId || '');
      const razorpayOrderId = String(body.razorpayOrderId || '');
      const signature = String(body.razorpaySignature || '');
      if (!paymentId || !razorpayOrderId || !signature) throw new RequestError('Missing payment verification fields');
      if (!order.razorpay_order_id || order.razorpay_order_id !== razorpayOrderId) {
        throw new RequestError('Payment order does not match the stored order', 409);
      }

      const credentials = razorpayCredentials(env);
      const valid = await verifyRazorpaySignature({
        orderId: razorpayOrderId,
        paymentId,
        signature,
        secret: credentials.keySecret
      });
      if (!valid) throw new RequestError('Invalid payment signature', 400);

      const payment = await requireCapturedPayment(env, order, await fetchRazorpayPayment(env, paymentId));

      const result = await fulfillOrder(db, env, order, {
        paymentId,
        signature,
        method: payment?.method || 'razorpay',
        paymentStatus: payment?.status || 'captured'
      });

      return json({ success: true, ...result });
    }

    if (action === 'reconcile_payment' && method === 'POST') {
      const uid = requireUser(userId);
      const order = await first(db, 'SELECT * FROM sub_orders WHERE id=?', String(body.orderId || ''));
      if (!order) throw new RequestError('Order not found', 404);
      if (order.user_id !== uid) throw new RequestError('Order does not belong to this user', 403);
      if (order.status === 'paid') {
        const paymentId = String(body.razorpayPaymentId || '');
        const razorpayOrderId = String(body.razorpayOrderId || '');
        const signature = String(body.razorpaySignature || '');
        if (paymentId && razorpayOrderId && signature
            && order.razorpay_order_id === razorpayOrderId
            && order.razorpay_payment_id === paymentId) {
          const credentials = razorpayCredentials(env);
          const valid = await verifyRazorpaySignature({
            orderId: razorpayOrderId,
            paymentId,
            signature,
            secret: credentials.keySecret
          });
          if (valid) {
            await run(
              db,
              `UPDATE sub_payments SET razorpay_signature=COALESCE(razorpay_signature, ?)
               WHERE order_id=? AND razorpay_payment_id=?`,
              signature, order.id, paymentId
            );
          }
        }
        return json({ success: true, alreadyPaid: true, orderId: order.id, amount: order.amount });
      }
      if (!order.razorpay_order_id) throw new RequestError('Order has no gateway order', 409);

      if (['refunded','partially_refunded'].includes(order.status))
        throw new RequestError('Order was refunded',409);

      const payment = await requireCapturedPayment(env, order, await fetchRazorpayPayment(env, String(body.paymentId || '')));

      const result = await fulfillOrder(db, env, order, {
        paymentId: payment.id,
        method: payment?.method || 'razorpay',
        paymentStatus: payment?.status || 'captured'
      });
      return json({ success: true, ...result });
    }

    if (action === 'abandon_order' && method === 'POST') {
      const uid = requireUser(userId);
      const order = await first(db, 'SELECT * FROM sub_orders WHERE id=?', String(body.orderId || ''));
      if (!order) throw new RequestError('Order not found', 404);
      if (order.user_id !== uid) throw new RequestError('Order does not belong to this user', 403);
      if (order.status !== 'created') {
        throw new RequestError('This order can no longer be abandoned', 409);
      }
      if (order.razorpay_order_id) {
        // Only release the reservation when the gateway confirms nothing was paid
        // or authorised. An unreachable gateway must not unlock access protection.
        const payments = await razorpayRequest(env, `/orders/${encodeURIComponent(order.razorpay_order_id)}/payments`);
        const items = Array.isArray(payments?.items) ? payments.items : [];
        if (items.some((payment) => ['captured', 'authorized'].includes(payment?.status))) {
          throw new RequestError('A payment already exists for this order. Verify it instead.', 409);
        }
      }
      const now = nowMs();
      await releasePurchaseReservations(db, order.id, 'released', now);
      await run(db, 'UPDATE sub_orders SET updated_at=? WHERE id=?', now, order.id);
      await recordEvent(db, {
        userId: uid, eventType: 'checkout_abandoned', module: 'commerce',
        resourceType: order.item_type, resourceId: order.item_id, status: 'abandoned',
        metadata: { order_id: order.id }
      });
      return json({ success: true, abandoned: true, orderId: order.id });
    }

    if (action === 'my_subscriptions' && method === 'GET') {
      const uid = requireUser(userId);
      const now = nowMs();
      const settings = await loadSettings(db);
      await sweepExpired(db, settings, commercialGeneration(env));
      const generation = commercialGeneration(env);
      const subs = await all(
        db,
        `SELECT s.*, p.name AS plan_name, p.category AS plan_category, p.included_benefits,
                p.plan_type, p.is_lifetime AS plan_lifetime
         FROM sub_subscriptions s JOIN sub_plans p ON p.id = s.plan_id
         WHERE s.user_id=? AND s.generation=? ORDER BY s.created_at DESC`,
        uid, generation
      );
      const active = table => all(db, `SELECT * FROM (${activeGrants(table)}) ORDER BY created_at DESC`, uid, generation, now);
      const [entitlements, rules, downloads, explanations] = await Promise.all([
        active('sub_entitlements'), active('sub_entitlement_rules'),
        active('sub_download_permissions'), active('sub_explanation_permissions')
      ]);
      const activeOrderIds = new Set([...entitlements, ...rules, ...downloads, ...explanations].map(row => row.order_id));
      const activeExplanationIds = new Set(explanations.map(row => row.id));
      const [orders,orderGrants,orderDownloads,orderRules,orderExplanations,packageEvents] = await Promise.all([
        all(db, `SELECT o.*,
          (SELECT MIN(p.created_at) FROM sub_payments p WHERE p.order_id=o.id AND p.status='captured') AS paid_at
          FROM sub_orders o WHERE o.user_id=? AND o.status IN ('paid','refunded','partially_refunded')
          ORDER BY o.created_at DESC`,uid),
        all(db,'SELECT order_id,expires_at FROM sub_entitlements WHERE user_id=? AND order_id IS NOT NULL AND generation=?',uid,generation),
        all(db,'SELECT order_id,expires_at FROM sub_download_permissions WHERE user_id=? AND order_id IS NOT NULL AND generation=?',uid,generation),
        all(db,'SELECT order_id,expires_at FROM sub_entitlement_rules WHERE user_id=? AND order_id IS NOT NULL AND generation=?',uid,generation),
        all(db,'SELECT id,expires_at FROM sub_explanation_permissions WHERE user_id=? AND generation=?',uid,generation),
        all(db,"SELECT metadata FROM sub_activity_events WHERE user_id=? AND event_type='package_purchased' ORDER BY timestamp DESC",uid)
      ]);
      const grantByOrder=new Map();
      for(const grant of [...orderGrants,...orderDownloads,...orderRules]){
        const previous=grantByOrder.get(grant.order_id);
        if(!previous||Number(grant.expires_at)>Number(previous.expires_at))grantByOrder.set(grant.order_id,grant);
      }
      const subByOrder=new Map(subs.map(sub=>[sub.order_id,sub]));
      const explanationById=new Map(orderExplanations.map(grant=>[grant.id,grant]));
      const packageExpiry=new Map();
      for(const event of packageEvents){
        const {order_id,expires_at}=parseJson(event.metadata,{})||{};
        if(order_id&&!packageExpiry.has(order_id))packageExpiry.set(order_id,expires_at);
      }
      const receipts=orders.map(order=>{
        const snapshot=parseJson(order.snapshot,{});
        const benefitId=snapshot.productType==='benefit'&&snapshot.product?.benefit_type==='explanation'&&snapshot.product.id;
        const explanationGrant=benefitId && explanationTargets(arrayFrom(snapshot.product.scope))
          .map(target => explanationById.get('exp_'+hashKey([uid,benefitId,order.id,target.type,target.id].join('|'))))
          .find(Boolean);
        const grant=subByOrder.get(order.id)||explanationGrant||grantByOrder.get(order.id);
        const subscription = subByOrder.get(order.id);
        return {...order,snapshot,
          commercialGeneration: order.generation || LEGACY_GENERATION,
          accessActive: (order.generation || LEGACY_GENERATION) === generation && Number(order.legacy_settlement || 0) === 0 &&
            (activeOrderIds.has(order.id) || activeExplanationIds.has(explanationGrant?.id) ||
              Boolean(subscription && ['active', 'trial', 'expiring_soon'].includes(subscription.status) &&
                subscription.starts_at <= now && (subscription.expires_at === null ? bool(subscription.is_lifetime) : subscription.expires_at > now))),
          validity:orderValidity(order,snapshot,grant,packageExpiry.get(order.id))};
      });
      const unread = await first(db, 'SELECT COUNT(*) AS count FROM sub_notifications WHERE user_id=? AND is_read=0', uid);
      const effectiveExpiry = ({access_expires_at, ...row}) => ({...row, expires_at:access_expires_at});
      const formatEntitlement = row => ({
        ...effectiveExpiry(row), download_allowed: bool(row.download_allowed), ad_free: bool(row.ad_free)
      });
      const allowance = Math.max(0, Number(settings.explanation_free_allowance ?? 5) || 0);
      const policy = ['daily', 'weekly', 'monthly'].includes(settings.explanation_reset_policy)
        ? settings.explanation_reset_policy : 'lifetime';
      const usedRow = await first(db, 'SELECT COUNT(*) AS count FROM sub_explanation_usage WHERE user_id=? AND consumed_at>=?',
        uid, explanationPeriodStart(policy));
      const usedCount = Number(usedRow?.count || 0);
      return json({
        success: true,
        subscriptions: subs.map((s) => ({
          ...s,
          included_benefits: arrayFrom(s.included_benefits),
          is_lifetime: bool(s.is_lifetime)
        })),
        entitlements: [...entitlements].sort((a, b) =>
          (a.access_expires_at ?? -Infinity) - (b.access_expires_at ?? -Infinity)).map(formatEntitlement),
        purchases: entitlements.filter(row => ['package','individual'].includes(row.source_type)).map(formatEntitlement),
        benefits: {
          downloads: downloads.map((row) => ({ ...effectiveExpiry(row), scope: arrayFrom(row.scope) })),
          adFree: entitlements.filter((row) => bool(row.ad_free)).map((row) => ({
            id: row.id, sourceType: row.source_type, sourceId: row.source_id, expiresAt: row.access_expires_at
          })),
          explanations: explanations.map(effectiveExpiry)
        },
        explanationAllowance: {
          freeAllowance: allowance,
          resetPolicy: policy,
          used: usedCount,
          remaining: Math.max(0, allowance - usedCount),
          unlimited: false
        },
        orders: receipts,
        unreadNotifications: Number(unread?.count || 0)
      });
    }

    if (action === 'my_purchases' && method === 'GET') {
      const uid = requireUser(userId);
      const orders = await all(
        db,
        `SELECT * FROM sub_orders WHERE user_id=? ORDER BY created_at DESC LIMIT 100`,
        uid
      );
      return json({
        success: true,
        purchases: orders.map((o) => ({ ...o, snapshot: parseJson(o.snapshot, {}) }))
      });
    }

    if (action === 'my_notifications' && method === 'GET') {
      const uid = requireUser(userId);
      const notifications = await all(
        db,
        'SELECT * FROM sub_notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100',
        uid
      );
      return json({ success: true, notifications });
    }

    if (action === 'mark_notification_read' && method === 'POST') {
      const uid = requireUser(userId);
      const id = String(body.id || '');
      if (id === 'all') {
        await run(db, 'UPDATE sub_notifications SET is_read=1 WHERE user_id=?', uid);
      } else {
        await run(db, 'UPDATE sub_notifications SET is_read=1 WHERE id=? AND user_id=?', id, uid);
      }
      return json({ success: true });
    }

    if (action === 'cancel_autorenew' && method === 'POST') {
      const uid = requireUser(userId);
      await run(
        db,
        'UPDATE sub_subscriptions SET auto_renew=0, updated_at=? WHERE id=? AND user_id=?',
        nowMs(), String(body.subscriptionId || ''), uid
      );
      return json({ success: true });
    }

    // ------------------------------------------------------------------
    // Admin endpoints
    // ------------------------------------------------------------------
    if (action.startsWith('admin_')) {
      const admin = requireAdmin(adminId);
      if (action === 'admin_user_activity' && method === 'GET') {
        if (!env.SUBSCRIPTION_GATEWAY_SECRET) throw new RequestError('Activity gateway unavailable', 503);
        const result = await activityPage(db, Object.fromEntries(url.searchParams));
        if (!result) throw new RequestError('Invalid activity filters');
        return json(result);
      }
      if (action === 'admin_delete_user_activity' && method === 'POST') {
        if (!env.SUBSCRIPTION_GATEWAY_SECRET) throw new RequestError('Activity gateway unavailable', 503);
        const result = await deleteActivity(db, body);
        if (!result) throw new RequestError('Select an activity record or confirm a filtered deletion');
        return json(result);
      }
      if (action === 'admin_activity_exclusions' && ['GET', 'POST'].includes(method)) {
        if (!env.SUBSCRIPTION_GATEWAY_SECRET) throw new RequestError('Activity gateway unavailable', 503);
        if (method === 'POST') {
          const result = await setActivityExclusion(db, body, nowMs());
          if (!result) throw new RequestError('A valid Firebase UID and exclusion status are required');
          if (result.changed) await logAudit(db, admin, body.excluded ? 'exclude_user_activity' : 'resume_user_activity', 'user', body.uid);
        }
        return json({ items: await listActivityExclusions(db) });
      }

      if (action === 'admin_blog_canonical_stats' && method === 'GET') {
        return json(await blogCanonicalStats(db));
      }

      if (action === 'admin_current_affairs_canonical_stats' && method === 'GET') {
        return json({
          ...(await currentAffairsCanonicalStats(db)),
          boundary: {
            legacyRawPreserved: true,
            legacyRawCounted: false,
            canonicalStart: 'Deployment of migration 0037_current_affairs_canonical_views.sql'
          }
        });
      }

      if (action === 'admin_content_analytics' && method === 'GET') {
        const kind = url.searchParams.get('kind') === 'current_affairs' ? 'current_affairs' : 'blog';
        const now = nowMs();
        const rawFrom = url.searchParams.get('from');
        const rawTo = url.searchParams.get('to');
        const from = rawFrom === 'all' ? 0 : (Number.isFinite(Number(rawFrom)) && Number(rawFrom) >= 0 ? Number(rawFrom) : now - 30 * 86400000);
        const to = Number.isFinite(Number(rawTo)) && Number(rawTo) > 0 ? Number(rawTo) : now;
        const allTime = rawFrom === 'all' || from === 0;
        if (kind === 'blog') {
          return json(await blogAnalytics(db, { from, to, allTime }));
        }
        const analytics = await currentAffairsAnalytics(db, { from, to, allTime });
        return json({
          ...analytics,
          boundary: {
            legacyRawPreserved: true,
            legacyRawCounted: false,
            canonicalStart: 'Deployment of migration 0037_current_affairs_canonical_views.sql',
            note: 'Canonical qualified views begin after the CAX canonical tables are deployed. Historical raw activity remains in sub_activity_events and is not mixed into these metrics.'
          }
        });
      }

      if (action === 'admin_file_access_requests' && method === 'GET') {
        const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
        const rows = await all(db, `SELECT id, user_id, resource_id AS file_id, title AS file_name,
          requester_name, requester_email, created_at FROM sub_admin_inbox
          WHERE kind='file' AND id < ? ORDER BY id DESC LIMIT 51`, before);
        const requests = rows.slice(0, 50);
        return json({success:true, requests, nextCursor:rows.length > 50 ? requests.at(-1).id : null});
      }

      if (action === 'admin_inbox_count' && method === 'GET') {
        const row = await first(db, 'SELECT COUNT(*) AS unread FROM sub_admin_inbox WHERE read_at IS NULL');
        return json({success:true, unread:Number(row.unread)});
      }

      if (action === 'admin_inbox' && method === 'GET') {
        const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
        const kind = url.searchParams.get('kind') || 'all';
        const unread = url.searchParams.get('unread') === '1' ? 1 : 0;
        if (!['all','requests','feedback','explanation_review','book_issue'].includes(kind)) throw new RequestError('Invalid inbox filter', 400);
        const rows = await all(db, `SELECT id, kind, user_id, resource_id, title, requester_name, requester_email,
          message, rating, user_type, feedback_type, created_at, read_at FROM sub_admin_inbox
          WHERE id < ? AND (?=0 OR read_at IS NULL)
            AND (?='all'
              OR (?='feedback' AND kind='feedback' AND COALESCE(feedback_type,'') NOT IN ('explanation_review','book_issue'))
              OR (?='requests' AND kind!='feedback')
              OR (?='explanation_review' AND feedback_type='explanation_review')
              OR (?='book_issue' AND feedback_type='book_issue'))
          ORDER BY id DESC LIMIT 51`, before, unread, kind, kind, kind, kind, kind);
        const items = rows.slice(0,50).map(row=>row.feedback_type==='explanation_review'
          ? {...row,kind:'explanation_review',review:parseJson(row.message,{}),message:null}
          : {...row,kind:row.feedback_type==='book_issue'?'book_issue':row.kind,user_id:undefined});
        return json({success:true, items, nextCursor:rows.length > 50 ? items.at(-1).id : null});
      }

      if (action === 'admin_inbox_read' && method === 'POST') {
        if (!Number.isSafeInteger(body.id) || body.id < 1) throw new RequestError('Invalid notice', 400);
        await run(db, 'UPDATE sub_admin_inbox SET read_at=COALESCE(read_at,?) WHERE id=?', nowMs(), body.id);
        return json({success:true});
      }

      if (action === 'admin_settings' && method === 'GET') {
        return json({ success: true, settings: await loadSettings(db) });
      }

      if (action === 'admin_save_settings' && method === 'POST') {
        const allowed = ['storefront_enabled', 'support_email', 'currency', 'expiring_soon_days', 'refund_window_days', 'recommendation_weights',
          'explanation_free_allowance', 'explanation_reset_policy', 'benefits_enabled', 'individual_sales_enabled', 'recommendations_enabled'];
        const settings = body.settings && typeof body.settings === 'object' ? body.settings : {};
        const now = nowMs();
        for (const key of allowed) {
          if (settings[key] === undefined) continue;
          await run(
            db,
            `INSERT INTO sub_settings (key, value, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
            key, typeof settings[key] === 'object' ? JSON.stringify(settings[key]) : String(settings[key]), now
          );
        }
        await logAudit(db, admin, 'settings_updated', 'settings', null, settings);
        return json({ success: true });
      }

      if (action === 'admin_analytics' && method === 'GET') {
        const section = url.searchParams.get('section') || 'overview';
        await sweepExpired(db, await loadSettings(db), commercialGeneration(env));
        let data;
        if (section === 'overview') data = await analyticsOverview(db);
        else if (section === 'revenue') data = await analyticsRevenue(db);
        else if (section === 'crm') data = await analyticsCrm(db);
        else if (section === 'content' || section === 'search') data = await analyticsContent(db);
        else if (section === 'exams') data = await analyticsExams(db);
        else if (section === 'ads') data = await analyticsAds(db, url.searchParams.get('days'));
        else if (section === 'funnel') data = await analyticsFunnel(db);
        else if (section === 'retention') data = await analyticsRetention(db);
        else if (section === 'recommendations') data = await analyticsRecommendations(db);
        else data = await analyticsOverview(db);
        return json({ success: true, section, data });
      }

      if (action === 'admin_plans' && method === 'GET') {
        const plans = await all(
          db,
          `SELECT p.*,
            (SELECT json_group_array(pp.package_id) FROM sub_plan_packages pp WHERE pp.plan_id=p.id) AS package_ids
           FROM sub_plans p ORDER BY p.display_order ASC, p.created_at DESC`
        );
        return json({
          success: true,
          plans: plans.map((plan) => ({
            ...plan,
            included_benefits: arrayFrom(plan.included_benefits),
            excluded_benefits: arrayFrom(plan.excluded_benefits),
            packageIds: arrayFrom(plan.package_ids),
            packages: arrayFrom(plan.package_ids)
          }))
        });
      }

      if (action === 'admin_save_plan' && method === 'POST') {
        const result = await savePlan(db, admin, body);
        return json({ success: true, ...result });
      }

      if (action === 'admin_archive_plan' && method === 'POST') {
        const status = ['active', 'inactive', 'archived'].includes(body.status) ? body.status : 'archived';
        await run(db, 'UPDATE sub_plans SET status=?, updated_at=? WHERE id=?', status, nowMs(), String(body.id || ''));
        await logAudit(db, admin, 'plan_status_changed', 'plan', body.id, { status });
        return json({ success: true });
      }

      if (action === 'admin_plan_versions' && method === 'GET') {
        const versions = await all(
          db,
          'SELECT * FROM sub_plan_versions WHERE plan_id=? ORDER BY version_number DESC LIMIT 50',
          url.searchParams.get('id') || ''
        );
        return json({ success: true, versions: versions.map((v) => ({ ...v, snapshot: parseJson(v.snapshot, {}) })) });
      }

      if (action === 'admin_packages' && method === 'GET') {
        const packages = await all(db, 'SELECT * FROM sub_packages ORDER BY display_order ASC, created_at DESC');
        return json({
          success: true,
          packages: packages.map((pkg) => ({
            ...pkg,
            included_content: arrayFrom(pkg.included_content),
            excluded_content: arrayFrom(pkg.excluded_content),
            conditions: arrayFrom(pkg.conditions),
            condition_operator: pkg.condition_operator || 'AND',
            ad_free_benefits: bool(pkg.ad_free_benefits),
            download_permissions: bool(pkg.download_permissions),
            explanation_benefits: bool(pkg.explanation_benefits)
          }))
        });
      }

      if (action === 'admin_save_package' && method === 'POST') {
        const result = await savePackage(db, admin, body);
        return json({ success: true, ...result });
      }

      if (action === 'admin_archive_package' && method === 'POST') {
        const status = ['active', 'inactive', 'archived'].includes(body.status) ? body.status : 'archived';
        await run(db, 'UPDATE sub_packages SET status=?, updated_at=? WHERE id=?', status, nowMs(), String(body.id || ''));
        await logAudit(db, admin, 'package_status_changed', 'package', body.id, { status });
        return json({ success: true });
      }

      if (action === 'admin_package_versions' && method === 'GET') {
        const versions = await all(
          db,
          'SELECT * FROM sub_package_versions WHERE package_id=? ORDER BY version_number DESC LIMIT 50',
          url.searchParams.get('id') || ''
        );
        return json({ success: true, versions: versions.map((v) => ({ ...v, snapshot: parseJson(v.snapshot, {}) })) });
      }

      if (action === 'admin_benefits' && method === 'GET') {
        const benefits = await all(db, 'SELECT * FROM sub_benefits ORDER BY display_order ASC, created_at DESC');
        return json({
          success: true,
          benefits: benefits.map((benefit) => ({
            ...benefit,
            scope: arrayFrom(benefit.scope),
            is_lifetime: bool(benefit.is_lifetime)
          }))
        });
      }

      if (action === 'admin_save_benefit' && method === 'POST') {
        return json({ success: true, ...(await saveBenefit(db, admin, body)) });
      }

      if (action === 'admin_archive_benefit' && method === 'POST') {
        const status = ['active', 'inactive', 'archived'].includes(body.status) ? body.status : 'archived';
        await run(db, 'UPDATE sub_benefits SET status=?, updated_at=? WHERE id=?', status, nowMs(), String(body.id || ''));
        await logAudit(db, admin, 'benefit_status_changed', 'benefit', body.id, { status });
        return json({ success: true });
      }

      if (action === 'admin_content_prices' && method === 'GET') {
        const type = ['file', 'mock', 'quiz', 'book'].includes(url.searchParams.get('type')) ? url.searchParams.get('type') : '';
        const review = ['ok', 'missing_mark', 'missing_price', 'invalid_price'].includes(url.searchParams.get('review')) ? url.searchParams.get('review') : '';
        const search = String(url.searchParams.get('search') || '').trim().toLowerCase();
        const where = [];
        const params = [];
        if (type) { where.push('content_type=?'); params.push(type); }
        if (review) { where.push('review=?'); params.push(review); }
        if (search) { where.push('(lower(name) LIKE ? OR lower(content_id) LIKE ? OR lower(category) LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`); }
        const bookPrices = env.BOOKS_ENGINE_ENABLED === 'true' ? `UNION ALL
          SELECT 'book',b.id,v.title,v.category,CASE WHEN b.reading_access='free' THEN 1 ELSE 0 END,
            b.sale_price_paise/100.0,NULL,
            CASE WHEN b.reading_access='restricted' AND b.sale_price_paise>0 THEN 1 ELSE 0 END,'ok'
          FROM books_catalog b JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
          WHERE b.status='published'` : '';
        const prices = `WITH prices AS (
          SELECT content_type,content_id,name,category,free_mark,source_price,individual_price,sellable,review
          FROM sub_content_prices ${bookPrices}
        )`;
        const rows = await all(db, `${prices} SELECT * FROM prices ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
          ORDER BY content_type DESC,
                   CASE review WHEN 'invalid_price' THEN 0 WHEN 'missing_price' THEN 1 WHEN 'missing_mark' THEN 2 ELSE 3 END,
                   name ASC LIMIT 1000`, ...params);
        const totals = await all(db, `${prices} SELECT content_type, review, COUNT(*) AS count FROM prices GROUP BY content_type, review`);
        const last = await first(db, 'SELECT MAX(synced_at) AS synced_at FROM sub_content_prices');
        return json({
          success: true,
          prices: rows.map((row) => ({ ...row, sellable: bool(row.sellable) })),
          totals,
          syncedAt: last?.synced_at || null
        });
      }

      if (action === 'admin_sync_content_prices' && method === 'POST') {
        const result = await syncContentPrices(db, env);
        await logAudit(db, admin, 'content_prices_synced', 'content_prices', null, result);
        return json({ success: true, ...result });
      }

      if (action === 'admin_save_content_price' && method === 'POST') {
        const type = ['file', 'mock', 'quiz'].includes(body.contentType) ? body.contentType : '';
        const contentId = String(body.contentId || '');
        if (!type || !contentId) throw new RequestError('Select a catalog item');
        if (type === 'file') throw new RequestError('Edit the premium mark and price in Files Manager');
        const row = await first(db, 'SELECT * FROM sub_content_prices WHERE content_type=? AND content_id=?', type, contentId);
        if (!row) throw new RequestError('Catalog item has not been synced yet', 404);
        const individualPrice = body.individualPrice === '' || body.individualPrice === null || body.individualPrice === undefined
          ? null : round2(body.individualPrice);
        if (individualPrice !== null && (!Number.isFinite(individualPrice) || individualPrice < 0)) {
          throw new RequestError('Enter a valid individual price');
        }
        const sellable = bool(body.sellable);
        if (sellable && (Number(row.free_mark) !== 0 || !((individualPrice ?? Number(row.source_price)) > 0))) {
          throw new RequestError('Only Paid content with a positive price can be sold individually');
        }
        await run(db, `UPDATE sub_content_prices SET individual_price=?, sellable=?, updated_at=?
          WHERE content_type=? AND content_id=?`,
          individualPrice, sellable ? 1 : 0, nowMs(), type, contentId);
        await logAudit(db, admin, 'content_price_updated', 'content', contentId, {
          contentType: type, individualPrice, sellable
        });
        return json({ success: true });
      }

      if (action === 'admin_catalog' && method === 'GET') {
        const base = env.CATALOG_API_URL || 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
        async function load(path) {
          const request = new Request(new URL(path,base),{signal:AbortSignal.timeout(12000)});
          const response = await (env.CATALOG_SERVICE ? env.CATALOG_SERVICE.fetch(request) : fetch(request));
          if (!response.ok) throw new RequestError('Content catalog is unavailable', 502);
          const result = await response.json();
          if (result.success !== true) throw new RequestError('Content catalog returned invalid data', 502);
          return result;
        }
        const [files,tests,quizzes] = await Promise.all([
          load('/api/files?page=1&limit=200'), load('/api/mock-tests'), load('/api/quizzes')
        ]);
        const pages = Number(files.pagination?.totalPages);
        if (!Number.isInteger(pages) || pages<0 || pages>50) {
          throw new RequestError('File catalog page count is invalid', 502);
        }
        const fileItems = [...(files.files || [])];
        for(let page=2;page<=pages;page++) {
          fileItems.push(...(await load('/api/files?page='+page+'&limit=200')).files);
        }
        const testItems = tests.tests || [];
        const quizItems = quizzes.quizzes || [];
        const books = env.BOOKS_ENGINE_ENABLED === 'true' ? await all(db, `SELECT 'book' AS type,b.id,v.title AS name,v.category
          FROM books_catalog b JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
          WHERE b.status='published' ORDER BY b.slug LIMIT 80`) : [];
        const categories = new Set();
        for (const item of [...fileItems, ...testItems, ...quizItems, ...books]) {
          if (item.category) categories.add(item.category);
        }
        return json({
          success: true,
          catalog: {
            files: fileItems.map((f) => ({ type: 'file', id: String(f.id), name: f.display_name || f.name, category: f.category })),
            mocktests: testItems.map((t) => ({ type: 'mock', id: String(t.id), name: t.display_name || t.name, category: t.category })),
            quizzes: quizItems.map((q) => ({ type: 'quiz', id: String(q.id), name: q.display_name || q.name, category: q.category })),
            ...(books.length ? { books } : {}),
            categories: [...categories].sort()
          }
        });
      }

      if (action === 'admin_subscriptions' && method === 'GET') {
        const status = url.searchParams.get('status') || '';
        const search = String(url.searchParams.get('search') || '').trim().toLowerCase();
        const params = [];
        let where = '1=1';
        if (status) { where += ' AND s.status=?'; params.push(status); }
        if (search) { where += ' AND (lower(s.user_id) LIKE ? OR lower(p.name) LIKE ?)'; params.push(`%${search}%`, `%${search}%`); }
        const subs = await all(
          db,
          `SELECT s.*, p.name AS plan_name, p.category AS plan_category
           FROM sub_subscriptions s JOIN sub_plans p ON p.id=s.plan_id
           WHERE ${where} ORDER BY s.created_at DESC LIMIT 300`,
          ...params
        );
        return json({ success: true, subscriptions: subs });
      }

      if (action === 'admin_update_subscription' && method === 'POST') {
        const subId = String(body.id || '');
        const sub = await first(db, 'SELECT * FROM sub_subscriptions WHERE id=?', subId);
        if (!sub) throw new RequestError('Subscription not found', 404);
        const actionType = String(body.action || '');
        const now = nowMs();

        if (['cancel','revoke','expire'].includes(actionType)) {
          await revokeOrderCapabilities(db,sub,now);
          if (sub.status === {cancel:'cancelled',revoke:'revoked',expire:'expired'}[actionType])
            return json({success:true,subscriptionId:subId});
        }
        if (actionType === 'cancel') {
          await run(db, "UPDATE sub_subscriptions SET status='cancelled', auto_renew=0, updated_at=? WHERE id=?", now, subId);
          await run(db, "UPDATE sub_entitlements SET status='revoked', updated_at=? WHERE source_type='subscription' AND source_id=?", now, subId);
        } else if (actionType === 'revoke') {
          await run(db, "UPDATE sub_subscriptions SET status='revoked', auto_renew=0, updated_at=? WHERE id=?", now, subId);
          await run(db, "UPDATE sub_entitlements SET status='revoked', updated_at=? WHERE source_type='subscription' AND source_id=?", now, subId);
        } else if (actionType === 'expire') {
          await run(db, "UPDATE sub_subscriptions SET status='expired', updated_at=? WHERE id=?", now, subId);
          await run(db, "UPDATE sub_entitlements SET status='expired', updated_at=? WHERE source_type='subscription' AND source_id=?", now, subId);
        } else if (actionType === 'activate') {
          await run(db, "UPDATE sub_subscriptions SET status='active', updated_at=? WHERE id=?", now, subId);
        } else if (actionType === 'extend') {
          const raw = body.expiresAt;
          const expiresAt = raw === null || raw === 'lifetime' ? null : (Number(raw) || Date.parse(raw));
          if (expiresAt !== null && !Number.isFinite(expiresAt)) throw new RequestError('Invalid expiry date');
          await db.batch([
            db.prepare(`UPDATE sub_subscriptions SET expires_at=?, is_lifetime=?, status='active', updated_at=? WHERE id=?`)
              .bind(expiresAt, expiresAt === null ? 1 : 0, now, subId),
            ...['sub_entitlements', 'sub_entitlement_rules', 'sub_download_permissions'].map(table =>
              db.prepare(`UPDATE ${table} SET expires_at=?, updated_at=?
                WHERE source_type='subscription' AND source_id=? AND user_id=? AND generation=? AND status='active'`)
                .bind(expiresAt, now, subId, sub.user_id, sub.generation)),
            db.prepare(`UPDATE sub_explanation_permissions SET expires_at=?, updated_at=?
              WHERE source_id=? AND user_id=? AND generation=? AND status='active'`)
              .bind(expiresAt, now, subId, sub.user_id, sub.generation)
          ]);
        } else {
          throw new RequestError('Unsupported subscription action');
        }

        await logAudit(db, admin, 'subscription_' + actionType, 'subscription', subId, { userId: sub.user_id });
        await notify(db, sub.user_id, {
          title: 'Subscription updated',
          message: `Your subscription was ${actionType}d by support.`,
          type: 'subscription',
          link: '/my-subscriptions'
        });
        return json({ success: true });
      }

      if (action === 'admin_customers' && method === 'GET') {
        const search = String(url.searchParams.get('search') || '').trim().toLowerCase();
        const params = [];
        let where = '1=1';
        if (search) {
          where += ' AND (lower(user_id) LIKE ? OR lower(COALESCE(name,\'\')) LIKE ? OR lower(COALESCE(email,\'\')) LIKE ? OR COALESCE(phone,\'\') LIKE ?)';
          params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
        }
        const profiles = await all(db, `SELECT * FROM sub_customer_profiles WHERE ${where} ORDER BY last_active_at DESC LIMIT 500`, ...params);
        const subscriptions = await all(db, "SELECT user_id, COUNT(*) AS count FROM sub_subscriptions WHERE status IN ('active','trial','expiring_soon') GROUP BY user_id");
        const subMap = new Map(subscriptions.map((s) => [s.user_id, Number(s.count || 0)]));
        const now = nowMs();
        const customers = profiles.map((profile) => {
          let segment = 'active';
          const lastActive = Number(profile.last_active_at || 0);
          if (Number(profile.total_spend || 0) >= 1000) segment = 'vip';
          else if (!lastActive || now - lastActive > 90 * 86400000) segment = 'churned';
          else if (now - lastActive > 30 * 86400000) segment = 'at_risk';
          else if (subMap.get(profile.user_id) === 0 && now - Number(profile.registered_at || lastActive) < 30 * 86400000) segment = 'new';
          return {
            ...profile,
            segment,
            activeSubscriptions: subMap.get(profile.user_id) || 0,
            preferred_categories: arrayFrom(profile.preferred_categories),
            segments: arrayFrom(profile.segments)
          };
        });
        return json({ success: true, customers });
      }

      if (action === 'admin_save_customer' && method === 'POST') {
        const customerId = String(body.userId || '');
        if (!customerId) throw new RequestError('Customer id required');
        await run(
          db,
          `INSERT INTO sub_customer_profiles (user_id, name, email, phone, notes, segments, preferred_categories, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             name=COALESCE(excluded.name, sub_customer_profiles.name),
             email=COALESCE(excluded.email, sub_customer_profiles.email),
             phone=COALESCE(excluded.phone, sub_customer_profiles.phone),
             notes=excluded.notes,
             segments=excluded.segments,
             preferred_categories=excluded.preferred_categories,
             updated_at=excluded.updated_at`,
          customerId, body.name || null, body.email || null, body.phone || null,
          body.notes || '', JSON.stringify(body.segments || []), JSON.stringify(body.preferred_categories || []), nowMs()
        );
        await logAudit(db, admin, 'customer_updated', 'customer', customerId, { name: body.name, notes: body.notes });
        return json({ success: true });
      }

      if (action === 'admin_payments' && method === 'GET') {
        const status = url.searchParams.get('status') || '';
        const params = [];
        let where = '1=1';
        if (status) { where += ' AND o.status=?'; params.push(status); }
        const payments = await all(
          db,
          `SELECT p.*, o.user_id, o.item_type, o.item_id, o.status AS order_status, o.coupon_code
           FROM sub_payments p JOIN sub_orders o ON o.id=p.order_id
           WHERE ${where} ORDER BY p.created_at DESC LIMIT 300`,
          ...params
        );
        const orders = await all(db, 'SELECT * FROM sub_orders ORDER BY created_at DESC LIMIT 300');
        return json({ success: true, payments, orders: orders.map((o) => ({ ...o, snapshot: parseJson(o.snapshot, {}) })) });
      }

      if (action === 'admin_refunds' && method === 'GET') {
        const refunds = await all(db, 'SELECT * FROM sub_refunds ORDER BY created_at DESC LIMIT 300');
        return json({ success: true, refunds });
      }

      if (action === 'admin_create_refund' && method === 'POST') {
        const orderId = String(body.orderId || '');
        const order = await first(db, 'SELECT * FROM sub_orders WHERE id=?', orderId);
        if (!order) throw new RequestError('Order not found', 404);
        if (order.status !== 'paid') throw new RequestError('Only paid orders can be refunded', 409);
        const amount = round2(body.amount || order.amount);
        if (amount <= 0 || amount > Number(order.amount) + 0.01) throw new RequestError('Invalid refund amount');
        const paymentId = order.razorpay_payment_id;
        if (!paymentId) throw new RequestError('Order has no captured payment', 409);

        let gatewayRefund = null;
        try {
          gatewayRefund = await razorpayRequest(env, `/payments/${encodeURIComponent(paymentId)}/refund`, {
            method: 'POST',
            body: { amount: toPaise(amount), notes: { orderId, reason: String(body.reason || '') } }
          });
        } catch (error) {
          throw new RequestError('Refund could not be created at the gateway: ' + error.message, 502);
        }

        const refundId = newId('refund_', 16);
        const now = nowMs();
        await run(
          db,
          `INSERT INTO sub_refunds (id, payment_id, order_id, user_id, amount, reason, status, razorpay_refund_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          refundId, paymentId, orderId, order.user_id, amount, String(body.reason || '').slice(0, 500),
          gatewayRefund?.status || 'processed', gatewayRefund?.id || null, now
        );
        const full = amount >= Number(order.amount) - 0.01;
        await run(
          db,
          'UPDATE sub_orders SET status=?, updated_at=? WHERE id=?',
          full ? 'refunded' : 'partially_refunded', now, orderId
        );
        if (full) {
          await revokeOrderCapabilities(db,{order_id:orderId},now);
          await run(db, 'UPDATE sub_entitlements SET status=\'revoked\', updated_at=? WHERE order_id=?', now, orderId);
          await run(db, 'UPDATE sub_subscriptions SET status=\'refunded\', updated_at=? WHERE order_id=?', now, orderId);
        }
        await logAudit(db, admin, 'refund_created', 'order', orderId, { amount, reason: body.reason, refundId: gatewayRefund?.id });
        await notify(db, order.user_id, {
          title: 'Refund processed',
          message: `A refund of ₹${amount} was processed for your order.`,
          type: 'refund',
          link: '/my-subscriptions'
        });
        return json({ success: true, refundId, gatewayRefundId: gatewayRefund?.id || null, full });
      }

      if (action === 'admin_coupons' && method === 'GET') {
        const coupons = await all(db, 'SELECT * FROM sub_coupons ORDER BY created_at DESC');
        const redemptions = await all(
          db,
          `SELECT coupon_id, COUNT(*) AS count, COALESCE(SUM(discount_amount),0) AS discount
           FROM sub_coupon_redemptions GROUP BY coupon_id`
        );
        const map = new Map(redemptions.map((r) => [r.coupon_id, r]));
        return json({
          success: true,
          coupons: coupons.map((c) => ({
            ...c,
            applicable_plans: arrayFrom(c.applicable_plans),
            applicable_packages: arrayFrom(c.applicable_packages),
            redemptions: Number(map.get(c.id)?.count || 0),
            redeemed_value: round2(map.get(c.id)?.discount || 0)
          }))
        });
      }

      if (action === 'admin_save_coupon' && method === 'POST') {
        const result = await saveCoupon(db, admin, body);
        return json({ success: true, ...result });
      }

      if (action === 'admin_toggle_coupon' && method === 'POST') {
        await run(
          db,
          'UPDATE sub_coupons SET status=? WHERE id=?',
          body.status === 'inactive' ? 'inactive' : 'active',
          String(body.id || '')
        );
        await logAudit(db, admin, 'coupon_toggled', 'coupon', body.id, { status: body.status });
        return json({ success: true });
      }

      if (action === 'admin_entitlements' && method === 'GET') {
        const userIdFilter = url.searchParams.get('userId') || '';
        const status = url.searchParams.get('status') || 'active';
        const params = [status];
        let where = 'e.status=?';
        if (userIdFilter) { where += ' AND e.user_id=?'; params.push(userIdFilter); }
        const entitlements = await all(
          db,
          `SELECT e.*, p.email AS user_email, p.name AS user_name
           FROM sub_entitlements e LEFT JOIN sub_customer_profiles p ON p.user_id=e.user_id
           WHERE ${where} ORDER BY e.created_at DESC LIMIT 400`,
          ...params
        );
        const permissions = await all(db,`SELECT e.*, 'admin_grant' AS source_type,p.email AS user_email
          FROM sub_explanation_permissions e LEFT JOIN sub_customer_profiles p ON p.user_id=e.user_id
          WHERE ${where} ORDER BY e.created_at DESC LIMIT 400`,...params);
        entitlements.push(...permissions);
        entitlements.sort((a,b)=>b.created_at-a.created_at);
        return json({ success: true, entitlements });
      }

      if (action === 'admin_grant_access' && method === 'POST') {
        const targetUser = String(body.userId || '').trim();
        if (!targetUser) throw new RequestError('User id required');
        const resourceType = normalizeResourceType(body.resourceType);
        const resourceId = String(body.resourceId || (resourceType === 'all_website' ? '*' : '')).trim();
        if (!resourceType || (!resourceId && resourceType !== 'all_website')) throw new RequestError('Resource required');
        const now = nowMs();
        const days = Number(body.days || 0);
        let expiresAt = body.expiresAt ? (Number(body.expiresAt) || Date.parse(body.expiresAt)) : null;
        if (!expiresAt && days > 0) expiresAt = now + days * 86400000;
        if (expiresAt !== null && !Number.isFinite(expiresAt)) throw new RequestError('Invalid expiry');
        if (['mock_explanation','quiz_explanation'].includes(resourceType)) {
          const id = newId('explain_',16);
          await run(db,`INSERT INTO sub_explanation_permissions
            (id,user_id,resource_type,resource_id,source_id,starts_at,expires_at,status,created_at,updated_at,generation)
            VALUES (?,?,?,?,?,?,?,'active',?,?,?)`,id,targetUser,resourceType,resourceId,admin,now,expiresAt,now,now,commercialGeneration(env));
          await logAudit(db,admin,'access_granted','explanation',id,{userId:targetUser,resourceType,resourceId,expiresAt});
          return json({success:true,entitlementId:id});
        }
        const id = newId('ent_', 16);
        await run(
          db,
          `INSERT INTO sub_entitlements
           (id, user_id, source_type, source_id, resource_type, resource_id, starts_at, expires_at,
            download_allowed, ad_free, status, created_at, updated_at, generation)
           VALUES (?, ?, 'admin_grant', ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
          id, targetUser, admin, resourceType, resourceId || '*', now, expiresAt,
          body.downloadAllowed === false ? 0 : 1, bool(body.adFree) ? 1 : 0, now, now, commercialGeneration(env)
        );
        await logAudit(db, admin, 'access_granted', 'entitlement', id, {
          userId: targetUser, resourceType, resourceId, expiresAt
        });
        await notify(db, targetUser, {
          title: 'Access granted',
          message: `Support granted you access to ${resourceType} content.`,
          type: 'access',
          link: '/my-subscriptions'
        });
        return json({ success: true, entitlementId: id });
      }

      if (action === 'admin_revoke_entitlement' && method === 'POST') {
        const id = String(body.id || '');
        const table = id.startsWith('explain_') ? 'sub_explanation_permissions' : 'sub_entitlements';
        const row = await first(db, 'SELECT * FROM '+table+' WHERE id=?', id);
        if (!row) throw new RequestError('Entitlement not found', 404);
        await run(db, "UPDATE "+table+" SET status='revoked', updated_at=? WHERE id=?", nowMs(), id);
        await logAudit(db, admin, 'access_revoked', 'entitlement', id, { userId: row.user_id });
        return json({ success: true });
      }

      if (action === 'admin_events' && method === 'GET') {
        const limit = clampLimit(url.searchParams.get('limit'), 100, 500);
        const offset = Math.max(0, int(url.searchParams.get('offset'), 0));
        const params = [];
        const conditions = [];

        // Exact-match filters. Auth state is derived from whether a verified UID
        // was attached to the event, so guests can be isolated without a column.
        for (const key of ['event_type', 'user_id', 'category', 'module', 'resource_type', 'status']) {
          const value = url.searchParams.get(key);
          if (value) { conditions.push(`${key}=?`); params.push(value); }
        }
        const authScope = url.searchParams.get('auth');
        if (authScope === 'guest') conditions.push('user_id IS NULL');
        else if (authScope === 'authenticated') conditions.push('user_id IS NOT NULL');

        // Free-text search across identity and resource fields. Uses LIKE only on
        // the already-narrowed, indexed admin query; results stay server-paginated.
        const search = String(url.searchParams.get('q') || url.searchParams.get('search') || '').trim().toLowerCase();
        if (search) {
          conditions.push(`(
            lower(COALESCE(user_id,'')) LIKE ? OR
            lower(COALESCE(user_name,'')) LIKE ? OR
            lower(COALESCE(user_email,'')) LIKE ? OR
            lower(COALESCE(resource_id,'')) LIKE ? OR
            lower(COALESCE(resource_name,'')) LIKE ?
          )`);
          const like = `%${search}%`;
          params.push(like, like, like, like, like);
        }

        const since = url.searchParams.get('from') || url.searchParams.get('since');
        if (since) { conditions.push('timestamp>=?'); params.push(Number(since) || Date.parse(since) || 0); }
        const until = url.searchParams.get('to') || url.searchParams.get('until');
        if (until) { conditions.push('timestamp<=?'); params.push(Number(until) || Date.parse(until) || nowMs()); }

        const where = conditions.length ? conditions.join(' AND ') : '1=1';

        // Authorized CSV export: explicit opt-in, capped so an admin cannot pull
        // the entire table into a browser tab in one click.
        if (url.searchParams.get('format') === 'csv') {
          const rows = await all(
            db,
            `SELECT timestamp, event_type, module, user_id, user_name, user_email, session_id,
                    resource_type, resource_id, resource_name, category, source, status, metadata
             FROM sub_activity_events WHERE ${where} ORDER BY timestamp DESC LIMIT 5000`,
            ...params
          );
          const header = ['timestamp_utc', 'event_type', 'module', 'user_id', 'user_name', 'user_email',
            'session_id', 'resource_type', 'resource_id', 'resource_name', 'category', 'source', 'status', 'metadata'];
          const escape = (value) => {
            const text = value === null || value === undefined ? '' : String(value);
            return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
          };
          const lines = [header.join(',')];
          for (const row of rows) {
            lines.push([
              new Date(Number(row.timestamp || 0)).toISOString(), row.event_type, row.module,
              row.user_id, row.user_name, row.user_email, row.session_id, row.resource_type,
              row.resource_id, row.resource_name, row.category, row.source, row.status, row.metadata
            ].map(escape).join(','));
          }
          await logAudit(db, admin, 'events_exported', 'activity_log', null, { rows: rows.length, search });
          return new Response('\uFEFF' + lines.join('\n'), {
            headers: {
              'content-type': 'text/csv; charset=utf-8',
              'content-disposition': `attachment; filename="loggerx-events-${new Date().toISOString().slice(0, 10)}.csv"`
            }
          });
        }

        const events = await all(
          db,
          `SELECT * FROM sub_activity_events WHERE ${where} ORDER BY timestamp DESC LIMIT ? OFFSET ?`,
          ...params, limit, offset
        );
        const total = await first(db, `SELECT COUNT(*) AS count FROM sub_activity_events WHERE ${where}`, ...params);
        return json({
          success: true,
          events: events.map((e) => ({ ...e, metadata: parseJson(e.metadata, {}) })),
          total: Number(total?.count || 0),
          limit,
          offset
        });
      }

      // Full customer profile for the CRM drawer: identity, dates, sessions,
      // current saved files (authoritative snapshot) separated from historical
      // save/unsave events, plus views, downloads, searches, exam performance,
      // purchases, subscriptions, spending, refunds and recommendations.
      if (action === 'admin_customer_profile' && method === 'GET') {
        const target = String(url.searchParams.get('userId') || url.searchParams.get('id') || '').trim();
        if (!target) throw new RequestError('userId is required');
        const now = nowMs();

        const profile = await first(db, 'SELECT * FROM sub_customer_profiles WHERE user_id=?', target) || { user_id: target };

        const [savedRows, saveHistory, viewRows, downloadRows, searchRows, examRows, orderRows, subs, refunds, sessionsCount] = await Promise.all([
          all(db, 'SELECT * FROM sub_customer_saved_files WHERE user_id=? AND is_saved=1 ORDER BY updated_at DESC LIMIT 500', target),
          all(db, `SELECT event_type, resource_id, resource_name, category, metadata, timestamp
                   FROM sub_activity_events
                   WHERE user_id=? AND event_type IN ('file_saved','file_unsaved','saved_file_added','saved_file_removed')
                   ORDER BY timestamp DESC LIMIT 200`, target),
          all(db, `SELECT resource_id, resource_name, category, COUNT(*) AS count, MAX(timestamp) AS last_at
                   FROM sub_activity_events WHERE user_id=? AND event_type IN ('file_view','file_read')
                   GROUP BY resource_id, resource_name, category ORDER BY last_at DESC LIMIT 100`, target),
          all(db, `SELECT resource_id, resource_name, category, COUNT(*) AS count, MAX(timestamp) AS last_at
                   FROM sub_activity_events WHERE user_id=? AND event_type='file_download'
                   GROUP BY resource_id, resource_name, category ORDER BY last_at DESC LIMIT 100`, target),
          all(db, `SELECT resource_id AS query, COUNT(*) AS count, MAX(timestamp) AS last_at
                   FROM sub_activity_events WHERE user_id=? AND event_type='search_query'
                   GROUP BY resource_id ORDER BY last_at DESC LIMIT 100`, target),
          all(db, `SELECT event_type, resource_id, resource_name, category, status, metadata, timestamp
                   FROM sub_activity_events
                   WHERE user_id=? AND module='exams'
                   ORDER BY timestamp DESC LIMIT 200`, target),
          all(db, 'SELECT * FROM sub_orders WHERE user_id=? ORDER BY created_at DESC LIMIT 200', target),
          all(db, `SELECT s.*, p.name AS plan_name, p.category AS plan_category
                   FROM sub_subscriptions s LEFT JOIN sub_plans p ON p.id=s.plan_id
                   WHERE s.user_id=? ORDER BY s.created_at DESC LIMIT 100`, target),
          all(db, 'SELECT * FROM sub_refunds WHERE user_id=? ORDER BY created_at DESC LIMIT 100', target),
          first(db, 'SELECT COUNT(DISTINCT session_id) AS count FROM sub_activity_events WHERE user_id=? AND session_id IS NOT NULL', target)
        ]);

        const categoryScores = {};
        const subjectScores = {};
        const weights = {
          file_saved: 6, purchase_complete: 5, file_download: 4, mock_complete: 3.5,
          quiz_complete: 3.5, mock_start: 3, quiz_start: 3, file_read: 2, file_view: 1.5,
          search_query: 1, page_view: 0.4
        };
        const recentEvents = await all(
          db,
          `SELECT event_type, category, metadata, timestamp FROM sub_activity_events
           WHERE user_id=? AND timestamp > ? ORDER BY timestamp DESC LIMIT 500`,
          target, now - 90 * 86400000
        );
        for (const ev of recentEvents) {
          const ageDays = Math.max(0, (now - Number(ev.timestamp || now)) / 86400000);
          const weight = (weights[ev.event_type] || 0.5) * Math.exp(-0.08 * ageDays);
          if (ev.category) {
            const key = String(ev.category).toLowerCase();
            categoryScores[key] = (categoryScores[key] || 0) + weight;
          }
          const meta = parseJson(ev.metadata, {});
          if (meta.subject) {
            const key = String(meta.subject).toLowerCase();
            subjectScores[key] = (subjectScores[key] || 0) + weight;
          }
        }

        const timeline = await all(
          db,
          `SELECT event_type, module, resource_type, resource_id, resource_name, category, status, metadata, timestamp
           FROM sub_activity_events WHERE user_id=? ORDER BY timestamp DESC LIMIT 200`,
          target
        );

        const recs = await generateRecommendations(db, { userId: target, limit: 8, now });

        const spending = orderRows
          .filter((o) => ['paid', 'partially_refunded', 'refunded'].includes(o.status))
          .reduce((sum, o) => sum + Number(o.amount || 0), 0);
        const refunded = refunds.reduce((sum, r) => sum + Number(r.amount || 0), 0);

        return json({
          success: true,
          profile: {
            ...profile,
            preferred_categories: arrayFrom(profile.preferred_categories),
            segments: arrayFrom(profile.segments),
            total_sessions: Number(profile.total_sessions || sessionsCount?.count || 0),
            first_seen_at: profile.first_seen_at || null,
            registered_at: profile.registered_at || null,
            last_active_at: profile.last_active_at || null
          },
          stats: {
            total_spend: round2(spending),
            refunded: round2(refunded),
            net_spend: round2(spending - refunded),
            orders: orderRows.length,
            active_subscriptions: subs.filter((s) => ['active', 'trial', 'expiring_soon'].includes(s.status)).length,
            saved_files: savedRows.length,
            viewed_items: viewRows.length,
            downloads: downloadRows.reduce((sum, r) => sum + Number(r.count || 0), 0),
            searches: searchRows.reduce((sum, r) => sum + Number(r.count || 0), 0),
            exams_attempted: examRows.length
          },
          saved_files: savedRows.map((r) => ({
            file_id: r.file_id, file_name: r.file_name, category: r.category,
            saved_at: r.saved_at, updated_at: r.updated_at
          })),
          save_history: saveHistory.map((r) => ({ ...r, metadata: parseJson(r.metadata, {}) })),
          views: viewRows,
          downloads: downloadRows,
          searches: searchRows,
          exams: examRows.map((r) => ({ ...r, metadata: parseJson(r.metadata, {}) })),
          orders: orderRows.map((o) => ({ ...o, snapshot: parseJson(o.snapshot, {}) })),
          subscriptions: subs,
          refunds,
          preferred_categories: Object.entries(categoryScores).sort((a, b) => b[1] - a[1])
            .slice(0, 8).map(([category, score]) => ({ category, score: round2(score) })),
          preferred_subjects: Object.entries(subjectScores).sort((a, b) => b[1] - a[1])
            .slice(0, 8).map(([subject, score]) => ({ subject, score: round2(score) })),
          recommendations: recs.recommendations || recs,
          timeline: timeline.map((e) => ({ ...e, metadata: parseJson(e.metadata, {}) }))
        });
      }

      if (action === 'admin_notifications' && method === 'GET') {
        const notifications = await all(
          db,
          `SELECT n.*, p.email AS user_email FROM sub_notifications n
           LEFT JOIN sub_customer_profiles p ON p.user_id=n.user_id
           ORDER BY n.created_at DESC LIMIT 300`
        );
        return json({ success: true, notifications });
      }

      if (action === 'admin_send_notification' && method === 'POST') {
        const title = String(body.title || '').trim();
        const message = String(body.message || '').trim();
        if (!title || !message) throw new RequestError('Title and message are required');
        const type = String(body.type || 'system').slice(0, 40);
        const link = body.link ? String(body.link).slice(0, 500) : null;
        const target = String(body.userId || 'all');
        let recipients = [];
        if (target === 'all') {
          recipients = await all(db, 'SELECT user_id FROM sub_customer_profiles LIMIT 1000');
        } else {
          recipients = [{ user_id: target }];
        }
        const now = nowMs();
        for (const row of recipients) {
          await run(
            db,
            `INSERT INTO sub_notifications (id, user_id, title, message, type, link, is_read, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
            'notif_admin_' + hashKey(`${row.user_id}|${title}|${now}`), row.user_id, title, message, type, link, now
          );
        }
        await logAudit(db, admin, 'notification_sent', 'notification', null, { target, title, recipients: recipients.length });
        return json({ success: true, recipients: recipients.length });
      }

      if (action === 'admin_audit_logs' && method === 'GET') {
        const logs = await all(db, 'SELECT * FROM sub_audit_logs ORDER BY timestamp DESC LIMIT 500');
        return json({ success: true, logs: logs.map((l) => ({ ...l, details: parseJson(l.details, {}) })) });
      }

      if (action === 'admin_conversion') {
        const overview = await analyticsOverview(db);
        const funnel = await analyticsFunnel(db);
        return json({ success: true, data: { overview, funnel } });
      }
    }

    return json({ error: 'Unsupported operation' }, 400);
  } catch (error) {
    if (error instanceof RequestError) return json({ error: error.message }, error.status || 400);
    console.error('SubscriptionX error:', error);
    return json({ error: 'Subscription service temporarily unavailable' }, 500);
  }
}

export default {
  async scheduled(event, env) {
    if (event.cron === '17 * * * *') {
      if (new Date(event.scheduledTime || Date.now()).getUTCHours() % 3 === 0) {
        await rebuildTrends(env.DB);
      }
      // Bounded maintenance: expire fresh commercial records and release
      // reservations only where Razorpay confirms no payment can be pending.
      await sweepExpired(env.DB, await loadSettings(env.DB), commercialGeneration(env)).catch(() => null);
      await sweepPurchaseReservations(env.DB, env).catch(() => null);
    }
  },
  async fetch(request, env) {
    return handleRequest(request, env);
  }
};
