// src/services/loggerService.js - LoggerX only
//
// LoggerX is the single authoritative activity system. Google Sheets activity
// logging has been retired. Every event is queued in memory, batched, retried
// with backoff, and sent to /api/loggerx (Vercel proxy -> Cloudflare Worker ->
// D1). Logging is always non-blocking: it must never break a user flow.
//
// Identity is never taken from the browser: the proxy verifies the Firebase ID
// token and forwards X-User-Id / X-User-Name / X-User-Email to the Worker.
// Guests simply send no token and are stored as anonymous sessions.

import { auth } from '../config/firebase';
import { observeGuestEvent } from '../algorithmx/guest';

const LOGGERX_API_URL = '/api/loggerx';
const MAX_QUEUE = 200;
const MAX_BATCH = 20;
const FLUSH_DELAY_MS = 2500;
const MAX_RETRY_DELAY_MS = 60000;
const QUEUE_KEY = 'onlibry:loggerx:pending';
const VISITOR_KEY = 'onlibry:visitor_id';

// Pages that would create noise (admin tooling, auth hand-off, error pages).
const IGNORED_PATH_PREFIXES = ['/admin', '/login', '/register', '/reset-password'];

let sessionId = null;
let fallbackVisitorId = null;
let pageViewStartTime = null;
let currentPagePath = null;
let currentPageTitle = null;
let currentOwner;
const startedSessions = new Set();

let queue = [];
try {
  const stored = JSON.parse(sessionStorage.getItem(QUEUE_KEY) || '[]');
  if (Array.isArray(stored)) queue = stored.filter(item => item?.event?.event_id).slice(-MAX_QUEUE);
} catch { /* storage can be disabled */ }
let sending = [];
let flushTimer = null;
let flushing = false;
let retryCount = 0;

function randomId() {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  } catch { /* ignore */ }
  return `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function getSessionId() {
  if (sessionId) return sessionId;
  try {
    const existing = sessionStorage.getItem('loggerx_session_id');
    if (existing) {
      sessionId = existing;
      return sessionId;
    }
  } catch { /* ignore */ }
  sessionId = 'anon_' + randomId();
  try { sessionStorage.setItem('loggerx_session_id', sessionId); } catch { /* ignore */ }
  return sessionId;
}

function isIgnoredPath(path) {
  if (!path) return false;
  return IGNORED_PATH_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + '/') || path.startsWith(prefix + '?'));
}

// Privacy-conscious guest identity: a random local id (never a fingerprint),
// hashed again on the server. It is stable across visits so the rolling 30
// minute per-post guard works for guests as well as signed-in readers.
function getVisitorId() {
  const stored = (storage) => {
    try {
      const value = storage.getItem(VISITOR_KEY);
      return value && /^g_[A-Za-z0-9_-]{8,80}$/.test(value) ? value : null;
    } catch { return null; }
  };
  if (typeof localStorage !== 'undefined') {
    const existing = stored(localStorage);
    if (existing) return existing;
  }
  const created = 'g_' + randomId();
  if (typeof localStorage !== 'undefined') {
    try { localStorage.setItem(VISITOR_KEY, created); return created; } catch { /* ignore */ }
  }
  if (typeof sessionStorage !== 'undefined') {
    const existing = stored(sessionStorage);
    if (existing) return existing;
    try { sessionStorage.setItem(VISITOR_KEY, created); return created; } catch { /* ignore */ }
  }
  if (!fallbackVisitorId) fallbackVisitorId = created;
  return fallbackVisitorId;
}

// Keep search demand useful without storing personal data. Queries that look
// like an email, phone number or token are not recorded as search terms.
function sanitizeSearchQuery(query) {
  const text = String(query || '').trim().slice(0, 120);
  if (!text) return null;
  if (/@/.test(text)) return null;
  if (/^\+?\d[\d\s-]{6,}$/.test(text)) return null;
  if (/(password|passwd|token|secret|api[_-]?key)/i.test(text)) return null;
  return text;
}

function scheduleFlush(delay = FLUSH_DELAY_MS) {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushQueue();
  }, delay);
}

function persistQueue() {
  try {
    if (sending.length || queue.length) sessionStorage.setItem(QUEUE_KEY, JSON.stringify([...sending, ...queue].slice(0, MAX_QUEUE)));
    else sessionStorage.removeItem(QUEUE_KEY);
  } catch { /* the in-memory queue remains available */ }
}

function enqueueEvent(eventType, module, data = {}, reading, options = {}) {
  if (!eventType || !module) return;
  const path = data.page_path || currentPagePath || (typeof window !== 'undefined' ? window.location.pathname : '');
  if (isIgnoredPath(path)) return;

  const metadata = { ...data };
  delete metadata.resource_type;
  delete metadata.resource_id;
  delete metadata.resource_name;
  delete metadata.category;
  delete metadata.event_type;
  delete metadata.module;

  const event={
    event_id: reading?.id || options.eventId || randomId(),
    event_type: eventType,
    schema_version: reading ? 'reading_v1' : 'v1',
    module,
    session_id: getSessionId(),
    resource_type: data.resource_type || null,
    resource_id: data.resource_id ? String(data.resource_id).slice(0, 160) : null,
    resource_name: data.resource_name || data.file_name || data.test_name || data.quiz_name || null,
    category: data.category || null,
    status: data.status || 'ok',
    source: 'web',
    metadata: { ...metadata, page_path: path },
    timestamp: Date.now()
  };
  const owner=auth.currentUser?.uid || null;
  if (reading && owner !== reading.owner) return;
  if (!owner && (!reading || data.time_spent >= 30)) observeGuestEvent(event);
  const item = {event,owner};
  if (reading) queue = queue.filter(pending => pending.event.event_id !== reading.id);
  queue.push(item);

  if (queue.length > MAX_QUEUE) {
    queue = queue.slice(queue.length - MAX_QUEUE);
  }
  persistQueue();
  if (reading?.urgent) {
    // A batched request may already be in flight when the reader closes.
    void postEvents([item], owner, true).then(() => {
      queue = queue.filter(pending => pending !== item);
      persistQueue();
    }).catch(() => scheduleFlush());
  } else if (queue.length >= MAX_BATCH) flushQueue();
  else scheduleFlush();
}

async function postEvents(batch, owner, keepalive) {
  const token = owner ? await auth.currentUser?.getIdToken() : null;
  if ((auth.currentUser?.uid || null) !== owner) return;
  if (owner && !token) throw Error('LoggerX identity token unavailable');
  const response = await fetch(`${LOGGERX_API_URL}?action=log_event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(batch.map(item => item.event)),
    keepalive
  });
  if (!response.ok && ([401, 408, 429].includes(response.status) || response.status >= 500)) {
    throw Error(`LoggerX responded ${response.status}`);
  }
}

