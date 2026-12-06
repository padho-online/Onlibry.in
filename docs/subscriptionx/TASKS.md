# SubscriptionX - Tasks

## Completed

- [x] Create D1 database `onlibry-subscriptionx-db`.
- [x] Write `0001_subscriptionx_init.sql` and `0002_subscriptionx_hardening.sql`.
- [x] Apply both migrations to the remote D1 database.
- [x] Implement the Cloudflare Worker (`subscriptionx/worker.js`):
  - [x] Public catalog, settings, recommendations and LoggerX ingestion.
  - [x] Central entitlement engine and expiry sweep.
  - [x] Server-side Razorpay order creation and HMAC verification.
  - [x] Idempotent fulfillment, coupon redemption and notifications.
  - [x] Razorpay webhook with signature verification and amount checks.
  - [x] Refund creation and refund webhook updates.
  - [x] CRM, analytics, notifications, audit logs and all admin actions.
- [x] Implement Vercel proxy `lib/subscriptionx-core.js` with Firebase/admin
      verification, identity injection and Firestore entitlement mirror.
- [x] Route `/api/subscriptionx` and `/api/loggerx` through `api/indexx.js` and
      `vercel.json` without adding a Vercel function.
- [x] Build `src/services/subscriptionService.js` (storefront, checkout, portal, admin).
- [x] Build `src/pages/SubscriptionXPage.jsx` (`/subscriptionx`).
- [x] Build `src/pages/MySubscriptionsPage.jsx` (`/my-subscriptions`).
- [x] Build `src/pages/admin/SubscriptionManager.jsx` with 21 tabs.
- [x] Wire routes in `src/App.jsx` and add the admin tab in `AdminDashboard.jsx`.
- [x] Add Header navigation links for Plans and My Plan.
- [x] Restore legacy LoggerX consumers (`logUserLogin`, `logCartAction`,
      `logPaymentEvent`, `logUserPurchase`, etc.).
- [x] Add deterministic 35/25/20/10/10 recommendation scoring with subject matching.
- [x] Fix dynamic packages so they only unlock selector-matched content.
- [x] Block purchase of scheduled plans before `start_date`.
- [x] Let the Razorpay webhook bypass the internal gateway secret (signature auth).
- [x] Run unit/integration tests, build and targeted lint.
- [x] Deploy the Worker and configure the gateway secret.

## Pending

- [ ] Review and deploy the frontend routes (do not replace `/pricing`).
- [ ] Create production plans/packages/coupons in **Admin -> SubscriptionX**.
- [ ] Authorize and configure Razorpay keys on the Worker, register the webhook and
      run one real verification purchase.
- [ ] Reconcile legacy Firestore purchases into the SubscriptionX portal if required.
- [ ] Decide whether/when to cut existing gating over from Firestore to D1.
- [ ] Add a founder-approved starter catalog seed (prices are a business decision).
