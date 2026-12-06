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
const round2 = (value) => Math.round(Number(value || 0) * 100) / 100;
const toPaise = (value) => Math.round(Number(value || 0) * 100);
const fromPaise = (value) => Math.round(Number(value || 0)) / 100;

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
    if (!resourceType) return;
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
    if (type === 'all' || id === '*') {
      push('all', '*');
    } else {
      push(type, id);
    }
  }
  return list;
}

function resolveValidityMs(duration, unit) {
  const value = Number(duration || 0);
  if (!Number.isFinite(value) || value <= 0) return 30 * 86400000;
  if (unit === 'months') return value * 30 * 86400000;
  if (unit === 'years') return value * 365 * 86400000;
  if (unit === 'lifetime') return null;
  return value * 86400000;
}

function expiryFrom(duration, unit, base = nowMs()) {
  const ms = resolveValidityMs(duration, unit);
  return ms === null ? null : base + ms;
}

function maxExpiry(a, b) {
  if (a === null || b === null) return null;
  return Math.max(Number(a || 0), Number(b || 0));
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

function verifyGateway(request, env) {
  const secret = env.SUBSCRIPTION_GATEWAY_SECRET;
  if (!secret) return true; // local dev / unit tests only
  const authHeader = request.headers.get('Authorization') || '';
  return timingSafeEqual(authHeader, 'Bearer ' + secret);
}

function actorIds(request, env, body, url) {
  const trustedOnly = Boolean(env.SUBSCRIPTION_GATEWAY_SECRET);
  const userId = request.headers.get('X-User-Id') ||
    (trustedOnly ? null : (body?.userId || url.searchParams.get('userId')));
  const adminId = request.headers.get('X-Admin-Id') ||
    (trustedOnly ? null : (body?.adminId || url.searchParams.get('adminId')));
  return { userId: userId || null, adminId: adminId || null };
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

export async function evaluateAccess(db, {
  userId,
  resourceType,
  resourceId,
  category,
  subject,
  isFreeResource = false
}) {
  const type = normalizeResourceType(resourceType);
  const id = String(resourceId ?? '');

  if (isFreeResource) {
    return {
      allowed: true,
      reason: 'free_content',
      entitlementSource: 'free',
      expiresAt: null,
      downloadAllowed: true,
      adFree: false
    };
  }

  if (!userId) {
    return {
      allowed: false,
      reason: 'login_required',
      entitlementSource: null,
      expiresAt: null,
      downloadAllowed: false,
      adFree: false
    };
  }

  const now = nowMs();

  // 1. Direct individual, package or scope entitlement.
  const direct = await first(
    db,
    `SELECT * FROM sub_entitlements
     WHERE user_id=? AND status='active' AND starts_at<=? AND (expires_at IS NULL OR expires_at>?)
       AND (
         resource_type='all_website' OR
         (resource_type=? AND (resource_id=? OR resource_id='*')) OR
         (resource_type='category' AND lower(resource_id)=lower(?)) OR
         (resource_type='subject' AND lower(resource_id)=lower(?))
       )
     ORDER BY (expires_at IS NULL) DESC, expires_at DESC LIMIT 1`,
    userId, now, now, type, id, category || '', subject || ''
  );

  if (direct) {
    return {
      allowed: true,
      reason: direct.source_type === 'subscription' ? 'active_subscription' : 'active_entitlement',
      entitlementSource: direct.source_type + ':' + direct.source_id,
      expiresAt: direct.expires_at,
      downloadAllowed: Boolean(direct.download_allowed),
      adFree: Boolean(direct.ad_free)
    };
  }

  // 2. Live subscription rules (also covers dynamic packages and plans whose
  //    entitlements were created before a catalog edit).
  const activeSubs = await all(
    db,
    `SELECT s.*, p.plan_type, p.category AS plan_category, p.included_benefits
     FROM sub_subscriptions s
     JOIN sub_plans p ON p.id = s.plan_id
     WHERE s.user_id=? AND s.status IN ('active','trial','expiring_soon')
       AND s.starts_at<=? AND (s.expires_at IS NULL OR s.expires_at>?)`,
    userId, now, now
  );

  for (const sub of activeSubs) {
    if (sub.plan_type === 'complete' || sub.plan_type === 'all_website') {
      return {
        allowed: true,
        reason: 'active_subscription',
        entitlementSource: 'plan:' + sub.plan_id,
        expiresAt: sub.expires_at,
        downloadAllowed: true,
        adFree: true
      };
    }
    if (sub.plan_type === 'category' && String(sub.plan_category || '').toLowerCase() === String(category || '').toLowerCase()) {
      return {
        allowed: true,
        reason: 'active_subscription',
        entitlementSource: 'plan:' + sub.plan_id,
        expiresAt: sub.expires_at,
        downloadAllowed: true,
        adFree: false
      };
    }

    const packages = await all(
      db,
      `SELECT pkg.* FROM sub_packages pkg
       JOIN sub_plan_packages pp ON pp.package_id = pkg.id
       WHERE pp.plan_id=? AND pkg.status='active'`,
      sub.plan_id
    );

    for (const pkg of packages) {
      const included = normalizeContentItems(parseJson(pkg.included_content, []));
      const matches = included.some((item) => {
        if (item.type === 'all_website') return true;
        if (item.type === type && (item.id === id || item.id === '*')) return true;
        if (item.type === 'category' && String(item.id).toLowerCase() === String(category || '').toLowerCase()) return true;
        if (item.type === 'subject' && String(item.id).toLowerCase() === String(subject || '').toLowerCase()) return true;
        return false;
      });
      if (matches) {
        return {
          allowed: true,
          reason: 'subscription_package',
          entitlementSource: 'plan:' + sub.plan_id,
          expiresAt: sub.expires_at,
          downloadAllowed: Boolean(pkg.download_permissions),
          adFree: Boolean(pkg.ad_free_benefits)
        };
      }
    }
  }

  return {
    allowed: false,
    reason: 'subscription_required',
    entitlementSource: null,
    expiresAt: null,
    downloadAllowed: false,
    adFree: false
  };
}

async function grantEntitlements(db, {
  userId,
  sourceType,
  sourceId,
  orderId = null,
  content,
  startsAt,
  expiresAt,
  downloadAllowed = true,
  adFree = false
}) {
  const items = normalizeContentItems(content);
  const granted = [];

  for (const item of items) {
    const existing = await first(
      db,
      `SELECT * FROM sub_entitlements
       WHERE user_id=? AND source_type=? AND source_id=? AND resource_type=? AND resource_id=?
         AND status='active'
       ORDER BY (expires_at IS NULL) DESC, expires_at DESC LIMIT 1`,
      userId, sourceType, sourceId, item.type, item.id
    );

    if (existing) {
      const nextExpiry = maxExpiry(existing.expires_at, expiresAt);
      await run(
        db,
        `UPDATE sub_entitlements
         SET expires_at=?, status='active', download_allowed=?, ad_free=?,
             order_id=COALESCE(order_id, ?), updated_at=?
         WHERE id=?`,
        nextExpiry, downloadAllowed ? 1 : 0, adFree ? 1 : 0, orderId, nowMs(), existing.id
      );
      granted.push({ id: existing.id, resourceType: item.type, resourceId: item.id });
      continue;
    }

    const entitlementId = 'ent_' + hashKey(`${userId}|${sourceId}|${item.type}|${item.id}`);
    await run(
      db,
      `INSERT INTO sub_entitlements
       (id, user_id, source_type, source_id, resource_type, resource_id, starts_at, expires_at,
        download_allowed, ad_free, status, order_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         expires_at=excluded.expires_at, status='active',
         download_allowed=excluded.download_allowed, ad_free=excluded.ad_free,
         order_id=COALESCE(sub_entitlements.order_id, excluded.order_id),
         updated_at=excluded.updated_at`,
      entitlementId, userId, sourceType, sourceId, item.type, item.id, startsAt, expiresAt,
      downloadAllowed ? 1 : 0, adFree ? 1 : 0, orderId, nowMs(), nowMs()
    );
    granted.push({ id: entitlementId, resourceType: item.type, resourceId: item.id });
  }

  return granted;
}

async function sweepExpired(db, settings = null) {
  const now = nowMs();
  const soonDays = Number(settings?.expiring_soon_days || 7);
  await run(
    db,
    `UPDATE sub_subscriptions SET status='expired', updated_at=?
     WHERE status IN ('active','trial','expiring_soon') AND is_lifetime=0
       AND expires_at IS NOT NULL AND expires_at<=?`,
    now, now
  );
  await run(
    db,
    `UPDATE sub_entitlements SET status='expired', updated_at=?
     WHERE status='active' AND expires_at IS NOT NULL AND expires_at<=?`,
    now, now
  );
  await run(
    db,
    `UPDATE sub_subscriptions SET status='expiring_soon', updated_at=?
     WHERE status IN ('active','trial') AND is_lifetime=0
       AND expires_at IS NOT NULL AND expires_at>? AND expires_at<=?`,
    now, now, now + soonDays * 86400000
  );
}

// ---------------------------------------------------------------------------
// Razorpay
// ---------------------------------------------------------------------------

function razorpayCredentials(env) {
  const keyId = env.RAZORPAY_KEY_ID;
  const keySecret = env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new RequestError('Payment gateway is not configured', 503);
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
  if (payment?.status !== 'authorized') return payment;
  try {
    return await razorpayRequest(env, `/payments/${encodeURIComponent(payment.id)}/capture`, {
      method: 'POST',
      body: { amount: payment.amount, currency: payment.currency || 'INR' }
    });
  } catch {
    return payment;
  }
}

// ---------------------------------------------------------------------------
// Fulfillment
// ---------------------------------------------------------------------------

async function grantForOrder(db, order, now, settings) {
  const snapshot = parseJson(order.snapshot, {});
  const userId = order.user_id;

  if (order.item_type === 'plan') {
    const plan = await first(db, 'SELECT * FROM sub_plans WHERE id=?', order.item_id);
    if (!plan) throw new RequestError('Plan no longer exists', 409);

    const existingForOrder = await first(db, 'SELECT * FROM sub_subscriptions WHERE order_id=? LIMIT 1', order.id);
    if (existingForOrder) {
      return { subscriptionId: existingForOrder.id, expiresAt: existingForOrder.expires_at, granted: [] };
    }

    const activeCurrent = await first(
      db,
      `SELECT MAX(expires_at) AS expires_at FROM sub_subscriptions
       WHERE user_id=? AND plan_id=? AND status IN ('active','trial','expiring_soon') AND is_lifetime=0
         AND expires_at IS NOT NULL`,
      userId, plan.id
    );
    const base = Math.max(now, Number(activeCurrent?.expires_at || 0));
    const expiresAt = bool(plan.is_lifetime) ? null : expiryFrom(plan.validity_duration, plan.validity_unit, base);
    const subscriptionId = 'sub_' + hashKey(order.id + '|' + userId + '|' + plan.id);

    await run(
      db,
      `INSERT INTO sub_subscriptions
       (id, user_id, plan_id, plan_version_id, status, starts_at, expires_at, is_lifetime, auto_renew, order_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'active', ?, ?, ?, 0, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         status='active', expires_at=excluded.expires_at, updated_at=excluded.updated_at`,
      subscriptionId, userId, plan.id, plan.active_version_id || null,
      now, expiresAt, bool(plan.is_lifetime) ? 1 : 0, order.id, now, now
    );

    const content = [];
    if (plan.plan_type === 'complete' || plan.plan_type === 'all_website') {
      content.push({ type: 'all', id: '*' });
    } else if (plan.plan_type === 'category' && plan.category) {
      content.push({ type: 'category', id: plan.category });
    }

    const packages = await all(
      db,
      `SELECT pkg.* FROM sub_packages pkg
       JOIN sub_plan_packages pp ON pp.package_id = pkg.id
       WHERE pp.plan_id=? AND pkg.status='active'`,
      plan.id
    );

    for (const pkg of packages) {
      const items = normalizeContentItems(parseJson(pkg.included_content, []));
      if (items.length) {
        content.push(...items);
      } else if (pkg.inclusion_mode === 'dynamic' && plan.category) {
        content.push({ type: 'category', id: plan.category });
      }
    }

    const granted = await grantEntitlements(db, {
      userId,
      sourceType: 'subscription',
      sourceId: subscriptionId,
      orderId: order.id,
      content,
      startsAt: now,
      expiresAt,
      downloadAllowed: true,
      adFree: plan.plan_type === 'complete' || bool(plan.is_lifetime)
    });

    return { subscriptionId, expiresAt, granted, plan, snapshot, settings };
  }

  if (order.item_type === 'package') {
    const pkg = await first(db, 'SELECT * FROM sub_packages WHERE id=?', order.item_id);
    if (!pkg) throw new RequestError('Package no longer exists', 409);

    const activeCurrent = await first(
      db,
      `SELECT MAX(expires_at) AS expires_at FROM sub_entitlements
       WHERE user_id=? AND source_type='package' AND source_id=? AND status='active' AND expires_at IS NOT NULL`,
      userId, pkg.id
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
      downloadAllowed: bool(pkg.download_permissions),
      adFree: bool(pkg.ad_free_benefits)
    });

    return { packageId: pkg.id, expiresAt, granted, package: pkg, snapshot, settings };
  }

  throw new RequestError('Unsupported order item type', 400);
}

async function insertProfileEvent(db, { userId, eventType, module = 'commerce', metadata = {} }) {
  await run(
    db,
    `INSERT INTO sub_activity_events
     (id, event_type, schema_version, user_id, module, source, metadata, timestamp)
     VALUES (?, ?, 'v1', ?, ?, 'server', ?, ?)`,
    newId('evt_'), eventType, userId || null, module, JSON.stringify(metadata), Date.now()
  );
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
  if (order.status === 'paid') {
    return { alreadyPaid: true, orderId: order.id, amount: order.amount };
  }

  const now = nowMs();
  const existingPayment = await first(
    db,
    'SELECT * FROM sub_payments WHERE razorpay_payment_id=?',
    paymentId
  );
  if (existingPayment && existingPayment.order_id !== order.id) {
    throw new RequestError('Payment already used for another order', 409);
  }
  if (!existingPayment) {
    await run(
      db,
      `INSERT INTO sub_payments
       (id, order_id, razorpay_payment_id, razorpay_signature, amount, currency, method, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'INR', ?, ?, ?)`,
      newId('subpay_'), order.id, paymentId, signature, order.amount,
      method, paymentStatus, now
    );
  }

  const settings = await loadSettings(db);
  const grant = await grantForOrder(db, order, now, settings);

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
      }
    }
  }

  await run(
    db,
    `UPDATE sub_orders
     SET status='paid', razorpay_payment_id=?, fulfilled_at=COALESCE(fulfilled_at, ?), updated_at=?
     WHERE id=?`,
    paymentId, now, now, order.id
  );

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
     VALUES (?, ?, 'Payment successful', ?, 'payment', '/my-subscriptions', 0, ?)
     ON CONFLICT(id) DO NOTHING`,
    'notif_pay_' + order.id, order.user_id,
    `Your purchase was verified. ${grant.subscriptionId ? 'Your subscription is now active.' : 'Your content access is now active.'}`,
    now
  );

  await insertProfileEvent(db, {
    userId: order.user_id,
    eventType: 'purchase_complete',
    metadata: {
      order_id: order.id,
      payment_id: paymentId,
      item_type: order.item_type,
      item_id: order.item_id,
      amount: order.amount
    }
  });

  return {
    alreadyPaid: false,
    orderId: order.id,
    paymentId,
    amount: order.amount,
    subscriptionId: grant.subscriptionId || null,
    packageId: grant.packageId || null,
    expiresAt: grant.expiresAt ?? null,
    entitlements: grant.granted?.length || 0
  };
}

// ---------------------------------------------------------------------------
// Recommendations
// ---------------------------------------------------------------------------

export async function generateRecommendations(db, { userId, limit = 8, now = nowMs() }) {
  let userEvents = [];
  if (userId) {
    userEvents = await all(
      db,
      `SELECT category, resource_type, resource_id, event_type, timestamp, metadata
       FROM sub_activity_events
       WHERE user_id=? AND timestamp > ?
       ORDER BY timestamp DESC LIMIT 200`,
      userId, now - 45 * 86400000
    );
  }

  const categoryScores = {};
  const subjectScores = {};
  const eventWeights = {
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

  for (const ev of userEvents) {
    const ageDays = Math.max(0, (now - Number(ev.timestamp || now)) / 86400000);
    const decay = Math.exp(-0.08 * ageDays);
    const weight = (eventWeights[ev.event_type] || 0.5) * decay;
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

  const topCategories = Object.entries(categoryScores)
    .sort((a, b) => b[1] - a[1])
    .map(([category, score]) => ({ category, score: round2(score) }));

  const topSubjects = Object.entries(subjectScores)
    .sort((a, b) => b[1] - a[1])
    .map(([subject, score]) => ({ subject, score: round2(score) }));

  const packages = await all(
    db,
    `SELECT p.*,
       (SELECT COUNT(*) FROM sub_orders o WHERE o.item_type='package' AND o.item_id=p.id AND o.status='paid') AS sales
     FROM sub_packages p
     WHERE p.status='active' AND p.visibility='public'
     ORDER BY p.is_featured DESC, p.display_order ASC LIMIT 40`
  );
  const plans = await all(
    db,
    `SELECT p.*,
       (SELECT COUNT(*) FROM sub_orders o WHERE o.item_type='plan' AND o.item_id=p.id AND o.status='paid') AS sales
     FROM sub_plans p
     WHERE p.status='active' AND p.visibility='public'
     ORDER BY p.is_featured DESC, p.display_order ASC LIMIT 40`
  );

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
  const events = await all(
    db,
    `SELECT event_type, resource_type, resource_id, category, user_id, timestamp, metadata
     FROM sub_activity_events
     WHERE event_type IN ('file_view','file_read','file_download','search_query')
       AND timestamp>=?
     ORDER BY timestamp DESC LIMIT 5000`,
    Date.now() - 60 * 86400000
  );
  const files = {};
  const categories = {};
  const searches = {};
  for (const ev of events) {
    if (ev.event_type === 'search_query') {
      const query = String(parseJson(ev.metadata, {}).search_query || '').trim().toLowerCase();
      if (query) searches[query] = (searches[query] || 0) + 1;
    } else {
      const key = ev.resource_id || 'unknown';
      if (!files[key]) files[key] = { resource_id: key, type: ev.resource_type, views: 0, reads: 0, downloads: 0, users: new Set() };
      if (ev.event_type === 'file_view') files[key].views += 1;
      if (ev.event_type === 'file_read') files[key].reads += 1;
      if (ev.event_type === 'file_download') files[key].downloads += 1;
      if (ev.user_id) files[key].users.add(ev.user_id);
      if (ev.category) categories[ev.category] = (categories[ev.category] || 0) + 1;
    }
  }
  const topFiles = Object.values(files)
    .map((f) => ({ ...f, uniqueUsers: f.users.size, users: undefined }))
    .sort((a, b) => (b.views + b.reads + b.downloads) - (a.views + a.reads + a.downloads))
    .slice(0, 25);
  const topCategories = Object.entries(categories).map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count).slice(0, 20);
  const topSearches = Object.entries(searches).map(([query, count]) => ({ query, count })).sort((a, b) => b.count - a.count).slice(0, 25);
  return { topFiles, topCategories, topSearches };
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
    { key: 'visitors', event: 'page_view' },
    { key: 'content', event: 'file_view' },
    { key: 'search', event: 'search_query' },
    { key: 'checkout', event: 'checkout_start' },
    { key: 'purchase', event: 'purchase_complete' }
  ];
  const result = [];
  for (const step of steps) {
    const row = await first(
      db,
      `SELECT COUNT(DISTINCT COALESCE(user_id, session_id)) AS users
       FROM sub_activity_events WHERE event_type=? AND timestamp>=?`,
      step.event, since
    );
    result.push({ step: step.key, users: Number(row?.users || 0) });
  }
  const orders = await first(db, 'SELECT COUNT(*) AS count FROM sub_orders WHERE created_at>=?', since);
  const paid = await first(db, "SELECT COUNT(*) AS count FROM sub_orders WHERE status='paid' AND created_at>=?", since);
  result.push({ step: 'orders_created', users: Number(orders?.count || 0) });
  result.push({ step: 'orders_paid', users: Number(paid?.count || 0) });

  for (let i = 1; i < result.length; i += 1) {
    const previous = result[i - 1].users;
    result[i].conversion = previous ? round2((result[i].users / previous) * 100) : 0;
  }
  if (result[0]) result[0].conversion = 100;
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
  const validityUnit = ['days', 'months', 'years', 'lifetime'].includes(body.validity_unit) ? body.validity_unit : 'days';
  const plan = {
    id,
    name,
    description: String(body.description || ''),
    icon: String(body.icon || ''),
    category: String(body.category || 'website'),
    plan_type: ['complete', 'category', 'custom', 'all_website'].includes(body.plan_type) ? body.plan_type : 'custom',
    original_price: round2(body.original_price || 0),
    selling_price: round2(body.selling_price || 0),
    validity_duration: Math.max(1, int(body.validity_duration, 30)),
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

async function savePackage(db, adminId, body) {
  const id = body.id || newId('pkg_', 12);
  const name = String(body.name || '').trim();
  if (!name) throw new RequestError('Package name is required');
  const existing = await first(db, 'SELECT * FROM sub_packages WHERE id=?', id);
  const now = nowMs();
  const validityUnit = ['days', 'months', 'years', 'lifetime'].includes(body.validity_unit) ? body.validity_unit : 'days';
  const content = normalizeContentItems(body.included_content || []).map((item) => ({ type: item.type, id: item.id }));

  await run(
    db,
    `INSERT INTO sub_packages
     (id, name, description, thumbnail, original_price, selling_price, currency,
      validity_duration, validity_unit, is_lifetime, is_featured, display_order, status, visibility,
      inclusion_mode, included_content, excluded_content, ad_free_benefits, download_permissions,
      created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name=excluded.name, description=excluded.description, thumbnail=excluded.thumbnail,
       original_price=excluded.original_price, selling_price=excluded.selling_price,
       validity_duration=excluded.validity_duration, validity_unit=excluded.validity_unit,
       is_lifetime=excluded.is_lifetime, is_featured=excluded.is_featured,
       display_order=excluded.display_order, status=excluded.status, visibility=excluded.visibility,
       inclusion_mode=excluded.inclusion_mode, included_content=excluded.included_content,
       excluded_content=excluded.excluded_content, ad_free_benefits=excluded.ad_free_benefits,
       download_permissions=excluded.download_permissions, updated_at=excluded.updated_at`,
    id, name, String(body.description || ''), String(body.thumbnail || ''),
    round2(body.original_price || 0), round2(body.selling_price || 0),
    Math.max(1, int(body.validity_duration, 30)), validityUnit,
    bool(body.is_lifetime) || validityUnit === 'lifetime' ? 1 : 0,
    bool(body.is_featured) ? 1 : 0, int(body.display_order, 0),
    ['active', 'inactive', 'archived'].includes(body.status) ? body.status : 'active',
    body.visibility === 'hidden' ? 'hidden' : 'public',
    body.inclusion_mode === 'dynamic' ? 'dynamic' : 'static',
    JSON.stringify(content),
    JSON.stringify(Array.isArray(body.excluded_content) ? body.excluded_content : []),
    bool(body.ad_free_benefits) ? 1 : 0,
    body.download_permissions === false ? 0 : 1,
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
  const entity = payload.payload?.payment?.entity || payload.payload?.refund?.entity || {};
  const now = nowMs();

  try {
    if (['payment.captured', 'payment.authorized'].includes(event)) {
      const order = await first(db, 'SELECT * FROM sub_orders WHERE razorpay_order_id=?', entity.order_id);
      if (!order) return json({ success: true, ignored: 'unknown_order' });
      if (Number(entity.amount) !== toPaise(order.amount)) {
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
      await fulfillOrder(db, env, order, {
        paymentId: entity.id,
        signature: null,
        method: payment.method || entity.method || 'razorpay',
        paymentStatus: 'captured'
      });
      return json({ success: true, handled: event });
    }

    if (event === 'payment.failed') {
      const order = await first(db, 'SELECT * FROM sub_orders WHERE razorpay_order_id=?', entity.order_id);
      if (order) {
        await run(db, "UPDATE sub_orders SET status='failed', updated_at=? WHERE id=? AND status!='paid'", now, order.id);
        const existingPayment = await first(db, 'SELECT id FROM sub_payments WHERE razorpay_payment_id=?', entity.id);
        if (!existingPayment) {
          await run(
            db,
            `INSERT INTO sub_payments (id, order_id, razorpay_payment_id, amount, currency, method, status, created_at)
             VALUES (?, ?, ?, ?, 'INR', ?, 'failed', ?)`,
            newId('subpay_'), order.id, entity.id, order.amount, entity.method || 'razorpay', now
          );
        }
        await notify(db, order.user_id, {
          title: 'Payment failed',
          message: 'Your payment could not be completed. No access was granted.',
          type: 'payment',
          link: '/subscriptionx'
        });
      }
      return json({ success: true, handled: event });
    }

    if (['refund.created', 'refund.processed'].includes(event)) {
      const refund = await first(db, 'SELECT * FROM sub_refunds WHERE razorpay_refund_id=?', entity.id);
      if (refund) {
        await run(db, 'UPDATE sub_refunds SET status=? WHERE id=?', entity.status || 'processed', refund.id);
      }
      return json({ success: true, handled: event });
    }

    return json({ success: true, ignored: event || 'unknown_event' });
  } catch (error) {
    console.error('Webhook handling error:', error);
    return json({ error: 'Webhook processing failed' }, 500);
  }
}

async function handleRequest(request, env) {
  const db = env.DB;
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || '';
  const method = request.method;

  // Razorpay webhooks are authenticated by their own HMAC signature, not by
  // the internal gateway secret (Razorpay cannot send our Bearer token).
  if (action === 'razorpay_webhook') return handleWebhook(request, env, db);

  if (!verifyGateway(request, env)) return json({ error: 'Unauthorized gateway' }, 401);

  let body = {};
  if (['POST', 'PUT', 'PATCH'].includes(method)) {
    body = await request.json().catch(() => null);
    if (body === null) return json({ error: 'Invalid JSON body' }, 400);
  }

  const { userId, adminId } = actorIds(request, env, body, url);

  try {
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

    if (method === 'GET' && action === 'plans') {
      const plans = await all(
        db,
        `SELECT p.*,
          (SELECT json_group_array(json_object('id', pkg.id, 'name', pkg.name, 'inclusion_mode', pkg.inclusion_mode))
           FROM sub_packages pkg JOIN sub_plan_packages pp ON pp.package_id = pkg.id
           WHERE pp.plan_id = p.id) AS packages
         FROM sub_plans p
         WHERE p.status='active' AND p.visibility='public'
         ORDER BY p.display_order ASC, p.selling_price ASC`
      );
      const now = nowMs();
      return json({
        success: true,
        plans: plans
          .filter((plan) => {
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

    if (method === 'GET' && action === 'packages') {
      const packages = await all(
        db,
        `SELECT * FROM sub_packages WHERE status='active' AND visibility='public'
         ORDER BY is_featured DESC, display_order ASC`
      );
      return json({
        success: true,
        packages: packages.map((pkg) => ({
          ...pkg,
          included_content: arrayFrom(pkg.included_content),
          excluded_content: arrayFrom(pkg.excluded_content),
          is_lifetime: bool(pkg.is_lifetime),
          is_featured: bool(pkg.is_featured),
          ad_free_benefits: bool(pkg.ad_free_benefits),
          download_permissions: bool(pkg.download_permissions)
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

    if (method === 'POST' && action === 'evaluate_access') {
      const decision = await evaluateAccess(db, { ...body, userId: userId || body.userId });
      return json({ success: true, decision });
    }

    if (method === 'GET' && action === 'recommendations') {
      const recs = await generateRecommendations(db, { userId: userId || url.searchParams.get('userId') });
      return json({ success: true, recommendations: recs });
    }

    // ------------------------------------------------------------------
    // LoggerX
    // ------------------------------------------------------------------
    if (method === 'POST' && action === 'log_event') {
      const events = (Array.isArray(body) ? body : [body]).slice(0, 50);
      let ingested = 0;
      const now = nowMs();

      for (const ev of events) {
        if (!ev || typeof ev !== 'object') continue;
        const eventType = String(ev.event_type || '').trim().slice(0, 80);
        const module = String(ev.module || '').trim().slice(0, 60);
        if (!eventType || !module) continue;

        const eventUserId = userId || (env.SUBSCRIPTION_GATEWAY_SECRET ? null : ev.user_id) || null;
        const eventKey = ev.event_id ? String(ev.event_id).slice(0, 120) : null;
        const id = newId('evt_', 18);
        const metadata = ev.metadata && typeof ev.metadata === 'object' ? ev.metadata : {};

        const result = await run(
          db,
          `INSERT INTO sub_activity_events
           (id, event_type, schema_version, user_id, session_id, resource_type, resource_id,
            category, module, source, metadata, timestamp, event_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(event_key) DO NOTHING`,
          id, eventType, String(ev.schema_version || 'v1').slice(0, 12),
          eventUserId, ev.session_id ? String(ev.session_id).slice(0, 120) : null,
          ev.resource_type ? String(ev.resource_type).slice(0, 40) : null,
          ev.resource_id ? String(ev.resource_id).slice(0, 160) : null,
          ev.category ? String(ev.category).slice(0, 80) : null,
          module, String(ev.source || 'web').slice(0, 40),
          JSON.stringify(metadata).slice(0, 4000),
          Number(ev.timestamp) || now, eventKey
        );

        if (Number(result?.meta?.changes || 0) > 0) {
          ingested += 1;
          if (eventUserId) {
            await run(
              db,
              `INSERT INTO sub_customer_profiles (user_id, email, name, last_active_at, updated_at)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(user_id) DO UPDATE SET
                 email=COALESCE(excluded.email, sub_customer_profiles.email),
                 name=COALESCE(excluded.name, sub_customer_profiles.name),
                 last_active_at=excluded.last_active_at,
                 updated_at=excluded.updated_at`,
              eventUserId,
              ev.user_email ? String(ev.user_email).slice(0, 200) : null,
              ev.user_name ? String(ev.user_name).slice(0, 120) : null,
              now, now
            );
          }
        }
      }

      return json({ success: true, ingested });
    }

    // ------------------------------------------------------------------
    // Customer endpoints
    // ------------------------------------------------------------------
    if (action === 'create_order' && method === 'POST') {
      const uid = requireUser(userId);
      const itemType = body.itemType === 'package' ? 'package' : 'plan';
      const itemTable = itemType === 'package' ? 'sub_packages' : 'sub_plans';
      const itemId = String(body.itemId || '');
      const item = await first(db, `SELECT * FROM ${itemTable} WHERE id=? AND status='active'`, itemId);
      if (!item) throw new RequestError('Item is not available', 404);
      if (item.visibility === 'hidden') throw new RequestError('Item is not available', 404);
      if (!isActiveWindow(item)) throw new RequestError('Item is not available', 404);

      const price = round2(item.selling_price);
      if (price < 0) throw new RequestError('Invalid price', 400);

      let discount = 0;
      let coupon = null;
      const couponCode = String(body.couponCode || '').trim().toUpperCase();
      if (couponCode) {
        const validation = await validateCoupon(db, {
          code: couponCode, itemType, itemId, price, userId: uid
        });
        if (!validation.valid) throw new RequestError(validation.reason, 400);
        discount = validation.discount;
        coupon = validation.coupon;
      }

      const finalAmount = round2(Math.max(0, price - discount));
      const orderId = newId('subord_', 18);
      const now = nowMs();
      const snapshot = {
        name: item.name,
        itemType,
        itemId,
        originalPrice: price,
        discountAmount: discount,
        finalAmount,
        couponCode: coupon?.code || null
      };

      if (finalAmount === 0) {
        await run(
          db,
          `INSERT INTO sub_orders
           (id, user_id, item_type, item_id, amount, currency, discount_amount, coupon_code,
            status, snapshot, created_at, updated_at)
           VALUES (?, ?, ?, ?, 0, 'INR', ?, ?, 'created', ?, ?, ?)`,
          orderId, uid, itemType, itemId, discount, coupon?.code || null, JSON.stringify(snapshot), now, now
        );
        const result = await fulfillOrder(db, env, {
          id: orderId, user_id: uid, item_type: itemType, item_id: itemId,
          amount: 0, discount_amount: discount, coupon_code: coupon?.code || null,
          snapshot: JSON.stringify(snapshot), status: 'created'
        }, { paymentId: 'free_' + orderId, method: 'free', paymentStatus: 'free' });
        await insertProfileEvent(db, { userId: uid, eventType: 'checkout_start', metadata: { order_id: orderId, item_type: itemType, item_id: itemId } });
        return json({ success: true, order: { id: orderId, amount: 0, free: true, ...result } });
      }

      if (finalAmount < 1) throw new RequestError('Order amount is too small', 400);

      const gatewayOrder = await createRazorpayOrder(env, {
        amountPaise: toPaise(finalAmount),
        receipt: orderId,
        notes: { orderId, userId: uid, itemType, itemId }
      });

      await run(
        db,
        `INSERT INTO sub_orders
         (id, user_id, razorpay_order_id, item_type, item_id, amount, currency, discount_amount,
          coupon_code, status, snapshot, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, ?, 'created', ?, ?, ?)`,
        orderId, uid, gatewayOrder.order.id, itemType, itemId, finalAmount, discount,
        coupon?.code || null, JSON.stringify(snapshot), now, now
      );

      await insertProfileEvent(db, {
        userId: uid, eventType: 'checkout_start',
        metadata: { order_id: orderId, item_type: itemType, item_id: itemId, amount: finalAmount }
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

      let payment = await fetchRazorpayPayment(env, paymentId);
      payment = await captureIfAuthorized(env, payment);
      if (payment?.order_id !== razorpayOrderId) throw new RequestError('Payment is for a different order', 409);
      if (Number(payment?.amount) !== toPaise(order.amount)) throw new RequestError('Payment amount mismatch', 409);
      if (!['captured', 'authorized'].includes(payment?.status)) throw new RequestError('Payment is not captured', 409);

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
        return json({ success: true, alreadyPaid: true, orderId: order.id, amount: order.amount });
      }
      if (!order.razorpay_order_id) throw new RequestError('Order has no gateway order', 409);

      let payment = await fetchRazorpayPayment(env, String(body.paymentId || ''));
      payment = await captureIfAuthorized(env, payment);
      if (payment?.order_id !== order.razorpay_order_id) throw new RequestError('Payment is for a different order', 409);
      if (Number(payment?.amount) !== toPaise(order.amount)) throw new RequestError('Payment amount mismatch', 409);
      if (!['captured', 'authorized'].includes(payment?.status)) throw new RequestError('Payment is not captured', 409);

      const result = await fulfillOrder(db, env, order, {
        paymentId: payment.id,
        method: payment?.method || 'razorpay',
        paymentStatus: payment?.status || 'captured'
      });
      return json({ success: true, ...result });
    }

    if (action === 'my_subscriptions' && method === 'GET') {
      const uid = requireUser(userId || url.searchParams.get('userId'));
      const settings = await loadSettings(db);
      await sweepExpired(db, settings);
      const subs = await all(
        db,
        `SELECT s.*, p.name AS plan_name, p.category AS plan_category, p.included_benefits,
                p.plan_type, p.is_lifetime AS plan_lifetime
         FROM sub_subscriptions s JOIN sub_plans p ON p.id = s.plan_id
         WHERE s.user_id=? ORDER BY s.created_at DESC`,
        uid
      );
      const entitlements = await all(
        db,
        `SELECT * FROM sub_entitlements
         WHERE user_id=? AND status='active' AND (expires_at IS NULL OR expires_at > ?)
         ORDER BY (expires_at IS NULL) DESC, expires_at ASC`,
        uid, nowMs()
      );
      const orders = await all(
        db,
        `SELECT * FROM sub_orders WHERE user_id=? AND status='paid' ORDER BY created_at DESC LIMIT 50`,
        uid
      );
      const unread = await first(db, 'SELECT COUNT(*) AS count FROM sub_notifications WHERE user_id=? AND is_read=0', uid);
      const purchases = await all(
        db,
        `SELECT * FROM sub_entitlements
         WHERE user_id=? AND source_type IN ('package','individual') AND status='active'
           AND (expires_at IS NULL OR expires_at > ?)
         ORDER BY created_at DESC`,
        uid, nowMs()
      );
      return json({
        success: true,
        subscriptions: subs.map((s) => ({
          ...s,
          included_benefits: arrayFrom(s.included_benefits),
          is_lifetime: bool(s.is_lifetime)
        })),
        entitlements: entitlements.map((e) => ({
          ...e,
          download_allowed: bool(e.download_allowed),
          ad_free: bool(e.ad_free)
        })),
        purchases: purchases.map((p) => ({ ...p, download_allowed: bool(p.download_allowed), ad_free: bool(p.ad_free) })),
        orders: orders.map((o) => ({ ...o, snapshot: parseJson(o.snapshot, {}) })),
        unreadNotifications: Number(unread?.count || 0)
      });
    }

    if (action === 'my_purchases' && method === 'GET') {
      const uid = requireUser(userId || url.searchParams.get('userId'));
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
      const uid = requireUser(userId || url.searchParams.get('userId'));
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

      if (action === 'admin_settings' && method === 'GET') {
        return json({ success: true, settings: await loadSettings(db) });
      }

      if (action === 'admin_save_settings' && method === 'POST') {
        const allowed = ['storefront_enabled', 'support_email', 'currency', 'expiring_soon_days', 'refund_window_days', 'recommendation_weights'];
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
        await sweepExpired(db, await loadSettings(db));
        let data;
        if (section === 'overview') data = await analyticsOverview(db);
        else if (section === 'revenue') data = await analyticsRevenue(db);
        else if (section === 'crm') data = await analyticsCrm(db);
        else if (section === 'content') data = await analyticsContent(db);
        else if (section === 'exams') data = await analyticsExams(db);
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
            excluded_content: arrayFrom(pkg.excluded_content)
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

      if (action === 'admin_catalog' && method === 'GET') {
        const base = env.CATALOG_API_URL || 'https://onlibry-main-api.mdhabibul12212141.workers.dev';
        const [files, tests, quizzes] = await Promise.allSettled([
          fetch(`${base}/api/files?page=1&limit=500`, { signal: AbortSignal.timeout(12000) }).then((r) => r.json()),
          fetch(`${base}/api/mock-tests`, { signal: AbortSignal.timeout(12000) }).then((r) => r.json()),
          fetch(`${base}/api/quizzes`, { signal: AbortSignal.timeout(12000) }).then((r) => r.json())
        ]);
        const fileItems = files.status === 'fulfilled' ? (files.value.files || []) : [];
        const testItems = tests.status === 'fulfilled' ? (tests.value.tests || []) : [];
        const quizItems = quizzes.status === 'fulfilled' ? (quizzes.value.quizzes || []) : [];
        const categories = new Set();
        for (const item of [...fileItems, ...testItems, ...quizItems]) {
          if (item.category) categories.add(item.category);
        }
        return json({
          success: true,
          catalog: {
            files: fileItems.map((f) => ({ type: 'file', id: String(f.id), name: f.display_name || f.name, category: f.category })),
            mocktests: testItems.map((t) => ({ type: 'mock', id: String(t.id), name: t.display_name || t.name, category: t.category })),
            quizzes: quizItems.map((q) => ({ type: 'quiz', id: String(q.id), name: q.display_name || q.name, category: q.category })),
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
          await run(db, 'UPDATE sub_subscriptions SET expires_at=?, is_lifetime=?, status=?, updated_at=? WHERE id=?',
            expiresAt, expiresAt === null ? 1 : 0, 'active', now, subId);
          await run(
            db,
            `UPDATE sub_entitlements SET expires_at=?, updated_at=?
             WHERE source_type='subscription' AND source_id=? AND status='active'`,
            expiresAt, now, subId
          );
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
        const id = newId('ent_', 16);
        await run(
          db,
          `INSERT INTO sub_entitlements
           (id, user_id, source_type, source_id, resource_type, resource_id, starts_at, expires_at,
            download_allowed, ad_free, status, created_at, updated_at)
           VALUES (?, ?, 'admin_grant', ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
          id, targetUser, admin, resourceType, resourceId || '*', now, expiresAt,
          body.downloadAllowed === false ? 0 : 1, bool(body.adFree) ? 1 : 0, now, now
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
        const row = await first(db, 'SELECT * FROM sub_entitlements WHERE id=?', id);
        if (!row) throw new RequestError('Entitlement not found', 404);
        await run(db, "UPDATE sub_entitlements SET status='revoked', updated_at=? WHERE id=?", nowMs(), id);
        await logAudit(db, admin, 'access_revoked', 'entitlement', id, { userId: row.user_id });
        return json({ success: true });
      }

      if (action === 'admin_events' && method === 'GET') {
        const limit = clampLimit(url.searchParams.get('limit'), 100, 500);
        const offset = Math.max(0, int(url.searchParams.get('offset'), 0));
        const params = [];
        const conditions = [];
        for (const key of ['event_type', 'user_id', 'category', 'module', 'resource_type']) {
          const value = url.searchParams.get(key);
          if (value) { conditions.push(`${key}=?`); params.push(value); }
        }
        const since = url.searchParams.get('since');
        if (since) { conditions.push('timestamp>=?'); params.push(Number(since) || Date.parse(since) || 0); }
        const where = conditions.length ? conditions.join(' AND ') : '1=1';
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
  async fetch(request, env) {
    return handleRequest(request, env);
  }
};