async function flushQueue({ keepalive = false } = {}) {
  if (flushing || queue.length === 0) return;
  flushing = true;
  const owner=auth.currentUser?.uid || null;
  // Discard queued events after account changes rather than attribute them to another account.
  queue=queue.filter(item=>item.owner===owner);
  const batch = queue.splice(0, MAX_BATCH);
  if (!batch.length) { persistQueue(); flushing=false; return; }
  sending = batch;
  persistQueue();

  try {
    await postEvents(batch, owner, keepalive);
    retryCount = 0;
  } catch {
    // Put the batch back at the front so ordering is preserved, then retry with
    // capped exponential backoff. The UI never waits on this.
    queue = [...batch, ...queue].slice(0, MAX_QUEUE);
    retryCount += 1;
    const backoff = Math.min(MAX_RETRY_DELAY_MS, FLUSH_DELAY_MS * 2 ** retryCount);
    scheduleFlush(backoff);
  } finally {
    sending = [];
    persistQueue();
    flushing = false;
    if (queue.length && retryCount === 0) scheduleFlush();
  }
}

// Legacy fire-and-forget entry point. Kept for existing callers.
export function sendToLoggerX(eventType, module, data = {}) {
  try {
    enqueueEvent(eventType, module, data);
  } catch {
    // LoggerX must never break the page.
  }
}

// ============================================
// PAGE VIEW LOGGING
// ============================================

function endPageView() {
  const startedAt = pageViewStartTime;
  pageViewStartTime = null;
  if (!currentPagePath || !startedAt || currentOwner !== auth.currentUser?.uid) return;
  const seconds = Math.floor((Date.now() - startedAt) / 1000);
  if (seconds < 1) return;
  enqueueEvent('page_leave', 'engagement', {
    page_path: currentPagePath,
    page_title: currentPageTitle,
    time_spent: seconds
  });
}

function startSession() {
  const owner = auth.currentUser?.uid || 'guest';
  const key = `loggerx_started_${getSessionId()}_${owner}`;
  if (startedSessions.has(key)) return;
  startedSessions.add(key);
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch { /* use in-memory deduplication */ }
  enqueueEvent('session_started', 'account', { status: 'success' });
}

