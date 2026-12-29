# SubscriptionX - Progress Tracking

## 29 December 2026 - Canonical CurrentAffairsX analytics and release

Added CAX-only canonical analytics in `subscriptionx/migrations/0037_current_affairs_canonical_views.sql`, `subscriptionx/current-affairs-analytics.js`, `subscriptionx/logger-validation.js`, and `subscriptionx/worker.js`. Qualified visible article views are validated server-side, deduplicated per visitor/article for 30 minutes, distinguished by authenticated or hashed guest identity, and paired with cumulative visible reading duration. Atomic triggers maintain compact totals, daily, reader and article summary tables; `admin_content_analytics?kind=current_affairs` and `admin_current_affairs_canonical_stats` read indexed summaries only, with all-time values equal by definition. Legacy raw `current_affairs_view` activity and legacy public counters stay separate and are never mixed. LoggerX validation now strips/limits fields and rejects malformed events for CAX while preserving existing event ingestion.

Production `onlibry-subscriptionx-db` applied migration `0037` (21 commands). Code commit `4e21c3b` deployed `onlibry-subscriptionx` version `d67ffea0-c237-44f4-9824-7493e8292465` (rollback `1be58946-f526-4c9f-b9b9-d80013398ea3`). A controlled production canonical CAX event recorded once (`ingested:1`); exact retry was skipped (`skipped:1`), and indexed D1 checks confirmed canonical row, article totals, receipt, reader row and single duplicate match. One deliberate verification view remains on article `2355914`; no seed or loop. Tests: `subscriptionx/current-affairs-analytics.test.mjs`, `subscriptionx/logger-validation.test.mjs`, `subscriptionx/test.js`, `subscriptionx/blog-analytics.test.mjs`. Rollback is Worker-version rollback while keeping additive CAX tables/triggers.

## 28 December 2026 - Canonical blog view analytics

Added canonical blog view storage and shared metrics in `subscriptionx/migrations/0036_blog_canonical_views.sql` and `subscriptionx/blog-analytics.js`, integrated through the existing `log_event` path in `subscriptionx/worker.js`. Public content fetches remain read-only; qualifying views are validated server-side, deduplicated for 30 minutes per visitor/post, tied to stable post IDs and updated through atomic summary triggers. `admin_blog_canonical_stats` and `admin_content_analytics` read compact indexed summaries; duration checkpoints update only the canonical view and exclude hidden-tab time. `user-activity.js` exposes `blog_view` in the LoggerX filter while preserving all existing actions, filters and deletion rules; `lib/subscriptionx-core.js` forwards only non-identity client headers needed to reject bots/prefetches/previews.

Production `onlibry-subscriptionx-db` applied `0036_blog_canonical_views.sql` on 28 December 2026 (21 commands, ledger updated). Code commit `488bac1` deployed `onlibry-subscriptionx` version `1be58946-f526-4c9f-b9b9-d80013398ea3` (rollback `a85936e0-74b4-4adb-9bdd-644bcdf89339`), `onlibry-blog-api` version `38ac6817-32c8-444e-986c-a97bbf329857` (rollback `e11b20b3-9393-49bc-bbfa-54b60f346672`), and `onlibry-web` version `764acd6c-4c69-4546-84ec-83c7b6b38b41` (rollback `28d1ab04-83c8-4596-a10c-f819e3f39ec2`). Raw legacy `posts.views` and historical activity rows were preserved; canonical metrics are separate. One deliberate controlled production verification view (and its dedup retry with zero writes) remains on the CWC article; no synthetic seed or inflation loop was run. Tests: `subscriptionx/blog-analytics.test.mjs`, `subscriptionx/test.js`, `subscriptionx/user-activity.test.mjs`, `tests/blog-canonical.browser.test.mjs`. Rollback is Worker version rollback; keep the additive tables/triggers.

## Reading sessions in LoggerX

Book and PDF reading checkpoints update the same event key on the existing activity table. Only the same authenticated owner or guest session can update the row. Retries and late checkpoints preserve the recorded close. The activity API supplies the timestamps and foreground duration alongside existing LoggerX filters and pagination. Release the Worker before the reader clients. This uses the current database schema.

## User Activity exclusions

An admin can pause logging for a signed-in test account and resume it later. Production applied `0035_user_activity_exclusions.sql` and deployed `724087f`. A signed-in test account recorded no User Activity rows while excluded. Removing the exclusion resumed Page visit, PDF read and Book read logging. Its existing records remained visible. The earlier activity gateway uses the same exclusions.

## 23 December 2026 — Expiry enforcement

Verified locally on baseline `d64ccec`. Active grant reads for content, Books, downloads, ads and explanations enforce their own time window and the parent subscription's time window when linked. This covers older plan explanation grants with no order ID. Subscription expiry is enforced on request, independent of the scheduled sweep. Per-capability deadlines keep an open PDF and ad slot from retaining stale permissions. The **Extend** control updates active linked grants together. The portal keeps purchase history and marks expired access inactive.

Changed `subscriptionx/{active-grants.js,worker.js,book-access.js,test.js}`, the PDF viewer, the AdsManagerX access hook and the admin handbook outputs. Tests check access immediately before and exactly at expiry, an expired package receipt, Books and separate entitlement lifetimes. Required suites, PDF delivery, Books API, frontend build and SubscriptionX Wrangler dry run passed. Ship the Worker before onlibry-web and verify an active and expired test account across both surfaces. Production release and signed-in production checks are pending. No migration is needed.

## 15 December 2026 — Razorpay Payment Audit & Webhook Hardening

- Verified `pay_UBQnY6uOUK0Ju8` (₹10, 13 Dec 2026), `pay_U9S9Wjq0gjYg3l` (₹10, 8 Dec 2026), and `pay_U9Hui100YvRFpE` (₹1, 8 Dec 2026) directly via Razorpay Live API (`rzp_live_SiS...`): all three are real, captured UPI payments (`captured: true`, `amount_refunded: 0`).
- Forwarded production `POST /api/razorpay-webhook` in `cloudflare/worker.js` to `SUBSCRIPTION_SERVICE`.
- Guarded `payment.authorized` webhooks against already-paid orders and backfilled `razorpay_signature` in `verify_payment` in `subscriptionx/worker.js`.
- Added `abandon_order` to `USER_ACTIONS` in `lib/subscriptionx-core.js`.

## 14 December 2026 — Books in SubscriptionX

Migration `0030_book_benefits.sql` applied to production and the verification query confirmed both existing benefits and the new Books benefit schema. The production Worker is `15bcdfc8-ed80-4f88-a534-188950b25259` from main `a93e285`. The SubscriptionX storefront returned HTTP 200. Live paid entitlement settlement remains outside this rollout check.

Baseline `836d3e2`. Individual Pricing now reads live published Books and links to BookAdminX Access & pricing. Plans display Book capabilities from selected packages. Independent benefits grant reading, PDF or offline capability for all Books or a selected ID. The purchase uses the existing checkout gate and entitlement-rule grant path. A disposable SQLite test verified book-scoped benefit fulfillment and checkout gating.

Apply `0030_book_benefits.sql` before deploying `subscriptionx/worker.js`. Then verify the edited SubscriptionX admin and storefront pages and run checkout acceptance with the existing feature gates in an approved environment.

## Admin recovery and checkout activation (12 December 2026)

The owner authorized changing `COMMERCIAL_CHECKOUT_PAUSED` to false. The gateway emergency pause is a separate production binding. Continue to use local settlement fixtures for testing and verify a real purchase before deploying the pending Firestore rules.


## Production infrastructure and security (12 December 2026)

The production SubscriptionX migration ledger shows no pending migrations. Saved Files now uses the verified Firebase identity through the account gateway. Local fresh-generation and reservation checks passed.

## Fresh commercial generation + atomic purchase reservations (12 December 2026, local)

Commercial records are now split by generation. Migration `0014_fresh_commercial_epoch.sql` adds `generation TEXT NOT NULL DEFAULT 'legacy'` to orders, payments, subscriptions, entitlements, entitlement rules, download permissions and explanation permissions, plus `sub_orders.legacy_settlement`, an indexed epoch record (`sub_commercial_epoch`, constant `fresh-1`) and an operator alert table (`sub_ops_alerts`). Every commercial insert stamps the active generation, every access/list/ownership query filters on it, and a grant inherits the generation of its order — so a historical order settled late is preserved as a paid financial record with `legacy_settlement=1`, raises one `late_legacy_settlement` alert, grants no access and does not refund automatically. Legacy rows are never deleted; My Purchases still shows them with `commercialGeneration` and `accessActive:false`.

