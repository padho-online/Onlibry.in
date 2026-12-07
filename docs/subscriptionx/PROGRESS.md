# SubscriptionX - Progress Tracking

## V1.1 - LoggerX single source of truth

- [x] Activity logging moved fully off Google Sheets; LoggerX-only client with
  batching, retry, dedupe and keepalive flush.
- [x] Migration `0003_loggerx_identity_savedfiles.sql` adds trusted identity
  snapshots, richer event/resource columns, saved-file state and indexes.
- [x] Proxy forwards verified Firebase name/email; Worker ignores client identity
  when the gateway secret is set. Guests are stored as anonymous sessions.
- [x] Producers added for auth, files, saved files, search, exams/quizzes,
  checkout, blog, current affairs and ads. Saved/unsaved events are written only
  after the underlying save/unsave succeeds.
- [x] CRM profile API returns current saved files, save/unsave history, views,
  downloads, searches, exam performance, orders, subscriptions, refunds,
  preferences, recommendations and a full timeline.
- [x] LoggerX admin UI: search, filters, date range, server pagination,
  expandable details, clickable profiles and authorized CSV export (IST display).
- [x] Content/search analytics report most viewed/downloaded/saved,
  save-to-download conversion, categories/subjects, demand and zero results.
- [x] Recommendations weight saves highest, decay over time, subtract unsaves and
  exclude owned plans/packages.
- [x] Admin plan/package UI now has preview, duplicate and version history.
- [x] Migration `0003` applied to the remote D1 database and the V1.1 Worker
  deployed (version `884b01dc-7ae5-4933-8597-e10f28f21f0a`).
- [ ] Frontend production deploy still waits for ExamEngineX reconciliation and
  explicit cutover approval.

## Active Branch / Worktree

- Branch: `subscriptionx-v1`
- Worktree: `C:\Users\mdhab\.local\share\opencode\worktree\c04fea\subscriptionx-v1`
- Baseline commit: `bb9eca2`
- Verified commit: `ab1f5ce` (`Require captured Razorpay payments before webhook fulfillment`)

## Database

- Cloudflare D1: `onlibry-subscriptionx-db`
  (`80f083c2-2040-4dc2-a573-da512bc51bf9`)
- `0001_subscriptionx_init.sql`: applied remotely.
- `0002_subscriptionx_hardening.sql`: applied remotely (13 commands).
- `0003_loggerx_identity_savedfiles.sql`: applied remotely (15 queries, V1.1).

## Deployment

- Worker `onlibry-subscriptionx` deployed:
  `https://onlibry-subscriptionx.mdhabibul12212141.workers.dev`
  (V1.1 version `884b01dc-7ae5-4933-8597-e10f28f21f0a`).
- Razorpay live keys and webhook secret set on the Worker. Webhook
  `U8qVvpMwViPDdB` is active for `payment.authorized`, `payment.captured`,
  `payment.failed`, `refund.created`, `refund.processed`. See
  `RAZORPAY_CREDENTIALS.md`.
- No real payment or refund has been initiated. The first live transaction needs
  explicit founder confirmation.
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

- `node subscriptionx/test.js` - passing (17 sections; free/unauth/direct access,
  LoggerX dedupe, trusted proxy identity, saved-state sync, CRM profile endpoint,
  admin event filters, recommendations, coupons, Razorpay HMAC, admin catalog,
  free plan, idempotent package fulfillment, dynamic package scoping,
  scheduled-plan guard, webhook auth bypass, analytics).
- `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`,
  `node src/adsmanagerx/config.test.mjs`,
  `node src/adsmanagerx/services/gptService.test.mjs` - passing.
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

## Exam analytics and paid access verification

- ExamEngineX now supplies the admin dashboard with starts, completions, unique students and normalized scores from stored attempts by exam type.
- Paid exam starts consult verified SubscriptionX entitlements and existing Razorpay grants. SubscriptionX combines valid access flags across grants and checks the authenticated user ID.
- ExamEngineX smoke and parser, SubscriptionX unit tests, AdsManagerX config and GPT service tests, and the production build passed locally.
- Changes are in the exam and subscription workers, their gateway handlers, and the admin subscription dashboard. No database migration is required for this change.
- Before release, reconcile with current main and verify a signed-in paid attempt, a previously purchased exam after a type edit, and existing subscription access. Sitewide entitlement enforcement, remaining analytics coverage, and production deployment are still pending.

SubscriptionX grants now surface in the file viewer and AdsManagerX. Folder-scoped Worker decisions are covered by a regression check. The browser still uses the existing external PDF delivery Worker, so signed media delivery and verified catalog-side folder membership remain release requirements. Current Affairs recognizes published categories in rendering and XML discovery and supplies published PIB article images in server-rendered metadata. ExamEngineX, SubscriptionX, AdsManagerX and the production build passed locally. No production migration or rollout was performed.

## File Worker release candidate

Recovered source and settings for the Cloudflare Worker onlibry. The candidate checks the active D1 file record before serving any bytes and requires operation-bound, expiring grants for protected views and downloads. Its Firebase-authenticated issuer uses SubscriptionX and server-written Razorpay grants. Static catalog metadata and XML sitemaps use only active, explicitly free items. PDF delivery tests, live catalog rendering checks, the production build and Wrangler dry run passed.