export function logPageView(pagePath, pageTitle) {
  try {
    const path = pagePath || window.location.pathname;
    const owner = auth.currentUser?.uid;
    if (currentPagePath === path && currentOwner === owner) return;
    endPageView();
    currentOwner = owner;
    currentPagePath = null;
    if (isIgnoredPath(path)) return;
    currentPagePath = path;
    currentPageTitle = pageTitle || document.title;
    pageViewStartTime = document.visibilityState === 'visible' ? Date.now() : null;
    startSession();
    enqueueEvent('page_view', 'engagement', { page_path: path, page_title: currentPageTitle });
  } catch {
    // LoggerX must never break navigation.
  }
}

export function initPageViewLogger() {
  const flushOnHide = () => {
    endPageView();
    flushQueue({ keepalive: true });
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') flushOnHide();
    else if (currentPagePath && !pageViewStartTime) pageViewStartTime = Date.now();
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', flushOnHide);
  window.addEventListener('pageshow', onVisibility);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', flushOnHide);
    window.removeEventListener('pageshow', onVisibility);
  };
}

// ============================================
// SEARCH LOGGING
// ============================================

export function logSearch(query, resultCount, pagePath = '', searchMode = 'basic') {
  try {
    const safeQuery = sanitizeSearchQuery(query);
    if (!safeQuery) return;
    enqueueEvent('search_query', 'search', {
      resource_type: 'search',
      resource_id: safeQuery,
      resource_name: safeQuery,
      search_query: safeQuery,
      result_count: resultCount == null ? null : Number(resultCount) || 0,
      search_mode: searchMode,
      page_path: pagePath || window.location.pathname,
      status: resultCount == null || Number(resultCount) > 0 ? 'success' : 'no_results'
    });
  } catch {
    // ignore
  }
}

// ============================================
// FILE VIEW/READ LOGGING
// ============================================

let fileReadStartTime = null;
let currentFileId = null;
let currentFileName = null;
let currentFileCategory = null;

export function logFileViewStart(fileId, fileName, isPremium = false, hasAccess = false, category = '') {
  try {
    currentFileId = fileId;
    currentFileName = fileName;
    currentFileCategory = category;
    fileReadStartTime = Date.now();

    enqueueEvent('file_view', 'files', {
      resource_type: 'file',
      resource_id: fileId,
      resource_name: fileName || 'File',
      file_name: fileName,
      category,
      is_premium: Boolean(isPremium),
      has_access: Boolean(hasAccess)
    });
  } catch {
    // ignore
  }
}

export function logFileViewClose() {
  try {
    if (currentFileId && fileReadStartTime) {
      const timeSpent = Math.floor((Date.now() - fileReadStartTime) / 1000);
      if (timeSpent > 0) {
        enqueueEvent('file_read', 'files', {
          resource_type: 'file',
          resource_id: currentFileId,
          resource_name: currentFileName || 'File',
          file_name: currentFileName,
          category: currentFileCategory,
          time_spent: timeSpent
        });
      }
    }
  } catch {
    // ignore
  } finally {
    currentFileId = null;
    currentFileName = null;
    currentFileCategory = null;
    fileReadStartTime = null;
  }
}

export function logFileRead(fileId, fileName, category, timeSpentSeconds = 0) {
  enqueueEvent('file_read', 'files', {
    page_path: '/viewer/' + encodeURIComponent(fileId),
    resource_type: 'file',
    resource_id: fileId,
    resource_name: fileName || 'File',
    file_name: fileName,
    category,
    time_spent: Number(timeSpentSeconds) || 0
  });
}

export function startReadingSession({ type, id, name, category, mode, owner }) {
  const eventId = 'reading_' + randomId();
  const path = window.location.pathname;
  const module = type === 'book' ? 'books' : 'files';
  const event = type === 'book' ? 'book_read' : 'file_read';
  return (timing, urgent) => {
    try {
      enqueueEvent(event, module, {
        resource_type: type, resource_id: id, resource_name: name, category, page_path: path,
        ...timing, reading_mode: mode, time_spent: Math.floor(timing.duration_ms / 1000)
      }, { id: eventId, owner: owner ?? null, urgent });
    } catch { /* LoggerX must never interrupt the reader. */ }
  };
}

export function logFileDownload(fileId, fileName, category = '') {
  enqueueEvent('file_download', 'files', {
    resource_type: 'file',
    resource_id: fileId,
    resource_name: fileName || 'File',
    file_name: fileName,
    category,
    status: 'success'
  });
  flushQueue({ keepalive: true });
}

// ============================================
// SAVED FILES
// ============================================

