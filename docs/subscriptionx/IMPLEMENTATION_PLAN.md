# SubscriptionX - Implementation Plan

Status legend: `[x]` implemented and verified in code, `[~]` implemented but not
production-configured/deployed, `[ ]` pending.

## Phase 1 - Foundation

- [x] Isolated worktree/branch `subscriptionx-v1`.
- [x] D1 database `onlibry-subscriptionx-db` created.
- [x] `0001` schema and `0002` hardening migrations applied remotely.
- [x] Worker configuration and Vercel engine routing.

## Phase 2 - Plan & Package Management

- [x] Dynamic plan CRUD with immutability versions and scheduled visibility.
- [x] Dynamic/static package CRUD with selector-based content.
- [x] Plan-to-package links.
- [x] Admin catalog picker (files/folders/mocks/quizzes/categories).
- [~] Production catalog data (plans/packages/coupons) still to be created.

## Phase 3 - Entitlement Engine

- [x] Direct, package, subscription and category/subject resolution.
- [x] Lifetime/expiry handling and expiry sweep.
- [x] Explicit admin grants and revocation.
- [x] Dynamic packages scoped to selectors.
- [ ] Content-URL signing/short-lived download URLs (not implemented; existing
      download gating remains in the current pages).

## Phase 4 - Payments & Subscription Lifecycle

- [x] Server-side Razorpay order creation.
- [x] Payment HMAC, order id, amount, capture status checks.
- [x] Idempotent fulfillment and coupon redemption.
- [x] Signature-verified Razorpay webhook.
- [x] Refund creation and refund webhook updates.
- [x] Renewal extension without shortening active time.
- [~] Razorpay production keys/webhook registration and a real verification
      purchase (requires founder authorization).

## Phase 5 - LoggerX

- [x] Ingestion API with batching and event-key idempotency.
- [x] Client integration for account/page/file/search/exam/commerce events.
- [x] Customer profile upsert and admin event explorer.

## Phase 6 - CRMX & Analytics

- [x] Customer profiles, search, notes and segments.
- [x] Overview/revenue/CRM/content/search/exam/funnel/retention/recommendation
      analytics.
- [x] CSV export in the admin console.
- [ ] Historical legacy-purchase reconciliation into CRM/portal.

## Phase 7 - Recommendations & Notifications

- [x] Deterministic 35/25/20/10/10 scoring with time decay and subject matching.
- [x] Plan/package recommendations.
- [x] Payment/subscription/system notifications.

## Phase 8 - Customer & Admin UI

- [x] `/subscriptionx` storefront (plans, packages, coupons, Razorpay checkout,
      empty/disabled states).
- [x] `/my-subscriptions` portal (plans, entitlements, orders, notifications).
- [x] 21-tab admin console.
- [x] Header links and admin dashboard tab.
- [~] Production frontend deployment.

## Phase 9 - Verification & Handover

- [x] Test suite and Vite build passing.
- [x] Targeted lint clean for new files.
- [x] Worker deployed with gateway protection.
- [x] Documentation suite updated.
- [ ] Real payment, production UI and reconciliation verification.
