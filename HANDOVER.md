# HANDOVER.md — Session Handover (2026-12-06, OpenCode continuation)

## Current continuation checkpoint — 7 December 2026 IST

This section supersedes older deployment status and payment instructions below.
[Release acceptance](docs/subscriptionx/RELEASE_ACCEPTANCE.md) is the single
mandatory checklist. Preserve unchecked items and distinguish code, local or
staging evidence, and actual production verification.

### Resume here

- Checkout `codex/onlibry-system-upgrade` from GitHub at its latest handover
  commit. The last application checkpoint is `41e4ea0`. The local upgrade
  worktree is `C:/Users/mdhab/.codex/worktrees/free-exam-cutover/Onlibry.in`.
- The production-safe frontend source checkpoint on `main` is `878709d`
  (Package Maker visual selector). It includes `128428c` (SEO). The local safe
  release worktree is `C:/Users/mdhab/.codex/worktrees/onlibry-public-discovery/Onlibry.in`.
- The primary workspace `C:/Users/mdhab/HABIBUL/PROJECT HUB/Onlibry.in` is
  `feature/examenginex-v1` at `bb9eca2`, with many pre-existing edits and
  untracked files. It was reviewed by status, not modified, staged, or treated
  as verified release work. Do not reset, clean or sweep it into main. Use
  `git worktree list` to identify the other historical checkouts. Use
  `origin/main` as the remote release baseline, since the local `main` ref
  in the primary repository is stale.

### What must be delivered

- Treat PlansX, Package Maker and SubscriptionX as one system. Visual plan and
  package authoring must persist. Every advertised price, scope, benefit and
  lifecycle operation must work after payment through centralized server-side
  entitlements. Manual and Gemini-created combinations of already supported
  benefits must work without a code change. Gemini receives only the admin's
  entered instruction, with local reference validation and explicit save or
  grant approval. No client can grant access, set a payment status or become
  an administrator.
- Complete new user management, LoggerX and authoritative site analytics.
  Show real UID, name and email where appropriate. Retire only the old
  logging integrations and records after confirming their scope. Preserve
  content and catalog Google Sheets and do not migrate old activity.
- Complete secure File Worker delivery and separate read/download benefits.
  Use verified folder membership, preserve public files and valid customer
  access, and keep folder sales disabled until verified.
- Complete ExamEngineX trusted Sheets, Excel, CSV and manual imports,
  background PDF extraction and publication, optional individual review and
  bulk approval, exams and section configuration, pricing and access,
  versioned updates, clean math/content rendering, attempt resume and
  results. Preserve exam IDs and in-progress attempts through updates. Trusted
  Sheets make zero Gemini calls. No MinerU or new PDF extraction engine in
  this release. No bulk AI explanations on import, publish or result load.
- Complete TemplateStudioX visual category templates, dynamic sections and
  article images. Verify InstaPublishX persists carousel edits, including
  remove, undo, reorder, upload, replace and regenerate, and publishes exactly
  the approved carousel without disturbing existing posts or shared assets.
- Complete AdsManagerX entitlement-based ad eligibility and remaining SEO
  metadata and discovery requirements. Preserve the live SEO release and
  prevent private content, attempts and answers from being indexed.
- Start new commerce and operational history fresh. Do not import the 44
  historical purchases or old plans, subscriptions, entitlements, attempts,
  results, logs or analytics. Retain secure financial archives and resolve
  paid obligations before withdrawing valid access. Preserve user accounts,
  content, published exams/posts, existing automations and unrelated modules.

### Deployment and verification inventory