Migration `0015_purchase_reservations.sql` adds `sub_purchase_reservations` keyed by `(user_id, resource_type, resource_id)`. Individual, cart and collection checkouts reserve their canonical resources before a Razorpay order is created; an overlapping checkout for the same account is refused with 409 and its just-created order row is removed, while an identical retry reuses the pending order. Reservations move to `consumed` on settlement and are released only when the order cannot be paid: refunded, never handed to the gateway, explicitly abandoned after Razorpay confirms no captured/authorized payment (`abandon_order`), or by the hourly bounded sweep after 24h with a gateway confirmation. A failed payment attempt is *not* treated as proof; the same Razorpay order may still be paid.

`subscriptionx/wrangler.toml` now pins `COMMERCIAL_CHECKOUT_PAUSED = "true"`. A deploy therefore cannot re-open checkout; only an explicit founder decision may flip it.

Verification: `node subscriptionx/test.js` (adds fresh-generation isolation, late-settlement and reservation concurrency coverage) exits 0. Migrations were registered in the local migration list; they have **not** been applied to production D1 and nothing was deployed.

## Gateway credential rotation (10 December 2026)

`SUBSCRIPTION_GATEWAY_SECRET` was rotated in place. The Worker verifies the previous value and the deployed `SUBSCRIPTION_GATEWAY_SECRET_NEXT` overlap binding through one pre-dispatch check, and a foreign value is rejected before dispatch. `SUBSCRIPTION_INTERNAL_SECRET`, the EXAM, Catalog and Blog service bindings and the separate Razorpay webhook HMAC configuration are unchanged. The caller `onlibry-web` holds the new value; the old value was not retired. See the [rotation plan](../CLOUDFLARE_MIGRATION.md#gateway-credential-recovery-and-rotation-plan).

The `onlibry-subscriptionx-fresh` Worker and `onlibry-commerce-fresh` D1 were retired on 9 December 2026 after confirming they held only synthetic verification data and no paid order, payment or entitlement. Production runs `onlibry-subscriptionx` against `onlibry-subscriptionx-db` through `subscriptionx/wrangler.toml`.

The Phase 1 staging Worker and D1 were retired on 9 December 2026 after verifying their settings and migration metadata. Use `node subscriptionx/test.js` and `node file-worker/delivery.test.js` locally.

## Verification-order reconciliation - 7 December 2026 IST (read-only)

- Fresh D1 `onlibry-commerce-fresh` holds 3 hidden verification plans,
  including `plan_6bb749b1094d` ("24-Hour Premium Plan", INR 1, 1 day).
- Exactly one order exists: `subverify_1ofux69`, item
  `plan_6bb749b1094d`, INR 1, status `created` (unpaid), Razorpay order
  reference present, `fulfilled_at` empty.
- Counts: 0 payments, 0 subscriptions, 0 refunds, 1 order. All 9 entitlements
  are `revoked`; 0 are active now.
- No order, payment, capture, refund or entitlement was created or modified.
  Public `create_order` still returns 503 and direct Worker calls return 401.
- The founder must complete/void this exact order before any replacement is
  created. After payment, verify capture, webhook audit, D1 fulfilment,
  automatic activation, entitlement grant, expiry and revocation.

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
- [x] Migration `0003` present on the remote D1 database (schema verified and
  ledger row recorded 2026-12-07); production Worker redeployed from `71cdc70`
  as `90212beb-f8ff-477f-aa14-3cdc3a0e9f22`.
- [x] Frontend deployed to production `https://onlibry.in` as
  `dpl_KvsQS5aid7FUJMvN5b1oJhZeLGWY`. Public checkout remains paused; the
  account-restricted verification route is the only enabled checkout path.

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
- `0003_loggerx_identity_savedfiles.sql`: schema present remotely; the
  `d1_migrations` row was recorded on 2026-12-07 after verifying every column,
  index, table and setting. No data changed.

## Deployment

- Worker `onlibry-subscriptionx` deployed:
  `https://onlibry-subscriptionx.mdhabibul12212141.workers.dev`
  (production version `90212beb-f8ff-477f-aa14-3cdc3a0e9f22` from `71cdc70`).
- Vercel production `dpl_KvsQS5aid7FUJMvN5b1oJhZeLGWY` from `71cdc70` is Ready
  on `https://onlibry.in`.
- Razorpay live keys and webhook secret set on the Worker. Webhook
  `U8qVvpMwViPDdB` is active for `payment.authorized`, `payment.captured`,
  `payment.failed`, `refund.created`, `refund.processed`. See
  `RAZORPAY_CREDENTIALS.md`.
- No real payment or refund has been initiated. The first live transaction needs
  explicit founder confirmation.
- `SUBSCRIPTION_GATEWAY_SECRET` configured on the Worker and in Vercel production.
- Direct unauthenticated Worker calls return 401; the Razorpay webhook route is
  reachable and waits for its own secret.
- Razorpay Live keys and the webhook secret are configured on the Worker, but
  public checkout is paused at the Vercel proxy
  (`ONLIBRY_PUBLIC_CHECKOUT_PAUSED=true`); paid checkout stays disabled until
  the founder completes and verifies the restricted payment.
- The frontend is deployed on `https://onlibry.in`; legacy `/pricing` remains
  live and unchanged.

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

### 7 December 2026 IST â€” Restricted Live checkout preparation

- Application checkpoint `41e4ea0`, continuation checkpoint `dda3534`; no application source changed. Rollback tag resolves to `878709d`.
- Razorpay accepted the new Live API pair (read-only webhook list, HTTP 200). The exact fresh endpoint is active with all five required events. No other webhook was listed by that query.
- Installed the three Razorpay bindings on the isolated, public-checkout-paused fresh Worker. Active version `1c98710b-56b5-4ca4-af71-baee04e94a03`. Deployed endpoint rejected an invalid signature (401) and accepted a synthetic, correctly signed unknown-order event (200).
- Remote fresh D1 showed zero orders, payments and entitlements. No order, charge, capture, or refund was initiated.
- Vercel reported protected preview `dpl_8BM7kzwUM9X1BbNH6XKcjwpJnEQH` Ready and production alias on newer deployment `dpl_3o6TbNJmjq21aj75x2qd3MEdArb9` Ready. Public sitemap returned 200 in 3.62 s on one request.
- SubscriptionX, ExamEngineX smoke/parser, AdsManagerX config/GPT and production build passed locally. Legacy Vercel and legacy Worker credentials were left as configured pending retirement or a server-side checkout pause.
- Next: use the protected preview and designated Firebase account for the owner-led â‚¹1 payment. Then reconcile Razorpay capture, authenticated webhook receipt, D1 records, account and admin views, idempotency and actual entitlement enforcement before cutover.

### 7 December 2026 IST â€” Gemini walkthrough checkpoint

- The owner clarified that the â‚¹1 payment has not been made. Both commerce databases had zero orders, payments, subscriptions and entitlements. Razorpay had no recent charge matching this run. An older captured â‚¹1 payment from April 2025 was unrelated.
- Preview changes trim the Firebase client API key and use a structured Gemini response. The PlansX draft can link one exact package for requested benefit scopes without sending catalog data to Gemini. Package Maker exposes typed file, mock and quiz scopes. New plans and packages default to hidden.
- Google Models API returned 200 with the authorized credential. Real Gemini generation through the application code returned the requested â‚¹1, one-day plan with PDF read, paid mocks, paid quizzes and ad-free access, with PDF downloads excluded. It also returned a separate package draft. Both passed local validation against fixtures. Browser generation, persistence and entitlement checks remain open.
- Scoped Gemini and fresh Worker settings to the upgrade Preview branch. Candidate preview deployment `dpl_CkdMigC9VP6ghEHQWYHBMPkecyDZ`. Production was not promoted. Never invite a payment until the new hidden plan, signed-in preview and actual benefit delivery are ready.
- Public HTTP checks used three requests per route. Median wall times in seconds: homepage 0.230, sitemap 0.262, mocks 0.271, quizzes 0.238, pricing 0.298, SubscriptionX 0.241. Each returned HTTP 200. Retired create-order endpoint returned HTTP 410. These timings exclude browser rendering and authentication.

- Replacement preview `dpl_CNvGHjieXLebTG8mk3Uu7g3HxRHy` is Ready behind Vercel authentication, but its SubscriptionX API still fails Firebase Admin private-key parsing. Firebase login has not authorized its hostname. Automated approval review declined the domain and preview admin allowlist changes pending explicit owner approval. The browser demo and any payment remain pending.
- Next: repair the preview-only Firebase Admin configuration and confirm the administrator. Deploy a fresh protected candidate, authorize only its exact approved sign-in hostname and test signed-out API denial before opening the admin walkthrough. Verify the secure PDF and paid exam paths in isolation before activating a new restricted checkout. Existing legacy integrations still hold obsolete values. Keep new credentials out of legacy writers until their checkout is explicitly paused or those writers are retired.

- Git-triggered protected preview `dpl_FXsXMAJ2MgQuLXiP5imhNsWvAbKR` from `db3d708` is Ready. Added its exact hostname to Firebase Authorized Domains with owner approval and verified all existing entries remained present. Preview-only Firebase Admin settings now initialize, the signed-out storefront returns an empty plan list, and signed-out admin requests are denied.
- Opened both live admin editors. The browser session display name did not match the configured, existing verified Firebase administrator. The exact PlansX instruction was submitted, and the API rejected it at admin authorization, before contacting Gemini. No catalog writes or orders were made. Continue with the approved admin sign-in, then generate and save the hidden plan in the visible browser.

### Visible Gemini walkthrough and restricted storefront â€” 7 December 2026 IST

- In protected preview `dpl_FXsXMAJ2MgQuLXiP5imhNsWvAbKR` on `db3d708`, the authorized admin saved hidden package `pkg_25da7ccd05fa`, sent the owner's exact instruction from PlansX to live Gemini, applied the returned proposal, saved hidden `24-Hour Premium Plan` (`plan_6bb749b1094d)), and verified price, one-day validity, package, included benefits and PDF download exclusion after browser reload.
- Package Maker also used live Gemini to resolve A Course of Pure Mathematics to an actual catalog resource. Edited the resulting hidden package `pkg_34d79d7bbee2` to â‚¹6 and three days, saved it and verified it after reload. Saved and reloaded a separate hidden hand-created plan `plan_06bdc1c65e38` using that package.
- Active isolated Worker `f785f95a-6fc7-4f82-9dfc-310f07ea4bd9` points the restricted checkout at `plan_6bb749b1094d`; the designated account saw the â‚¹1 customer card. Signed-out and unrelated-account catalog checks did not show it or the previous test plan. Public checkout remained paused. D1 confirmed both new plans were hidden, the verification package had ad-free enabled and downloads disabled, and order count was zero.
- Payment handoff is pending benefit readiness. The same preview returns ExamEngineX student cutover disabled. The signed-file Worker is not deployed and the preview still uses legacy file URLs. The storefront card displays included benefits; the exclusion was verified in the saved admin record. Finish the isolated paid exam and signed-file validation before asking the owner to pay, then collect evidence for capture, webhook delivery, automatic activation and all benefits. Preserve existing production routes and historical obligations.
- Local storefront follow-up in src/pages/SubscriptionXPage.jsx renders saved excluded benefits on plan cards. Production build passed. This UI follow-up is not on the currently open protected preview.

### Protected paid-content delivery â€” 7 December 2026 IST

- Upgrade commit `94899c6` is pushed to `codex/onlibry-system-upgrade`. Protected preview `dpl_AU4aVBBoxjqD7sWka1YZiKGX1GHj` at `onlibry-react-5s8822j15-onlibrys-projects.vercel.app` is Ready. Firebase authorized this exact hostname after owner approval and retained every existing domain.
- Separate verification ExamEngineX and PDF Workers are deployed. ExamEngineX uses staging D1/R2 and has an original paid mock and paid quiz fixture. The PDF Worker uses the existing catalog and bucket, disables file-admin routes and folder scopes, and rejects raw, unsigned read and unsigned download requests for a known premium PDF with HTTP 403. Production exam and file Worker deployments were not changed.
- The deployed Vercel preview catalog listed both fixtures as paid. Signed-out starts returned Paper access required and zero questions. Signed-out premium PDF view and download requests returned Sign in required and no delivery URL.
- Fresh commerce Worker `5fed8b8a-f31d-42df-87e3-07a0470f6848` still restricts `plan_6bb749b1094d` to the designated account, pauses public checkout and records matched captured webhooks. In live controlled checks with a generated identifier that has no Firebase account, scoped grants allowed only the selected mock, quiz and read-only PDF, denied unrelated content and downloads, respected expiry, and returned a timed ad-free decision. All fixture entitlements were revoked and access removal was rechecked.
- Local PDF, SubscriptionX, ExamEngineX and AdsManagerX suites and the build passed. The new preview build includes the storefront exclusion display.
- Next: sign into the new protected preview and test positive authenticated delivery with scoped temporary access, then remove that access before the owner purchases the exact hidden â‚¹1 plan. Verify PDF byte ranges and download denial, both paid players, and AdsManagerX behavior. Then reconcile real Razorpay capture and webhook evidence with D1 activation. No payment or refund was initiated.

### Signed-in temporary-grant acceptance â€” 7 December 2026 IST

- In protected preview `dpl_AU4aVBBoxjqD7sWka1YZiKGX1GHj`, the designated account opened and submitted the paid verification mock and quiz with short-lived, individually scoped grants. Each results screen reported one correct answer. The granted premium PDF rendered in the page reader with no download control. Its unsigned direct Worker download returned 403. An unrelated premium PDF remained locked.
- Revoked all four temporary grants. The same signed-in browser then saw Paper access required for both new exam starts and Premium Content for the previously readable PDF. Isolated D1 reported zero active admin grants and zero payment orders. The ad-free server decision returned false after revocation.
- AdsManagerX served no ads during the grant. The deployed global AdsManagerX setting is disabled, so the browser run could not establish an enabled-ad baseline. The AdsManagerX eligibility tests passed and the fresh Worker verified the scoped ad-free decision and its removal.
- Found a catalog presentation issue: the player accepted the server grant but the catalog card showed Unlock / Pro. RenderX also used the production HTML template for protected preview catalog routes. Upgrade commit `f2f6299` corrects both issues and was pushed to the protected preview branch only. ExamEngineX smoke, AdsManagerX configuration test and production build passed.
- Next: verify the newer preview asset routing. Use the original signed-in protected storefront for the owner-led payment if the newer preview is still waiting for Firebase sign-in. After the owner pays, confirm real Razorpay capture, signed webhook audit, D1 fulfillment and purchased benefits independently of any admin grant. Public checkout remains paused.

### Restricted checkout opening failure â€” 7 December 2026 IST

- The owner attempted to open Razorpay Live Checkout from the protected benefit preview and saw a merchant-side checkout error. Fresh D1 retained one created â‚¹1 order for `plan_6bb749b1094d`. Razorpay independently reported 100 paise due, 0 paid, 0 attempts and 0 payment records. No capture, fulfillment, webhook or refund occurred.
- Preserve the one existing order. Verify the merchant website registration for the exact checkout origin in Razorpay before the owner retries; the reported approved domain was onlibry.in. Origin mismatch is a leading hypothesis until the dashboard or provider confirms it. No new order was initiated.
- The independent catalog/asset fix from `f2f6299` is Ready in `dpl_3qgiy9tcA9FhpL9TyDgZfCE3ewCd`; /mock-tests, /quizzes and /subscriptionx all serve its own identical Vite entry asset. Production was not promoted.

### Approved-domain restricted checkout â€” 7 December 2026 IST

- GitHub main is `4f2034f`, Vercel Production `dpl_2NH9KFHKzrN5wNB4Cn7yBnBJEXdq` is Ready and serves onlibry.in. Previous deployment `dpl_3o6TbNJmjq21aj75x2qd3MEdArb9` is the Vercel rollback checkpoint. Fresh Worker `67cd58a2-7ca6-4cbc-baf3-057da551393c` retains existing-order-only protection when requested by the approved-domain route.
- The onlibry.in verification entry uses the fresh verification Worker only for the exact hidden plan and previously designated Firebase account. Public checkout creation is paused. The normal student routing, production file Worker and Firebase rules were not switched.
- Read-only production checks returned HTTP 200 for home, mock and quiz catalogs, files, sitemap and the verification storefront. The signed-out verification catalog API returned HTTP 401. The local production build and SubscriptionX, payment rules, PDF, ExamEngineX and AdsManagerX checks passed.
- Next: the designated account opens https://onlibry.in/subscriptionx?verification=1 and personally retries the existing â‚¹1 order. Verify actual capture and fresh ledger/entitlement activation in the protected verification environment before public commercial rollout. No payment, replacement order or refund was initiated by the agent.
- Preservation checkpoint: see the top of HANDOVER.md for the verified production deployment, unfinished backup, rollback tag and exact continuation. Payment verification is paused by owner request.

### Template-driven carousels and Gemini plan drafts - 7 December 2026 IST

- Reworked All Instagram carousel studios to render from the saved template library. `src/services/carouselTemplateService.js` now owns template loading, assignment/default resolution, browser canvas rendering through `paintSlide`, Cloudinary upload and template metadata. The old `createNoticeTemplate`/`createBlogTemplate`/canvas renderers are no longer imported by the studios.
- `ManualTemplate` now supports a template picker, title/description, editable and reorderable content sections, add/remove, caption, full preview, per-slide regeneration and upload-to-compose.
- `BlogCarouselGenerator`, `CurrentAffairsCarousel` and `CarouselGenerator` now render cover/content/closing slides from the selected saved template. Each has editable/reorderable sections, preview, and individual slide regeneration. Exam PDF pages remain rendered from the source PDF and are placed between template cover and closing slides.
- The compose draft and SchedulerX job persist `templateMeta` (`templateId`, name, revision, ordered slide roles, PDF page count) alongside the ordered Cloudinary URLs. Scheduler validation bounds and sanitizes this optional metadata.
- Server automatic rendering no longer falls back to hardcoded UnifiedRenderX/template canvases. `selectTemplate` resolves category/global/rotation assignments first and then a documented stock default, and `renderOne` fails if no template is available.
- Gemini plan/package drafting in `lib/commercial-proposal.js` now uses a deterministic English/Hindi/Hinglish parser as a safe fallback, merges explicit local price/validity with Gemini output, resolves package/content names against the live catalog, and keeps server-side validation. `admin_commercial_proposal` now receives the current plan/package editor state so modification instructions target an existing record. The PlansX/Package Maker UI shows an editable draft preview before applying it to the form.
- Live Gemini generation remains blocked in Production: Vercel Production has no `GEMINI_API_KEY` or `GEMINI_MODEL`. The Preview environment has them on the `codex/onlibry-system-upgrade` branch, but Vercel does not expose secret values for copying. Founder must add `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-2.5-flash` to Production before a live walkthrough.
- Local verification: `node lib/commercial-proposal.test.mjs` (English, Hindi, Hinglish, lifetime, package resolution, edit context, local fallback and mocked Gemini response), `node lib/payment-rules.test.mjs`, ExamEngineX smoke/parser, AdsManagerX config/GPT and `npm run build` all passed.
- Not yet browser-verified: admin template rendering, per-slide regeneration, scheduling and publishing require an authorized admin session. No payment, order, capture, refund or entitlement was created. No real Instagram post was published.
- Next: deploy to Production, confirm the new studio chunks are served and core routes still return 200, then have the founder add the Gemini key/domain and run one template render, one single-slide regeneration, one saved scheduler draft and one live Gemini plan draft.

### Production deployment of template and Gemini-draft work - 7 December 2026 IST

- Pushed commit `077134b` to `origin/main` and deployed Vercel Production `dpl_7WNWiEZfe5MoTgaraECJ9R94MTbE` (READY, alias `https://onlibry.in`).
- Live HTTP checks returned 200 for `/`, `/mock-tests`, `/quizzes`, `/files`, `/subscriptionx`, `/sitemap.xml` and `/robots.txt`. `https://www.onlibry.in/` returns the expected 308 redirect to `https://onlibry.in/`.
- The live entry bundle references the new lazy chunks. Direct HTTP 200 with `application/javascript` confirmed for `TemplateStudioX-DpCrD_of.js`, `carouselTemplateService-DJQRTx2G.js`, `InstaPublishX-DRBS9QIc.js`, `SchedulerX-C9tdM9gF.js`, `BlogCarouselGenerator-CsYbYvus.js`, `CurrentAffairsCarousel-BcUcw-WO.js` and `CarouselGenerator-D_839v2Q.js`.
- Live bundle string checks passed for per-slide regeneration in all four studios, template metadata persistence in InstaPublishX/SchedulerX, and the editable draft preview plus local instruction fallback in SubscriptionManager.
- Still not browser-verified end to end because admin authentication is required. No payment, order, capture, refund or entitlement was created by the agent. No Instagram post was published. Live Gemini remains blocked until the founder adds Production `GEMINI_API_KEY` and `GEMINI_MODEL`.

### Final code deployment after memory-bounded PDF slides - 7 December 2026 IST

- Commit `1a1215e` is pushed and Vercel Production deployment `dpl_5k5uBsjVx33GhK6wzpgmyJbjW4gw` is READY on `https://onlibry.in`.
- Exam carousels now keep only the JPEG blob for each rendered PDF page, not the full 1080x1350 canvas, so a 60-page PDF does not hold roughly 350 MB of canvas memory. Single-slide regeneration still applies to template cover/closing slides; PDF pages remain reproducible by regenerating the carousel.
- Live checks again returned 200 for `/`, `/mock-tests`, `/quizzes`, `/files`, `/subscriptionx` and `/sitemap.xml`. The live entry bundle references and serves `TemplateStudioX-CoZoWKr0.js`, `carouselTemplateService-Dq0SYEaw.js`, `InstaPublishX-JAEwh_6i.js`, `SchedulerX-Bj6Q9ZZW.js`, `BlogCarouselGenerator-M2vQrzl3.js`, `CurrentAffairsCarousel-D5zpKDDG.js` and `CarouselGenerator-z8R_ymmC.js`; string checks passed for regeneration, template metadata and the editable Gemini draft preview.
- Remaining unverified items are unchanged: authorized-admin browser walkthrough, live Production Gemini credentials, and a real Instagram publish. No payment or entitlement action was taken.

### Manual studio slide invalidation and final deployment - 7 December 2026 IST

- `ManualTemplate` in `src/pages/admin/TemplateStudioX.jsx` now revokes rendered previews whenever a section is edited, reordered, added, removed or the template selection changes, so the editor never shows stale slides that no longer match the fields.
- Pushed commit `2f24855`; Vercel Production deployment `dpl_k1buvwfrx` (via `onlibry-react-k1buvwfrx`) is READY on `https://onlibry.in`.
- Live HTTP 200 confirmed for `/`, `/mock-tests`, `/quizzes`, `/files` and `/subscriptionx`. The live entry bundle references `TemplateStudioX-D8Z9Itc2.js`, `carouselTemplateService-4_t4DBwz.js`, `InstaPublishX-C9cQxGzm.js`, `SchedulerX-B0z1ZoUo.js`, `BlogCarouselGenerator-BcSs-KBJ.js`, `CurrentAffairsCarousel-B1irRkjF.js`, `CarouselGenerator-BbHgZsK3.js` and `SubscriptionManager-B4tsmaT-.js`.
- Live bundle string checks passed for per-slide regeneration and section removal in all studios, template metadata persistence in InstaPublishX/SchedulerX, the editable Gemini draft preview, and Cloudinary upload handling.
- Local verification re-run: commercial-proposal, payment rules, ExamEngineX smoke/parser, AdsManagerX config/GPT and `npm run build` all passed.

### Fix live catalog for admin Gemini drafts - 7 December 2026 IST

- Root cause: the production SubscriptionX Worker (`onlibry-subscriptionx`) loaded the content catalog with `fetch()` to `https://onlibry-main-api.mdhabibul12212141.workers.dev`. A Worker subrequest to another Worker on the same Cloudflare account returns HTTP 404 `error code: 1042`, so `admin_catalog` threw `Content catalog is unavailable` (502). The Vercel proxy maps any non-200 to `Could not load the live catalog and packages`, which broke both "Describe a plan/package with Gemini" buttons. Authentication, an empty package list, and frontend parsing were verified as not involved.
- Fix: added the `CATALOG_SERVICE -> onlibry-main-api` service binding to `subscriptionx/wrangler.toml`, matching the fresh Worker config; `admin_catalog` already prefers `env.CATALOG_SERVICE` when present. Deployed Worker version `2444c02e-10db-40ff-9b09-187c5ebe340c`. No frontend, pricing, payment, entitlement, or plan/package data changed.
- Read-only production verification: `admin_catalog` now returns 200 with 4 categories, 833 files, 23 mock tests and 64 quizzes; `admin_packages` still returns 200 with an empty list (not treated as an error); both `admin_commercial_proposal` kinds return 200 with editable drafts built from the live catalog (plan: â‚¹199, 1 month, CPGET, category scope; package: â‚¹149, 30 days, category content `CPGET`).
- Remaining configuration gap: Production has no `GEMINI_API_KEY`/`GEMINI_MODEL`, so proposals currently use the deterministic local instruction parser and show the parser warning. Add the Gemini credentials to enable AI translation; no key was fabricated or committed.

### Enable Production Gemini drafting - 7 December 2026 IST

- Added Production environment variables through the Vercel project API: `GEMINI_API_KEY` as a sensitive secret and `GEMINI_MODEL=gemini-3.5-flash-lite`. The key was read from the owner's local credentials sheet in-process and was not committed, added to the repository or written to any workspace file; the temporary sheet extraction was deleted afterwards.
- Validated the credential with one read-only model lookup (`models/gemini-3.5-flash-lite` returned 200 and `generateContent`) before spending generation quota.
- Redeployed Vercel Production `dpl_5MaPSi6atXFe1moXi9P9PZJw13uZM`; `onlibry.in` is Ready and both admin draft endpoints now report `source: gemini` with no local-fallback warning.
- Minimal live verification used one request per generator: the plan draft returned â‚¹199/1 month/CPGET and the package draft returned â‚¹149/30 days with the live `CPGET` category. No plan, package, payment, entitlement or UI code was changed; drafts remain preview-only and are not saved automatically.

## Phase 1 commercial reset and staging, 7 December 2026
See docs/subscriptionx/PHASE-1-STAGING.md for exact counts, files, tests, release gates and next actions. Isolated branch codex/subscriptionx-phase1 from a214d9a. Nine revoked admin grants removed from the fresh D1 database. Provider reconciliation and file-price impact remain open. Isolated Worker staging passed read, expiry and scope checks. Production cutover pending.

## Phase 1 marking correction, 7 December 2026

Administrator markings determine Free or Paid for files, mock tests and quizzes. Free permits reading or starting an exam regardless of stored price. Paid requires an applicable entitlement. Individual checkout requires a valid positive configured price. Missing or conflicting markings and invalid Paid prices require administrator review. Preserve configured prices when switching markings. Evaluate downloads, eligible advertising and explanations independently. An entitlement personalizes access while preserving the Paid classification.

A read-only live catalog query grouped active published files by is_premium: 504 Free and 329 Paid. All 833 had positive numeric prices. Zero rows were written. Production release remains blocked pending settlement, action-specific explanations, staged browser verification, recovery and rollback, and financial reconciliation. Keep the student cutover pending founder approval.

## SubscriptionX commercial ecosystem - 8 December 2026 IST

### Implemented
- Added `subscriptionx/migrations/0006_commercial_ecosystem.sql`: independent `sub_benefits`, separate `sub_download_permissions`, dynamic-package `sub_entitlement_rules`, unique `sub_explanation_usage`, `sub_content_prices` for server-verified individual prices, package condition/explanation columns and default settings (`explanation_free_allowance=5`, `explanation_reset_policy=lifetime`, benefits/individual/recommendations enabled).
- `subscriptionx/worker.js`: benefit CRUD/public listing; free and paid benefit fulfillment into download/ad-free/explanation grants; individual `create_order`/fulfillment with server-resolved prices; dynamic rule grants evaluated at request time against live catalog metadata; `explanation_status`/`consume_explanation`; `unlock_options`; admin content-price sync/review/save with invalid-Paid-price reporting; capability settings; customer dashboard payload for benefits and allowance.
- Free/Paid marking remains authoritative. Individual sales are rejected for Free content, missing markings, missing prices or invalid prices. No fallback price and no automatic classification change.
- Dynamic package conditions and rule versions are snapshotted at order creation, so later admin edits do not change purchased terms.
- `lib/subscriptionx-core.js`: verified `benefits`, `unlock_options`, `explanation_status` and `consume_explanation` actions; passes tags/year/title to access evaluation.
- `lib/examenginex-public.js`: after the existing explicit explanation grant check, a signed-in student can consume the configured free allowance. Consumption is idempotent per user + paper + question and happens on accepted unique delivery (ready/queued/generating) so parallel tabs cannot exceed the quota. Exhausted allowance returns `EXPLANATION_ALLOWANCE_EXHAUSTED`.
- `examenginex/worker.js`: published `/access/paper` now returns metadata (price/category/subject/tags/year) and accepts a dedicated `X-Subscription-Service` credential from the SubscriptionX Worker. Vercel's `EXAM_GATEWAY_SECRET` is unchanged.
- Admin UI: Individual Pricing and Benefits tabs, dynamic condition builder, explanation benefit toggle, allowance/reset/capability settings, affected-content preview badges.
- Storefront: Benefits tab with download/ad-free/explanation products; customer portal shows active benefits and remaining free explanations.
- `subscriptionx/test.js`: migrations 0004-0006 and new tests for benefit download scope, explanation allowance idempotency, dynamic condition rules and individual-item fulfillment. All passed.

### Deployed
- D1 `onlibry-subscriptionx-db`: applied pending `0004`, `0005` and `0006` migrations.
- Cloudflare `onlibry-subscriptionx`: version `f32c55c9-8ae3-4e9f-9057-d30b499a3de9`; `COMMERCIAL_CHECKOUT_PAUSED=true` retained.
- Cloudflare `examenginex`: production version with metadata-bearing `/access/paper` and internal service credential. Verified `GET /catalog?kind=mock` with the internal header returns 200 and 26 items.
- Added `SUBSCRIPTION_INTERNAL_SECRET` to both Workers via stdin (value never printed or stored in the repository).

### Verified locally
- `node subscriptionx/test.js`, `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`, `node src/adsmanagerx/config.test.mjs`, `node src/adsmanagerx/services/gptService.test.mjs` and `npm run build` passed.

### Not verified / open
- No real paid checkout, capture, refund or entitlement was created. Checkout remains paused by design.
- Authenticated admin browser walkthrough of the new tabs and a real individual purchase need the founder's manual test.
- Live catalog sync must be run once by an admin (Individual Pricing -> Sync live catalog) before individual prices can be configured.

### Individual checkout + unlock recommendations wired - 8 December 2026 IST

- `src/components/FileViewer.jsx`: the locked-file "Buy Now" button now creates a server-priced `individual` order for the file (server resolves the admin Paid marking and configured content price), opens Razorpay, verifies the signature, then re-checks delivery access. If the file is Free, unreviewed or checkout is paused, the button shows the server message instead of charging. The cart path is no longer used for this button.
- `src/components/CatalogBrowser.jsx`: locked mock/quiz cards open a server-backed unlock sheet (`unlock_options`) showing only applicable items (individual, package, plan). Selecting an option starts the same verified checkout, and the card unlocks locally after verification. When no option exists, the sheet links to `/subscriptionx`.
- Commits pushed: `35d91ab` (backend, admin, storefront, migration 0006) and `70220bb` (individual checkout + unlock sheet).
- Vercel production deployment `https://onlibry-react-kavm8phpq-onlibrys-projects.vercel.app` is Ready and aliased to `https://onlibry.in` / `https://www.onlibry.in`; live bundle exposes `unlock_options`.
- Production API spot check: `/api/subscriptionx?action=public_settings`, `benefits`, and `plans` all return HTTP 200.

### Public commercial checkout enabled - 8 December 2026 IST

- Set the production SubscriptionX Worker variable `COMMERCIAL_CHECKOUT_PAUSED=false` in `subscriptionx/wrangler.toml` and deployed `onlibry-subscriptionx` version `2afb2bdd-5027-48e8-bc37-4054cc988098`.
- Set the Vercel production variable `ONLIBRY_PUBLIC_CHECKOUT_PAUSED=false`, removing the Vercel proxy pause gate in `lib/subscriptionx-core.js` and the legacy `lib/payment-core.js` create-order gate for production.
- Customer-facing checkout now reaches the real create-order path for individual files, mock tests, quizzes, independent benefits and packages. No static pause banner or client-side price logic was introduced.
- Unchanged: Razorpay keys/webhook, signature verification, server-side price resolution, Free/Paid marking authority, entitlement grants, existing prices/classifications and customer records. No orders or payments were created during activation.

### Individual catalog sync fix (mock/quiz) - 8 December 2026 IST

- Root cause: `syncContentPrices` wrote every catalog row with a separate awaited D1 statement. With 833 files the Worker request budget was exhausted before the mock/quiz catalogs were upserted (D1 showed only 87 file rows and no mock/quiz rows). Exam catalog errors were also swallowed silently.
- Fix: exam catalogs are collected first, each source failure is reported as a warning, and rows are upserted in bounded JSON batches (about 12 statements for ~923 items), avoiding D1 bound-parameter limits. The admin sync response now returns per-type counts and warnings; the Individual Pricing notice shows mock/quiz/file counts.
- Individual Pricing list now orders quizzes/mocks before files and allows up to 1000 rows so synced exam content is visible without changing filters.
- Deployed `onlibry-subscriptionx` version `16077df8-50dc-438d-94e5-24020aefe456`. No prices, markings, plans, packages, benefits or customer records were changed; sync still only refreshes catalog metadata and leaves sellable prices admin-controlled.


## Production Files incident - 8 December 2026 IST

The Vercel gateway and File Worker were missing their shared signing secret, and the viewer never cleared its secondary loading flag after a successful request. The public catalog had 833 published records (504 free, 329 paid) and 833 distinct delivery keys. The delivery Worker and additive folder tables were deployed. Historical Razorpay settlement for TS ICET 2019 Shift 2 was captured and unrefunded and already had a matching Firestore intent, purchase and grant. The gateway now checks those records against Razorpay and recognizes the verified purchase as read access with no automatic download grant. No replacement payment or grant is created. Commercial links and the portal use shared destinations.

Continue with live PDF range, owner/non-owner and catalog checks. The folder association data import, complete storage inventory and full authenticated browser matrix require verification. The release was prepared from main at dcf8153.

The paginated production inventory matched all 833 published catalog records, including the 100 records affected by legacy filename validation. There were 839 PDF inventory entries across two pages and no missing or unsupported published keys. The repair at 768fcc4 contains the secure catalog lookup, historical receipt bridge, viewer status handling and desktop/mobile navigation. Live guest checks verified PDF ranges and denied paid reading and downloads without authentication. The historical receipt path verified one owner purchase and zero grants for an unrelated UID. A signed-in browser matrix and cart checkout migration remain open.

Follow-up release b3a3b8b restored paid-file samples for signed-in readers by generating a separate first-three-page PDF on the server. The expiring full-file source grant stays server-side. A six-page fixture confirmed that the output contains only the first three pages. Inputs above 40 MiB and samples above 3 MiB return specific preview errors.

Production File Worker bf568f58-cb8d-422c-8bd2-642d24bd2884. All 504 published free files returned a PDF byte range with the expected CORS headers. Browser verification rendered a free PDF as a guest at desktop and 390 px mobile widths, including after a refresh. At both widths all seven commercial links appeared. The legacy cart checkout migration remains open. Signed-in browser verification must use a customer or test account with the relevant entitlement. Existing customer records were not modified.

Final live browser results for onlibry.in and Vercel deployment dpl_AeEZB19xaFvgk15y5Kjnub91p3XH. With the existing signed-in browser session, the purchased ICET 2019 Shift 2 PDF opened and reopened after refresh. Its Files card showed Unlocked and View. The item appeared in My Purchases and Payment History. A separate unpurchased ICET document rendered exactly three sample pages, and its full reader showed Premium Content. Logout/relogin, subscriber scope, and benefits downloads still need dedicated account checks. No additional payment was initiated.

## Smart PDF preview and My Cart - 8 December 2026 IST

The reader checks existing delivery authorization first. When a paid file is locked, the server sends a separate three-page PDF and the original page count. The remaining pages display in-place overlays with configured SubscriptionX price and applicable plan or package offers. The full PDF URL remains server-side until authorized. Verified checkout updates the reader without navigating away. New SubscriptionX individual file orders snapshot lifetime reading permission without download or ad-free access. Historical order terms remain valid. My Cart displays cart controls only, and the legacy pricing visitor path opens the SubscriptionX storefront.

The File Worker delivers canonical tags, title and date for matching. SubscriptionX file offers use existing scope and exclusions, sale windows and checkout eligibility. Unit tests, PDF range tests, the release build and a six-page sample fixture passed. After deploying both Workers and Vercel, verify guest preview, paid and unentitled accounts, active and expired subscriptions, desktop and mobile overlays and My Cart. Do not create a production payment for this verification.

Production release ef6a3f0 is live on onlibry.in. Vercel deployment dpl_5rTDVQCS9oVPMSpyEDMDj2Q3oWnF, File Worker 07239392-cc54-427e-bd70-4fa54bf2f16c and SubscriptionX Worker e18795a7-5e7d-4ce6-9e68-9819fe324820. Guest preview for a 174-page ICET PDF contained exactly three PDF pages and no full-file URL. Full guest API and download returned 401, direct Worker delivery returned 403, and a free PDF supported a byte range and rendered page 4. Desktop and mobile locked page 4 in place. My Cart was verified with no legacy Plans tab.

Production SubscriptionX contained 833 file price rows with none marked sellable, zero active plans, and one active public package that returned no offer for the tested file. No prices or statuses were altered and no orders were initiated. In-memory tests covered the configured guest individual price, eligible category plan and static/dynamic packages, exclusions, expired-plan filtering and read-only individual fulfillment. A real new payment, live subscribed account, and refresh across a real entitlement expiry were outside the verified matrix.

## Oversized PDF preview follow-up - 8 December 2026 IST

Image-heavy first pages could produce a three-page vector sample above the Vercel response budget. The PDF generator now falls back to bounded server-side JPEG rendering of pages 1–3 and rebuilds a standalone PDF, preserving the original page count for locked placeholders. Ordinary samples keep the existing vector path. The release adds the existing PDF.js runtime assets to the shared Vercel API and does not change Cloudflare delivery or entitlement rules. The four-page regression fixture produced an oversized vector sample, then passed with a compact three-page sample under the response budget. Required unit suites and frontend build passed. Verify live with an image-heavy paid document wherever a known failing catalog ID is available.

Live verification for runtime commit 846df4b. TS ICET 2018 Shift 1 and Shift 2 both reproduced HTTP 422 before rollout. After rollout, both returned HTTP 200 with exactly three PDF pages and their original page counts of 160 and 157. Compact samples were 410143 and 573250 bytes. Neither response supplied the full-file URL. Full guest delivery returned 401 and the unsigned direct Worker URL returned 403. No Cloudflare deployment was required for this fix.

## Paid PDF banner and File Requests - 8 December 2026 IST

Locked pages display an unlock banner with configured individual and eligible SubscriptionX plan offers. When no eligible plan exists, signed-in readers can request a purchase or subscription option. The gateway checks the published paid record and sends the trusted requester identity. SubscriptionX deduplicates by reader and file. Admins can open /admin/subscriptionx?tab=file-requests for the paginated inbox. A request does not create a payment, grant access or change pricing.

Verified the in-memory Worker flows for submission, duplicate requests, requester spoofing, daily limits and admin-only inbox access. A gateway fixture verified that only signed-in readers can submit and that the paid catalog ID and title replace browser-supplied data. PDF sample, delivery, ExamEngineX, AdsManagerX and build passed. Apply only 0007_file_access_requests.sql to the existing production SubscriptionX D1 before deploying its Worker and Vercel frontend.

## Shared Notice & Feedback inbox - 8 December 2026 IST

Admin Panel → Notice & Feedback shows file, mock and quiz access requests plus new footer Feedback form submissions. The sidebar and mobile menu badge shows unread items. Marking an item read updates the count. Mock and quiz unlock panels show Request Admin when no eligible offer is returned. File requests and exam requests require sign-in. The feedback form continues to accept guests and saves to the first-party inbox before sending the existing Google Forms and Sheet copies on a best-effort basis. Earlier submissions in the external collections are outside this migration.

Apply 0008_admin_inbox.sql after 0007_file_access_requests.sql. The additive migration copies existing file requests and the previous File Requests admin tab reads the same inbox data. Tests covered file, mock and quiz submission, guest feedback, duplicates, permissions, unread count, and marking read. The PDF delivery and preview tests, both ExamEngineX suites, both AdsManagerX suites, and Vite production build passed. Verify the public banner and API guards after deploying without sending dummy production feedback.

Production inbox release ed1e2d9 used SubscriptionX Worker 5b80fcb5-40f7-4e9f-b8f9-5046488ea451 and Vercel dpl_EpfNhwxcHQZkdc288JwtbNuAjDSn. Live checks verified the locked PDF banner and the sign-in/admin guards. Invalid feedback returned 400 and no live test submissions were created. The follow-up places Add to Cart, Subscribe to Plans and Buy Now above the locked-page banner. The file sale actions enable only for a configured individual offer. New cart entries from the banner retain SubscriptionX pricing and checkout; current legacy items keep their existing route. Request Admin remains at the bottom when no plan covers the PDF.

Production follow-up 355688f is live on Vercel dpl_CmSVpjZkij4ZFH9n7mephUxJU2Te. Browser verification on ICET 2019 page 5 confirmed Add to Cart, Subscribe to Plans and Buy Now appear above the lock title, file title, fallback copy and Request Admin. Subscribe to Plans opened /subscriptionx?tab=plans. The file had no configured offer, so the purchase and cart actions were disabled for that fixture. A local render fixture verified enabling them when an individual offer exists. No production order, request or feedback was submitted.

## Cached preview PDF without Browser Run (18 December 2026, local)

The repeating 3-open-2-locked preview now uses a cached preview PDF instead of per-page Browser Run JPEG images. `lib/preview-pdf.js` builds a fresh pdf-lib PDF containing only open pages and removes annotations, metadata, attachments, outlines and forms. `file-worker/preview.js` caches it in R2 under `file-previews/<fileId>/<source etag>/<policy>.pdf` with page count metadata and conditional put; `/internal/preview` is secret-gated and `/preview/<key>` requires a separate `preview` grant and serves only the cached preview object. `lib/subscriptionx-core.js` returns the signed preview PDF URL and no longer fetches the original PDF or calls `#file-sample-raster`. `src/viewer/PatternPdfPreview.jsx` renders open pages with client PDF.js while keeping original page positions, locked banners, toolbar, zoom and progress; free/unlocked `PdfViewer` is unchanged. Limits fail clearly with no browser fallback: >20 MB source, >500 pages, encrypted or unreadable PDFs. Cache invalidation uses the source R2 etag and `PREVIEW_POLICY` in the key. Tests passed: pattern, gateway, file-worker preview (including 100 concurrent simulated readers, lock/metadata/attachment removal, pixel match, cache reuse and invalidation, limits), `file-worker/delivery.test.js`, `lib/file-sample.test.mjs`, required ExamEngineX/AdsManagerX suites, `npm run build`, `npm run build:cloudflare:production`, and headless Edge mobile fixture at 390px and 360px with no API/Browser Run requests. No deployment, commit or push yet; pre-existing dirty files were not touched.

## Repeating paid PDF preview

The preview repeats three readable pages followed by two locked pages. For example, 1–3 and 6–8 can be read, while 4–5 and 9–10 render the existing unlock banner. The Vercel gateway rejects locked page numbers before reading catalog or storage. Approved preview pages are returned as standalone JPEGs, without a paid-file URL. The existing full PDF renderer remains in use for free and entitled PDFs. The separate preview viewer activates only when the gateway advertises the new pattern, preserving the original path for older responses.

Tests passed for the page pattern, oversized samples, protected URL/range delivery, SubscriptionX, ExamEngineX, AdsManagerX and the production build. The mocked gateway returned 403 for locked positions, 401 for full guest delivery and JPEG only for allowed positions. Isolated FileViewer browser tests covered desktop and 390 px paid previews, old-gateway fallback and free-file canvas rendering. No Worker deployment or payment is required for this change.

Live verification for cf1f470, Vercel deployment dpl_82kbeuxz6gJJTHk1jSvPRp9xfXHL. The paid ICET 2019 Urdu preview showed page 5 locked, page 6 readable and page 9 locked in the browser. Live API requests for pages 4, 5, 9 and 10 returned 403, pages 6 and 11 returned isolated images, and full guest PDF delivery returned 401. No purchase was initiated and no Worker deployment was needed.


## Explanation access, admin notices and receipt validity
- The Worker reserves one account-wide allowance for both stored and generated mock and quiz explanations. Explanation recommendations include purchasable offers with explanation access.
- The existing admin inbox stores deduplicated explanation review notices and includes them in the unread count. The explanation review and website feedback filters distinguish those records.
- My Subscriptions uses settled payment dates and recorded purchase terms to show validity across product types, with a Lifetime label for permanent access.
- Run the SubscriptionX unit suite. Live purchase verification uses existing receipts and requires no new payment.
- Release `4ac34ad` passed the unit and concurrent-reservation checks. Production D1 confirmed the 5-question lifetime configuration, and authenticated purchase history and the admin explanation review filter loaded on the production site.


## SubscriptionX entitlement isolation — 8 December 2026

Baseline and backup tag: 10acc09, backup/subscriptionx-isolation-20261208. Scoped implementation: a6b92ce. Production SubscriptionX Worker 80575982-5a67-424d-bb4f-004b86f50329 and D1 migration 0009 are live. Remote D1 showed two individual paid orders, one ordinary active mock entitlement, zero standalone download permissions and zero dynamic rules. A captured payment matched the mock-only explanation purchase snapshot, amount and currency. Revoked its erroneous quiz permission. Verified one active mock permission and one revoked quiz permission. Free usage, expiry and payment history were preserved.

Implementation files: subscriptionx/worker.js, subscriptionx/test.js, subscriptionx/migrations/0009_explanation_scope_terms.sql, lib/subscriptionx-core.js, src/pages/admin/SubscriptionManager.jsx, src/pages/MySubscriptionsPage.jsx. Local scoped SQLite, individual Firestore settlement and gateway replay fixtures, payment rules, PDF delivery, ExamEngineX smoke/parser/on-demand, both AdsManagerX tests and Vite build passed. Live Vercel catalog returned both distinct plans with the configured prices and durations.

Release pending: automatic approval review rejected the default-branch push. Obtain approval for production Git promotion, release the matching Vercel gateway and frontend, and verify with signed-in desktop/mobile accounts. Complete multi-folder denial across the delivery gateway, ordered expiry and cache checks, metadata coverage for dynamic tags/subcategories, overlapping static/dynamic plans, cancellation/refund replay and historical legacy Firestore reconciliation before marking platform-wide isolation complete.


## SubscriptionX entitlement isolation verification - 8 December 2026

Baseline `7afe253` (`origin/codex/subscriptionx-isolation`, `origin/main`), backed up at tag `backup/subscriptionx-isolation-preopencode-20261208`. Production SubscriptionX Worker version `17ee29de-51ec-431b-94ab-4c06db55273f` was created 2026-12-08T09:39:13Z, about one minute after the commit. The version has no source metadata, so the commit-to-deployment link is inferred from timing, not confirmed. D1 `onlibry-subscriptionx-db` reports all ten migrations through `0010_entitlement_context.sql`; `wrangler d1 migrations apply` reports nothing to apply.

PASS, executed on this checkout:
- `node subscriptionx/test.js` covers scoped direct grants, multi-folder exclusion, overlapping lifetime and timed grants with lifetime winning, repeated cancellation, refund replay and revocation, and dynamic subcategory/tag conditions.
- `node lib/legacy-commercial-access.test.mjs` (new) proves an independently verified legacy grant unlocks only its exact item, a different resource makes no Razorpay call and grants nothing, a 401 preserves the stored record but grants nothing, and missing credentials fail closed without a network request.
- `node lib/payment-rules.test.mjs`, `node lib/commercial-proposal.test.mjs`, `node file-worker/delivery.test.js`, `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`, both AdsManagerX suites and `npm run build` exit 0.
- Live `GET https://onlibry.in/api/subscriptionx?action=plans` returned 200. A live guest `evaluate_access` returned `allowed:false, reason:login_required` with download and ad-free false.
- The gateway deletes client identity and reduces `evaluate_access`/`unlock_options` to `resourceType`, `resourceId`, `action` and `questionId`, then sets `lookupCatalog:true`. Browser-supplied category, folders, tags, subcategory, year and title therefore cannot widen access. `file_delivery` uses trusted folders from the file worker.
- Remote D1 still holds one active individual mock entitlement, two captured payments, one active mock explanation permission, one revoked quiz permission, no dynamic rules and no standalone download permissions. Existing paid records and expiry were left unchanged.

FAIL: none in the executed checks.

PENDING with reasons:
- The local historical-reconciliation Razorpay 401 came from local configuration: the checkout `.env` has `VITE_RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` but not `RAZORPAY_KEY_ID`. The same live key pair authenticated at `GET https://api.razorpay.com/v1/payments?count=1` with HTTP 200. Production Vercel has both `RAZORPAY_KEY_ID` and `VITE_RAZORPAY_KEY_ID`. `legacyPurchases` now accepts either key id and, when verification is unavailable, logs and skips that grant instead of aborting every access decision; the reconciler calls it with `{strict:true}` so it still fails loudly.
- All 924 `sub_content_prices` rows (833 file, 27 mock, 64 quiz) have NULL `scope_metadata`. Conditions and exclusions fail closed without metadata, so the risk is under-grant or under-display, not over-grant. Populating it needs `admin_sync_content_prices` with an admin Firebase token, and no data was fabricated.
- Signed-in desktop and mobile production entitlement tests were not run: this checkout has no `.env*`, Firebase credentials, or browser executable.
- `node subscriptionx/reconcile-historical.mjs` was not run because it needs Firebase admin credentials.
- Live multi-folder delivery denial and a real checkout/refund/cancel replay were not executed. No payment was created.

Continuation:
1. Supply production Firebase admin credentials and run `node subscriptionx/reconcile-historical.mjs` with `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
2. As an admin, run the `admin_sync_content_prices` action, then confirm `scope_metadata` coverage and re-run `node subscriptionx/test.js`.
3. With a temporary signed-in account grant one folder-scoped file entitlement, verify allowed view/download, denied second-folder file, expiry and revocation on desktop and mobile, then revoke the grant and confirm `subscription_required`.
4. Ship the `lib/legacy-commercial-access.js` change in the next Vercel release. No SubscriptionX Worker change is outstanding.


## SubscriptionX production verification completion - 8 December 2026

Release and deployment:
- `origin/main` and `origin/codex/subscriptionx-isolation` are at `836cd2d` (fast-forward from `7afe253`); backup tag `backup/subscriptionx-isolation-preopencode-20261208` unchanged.
- Vercel production `dpl_DQpLfy2p5QdrmvJAzDx8cxXHRJ9m` READY, aliased to `onlibry.in` and `www.onlibry.in`.
- SubscriptionX Worker `17ee29de-51ec-431b-94ab-4c06db55273f`, then `0dffa692-0af0-47d2-b15c-094ef6199a1f` after the metadata fix. D1 migrations `0001`-`0010`.

Metadata:
- `admin_sync_content_prices` returned `synced:924` (`file:833`, `mock:27`, `quiz:64`), no warnings; `scope_metadata` NULL count 0.
- Coverage after sync: files 833/833 tags; mocks 6/27 category, 2/27 subcategory; quizzes 0 category/tags/subcategory/year.
- Prices preserved: 4 sellable, 920 unsellable, 5 custom `individual_price`, 574 free.
- Fixed `subCategory` vs `subcategory` normalization in `subscriptionx/worker.js` (`scopeMetadata`) and `lib/subscriptionx-core.js` (`verifyExamEntitlement`); regression assertion added to `subscriptionx/test.js`. Worker redeployed and re-synced.

Reconciliation: `{"historicalGrants":1,"verified":1,"unresolved":0,"unavailableOwners":0}`.

Live isolation suite (18/18 PASS, temporary accounts, fixtures fully removed): explanation type separation, individual file/mock/quiz scoping, free-quiz behaviour, static ICET package allow/deny, dynamic tag condition, folder-scoped package, general CPGET subscription allow/deny, download-only, ad-free-only, expiry, revocation, per-owner idempotent cancellation, refund webhook replay, guest/identity-spoof rejection.

Portal: authenticated render check passed at 1366px and 390px.

Post-test D1 restored: 1 active entitlement, 2 captured payments, 1 active mock explanation permission, 0 rules, 0 download permissions, 924 prices.

Regression: `subscriptionx/test.js`, `lib/legacy-commercial-access.test.mjs`, `lib/payment-rules.test.mjs`, `lib/commercial-proposal.test.mjs`, `subscriptionx/individual-fixture.test.mjs`, `subscriptionx/individual-gateway.test.mjs`, `lib/adsmanagerx-config.test.mjs`, `examenginex/smoke.test.js`, `examenginex/parser.test.js`, `src/adsmanagerx/config.test.mjs`, `src/adsmanagerx/services/gptService.test.mjs`, `npm run build` all exit 0.

PENDING: folders cannot be synced (0 `content_folders`/`file_folder_membership` rows in `onlibry_main_db`; `/api/files` does not expose folder membership); mock/quiz category/subcategory/year coverage is limited by author-entered ExamEngineX metadata. Both cause under-grant only. No real payment was created; refund/cancel verified with fixtures and a signed webhook replay.

## Explanation benefit storefront ownership · 8 December 2026

Local change on base 1f9bbff in src/pages/SubscriptionXPage.jsx. The Benefits tab checks the signed-in account's active explanation grants by offer ID and disables repeat checkout for that offer. An unavailable account response asks for a refresh. SubscriptionX, ExamEngineX smoke/parser, both AdsManagerX suites and the production build passed. Pending release check: open the Benefits tab with a mock-only purchaser, verify mock shows Already active and quiz shows Get benefit, then repeat after refresh.


## File sync, PDF branding and individual file prices (8 December 2026)

Local changes on verified base 17dd6d3. Apps Script records confirmed file versions in _D1FileVersions. The first run establishes the baseline. Later runs read the Sheet and send changed or pending files only. The catalog Worker returns successful IDs on partial writes. PDF branding settings apply to future uploads. SubscriptionX price sync marks visible premium files with positive prices individually sellable and clears sale eligibility for unchecked files returned by the catalog.

Files: src/pages/admin/Others/{filesappscript,Worker}.txt, src/App.jsx, src/pages/admin/{FilesManager,FileUploadManager,PdfBrandingPage,SubscriptionManager}.jsx, src/services/{pdfBranding,pdfUploadService}.js and subscriptionx/worker.js.

Verified locally: mocked partial batch retry, no-change sync and single edit; both script syntax checks; SubscriptionX, ExamEngineX smoke/parser, both AdsManagerX suites and production build. Release pending. Publish catalog Worker, update the existing bound Apps Script deployment, run incremental sync and confirm a second run has no changes. Deploy SubscriptionX and frontend, sync individual prices, verify a premium-to-free edit and check one PDF with custom branding. No live deployment or purchase performed.
PDF editor follow-up: configurable strip dimensions, strip/text alignment, opacity and first-page preview from local or catalog PDFs. Two-page upload and one-page preview fixtures passed. Configure Cloudflare ADMIN_SECRET_KEY and matching Apps Script ADMIN_KEY property before publishing catalog sync. No linked clasp project or main catalog Worker deployment manifest in this checkout.


## FileCollectionsX recovery (9 December 2026)

FileCollectionsX uses SubscriptionX for quotes, actual plan coverage, checkout, permanent file grants, saved collections and LoggerX. Mocked verification covered multi-file amounts, changed prices, ownership, card verification and replay. See the FileCollectionsX progress file for deployment evidence and signed-in acceptance.


## Production follow-through (9 December 2026)

The authorized public MBA PDF Pass costs ₹19 for 30 days and links a hidden static reading package of 53 MBA PDFs. Verified exact coverage and exclusions through live quotes. SubscriptionX settlement now handles duplicate provider arrivals idempotently and reuses a recoverable failed collection order. Fixtures cover interrupted settlement recovery and recalculation after grants. Live Razorpay payment verification is PENDING — awaiting explicit authorization. Existing payment settings were preserved.

## 24 December 2026 — SubscriptionX dialogs on shared modal surface

SubscriptionX admin benefit, plan, package, preview, history and customer dialogs render through the shared body-portal native dialog shell. It keeps the dialog within the viewport with a stable heading and close control and an independently scrollable body. Browser regression coverage passed for five viewport sizes, scroll, nested Escape, backdrop dismissal and focus restoration. The zoom matrix and all live module workflows remain owner acceptance items.
