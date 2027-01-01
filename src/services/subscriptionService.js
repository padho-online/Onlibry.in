// src/services/subscriptionService.js
// Client API service for SubscriptionX storefront, customer portal and admin.

import { useEffect, useState } from 'react';
import { auth } from '../config/firebase';
import { guestSampleRequest } from './guestSampleRequest.js';
import { adminApiFetch } from './adminApiClient.js';

const BASE_URL = '/api/subscriptionx';
export const SUBSCRIPTION_FILE_CART_TYPE = 'subscriptionx-file';

async function authHeaders(required = false) {
  const user = auth.currentUser;
  if (!user) {
    if (required) throw new Error('Please sign in to continue');
    return {};
  }
  const token = await user.getIdToken().catch(() => null);
  if (!token && required) throw new Error('Your session expired. Please sign in again.');
  return token ? { Authorization: 'Bearer ' + token } : {};
}

async function request(action, { method = 'GET', body, params = {}, requireAuth = false } = {}) {
  const search = new URLSearchParams({ action });
  if (window.location.hostname === 'onlibry.in' &&
      ['/subscriptionx', '/my-subscriptions'].includes(window.location.pathname) &&
      new URLSearchParams(window.location.search).get('verification') === '1') {
    search.set('verification', '1');
  }
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }

  const requestOwner = auth.currentUser?.uid;
  let response;
  try {
    const send = async () => adminApiFetch(`${BASE_URL}?${search.toString()}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(await authHeaders(requireAuth))
      },
      body: ['POST', 'PUT', 'PATCH'].includes(method) ? JSON.stringify(body || {}) : undefined,
      cache: 'no-store'
    }, { module: 'SubscriptionX' });
    response = await (action === 'file_delivery' && !requestOwner ? guestSampleRequest(send) : send());
  } catch {
    throw new Error('Could not reach the subscription service. Check your connection.');
  }

  let data;
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (auth.currentUser?.uid !== requestOwner) throw new Error('Account changed during this request');
  if (!response.ok || data.success === false) {
    throw Object.assign(new Error(data.error || `Request failed (${response.status})`), {status:response.status, file:data.file, code:data.code});
  }
  return data;
}

// ---------------------------------------------------------------------------
// Public catalog
// ---------------------------------------------------------------------------

export async function fetchPublicSettings() {
  const data = await request('public_settings');
  return data.settings || { storefront_enabled: true, support_email: 'support@onlibry.in', currency: 'INR' };
}

export async function fetchPublicPlans() {
  const data = await request('plans');
  return data.plans || [];
}

export async function fetchPublicPackages() {
  const data = await request('packages');
  return data.packages || [];
}

export async function fetchPublicBenefits() {
  const data = await request('benefits');
  return data.benefits || [];
}

export async function fetchUnlockOptions(payload) {
  const data = await request('unlock_options', { method: 'POST', body: payload });
  return { options: data.options || [], message: data.message || '' };
}

export async function fetchExplanationStatus({ kind, paperId, questionId }) {
  return request('explanation_status', { params: { kind, paperId, questionId }, requireAuth: true });
}

export async function consumeExplanation({ kind, paperId, questionId }) {
  return request('consume_explanation', { method: 'POST', requireAuth: true, body: { kind, paperId, questionId } });
}

export async function validateSubscriptionCoupon({ code, itemType, itemId }) {
  const data = await request('validate_coupon', {
    method: 'POST',
    body: { code, itemType, itemId }
  });
  return data.coupon;
}

export async function evaluateAccessBatch({ resourceType, resourceIds }) {
  try {
    const data = await request('evaluate_access_batch', {
      method: 'POST',
      body: { resourceType, resourceIds },
      requireAuth: true
    });
    return data.decisions || {};
  } catch {
    return null;
  }
}

export async function evaluateAccess({ resourceType, resourceId, category, subject, folderId, isFreeResource = false }) {
  try {
    const data = await request('evaluate_access', {
      method: 'POST',
      body: { resourceType, resourceId, category, subject, folderId, isFreeResource }
    });
    return data.decision || { allowed: false, reason: 'error' };
  } catch {
    return { allowed: isFreeResource, reason: 'service_unavailable', downloadAllowed: false, adFree: false };
  }
}

export function requestExamAccess(resourceType, resourceId) {
  return request('request_exam_access', {method:'POST', body:{resourceType,resourceId}, requireAuth:true});
}

export function submitFooterFeedback(body) {
  return request('submit_feedback', {method:'POST', body});
}

export function requestFileAccess(fileId) {
  return request('request_file_access', {method:'POST', body:{fileId}, requireAuth:true});
}

export function getFileDelivery(id, mode) {
  return request('file_delivery', {method:'POST', body:{id,mode}});
}

export function requestAlgorithm(action, options) {
  return request(action, options);
}

export async function fetchRecommendations() {
  const data = await request('recommendations', { requireAuth: false });
  return data.recommendations || { recommendedPlans: [], recommendedPackages: [], reason: '' };
}

// ---------------------------------------------------------------------------
// Checkout
// ---------------------------------------------------------------------------

export function notifyCommercialAccessChanged() {
  window.dispatchEvent(new Event('onlibry-commercial-access-changed'));
}

export function useCommercialAccessVersion() {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const refresh = () => setVersion(previous => previous + 1);
    window.addEventListener('onlibry-commercial-access-changed', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('onlibry-commercial-access-changed', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  return version;
}

export async function fetchCartQuote(items) {
  return request('cart_quote', {
    method: 'POST',
    requireAuth: true,
    body: {
      items: items.map(item => ({
        id: item.id,
        type: item.type
      }))
    }
  });
}

export async function createCartOrder(items, quoteKey) {
  const data = await request('create_order', {
    method: 'POST',
    requireAuth: true,
    body: {
      itemType: 'cart',
      quoteKey,
      items: items.map(item => ({
        id: item.id,
        type: item.type
      }))
    }
  });

  return data.order;
}

export async function fetchCollectionQuote(slug, permanentAccess) {
  return request('collection_quote', { method:'POST', body: { slug, permanentAccess } });
}

export function getSavedCollections(params = {}) {
  return request('saved_collections',{requireAuth:true,params});
}

export function setSavedCollection(id, slug, saved) {
  return request('save_collection',{method:'POST',requireAuth:true,body:{id,slug,saved}});
}

export async function createSubscriptionOrder({ itemType, itemId, resourceType, couponCode, quoteKey, permanentAccess }) {
  const data = await request('create_order', {
    method: 'POST',
    requireAuth: true,
    body: { itemType, itemId, resourceType, couponCode, quoteKey, permanentAccess }
  });
  if (data.order?.free) notifyCommercialAccessChanged();
  return data.order;
}

export async function verifySubscriptionPayment({ orderId, razorpayPaymentId, razorpayOrderId, razorpaySignature }) {
  const result = await request('verify_payment', {
    method: 'POST',
    requireAuth: true,
    body: { orderId, razorpayPaymentId, razorpayOrderId, razorpaySignature }
  });
  notifyCommercialAccessChanged();
  return result;
}

export async function reconcileSubscriptionPayment({ orderId, paymentId }) {
  const result = await request('reconcile_payment', {
    method: 'POST',
    requireAuth: true,
    body: { orderId, paymentId }
  });
  notifyCommercialAccessChanged();
  return result;
}

// ---------------------------------------------------------------------------
// Customer portal
// ---------------------------------------------------------------------------

export async function fetchMySubscriptions() {
  const user = auth.currentUser;
  if (!user) return { subscriptions: [], entitlements: [], purchases: [], orders: [], unreadNotifications: 0 };

  const data = await request('my_subscriptions', { requireAuth: true });
  return {
    benefits: data.benefits, explanationAllowance: data.explanationAllowance,
    subscriptions: data.subscriptions || [],
    entitlements: data.entitlements || [],
    purchases: data.purchases || [],
    orders: data.orders || [],
    unreadNotifications: data.unreadNotifications || 0
  };
}

export async function fetchMyPurchases() {
  const data = await request('my_purchases', { requireAuth: true });
  return data.purchases || [];
}

export async function fetchMyNotifications() {
  const data = await request('my_notifications', { requireAuth: true });
  return data.notifications || [];
}

export async function markNotificationRead(id = 'all') {
  return request('mark_notification_read', { method: 'POST', requireAuth: true, body: { id } });
}

export async function cancelAutoRenew(subscriptionId) {
  return request('cancel_autorenew', { method: 'POST', requireAuth: true, body: { subscriptionId } });
}

// ---------------------------------------------------------------------------
// Admin API
// ---------------------------------------------------------------------------

export async function adminRequest(action, { method = 'GET', params = {}, body } = {}) {
  return request(action, { method, params, body, requireAuth: true });
}

export const adminFetchSettings = () => adminRequest('admin_settings').then((d) => d.settings || {});
export const adminSaveSettings = (settings) => adminRequest('admin_save_settings', { method: 'POST', body: { settings } });
export const adminFetchAnalytics = (section = 'overview') => adminRequest('admin_analytics', { params: { section } }).then((d) => d.data || {});
export const adminFetchPlans = () => adminRequest('admin_plans').then((d) => d.plans || []);
export const adminSavePlan = (plan) => adminRequest('admin_save_plan', { method: 'POST', body: plan });
export const adminArchivePlan = (id, status = 'archived') => adminRequest('admin_archive_plan', { method: 'POST', body: { id, status } });
export const adminFetchPlanVersions = (id) => adminRequest('admin_plan_versions', { params: { id } }).then((d) => d.versions || []);
export const adminFetchPackages = () => adminRequest('admin_packages').then((d) => d.packages || []);
export const adminSavePackage = (pkg) => adminRequest('admin_save_package', { method: 'POST', body: pkg });
export const adminArchivePackage = (id, status = 'archived') => adminRequest('admin_archive_package', { method: 'POST', body: { id, status } });
export const adminFetchPackageVersions = (id) => adminRequest('admin_package_versions', { params: { id } }).then((d) => d.versions || []);
export const adminFetchBenefits = () => adminRequest('admin_benefits').then((d) => d.benefits || []);
export const adminSaveBenefit = (benefit) => adminRequest('admin_save_benefit', { method: 'POST', body: benefit });
export const adminArchiveBenefit = (id, status = 'archived') => adminRequest('admin_archive_benefit', { method: 'POST', body: { id, status } });
export const adminFetchInbox = (params) => adminRequest('admin_inbox', {params});
export const adminFetchInboxCount = () => adminRequest('admin_inbox_count');
export const adminMarkInboxRead = async (id) => {
  const result = await adminRequest('admin_inbox_read', {method:'POST', body:{id}});
  window.dispatchEvent(new Event('onlibry-admin-inbox-changed'));
  return result;
};
export const adminFetchFileAccessRequests = (before) =>
  adminRequest('admin_file_access_requests', {params:{before}});
export const adminFetchContentPrices = (params = {}) => adminRequest('admin_content_prices', { params });
export const adminSyncContentPrices = () => adminRequest('admin_sync_content_prices', { method: 'POST', body: {} });
export const adminSaveContentPrice = (payload) => adminRequest('admin_save_content_price', { method: 'POST', body: payload });
export const adminFetchCatalog = () => adminRequest('admin_catalog').then((d) => d.catalog || { files: [], mocktests: [], quizzes: [], categories: [] });
export const adminFetchSubscriptions = (params = {}) => adminRequest('admin_subscriptions', { params }).then((d) => d.subscriptions || []);
export const adminUpdateSubscription = (payload) => adminRequest('admin_update_subscription', { method: 'POST', body: payload });
export const adminFetchCustomers = (search = '') => adminRequest('admin_customers', { params: { search } }).then((d) => d.customers || []);
export const adminFetchCustomerProfile = (userId) => adminRequest('admin_customer_profile', { params: { userId } });
export const adminSaveCustomer = (customer) => adminRequest('admin_save_customer', { method: 'POST', body: customer });
export const adminFetchPayments = (status = '') => adminRequest('admin_payments', { params: { status } });
export const adminFetchRefunds = () => adminRequest('admin_refunds').then((d) => d.refunds || []);
export const adminCreateRefund = (payload) => adminRequest('admin_create_refund', { method: 'POST', body: payload });
export const adminFetchCoupons = () => adminRequest('admin_coupons').then((d) => d.coupons || []);
export const adminSaveCoupon = (coupon) => adminRequest('admin_save_coupon', { method: 'POST', body: coupon });
export const adminToggleCoupon = (id, status) => adminRequest('admin_toggle_coupon', { method: 'POST', body: { id, status } });
export const adminFetchEntitlements = (params = {}) => adminRequest('admin_entitlements', { params }).then((d) => d.entitlements || []);
export const adminGrantAccess = (payload) => adminRequest('admin_grant_access', { method: 'POST', body: payload });
export const adminRevokeEntitlement = (id) => adminRequest('admin_revoke_entitlement', { method: 'POST', body: { id } });
export const adminFetchEvents = (params = {}) => adminRequest('admin_events', { params });

// Streams the authorized LoggerX CSV export from the backend (server-side, so
// the browser never loads the full event table just to export it).
export async function adminDownloadEventsCsv(params = {}) {
  const search = new URLSearchParams({ action: 'admin_events', format: 'csv' });
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const response = await fetch(`/api/subscriptionx?${search.toString()}`, {
    headers: await authHeaders(true),
    cache: 'no-store'
  });
  if (!response.ok) {
    let message = `Export failed (${response.status})`;
    try { message = (await response.json()).error || message; } catch { /* ignore */ }
    throw new Error(message);
  }
  return response.blob();
}
export const adminFetchNotifications = () => adminRequest('admin_notifications').then((d) => d.notifications || []);
export const adminSendNotification = (payload) => adminRequest('admin_send_notification', { method: 'POST', body: payload });
export const adminFetchAuditLogs = () => adminRequest('admin_audit_logs').then((d) => d.logs || []);

export function adminProposeCommercialForm(kind,prompt,current) {
  return request('admin_commercial_proposal',{method:'POST',body:{kind,prompt,current},requireAuth:true});
}