| Area | Delivered or verified so far | Still open |
| --- | --- | --- |
| SEOX | `128428c` on main and Vercel. Public exam, file and category landing pages and XML sitemaps exercised on live catalog data. Live canonical exam page and unknown-file 404 verified. Blog Worker added image metadata. Current Affairs category and PIB image metadata preserved. | Remaining per-route checks include full university/course/subject coverage and public thumbnails. |
| PlansX and Package Maker | Main `878709d` deployed checkbox-based package selection. Admin route returned HTTP 200. The isolated Worker persisted a real hidden package and plan using the live catalog. | Signed-in production CRUD, all plan/package controls, exact activated benefits and storefront lifecycle remain open. |
| Gemini administration | `20c9f1f` adds instruction-only plan/package drafts. Admin gateway checks authorization, then validates field values and resolves names locally. Local validator and build passed. | Live configured Gemini, signed-in save flow and admin subscription-grant proposal verification. |
| SubscriptionX and payments | Isolated new Worker deployed. Fresh D1 schema applied with no historical import. Local tests passed for signed/captured payment handling, cross-order and currency rejects, repeated activation, scoped read-only file access and expiry, ad-free expiry, unauthorized folder sales and concurrent order reservation. | Controlled owner payment, captured activation, live renewal/cancellation/expiry, allowed/denied benefits and public cutover. |
| Secure PDF delivery | Candidate Worker and preview-compatible gateway support Firebase-authorized scoped short-lived URL grants, no-store headers and byte ranges. Tests and Wrangler dry run passed. Stable folder schema and importer prepared. | Signed-in desktop/mobile PDF and R2 checks, long reads/refresh and production Worker/frontend coordination; live folder feed has no verifiable PDF memberships. |
| ExamEngineX | Earlier trusted-import and stable exam identity work shipped at `3c6220a`. Staging checked mock/quiz import, background PDF auto-publish, autosave/resume and versioned scoring. Upgrade branch adds bulk review, pricing/entitlement checks, math scroll fixes and stored attempt analytics. Local suites passed. | Live admin Sheets and PDF acceptance, paid exam checkout, student route cutover, active attempt recovery/rollback and full section/title checks. |
| LoggerX, analytics and user management | LoggerX code replaces old Sheet writes. Upgrade includes actual D1 exam counts/scores, payment conversion and identity-aware customer views. | Production data and authorization audits, old Apps Script deployment ownership/remote retirement, full user management and entitlement integration. |
| TemplateStudioX and InstaPublishX | Upgrade code covers portions of visual template sections, article image lookup and approval carousel edit/reorder/undo. | Live template persistence and render, image upload/replace/regeneration and approved Instagram scheduling/publication. No new production Instagram deployment or test publication. |
| AdsManagerX | Existing module remains live. Upgrade adds entitlement-based ad access hooks. Config and GPT service tests passed. | Signed-in production suppression/expiry checks across all surfaces. |

### Exact restricted live payment checkpoint

Application commit `41e4ea0` deployed isolated Worker version
`bafe25de-b237-4e5c-92ff-a9214335ded1`. The hidden once-only INR 1 plan
`plan_release_verification_1` uses a hidden one-day file package. The
designated Firebase identity was resolved and verified via the trusted gateway.
The plan was visible only to that account; an unrelated account received 404
before order creation. A local concurrency test used a mocked gateway and
created one reusable order. The code keeps public checkout paused and manual
capture disabled. The isolated D1 read showed zero orders, payments and
entitlements. No order, charge, capture, refund or other financial transaction
was initiated. Payment capture, automatic activation, actual benefits, renewal
and expiry are still unverified. Folder sales remain disabled.