The live D1 catalog has no file-to-folder table. The SQL migration is prepared. Production release requires an audited import from the folder sheet (its current IDs are positional), reconciliation of existing legacy purchase and subscription records, verification of private R2 access, and signed-in browser checks including long reading sessions and mobile ranges. Set FILE_DELIVERY_SECRET on both the File Worker and Vercel and enable VITE_SECURE_FILE_DELIVERY only during the coordinated rollout. Production migrations and deploys have not been applied.

## Fresh commercial launch

Verified Windows CurrentUser-encrypted offline exports for legacy D1 user_purchases, the existing SubscriptionX D1 database, and Firebase payment collections, including 60 paymentLogs records. No production data was reset. Legacy D1 has 16 file purchase rows and 28 mock-test purchase rows with positive prices and payment references. SubscriptionX had no paid orders, active subscriptions or grants, or open refunds in the checked states. Confirm fulfillment, refund or another approved resolution for affected customers before withdrawing access. Verify and archive financial records in the Razorpay account and shared payment sheet separately.

Prepared opt-in fresh Firebase ledgers and rules, disabled the legacy profile mirror in fresh mode, and prepared stable folder IDs and importer. The live folder source had 32 rows and 39 hierarchy nodes. It had four shortcut links to mock-test and quiz pages and no exact PDF links. Populate reviewed file IDs from an authoritative folder membership export before selling folder access. The importer accepts folderPath and fileId pairs as its optional JSON manifest. It does not infer paid entitlements from keyword searches.

Folder import, PDF, payment, SubscriptionX, ExamEngineX and AdsManagerX checks and production build passed. Fresh mode is off in production. Before cutover, apply and validate the restrictive Firebase rules, provision clean commercial storage and verify checkout and access, plan an active-attempt drain, and confirm legacy logger sheet ownership. Keep all educational content and user accounts in place.

Production main now contains the separately reviewed public discovery release 128428c. The Cloudflare blog Worker deployed version 7c105a61-b1d1-4ccf-8b8e-3c623c5b18d9, with rollback version f70b583b-e16c-4df3-abf7-a642073107be. The new isolated D1 database onlibry-commerce-fresh has all three SubscriptionX schema migrations and zero existing orders, entitlements and activity events. It is not bound to live checkout. Folder packages and plan bundles containing folders fail checkout in the upgrade candidate until FOLDER_SALES_ENABLED is explicitly enabled. The targeted tests cover both routes. Continue with the paid-customer resolution before revoking access, fresh checkout verification and the coordinated cutover. No historical data was imported or deleted.

The fresh SubscriptionX Worker is deployed on Cloudflare, bound only to onlibry-commerce-fresh. Version 88268e68-cf09-44b6-9c48-c57b598aafc0 rejects unauthenticated gateway requests; authenticated plan catalog has zero rows. Checkout and folder sales are disabled. The gateway credential is stored under the local Onlibry WorkerCredentials directory with Windows CurrentUser encryption. The live Vercel application still targets the existing system. Payment confirmation now validates order identity, amount and currency before capture and grants only after confirmation of captured status. Tests covered cross-order, wrong-currency, authorized-only and repeated captured payment responses. Live SEO returned HTTP 200. Configure the isolated gateway and Razorpay test credentials in a protected Vercel preview before enabling checkout and running actual activation. No live Firebase rules or historical data were changed.

## Remaining production acceptance checks

- [ ] Fresh checkout: configure the exact fresh gateway in protected Vercel Preview, set Razorpay test credentials, verify browser capture and automatic activation, then switch new purchases. Do not import historical customer records. Keep existing access while obligations remain open.
- [ ] PlansX and Package Maker: visual package selection is on main (878709d). Instruction-only Gemini proposals are implemented for both forms and resolve names locally. Verify using an admin session and configured Gemini model. Verify plan renewal, cancellation, expired access and all advertised package benefits.
- [ ] Secure PDF and AdsManagerX: verify signed-in view, download, range and ad exemptions end to end. Keep folder sales disabled pending verified file associations. Coordinate the File Worker and frontend cutover.
- [ ] ExamEngineX: verify authorized paid start, resume across reloads, PDF import, published exam price updates and attempt preservation before switching student traffic.
- [ ] LoggerX, Analytics and User Management: verify fresh operational events, purchase/revenue counts, permission enforcement and customer profiles. Verify exact remote legacy logger source before deletion.
- [ ] TemplateStudioX and InstaPublishX: verify saved template render and approved slide order through scheduling and Instagram publication.
- [ ] Verify Firebase rule enforcement and complete coordinated production cutover after the above checks. Preserve live SEOX.

The mandatory per-requirement production checks and evidence are recorded in docs/subscriptionx/RELEASE_ACCEPTANCE.md.

Current status is recorded in [root handover](../../HANDOVER.md) and [mandatory acceptance](RELEASE_ACCEPTANCE.md). The owner must initiate the restricted Live Mode payment personally. Fresh checkout remains isolated.
