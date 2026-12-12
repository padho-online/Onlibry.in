// API access policy for the Cloudflare frontend.
//
// The preview Worker deliberately refuses most stateful API routes so a staging
// URL can never read or write production data. Production hostnames serve the
// same handlers the Vercel functions served, so cutover does not depend on any
// Vercel runtime. This module keeps that decision in one testable place so the
// staging restrictions cannot silently narrow the production route table.
import { engines } from './routes.js';

// Routes handled directly by the frontend Worker before this policy applies.
export const localPaths = new Set([
  '/api/render',
  '/api/books',
  '/api/sitemap',
  '/api/internal/credential-check',
  '/api/render-queue',
  '/api/razorpay-webhook',
]);

// Handlers mounted from `api/` and dispatched by engine name.
export const standalonePaths = new Set([
  '/api/indexx',
  '/api/instagram',
  '/api/instagram-autodetect',
  '/api/instagram-scheduler',
  '/api/pdf-fetch',
  '/api/sync-users',
]);

export const legacyPaths = new Set([...standalonePaths, ...Object.keys(engines)]);

// SubscriptionX storefront and LoggerX share the SubscriptionX gateway.
export const gatewayPaths = new Set(['/api/subscriptionx', '/api/loggerx']);

// File administration has its own Firebase authorization and upstream key.
export const fileAdminPrefix = '/api/file-admin/';
export const blogAuthorPrefix = '/api/blog-author/';

// Read-only SubscriptionX actions that a preview may call.
export const previewReads = new Set(['public_settings', 'plans', 'packages', 'benefits',
  'my_subscriptions', 'my_purchases', 'my_notifications', 'unlock_options', 'evaluate_access',
  'file_delivery', 'algorithm_discover', 'algorithm_guest_discover', 'recommendations']);

// Existing admin read endpoints are individually allowlisted for the isolated
// preview. Their handlers still verify the Firebase admin identity. No admin
// mutation is permitted through this preview policy.
export const previewAdminReads = new Set([
  'admin_settings', 'admin_analytics', 'admin_plans', 'admin_plan_versions',
  'admin_packages', 'admin_package_versions', 'admin_benefits', 'admin_inbox',
  'admin_inbox_count', 'admin_file_access_requests', 'admin_content_prices',
  'admin_catalog', 'admin_subscriptions', 'admin_customers', 'admin_customer_profile',
  'admin_payments', 'admin_refunds', 'admin_coupons', 'admin_entitlements', 'admin_events',
]);

export function knownApiPath(path) {
  return localPaths.has(path)
    || gatewayPaths.has(path)
    || legacyPaths.has(path)
    || path === '/api/instagram-autorender'
    || path === '/api/create-order'
    || path === '/api/exam-updates'
    || path.startsWith(fileAdminPrefix)
    || path.startsWith(blogAuthorPrefix);
}

// Returns null when the route is served, or a short reason when it is not.
// `staging` is true for every hostname except the production pair.
export function apiRefusal({ path, method, query, action, env = {}, staging, isolatedPreview }) {
  const preview = staging && !isolatedPreview;
  const previewOrReads = staging && isolatedPreview;

  if (path === '/api/instagram-autorender') {
    // Production serves the existing admin API as well as signed scheduler
    // POSTs. The handler independently verifies Firebase admin identity for
    // admin actions and SCHEDULERX_SECRET for scheduled ticks. Preview remains
    // read-only even when isolated preview reads are enabled.
    if (!['GET', 'POST'].includes(method)) return 'method';
    if (preview) return 'staging';
    if (previewOrReads && method !== 'GET') return 'staging-read-only';
    return null;
  }

  if (gatewayPaths.has(path)) {
    if (!env.SUBSCRIPTION_GATEWAY_SECRET) return 'unconfigured';
    if (preview) return 'staging';
    if (previewOrReads) {
      const allowedUserRead = previewReads.has(action) && ['GET', 'POST'].includes(method);
      const allowedAdminRead = previewAdminReads.has(action) && method === 'GET';
      if (!allowedUserRead && !allowedAdminRead) return 'staging-read-only';
    }
    return null;
  }

  if (legacyPaths.has(path)) {
    if (preview) return 'staging';
    if (previewOrReads && method !== 'GET') return 'staging-read-only';
    return null;
  }

  return null;
}
