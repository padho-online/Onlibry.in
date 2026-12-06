# SubscriptionX - Architecture & System Design

## Overview

SubscriptionX is the centralized monetization, subscription, package, entitlement,
CRM, activity logging (LoggerX) and recommendation ecosystem for Onlibry.in.

It is developed in the isolated `subscriptionx-v1` worktree/branch so that it does
not disturb the concurrent ExamEngineX work. The legacy `/pricing` cart flow stays
live and untouched; the new storefront is available at `/subscriptionx`.

## Runtime Architecture

```
React / Vite frontend
  |  /api/subscriptionx            -> api/indexx.js?engine=subscriptionx
  |  /api/loggerx                  -> api/indexx.js?engine=loggerx
  |  /api/payments (existing)      -> api/indexx.js?engine=payments
  v
Vercel function: lib/subscriptionx-core.js
  - verifies Firebase ID token
  - verifies IndexX admin for admin_* actions
  - strips client-supplied userId/adminId
  - forwards X-User-Id / X-Admin-Id + Bearer SUBSCRIPTION_GATEWAY_SECRET
  - mirrors new entitlements into the existing Firestore users/{uid} shape
  v
Cloudflare Worker: subscriptionx/worker.js
  - public catalog + recommendations + LoggerX ingestion
  - Razorpay order creation, signature verification, webhook handling
  - entitlement engine and subscription lifecycle
  - coupons, CRM, analytics, admin audit
  v
Cloudflare D1: onlibry-subscriptionx-db
```

## Key Files

| File | Responsibility |
| --- | --- |
| `subscriptionx/worker.js` | Whole server: routing, entitlement engine, Razorpay lifecycle, coupons, LoggerX, CRM/analytics, admin actions. |
| `subscriptionx/migrations/0001_subscriptionx_init.sql` | Normalized D1 schema. |
| `subscriptionx/migrations/0002_subscriptionx_hardening.sql` | Settings, idempotency and linkage columns/indexes. |
| `subscriptionx/test.js` | Node `node:sqlite` unit/integration test suite. |
| `subscriptionx/wrangler.toml` | Worker name, D1 binding and migrations directory. |
| `lib/subscriptionx-core.js` | Vercel auth proxy and Firestore mirror. |
| `api/indexx.js`, `vercel.json` | Engine routing without adding a 13th Vercel function. |
| `src/services/subscriptionService.js` | Browser API for storefront, portal and admin. |
| `src/pages/SubscriptionXPage.jsx` | `/subscriptionx` storefront. |
| `src/pages/MySubscriptionsPage.jsx` | `/my-subscriptions` customer portal. |
| `src/pages/admin/SubscriptionManager.jsx` | 21-tab admin console. |
| `src/services/loggerService.js` | Legacy sheet logging plus non-blocking LoggerX ingestion. |
| `src/services/recommendationService.js` | Compatibility wrapper over SubscriptionX recommendations. |

## Core Modules

1. **Plan Manager** - dynamic plans, validity, visibility, scheduling, immutable version snapshots.
2. **Package Manager** - static resource collections and selector-driven (`dynamic`) collections.
3. **Entitlement Engine** - single server-side decision function used by checkout and access checks.
4. **Subscription Lifecycle** - pending/trial/active/expiring_soon/expired/cancelled/suspended/refunded/revoked, renewal extension, expiry sweep.
5. **Razorpay Payments** - server-created orders, HMAC payment signature verification, amount/order validation, idempotent fulfillment, signature-verified webhook.
6. **Coupon Manager** - percentage/fixed discounts, caps, validity windows, per-user and total limits, redemption tracking.
7. **LoggerX** - structured event ingestion with optional client event-key deduplication and customer activity upsert.
8. **CRMX & Analytics** - customer profiles, segments, revenue/content/search/exam/funnel/retention/recommendation analytics.
9. **Recommendation Engine** - deterministic 35/25/20/10/10 scoring (category, recency, subject, popularity, freshness) with time decay.
10. **Notifications** - in-app payment, subscription and admin notifications.
11. **Audit Logs** - immutable records of administrative actions.

## Security & Isolation

- The Worker is protected by `SUBSCRIPTION_GATEWAY_SECRET`. Without a valid
  `Authorization: Bearer <secret>`, every non-webhook action returns 401.
- The Razorpay webhook is the only endpoint that bypasses the gateway secret; it is
  authenticated by `X-Razorpay-Signature` over the raw request body.
- The Vercel proxy is the only component trusted to set `X-User-Id` / `X-Admin-Id`.
  In production (`SUBSCRIPTION_GATEWAY_SECRET` set), the Worker ignores user/admin
  IDs supplied in query strings or JSON bodies.
- Admin actions require a verified IndexX admin, not just a logged-in user.
- Checkout always re-reads the price from D1; client amounts are never trusted.
- The Firestore mirror only grants or extends access. It never shortens a live
  subscription and never deletes purchase history.

## Cutover Position

- `/subscriptionx` and `/my-subscriptions` are new additive routes.
- `/pricing`, cart behavior and existing purchase flows are not replaced.
- Production frontend deployment is intentionally deferred until the SubscriptionX
  branch is reviewed and merged.
- Paid checkout remains disabled on the deployed Worker until Razorpay keys are
  explicitly configured for SubscriptionX.
