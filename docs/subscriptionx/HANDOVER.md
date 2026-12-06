# SubscriptionX - Handover

## Branch / Worktree

- Branch: `subscriptionx-v1`
- Worktree: `C:\Users\mdhab\.local\share\opencode\worktree\c04fea\subscriptionx-v1`
- Baseline: `bb9eca2`
- Verified commit: `ab1f5ce`
- The SubscriptionX changes are intentionally isolated from the main ExamEngineX
  working branch.

## Key Files

### Backend / Infrastructure

- `subscriptionx/worker.js` - complete SubscriptionX Cloudflare Worker.
- `subscriptionx/migrations/0001_subscriptionx_init.sql` - base schema (applied).
- `subscriptionx/migrations/0002_subscriptionx_hardening.sql` - hardening (applied).
- `subscriptionx/wrangler.toml` - Worker name, D1 binding, migrations dir.
- `subscriptionx/test.js` - test suite.
- `lib/subscriptionx-core.js` - Vercel auth proxy + Firestore mirror.
- `api/indexx.js` - engine routing for `subscriptionx` / `loggerx`.
- `vercel.json` - `/api/subscriptionx` and `/api/loggerx` rewrites.

### Frontend

- `src/services/subscriptionService.js` - client API surface.
- `src/pages/SubscriptionXPage.jsx` - storefront.
- `src/pages/MySubscriptionsPage.jsx` - customer portal.
- `src/pages/admin/SubscriptionManager.jsx` - 21-tab admin console.
- `src/App.jsx` - routes (`/subscriptionx`, `/my-subscriptions`, `/admin/subscriptionx`).
- `src/pages/admin/AdminDashboard.jsx` - SubscriptionX admin tab.
- `src/components/Header.jsx` - Plans / My Plan links.
- `src/services/loggerService.js` - legacy exports + LoggerX ingestion.
- `src/services/recommendationService.js` - compatibility wrapper.

### Documentation

- `docs/subscriptionx/` - architecture, API, access rules, schema, events,
  deployment, migration report, progress, tasks, test results, handover.

## Verified State

- D1 migrations 0001 + 0002 applied remotely.
- Worker deployed:
  `https://onlibry-subscriptionx.mdhabibul12212141.workers.dev`
  (version `1750c2df-9acc-42c6-b8f1-4158e8180d5d`).
- `SUBSCRIPTION_GATEWAY_SECRET` set on the Worker and in Vercel production.
- Direct Worker calls without the gateway secret return 401.
- Razorpay webhook route bypasses the gateway secret and is signature-verified;
  without `RAZORPAY_WEBHOOK_SECRET` it returns 503.
- `node subscriptionx/test.js` passes.
- `npm run build` passes.
- Targeted ESLint is clean for the new SubscriptionX files. Header/App/
  AdminDashboard still have pre-existing lint errors.

## Environment Variables

Worker (names only):

- `SUBSCRIPTION_GATEWAY_SECRET` (set)
- `RAZORPAY_KEY_ID` (not set)
- `RAZORPAY_KEY_SECRET` (not set)
- `RAZORPAY_WEBHOOK_SECRET` (not set)

Vercel:

- `SUBSCRIPTION_GATEWAY_SECRET` (set for Production; applies on next deploy)
- `SUBSCRIPTION_WORKER_URL` (optional; default matches the deployed Worker)
- `SUBSCRIPTION_FIRESTORE_MIRROR` (optional)

Never commit or print secret values.

## Continuation Steps

1. Review the diff on `subscriptionx-v1`; keep the pre-existing dirty files
   (`api/render.js`, `blog-api/`, Files pages, `lib/sheet-catalog.js`) untouched.
2. Run:
   ```bash
   node subscriptionx/test.js
   npm run build
   ```
3. Deploy the frontend through the normal review/merge process. Do not replace the
   legacy `/pricing` flow.
4. As an IndexX admin, open `/admin/subscriptionx` and create the real plans,
   packages, coupons and settings.
5. Verify `/subscriptionx` shows the configured catalog and that a free/zero-price
   plan activates end-to-end.
6. Obtain explicit founder authorization before enabling real payments, then:
   - set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` on the
     Worker;
   - register the webhook URL with the supported events;
   - run one real low-value purchase and confirm D1 + Firestore mirror + refund path.
7. Decide whether legacy Firestore purchases must be imported into the portal.

## Important Behaviour

- Every checkout price is re-read from D1; client amounts are ignored.
- Fulfillment is idempotent per order/payment; coupon usage cannot double-count.
- `evaluate_access` has no implicit admin bypass; admins grant access explicitly.
- `dynamic` packages grant only selector-matched resources, never the whole site.
- The Firestore mirror only extends access and never deletes history.
- `/pricing` and the legacy purchase flow remain live and unchanged.

## Blockers

- No Razorpay keys in the Worker (intentional until authorization).
- No frontend deployment yet.
- No production catalog data yet (business decision).
- Legacy purchase reconciliation not implemented.
