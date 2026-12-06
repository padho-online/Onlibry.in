# SubscriptionX - Progress Tracking

## Active Branch / Worktree

- Branch: `subscriptionx-v1`
- Worktree: `C:\Users\mdhab\.local\share\opencode\worktree\c04fea\subscriptionx-v1`
- Baseline commit: `bb9eca2`
- Verified commit: `ed6532c` (`Add isolated SubscriptionX plans, entitlements, payments and admin`)

## Database

- Cloudflare D1: `onlibry-subscriptionx-db`
  (`80f083c2-2040-4dc2-a573-da512bc51bf9`)
- `0001_subscriptionx_init.sql`: applied remotely.
- `0002_subscriptionx_hardening.sql`: applied remotely (13 commands).

## Deployment

- Worker `onlibry-subscriptionx` deployed:
  `https://onlibry-subscriptionx.mdhabibul12212141.workers.dev`
  (version `1750c2df-9acc-42c6-b8f1-4158e8180d5d`).
- `SUBSCRIPTION_GATEWAY_SECRET` configured on the Worker and in Vercel production.
- Direct unauthenticated Worker calls return 401; the Razorpay webhook route is
  reachable and waits for its own secret.
- Razorpay keys are intentionally not configured in the Worker yet, so paid checkout
  is disabled until the founder authorizes enabling real payments.
- Frontend routes are not deployed yet; legacy `/pricing` remains the live flow.

## Status Summary

- [x] Phase 1: Architecture, documentation and D1 setup
- [x] Phase 2: Plan and package management (admin CRUD, version snapshots, scheduling)
- [x] Phase 3: Central entitlement engine (direct, package, subscription, expiry)
- [x] Phase 4: Razorpay lifecycle (server order, HMAC verification, idempotent fulfillment, webhook, refunds)
- [x] Phase 5: LoggerX ingestion (events, dedupe key, profile upsert)
- [x] Phase 6: CRMX and analytics (customers, revenue, content, search, exams, funnel, retention)
- [x] Phase 7: Recommendations and notifications
- [x] Phase 8: Customer pages (`/subscriptionx`, `/my-subscriptions`) and 21-tab admin console
- [x] Phase 9: Verification and build
- [ ] Phase 10: Frontend production deployment after review
- [ ] Phase 11: Razorpay production configuration and a real verification purchase (requires authorization)
- [ ] Phase 12: Legacy purchase reconciliation into the SubscriptionX portal

## Verified Checks

- `node subscriptionx/test.js` - passing (14 sections; free/unauth/direct access,
  LoggerX dedupe, recommendations, coupons, Razorpay HMAC, admin catalog, free plan,
  idempotent package fulfillment, dynamic package scoping, scheduled-plan guard,
  webhook auth bypass, analytics).
- `npm run build` - passing.
- Targeted ESLint on new SubscriptionX files - no errors. Pre-existing React lint
  errors remain in `Header.jsx`, `App.jsx` and `AdminDashboard.jsx` (unrelated
  baseline issues).
- `node --check` on `subscriptionx/worker.js`, `subscriptionx/test.js` and
  `lib/subscriptionx-core.js` - passing.
- Live Worker smoke checks:
  - `GET /?action=public_settings` without secret -> 401 `Unauthorized gateway`.
  - `POST /?action=razorpay_webhook` without signature -> 503
    `Webhook secret is not configured`.

## Known Gaps

- No production plans/packages are seeded. Create them in Admin -> SubscriptionX.
- Legacy purchases are not imported into D1 and do not appear in
  `/my-subscriptions`; they still work through Firestore.
- Razorpay paid checkout is not enabled on the Worker yet.
- The frontend changes are not merged/deployed.
