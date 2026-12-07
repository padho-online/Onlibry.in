# SubscriptionX - Handover

## Current status — 7 December 2026 IST

The root [handover](../../HANDOVER.md#current-continuation-checkpoint--7-december-2026-ist)
and [release acceptance](RELEASE_ACCEPTANCE.md) govern continuation. Earlier
notes below refer to the original SubscriptionX launch, not the isolated fresh
Worker. The owner chose fresh operational storage, no historical import, and
an owner-initiated restricted Live Mode payment. Existing live credentials,
customer access and public checkout must remain in place while the verification
is pending.

Start by confirming the three missing Razorpay secret bindings on
`onlibry-subscriptionx-fresh` and the independent webhook. The exact preview,
Worker version, event names and rollback procedure are in the root handover.
No financial operation has been performed.

## Production deployment — 7 December 2026 IST (OpenCode recovery)

- Deployed application source `71cdc70` (identical to `origin/main` and
  `codex/onlibry-system-upgrade`) to Vercel production
  `dpl_KvsQS5aid7FUJMvN5b1oJhZeLGWY`, aliased to `https://onlibry.in`.
- Production Worker `onlibry-subscriptionx` redeployed from `71cdc70` as
  `90212beb-f8ff-477f-aa14-3cdc3a0e9f22`. The previous Worker predated the
  captured-payment, restricted-verification and LoggerX/saved-file changes that
  the deployed frontend already calls.
- `onlibry-subscriptionx-db` already contained the `0003` schema (verified:
  identity columns, event indexes, `sub_customer_saved_files`, CRM profile
  columns and LoggerX policy settings); the migration was missing from
  `d1_migrations`, so the ledger row was recorded. No table was dropped and no
  data was changed.
- The fresh commercial Worker `onlibry-subscriptionx-fresh`
  (`67cd58a2-7ca6-4cbc-baf3-057da551393c`) and fresh D1 are unchanged; fresh D1
  has migrations `0001`–`0003`.
- Public checkout remains paused at the Vercel proxy
  (`ONLIBRY_PUBLIC_CHECKOUT_PAUSED=true`): `POST
  /api/subscriptionx?action=create_order` returns 503. The only enabled checkout
  path is the account-restricted `verification=1` route, which targets the
  fresh Worker and returned 401 when signed out.
- Smoke: HTTP 200 for `/`, `/mock-tests`, `/quizzes`, `/files`, `/sitemap.xml`
  and `/subscriptionx?verification=1`; `GET /api/subscriptionx?action=plans`
  returned `{"success":true,"plans":[]}`; direct Worker calls returned 401. See
  the root handover for rollback and next steps.

## Historical launch notes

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
- `subscriptionx/migrations/0003_loggerx_identity_savedfiles.sql` - LoggerX identity,
  saved-file state, indexes and policy settings (V1.1).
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
- `src/services/loggerService.js` - LoggerX-only batched/retrying activity client
  (Google Sheets logging retired).
- `src/services/subscriptionService.js` - client API surface (including
  `adminFetchCustomerProfile` and `adminDownloadEventsCsv`).
- `src/services/recommendationService.js` - compatibility wrapper.

## V1.1 - LoggerX single source of truth

- Google Sheets activity logging is retired. `VITE_LOGS_SHEET_API_URL` is no
  longer referenced by code and the unused hardcoded Apps Script logger
  (`src/services/firebaseLogger.js`) was deleted.
- `loggerService.js` queues events, batches up to 20 per request, retries with
  capped exponential backoff, caps the queue at 200 and flushes on
  `visibilitychange` / `pagehide` / `beforeunload`. Logging failures never block
  the user action that produced them.
- Real producers exist for account (login/registration/logout/session), page
  views, files (view/read/download), saved files (save/unsave after success plus
  current-state sync), search, mock/quiz start/complete, checkout/coupon/abandon/
  failure, blog, current affairs and ads.
- Identity is trusted only from the Vercel proxy headers `X-User-Id`,
  `X-User-Name`, `X-User-Email`; the Worker ignores body identity whenever
  `SUBSCRIPTION_GATEWAY_SECRET` is set. Guests are stored as anonymous sessions
  with `user_id = NULL` and shown as `Guest`.
- Current saved files live in `sub_customer_saved_files` (display only) and are
  kept separate from `file_saved` / `file_unsaved` event history in the CRM.
- Admin LoggerX tab: text search across UID/name/email/resource, event/module/
  category/status/auth/date filters, server pagination, expandable event details,
  clickable customer profiles and an authorized CSV export capped at 5000 rows.
  Timestamps are stored in UTC and rendered in IST.
- CRM profile drawer exposes identity/dates/sessions, current saved files,
  save/unsave + view/download/search history, exam performance, orders,
  subscriptions, refunds, preferred categories/subjects, recommendations and a
  full timeline.
- Admin plan/package manager gained preview, duplicate and version history.
- Recommendations weight saves highest, apply time decay, subtract unsaves and
  exclude already-owned plans/packages. Routine recommendations never call Gemini.

### Applying V1.1

```bash
npx wrangler@4 d1 execute onlibry-subscriptionx-db \
  --remote --file=subscriptionx/migrations/0003_loggerx_identity_savedfiles.sql
npx wrangler@4 deploy --config subscriptionx/wrangler.toml
```

Do not edit `0001`/`0002`; they are already applied remotely.

### Documentation

- `docs/subscriptionx/` - architecture, API, access rules, schema, events,
  deployment, migration report, progress, tasks, test results, handover.

## Verified State

- D1 migrations `0001` + `0002` + `0003` are present remotely. `0003` was
  applied manually earlier and its ledger row was recorded on 2026-12-07 after
  schema verification.
- Worker deployed:
  `https://onlibry-subscriptionx.mdhabibul12212141.workers.dev`
  (production version `90212beb-f8ff-477f-aa14-3cdc3a0e9f22` from `71cdc70`;
  earlier V1.1 code version `884b01dc-7ae5-4933-8597-e10f28f21f0a`).
- Vercel production `dpl_KvsQS5aid7FUJMvN5b1oJhZeLGWY` from `71cdc70` is Ready
  and aliased to `https://onlibry.in`.
- `SUBSCRIPTION_GATEWAY_SECRET` set on the Worker and in Vercel production.
- Direct Worker calls without the gateway secret return 401.
- Razorpay live keys and webhook secret set on the Worker (founder authorized).
  A synthetic signed webhook request returns
  `{"success":true,"ignored":"unknown_order"}`; an invalid signature returns 401.
- Razorpay webhook `U8qVvpMwViPDdB` is active for `payment.authorized`,
  `payment.captured`, `payment.failed`, `refund.created` and `refund.processed`.
- `VITE_LOGS_SHEET_API_URL` removed from Vercel Production and Preview; no code
  references remain.
- `node subscriptionx/test.js` passes (17 sections).
- `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`,
  `node src/adsmanagerx/config.test.mjs`,
  `node src/adsmanagerx/services/gptService.test.mjs` pass.
- `npm run build` passes.
- Targeted ESLint is clean for the new SubscriptionX files. Header/App/
  AdminDashboard still have pre-existing lint errors.

## Environment Variables

Worker (names only):

- `SUBSCRIPTION_GATEWAY_SECRET` (set)
- `RAZORPAY_KEY_ID` (set)
- `RAZORPAY_KEY_SECRET` (set)
- `RAZORPAY_WEBHOOK_SECRET` (set)

Vercel:

- `SUBSCRIPTION_GATEWAY_SECRET` (set for Production; applies on next deploy)
- `VITE_RAZORPAY_KEY_ID` (set)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (set, used by the legacy server-side flow)
- `RAZORPAY_WEBHOOK_SECRET` (set, used by the legacy webhook route)
- `SUBSCRIPTION_WORKER_URL` (optional; default matches the deployed Worker)
- `SUBSCRIPTION_FIRESTORE_MIRROR` (optional)

Never commit or print secret values. See `RAZORPAY_CREDENTIALS.md` for the
credential locations, reuse verdict and rotation procedure.

## Continuation Steps

1. Review the diff on `subscriptionx-v1`; keep the pre-existing dirty files
   (`api/render.js`, `blog-api/`, Files pages, `lib/sheet-catalog.js`) untouched.
2. Run:
   ```bash
   node subscriptionx/test.js
   npm run build
   ```
   Migration `0003` and the V1.1 Worker are already deployed; re-run the commands
   in the "Applying V1.1" section only if the Worker or migration changes again.
3. Deploy the frontend through the normal review/merge process. Do not replace the
   legacy `/pricing` flow.
4. As an IndexX admin, open `/admin/subscriptionx` and create the real plans,
   packages, coupons and settings.
5. Verify `/subscriptionx` shows the configured catalog and that a free/zero-price
   plan activates end-to-end.
6. Razorpay keys and the webhook are already configured. Before the first real
   payment, confirm with the founder, then run one low-value live purchase and a
   test refund, and verify D1 + Firestore mirror + LoggerX + refund status.
7. Decide whether legacy Firestore purchases must be imported into the portal.
8. Rotate the Razorpay live key at your convenience (see `RAZORPAY_CREDENTIALS.md`)
   because the old secret exists in Git history.

## Important Behaviour

- Every checkout price is re-read from D1; client amounts are ignored.
- Fulfillment is idempotent per order/payment; coupon usage cannot double-count.
- `evaluate_access` has no implicit admin bypass; admins grant access explicitly.
- `dynamic` packages grant only selector-matched resources, never the whole site.
- The Firestore mirror only extends access and never deletes history.
- `/pricing` and the legacy purchase flow remain live and unchanged.

## Blockers

- The frontend is deployed, but public commercial checkout stays paused until
  the founder completes and verifies the restricted live payment and the release
  acceptance checklist. Do not remove `ONLIBRY_PUBLIC_CHECKOUT_PAUSED` yet.
- No production catalog data yet (business decision; create it in the admin console).
- Legacy purchase reconciliation not implemented.
- Remote deletion of the retired logging Apps Script needs Google account access.