// Logged only after the save/unsave actually succeeded. `state` is the
// authoritative current snapshot; historical actions stay as events.
export function logSavedFile(data, action = 'saved') {
  const isSaved = action === 'saved' || action === 'save';
  enqueueEvent(isSaved ? 'file_saved' : 'file_unsaved', 'files', {
    resource_type: 'file',
    resource_id: data?.fileId || data?.file_id || data?.id,
    resource_name: data?.fileName || data?.file_name || data?.name || 'File',
    category: data?.category || '',
    status: isSaved ? 'success' : 'removed'
  });
}

export async function syncSavedFileState({ fileId, fileName, category, isSaved }) {
  try {
    if (!fileId) return;
    enqueueEvent('saved_state_synced', 'files', {
      resource_type: 'file',
      resource_id: fileId,
      resource_name: fileName || 'File',
      category: category || '',
      is_saved: Boolean(isSaved),
      status: 'ok'
    });
    flushQueue();
  } catch {
    // ignore
  }
}

export async function syncSavedFilesSnapshot(files = []) {
  try {
    const list = Array.isArray(files) ? files.slice(0, 500).map((file) => {
      if (typeof file === 'string') {
        return { file_id: file, file_name: null, category: null, saved_at: null };
      }
      return {
        file_id: file.fileId || file.file_id || file.id,
        file_name: file.fileName || file.file_name || file.name || null,
        category: file.category || null,
        saved_at: file.savedAt || file.saved_at || null
      };
    }).filter((file) => file.file_id) : [];
    const headers = await getAuthHeaders();
    if (!headers.Authorization) return;
    await fetch(`${LOGGERX_API_URL}?action=sync_saved_files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ files: list }),
      keepalive: true
    });
  } catch {
    // ignore
  }
}

export async function syncSingleSavedFileState({ fileId, fileName, category, isSaved }) {
  try {
    if (!fileId) return;
    const headers = await getAuthHeaders();
    if (!headers.Authorization) return;
    await fetch(`${LOGGERX_API_URL}?action=sync_saved_file`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ fileId, fileName: fileName || null, category: category || null, isSaved: Boolean(isSaved) }),
      keepalive: true
    });
  } catch {
    // ignore
  }
}

// ============================================
// MOCK TEST / QUIZ RESULT LOGGING
// ============================================

export function logMockTestResult(data) {
  enqueueEvent('mock_complete', 'exams', {
    resource_type: 'mock',
    resource_id: data.testName,
    resource_name: data.testName || 'Mock Test',
    test_name: data.testName,
    category: data.category,
    subject: data.subject,
    total_questions: data.totalQuestions,
    correct: data.correct,
    incorrect: data.incorrect,
    unanswered: data.unanswered,
    score: data.score,
    time_taken: data.timeTaken,
    status: 'completed'
  });
  flushQueue({ keepalive: true });
}

export function logQuizResult(data) {
  enqueueEvent('quiz_complete', 'quizzes', {
    resource_type: 'quiz',
    resource_id: data.quizName,
    resource_name: data.quizName || 'Quiz',
    quiz_name: data.quizName,
    category: data.category,
    subject: data.subject,
    total_questions: data.totalQuestions,
    correct: data.correct,
    incorrect: data.incorrect,
    unanswered: data.unanswered,
    score: data.score,
    time_taken: data.timeTaken,
    status: 'completed'
  });
  flushQueue({ keepalive: true });
}

export function logExamStart({ resourceType = 'mock', resourceId, resourceName, category, subject } = {}) {
  enqueueEvent(resourceType === 'quiz' ? 'quiz_start' : 'mock_start', resourceType === 'quiz' ? 'quizzes' : 'exams', {
    resource_type: resourceType,
    resource_id: resourceId,
    resource_name: resourceName,
    category,
    subject,
    status: 'started'
  });
}

export function logExplanationRequest({ resourceType = 'mock', resourceId, resourceName, questionId, status = 'requested' } = {}) {
  enqueueEvent('explanation_requested', 'exams', {
    resource_type: resourceType,
    resource_id: questionId || resourceId,
    resource_name: resourceName,
    category: 'explanations',
    request_status: status
  });
}

// ============================================
// AUTH / ACCOUNT EVENTS
// ============================================

export function logUserLogin(user) {
  enqueueEvent('login', 'account', {
    status: 'success',
    method: user?.providerData?.[0]?.providerId || 'password'
  });
  flushQueue({ keepalive: true });
}

export function logUserRegistration(user) {
  enqueueEvent('registration', 'account', {
    status: 'success',
    method: user?.providerData?.[0]?.providerId || 'password'
  });
  flushQueue({ keepalive: true });
}

export function logUserLogout() {
  enqueueEvent('logout', 'account', { status: 'success' });
  flushQueue({ keepalive: true });
}

// ============================================
// COMMERCE EVENTS
// ============================================

export function logCartAction(userId, fileId, fileName, price, action) {
  enqueueEvent(action || 'cart_action', 'commerce', {
    resource_type: 'file',
    resource_id: fileId,
    resource_name: fileName || 'File',
    file_name: fileName,
    price,
    status: 'ok'
  });
}

export function logUserPurchase(data) {
  enqueueEvent('purchase_complete', 'commerce', {
    resource_type: data?.itemType || 'file',
    resource_id: data?.fileId,
    resource_name: data?.itemName,
    item_name: data?.itemName,
    price: data?.price,
    payment_id: data?.paymentId,
    order_id: data?.orderId,
    status: 'success'
  });
}

export function logPaymentEvent(event, plan, amount, status, paymentId = null, orderId = null, error = null) {
  enqueueEvent('payment_' + (status || event || 'event'), 'commerce', {
    resource_type: 'plan',
    resource_id: orderId || plan,
    resource_name: plan,
    plan,
    amount,
    payment_status: status,
    payment_id: paymentId,
    order_id: orderId,
    error: error ? String(error).slice(0, 300) : null
  });
}

export function logCheckoutEvent(eventType, data = {}) {
  enqueueEvent(eventType, 'commerce', {
    resource_type: data.itemType || 'plan',
    resource_id: data.itemId,
    resource_name: data.itemName,
    category: data.category,
    amount: data.amount,
    coupon_code: data.couponCode || null,
    order_id: data.orderId || null,
    status: data.status || 'ok'
  });
}

// ============================================
// CONTENT EVENT PRODUCERS
// ============================================

// Canonical blog view lifecycle. A view is emitted only after a published
// article loaded successfully, the document is actually visible, the URL is
// the canonical article route, and the page is not a preview or automation
// surface. Hidden-tab time is excluded from reading duration, and retries reuse
// the same event id so server-side idempotency holds.
const CLIENT_BOT_UA = /(bot|crawler|spider|crawling|slurp|bingpreview|facebookexternalhit|instagrambot|twitterbot|linkedinbot|whatsapp|telegrambot|headlesschrome|phantomjs|puppeteer|playwright|lighthouse|pagespeed)/i;
const BLOG_ACTIVE_TICK_MS = 30000;
const BLOG_MAX_DURATION_SECONDS = 4 * 60 * 60;
let blogTracker = null;
let pendingBlogStop = null;

function blogRouteIsEligible(slug) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (!slug || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(slug)) return false;
  const path = String(window.location.pathname || '').replace(/\/+$/, '');
  if (path !== `/blog/${slug}`) return false;
  if (/^\/blog\/(dashboard|create|edit)(\/|$)/.test(path)) return false;
  try {
    const params = new URLSearchParams(window.location.search || '');
    if (params.has('preview') && !['0', 'false'].includes(params.get('preview'))) return false;
    if (params.has('internal') && !['0', 'false'].includes(params.get('internal'))) return false;
  } catch { /* ignore malformed query */ }
  const ua = typeof navigator !== 'undefined' ? String(navigator.userAgent || '') : '';
  if (CLIENT_BOT_UA.test(ua)) return false;
  return true;
}

function blogMetadata(tracker, extra = {}) {
  const isGuest = !auth.currentUser;
  return {
    resource_type: 'blog',
    resource_id: tracker.postId,
    resource_name: tracker.title,
    category: tracker.category || 'blog',
    post_id: tracker.postId,
    slug: tracker.slug,
    title: tracker.title,
    ...(isGuest ? { visitor_id: getVisitorId() } : {}),
    ...extra
  };
}

function sendCanonicalBlogView(tracker) {
  if (!tracker || tracker.stopped || tracker.sent) return;
  if (typeof document === 'undefined' || document.visibilityState !== 'visible' || document.hidden) return;
  if (!blogRouteIsEligible(tracker.slug)) return;
  tracker.sent = true;
  tracker.sentAt = Date.now();
  enqueueEvent('blog_view', 'blog', blogMetadata(tracker, {
    page_path: `/blog/${tracker.slug}`,
    qualified: true,
    visible: true,
    visibility_state: 'visible'
  }), undefined, { eventId: tracker.eventId });
}

function currentBlogActiveMs(tracker) {
  const extra = tracker.activeSince ? Math.max(0, Date.now() - tracker.activeSince) : 0;
  return tracker.accumulatedMs + extra;
}

function sendBlogDuration(tracker, { urgent = false } = {}) {
  if (!tracker || !tracker.sent) return;
  const seconds = Math.min(
    BLOG_MAX_DURATION_SECONDS,
    Math.floor(currentBlogActiveMs(tracker) / 1000)
  );
  if (seconds <= tracker.lastDurationSeconds) return;
  tracker.lastDurationSeconds = seconds;
  enqueueEvent('blog_view_duration', 'blog', blogMetadata(tracker, {
    page_path: `/blog/${tracker.slug}`,
    view_event_key: tracker.eventId,
    duration_seconds: seconds,
    // This is cumulative active visible time only; hidden time is excluded.
    visible: true,
    visibility_state: 'visible'
  }));
  if (urgent) flushQueue({ keepalive: true });
}

function removeBlogListeners(tracker) {
  for (const [target, type, handler] of tracker.listeners) {
    try { target.removeEventListener(type, handler); } catch { /* ignore */ }
  }
  tracker.listeners = [];
  if (tracker.timer) {
    clearInterval(tracker.timer);
    tracker.timer = null;
  }
}

function finalizeBlogTracker(tracker, { urgent = false } = {}) {
  if (!tracker || tracker.stopped) return;
  if (tracker.activeSince) {
    if (tracker.sent) tracker.accumulatedMs += Math.max(0, Date.now() - tracker.activeSince);
    tracker.activeSince = null;
  }
  removeBlogListeners(tracker);
  if (tracker.sent) {
    sendBlogDuration(tracker, { urgent });
    if (!urgent) flushQueue();
    else flushQueue({ keepalive: true });
  }
  tracker.stopped = true;
  if (blogTracker === tracker) blogTracker = null;
  if (pendingBlogStop?.tracker === tracker) pendingBlogStop = null;
}

function stopBlogView(key) {
  if (!blogTracker || blogTracker.key !== key) return;
  const tracker = blogTracker;
  if (pendingBlogStop?.tracker === tracker) return;
  // Defer by a task so React StrictMode's setup -> cleanup -> setup cycle
  // reuses the same canonical view instead of emitting a duplicate.
  const timer = setTimeout(() => {
    if (pendingBlogStop?.tracker === tracker) {
      pendingBlogStop = null;
      finalizeBlogTracker(tracker);
    }
  }, 0);
  pendingBlogStop = { key, tracker, timer };
}

export function startBlogView(post = {}) {
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
    const postId = String(post.id || post.postId || '').trim();
    const slug = String(post.slug || '').trim();
    const title = String(post.title || '').trim().slice(0, 300);
    if (!postId || !slug || !title) return () => {};
    if (!blogRouteIsEligible(slug)) return () => {};
    const key = postId + '|' + slug;

    if (pendingBlogStop?.key === key && pendingBlogStop.tracker === blogTracker) {
      clearTimeout(pendingBlogStop.timer);
      pendingBlogStop = null;
      return () => stopBlogView(key);
    }
    if (blogTracker && blogTracker.key === key && !blogTracker.stopped) {
      return () => stopBlogView(key);
    }
    if (pendingBlogStop?.tracker) {
      const pending = pendingBlogStop;
      clearTimeout(pending.timer);
      pendingBlogStop = null;
      finalizeBlogTracker(pending.tracker, { urgent: true });
    }
    if (blogTracker) finalizeBlogTracker(blogTracker, { urgent: true });

    const tracker = {
      key,
      postId,
      slug,
      title,
      category: post.category || post.meta?.category || 'blog',
      eventId: 'blogv_' + randomId(),
      sent: false,
      sentAt: null,
      stopped: false,
      accumulatedMs: 0,
      activeSince: null,
      lastDurationSeconds: 0,
      timer: null,
      listeners: []
    };

    const onVisibility = () => {
      if (tracker.stopped) return;
      if (document.visibilityState === 'visible') {
        if (!tracker.activeSince) tracker.activeSince = Date.now();
        sendCanonicalBlogView(tracker);
      } else {
        if (tracker.activeSince) {
          if (tracker.sent) tracker.accumulatedMs += Math.max(0, Date.now() - tracker.activeSince);
          tracker.activeSince = null;
        }
        sendBlogDuration(tracker, { urgent: true });
      }
    };
    const onPageHide = () => finalizeBlogTracker(tracker, { urgent: true });
    const onPageShow = () => {
      if (tracker.stopped) return;
      if (document.visibilityState === 'visible' && !tracker.activeSince) {
        tracker.activeSince = Date.now();
        sendCanonicalBlogView(tracker);
      }
    };
    tracker.listeners = [
      [document, 'visibilitychange', onVisibility],
      [window, 'pagehide', onPageHide],
      [window, 'pageshow', onPageShow]
    ];
    for (const [target, type, handler] of tracker.listeners) target.addEventListener(type, handler);
    tracker.timer = setInterval(() => {
      if (tracker.stopped) return;
      if (document.visibilityState === 'visible') sendBlogDuration(tracker);
    }, BLOG_ACTIVE_TICK_MS);

    blogTracker = tracker;
    if (document.visibilityState === 'visible') {
      tracker.activeSince = Date.now();
      sendCanonicalBlogView(tracker);
    }
    return () => stopBlogView(key);
  } catch {
    // LoggerX must never break article reading.
    return () => {};
  }
}

// Canonical CurrentAffairsX view lifecycle. Mirrors the canonical blog rules:
// only a loaded, published article route counts; bots, previews, automation
// and hidden documents never qualify; the server applies the 30-minute
// per-article/per-visitor dedupe. Duration checkpoints are cumulative visible
// reading time only and never count as views.
let caxTracker = null;
let pendingCaxStop = null;

function caxRouteIsEligible(slug) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (!slug || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(slug)) return false;
  const path = String(window.location.pathname || '').replace(/\/+$/, '');
  if (path !== `/current-affairs/article/${slug}`) return false;
  try {
    const params = new URLSearchParams(window.location.search || '');
    if (params.has('preview') && !['0', 'false'].includes(params.get('preview'))) return false;
    if (params.has('internal') && !['0', 'false'].includes(params.get('internal'))) return false;
    if (params.has('admin') && !['0', 'false'].includes(params.get('admin'))) return false;
  } catch { /* ignore malformed query */ }
  const ua = typeof navigator !== 'undefined' ? String(navigator.userAgent || '') : '';
  if (CLIENT_BOT_UA.test(ua)) return false;
  return true;
}

function caxMetadata(tracker, extra = {}) {
  const isGuest = !auth.currentUser;
  return {
    resource_type: 'current_affairs',
    resource_id: tracker.articleId,
    resource_name: tracker.title,
    category: tracker.category || 'current_affairs',
    article_id: tracker.articleId,
    slug: tracker.slug,
    title: tracker.title,
    ...(isGuest ? { visitor_id: getVisitorId() } : {}),
    ...extra
  };
}

function sendCanonicalCaxView(tracker) {
  if (!tracker || tracker.stopped || tracker.sent) return;
  if (typeof document === 'undefined' || document.visibilityState !== 'visible' || document.hidden) return;
  if (!caxRouteIsEligible(tracker.slug)) return;
  tracker.sent = true;
  tracker.sentAt = Date.now();
  enqueueEvent('current_affairs_view', 'current_affairs', caxMetadata(tracker, {
    page_path: `/current-affairs/article/${tracker.slug}`,
    qualified: true,
    visible: true,
    visibility_state: 'visible'
  }), undefined, { eventId: tracker.eventId });
}

function currentCaxActiveMs(tracker) {
  const extra = tracker.activeSince ? Math.max(0, Date.now() - tracker.activeSince) : 0;
  return tracker.accumulatedMs + extra;
}

function sendCaxDuration(tracker, { urgent = false } = {}) {
  if (!tracker || !tracker.sent) return;
  const seconds = Math.min(
    BLOG_MAX_DURATION_SECONDS,
    Math.floor(currentCaxActiveMs(tracker) / 1000)
  );
  if (seconds <= tracker.lastDurationSeconds) return;
  tracker.lastDurationSeconds = seconds;
  enqueueEvent('current_affairs_view_duration', 'current_affairs', caxMetadata(tracker, {
    page_path: `/current-affairs/article/${tracker.slug}`,
    view_event_key: tracker.eventId,
    duration_seconds: seconds,
    visible: true,
    visibility_state: 'visible'
  }));
  if (urgent) flushQueue({ keepalive: true });
}

function removeCaxListeners(tracker) {
  for (const [target, type, handler] of tracker.listeners) {
    try { target.removeEventListener(type, handler); } catch { /* ignore */ }
  }
  tracker.listeners = [];
  if (tracker.timer) {
    clearInterval(tracker.timer);
    tracker.timer = null;
  }
}

function finalizeCaxTracker(tracker, { urgent = false } = {}) {
  if (!tracker || tracker.stopped) return;
  if (tracker.activeSince) {
    if (tracker.sent) tracker.accumulatedMs += Math.max(0, Date.now() - tracker.activeSince);
    tracker.activeSince = null;
  }
  removeCaxListeners(tracker);
  if (tracker.sent) {
    sendCaxDuration(tracker, { urgent });
    if (!urgent) flushQueue();
    else flushQueue({ keepalive: true });
  }
  tracker.stopped = true;
  if (caxTracker === tracker) caxTracker = null;
  if (pendingCaxStop?.tracker === tracker) pendingCaxStop = null;
}

function stopCurrentAffairsView(key) {
  if (!caxTracker || caxTracker.key !== key) return;
  const tracker = caxTracker;
  if (pendingCaxStop?.tracker === tracker) return;
  const timer = setTimeout(() => {
    if (pendingCaxStop?.tracker === tracker) {
      pendingCaxStop = null;
      finalizeCaxTracker(tracker);
    }
  }, 0);
  pendingCaxStop = { key, tracker, timer };
}

export function startCurrentAffairsView(article = {}) {
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
    const articleId = String(article.id || '').trim();
    const slug = String(article.slug || '').trim();
    const title = String(article.title || '').trim().slice(0, 300);
    if (!articleId || !slug || !title) return () => {};
    if (!caxRouteIsEligible(slug)) return () => {};
    const key = articleId + '|' + slug;

    if (pendingCaxStop?.key === key && pendingCaxStop.tracker === caxTracker) {
      clearTimeout(pendingCaxStop.timer);
      pendingCaxStop = null;
      return () => stopCurrentAffairsView(key);
    }
    if (caxTracker && caxTracker.key === key && !caxTracker.stopped) {
      return () => stopCurrentAffairsView(key);
    }
    if (pendingCaxStop?.tracker) {
      const pending = pendingCaxStop;
      clearTimeout(pending.timer);
      pendingCaxStop = null;
      finalizeCaxTracker(pending.tracker, { urgent: true });
    }
    if (caxTracker) finalizeCaxTracker(caxTracker, { urgent: true });

    const tracker = {
      key,
      articleId,
      slug,
      title,
      category: article.category || 'current_affairs',
      eventId: 'caxv_' + randomId(),
      sent: false,
      sentAt: null,
      stopped: false,
      accumulatedMs: 0,
      activeSince: null,
      lastDurationSeconds: 0,
      timer: null,
      listeners: []
    };

    const onVisibility = () => {
      if (tracker.stopped) return;
      if (document.visibilityState === 'visible') {
        if (!tracker.activeSince) tracker.activeSince = Date.now();
        sendCanonicalCaxView(tracker);
      } else {
        if (tracker.activeSince) {
          if (tracker.sent) tracker.accumulatedMs += Math.max(0, Date.now() - tracker.activeSince);
          tracker.activeSince = null;
        }
        sendCaxDuration(tracker, { urgent: true });
      }
    };
    const onPageHide = () => finalizeCaxTracker(tracker, { urgent: true });
    const onPageShow = () => {
      if (tracker.stopped) return;
      if (document.visibilityState === 'visible' && !tracker.activeSince) {
        tracker.activeSince = Date.now();
        sendCanonicalCaxView(tracker);
      }
    };
    tracker.listeners = [
      [document, 'visibilitychange', onVisibility],
      [window, 'pagehide', onPageHide],
      [window, 'pageshow', onPageShow]
    ];
    for (const [target, type, handler] of tracker.listeners) target.addEventListener(type, handler);
    tracker.timer = setInterval(() => {
      if (tracker.stopped) return;
      if (document.visibilityState === 'visible') sendCaxDuration(tracker);
    }, BLOG_ACTIVE_TICK_MS);

    caxTracker = tracker;
    if (document.visibilityState === 'visible') {
      tracker.activeSince = Date.now();
      sendCanonicalCaxView(tracker);
    }
    return () => stopCurrentAffairsView(key);
  } catch {
    // LoggerX must never break article reading.
    return () => {};
  }
}

export function logCurrentAffairsView({ id, title, category } = {}) {
  enqueueEvent('current_affairs_view', 'current_affairs', {
    resource_type: 'current_affairs',
    resource_id: id,
    resource_name: title || 'Current affairs',
    category: category || 'current_affairs',
    status: 'ok'
  });
}

// ============================================
// LEGACY EXPORTS (for compatibility)
// ============================================

export function setCurrentUserGetter() {
  // Kept for callers that still import it; user lookup is handled internally.
}

export function flushLoggerX() {
  return flushQueue({ keepalive: true });
}