- Protected storefront preview:
  [SubscriptionX verification](https://onlibry-react-at99abs05-onlibrys-projects.vercel.app/subscriptionx),
  deployment `dpl_8BM7kzwUM9X1BbNH6XKcjwpJnEQH`. The first preview had a
  malformed preview Firebase key; the replacement is READY and returned an
  empty signed-out plan list. A signed-in browser checkout has not been run.
- Worker: `onlibry-subscriptionx-fresh`. Latest observed secret listing had
  `SUBSCRIPTION_GATEWAY_SECRET` and `VERIFICATION_USER_UID`, but not
  `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` or `RAZORPAY_WEBHOOK_SECRET`.
  The owner reported configuration; the exact Worker bindings still need
  confirmation. Use the owner's existing Live Mode pair without rotating or
  revoking it. Never paste secrets into chat or Git.
- Webhook:
  `https://onlibry-subscriptionx-fresh.mdhabibul12212141.workers.dev/?action=razorpay_webhook`.
  Add a separate Razorpay webhook and secret for `payment.authorized`,
  `payment.captured`, `payment.failed`, `refund.created` and
  `refund.processed`. Leave the existing production webhook in place.
- The owner personally initiates and completes the verification payment.
  Never create a Razorpay order, charge, manual capture or refund from an
  automated check. A second paid renewal requires an explicit owner-led
  transaction. Do not reset the one-order guard to bypass a pending attempt.

### Services and runtime configuration

| Service | Configuration and storage |
| --- | --- |
| Live SubscriptionX | `subscriptionx/wrangler.toml`, Worker `onlibry-subscriptionx`, D1 `onlibry-subscriptionx-db` (`80f083c2-2040-4dc2-a573-da512bc51bf9`). Live Vercel still uses the existing checkout. |
| Fresh SubscriptionX | `subscriptionx/wrangler.fresh.toml`, Worker `onlibry-subscriptionx-fresh`, D1 `onlibry-commerce-fresh` (`696b11d5-4238-4d2e-b73c-f64bccb5d0bf`). D1 migrations 0001–0003 already applied. `CATALOG_SERVICE` binds `onlibry-main-api`. |
| Catalog and File Worker | Catalog Worker `onlibry-main-api` uses `onlibry_main_db` (`3ad9c93b-fbaf-4d28-a427-81034b673e9b`). The deployed legacy File Worker is `onlibry` with R2 `buck`. Candidate `file-worker/wrangler.toml` adds the D1 catalog and uses `file-worker/file-folder-membership.sql` and `import-folders.mjs`. Migration and secure Worker are not deployed. |
| ExamEngineX | Workers `examenginex` and `examenginex-staging`, D1/R2 names match their respective environments; D1 IDs `6ad738e3-cccb-4634-94db-805b6f3ded20` and `b79ca7b4-a03b-41f2-aebb-2ba419ba43ec`. Queue bindings are `examenginex-prod` and `examenginex-staging`. Use the matching Wrangler config. |
| Blog and Current Affairs | `onlibry-blog-api` at `7c105a61-b1d1-4ccf-8b8e-3c623c5b18d9`; `onlibry-blog-db` (`78d44019-0c84-4a3b-ab94-f5ba355f1c95`) and `onlibry-currentaffairs-db` (`01676332-81c6-4a58-a3c8-277dbf0ffa94`). Preserve Current Affairs and publishing automations. |
| Vercel and Firebase | Project `onlibry-react`, production `onlibry.in`, last explicitly verified frontend deployment `dpl_88jzdZR7mnaJaYG2yfwTtuDBBCwH` from `878709d`. Preserve Firebase Auth and user/account rules until verified cutover. |

Environment names only:

- Fresh Worker: `SUBSCRIPTION_GATEWAY_SECRET`, `VERIFICATION_USER_UID`,
  `VERIFICATION_PLAN_ID`, `VERIFICATION_PAYMENT_MODE`, the three Razorpay
  names above, `REQUIRE_SUBSCRIPTION_GATEWAY`, `COMMERCIAL_CHECKOUT_PAUSED`,
  `REQUIRE_VERIFIED_BENEFITS`, `FOLDER_SALES_ENABLED`,
  `RAZORPAY_DISABLE_MANUAL_CAPTURE`. All release guard values come from the
  checked-in fresh config or secret bindings. Do not remove the guards.
- Vercel gateway: `SUBSCRIPTION_WORKER_URL`, `SUBSCRIPTION_GATEWAY_SECRET`,
  `ONLIBRY_FRESH_COMMERCIAL`, `SUBSCRIPTION_FIRESTORE_MIRROR`,
  `INDEXX_ADMIN_UIDS` and Firebase server bindings
  `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`
  with client `VITE_FIREBASE_*` settings. Only the protected preview points
  at the fresh Worker with fresh mode enabled. Preserve production settings.
- Secure PDFs: `FILE_DELIVERY_SECRET` on Worker and Vercel,
  `ADMIN_SECRET_KEY` on File Worker, `VITE_CLOUDFLARE_WORKER_URL`,
  `VITE_SECURE_FILE_DELIVERY`. Leave the frontend switch off in production.
- ExamEngineX: `EXAM_ENGINE_URL`, `EXAM_GATEWAY_SECRET`, `GEMINI_API_KEY`,
  `GEMINI_MODEL`, `EXAM_FREE_ACCESS` and `EXAM_STUDENT_CUTOVER`.
  Production uses the free-access override. Leave student cutover unset.
- Gemini admin uses server-only `GEMINI_API_KEY` and `GEMINI_MODEL`.
  Catalog and SEO use `D1_API_URL`, `VITE_SHEET_API_URL`,
  `VITE_BLOG_API_URL`, `CAX_WORKER_URL` and `SEO_DEFAULT_IMAGE`.
  Publishing uses `INSTAGRAM_USER_ID`, `INSTAGRAM_ACCESS_TOKEN`,
  `VITE_CLOUDINARY_CLOUD_NAME` and `INSTAGRAM_CLEANUP_ENABLED`.
- Historical offline archives and gateway credentials are held in separate
  Windows CurrentUser-encrypted local stores under `%LOCALAPPDATA%/Onlibry`.
  The D1 archive included 16 file and 28 mock-test purchase rows; the Firebase
  export included 60 legacy payment log rows. Razorpay and shared payment
  sheet archival completeness and customer fulfillment/refunds remain open.

### Next tasks in priority order

1. With the owner, confirm the exact three Razorpay bindings on the fresh
   Worker using `wrangler secret list --config subscriptionx/wrangler.fresh.toml`
   (names only) and confirm the separate webhook in the Razorpay dashboard.
   Do not change existing live keys or webhook. After readiness, the owner
   opens the protected preview, signs into the designated account and
   completes the INR 1 payment. Observe only the resulting records and check
   verified capture, exactly one order/payment/subscription, intended and
   denied benefits, and idempotent callback behavior. Keep public checkout
   paused regardless of the outcome until the acceptance checklist passes.
2. Verify signed-in PDF read/download scopes and other customer benefits,
   owner-approved renewal/cancellation/expiry, and authorized admin and
   Gemini plan/package workflows. Do not enable folder products.
3. Complete ExamEngineX, LoggerX/analytics/user management, templates and
   Instagram, ads and outstanding SEO checks independently. Use the
   existing checklist for closure and do not rerun already-passed tests
   unless relevant code or environment changed.
4. Resolve outstanding historical paid obligations before removing promised
   access. Preserve financial archives and educational content. Then
   coordinate Firebase, new payment/entitlement routing, secure File Worker
   and first public commercial release only after all relevant checks pass.

### Deployment and rollback runbook

- Work from a clean isolated checkout and fetch GitHub main. Record the
  baseline commit, Vercel deployment ID, Worker deployments and encrypted
  database backup before any release. Keep the Vercel Hobby function cap and
  use the existing `api/indexx.js` dispatch. No frontend runtime change is
  included in this documentation-only handover.
- For a later approved fresh Worker code release use
  `wrangler deploy --config subscriptionx/wrangler.fresh.toml`. Do not recreate
  the database or repeat already-applied migrations. If a future migration
  is required, use the exact fresh database and matching config, then verify
  before switching traffic. For secure PDF, use the file-worker config only
  after private R2/access/range checks and the reviewed membership decision.
- For a later approved production frontend release, merge only tested
  production-safe code, push fast-forward main, build once and verify the
  Vercel production deployment/alias. Keep unrelated flags unchanged.
- Git rollback checkpoints precede SEO and Package Maker updates at
  `rollback/onlibry-public-discovery-20261207` and
  `rollback/onlibry-package-selector-20261207`. For frontend rollback,
  promote the recorded known-good Vercel deployment (the prior SEO-only
  deployment was `dpl_DnkhevFa6qcU4oXE2q38TyfnJe2m`) and revert the offending
  main commit without rewriting history. For Cloudflare, use
  `wrangler rollback <version> --config <matching-config>` after reviewing
  binding compatibility. Prior IDs include blog
  `f70b583b-e16c-4df3-abf7-a642073107be` and fresh
  `a0d672b7-8409-4742-a555-05bc1ea055c8` (before the restricted checkout).
  Leave existing checkout in service. Do not roll back database contents over
  real order or attempt records; restore an archive to isolated storage first.

## Historical notes

## Branch & Commit Status
- **Active branch:** `feature/examenginex-v1` (in sync with `origin/main`)
- **Latest code commit:** `0212516` (`Expose deterministic quality audit in ExamEngineX admin`); documentation follows in a later commit on the same branches (check `git log -n 3 --oneline`). Both branches are pushed and in sync.
- **Previous commits this session:** `7751d27` (server-side Razorpay verification + entitlement grants), `c57dfa0` (firebase-admin import fix).
- **Vercel:** production deployments for `098ca72`, `7751d27`, and `5d07225` are **Ready** and aliased to `https://onlibry.in`.
- **Staging Worker:** `examenginex-staging` at `https://examenginex-staging.mdhabibul12212141.workers.dev` (version `4edc309f-6a1a-4b2c-a830-d93399273cc8`; unchanged this session).
- **Working tree:** only the pre-existing unrelated dirty files remain (`api/render.js`, `blog-api/`, `FilesPage.jsx`, `FoldersPage.jsx`, `FilesManager.jsx`, `lib/sheet-catalog.js`). They were not staged or modified.

## What changed this session
### 1. Payment + entitlement security (server-side)
- `lib/payment-rules.js` — pure, unit-tested rules (`lib/payment-rules.test.mjs`): amount in paise, item normalisation, Razorpay HMAC verification (timing-safe), entitlement payloads, catalog pricing, plan resolution, `httpError`.
- `lib/payment-core.js` — `POST /api/payments` handler:
  - `create-order`: Firebase ID token required; prices resolved server-side (Firestore `config/plans`, reviewed fallback weekly ₹59/monthly ₹99/yearly ₹499; D1 file/mock/quiz catalogs); Razorpay order created with uid/plan/item notes; intent stored in `paymentIntents/{orderId}`.
  - `verify` / `reconcile`: verifies signature (`orderId|paymentId`, key secret), reads the payment from Razorpay, matches order/amount/currency, grants entitlements in a Firestore transaction, writes `entitlementGrants/{paymentId}` + `purchases/{paymentId}`, mirrors to D1 `/api/purchase/save` (best effort). Repeat calls return `alreadyGranted`.
  - `settleOrderPayment()` reused by the webhook.
- `api/indexx.js` (`engine=payments`), `vercel.json` (`/api/payments` rewrite, still 12 functions), `api/razorpay-webhook.js` (real settlement + timing-safe compare), `api/create-order.js` (410).
- Frontend: `src/services/paymentService.js` (new), `PricingPage.jsx` (uses server order/verify, refreshes subscription via `refreshSubscription`, no Firestore writes), `purchaseService.js` (read-only), `fileService.js` (`purchaseFile` removed), `razorpay.js` (no order creation).
- `firestore.rules`: `paymentIntents`, `entitlementGrants`, `purchases` removed from public read lists and restricted to owner/admin; writes only via Admin SDK. **Not deployed yet** — deploy after the first verified real payment.

### 2. Legacy question quality audit
- `examenginex/quality-audit.js` (+ `quality-audit.test.js`, passing) and `examenginex/legacy.js` / `migrate.js` updates (`--only`, `--allow-count-mismatch`, `sourceConfiguredQuestions`).
- Ran the audit on the full migrated set: 112 papers / 8,950 questions → 106 errors, 131 warnings, 52 papers with findings. Report: `%TEMP%\onlibry-quality-audit-dec06.json`.
- Notable findings: 6 Excel date-serial corruptions (Mathematics q2/q96/q98 review-only — never guess lost fractions), 35 duplicate-option questions, 65 `Question:` placeholder stems, 6 raw-HTML texts, 2 two-option questions, 31 duplicate question texts.

### 3. Migration exceptions
- Live Apps Script re-check: `cpget-economics-part-5` returns 59 questions while its config says 60 (validated with `--allow-count-mismatch`, recorded as a warning). The other six papers have no sheet in the Apps Script spreadsheet, so they need founder exports.

### 4. Admin quality-audit endpoint
- `examenginex/audit-rules.js` holds the pure audit rules (shared by Node and the Worker); `quality-audit.js` remains the CLI.
- Worker `GET /admin/audit?version=<id>` returns `auditPaper()` plus version state; `lib/examenginex-admin.js` exposes it as the `audit` action.
- The admin UI "Quality Audit" button/panel and its findings text were removed on founder request (2026-12-06); use the CLI for audits.
- Marking schemes with fraction strings (`"1/3"`) are still accepted instead of falsely flagged.
- Staging Worker deployed at version `e017855e-a94c-46bc-aa2a-be16ccac3ab8`; unauthenticated audit request returns 401.

### 5. Mock test / quiz timer fix
- Added `src/utils/examTimer.js` (deadline math, tested by `src/utils/examTimer.test.mjs`).
- `ExamPage.jsx` and `QuizExamPage.jsx` now use a fixed wall-clock deadline, recalculate on `visibilitychange`, keep the original start time on resume, and auto-submit through a guarded effect at zero. Reloading no longer resets or extends the timer; `timeTaken` uses elapsed paper time.
- Removed dead code: duplicate `formatTime`, unused React imports, unused `progressPercent`/`currentQ`, unused `saveProgressToLocal`.
- Production verified at commit `233d1bb`: mock timer ticked and survived a reload without resetting; quiz timer ticked.

### 6. Importer auto-fill, audit UI removal, readable dark surfaces
- `src/utils/examMetaDetect.js` (+ test) detects Type, Category, Sub-Category, Duration, +Marks/-Neg and Free Paper from the file name and, for PDFs, the first two pages read locally with `pdfjs-dist` (no AI cost). Every detected value is merged into the editable import form; an approved Gemini extraction applies `durationSeconds`/`markingEvidence` again when the job is opened.
- `src/pages/admin/ExamEngineX.jsx` shows an "Auto-filled from your file" banner; the Quality Audit UI was removed.
- Root cause of the invisible text: `src/index.css` contained unlayered `* { color: black }`, `input { background:white }`, `.text-center { background:white }`, `.py-16`, `main { background:#fff }` plus duplicated `@import`/`:root`/`.dark`. Unlayered rules beat Tailwind utilities, so `text-white` on the hero, Start buttons, timer, `Q1` badge and the Q1/Q2 palette was rendered black. CSS was rewritten cleanly and the exam/catalog surfaces got `dark:` variants for `prefers-color-scheme: dark`.
- Verified locally: Start Test white-on-green, Q1 badge white-on-slate, palette 1 white-on-blue, timer ticking.

### 7. Homepage slider templates, admin light theme, real-PDF detection
- `src/utils/bannerTemplates.js` (+ passing test) defines 6 simple gradients. Home Editor → Slider Cards now has a "Banner Template" picker; the choice is stored as `template:<key>` in the existing `image_url` column (no migration). `NotificationSlider.jsx` renders the template, falls back to a strong gradient and adds a dark overlay so white slide text is always readable.
- Admin coloring root cause: Tailwind v4's `dark:` variant defaults to the OS setting, while admin pages only had `dark:` background utilities. `src/index.css` now uses `@custom-variant dark (&:where(.dark, .dark *))` and `ThemeContext` no longer adds `.dark`, so the app stays on the readable light theme on every device.
- Real PDF `68_QP_26.pdf` (46-page CPGET Mathematics) verified: detection now recognises "Common Post Graduate Entrance Tests" (→ CPGET), bare `Duration : 90` (→ 90 minutes) and `Correct Marks : 1 / Wrong Marks : 0` (→ +1 / -0). No AI cost.
- The 6 missing legacy sheets are permanently dropped per founder decision and removed from cutover blockers.

## Verified tests (after final code edit)
- `node src/utils/examTimer.test.mjs` → passed
- `node src/utils/examMetaDetect.test.mjs` → passed
- `node src/utils/bannerTemplates.test.mjs` → passed
- `node lib/payment-rules.test.mjs` → passed
- `node examenginex/quality-audit.test.js` → passed
- `node examenginex/smoke.test.js` → passed
- `node examenginex/parser.test.js` → passed
- `node src/adsmanagerx/config.test.mjs` → passed
- `node src/adsmanagerx/services/gptService.test.mjs` → passed
- `npm run build` → passed
- `node examenginex/migrate.js validate "%TEMP%\onlibry-exam-snapshot-dec06" --only cpget-economics-part-5 --allow-count-mismatch` → economics validates, 6 exceptions reported
- Live production probes: `/api/payments` 401 (no/invalid token), 400 JSON (unsupported action), `/api/create-order` 410, `/api/exam-engine` 200.

## Exact continuation instructions
1. **Founder:** run the economics single-paper import (staging secret required, never commit it) using the two commands in `TASKS.md`.
2. **Founder:** make one real ₹1 purchase on production; confirm `users/{uid}` gains the item/subscription and `purchases/{paymentId}` exists. Then deploy rules: `firebase deploy --only firestore:rules`.
3. **Content QA:** run the CLI audit (`node examenginex\quality-audit.js <snapshot> --out <report>`) and work source-backed findings only (6 date-serial, 35 duplicate-option, placeholder stems). The admin panel was removed on request.
4. Still blocked: 6 legacy question sheets + historical result exports; real scanned/mixed PDF acceptance; diagram auto-crop; paid Gemini explanation sample approval.
5. Student route cutover is approved but not activated: 6 papers are missing and content findings are unresolved, so flipping traffic now would drop papers. Configure production `EXAM_ENGINE_URL` + `EXAM_GATEWAY_SECRET` and keep the Apps Script path as rollback until one full cycle is verified.

## On-demand release handover
- Staging Worker version c48f9774-4701-4aa7-ac80-e042b4c14c8d. Applied 0005 and 0006 only to staging D1. A synthetic free paper with two separate completed guest attempts reused one D1 result after concurrent clicks; the row recorded one claim. Mock tests simultaneously delivered one Queue message twice and observed one provider call.
- The 233d1bb timer implementation remains in deployed source. The candidate ExamPage, QuizExamPage, result pages, ExamResultsShell, examEngineService and catalog service edits remain local because they replace legacy paths and would cut over at build time.
- EXAM_STUDENT_CUTOVER defaults off. Remove no legacy runtime until rollback and history checks pass. The currently guarded public bridge also declines paid access until a trusted migration is implemented. Production D1 exists but migrations were not applied, and the production Worker does not exist.
- Recovery: see docs/examenginex/PROGRESS.md. Next use verified Razorpay/locked entitlement data, recover historical records and active attempts, reconcile all intended papers, and stage the rollback drill before routing students.

- Direct upload fix is staged on Worker 3b20fdeb-32dd-4026-809d-a915e391e666. Existing 68_QP_26.pdf job is 2907051fe6e0522e099a51333777edfcf87b9213e75e5fb5a3ec09af20ec560e. Check that job without re-uploading. Student cutover remains disabled.

## Fresh student cutover checkpoint

- Owner approved final student cutover and cancelled historical student migration. Main `bd83a87` removes the historical import CLI and Worker route. Production Worker `fd842637-abcf-45e6-af63-4e68480a5e5e` returns 404 for the retired endpoint. Production Vercel `EXAM_ENGINE_URL` is configured; the student gate remains disabled.
- Live comparison found 39 legacy mocks and 80 legacy quizzes, versus 23 D1 mocks and 64 D1 quizzes. The difference is 32 IDs, including 15 paid mocks. See `docs/examenginex/CUTOVER-GAPS.md`. Paid verification remains open. The present gateway denies paid starts, and the legacy purchase/profile records alone are not trusted proof of purchase.
- Production D1 free mock and quiz passed start, no answer leak, owned access, autosave, reload/resume with unchanged deadline, submit, repeat-submit grading and post-submit explanation access. Both temporary attempts were removed and the live D1 attempt count returned to zero. Smoke, on-demand, parser, AdsManagerX tests and build passed.
- Legacy Sheets backups and deletions remain pending access to the original examination result and marks sheets. The legacy practice sessions live in browser storage and cannot be centrally inventoried. Stage a no-new-starts maintenance window with the existing maximum paper duration before retiring old routes, then run a routing rollback drill. Next: reconcile the listed paper sources and independently verify paid purchase/subscription grants before switching routes.

## Approved paper retirement and paid access

- Owner permanently retired all 32 IDs in CUTOVER-GAPS.md. Production retirement commit `e97a03f` excludes them from listings, new purchases and migrations. The legacy D1 catalog has 23 active mocks and 64 active quizzes, matching ExamEngineX exactly after excluding stale legacy cache entries. Four D1 triggers prevent reactivation by sync. Unexpired existing browser attempts can still resume through the legacy player. No paper source recovery is required.
- Legacy D1 showed 14 purchase records across 13 accounts for retired paid mocks. All 44 purchase rows remained intact. Customer reconciliation is in the private local `onlibry-retired-exam-purchases-private.json` file outside Git. These records need provider confirmation and an owner decision on refunds or replacement access.
- The new student gateway can verify captured exam item purchases against Razorpay order notes, matching UID, exact item, amount, status and no refunds. Tests used fixtures; legacy mirrors and subscriptions are not yet reconciled, and no real paid student access was certified. Public student routes were preserved pending paid parity and a full route rollback drill. Historical results and missing retired papers are no longer launch blockers.

## SubscriptionX handover (branch `subscriptionx-v1`)

- Worktree: `C:\Users\mdhab\.local\share\opencode\worktree\c04fea\subscriptionx-v1`. Baseline commit `bb9eca2`; verified SubscriptionX commit `eace4e7`.
- D1: `onlibry-subscriptionx-db` (`80f083c2-2040-4dc2-a573-da512bc51bf9`); migrations 0001 + 0002 + 0003 applied remotely.
- Worker: `onlibry-subscriptionx` deployed at `https://onlibry-subscriptionx.mdhabibul12212141.workers.dev` (version `884b01dc-7ae5-4933-8597-e10f28f21f0a`) with `SUBSCRIPTION_GATEWAY_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`. Unauthenticated direct calls return 401; Razorpay webhook `U8qVvpMwViPDdB` is active and signature-authenticated.
- Vercel: `SUBSCRIPTION_GATEWAY_SECRET` added to Production (same value); `VITE_LOGS_SHEET_API_URL` removed. Legacy `/pricing` remains the live flow.
- Code: `subscriptionx/worker.js`, `lib/subscriptionx-core.js`, `src/services/subscriptionService.js`, `src/pages/SubscriptionXPage.jsx`, `src/pages/MySubscriptionsPage.jsx`, `src/pages/admin/SubscriptionManager.jsx`; routes wired in `src/App.jsx`/`AdminDashboard.jsx`.
- Verified: `node subscriptionx/test.js` passes; `npm run build` passes; targeted ESLint clean for new files; live Worker checks return 401 as expected.
- Documentation: `docs/subscriptionx/` (including `FRONTEND_DEPLOYMENT.md`, `LEGACY_LOGGING_RETIREMENT.md`, `RAZORPAY_CREDENTIALS.md`).


## Trusted exam import and exam-centric editor

- Verified code `66d8820` on `codex/examenginex-trusted-import`, rebased onto SubscriptionX/LoggerX main `7fb0d4e`. Staging ExamEngineX Worker `8a4f45b2-c9cc-40cf-9015-cfa1f95260ef`; staging archive migration `0008_exam_archives.sql` applied with bookmark `00000023-00000006-00005139-72e066acdb69c8be2d9c3cff536b9b81`. Production Worker, database and shared frontend were left at their current deployments.
- Changed only ExamEngineX Worker, scoring, PDF and explanation modules, its authorized Vercel gateway, parser, admin page, archive migration and tests. Trusted sheets and structured files use exam-level structural publication with no Gemini. Google import reads `config` and `exam data`, preserves supported text and references, and uses the existing image-host restrictions. Numeric Instructions is retained as text as in existing display behavior. Price is separate from access.
- Tests passed for exact-format Sheets fixtures, section zero/inheritance and decimal marks, PDF checkpoint and targeted rechecks, ExamEngineX smoke/parser/on-demand, both AdsManagerX suites, SubscriptionX and the reconciled production build. Local desktop and 390 px mobile fixture completed import, preview and publish. Live staging mock and quiz fixtures, mock autosave/resume and original versus updated version scoring passed. Live staging PDF job `15346261643a74dfebabdcd487c03b9a59f9aa98f429bb2b495d6b43eb7f50b8` auto-published. Staging fixtures were archived after verification.
- Pending before production: verify a real Onlibry Google Sheet using the intended public or private sharing mode in the deployed admin, then run a production sign-in/catalog/attempt smoke pass. Private Sheets access requires an authorized server credential; grid parsing was verified with a mocked Sheets response. Existing exam type remains part of its catalog identity. To change type, create a copy and configure its type before the first save. Embedded assets with no accessible URL require replacement in the editor.
- Release order after verification: apply archive migration 0008 to the production ExamEngineX D1 database, deploy the production Worker with its current access flags, then release the shared Vercel gateway and frontend from the reconciled branch. Keep the consumer and existing student routing configuration in place.
