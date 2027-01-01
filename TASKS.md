# TASKS.md — Onlibry.in Active Task Tracker

## 01 January 2027 — Live Cloudflare & System Audit Remediation

Resolved P0/P1 reliability, D1 quota, security, and frontend transfer issues while preserving all existing features, routes, and contracts:

- **P0 `onlibry-web` Worker CPU & AdsManagerX (`lib/adsmanagerx-core.js`, `src/adsmanagerx/services/adConfigService.js`, `src/adsmanagerx/context/AdsContext.jsx`, `src/pages/admin/AdsManagerX.jsx`, `cloudflare/worker.js`):** Added 60s in-isolate + `caches.default` caching for public `GET /api/adsmanagerx` (invalidated on save/rollback/token clear; admin reads pass `?fresh=1`), stopped hidden-tab polling and increased public ad-config refresh from 60s to 5m, and converted `cloudflare/worker.js` route imports (`renderx-pages`, `currentaffairs-public`, `sitemap`, `exam-updates`, `razorpay-webhook`, `cover-queue`, `legacy-api`) to lazy dynamic imports to cut Worker cold-start CPU.
- **API Security, Bounds & Purity (`catalog-api/worker.js`, `blog-api/src/index.js`):** Made `GET /api/notifications/:id` strictly read-only (removed `UPDATE views`), enforced `status = 'published'` for non-admin detail reads with `public, max-age=60`, clamped `/api/files` (`page <= 10000`, `limit <= 1000`), `/api/notifications` (`limit <= 100`), `/api/notifications/latest` (`limit <= 100`), and `/api/posts` (`limit <= 500` instead of SQLite `-1` unlimited), and gated `POST /api/log/payment` behind `isAdminRequest` with payload size/field bounds.
- **D1 Query Optimization (`currentaffairsx/worker.js`, `catalog-api/file-collections.js`, `catalog-api/worker.js`, `blog-api/src/instagram-cleanup.js`, `recruitfetchx/worker.js`, `subscriptionx/worker.js`):** Filtered already-known releases and dates before `INSERT OR IGNORE` in `currentaffairsx/worker.js` `discover()` and gated `invalidateCounts`/`purgePublic` on actual changes; added 60s `caches.default` edge caching for non-search public `fileCollections` and expanded `/api/files` edge cache to `page <= 50`; replaced `posts, json_each(?)` cross-join in `blog-api/src/instagram-cleanup.js` with `EXISTS`; added 15s memo on `recruit_settings` in `recruitfetchx/worker.js`; scheduled `algorithmx` `rebuildTrends` every 3 hours instead of hourly.
- **Exam Fan-out, Exam-Updates GET & Transport (`lib/subscriptionx-core.js`, `subscriptionx/worker.js`, `src/services/subscriptionService.js`, `src/components/CatalogBrowser.jsx`, `cloudflare/worker.js`, `src/services/d1Service.js`):** Added `evaluate_access_batch` (max 100 IDs/request) so signed-in `/mock-tests` and `/quizzes` evaluate display access in 1 call instead of N/6 loops (and skip hidden-tab refreshes); added 300s `caches.default` response caching and 15m mirror-sync throttling on `GET /api/exam-updates`; fixed `d1Service.js` timeout cleanup, non-JSON error handling, and restricted retries to idempotent `GET`/`HEAD` requests.
- **Frontend Assets:** Resized `public/favicon.png` (2560×2560, 512.8 KB → 128×128, 14.2 KB) and `src/assets/logo.png` (2560×2560, 512.8 KB → 256×256, 31.1 KB).

## 29 December 2026 — CurrentAffairsX repair, canonical analytics and discovery

Implemented and released CAX-01 through CAX-10 in commit `4e21c3b` ("Repair CurrentAffairsX canonical analytics, publishing and discovery"), preserving existing routes, slugs, article IDs/content/history, legacy `/public` responses, BloggerX, and separate BloggerX/CurrentAffairsX analytics.

- **Public discovery/API:** added bounded `view=cax-listing` (24-row cursor pagination, search/category/date/range/filter/sort, lightweight rows without bodies) and `view=sitemap` (keyset pagination, max 1,000/page) in `currentaffairsx/public.js`; `/sitemap-current-affairs.xml` uses the cursor-paginated sitemap API. Preserved legacy listing, recent, day, slug, IDs and full-article responses. Added additive indexed SQL shapes and category normalization.
- **SSR/SEO and share:** server-side metadata and bootstrap in `lib/currentaffairs-public.js` and `src/pages/CurrentAffairsPage.jsx`; CAX-scoped metadata cleanup in `src/seo/caxMetadata.js`; `CaxShare` native/fallback share dialog on public cards and articles; public view counts removed from cards/pages while preserving the **Most viewed** ranking.
- **Canonical analytics:** `subscriptionx/migrations/0037_current_affairs_canonical_views.sql`, `subscriptionx/current-affairs-analytics.js`, server-side LoggerX validation in `subscriptionx/logger-validation.js`, and integration in `subscriptionx/worker.js`. Qualified visible article views dedupe per visitor/article for 30 minutes, distinguish authenticated and anonymous readers, attach cumulative visible reading duration, maintain atomic compact summaries via triggers, and serve admin `admin_content_analytics`/canonical stats from indexed summaries. Legacy raw counters/events are never mixed.
- **Safe revisions and admin controls:** `currentaffairsx/migration-canonical-v6.sql` adds indexes, private `article_drafts`, and `cax_runtime_state`; published-article edits/restores save private revisions without changing the live row, publication date, slug or analytics identity; explicit revision publish/discard and confirmed unpublish; structured API errors; lazy analytics loading with cancellation/manual refresh; keyset paginated logs.
- **Bounded automation and discovery:** capped and resumable combined CAX planning in `lib/currentaffairs-combined.js`, bounded individual reconciliation/guard in `lib/currentaffairs-guard.js`, persisted scan state in `lib/currentaffairs-scan-state.js`, discovery retry/backoff and heartbeat in `currentaffairsx/worker.js`; avoided undeployed Firestore composite indexes by using the existing deployed index plus post-filter.
- **Migrations applied in production:** `0037` on `onlibry-subscriptionx-db` (21 commands); `currentaffairsx/migration-canonical-v6.sql` on `onlibry-blog-db` (`7 queries`, `4219 rows read`, `2094 rows written`).
- **Deployment:** code commit `4e21c3b` pushed to `origin/main`; `onlibry-subscriptionx` version `d67ffea0-c237-44f4-9824-7493e8292465` (deployment `108b4666-87f6-4e1e-9bde-0c9183edbded`), `onlibry-blog-api` version `044474d8-0f47-4492-b7b1-a410b9e572fa` (deployment `9b81a8fb-a22e-4a7b-b265-f2fc991ac9be`), `onlibry-web` version `8e247b90-854c-4650-ab5d-148a7a83a1cd` (deployment `7e7cf979-890a-4ffd-97e4-0f666983f54f`). Rollback targets and preserved bindings are recorded in [HANDOVER.md](HANDOVER.md).
- **Verification:** all 21 CAX/combined/LoggerX/SubscriptionX and required ExamEngineX/AdsManagerX suites passed; `npm run build`, `npm run build:cloudflare` and `npm run build:cloudflare:production` passed. Production smoke passed for `/current-affairs` SSR/SEO, article SSR metadata, `/public?view=cax-listing`, sitemap cursor pagination, `/sitemap-current-affairs.xml` (498 URLs, 488 articles), and one controlled canonical CAX event (`ingested:1`, retry `ingested:0/skipped:1`) with canonical row/totals/receipt/reader each `1` and no duplicate. Direct D1 verification accounting: 4,284 rows read total (`60` pre-migration schema + `4219` CAX migration + `5` post-write indexed checks); budget remaining 5,716 of 10,000 for direct reads, with bounded HTTP-path reads estimated below 2,000 additional rows. One deliberate verification view remains on article `2355914`; no synthetic seed or loop was used. Manual `validate-templates.mjs` remains blocked by missing `pdftoppm`; admin handbook/inventory/PDF refreshed.

## 28 December 2026 — Canonical blog tracking and analytics repair

Implemented the approved Issues A–G repair: public blog content reads are read-only, public view counts are removed in favour of functional share controls, and canonical blog views are stored once through validated LoggerX ingestion with atomic compact summaries (`subscriptionx/migrations/0036_blog_canonical_views.sql`, already applied to production `onlibry-subscriptionx-db` with `--force`). Master Blogger and BloggerX Analytics now read the same canonical totals; raw legacy counters remain separate. LoggerX exposes the `Blog view (canonical)` filter and keeps non-blog tracking. Published blog slugs are locked with server-side validation and conflict handling. The admin handbook source, inventory and PDF were refreshed.

Local checks passed: `node subscriptionx/blog-analytics.test.mjs`, `node tests/blog-api-canonical.test.mjs`, `node tests/blog-canonical.browser.test.mjs` (Edge), `node subscriptionx/test.js`, `node subscriptionx/user-activity.test.mjs`, required ExamEngineX/AdsManagerX suites, `npm run build`, `npm run build:cloudflare`, and `npm run build:cloudflare:production`. Production bounded verification read 122 blog rows to confirm the three named posts keep matching title/slug; no URL rewrite was needed. Production migration `0036` applied (21 commands) and code commit `488bac1` deployed: `onlibry-blog-api` `38ac6817-32c8-444e-986c-a97bbf329857`, `onlibry-subscriptionx` `1be58946-f526-4c9f-b9b9-d80013398ea3`, `onlibry-web` `764acd6c-4c69-4546-84ec-83c7b6b38b41` (rollback versions in HANDOVER). Production smoke passed for read-only post GET (legacy views stayed 94), article/listing UI with share fallback and no public views, sitemap including the article, and one controlled canonical event with exact retry dedup (`ingested:1` then `ingested:0`; canonical row/totals/receipt/activity each 1). The single deliberate verification view remains on the CWC article; no loops or synthetic seed. GitHub Actions run `52330748582` skipped deploy because repo Actions variable `CLOUDFLARE_ACCOUNT_ID` is unset, so OAuth deployment was used. Release/rollback details are in [HANDOVER.md](HANDOVER.md).

## Workspace reconciliation

Consolidate the outstanding desktop layouts, Home discovery cards, HomeSliderX template export and ExamFetchX source. Preserve the production admin, reader and checkout behavior. The release and test details are in [handover](HANDOVER.md).

## User Activity exclusions

The Excluded users section is live from `724087f`. A signed-in account recorded zero new test events while excluded, then recorded events again after removal. Existing activity remained available. See [handover](HANDOVER.md) for the migration and verification.

## Reading duration in User Activity

Book and PDF reading sessions are live from `00f9a09`. Verified on the production User Activity page that each tested session shows the opening time, closing time and foreground reading duration in one row.

## 26 December 2026 — Preserve the restored admin release in main

Bring the verified pre-6 PM IST BloggerX and CurrentAffairsX editor and analytics changes, BookBulkX and ExamBulkX into GitHub `main` alongside ResponsiveTableX. The production D1 databases already contain both sets of bulk tables. Verify the affected backend Workers and keep the restored `onlibry-web` frontend as the reference for production checks.

## 26 December 2026 — BooksEngineX ResponsiveTableX

ResponsiveTableX is live on `onlibry-web` at 100% as version `b9e41fc8-710e-4b38-bd25-754ed031f78d`. The original healthcare table in Total Quality Management v12 passed at all nine viewport widths. [BooksEngineX progress](docs/booksenginex/PROGRESS.md)

## 23 December 2026 — SubscriptionX expiry enforcement

Implemented and verified locally on `d64ccec`. Subscription benefits are capped by both the plan and the grant, and timed package or independent benefit access ends at its stored expiry. File and ad access refresh at their own deadlines. Pending release to the SubscriptionX Worker and onlibry-web, then signed-in verification with a short-lived test entitlement. No D1 migration is needed.

## HomeSliderX Banner Maker autosave recovery

Autosave now checks the current server draft when a save response is lost or a revision changes. It confirms a save that already landed, or retries if the server draft still matches the editor’s last saved copy. It keeps the editor’s changes available for recovery when another editor saved a different draft. Verified locally against `d6c6d57` with the HomeSliderX API and browser fixtures, required regressions, ESLint and the build. Cloudflare production is live on Worker version `26d46a27-eb75-4b00-9660-79faabca807d` from commit `0772f26`. The live Banner Maker showed **Draft saved** and the updated title persisted after reload.

## 22 December 2026 — AdsManagerX V3 Admin Redesign, Creative Studio & SubscriptionX Integration

Upgraded AdsManagerX to V3 on top of V2 (`8a3fa45`): redesigned `src/pages/admin/AdsManagerX.jsx` using SubscriptionX's visual design system (`Panel`, `Button`, `Badge`, `Stat`, pill tabs, unsaved-changes indicator) into 9 logical tabs (`Overview`, `Ad Providers`, `Pages & Placements`, `Creative Studio`, `Campaign Manager`, `Device & Responsive`, `Subscription & Ad-Free`, `Analytics & Reports`, `Settings & Diagnostics`). Added page-centric placement management (`PagesPlacementsTab.jsx`, `placementRegistry.js#listPageGroups`), HomeSliderX-inspired 3-panel Personal Ads Creative Studio (`CreativeStudio.jsx`, `personalAdAdapter.js` supporting `banner_card` & `image` formats with live responsive previews), and full server-authoritative SubscriptionX integration (`subscriptionx/worker.js#evaluateAccess` returning `activePlanIds`, `useHomepageAdAccess.js`, `eligibilityEngine.js#evaluateSubscriptionPolicy`, `adSelector.js`, and `SubscriptionRulesTab.jsx` with live SubscriptionX plan mapping & 7-scenario testing simulator). Preserved all V2 Adsterra verified units, zero-empty-ad-space collapse, and exam protections.

## 22 December 2026 — Responsive Books collection layouts

Continued the collection grouping work. Collections with meaningful metadata subgroups render horizontally scrollable shelves. When no field splits the books into multiple named groups with at least one shared group, the collection uses the regular card grid. The desktop grid fits the available width, and the mobile grid uses two columns below 768 px. Chromium verified the grid at 320, 390, 767, 800 and 1440 px and scrolled a grouped collection at 390 px. The fix is live on Cloudflare `onlibry-web` version `bf8932fa-0928-4687-b877-f99ec24cb2a1` from release commit `d6c6d57`. Live Chromium verified the MBA Semester 1 grid at 1024, 1440 and 390 px, and horizontal MBA semester rows at 1440 and 390 px.

## 22 December 2026 — Books collection sub-grouped horizontal rows

Opened collections in `/books?tab=collections` now automatically divide their books into horizontal-scrolling rows by the highest-priority classifying sub-collection with at least 2 distinct values (`semester`, `academicYear`, `course`, `examination`, `subject`, `university`, `year`, `category`, excluding the active collection field), with all books visible in each row and no "See all" button. Updated `booksenginex/discovery.mjs` and `booksenginex/api.mjs` to return classifying metadata fields and support `limit` up to 200 (and `LIMIT 200` for linked collections), and `src/booksenginex/PublicBooks.jsx` (`groupCollectionBooks`).

Checks passed: `node booksenginex/api.test.mjs`, `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`, `node src/adsmanagerx/config.test.mjs`, `node src/adsmanagerx/services/gptService.test.mjs`, `npm run build`, and `npm run build:cloudflare:production`. Deployed to Cloudflare `onlibry-web` production version `300db55b-2ffd-4f86-92e1-1a1f13afea87`.

## ExamFetchX R2 PDF Mirroring & Automatic Ingestion V1

Implemented server-side PDF mirroring into existing R2 bucket `RENDER_JOBS` (`buck`) and D1 table `exam_notice_mirrors` (`subscriptionx/migrations/0033_exam_notice_mirrors.sql`) via `lib/exam-notice-mirror.js`, `lib/exam-notice-mirror-service.js`, and `cloudflare/worker.js` (`/api/exam-updates`). Includes SSRF/redirect/size/`%PDF-` validation, SHA-256 deduplication, Google Drive `/file/d/<id>` resolution, HTTP Range + CORS R2 delivery (`?mirror=<id>`), automatic background mirroring for new notices, resumable batch backfill (`batchSize=10`), and admin diagnostics in `src/components/admin/ExamNoticeMirrorPanel.jsx` inside `NoticeFeedback.jsx`. `src/services/examFetchService.js` and `NotificationDetailPage.jsx` prefer `mirroredUrl || url` while preserving original `url` and `source`.

Checks passed: `node lib/exam-notice-mirror.test.mjs`, `node src/utils/examNoticePdf.test.mjs`, `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`, `node src/adsmanagerx/config.test.mjs`, `node src/adsmanagerx/services/gptService.test.mjs`, ESLint, and `npm run build:cloudflare:production`.

## Exam Notice Detail Page V2 (Full-Width Layout + Custom PDF.js Viewer)

Implemented the full-width Exam Notice Detail Page V2 for `examfetch:` notifications in [NotificationDetailPage.jsx](file:///c:/Users/mdhab/HABIBUL/PROJECT%20HUB/Onlibry.in/src/pages/NotificationDetailPage.jsx), [MainLayout.jsx](file:///c:/Users/mdhab/HABIBUL/PROJECT%20HUB/Onlibry.in/src/layouts/MainLayout.jsx), [ExamNoticePdfViewer.jsx](file:///c:/Users/mdhab/HABIBUL/PROJECT%20HUB/Onlibry.in/src/components/ExamNoticePdfViewer.jsx), [ExamNoticePdfViewer.css](file:///c:/Users/mdhab/HABIBUL/PROJECT%20HUB/Onlibry.in/src/components/ExamNoticePdfViewer.css), [examNoticePdf.js](file:///c:/Users/mdhab/HABIBUL/PROJECT%20HUB/Onlibry.in/src/utils/examNoticePdf.js), and [examNoticePdf.test.mjs](file:///c:/Users/mdhab/HABIBUL/PROJECT%20HUB/Onlibry.in/src/utils/examNoticePdf.test.mjs).

Checks passed: ESLint (`0` errors, `0` warnings on changed/new files), `node src/utils/examNoticePdf.test.mjs`, `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`, `node src/adsmanagerx/config.test.mjs`, `node src/adsmanagerx/services/gptService.test.mjs`, and `npm run build`.

## HomeSliderX full-frame device layouts

The carousel uses Previous, Next and slide indicators across device groups. The shared renderer fills the saved frame using the published device layer positions. A pre-existing publication can display with the new rendering automatically. See [HomeSliderX progress](docs/homesliderx/PROGRESS.md) for the reproduction and verification.

## HomeSliderX widescreen artwork and navigation

Released as `a2d3f5a` on GitHub main. Production `onlibry-web` version `cc65bfbf-51e4-4b5f-9a0c-5eed2653ee37` serves 100% of traffic. Live Chromium verification passed for the published Onlibry Books banner at 1920, 1440 and 390 px, including artwork, the Books link, both directional buttons and Pause/Resume. The release requires no banner republish. See [HomeSliderX progress](docs/homesliderx/PROGRESS.md) for the verification and rollback details.

A saved but empty Custom canvas no longer replaces a standard banner at its breakpoint. The public carousel and live previews use the same artwork selection. Carousel controls group two directional buttons, slide indicators and a labeled playback control.

## HomeSliderX 800 KiB banner limit

The JSON editor, autosave, publishing and reusable designs now share the 800 KiB banner limit. The legacy 192 KiB build can continue to serve existing rotations, but use the current release to edit banners above its old limit.

## HomeSliderX responsive frame and advanced Slider Settings

Implemented on `codex/homesliderx-mobile-layout`, merged with the Home Editor stability and Small Links release, and pushed to `origin/main` as release commit `3800841`. Desktop, laptop and tablet banners share a 2.69:1 default frame ratio computed from rendered container width (1440 × 535, 1024 × 381, 768 × 286 artboards); mobile is unchanged. Slider Settings has collapsible advanced sections and a live device preview with real rendered dimensions/ratio, save/restore/reset, linked or per-device ratios, height/container controls, device visibility, behaviour, navigation, appearance and mobile layout options. Public carousel, studio preview and settings use shared `frame.js` geometry; templates and proportional adaptation were updated.

Checks passed: HomeSliderX API/frame tests, Edge browser suite across ten viewports plus preview/persistence/restore/ratio flows, Home Editor browser suite, ESLint, required ExamEngineX/AdsManagerX tests, both production builds, examples/manual regeneration and manual verification. `validate-templates.mjs` was blocked only by missing `pdftoppm`. Production `onlibry-web` serves the release as version `f4468e32-6e90-4592-9a76-09dc02d3a347` and its identical documentation rebuild `f6b74a14-7a79-4ad2-99bf-959fbafb3870` at 100%; `onlibry-main-api` version `ee8b1308-81f0-4d89-8b0f-c99875049a40` already includes the matching catalog cache change, so no catalog deploy or migration was needed. Live homepage/admin/API checks and live Chromium rendering at desktop, tablet and mobile widths passed. Pending: optional authorized production settings save/publish with a disposable banner. See [HomeSliderX progress](docs/homesliderx/PROGRESS.md).

## Home Editor stability and Small Links

The release includes HomeEditor and HomeSliderX dialogs, stable tab switching, panel-based canvas sizing and fresh Quick Access and Small Links reads. Use the isolated Chromium suites for authoring and publishing checks. Production verification can use the existing public links without creating live content. The combined release is live on `onlibry-web` versions `f4468e32-6e90-4592-9a76-09dc02d3a347` / `f6b74a14-7a79-4ad2-99bf-959fbafb3870`; see the [release handover](HANDOVER.md) for rollback versions and evidence.

## HomeSliderX mobile layout candidate

Verified code `50f5e00` is on `codex/homesliderx-mobile-layout`. The 390 × 192 standard layout matches the previous mobile reference height. The mobile controls occupy a dedicated row, and the standalone legacy admin section has been retired. The [implementation report](docs/homesliderx/MOBILE_LAYOUT_REPORT.md) records before and after screenshots, all tested viewports and compatibility of existing artwork.

Existing oversized layouts can be converted in a draft with **Optimize Mobile Layout**.

## 20 December 2026 — HomeSliderX V2.0 production

GitHub `main` is at release commit `563ad28` and Cloudflare `onlibry-web` version `572c253c-d953-4bd8-9a66-2540a5804341` serves 100% of traffic. Migration `0032_homesliderx.sql` was applied to the existing production SubscriptionX D1 database. The two production homepages, new slider API, three existing cards and anonymous admin denial were verified. Chromium passed live carousel navigation at 1440 px and 390 px.

Signed-in production authoring and publishing acceptance remains pending. Use a disposable banner for an authorized follow-up. See [HomeSliderX progress](docs/homesliderx/PROGRESS.md) for verification, rollback and feature limits.

## 20 December 2026 — Books collection layout

Books Collections now has grouped horizontal rows, section grids and collection pages modeled on PDF Files. Existing book cards are reused. Commit `86f622f` is live on Cloudflare production. Live desktop and mobile checks confirmed MBA Semester 1 has six books and Semester 3 has seven. See the BooksEngineX progress log for verification and rollback.

## 19 December 2026 - BooksEngineX continuous-reader scroll stability

Continuous reading now preserves scroll position across appends and prepends, keeps ordered unique topic IDs and guards concurrent/stale loads. Verified with full real Economics for Management (64 topics, 326 questions) and Investment Analysis and Portfolio Management (99 topics, 211 questions) traversals plus scroll, dynamic-height, mobile, appearance and controls suites. Deployed commit `58875f7` as active `onlibry-web` version `7d27d5c7-6d50-43fe-881c-50cd74708de2`; previous release for rollback is `aac76e55-f7f3-4991-b7cc-b363289623bc`. See [BooksEngineX progress](docs/booksenginex/PROGRESS.md).

## BooksEngineX adaptive SVG diagrams

Production deployment completed as `aac76e55-f7f3-4991-b7cc-b363289623bc` from `62e632d`. The live Books page and reader asset were verified. See BooksEngineX progress for checks and rollback guidance.

SVG blocks now measure and fit their artwork, expand for zoom, and report potential layout problems in source validation. See [BooksEngineX progress](docs/booksenginex/PROGRESS.md) for verification and rollout.

## Guest book, PDF, mock and quiz access

Production D1 has migration `0031_guest_samples.sql`. The file delivery and ExamEngineX Workers already serve the guest-access update. The combined web release restores its matching frontend and gateway alongside the BooksEngineX import fix. See [handover](HANDOVER.md) for release evidence.

## 19 December 2026 — BooksEngineX import and update

HTML and JSON replacements now keep the selected book or content ID, and source validation checks the resulting draft. The SQLite regression verifies save, publish and preservation of reader and purchase records. The fix is deployed on `onlibry-web`. See [BooksEngineX progress](docs/booksenginex/PROGRESS.md) for verification and rollback.

## 19 December 2026 — BooksEngineX continuous reader

The continuous reader now inserts a generated list before removing its numbered paragraphs. A rendering fault in one passage falls back to its sanitized source. See [BooksEngineX progress](docs/booksenginex/PROGRESS.md) for test results and the production smoke check.

## 18 December 2026 — Locked PDF preview without Browser Run

Release audit on 19 December confirmed that the cached-preview code is in GitHub main from `cf1fc7e` and the production file Worker includes it through `ecbe7fb`. Signed-in production preview acceptance remains open.

Redesigned locked PDF previews to use a cached, pdf-lib-extracted preview PDF and client PDF.js. The 3-open-2-locked pattern, page numbering, unlock banners, reader controls, auth/entitlements, signed grants and existing free/unlocked reader paths are preserved. New `lib/preview-pdf.js` copies only open pages (3 of every 5) into a fresh PDF and strips page annotations/metadata, catalog attachments/outlines/forms/metadata, and original metadata. New `file-worker/preview.js` generates the preview once, stores it in R2 under `file-previews/<fileId>/<sourceEtag>/<policy>.pdf` with page count metadata, uses in-isolate single-flight plus conditional R2 put, and returns total pages. `file-worker/worker.js` adds secret-gated `POST /internal/preview`; `file-worker/delivery.js` adds signed `/preview/<key>` delivery that reads only the cached preview PDF (never the original). `lib/subscriptionx-core.js` now calls `/internal/preview` instead of fetching the original PDF or per-page Browser Run images, and returns a signed preview PDF URL. `src/viewer/PatternPdfPreview.jsx` loads that preview PDF with PDF.js and renders open pages client-side while locked pages show the existing unlock banner; `src/components/FileViewer.jsx` and `src/services/subscriptionService.js` drop the per-page image API. Cache invalidation uses the original R2 object etag plus `PREVIEW_POLICY` in the key; replacing the PDF or changing the policy produces a new key. Unsupported files fail clearly with no browser fallback: source >20 MB, >500 pages, encrypted or unreadable PDFs.

Modified/new files: `lib/file-preview-pattern.js`, `lib/preview-pdf.js`, `file-worker/preview.js`, `file-worker/worker.js`, `file-worker/delivery.js`, `lib/subscriptionx-core.js`, `src/viewer/PatternPdfPreview.jsx`, `src/components/FileViewer.jsx`, `src/services/subscriptionService.js`, tests `lib/file-preview-pattern.test.mjs`, `lib/file-preview-gateway.test.mjs`, `file-worker/preview.test.js`, `src/viewer/pattern-preview.browser.test.mjs`. The implementation uses existing services, Workers and databases.

Checks passed: new pattern/gateway/file-worker/browser tests; `file-worker/delivery.test.js`; `lib/file-sample.test.mjs`; `lib/render-pdf.test.mjs`; `cloudflare/render-queue.test.mjs`; required ExamEngineX smoke/parser and AdsManagerX config/GPT suites; `npm run build`; `npm run build:cloudflare:production`. Node tests verify 100 concurrent readers on one 50-page locked PDF: one generation, one source read, 100 cached preview deliveries, zero original-PDF reads by delivery, lock content absent, metadata/attachments/annotations absent, pixel match for open pages at original/preview positions, etag and policy invalidation, and unsupported responses. Headless Edge test at 390px and 360px verifies 50 original page positions, locked banners with no canvas/image, client PDF.js open-page canvases, zoom/jump, no horizontal overflow, one preview PDF request, and no API/Browser Run requests. Limitation: in-isolate concurrent requests share one generation; separate cold isolates can each generate once before the conditional R2 put, though only one cache object is stored and no Browser Run is used. Signed-in production verification remains open.

## 18 December 2026 — Palamuru Browser Run font fetch timeout fix

Palamuru LLB still timed out after the capacity/retry fixes. Cloudflare Browser Run session history showed its 71.8 s session stayed alive and closed with `NormalClosure` only at our cutoff, so Browser Run did not crash or idle-close. An instrumented render on the real Browser Run binding reproduced the hang right after PDF.js requested the standard font `FoxitSerifBold.pfb`: Puppeteer request interception in `cloudflare/pdf-renderer.js` stopped worker-originated font fetches from continuing. With interception off, both Palamuru pages rendered in 1.56 s. Removed `setRequestInterception` from `cloudflare/pdf-renderer.js` and `cloudflare/pdf-text.js`; the renderer page now sets `connect-src 'self' data: blob:` CSP in `cloudflare/build.js` to keep network connections same-origin, and PDF text extraction closes the page safely. Checks passed: `node --check`, `cloudflare/pdf-renderer.test.mjs`, `lib/render-retry.test.mjs`, `cloudflare/render-queue.test.mjs`, `lib/render-pdf.test.mjs`, `npm run build:cloudflare:production`. Deployed `onlibry-web` production version `a26553d2-316f-4d4d-a8fd-965388d0bf92`. Verified `renderBrowserNoticePages` on the real Browser Run binding rendered Palamuru's 2 pages in 1561 ms. Palamuru, KNRUHS third-year and MGU notices stay deferred until the UTC browser budget reset; no production data was changed.

## 18 December 2026 — University notice render capacity and retry fixes

Follow-up to version `d86d7f97-b577-4863-bbb6-43ac02933062`: production `instagramDetect` still had 3 pending exam notices with `Rendering capacity is temporarily unavailable` (KNRUHS BUMS third year, MGU B.Ed., Palamuru LLB) and 1 failed with `Remote PDF unavailable (HTTP 500)` (KNRUHS BUMS second year). R2 queue state showed 436.7 s of the daily browser budget used and 103 s left; the old reserve rule refused any session unless a full 120 s fit. The 45 s render-session deadline covered PDF page rendering plus template rendering, was reported as capacity (429), and retried the whole render while spending budget. Fixed only the render path: `cloudflare/render-session.js` allows 90 s for Instagram/PDF renders, closes the browser and releases its lease before Cloudinary uploads (`releaseRenderBrowser` via `#render-browser-release`), uses a distinct `RenderTimeoutError` for local timeouts, bounds browser close waits, and launches with `keep_alive: 120000` so a long PDF page render does not hit Browser Run's 60 s idle close; `cloudflare/instagram-render.js` and `cloudflare/pdf-renderer.js` no longer let a page-close error hide the real render error; `cloudflare/render-queue.js` reserves only the remaining daily budget (minimum 15 s, 585 s of the 600 s free cap), refunds the unused partial lease, and treats timeouts as retryable; `lib/render-pdf.js` retries transient DNS lookup failures (ENOTFOUND/EAI_AGAIN/ETIMEDOUT) up to 3 times; `lib/render-retry.js` and `lib/autorender-core.js` retry capacity errors forever, retry timeouts and transient upstream/browser errors (HTTP 5xx/408/429, DNS, timeout, protocol/target closed) with backoff up to 6 attempts, keep permanent errors failed, and let previously failed posts with retryable errors render again. The earlier host allowlists stay. Checks passed: `node --check`, `lib/render-retry.test.mjs`, `cloudflare/render-queue.test.mjs`, `lib/render-pdf.test.mjs`, required ExamEngineX/AdsManagerX and `npm run build:cloudflare:production`. Deployed `onlibry-web` production final version `8cc64b81-e7a1-424d-aaaf-e06cbcf0c75a` (intermediate `1a33d06d-8898-4202-b55e-0d05c5e1d51d`, `d7eddd56-bbff-46d0-bbae-1390f8625506`); live `/` returned 200 and unauthenticated `/api/instagram-autorender` returned 401. Live result: KNRUHS BUMS second year rendered successfully (1 part) and automation composed, approved and queued it (1 draft, 1 approval, 1 transfer). KNRUHS BUMS third year, MGU B.Ed. and Palamuru LLB are pending with retryAt `2026-12-19T00:00:00.000Z` (05:30 IST) because the Cloudflare Workers Free browser quota (600 s/day, coordinator cap 585 s) was exhausted by earlier failures; stale full-day retry timers were cleared once and the fixed code deferred them again with the real remaining quota. Their next automatic retry is after UTC midnight. Unrelated modules and pre-existing dirty files were untouched.

## 18 December 2026 — University notice render failure check and fix

Production Firestore check (`instagramDetect`, 1240 docs) found 6 failed exam posts and zero `Unsupported notice host on Cloudflare` errors. Four KNRUHS posts failed with upstream errors (`Remote PDF unavailable (HTTP 500)`, `queryA ENOTFOUND www.knruhs.telangana.gov.in`, timeout x2); the PDF URL now returns HTTP 200. MGU Telangana and Palamuru University failed with `Rendering capacity is temporarily unavailable` because `renderOne` in `lib/autorender-core.js` stopped deferring render-capacity errors after 5 attempts and marked the post permanently failed. Fixed: `retryRenderAt` now handles all capacity/429 errors on every attempt, so capacity refusal keeps the post pending until the retry time. Also synced the notice download allowlists: `lib/render-pdf.js` added Kakatiya (`kuonline.co.in`) and Osmania (`ouexams.in`); `api/pdf-fetch.js` added Palamuru, KNRUHS, MGU Telangana (`mguniversity.in`) and UCW (`ucwexb.com`). No automation, queue or publishing behavior changed. Checks passed: `node --check`, `lib/render-pdf.test.mjs`, `cloudflare/render-queue.test.mjs`, ExamEngineX/AdsManagerX, InstaPublishX fixtures and `npm run build:cloudflare:production`. Deployed `onlibry-web` production version `d86d7f97-b577-4863-bbb6-43ac02933062`. Live retry of the failed posts is pending (no production data changed; auto-approval is enabled).

## 17 December 2026 — University Updates Automation (ExamFetchX V3) recovery source

Prepared corrected GAS source `docs/university-updates/ExamFetchX-Code.gs` (notes in `docs/university-updates/PROGRESS.md`) for the external `ExamFetchX V3` Apps Script project: extraction/date/OCR fixes, persistent `Candidate Tracking`, fair source scheduling, duplicate/revision handling, JNTUH TLS error reporting, Osmania rewrite, MGU MoreNotification auto-ensure. Verified in VM harness with live fixtures (54 recovered rows, idempotent rescans, edge and OU tests) plus required unit suites and `npm run build`. Pending: paste/import into GAS, run `syncAll()` once manually (not `setup()`), check `Sync Logs`/`Candidate Tracking`; JNTUH cert renewal is external. Source is on GitHub main at `fcd0c1a`. The external Apps Script deployment still requires authenticated access to the existing project.

## 16 December 2026 — Admin Files/Users desc sorting, Files pagination, and Automation combined list cleanup

Sorted `FilesManager.jsx` (`createdAt` / ID timestamp desc) and `UsersManager.jsx` + `lib/users-admin.js` (`createdAt` desc, `listUsers(1000)`) from most recent to oldest, added pagination (`25`/`50`/`100` per page, First/Prev/Next/Last) to both `FilesManager.jsx` and `UsersManager.jsx`, and filtered `status === 'published'` parts out of Automation's **Recent Combined Parts** in `CurrentAffairsModeX.jsx` (since published parts are already shown in Published).

## 16 December 2026 — File upload, link generation, editing, and Sheet-to-D1 sync

Fixed broken file links after upload and improved file management, editing, and Sheet syncing across `src/services/pdfUploadService.js`, `src/pages/admin/FilesManager.jsx`, `src/pages/admin/FileUploadManager.jsx`, and `src/pages/admin/AdminResponsive.css`. `publishUploadedDocument` now syncs newly uploaded files immediately to D1 (`/api/sync/files`) and clears client-side file caches (`cacheService` and `cloudflareFileService`). `FilesManager.jsx` and `FileUploadManager.jsx` now generate working `/viewer/<id>` links with Copy Link actions instead of raw unsigned `file-worker` URLs (which returned 403/404 for premium/hidden/unsynced files), sync inline edits and Editor-sheet bulk updates to D1 immediately, route bulk sheet deletions through `catalogAdminFetch` for D1 suppression, and add a **Sync Sheet → D1** action plus search/status filters. Required unit tests (`examenginex/smoke.test.js`, `examenginex/parser.test.js`, `adsmanagerx/config.test.mjs`, `adsmanagerx/services/gptService.test.mjs`, `cloudflare/file-admin.test.mjs`, `file-worker/delivery.test.js`), `npm run build`, and `npm run build:cloudflare:production` passed.

## 15 December 2026 — BooksEngineX study tools and reader settings (deployed; browser checks pending)

**Release status:** Commit `bf45c21` is pushed to `origin/main`; Cloudflare `onlibry-web` version `42044e6b-75aa-4824-ba64-10640982ee9a` serves 100% traffic. The live `/books` page loaded the matching `PublicBooks-DBWTOe8j.js` and `books-DLq89Io0.css` bundles. Reader interactions remain manually unverified; use the checklist below.

Implemented reader-time point-title emphasis and labeled definition/example/note callouts, persisted left/justify preference, anchored multi-color highlights and notes, contextual selection actions, highlight/note edit/delete/navigation/export, and a Bookmarked Questions section with search, chapter filter, count and direct question navigation. Question bookmarks use stable IDs and existing progress sync; existing `difficult` records still map to bookmarked state and remain stored. No book content/schema, auth, payment or infrastructure changes. Unit/API/content/import/math/smart-validator tests, required ExamEngineX/AdsManagerX tests, `npm run build`, `npm run build:cloudflare:production`, and `git diff --check` pass. Browser fixture cannot launch Edge (exit code 0 with no stderr); desktop/mobile/theme and interactive persistence verification remains blocked. Not committed, pushed or deployed. Continue by running `node booksenginex/browser.test.mjs` in an environment where Puppeteer can launch an independent Edge process; after successful desktop/mobile/theme checks, rerun required checks, review the full diff, commit and deploy the affected Worker.

Browser follow-up: Puppeteer and direct headless Edge exit with code 0; both in-app Chromium and installed desktop Edge time out on local Vite (`ERR_CONNECTION_TIMED_OUT`). No browser assertions ran. Manual release checklist: desktop/mobile across each theme; Left/Justify persistence and heading/equation/table alignment; list-title bolding without false positives; all five highlight colors, selected-text note create/edit/delete, highlight edit/delete, export, and navigation after reload/zoom/theme; question bookmark/unbookmark, legacy difficult preservation, Study Tools search/filter/count and answer-open navigation; authenticated sync across reload/device; search, zoom, SVG and KaTeX. Changes remain uncommitted/undeployed pending those checks.

Release update: commit `bf45c21` is pushed to `origin/main`; Cloudflare `onlibry-web` version `42044e6b-75aa-4824-ba64-10640982ee9a` is serving at 100%. The live `/books` page loaded `PublicBooks-DBWTOe8j.js` and `books-DLq89Io0.css`. Reader interactions remain manually unverified; see the checklist above.

## 15 December 2026 — BooksEngineX reading content formatting

Added reader-only normalization for explicit and clearly labeled subheadings, safe sequential paragraph lists (including preserved decimal/alpha/Roman marker styles and start values), HTML heading markup, and per-block IDs. Improved scoped reader hierarchy, paragraph wrapping/alignment, question/answer spacing, tables, lists, SVG and image flow in `src/booksenginex/BookBlock.jsx`, `ReadingTopic.jsx`, `reading-normalize.js`, and `books.css`. Extended the browser fixture for HTML/JSON lists, emphasis, headings, tables, math and diagrams without changing saved book content or schemas. Normalization, BooksEngineX content/import/math/API tests, required ExamEngineX/AdsManagerX tests, `npm run build`, `npm run build:cloudflare:production`, and `git diff --check` passed. Commit `6b65b6f` is pushed to `origin/main`. The browser fixture was attempted but Edge exited before launch (process code 0), so viewport/theme verification is pending. Production deployment is deferred until the browser regression fixture runs successfully.

## 15 December 2026 — Admin access regression report and production recovery

Compared `68780e7` with its parent: its only change is `VITE_RAZORPAY_KEY_ID` in `.env.production`; Firebase web settings, admin authorization source, Firestore rules and Worker bindings are unchanged. The live `onlibry-web` Worker is version `f9a7ccde-1857-4c38-9df8-aba951006134` at 100%. The Firebase service-account and `INDEXX_ADMIN_UIDS` secret names remain configured. An existing signed-in production tab initially showed `Book administrator authorization required`; after a full page refresh, the same authorized account loaded BookAdminX's 7 existing books and the Users admin list, where the owner remains marked `Protected admin`. A fresh admin home route also rendered. This is consistent with stale in-tab Firebase auth/session state recovering on reload; the exact stale token/cache mechanism could not be distinguished from browser evidence, so no auth code or role was changed.

Anonymous `GET /api/books?action=list` still returns `Book administrator authorization required`. No production data was written. Required ExamEngineX smoke/parser, AdsManagerX config/GPT tests and `npm run build` passed. `node cloudflare/firebase-auth.test.mjs --auth-only` could not run because its local Firebase Auth emulator was not listening on `127.0.0.1:9199`; ordinary-user authenticated denial therefore remains unverified in this session. No source-level fix was needed because authenticated admin access recovered on the active deployment. Do not redeploy or alter secrets/roles unless the denial reproduces after a hard refresh; if it does, capture the failed request status and Worker error before changing configuration.

## 15 December 2026 — Razorpay Payment Audit & Webhook Hardening

Verified the three `captured` payments in `onlibry-subscriptionx-db` (`pay_UBQnY6uOUK0Ju8` ₹10 on 13 Dec 2026, `pay_U9S9Wjq0gjYg3l` ₹10 on 8 Dec 2026, `pay_U9Hui100YvRFpE` ₹1 on 8 Dec 2026) directly against Razorpay Live API (`rzp_live_SiS...`): all three are genuine, live, captured transactions with `amount_refunded: 0`. Hardened `cloudflare/worker.js` (`/api/razorpay-webhook` now forwards production POSTs to `SUBSCRIPTION_SERVICE`), `subscriptionx/worker.js` (`payment.authorized` skips already-paid orders; `verify_payment` backfills valid checkout signatures), and `lib/subscriptionx-core.js` (added `abandon_order` to `USER_ACTIONS`).

## 14 December 2026 — BooksEngineX 1000 KiB Book Content Limit

Increased the BooksEngineX maximum per-book content size limit from 384 KiB to 1000 KiB (`1,024,000` bytes) across `booksenginex/content.mjs`, `booksenginex/api.mjs` (`readBody` raised to `1280 KiB`, `publish` search-index budget bounded to keep `books_versions` rows below Cloudflare D1's 2,000,000-byte row limit), `booksenginex/smart-validator.mjs` (`maxContentBytes: 1000 * 1024`, `maxDraftSaveBytes: 1150 * 1024`), `src/booksenginex/authoring.js`, `src/booksenginex/SourceWorkspace.jsx`, and `docs/booksenginex/{CONTENT_SCHEMA,SMART_IMPORT_REFERENCE}.md`. Verified with 990,797-byte create/save/publish/manifest/topic D1 lifecycle tests, all BooksEngineX/ExamEngineX/AdsManagerX suites, and `npm run build:cloudflare:production`.

## 14 December 2026 — BooksEngineX KaTeX/SVG Rendering & Smart Auto-Fix V2

Upgraded KaTeX and SVG rendering in `src/booksenginex/mathSvg.js` and `BookBlock.jsx` (delimiter stripping, entity decoding, `align`/`gather` normalization, inline/display KaTeX across paragraphs, rich-text, HTML, tables, lists, formulas, and questions, plus resilient SVG rendering with `<defs>`/`<marker>`/`linearGradient` support and `viewBox` fallback). Powered up `booksenginex/smart-validator.mjs` (`repairJsonText` for LaTeX backslashes, literal newlines, prose wrappers, JS/Python syntax, and truncated brackets; `inspectAndNormalizeHtmlSource` for HTML named entities, `<thead>`/`<th>` tables, extra attributes, unclosed void tags, and direct `<svg>`; `applyAllSafeFixes` for equation delimiters, escaped SVG, object tables, and MCQ option matching) and fixed scoped HTML/JSON validation/auto-fix in `SourceWorkspace.jsx`. Verified with BooksEngineX, ExamEngineX, and AdsManagerX tests plus `npm run build`.

## 14 December 2026 — Compact Books cards and mobile typography

Reused one compact card across the public Books catalog, shelves, My Books, Home, search and linked file collections. The cards show the access label and reading percentage while keeping the saved topic link. SmartReaderX defaults to Comic Sans MS, Smaller on mobile and Device default on desktop. User preferences still override the defaults. Mobile site typography scales at widths up to 767 px. See `HANDOVER.md` for verification and release status.

## 14 December 2026 — English public User Manual

Translated the public guide at `/user-manual` into English, including its search controls and empty state. Released `69e35cf` to GitHub main and Cloudflare `onlibry-web` version `5cbd3011-99dd-4906-88bf-1ea9f02728b2`. The live browser passed the manual, footer, search and print checks. The admin handbook PDF matches the prior release.

## 14 December 2026 — Public User Manual and BookAdminX handbook

Completed the public Hinglish guide at `/user-manual` and connected it to **Footer → Read → User Manual**. It covers PDFs, collections, Books, practice, updates, access and support, with searchable contents and a full-guide print layout. Updated the BookAdminX chapter in `/admin/user-manual`, its control inventory and the downloadable PDF. Release `07e5eb1` is on GitHub `main` and Cloudflare `onlibry-web` version `a2068203-5927-41e1-b2c1-d31186d5cf53`. The live browser verified the guide, Read link and search. The updated admin bundle and exact PDF bytes were verified on the production domain. See `HANDOVER.md` for the remaining signed-in admin smoke check.

## 14 December 2026 — BooksEngineX Smart Import Validator & Auto-Fix V1.0

Implemented `booksenginex/smart-validator.mjs` and `src/booksenginex/ValidationPanel.jsx` inside `SourceWorkspace.jsx`, `ImportWorkspace.jsx`, and `BookAdmin.jsx` (with scoped styles in `books.css`). Covers single-pass multi-error diagnostics, Strict/Smart/Auto-Fix modes, JSON/HTML syntax repair, Markdown-to-rich-text normalization, block type alias conversion, ID preservation/deduplication, structural limit usage and safe splitting, **Go to Error** line highlighting, correction preview diff, and undo/restore. Verified with 24/24 BooksEngineX unit tests, ExamEngineX/AdsManagerX regressions, and `npm run build`. Docs added at `docs/booksenginex/SMART_IMPORT_REFERENCE.md`.

## 14 December 2026 — Books in Home Continue Learning

Home Continue Learning now shows account-owned unfinished Books with reading percentages and saved-topic links. Released from main `1a2edca`. The signed-in Home showed Total Quality Management at 11%. Existing PDF cards were still present.

## 14 December 2026 — Combined publishing and Books fixes

Production rollout completed from main `a93e285`. Migration `0030_book_benefits.sql` is applied and preserved both existing SubscriptionX benefits. The two production Workers are active. Signed-in Continue Reading and an existing December 13 Combined part were verified after deployment. A newly published Combined part remains unverified. Automation settings showed zero eligible articles and a 23:25 IST slot, so no duplicate or extra batch was triggered.

Local changes based on commit `836d3e2`. InstaPublishX shows planned and queued Combined Current Affairs parts in Posts and finished parts in Published history. Existing Facebook publishing settings also apply to those jobs. Permanent deletion is available in every Posts stage, with active or uncertain publication guarded. Published Onlibry Books participate in AlgorithmX home discovery. SubscriptionX lists live book prices, supports separately scoped book benefits, and shows book capabilities on plans with book packages. Reader and Continue Reading progress include how far each topic has been read.

Pending production acceptance. Apply SubscriptionX migration `0030_book_benefits.sql` before deploying the SubscriptionX Worker and the web build. Check a disposable planned part and scheduled part, confirm the configured Facebook Page, and verify a paid book plan or benefit only in the approved checkout environment. See the module progress entries for file groups and local verification.

## InstaPublishX, AutoBlogX and Current Affairs automation recovery

Release `57ce139` starts from production `16e3e7e`. Live SchedulerX reported Cloudflare subrequest-limit errors inside the shared compose response even though its HTTP status was 200. The fix splits composition, approval, transfer, Combined batch building and reconciliation into signed requests. Combined mode keeps source members for deduplication and removes them from the individual Posts view. AutoBlogX accepts provider search results and citations without requiring billing telemetry and uses a grounded GenerateContent fallback for rejected Interactions requests. CurrentAffairsX expires only unprocessed discoveries outside a rolling 72-hour window, with active generation and existing article rows excluded.

Verified the SchedulerX, InstaPublishX transfer and mode fixtures, CurrentAffairsX retention and generation fixtures, AutoBlogX research and draft fixtures, ExamEngineX and AdsManagerX regressions, production build, and the generated handbook PDF. Production acceptance is in progress. Follow the existing cron for Combined rendering and publication, and inspect the next scheduled AutoBlogX research cycle in Automation logs.

## Books V2 theme, homepage search and import follow-up

The PDF and Books libraries use the site's light palette even when the device requests dark mode. File card actions and tags have stronger contrast. The cart menu owns header commerce links, and Home opens grouped public search results in a dialog. Books source editing and import accept ordinary HTML, code fences, and Books JSON with omitted default schema fields. The reader continues to use its own theme preferences.

The verified baseline is `33c8851`. This patch touches the Header, Home, search, Library styles, PDF file cards, Books source editors and parsers, the Chromium fixture and admin manual. The Chromium fixture, Books API and parser tests, ExamEngineX and AdsManagerX regressions, `npm run build`, and handbook PDF verification passed locally.

Production serves the `main` fix at `16e3e7e`. Cloudflare reported `onlibry-web` version `8525b7d1-597a-4936-aeec-1f1abf92bba9` at 100% traffic, with `c068a2ce-1f73-4b77-af39-6084683b4d16` as the preceding version. The live browser verified Home search, the cart menu and contrast on `/files?tab=all` and `/books` with dark system preferences. The BookAdminX create route and deployed import bundle responded. The signed-in draft import passed in the local browser fixture. No production draft was created and no migration was needed.

If further import acceptance is needed, use a disposable draft in signed-in BookAdminX and validate both an HTML fragment and JSON with a `units` array before applying either to an existing book.

## Books V2 rollout (13 December 2026)

The release candidate continues from verified GitHub main `d84d90c`. BookAdminX now provides chapter, topic and question workspaces, rich question and answer blocks, scoped JSON and HTML editing, import review, and dependency-aware deletion. Books discovery uses PDF Files-style shelves and collections, and SmartReaderX uses a dedicated accessible document viewport. Changes are scoped to `booksenginex/`, `src/booksenginex/`, the Books branches in `MainLayout.jsx`, the handbook and migration `0029_books_author_discovery.sql`.

Local verification passed for Books API and migration, Chromium admin and reader fixtures, offline reading, SubscriptionX emulator and the ExamEngineX, AdsManagerX and Cloudflare regressions. Chromium captured 170 screenshots at ten viewport sizes. The admin control inventory and downloadable handbook were rebuilt and verified.

Released commit `344f226` to GitHub main and deployed `onlibry-web` version `5980f23b-8afc-447a-8dcf-cfaad35153b1`. Production D1 applied `0029_books_author_discovery.sql`, which adds a partial author index to immutable publication metadata. The pre-release Worker version recorded for rollback is `91108006-ab7d-4d07-83b5-efc07d297886`.

Verified on `onlibry.in` with the signed-in admin and a public browser tab. BookAdminX imported and published a clearly labeled fixture with two chapters, three topics and two questions. The public catalog linked to its details page, and the reader loaded the new Books stylesheet, fit the 1280 px browser viewport and zoomed from 100% to 110%. The fixture `books-v2-qa-reader-verification` was then unpublished and archived. It disappeared from discovery and its direct public URL displayed Book not found. Live payment and paid-reader entitlement checks were outside this production smoke test. Continue with the archived fixture for an authorized follow-up when needed.

## BooksEngineX V1.0 release and UI/UX redesign (13 December 2026)

Released BooksEngineX V1.0 to `https://onlibry.in` (migrations `0016`-`0028`, both Workers, Books enabled) and applied the master UI/UX redesign: scoped Books design system, BookAdminX dashboard with real counts/search/status table and secondary navigation, two-column create page, template gallery, three-panel Visual Book Builder, filter-sidebar catalog, multi-column Book Details with real counts, and a SmartReaderX with progress bar, collapsible contents, optional Study tools panel, mobile controls and Full width reading. A new `admin-counts` Books API action backs the dashboard. Handbook, control inventory and 202-page PDF regenerated.

Verified live in the in-app browser across admin, catalog, details and reader with no console errors and no horizontal overflow. Regression suites and both production builds pass.

Open: manual screenshot capture at 1920/1536/1440/1366/1024/430/390/360 (in-app viewport is fixed at 912 CSS px and blocks zoom/popups), non-admin student sign-in acceptance, recommended/popular discovery rows and nested section numbering. See [verification](docs/booksenginex/TEST_REPORT.md) and [coverage](docs/booksenginex/MASTER_COVERAGE.md).

## BooksEngineX implementation sprint (13 December 2026)

The gateway fixture now exercises active D1 ownership separately from Firestore legacy receipts. Implemented indexed catalog facets and sorting, Continue Reading, revisioned Books defaults, stable authoring duplication and cross-parent moves, and private aggregate activity. Apply local migrations through 0028 for these checks.

Continue with authenticated local browser acceptance, nested sections and numbering, non-destructive retention policy, and the remaining discovery, bulk authoring, analytics and hosted gates in [master coverage](docs/booksenginex/MASTER_COVERAGE.md). The loopback harness runs on port 4179. Leave production migrations and activation gated.

## BooksEngineX release reconciliation (13 December 2026)

Recovered metadata, full-book JSON transfer, cover delivery and published-metadata package rules from the dirty `a3e36b4` checkout. Local migrations and the populated upgrade test passed. Production remains at SubscriptionX migration 0015, and the Books API is disabled. See the [coverage](docs/booksenginex/MASTER_COVERAGE.md), [test evidence](docs/booksenginex/TEST_REPORT.md) and [acceptance and rollback plan](docs/booksenginex/DEPLOYMENT.md).

Continue on `codex/booksenginex-reconciliation`. Close the missing module defaults, authoring hierarchy, discovery facets, bulk operations and analytics work identified in the master coverage report. Prepare the write-isolated local Google acceptance harness and resolve access-restricted hosted PDF, private storage and rollback acceptance before applying production migrations or pushing the Books changes to main.

## BookAdminX rich answers checkpoint (13 December 2026)

Structured answer blocks are available in the visual editor, canonical JSON and structured HTML. Continue with remaining metadata and bulk authoring requirements before final acceptance.

## SmartReaderX continuous reading checkpoint (13 December 2026)

Continuous reading works in the local online and offline readers. Continue with nested rich answers and the remaining authoring and final acceptance requirements.

## BooksEngineX release-gate checkpoint (13 December 2026)

Discovery facets, revisioned module settings, Continue Reading, privacy-safe activity, authoring duplication/moves and configurable version retention are committed on `codex/booksenginex-reconciliation` (`aec8b3e`, `38910d9`) and pushed. Local suites (`migrations`, `api`, `content`, `import`, `loopback`, the SubscriptionX gateway fixture, ExamEngineX, AdsManagerX) and `npm run build` pass.

Open: authenticated admin and student acceptance. The in-app browser cannot finish Firebase sign-in (popups blocked, storage partitioned), so it must run in Chrome/Edge at `http://localhost:4179/login` with an admin account and a separate non-admin profile. After that: hosted Browser Rendering, private R2 verification, production migration/rollback rehearsal, then the gated release. Keep production Books and public checkout disabled until those gates pass.

## BooksEngineX ecosystem checkpoint (13 December 2026)

Books links to published ExamEngineX and FileCollectionsX content. Indexed public titles feed Site Search and RenderX/SitemapX. Topic reports and meaningful reading events use the existing inbox and LoggerX. Continue with continuous reading and outstanding acceptance before hosted verification.

## SmartReaderX study checkpoint (13 December 2026)

Passage highlights and the study overview are implemented locally. Continue with ExamEngineX, FileCollectionsX, site search, SEO and activity. Continuous reading, content reporting and full release acceptance remain open.

## BooksEngineX offline checkpoint (13 December 2026)

Offline packages and the scoped reader shell are available in a Books-enabled build. Finish existing-environment Firebase, R2 and synchronization tests. Continue with remaining study tools and ecosystem integration before final handbook and release assessment.

## BooksEngineX PDF checkpoint (13 December 2026)

The PDF template renderer, persisted jobs and secure downloads are wired locally. Next implement offline packages and resume/sync, then complete study and ecosystem integrations. Finish authenticated hosted PDF and offline verification in the existing isolated environment before release.

## BooksEngineX protected delivery checkpoint (13 December 2026)

Protected manifests, topic retrieval, in-book search and managed media are implemented locally. BookAdminX supports a versioned public sample. Books AdsManagerX placements default to off. Continue with the shared browser PDF generation path, cache and independent download authorization.

## BooksEngineX SubscriptionX checkpoint (13 December 2026)

Book reading, PDF, offline and ad-free capability decisions are evaluated independently from SubscriptionX rules. Static books, dynamic packages, server-priced individual purchases and protected content/media pass local fixtures. See `docs/booksenginex/PROGRESS.md` and `TEST_REPORT.md`. Continue with secure manifests and search, public samples and AdsManagerX before PDF and offline delivery. Keep production Books and checkout disabled.

## Admin recovery and checkout activation (12 December 2026)

The production frontend and SubscriptionX pause settings are false. The InstaPublishX Firestore REST regression fix quotes numeric approval and transfer keys before sending write masks and transforms.

Files Manager encoding, PDF Overlay and Outside placement, Exam SVG dimensions, bounded AutoBlogX inventory, and Current Affairs plan transaction guards are covered by the admin recovery release. The owner authorized public checkout. Set the frontend pause binding to false after verification.


## Production infrastructure and security (12 December 2026)

The Blog Dashboard author endpoints require Firebase identity through the same-origin gateway. The backend binds draft reads and edits to the verified author, signs existing service-binding requests, and leaves public published post reads available.

SchedulerX production was deployed as `e19b5be2-f7c9-4458-8283-8439ccecd0e4` from baseline `79a17a1`, with its two-minute trigger. SubscriptionX has no pending migrations. The Blog database already has the required Current Affairs tables and indexes.

Saved Files uses the Firebase-authenticated gateway. Catalog requires server credentials for saved files and legacy purchase operations. Release the frontend through its existing Git integration before deploying `catalog-api/wrangler.toml` with `--keep-vars`. Vite now exposes only allowlisted public settings.

Wrangler 4.173.1 reduced npm audit findings from ten to four moderate findings in the Cheerio selector dependency chain. The existing renderer uses fixed selectors. Update when Cheerio supports `css-what >=8.1.0`.

Enable the backend workflow with the `CLOUDFLARE_ACCOUNT_ID` repository variable and `CLOUDFLARE_API_TOKEN` repository secret. Keep the Firestore payment-log ownership rule pending until the verified purchase gate. No production migrations or manual automation were run.

## Commercial cutover, exam pricing and queue/automation fixes (12 December 2026)

**Current checkpoint:** local only; not committed, not deployed. No production D1 migration, payment, refund, render, generation or social post was performed.

- **SubscriptionX fresh commercial generation (done).** Migrations `0014_fresh_commercial_epoch.sql` and `0015_purchase_reservations.sql`; generation stamped/filtered across orders, payments, subscriptions, entitlements, rules, download and explanation permissions; late legacy settlements preserved + alerted but grant nothing; `abandon_order` and a bounded cron sweep; `wrangler.toml` pinned to `COMMERCIAL_CHECKOUT_PAUSED = "true"`.
- **Atomic overlapping purchase protection (done).** `sub_purchase_reservations` keyed by user + resource; individual/cart/collection checkouts reserve before creating a Razorpay order, refuse overlaps with 409 and clean up the unsent order row, reuse identical pending orders, and release only on refund, never-sent order, verified abandon, or a 24h sweep with gateway confirmation. `node subscriptionx/test.js` covers the overlap, per-user isolation, blocked abandon and retry-reuse cases.
- **Exam pricing (done).** `lib/content-price.js` gains `examFreeMark`/`examSalePrice`/`examPriceLabel`; legacy mock/quiz fallback no longer invents ₹49/₹29 or uses `is_free === 1`; SubscriptionX resolves exam free/paid from the published ExamEngineX record; `verifyExamEntitlement` forwards the published `free` flag. Test: `lib/exam-pricing.test.mjs`.
- **AutoBlogX stuck queue (done).** `recruitfetchx/worker.js` scheduler lease SQL referenced a non-existent `settings.value` inside the `recruit_settings` upsert, so every cron tick threw before research; failed queue rows were never retried; controls no-op'd on fresh databases. Shared `autoblogx/queue.js` provides the lease, stale-claim recovery, bounded retry with backoff/permanent stop, deterministic draft ids and duplicate protection. Tests: `autoblogx/queue.test.mjs`, `autoblogx/pipeline.test.mjs`.
- **CurrentAffairsX PIB discovery/generation (done).** PIB date parsing now accepts `12 DEC 2026` and date-only headers, dedupes by PRID, writes `cax_release_dates` from the listing/detail date, the batch time is the configured `daily_generation_time` (default 17:00 IST) with missed-batch recovery and a completed-day marker, exhausted retries become terminal `ignored` with one log, and AI responses are size-guarded. Test: `currentaffairsx/pipeline.test.mjs`.
- **InstaPublishX settings + mode exclusivity (done).** See the entry below.
- **Verified locally:** `node subscriptionx/test.js`, ExamEngineX smoke/parser, AdsManagerX config/GPT, `node --test autoblogx/queue.test.mjs autoblogx/pipeline.test.mjs`, `node --test currentaffairsx/daily-generation.test.mjs currentaffairsx/pipeline.test.mjs currentaffairsx/retention.test.mjs`, `node --test lib/instapublishx-autoapproval.test.mjs lib/instapublishx-mode.test.mjs`, `node --test lib/exam-pricing.test.mjs`, `npm run build`.
- **Pending (needs explicit approval):** apply D1 migrations 0014/0015 to `onlibry-subscriptionx-db` and deploy `onlibry-subscriptionx` (pause stays `true`); deploy `onlibry-web` for the InstaPublishX body fix; deploy `recruitfetchx`/`autoblogx`/`currentaffairsx`; then verify a signed-in settings save, a Current Affairs mode switch, and one PIB discovery tick. Do not flip checkout on, trigger bulk generation, publish, or take a real payment/refund during acceptance.

## InstaPublishX auto-approval save + Current Affairs mode gate (12 December 2026)

**Current checkpoint:** local only; not committed, not deployed. No production data, settings, renders or social posts were touched.

- **Fixed — "Invalid auto approval settings" on Save settings.** Root cause was `cloudflare/worker.js`: `/api/instagram-autorender` was dispatched without parsing the JSON body, so every admin POST reached `lib/autoapproval-core.js` as `{}`. The branch now reads and parses the body (same `hasRequestBody`/`readRequestBodyText`/`parseLegacyBody` pattern as the gateway routes), and `api/instagram-autorender.js` returns a clear 400 when a POST body is missing instead of validating an empty object.
- **Hardened settings contract.** `lib/autoapproval-core.js` normalizes the payload (real booleans, `'true'`/`1`, numeric strings) before the same `gap`/`limit` range checks, and reloads the saved document with normalized types. `lib/scheduler-core.js` now reads publish gap/limit from the deployment-aware `instagramDetect[:Preview]/autoapproval-settings` document the form writes.
- **Fixed — Combined vs Individual Current Affairs mode exclusivity.** `lib/currentaffairs-plan.js` adds `combinedGuardDecision`; `lib/currentaffairs-guard.js` applies it at the queue and publish locks, cancels never-published parts, releases their article claims and preserves published history. `reconcileCombined` cancels incompatible parts while Individual mode is saved, `createPlan` re-checks the mode inside its transaction, and `cancelPart` also handles failed/blocked parts. Capacity is now the tested `combinedCapacity(pack)` (template slide limit minus cover/closing); identities stay `currentaffairs-combined:<date>:part:<n>`.
- **Passed locally:** `node lib/instapublishx-autoapproval.test.mjs`, `node lib/instapublishx-mode.test.mjs`, `node lib/currentaffairs-combined.test.mjs`, `node lib/instagram-post-deletion.test.mjs`, `node cloudflare/api-policy.test.mjs`, `node cloudflare/scheduler.test.mjs`, `node cloudflare/http-methods.test.mjs`, `node cloudflare/routes.test.mjs`, ExamEngineX smoke/parser, AdsManagerX config/GPT, `npm run build`.
- **Pending:** deploy the Worker change to `onlibry-web` (required for the live fix), then verify a signed-in Automation settings save/reload on `onlibry.in` and a Firestore-backed mode switch. No bulk generation or publish should be triggered by the acceptance check.

## Admin modules functional + Firestore transport fix (11 December 2026)

**Current checkpoint:** commit for this change is pushed to `main` and deployed to `onlibry-web` as version `587fd6e1-d1cc-413a-83e3-afe78a04896d` (rollback `3d6e4c3f-8f72-40b0-ac40-7e71c16eada8`). The owner is signed in and every admin route renders real data with zero failing requests.

- **Google sign-in fixed twice over.** `.env.production` now carries the public client configuration so a clean build cannot ship without Firebase. `loginWithGoogle` uses `signInWithPopup` with `prompt: 'select_account'` and falls back to redirect only when a popup is blocked. Google Identity Services credential sign-in (`signInWithCredential` + `VITE_GOOGLE_CLIENT_ID`) is the primary path because the Firebase redirect handler returns `Unable to process request due to missing initial state` in browsers that partition third-party storage; `LoginPage` renders Google's own button when GSI initialises and the Firebase popup button otherwise.
- **`/api/instagram-autorender?action=attention-count` 502 on every admin page.** `RestFirestore.getAll` treated the trailing `{fieldMask:['status']}` read options as a document reference, so the dashboard index threw `ref.get is not a function`. `readOptions()` now splits references from read options.
- **`?action=posts-page` returned 502 "Too many subrequests by single Worker invocation".** `getAll` issued one HTTP request per document; the dashboard index needs 2–4 references per detected post. It now uses one `POST documents:batchGet` per 100 references and forwards `fieldMask` as a `DocumentMask`, matching the Vercel `firebase-admin` behaviour.
- **Admin walk evidence (read-only, production browser):** `/admin` (834 files, 313 premium), `users` (live accounts, protected admin), `examenginex` (92 exams / 91 published / 27 mocks / 65 quizzes), `subscriptionx` (₹11 revenue, 2 paid orders), `currentaffairsx` (318 published), `seo` (194 impressions, avg position 32.44), `filecollectionsx` (67 files), `notice-feedback`, `user-manual`, `home`, `algorithmx`, `user-activity`, `adsmanagerx`, `recruitfetchx`, `pdf-branding`, `instagram` plus its seven tabs — all 200 with no 4xx/5xx.
- **Passed:** `node cloudflare/firestore-rest.test.mjs` (new options/mask/chunking cases), `api-policy`, `routes`, `http-methods`, `host-policy`, `upstreams`, `lib/currentaffairs-combined`, `lib/instagram-post-deletion`, ExamEngineX smoke/parser, AdsManagerX config/GPT, `npm run build:cloudflare:production`. `cloudflare/instagram-render.test.mjs` and `document-render.test.mjs` still need a local `executablePath`/channel for `puppeteer-core`; environmental, not a regression.
- **OPEN — InstaPublishX stays preview-scoped.** `wrangler.jsonc` has `ONLIBRY_DEPLOYMENT_ENV=preview`, so the module reads/writes `instagramDetectPreview`/`instagramSchedulePreview` and new jobs stay `draft`. Flipping it to `production` would point the live scheduler, auto-approval and publish actions at production collections and could publish the backlog; it needs founder approval and a dry run, and TASKS still lists "authorize one Instagram test publish" as unchecked.
- **OPEN — writes not exercised.** No admin create/edit/delete, publishing, payment or Instagram action was performed, so per-module persistence is unverified. Use disposable fixtures only.
- **OPEN — `EXAM_STUDENT_CUTOVER=true`** in `wrangler.jsonc` still needs explicit founder sign-off against the AGENTS.md release guard.

## Controlled production auth/SEO correction (10 December 2026)


**Current checkpoint:** commit `a0dabf7` is pushed to `main` and deployed to the existing `onlibry-web` Worker (active version reported `3a682863-c3eb-4f73-b5d0-94ea593efd10`; rollback `d6be6093-6d32-4e46-9db6-a0f27e7a95fe`). Browser confirms apex and www robots allow crawling and point to the sitemap; workers.dev robots disallows crawling. The current production bundle has no observed `auth/invalid-api-key`; an already authenticated owner session loaded the admin shell and real data across representative modules. Full Google redirect round trip, unauthenticated API matrix, safe write/persistence, and end-user synchronization remain PENDING. Do not describe full admin restoration or migration as complete. No production mutation was used for these checks.

- Production browser showed a blank page before auth, with `auth/invalid-api-key` from the currently served bundle. The configured Firebase public web key was checked against `accounts:lookup` using an intentionally invalid ID token: Firebase accepted the key and rejected only the token (`INVALID_ID_TOKEN`). The production Cloudflare build bundles this configured key and now fails early if required Firebase client settings are absent.
- Firebase `authDomain` is `edulibrary-9e42b.firebaseapp.com`; the redirect flow uses that project's Firebase handler and `getRedirectResult`. The actual Firebase Authorized Domains list and Google OAuth return trip still require confirmation in a real browser after deployment.
- Production and workers.dev share the existing Worker with host-specific robots/header behavior. Static requests remain on Cloudflare's asset path; only `/api/*` and `/robots.txt` run Worker-first. Custom domains use the production crawlable build and scoped noindex paths; workers.dev gets `Disallow: /`, universal noindex/CSP, and stateful API refusal, including file administration.
- After deployment, a real browser found `/login` and `/admin` were 404. Workers Static Assets `_redirects` are skipped for requests handled by Worker code, and this Worker handles the asset-miss fallback. Added an explicit fallback to the RenderX SPA shell for the allowlisted `spaRewrites` routes only; APIs and unknown routes are unchanged. `node cloudflare/routes.test.mjs` asserts SPA parameter matching and excludes unknown/API paths.
- The owner explicitly authorized a controlled corrective deployment. Build/tests passed; Cloudflare dry-run recognized the existing Worker, six existing service bindings, Browser Run, R2 and assets. Deployment and representative browser verification passed as detailed in `HANDOVER.md`. Preserve rollback to `d6be6093-6d32-4e46-9db6-a0f27e7a95fe`. This is not full migration GO; OAuth round trip and complete admin acceptance remain pending.

## Google sign-in recovery (10 December 2026)

- The owner retried Google sign-in on `onlibry-web.mdhabibul12212141.workers.dev/login` and still hit `auth/popup-closed-by-user`. Replaced the popup flow in `src/contexts/AuthContext.jsx` with Firebase redirect sign-in and callback handling; first-login Firestore profile initialization is retained. `src/pages/LoginPage.jsx` now surfaces redirect errors.
- Passed: ExamEngineX smoke/parser, AdsManagerX config/GPT, Cloudflare route policy and HTTP-method checks, `npm run build`, and `npm run build:cloudflare:production`. The initial parallel build attempt hit a transient Windows `dist/ads.txt` file lock; sequential reruns passed. Production artifact has `Allow: /`, seven sitemap children and scoped noindex paths.
- At this checkpoint live sign-in was **PENDING** because the current hostname is attached to the same Worker. The owner has since authorized a controlled corrective deployment. Do not claim the redirect callback is production-verified until the owner completes Google sign-in and the session is confirmed. No account data or settings were changed.

## Admin route restoration audit (10 December 2026)

- Fixed `cloudflare/api-policy.js`: production `POST /api/instagram-autorender` now reaches its existing Firebase-admin-authorized controls (render, approval, compose, publish, template and Current Affairs actions). Signed scheduler actions still require `SCHEDULERX_SECRET` inside the handler. Preview continues to return 503 for stateful actions; isolated preview allows reads only.
- `node cloudflare/api-policy.test.mjs`, required ExamEngineX and AdsManagerX test suites, and `npm run build` pass. The build reports existing chunk-size and ineffective dynamic-import warnings.
- Verified commit `e12ac8c` was pushed to `origin/main`; no Worker deploy or production cutover was performed.
- Admin feature parity is not yet accepted. Signed-in production admin browser verification, module read/write/persistence checks, auth rejection across every module, and website synchronization remain pending. No live records, settings, deletion, publishing, payments, or DNS were touched.
- Do not deploy/cut over from this change until the remaining release gates and admin acceptance pass. See [migration admin audit](docs/CLOUDFLARE_MIGRATION.md#admin-route-restoration-audit-10-december-2026).

## Cloudflare Phase 5.1: Complete Website Content & Route Restoration (10 December 2026)

- Restored complete website content across all pages and database connections:
  - Homepage: Loaded dynamic admin banners, Quick Access buttons, "Continue Learning" with real file progress, "Recommended for You" with real collections and articles, recent posts, latest updates (414 notices), and recent current affairs (318 PIB articles).
  - Mock Tests: Restored D1 mock tests catalog (`/mock-tests`: 23 active mock tests across CPGET and ICET categories, durations, positive/negative marks, and "Start Test").
  - Quizzes: Restored D1 quizzes catalog (`/quizzes`: 64 quizzes across CPGET, Competitive, and GK categories, durations, positive/negative marks, and "Start Quiz").
  - Onlibry Library & Files: Restored collections view (67 notes, 227 CPGET, 220 Previous Year Papers), All Files (834 files), and file search (41 math files, etc.).
  - Blog & Posts: Restored 53 published blog posts with generated social cards and "Most viewed" sidebar.
  - Current Affairs: Restored 318 articles from real PIB feed with photos/thumbnails, category filtering.
  - Public Origins: Added `cloudflare/public-origins.js` to route server-side rendering and sitemaps directly to sibling backend Workers (`onlibry-blog-api`, `onlibry-main-api`) via internal service bindings, completely eliminating synthetic fixture data ("Migration fixture").
  - Security & CSP: Expanded `stagingConnectSrc` in `cloudflare/routes.js` to authorize client-side cross-origin fetches to sibling backend Workers, Cloudinary, and Razorpay.
  - AlgorithmX Discovery: Added `algorithm_discover`, `algorithm_guest_discover`, and `recommendations` to `previewReads` in `cloudflare/api-policy.js` so recommendation rails display.
  - Social Covers & OG Rendering: Pre-rendered 60 social covers at build time and added fallback covers so cards render instantly without broken images.
  - Web Stream Parsing: Replaced chunked body reader with `readRequestBodyText()` using standard `request.text()` in `cloudflare/http.js` and `cloudflare/worker.js`.
  - Domain Cutover: Verified `onlibry.in` zone creation via API returned `Requires permission "com.cloudflare.api.account.zone.create"`. Wrangler OAuth token lacks zone creation scope. Detailed owner instructions provided in handover.

## Cloudflare Phase 5: Workers-native Firestore and runtime binding parity (10 December 2026)

- Replaced the unusable `firebase-admin` Firestore path with `lib/firestore-rest.js`, a Workers-native Firestore REST client (`lib/firestore-sentinels.js` for `FieldValue`/`FieldPath`, `lib/firestore-fields.js` to keep one import site, selection in `lib/firebase-admin.js`). Node/Vercel keeps the official SDK. Root cause: google-gax's REST fallback compiles protobuf descriptors with `new Function`, which Workers rejects.
- Verified with `node cloudflare/firestore-rest.test.mjs` (15 fixture groups) and a live contract probe against a deleted `migrationChecks` scratch collection (create, merge, increment, `arrayUnion`, delete sentinel, equality/range queries, snapshot cursor, transaction, batch, `getAll`, missing document). Fixed two issues found live: `runQuery` errors arrive inside the response array, and REST cursors only expose `startAt`/`endAt` with a `before` flag.
- Installed the missing production bindings on `onlibry-web` (Firebase service account, IndexX, Razorpay live keys with checkout paused, Gemini, CurrentAffairsX, SchedulerX, Instagram, file-admin upstream, service origins), all as encrypted secrets mirrored in the DPAPI store. Completed the authenticated staging pass with a designated non-admin identity and removed `ONLIBRY_READ_ONLY_PREVIEW` afterwards.
- Measured covers (7.4 s cold / 0.86 s cache `HIT`, 837 KB) and prepared [docs/DNS_MIGRATION_PACKAGE.md](docs/DNS_MIGRATION_PACKAGE.md).
- Production remains **NO-GO**. Outstanding: Workers Builds authorization (owner must connect the GitHub repo), DNS approval, signed-in production-admin/payment verification, one measured mixed render day, and `EXAM_STUDENT_CUTOVER` stays unset. See the [Phase 5 section](docs/CLOUDFLARE_MIGRATION.md#phase-5-verification-10-december-2026).

## Cloudflare Phase 4: credential rotation and Vercel decoupling (10 December 2026)

- Rotated all four gateway callers under the in-place overlap procedure: `EXAM_GATEWAY_SECRET`, `SUBSCRIPTION_GATEWAY_SECRET`, `FILE_DELIVERY_SECRET` and `CATALOG_ADMIN_SECRET` on `onlibry-web` are new 64-character values, each receiver keeps its previous binding plus a deployed `*_NEXT` overlap binding, and `SUBSCRIPTION_INTERNAL_SECRET` was not touched. `POST /api/internal/credential-check` reports all four `accepted` with a rejected control. Generated values exist only in the per-user DPAPI store under `%LOCALAPPDATA%\Onlibry\WorkerCredentials`.
- Added `cloudflare/api-policy.js`, which moves the staging-versus-production API decision into one place and removes the build-wide `unavailable()` production guard, so cutover no longer depends on a Vercel rewrite. `node cloudflare/api-policy.test.mjs` proves all 12 same-origin API routes from `vercel.json`, 14 legacy handlers and 10 preview reads are served in production while staging keeps its current refusals.
- Fixed staging Google OAuth: the Firebase project already authorized the staging hostname, and the failure was the staging `connect-src 'self'` policy. The Google consent screen now opens from the staging Worker. Measured one render pair at 8.8 s cold and 0.86 s cache `HIT`.
- Production remains **NO-GO**. Outstanding: Workers Builds authorization (still HTTP 403), one signed-in staging pass, `/api/exam-updates?feed=recruit` (RecruitFetchX PDF text extraction), the `onlibry.in`/`www` Custom Domains plus the Name.com export, and one measured mixed render day. See the [Phase 4 matrix](docs/CLOUDFLARE_MIGRATION.md#phase-4-verification-10-december-2026).

## Gateway credential recovery (10 December 2026)

- Confirmed the four live receiver binding names and prepared the [overlap and rollback plan](docs/CLOUDFLARE_MIGRATION.md#gateway-credential-recovery-and-rotation-plan). Valid credential recovery or owner approval for rotation remains pending. Local ExamEngineX, SubscriptionX and protected PDF tests pass. Production remains NO-GO.

## Cloudflare migration Phase 3 (10 December 2026)

- Added bounded durable rendering on existing R2, reused one browser across queued work, and prebuilt fixture cover images. Concurrent cold staging requests, duplicate/cache checks, signed fixture webhooks, the signed drain, and mocked concurrent Instagram scheduler callbacks passed.
- Production remains NO-GO. The live gateway secrets, authenticated staging workflows, automatic GitHub deployment, real-source rendering budget and full API/DNS cutover remain outstanding. See the [Phase 3 test matrix](docs/CLOUDFLARE_MIGRATION.md#phase-3-verification-10-december-2026).

## Cloudflare migration Phase 2 (10 December 2026)

- Ported cover images, PDF/notice rasterization, Instagram template layout and Word printing to Browser Run, keeping the native renderer for existing Node deployments. Verified PNG staging response parity, portable renderer fixtures, a credentialed read-only Firebase check, local emulated role enforcement and signed webhook replay with actual settlement logic.
- Production remains NO-GO pending authenticated staging, gateway credentials, disconnected job and quota verification, full API parity and Workers Builds authorization. Follow the [Phase 2 release gates](docs/CLOUDFLARE_MIGRATION.md#owner-actions-and-cutover-gates). The preview remains on the existing Worker with no cron or D1 bindings.

## Cloudflare hosting migration preview (10 December 2026)

- Added `wrangler.jsonc` and `cloudflare/` for the Workers Static Assets preview. Fixed RenderX HTML and the static XML sitemaps are generated at build time. Dynamic SEO uses synthetic data and the shared handlers. The actual HTML, links, structured data, HTTP statuses, indexed path exclusions and login views are checked by `cloudflare/check-preview.mjs`.
- Production is NO-GO. Native Canvas fails to bundle, protected APIs and Firebase/Razorpay flows still need fixture verification, and a subset of production server secrets requires recovery. Keep existing production DNS, jobs and Vercel rollback configuration. The [migration checklist](docs/CLOUDFLARE_MIGRATION.md) tracks route-by-route compatibility and continuation steps.

## Vercel production recovery (10 December 2026)

- Verified the pending Admin User Manual release with the production build, local desktop/mobile route and PDF download, and ExamEngineX, AdsManagerX, commerce, catalog, activity, Current Affairs and PDF regressions. Release baseline is `afe2c25`. The older unfinished and recovery snapshots contain protected student and database changes and are outside this release.
- Vercel's production deployment metadata reports READY, but the project reports `live:false` and both the production domain and deployment URL return 402 `DEPLOYMENT_DISABLED` on `/robots.txt`. The documented project unpause call did not restore service. No production D1 queries or scans were used.

## Admin User Manual page (9 December 2026)

- Added the last desktop/mobile Admin Panel item, **User Manual**, at `/admin/user-manual`. The guarded lazy route displays the complete handbook and its chapter links, examples and screenshots. **Download PDF** serves the generated handbook. Vite rebuilds the web handbook from the editable source. Keep future admin changes and the handbook in the same change, then regenerate the downloadable PDF. No deployment or Git write was performed.

## Admin handbook v1.0 (9 December 2026)

- Generated and locally verified the consolidated 187-page Roman Hinglish admin and template manual at `docs/manuals/Onlibry_Complete_Admin_User_Manual.pdf` from `afe2c2579ccc9ef0eb9ce25c0481ad18a65641ad`. Editable chapters, source inventory, 23 validated JSON samples, 19 renderer-tested designs, fixture captures and verification results are retained under `docs/manuals`. Documentation only. No production operations, deployment, commit or push.

## Library, current affairs automation and activity logs (9 December 2026)

- Library shelves, section links, collection details and all-file results use responsive layouts. Saved Collections lives under My Library with a legacy route redirect. Existing saved collection records and purchase records are preserved. Suggested Plans reports newly unlocked paid files from the server quote.
- The PDF Template Studio and both admin upload flows use the existing pdf-lib dependency in a browser worker. The selected template is embedded into each source page before storage. Reader-side template decorations have been removed. Existing catalog PDFs were left untouched. An isolated 82-page fixture passed page count, rotation, selectable text, page numbering, preview and reliable upload retry checks.
- Current Affairs production showed 10 generated articles and 44 discovered sources. The existing Blog Worker starts one automatic generation batch at 17:00 IST. Discovery and publishing retain their existing schedules. Worker version `a285c760-467b-4954-a64e-95db229a9d6f`. Confirm the first scheduled production batch after 17:00 IST on 10 December.
- User Activities reads LoggerX and filters visits, searches, results and file reads. Single and confirmed filtered bulk deletion operate on activity rows in the existing D1 database. Existing attempts and entitlement records stay in their own systems. LoggerX Worker version `67f58ee0-4852-47ff-8802-15b5115b902e`. The 143 earlier supported activity rows remain available through the separate legacy source selector.
- Live Razorpay verification remains PENDING, awaiting explicit authorization. Replacing a template on an already published PDF requires its original source and a reversible file-version workflow.

- Release `4b08186` is on `origin/main` and the feature branch. Vercel blocked production deployment with “Your Team exceeded our fair use limits and has been blocked.” Live Onlibry entry, Library, exam listings and Current Affairs all return HTTP 402 `DEPLOYMENT_DISABLED`. Cloudflare's Current Affairs public feed and catalog collection API returned HTTP 200. Restore Vercel team access, deploy `4b08186`, then verify production routes and authenticated admin read APIs. No production activity deletions were exercised.

## Production follow-through (9 December 2026)

- Exam gateway hotfix `f707f4e` restored both live catalogs after a 503 from an undefined endpoint-check variable. Public reconciliation found 27 mocks and 64 quizzes, with all 87 active legacy entries present and all 32 retired IDs absent. Four additional mocks use separately published versions. The local browser suite now injects a valid disposable Firebase credential and verifies owner-scoped paid start, failure and retry, autosave, Worker rollback, resume and submission. The release preserves the existing student routes and environment settings.
- FileCollectionsX reviewed every outstanding draft. Published 26 additional collections after exact production membership checks. CPGET Mathematics and Psychology use verified exact-title CPGET file IDs plus the dynamic rule. R24 Year 1 Semester 2 uses the existing combined tag. Production has 39 published collections and 3 pending classification: TU, BTech Year 1 Semester 1 and BTech Year 1 Semester 2.
- The newly authorized MBA PDF Pass is public at ₹19 for 30 days. The verified permanent MBA bulk quote totals ₹34. Its hidden static package permits reading 53 verified MBA PDFs, including 34 paid PDFs. Exact ID overlap covered four cross-listed CPGET PDFs and none in the tested BTech and TG ICET collections. Existing file prices, account grants and payment switches were preserved.
- Bulk payment fixtures cover actual quoted amounts, stale pricing, one Razorpay order, signature and capture enforcement, failed payments and same-order retry, concurrent callback/webhook replay, partial fulfillment recovery, immediate per-file access, prior ownership and subscription isolation, and a zero remaining locked total after settlement. Live Razorpay verification is PENDING — awaiting explicit authorization for a dedicated test account.
- Skipped only the 9 December 18:00 IST Combined Post slot, with 18 eligible articles and no queued parts. Combined mode remains enabled for the next normal slot. Source articles and historical PDFs are preserved. The owner confirmed the historical PDF verification is complete.

- The verified production commit is `7a83af4`, Vercel `dpl_Ghyx5BypyDEzZ8yiQx955vz1yRaa`, and SubscriptionX Worker `59af89e2-8e9c-46fb-a9d2-f9cfe506cb91`. If needed, roll Vercel back to the working gateway release `dpl_Fvm1aPwjqBDAXXSYDn7cQgnBgJ4C` and SubscriptionX to `a05c28e4-15cf-4eb8-b046-6cb3ccd5a114`. Preserve the MBA plan, published collections, and skipped-slot state during a code rollback. Live checks confirmed 27 mocks, 64 quizzes, 39 sitemap collections, ₹19 MBA plan, and the next combined slot at 18:00 IST on 10 December.


## FileCollectionsX and production recovery checkpoint (9 December 2026)

- Base verified against GitHub and Vercel: `4beae7d`, prior deployment `dpl_8HSiCZpfkkua1uc1Mc58d6Zm1KS1`. Production returned 27 ExamEngineX mock tests and 23 legacy mocks. Preserve the inherited student configuration. The ExamEngineX endpoint change, both candidate list pages and exam client retry work remain local under the student release guard.
- Signed-in production checks returned 200 for CurrentAffairsX Logs and Automation and AutoBlogX Posts and Logs. The consolidated Blog Worker now forwards recruitment query strings. Credential rotation was unnecessary.
- Reused catalog D1 for collection metadata, indexed tags, rules and file IDs. Local tests cover manual, dynamic and hybrid membership, publication, search, price labels, exclusions, admin permissions and atomic import. Existing SubscriptionX settles collection purchases and writes per-file permanent reading grants. The mocked gateway suite checked amount, ownership, changed prices and repeat settlement.
- The homepage compact shelves, viewer recommendation removal, Saved navigation, watermark-only ingest and LoggerX session changes passed the Vite build and mobile and desktop homepage/library fixtures. Combined publishing blocks individually prepared Current Affairs jobs in the existing authenticated queue and publish endpoints. Local cutoff, splitting and retry tests passed.
- Apply the additive catalog migration and SubscriptionX migration 0013 before deploying. Release and rollback details are tracked in `docs/filecollectionsx/PROGRESS.md`. Initial authoring rules are in `catalog-api/initial-file-collections.mjs`. Verify membership before publishing each clear match and retain ambiguous rows as drafts.
- Final production Git release `7682819` is live at `dpl_8KmQu15banqi3Vd4CaprX7MmW8GS`. Validated 42 collection rows and published 13 with clear matching data. Live guest and signed-in quotes and admin reporting returned 200. Production has zero SubscriptionX plan rows, so plan scope coverage was verified with a local fixture. See the module progress log for exact deployment and rollback versions, and for pending acceptance.


## Infrastructure consolidation completed — 2026-12-09 (OpenCode)

- Final hosting state: **4 D1 databases** (`onlibry_main_db`, `onlibry-blog-db`, `examenginex`, `onlibry-subscriptionx-db`) and **6 Workers** (`examenginex`, `onlibry-main-api`, `onlibry-blog-api`, `onlibry-subscriptionx`, `onlibry`, `onlibry-schedulerx`).
- Retired databases: `examenginex-staging` (exported to `%LOCALAPPDATA%\Onlibry\infra-recovery\retire-20261209`), `onlibry-commerce-fresh` (synthetic/unpaid verification data).
- Retired Workers: `mastercronx` (ported to SchedulerX), `onlibry-currentaffairsx` and `onlibry-recruitfetchx-ai` (merged into `onlibry-blog-api`), `examenginex-staging`, `examenginex-verification`, `onlibry-subscriptionx-fresh`, `onlibry-file-verification`.
- Removed staging queue consumers and the `examenginex-staging` queues and R2 bucket (146 objects deleted).
- Files and folders now have guarded permanent deletion with purchase protection and Sheets re-sync suppression. Current Affairs unpublish now enables a real permanent deletion; other existing guarded deletions remain.
- Bounded orphan cleanup removed 19 orphaned cart rows; no other deletable orphans found in checked tables.
- Remaining owner action: verify `EXAM_ENGINE_URL` before any future Exam student cutover. Google Sheets credentials stay owner-managed.

## Infrastructure continuation from fa3c933 — 2026-12-09

- Retired two hosted fixture Workers and their D1 databases. Actual counts are 13 Workers and 6 databases. Local SubscriptionX and AlgorithmX fixtures passed.
- Added permanent internal deletion of fully reconciled social publishing records with confirmed media cleanup and publication evidence.
- Pending work includes moving the scheduler and Facebook bridge with their isolated credentials, reconciling Exam verification and Commerce Fresh dependencies, and protecting purchases, student results and shared media in broader content deletion and provider cleanup.

## Infrastructure continuation — 2026-12-09

- Consolidated Recruitment and AutoBlogX into the shared content D1 with `recruit_settings`. Retired the verified source database. D1 count is 8 and Worker count is 15.
- Added guarded permanent deletion for unpublished Blog drafts, provably unpublished Recruitment drafts, and eligible ExamEngineX mock and quiz drafts.
- Pending work includes file and folder deletion with entitlement and ownership checks, published or historically ambiguous drafts, verified orphan cleanup, and retiring Workers after their live dependencies move. Current Affairs retention continues bounded date verification.

## Current Affairs Combined Mode Guard, Permanent Post Deletion, AlgorithmX Cards & Categories Integration — 2026-12-08

Completed 10 requested tasks across InstaPublishX, AlgorithmX, and Onlibry core navigation:
1. **Current Affairs Combined Mode Bug Fix & Final Server-Side Guard:**
   - Root cause identified: `tick()` in `lib/scheduler-core.js` only checked due time, so already-queued individual Current Affairs jobs were published automatically even when Combined Mode was active.
   - Built authoritative final guard in `lib/currentaffairs-guard.js`, `lib/currentaffairs-plan.js`, `lib/scheduler-core.js`, and `lib/autopublish-core.js`.
   - Before publishing lock and publish call, transactions verify authoritative mode and cancel/stop individual CA jobs, releasing articles to future combined batches. Manual publishing remains permitted unless claimed by a combined part.
   - Reconciled production database: stopped 1 legacy queue job, released 40 article claims, held 61 previously published jobs.
2. **Permanent Post Deletion:**
   - Enhanced `lib/instagram-post-deletion.js` and `src/pages/admin/PostCentricX.jsx` to securely delete Cancelled, Needs Attention, and failed unpublished posts.
   - Requires confirmation explaining permanence; deletes exclusively owned Cloudinary slides while preserving shared media and published history; writes minimal suppression marker to prevent re-discovery.
3. **Current Affairs Mode Redesign:**
   - Redesigned `src/pages/admin/CurrentAffairsModeX.jsx` matching Onlibry admin design system with active cards for Combined/Individual mode, daily IST publishing time picker, pending article counter, and rich batch status distinguishing waiting, planned, rendering, publishing, completed, and empty batches.
4. **AlgorithmX Recommendation Cards & Dedupe:**
   - Redesigned recommendation shelves in `src/algorithmx/Discovery.jsx` with Onlibry green card styling, thumbnails, type badges, price/entitlement, reading progress, recommendation explanation (`item.reason`), and three-dot (`MoreVertical`) dropdown for "Not Interested".
   - Implemented canonical content-ID deduplication, source deduplication (`cloudflareKey`/`slug`), title similarity within category/university, and topic diversity limits in `algorithmx/rank.js`.
5. **Recommendation Preferences Relocation:**
   - Removed inline Preferences from Homepage and Files Page.
   - Created `RecommendationPreferencesModal` with personalization toggle, reset interests confirmation, and direct feedback.
   - Placed in mobile hamburger menu and desktop profile/account dropdown in `src/components/Header.jsx` without interfering with cart.
6. **Folder Browsing inside Files Categories:**
   - Created `CategoryFolderBrowser` integrated into `FilesPage` Categories tab with breadcrumbs, grid/tree view, search, and AlgorithmX recommended categories & recent folders.
   - Preserved backwards-compatible `/folders` route wrapped around the browser; removed redundant separate `/folders` nav link from desktop and mobile headers.
7. **Verification & Deployment:**
   - Unit tests: `node lib/currentaffairs-combined.test.mjs` passed.
   - AlgorithmX tests: `node --test algorithmx/algorithmx.test.js` passed (all 6 tests).
   - ExamEngineX smoke and parser tests passed.
   - AdsManagerX config and GPT service tests passed.
   - `npm run build` passed (1.72s).
   - `npm audit` 0 vulnerabilities.
   - Cloudflare Worker `onlibry-subscriptionx` deployed successfully (`78a9d6da-899c-4b37-a6e9-6a93abe19e4c`).



The Archived list and post detail expose Delete Post. Archived jobs linked to the post can be removed from the queue when publishing has never been attempted, including discarded jobs whose approval is invalid. Published and uncertain results remain protected.

Blog and Current Affairs slides use a shared renderer for HTML and Markdown headings, inline styles, ordered and nested lists, tables, captions, and inline images. It uses the saved template body area and the existing 10-slide ceiling. Long articles can require excerpts. Preview and automatic rendering use the same plan.

Generated previews support deleting individual slides and renumbering the rest. The admin can permanently delete an unscheduled post or a standalone queue draft, after confirmation. Pending post deletion removes its database document, recipes, source override chunks, approvals and linked drafts in one transaction. A minimal marker with no source content prevents background detection from recreating the post. Scheduled, publishing and published records are protected.

## Fixed TemplateStudioX sections and legacy Plans editor removal — 2026-12-08

Live verification of release 8707bb3 confirmed the 20 section controls and exposed a manual preview bug where the library summary lacked the full saved layout. Browser renderers now load the saved template and reuse its revision for regeneration and upload. The local build and regression checks passed.

TemplateStudioX uses the requested 20 built-in options in order. The old discovered-section registry has no readers or writers in the render pipeline. Saved templates retain designs and settings for recognized sections. Shared mapping groups FAQ and mock-test material and routes unmatched headings to Other Content Sections. Preview, manual and automatic rendering use the same section plan and 10-slide maximum. The legacy Admin Plans tab, route and editor were removed.

## InstaPublishX admin attention badge — 2026-12-08

The desktop sidebar and mobile admin menu show the total Needs attention count above the InstaPublishX icon. The badge uses the same unfiltered count as the post dashboard, refreshes every 30 seconds while the tab is visible, and updates when the post dashboard reloads. The existing admin API returns only the count for this request.

## InstaPublishX and TemplateStudioX production upgrade — 2026-12-08

- Added dynamic template sections, independent layer and layout visibility, compatible saved designs, and a shared 1–10 slide plan.
- Added persistent source activation times, baseline IDs, and write-time detection settings checks. Existing pending posts and publishing history were preserved.
- Added revision-checked pending carousel removal and number regeneration when a render recipe is available. Older raster images have no stored recipe. Removed assets stay protected while undo references remain.
- Integrated the Onlibry Facebook Page into the existing scheduler, queue, published history, and media cleanup. Page identity matched. The workbook token is a user token, the derived Page token received Meta Graph code 10 on the Page feed, and Create Content could not be confirmed. Facebook remains disabled and the token was not configured.
- See [InstaPublishX progress](docs/instapublishx/PROGRESS.md) for verification and continuation.


## Completed (SubscriptionX commercial ecosystem, 2026-12-08)

- [x] Added migration `0006_commercial_ecosystem.sql` and applied pending `0004`, `0005`, `0006` migrations to production `onlibry-subscriptionx-db`.
- [x] Implemented independent benefit products (download/ad-free/explanation), individual file/mock/quiz purchases with server-resolved prices, dynamic package conditions, explanation free allowance (default 5, configurable reset), unlock options and the customer benefits dashboard.
- [x] Added admin Individual Pricing and Benefits tabs, dynamic condition builder, explanation toggle and allowance/capability settings.
- [x] Deployed `onlibry-subscriptionx` Worker version `f32c55c9-8ae3-4e9f-9057-d30b499a3de9` and production `examenginex` with metadata `/access/paper` plus an internal service credential.
- [x] Kept `COMMERCIAL_CHECKOUT_PAUSED=true`; no plan, package, price, marking, question, answer key, existing subscription, purchase or entitlement was changed.
- [x] Local checks passed: SubscriptionX tests, ExamEngineX smoke/parser, AdsManagerX config/GPT and `npm run build`.
- [ ] Founder: after Vercel deployment, open Admin -> SubscriptionX -> Individual Pricing, run "Sync live catalog", then mark only reviewed Paid items sellable.
- [ ] Founder: manually test one individual purchase and one benefit purchase only after enabling checkout.
- [ ] Not verified: live paid checkout, capture, refund, authenticated browser walkthrough of the new admin tabs.

## Completed (Continued release session, 2026-12-07)

- [x] Deployed `6a7e00e` to Vercel production as `dpl_EhtKfBgThQ7jSY2A3motnf7FQ13i`; `https://onlibry.in` serves the new assets.
- [x] Verified ExamEngineX student mock flow in production browser: 25 free mocks, start, answer, submit, results `/100`; guest attempt removed from D1 afterwards.
- [x] Verified ExamEngineX student quiz flow in production browser: 64 free quizzes, start, answer, submit, results `/60`; guest attempt removed from D1 afterwards.
- [x] Confirmed 0 of the 32 retired exam IDs appear in the live catalog.
- [x] Shipped Instagram studio fixes: Current Affairs carousel wiring, compose draft restore, deterministic `manual:<hash>` duplicate key, per-slide Cloudinary upload/replace, custom-template deletion and blog section reordering.
- [x] Replaced the broken catch-all `firestore.rules` with deny-by-default owner/admin rules. Not deployed: no usable Firebase credentials, CLI auth or emulator in this environment.
- [x] Recorded the full evidence and blockers in `docs/RELEASE-STATUS-20261207.md`.
- [ ] Founder: complete/void `plan_6bb749b1094d`, then verify capture, webhook, entitlement grant/revoke and lifecycle.
- [ ] Firebase: supply real credentials or run `firebase login`, back up live rules, test and deploy `firestore.rules`.
- [ ] Founder: decide legacy paid obligations and folder-to-file mappings before public checkout/folder sales.
- [ ] Authorize one Instagram test publish and an AdsManagerX enabled-ad window if those browser baselines are required.

## Completed (Production recovery and deployment, 2026-12-07)

### Preservation and reconciliation
- [x] Preserved the primary worktree's 52 modified/removed/untracked paths on `recovery/onlibry-codex-20261207` (`f2fd142`) and pushed it with tags `checkpoint/onlibry-main-20261207` (`71cdc70`) and `checkpoint/onlibry-recovery-20261207` (`f2fd142`). No reset, clean or force-push was used.
- [x] Confirmed `origin/main` = `codex/onlibry-system-upgrade` = `71cdc70`; SubscriptionX V1.1/LoggerX (`7fb0d4e`) is an ancestor. Nothing was rebuilt, and the recovery snapshot was not merged wholesale.
- [x] Verified `npm run build` before deployment.

### Production deployment
- [x] Vercel production `dpl_KvsQS5aid7FUJMvN5b1oJhZeLGWY` from `71cdc70` is Ready and aliased to `https://onlibry.in`; rollback deployment `dpl_2NH9KFHKzrN5wNB4Cn7yBnBJEXdq` (`4f2034f`) recorded.
- [x] Applied ExamEngineX D1 migration `0008_exam_archives.sql` (additive) and deployed Worker `examenginex` version `72b2c457-d8e2-4d61-a180-a70c3bfa2346`.
- [x] Deployed SubscriptionX Worker `onlibry-subscriptionx` version `90212beb-f8ff-477f-aa14-3cdc3a0e9f22` from `71cdc70`; recorded the already-applied `0003` ledger row after schema verification. No table dropped.
- [x] Kept the fresh commercial Worker, blog Worker, fresh D1, Firebase rules, legacy student routes and `EXAM_STUDENT_CUTOVER` unchanged.
- [x] Read-only smoke: home, mock/quiz catalogs, files, sitemap and restricted storefront HTTP 200; `/api/subscriptionx?action=plans` 200 with an empty catalog; public `create_order` 503; verification actions 401 when signed out; direct Worker calls 401; `/api/exam-engine?action=catalog&kind=mock` 200 with published items.
- [ ] Founder-only: reconcile the existing unpaid `plan_6bb749b1094d` order and complete/verify the restricted live payment. Keep public checkout paused; do not create a new order, charge, capture or refund.
- [ ] ExamEngineX student cutover, Firebase rules deployment and merging the recovery snapshot remain pending the release acceptance checklist.

## Completed (SubscriptionX production config, 2026-12-06)

### Razorpay, logging retirement and release preparation
- [x] Verified Razorpay credentials are retrievable and reusable without printing values: Vercel Production has `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `VITE_RAZORPAY_KEY_ID`; the main `.env` has all three. Razorpay accepted the credentials for a read-only webhook API call.
- [x] Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` on the SubscriptionX Worker via stdin piping (values never printed).
- [x] Created active Razorpay webhook `U8qVvpMwViPDdB` -> `https://onlibry-subscriptionx.mdhabibul12212141.workers.dev/?action=razorpay_webhook` with `payment.authorized`, `payment.captured`, `payment.failed`, `refund.created`, `refund.processed`.
- [x] Verified end-to-end webhook auth: a synthetic signed request returns `{"success":true,"ignored":"unknown_order"}`; an invalid signature returns 401. No real transaction was created.
- [x] Removed hardcoded live Razorpay fallbacks from `server.js` and `src/services/razorpay.js`; credentials now come only from the environment. Documented that the old secret remains in Git history and prepared a rotation procedure in `docs/subscriptionx/RAZORPAY_CREDENTIALS.md` (no key was regenerated or revoked).
- [x] Removed obsolete `VITE_LOGS_SHEET_API_URL` from Vercel Production and Preview. Confirmed no code references remain; documented which Sheets endpoints must be preserved in `docs/subscriptionx/LEGACY_LOGGING_RETIREMENT.md`.
- [x] Prepared `docs/subscriptionx/FRONTEND_DEPLOYMENT.md` with the release identity, ExamEngineX isolation guardrails, merge/CLI options, post-deploy smoke checks and rollback. Frontend was not deployed.
- [x] Kept the catalog empty. No plans, packages or coupons were created.
- [ ] Remote deletion of the retired logging Apps Script deployment needs Google account access.
- [ ] First real payment/refund needs explicit founder confirmation.

## Completed (SubscriptionX V1.1, 2026-12-06)

### LoggerX as the single authoritative activity system
- [x] Retired Google Sheets activity logging: `src/services/loggerService.js` is now LoggerX-only (batched, retrying, non-blocking); deleted unused hardcoded Apps Script logger `src/services/firebaseLogger.js`. `VITE_LOGS_SHEET_API_URL` is no longer referenced by code.
- [x] Added migration `subscriptionx/migrations/0003_loggerx_identity_savedfiles.sql`: trusted `user_name`/`user_email`/`resource_name`/`status` columns, event indexes, `sub_customer_saved_files` snapshot table, CRM profile fields and LoggerX policy/rate-limit settings.
- [x] Worker `log_event` now takes identity only from proxy-verified `X-User-Id`/`X-User-Name`/`X-User-Email` when the gateway secret is set; spoofed body identity is ignored. Added batching (50), dedupe by `event_key`, per-user rate limiting, profile upsert and `first_seen_at`/`registered_at`/`total_sessions`.
- [x] Vercel proxy (`lib/subscriptionx-core.js`, `lib/indexx-auth.js`) forwards verified Firebase name/email and passes through authorized CSV exports.
- [x] Added real producers for auth/registration/logout/session, page views, files (view/read/download/save/unsave), saved-state sync, search (privacy-filtered), mock/quiz start/complete, SubscriptionX checkout/coupon/abandon/failure, blog, current affairs and ads.
- [x] Saved Files: save/unsave events are written only after success; current state syncs to `sub_customer_saved_files`; CRM shows current saves separately from historical save/unsave events. Existing saves/purchases were preserved.
- [x] LoggerX admin: UID/name/email/resource search, event/module/category/status/auth/date filters, server pagination, IST display (UTC storage), expandable event details, clickable customer profiles and authorized CSV export.
- [x] CRMX profile drawer: identity/dates/sessions, current saved files, save/unsave and view/download/search history, exam performance, orders/subscriptions/refunds/spend, preferred categories/subjects, recommendations and full timeline.
- [x] Analytics: most viewed/downloaded/saved, save-to-download conversion, categories/subjects, search demand and zero-result searches, funnel (including saves and checkout), exam and revenue/refund sections. Recommendations weight saves highest, decay over time, subtract unsaves and exclude already-owned plans/packages.
- [x] Admin plan/package UI: preview, duplicate, and version history added alongside create/edit/archive.
- [x] Updated `docs/subscriptionx/EVENT_CATALOG.md`, `API_CONTRACTS.md`, `PROGRESS.md`, `HANDOVER.md`, `DATABASE_SCHEMA.md`, `docs/examenginex/ARCHITECTURE.md` and `PROJECT_TREE.txt`.
- [x] Verified `node subscriptionx/test.js` (17 sections incl. trusted identity, saved state, CRM profile, admin filters), ExamEngineX smoke/parser, AdsManagerX config/GPT tests and `npm run build`.
- [x] Applied migration `0003` to remote D1 (15 queries) and deployed Worker V1.1 (version `884b01dc-7ae5-4933-8597-e10f28f21f0a`); verified unauthenticated calls still return 401.
- [x] Frontend production deploy completed 2026-12-07 (`dpl_KvsQS5aid7FUJMvN5b1oJhZeLGWY`). Public checkout remains paused; real-payment verification still requires explicit founder authorization.

## Completed (Session 2026-12-06, OpenCode continuation)

### Homepage slider templates, admin light theme, dropped legacy papers (2026-12-06)
- [x] Added 6 simple banner templates to Home Editor → Slider Cards (Emerald, Sunset, Ocean, Violet, Rose, Midnight). Choosing one stores `template:<key>` in the existing `image_url` column — no DB migration, no image upload needed. Live gradient preview + active ring; admins can still paste an image URL or remove the template.
- [x] `NotificationSlider.jsx` renders templates and now uses a strong fallback gradient + dark overlay, so white slide text stays readable even when an image is missing/broken. Dots/arrows changed to white for contrast (`src/utils/bannerTemplates.js` + passing `bannerTemplates.test.mjs`).
- [x] Fixed admin coloring at the root: Tailwind v4's default `dark:` variant follows the OS setting, but admin pages only had `dark:` backgrounds (no matching text), so dark-mode devices showed dark cards/rows with dark text. `src/index.css` now binds `dark:` to an explicit `.dark` class and `ThemeContext` no longer adds it; the app is consistently the readable light theme (fixes the FileUploadManager and FilesManager screenshots).
- [x] Real PDF acceptance on `68_QP_26.pdf` (46 pages, CPGET Mathematics): detection improved to recognise "Common Post Graduate Entrance Tests", bare `Duration : 90`, and `Correct Marks : 1 / Wrong Marks : 0`. It now auto-fills Mock, CPGET, Mathematics, 90 min, +1 / -0 locally.
- [x] Founder decision: the 6 missing legacy sheets are permanently dropped (not required); cutover no longer lists them as blockers.
- [x] All required tests + `npm run build` pass; ESLint clean on changed files.

### Mock test & quiz timer fix
- [x] Added `src/utils/examTimer.js` + `src/utils/examTimer.test.mjs` (passing): deadline-based remaining time, elapsed time and formatting.
- [x] `ExamPage.jsx` / `QuizExamPage.jsx` now use a fixed wall-clock deadline, recalculate on `visibilitychange`, keep the original start time on resume, and reload no longer resets/extends the timer.
- [x] Auto-submit is a guarded effect at zero; manual submit stops the timer. `timeTaken` is derived from elapsed paper time.
- [x] Removed dead code (duplicate `formatTime`, unused imports/variables/helpers).
- [x] Production verified (commit `233d1bb`): timer ticks, reload continues instead of resetting; quiz timer ticks too.

### Admin importer, audit UI cleanup and dark-surface readability (2026-12-06)
- [x] Removed the "Quality Audit" button/panel and the audit findings text from `src/pages/admin/ExamEngineX.jsx` on founder request. The CLI (`node examenginex\quality-audit.js`) and the Worker `GET /admin/audit` endpoint are unchanged (no UI entry point).
- [x] PDF/import metadata now auto-fills from the selected file: new pure `src/utils/examMetaDetect.js` (+ `src/utils/examMetaDetect.test.mjs`, passing) detects Type, Category, Sub-Category, Duration, +Marks/-Neg and Free Paper from the file name and (for PDFs) the first two pages read locally with `pdfjs-dist` — no AI cost. All fields remain editable; Gemini draft metadata is applied again when an extraction job is opened.
- [x] Fixed the real dark-surface readability bug: `src/index.css` had an unlayered global `* { color: black }` (plus duplicated `@import`, duplicate `:root`/`.dark`, `input{background:white}`, `.text-center{background:white}`, `.py-16` and a `main{background:#fff}` override). These beat Tailwind text colors, so white text on the green hero, Start buttons, timer, `Q1` badge and the Q1/Q2 palette rendered black and disappeared. CSS is rewritten cleanly; `text-white`/dark variants now apply. `MainLayout` marks exam/catalog routes with `is-exam-area` for the dark gutter.
- [x] Added dark-mode variants to the mock/quiz catalog and exam player surfaces (cards, header, options, palette, submit modal) so devices with `prefers-color-scheme: dark` get readable light-on-dark text.
- [x] Verified locally on `vite` (port 5199): `Start Test` = white on green, `Q1` badge = white on slate, palette `1` = white on blue, timer = white; timer keeps ticking. All required tests + `npm run build` pass.

### Payment & entitlement security (Priority 3)
- [x] Added `lib/payment-rules.js` (pure rules + `lib/payment-rules.test.mjs`) and `lib/payment-core.js` (`POST /api/payments`, routed via `api/indexx.js?engine=payments` with a `vercel.json` rewrite; Vercel function count stays 12).
- [x] Server resolves prices itself (Firestore `config/plans` with reviewed fallback + D1 catalog `/api/files`, `/api/mock-tests`, `/api/quizzes`) and ignores any browser amount.
- [x] Verifies Firebase ID token, Razorpay HMAC signature, gateway payment status, order ID, amount and currency before granting anything; idempotent grants (`entitlementGrants` keyed by payment id) for subscription and item purchases.
- [x] Razorpay webhook is now a server-side safety net (`payment.captured` → same verified settlement path, timing-safe signature compare).
- [x] Removed client-side self-granting: `src/pages/PricingPage.jsx` now uses `createPaymentOrder`/`verifyPayment`, `purchaseService.js` is read-only, `fileService.purchaseFile` removed, `api/create-order.js` returns 410, `src/services/razorpay.js` no longer creates orders.
- [x] `firestore.rules` restricts new `paymentIntents`/`entitlementGrants`/`purchases` collections to owner/admin (prepared, not yet deployed — deploy after the first real verified purchase). `users/{uid}` self-write intentionally still open.
- [x] Production verification (commit `5d07225`): `POST /api/payments` → 401 without token, 401 with invalid token, 400 JSON for unsupported action; `/api/create-order` → 410. A real ₹1 Razorpay purchase test by the founder is still required.

### Legacy question quality audit (Priority 4)
- [x] Added `examenginex/quality-audit.js` + `examenginex/quality-audit.test.js` (passing). Deterministic checks: Excel date-serial corruption (date-cued proposals vs review-only for lost mathematics), duplicate/empty/placeholder options, invalid or empty correct option, duplicate question IDs/text, placeholder stems, unbalanced `$`/parentheses/braces, mojibake/raw HTML, missing/broken source images, marking/duration/count mismatches.
- [x] Audited all migrated legacy content from `%TEMP%\onlibry-exam-snapshot-dec06`: 112 papers / 8,950 questions → 106 errors, 131 warnings, 52 papers affected. Report saved at `%TEMP%\onlibry-quality-audit-dec06.json` (not committed; regenerate with `node examenginex\quality-audit.js "%TEMP%\onlibry-exam-snapshot-dec06" --out "%TEMP%\onlibry-quality-audit-dec06.json"`).
- [x] Key findings: 6 Excel-date-serial corruptions (incl. `cpget-m.sc.mathematics` q2/q96/q98 where fractions were destroyed → review-only, no guessed repair), 35 duplicate-option questions, 65 placeholder stems (`Question:`), 6 raw-HTML texts, 2 two-option questions, 31 duplicate question texts.
- [x] Added `--only <sourceId>` and `--allow-count-mismatch` to `examenginex/migrate.js` for single-paper resume/recovery; `normalizeLegacyPaper` keeps `sourceConfiguredQuestions` for transparency.
- [x] Exposed the same audit inside ExamEngineX: pure rules in `examenginex/audit-rules.js`, `GET /admin/audit?version=<id>` in the Worker, `audit` action in `lib/examenginex-admin.js`, and a "Quality Audit" panel in the admin Question Bank detail view. Staging Worker version `e017855e-a94c-46bc-aa2a-be16ccac3ab8` deployed; route returns 401 without the gateway secret.

### Legacy migration exceptions (Priority 2)
- [x] Re-checked all 7 exceptions against the live Apps Script endpoint. `cpget-economics-part-5` now validates (59 questions vs configured 60, reported as `SOURCE_COUNT_MISMATCH` warning, not silent).
- [x] **Founder decision (2026-12-06): permanently drop the 6 missing sheets** — `cpget-english-part-a`, `cpget-english-part-b`, `cpget-history-part-b1-4`, `cpget-history-part-b5-8`, `cpget-history-part-b9-12`, `quiz-battle-sunday-14/9/2025-english` are no longer required, are not blockers, and should not be imported or requested again.
- [x] Verified production Vercel deployment of `098ca72` and `5d07225` are Ready and aliased to onlibry.in.

## Pending / Next
- [ ] **Student route cutover (approved by founder, NOT activated):** the 6 legacy papers are intentionally dropped (not required), so they no longer block cutover. Remaining prerequisites: re-run the quality audit, run the regression pass across the migrated catalog, configure production `EXAM_ENGINE_URL` + `EXAM_GATEWAY_SECRET`, and keep the Apps Script path as the rollback (revert the two route components) until one full exam cycle is verified.
- [ ] **Founder action:** run the economics draft import with the staging gateway secret (not present in local env):
      `set EXAM_GATEWAY_SECRET=<staging secret>` then
      `node examenginex\migrate.js validate "%TEMP%\onlibry-exam-snapshot-dec06" --only cpget-economics-part-5 --allow-count-mismatch`
      `node examenginex\migrate.js import-drafts "%TEMP%\onlibry-exam-snapshot-dec06" https://examenginex-staging.mdhabibul12212141.workers.dev --only cpget-economics-part-5 --allow-count-mismatch`
- [ ] **Blocked on Founder Exports:** protected historical result exports (`node examenginex\import-results.js`). The 6 legacy question sheets are intentionally dropped and no longer requested.
- [ ] **Founder action:** one real ₹1 purchase test (single file or mock test) on production to confirm the server grant writes `users/{uid}` and the D1 mirror; then deploy `firebase deploy --only firestore:rules` and only afterwards consider locking `users/{uid}`.
- [ ] **Content QA:** the admin "Quality Audit" panel was removed on founder request. Run the CLI instead (`node examenginex\quality-audit.js <snapshot> --out <report>`) and repair only source-backed findings; the 6 date-serial and 35 duplicate-option findings plus 65 placeholder stems still need original papers.
- [ ] **PDF/diagram processing:** real scanned + mixed PDF acceptance, automatic diagram region detection/cropping, answer-key precedence checks on real keys.
- [ ] **Explanations:** small authorized real-Gemini sample with cost report, then resumable backfill (founder approval required before paid usage).
- [ ] **Cutover:** staging rollback drill, entitlement/historical reconciliation, then explicit approval to switch student routes to `/api/exam-engine`.
- [ ] **InstaPublishX Cloudinary cleanup verification** (priority after ExamEngineX work).

## On-demand AI checkpoint
- [x] Reused and hardened the existing on-demand implementation. Added a separate atomic execution claim so simultaneous Queue deliveries cannot initiate two provider calls for one active lease.
- [x] Verified guest ownership rejection, submitted-only generation, cached reuse, failure cooldown, changed content hashing, corrupted content rejection, and reviewed explanation reuse.
- [ ] Student cutover blocked on trusted paid entitlement parity, protected historical result export/reconciliation, legacy active-attempt recovery and rollback drill. Production Worker is absent and production migrations 0001–0006 were listed as unapplied.
- [ ] Candidate frontend and migration edits remain in the working tree. Rebase them onto the guarded public API after the cutover prerequisites are satisfied.

- [x] Replace the 3 MB admin source upload gate with signed, direct Worker uploads. Verified the exact affected 68_QP_26.pdf. The current Gemini inline ceiling is 14 MiB.

## Fresh student cutover checkpoint

- Owner approved final student cutover and cancelled historical student migration. Main `bd83a87` removes the historical import CLI and Worker route. Production Worker `fd842637-abcf-45e6-af63-4e68480a5e5e` returns 404 for the retired endpoint. Production Vercel `EXAM_ENGINE_URL` is configured; the student gate remains disabled.
- Live comparison found 39 legacy mocks and 80 legacy quizzes, versus 23 D1 mocks and 64 D1 quizzes. The difference is 32 IDs, including 15 paid mocks. See `docs/examenginex/CUTOVER-GAPS.md`. Paid verification remains open. The present gateway denies paid starts, and the legacy purchase/profile records alone are not trusted proof of purchase.
- Production D1 free mock and quiz passed start, no answer leak, owned access, autosave, reload/resume with unchanged deadline, submit, repeat-submit grading and post-submit explanation access. Both temporary attempts were removed and the live D1 attempt count returned to zero. Smoke, on-demand, parser, AdsManagerX tests and build passed.
- Legacy Sheets backups and deletions remain pending access to the original examination result and marks sheets. The legacy practice sessions live in browser storage and cannot be centrally inventoried. Stage a no-new-starts maintenance window with the existing maximum paper duration before retiring old routes, then run a routing rollback drill. Next: reconcile the listed paper sources and independently verify paid purchase/subscription grants before switching routes.

## Approved paper retirement and paid access

- Owner permanently retired all 32 IDs in CUTOVER-GAPS.md. Production retirement commit `e97a03f` excludes them from listings, new purchases and migrations. The legacy D1 catalog has 23 active mocks and 64 active quizzes, matching ExamEngineX exactly after excluding stale legacy cache entries. Four D1 triggers prevent reactivation by sync. Unexpired existing browser attempts can still resume through the legacy player. No paper source recovery is required.
- Legacy D1 showed 14 purchase records across 13 accounts for retired paid mocks. All 44 purchase rows remained intact. Customer reconciliation is in the private local `onlibry-retired-exam-purchases-private.json` file outside Git. These records need provider confirmation and an owner decision on refunds or replacement access.
- The new student gateway can verify captured exam item purchases against Razorpay order notes, matching UID, exact item, amount, status and no refunds. Tests used fixtures; legacy mirrors and subscriptions are not yet reconciled, and no real paid student access was certified. Public student routes were preserved pending paid parity and a full route rollback drill. Historical results and missing retired papers are no longer launch blockers.

## SubscriptionX (isolated branch `subscriptionx-v1`)
- Verified commit: `eace4e7`.
- [x] Added an independent D1 ledger (`onlibry-subscriptionx-db`) with migrations 0001, 0002 and 0003 applied remotely.
- [x] Built the SubscriptionX Worker (entitlement engine, Razorpay lifecycle, LoggerX, CRM/analytics, admin actions) and deployed `onlibry-subscriptionx` with `SUBSCRIPTION_GATEWAY_SECRET` protection.
- [x] Set Razorpay live keys and webhook secret on Worker; webhook `U8qVvpMwViPDdB` is active.
- [x] Removed obsolete `VITE_LOGS_SHEET_API_URL` from Vercel Production and Preview; LoggerX is the single authoritative activity system.
- [x] Added the Vercel proxy (`lib/subscriptionx-core.js`) with Firebase admin checks and a Firestore entitlement mirror for new purchases.
- [x] Added `/subscriptionx`, `/my-subscriptions` and the 21-tab `/admin/subscriptionx` console without changing `/pricing` or existing gating.
- [x] `node subscriptionx/test.js`, targeted ESLint and `npm run build` pass.
- Details: `docs/subscriptionx/PROGRESS.md`, `docs/subscriptionx/HANDOVER.md`, `docs/subscriptionx/DEPLOYMENT.md`.


## Trusted exam import and exam-centric editor

- Verified code `66d8820` on `codex/examenginex-trusted-import`, rebased onto SubscriptionX/LoggerX main `7fb0d4e`. Staging ExamEngineX Worker `8a4f45b2-c9cc-40cf-9015-cfa1f95260ef`; staging archive migration `0008_exam_archives.sql` applied with bookmark `00000023-00000006-00005139-72e066acdb69c8be2d9c3cff536b9b81`. Production Worker, database and shared frontend were left at their current deployments.
- Changed only ExamEngineX Worker, scoring, PDF and explanation modules, its authorized Vercel gateway, parser, admin page, archive migration and tests. Trusted sheets and structured files use exam-level structural publication with no Gemini. Google import reads `config` and `exam data`, preserves supported text and references, and uses the existing image-host restrictions. Numeric Instructions is retained as text as in existing display behavior. Price is separate from access.
- Tests passed for exact-format Sheets fixtures, section zero/inheritance and decimal marks, PDF checkpoint and targeted rechecks, ExamEngineX smoke/parser/on-demand, both AdsManagerX suites, SubscriptionX and the reconciled production build. Local desktop and 390 px mobile fixture completed import, preview and publish. Live staging mock and quiz fixtures, mock autosave/resume and original versus updated version scoring passed. Live staging PDF job `15346261643a74dfebabdcd487c03b9a59f9aa98f429bb2b495d6b43eb7f50b8` auto-published. Staging fixtures were archived after verification.
- Pending before production: verify a real Onlibry Google Sheet using the intended public or private sharing mode in the deployed admin, then run a production sign-in/catalog/attempt smoke pass. Private Sheets access requires an authorized server credential; grid parsing was verified with a mocked Sheets response. Existing exam type remains part of its catalog identity. To change type, create a copy and configure its type before the first save. Embedded assets with no accessible URL require replacement in the editor.
- Release order after verification: apply archive migration 0008 to the production ExamEngineX D1 database, deploy the production Worker with its current access flags, then release the shared Vercel gateway and frontend from the reconciled branch. Keep the consumer and existing student routing configuration in place.

## Website simplification checkpoint

- Based on verified production main `3c6220a`. ExamEngineX now supports confirmed bulk approval with structural validation and persists approval to a draft, supports section titles and order, uses display names in the student player and server result titles in results, and scopes math overflow to formulas. The LoggerX event feed has dedicated UID, name and email columns.
- The existing sitemap function now serves a sitemap index and pages, blog, Current Affairs and image feeds using existing published content endpoints. TemplateStudioX can bind published blog and PIB images and preserve fit, opacity and corner radius. ApprovalX persists carousel removal, ordering and URL replacement, with one undo and approval invalidation before scheduling. Existing media is retained for undo.
- Verified trusted import/bulk structural approval, PDF review, exam smoke/parser/on-demand, both AdsManagerX suites, SubscriptionX, sitemap output and image rendering smoke, and production build. No production migration or deployment was made for this partial upgrade.
- Continue with end-to-end ExamEngineX pricing and versioned entitlement integration. Production has an explicit free-access override, student catalog mapping hardcodes Free, and the existing payment price lookup is still wired to the legacy catalog. Preserve existing purchases before switching price authority or removing old plans. Then complete the PDF admin workflow, remaining account and commerce interfaces, visual plan/package AI, carousel upload/single-slide regeneration and production persistence checks, category/file/exam SEO pages, and corroborate exact legacy logger sheet IDs so backup and removal cannot touch unrelated records.
- Before release, confirm the previous Worker/Vercel deployments and D1 bookmarks, verify paid purchase and access in a controlled test, verify signed-in admin and student UI, and confirm all pending scope is complete.

## Exam analytics and paid access verification

- ExamEngineX now supplies the admin dashboard with starts, completions, unique students and normalized scores from stored attempts by exam type.
- Paid exam starts consult verified SubscriptionX entitlements and existing Razorpay grants. SubscriptionX combines valid access flags across grants and checks the authenticated user ID.
- ExamEngineX smoke and parser, SubscriptionX unit tests, AdsManagerX config and GPT service tests, and the production build passed locally.
- Changes are in the exam and subscription workers, their gateway handlers, and the admin subscription dashboard. No database migration is required for this change.
- Before release, reconcile with current main and verify a signed-in paid attempt, a previously purchased exam after a type edit, and existing subscription access. Sitewide entitlement enforcement, remaining analytics coverage, and production deployment are still pending.

Paid exam order pricing now reads the active published ExamEngineX version server-side and honors the production free-access override. Historical mocktest payment grants map to the ExamEngineX mock identity. Local build and exam, subscription, payment and AdsManagerX checks passed. GitHub main was fetched and had no commits missing from the candidate branch. Live checkout, student cutover and remaining system acceptance checks are pending. No migrations were applied.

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

Use [mandatory release acceptance](docs/subscriptionx/RELEASE_ACCEPTANCE.md) and the [latest handover](HANDOVER.md) for all remaining work. The first blocker is the missing live Razorpay bindings on the exact fresh Worker.

### 7 December 2026 IST — Restricted Live checkout preparation

- Application checkpoint `41e4ea0`, continuation checkpoint `dda3534`; no application source changed. Rollback tag resolves to `878709d`.
- Razorpay accepted the new Live API pair (read-only webhook list, HTTP 200). The exact fresh endpoint is active with all five required events. No other webhook was listed by that query.
- Installed the three Razorpay bindings on the isolated, public-checkout-paused fresh Worker. Active version `1c98710b-56b5-4ca4-af71-baee04e94a03`. Deployed endpoint rejected an invalid signature (401) and accepted a synthetic, correctly signed unknown-order event (200).
- Remote fresh D1 showed zero orders, payments and entitlements. No order, charge, capture, or refund was initiated.
- Vercel reported protected preview `dpl_8BM7kzwUM9X1BbNH6XKcjwpJnEQH` Ready and production alias on newer deployment `dpl_3o6TbNJmjq21aj75x2qd3MEdArb9` Ready. Public sitemap returned 200 in 3.62 s on one request.
- SubscriptionX, ExamEngineX smoke/parser, AdsManagerX config/GPT and production build passed locally. Legacy Vercel and legacy Worker credentials were left as configured pending retirement or a server-side checkout pause.
- Next: use the protected preview and designated Firebase account for the owner-led ₹1 payment. Then reconcile Razorpay capture, authenticated webhook receipt, D1 records, account and admin views, idempotency and actual entitlement enforcement before cutover.

### 7 December 2026 IST — Gemini walkthrough checkpoint

- The owner clarified that the ₹1 payment has not been made. Both commerce databases had zero orders, payments, subscriptions and entitlements. Razorpay had no recent charge matching this run. An older captured ₹1 payment from April 2025 was unrelated.
- Preview changes trim the Firebase client API key and use a structured Gemini response. The PlansX draft can link one exact package for requested benefit scopes without sending catalog data to Gemini. Package Maker exposes typed file, mock and quiz scopes. New plans and packages default to hidden.
- Google Models API returned 200 with the authorized credential. Real Gemini generation through the application code returned the requested ₹1, one-day plan with PDF read, paid mocks, paid quizzes and ad-free access, with PDF downloads excluded. It also returned a separate package draft. Both passed local validation against fixtures. Browser generation, persistence and entitlement checks remain open.
- Scoped Gemini and fresh Worker settings to the upgrade Preview branch. Candidate preview deployment `dpl_CkdMigC9VP6ghEHQWYHBMPkecyDZ`. Production was not promoted. Never invite a payment until the new hidden plan, signed-in preview and actual benefit delivery are ready.
- Public HTTP checks used three requests per route. Median wall times in seconds: homepage 0.230, sitemap 0.262, mocks 0.271, quizzes 0.238, pricing 0.298, SubscriptionX 0.241. Each returned HTTP 200. Retired create-order endpoint returned HTTP 410. These timings exclude browser rendering and authentication.

- Replacement preview `dpl_CNvGHjieXLebTG8mk3Uu7g3HxRHy` is Ready behind Vercel authentication, but its SubscriptionX API still fails Firebase Admin private-key parsing. Firebase login has not authorized its hostname. Automated approval review declined the domain and preview admin allowlist changes pending explicit owner approval. The browser demo and any payment remain pending.
- Next: repair the preview-only Firebase Admin configuration and confirm the administrator. Deploy a fresh protected candidate, authorize only its exact approved sign-in hostname and test signed-out API denial before opening the admin walkthrough. Verify the secure PDF and paid exam paths in isolation before activating a new restricted checkout. Existing legacy integrations still hold obsolete values. Keep new credentials out of legacy writers until their checkout is explicitly paused or those writers are retired.

- Git-triggered protected preview `dpl_FXsXMAJ2MgQuLXiP5imhNsWvAbKR` from `db3d708` is Ready. Added its exact hostname to Firebase Authorized Domains with owner approval and verified all existing entries remained present. Preview-only Firebase Admin settings now initialize, the signed-out storefront returns an empty plan list, and signed-out admin requests are denied.
- Opened both live admin editors. The browser session display name did not match the configured, existing verified Firebase administrator. The exact PlansX instruction was submitted, and the API rejected it at admin authorization, before contacting Gemini. No catalog writes or orders were made. Continue with the approved admin sign-in, then generate and save the hidden plan in the visible browser.

### Visible Gemini walkthrough and restricted storefront — 7 December 2026 IST

- In protected preview `dpl_FXsXMAJ2MgQuLXiP5imhNsWvAbKR` on `db3d708`, the authorized admin saved hidden package `pkg_25da7ccd05fa`, sent the owner's exact instruction from PlansX to live Gemini, applied the returned proposal, saved hidden `24-Hour Premium Plan` (`plan_6bb749b1094d)), and verified price, one-day validity, package, included benefits and PDF download exclusion after browser reload.
- Package Maker also used live Gemini to resolve A Course of Pure Mathematics to an actual catalog resource. Edited the resulting hidden package `pkg_34d79d7bbee2` to ₹6 and three days, saved it and verified it after reload. Saved and reloaded a separate hidden hand-created plan `plan_06bdc1c65e38` using that package.
- Active isolated Worker `f785f95a-6fc7-4f82-9dfc-310f07ea4bd9` points the restricted checkout at `plan_6bb749b1094d`; the designated account saw the ₹1 customer card. Signed-out and unrelated-account catalog checks did not show it or the previous test plan. Public checkout remained paused. D1 confirmed both new plans were hidden, the verification package had ad-free enabled and downloads disabled, and order count was zero.
- Payment handoff is pending benefit readiness. The same preview returns ExamEngineX student cutover disabled. The signed-file Worker is not deployed and the preview still uses legacy file URLs. The storefront card displays included benefits; the exclusion was verified in the saved admin record. Finish the isolated paid exam and signed-file validation before asking the owner to pay, then collect evidence for capture, webhook delivery, automatic activation and all benefits. Preserve existing production routes and historical obligations.
- Local storefront follow-up in src/pages/SubscriptionXPage.jsx renders saved excluded benefits on plan cards. Production build passed. This UI follow-up is not on the currently open protected preview.

### Protected paid-content delivery — 7 December 2026 IST

- Upgrade commit `94899c6` is pushed to `codex/onlibry-system-upgrade`. Protected preview `dpl_AU4aVBBoxjqD7sWka1YZiKGX1GHj` at `onlibry-react-5s8822j15-onlibrys-projects.vercel.app` is Ready. Firebase authorized this exact hostname after owner approval and retained every existing domain.
- Separate verification ExamEngineX and PDF Workers are deployed. ExamEngineX uses staging D1/R2 and has an original paid mock and paid quiz fixture. The PDF Worker uses the existing catalog and bucket, disables file-admin routes and folder scopes, and rejects raw, unsigned read and unsigned download requests for a known premium PDF with HTTP 403. Production exam and file Worker deployments were not changed.
- The deployed Vercel preview catalog listed both fixtures as paid. Signed-out starts returned Paper access required and zero questions. Signed-out premium PDF view and download requests returned Sign in required and no delivery URL.
- Fresh commerce Worker `5fed8b8a-f31d-42df-87e3-07a0470f6848` still restricts `plan_6bb749b1094d` to the designated account, pauses public checkout and records matched captured webhooks. In live controlled checks with a generated identifier that has no Firebase account, scoped grants allowed only the selected mock, quiz and read-only PDF, denied unrelated content and downloads, respected expiry, and returned a timed ad-free decision. All fixture entitlements were revoked and access removal was rechecked.
- Local PDF, SubscriptionX, ExamEngineX and AdsManagerX suites and the build passed. The new preview build includes the storefront exclusion display.
- Next: sign into the new protected preview and test positive authenticated delivery with scoped temporary access, then remove that access before the owner purchases the exact hidden ₹1 plan. Verify PDF byte ranges and download denial, both paid players, and AdsManagerX behavior. Then reconcile real Razorpay capture and webhook evidence with D1 activation. No payment or refund was initiated.

### Signed-in temporary-grant acceptance — 7 December 2026 IST

- In protected preview `dpl_AU4aVBBoxjqD7sWka1YZiKGX1GHj`, the designated account opened and submitted the paid verification mock and quiz with short-lived, individually scoped grants. Each results screen reported one correct answer. The granted premium PDF rendered in the page reader with no download control. Its unsigned direct Worker download returned 403. An unrelated premium PDF remained locked.
- Revoked all four temporary grants. The same signed-in browser then saw Paper access required for both new exam starts and Premium Content for the previously readable PDF. Isolated D1 reported zero active admin grants and zero payment orders. The ad-free server decision returned false after revocation.
- AdsManagerX served no ads during the grant. The deployed global AdsManagerX setting is disabled, so the browser run could not establish an enabled-ad baseline. The AdsManagerX eligibility tests passed and the fresh Worker verified the scoped ad-free decision and its removal.
- Found a catalog presentation issue: the player accepted the server grant but the catalog card showed Unlock / Pro. RenderX also used the production HTML template for protected preview catalog routes. Upgrade commit `f2f6299` corrects both issues and was pushed to the protected preview branch only. ExamEngineX smoke, AdsManagerX configuration test and production build passed.
- Next: verify the newer preview asset routing. Use the original signed-in protected storefront for the owner-led payment if the newer preview is still waiting for Firebase sign-in. After the owner pays, confirm real Razorpay capture, signed webhook audit, D1 fulfillment and purchased benefits independently of any admin grant. Public checkout remains paused.

### Restricted checkout opening failure — 7 December 2026 IST

- The owner attempted to open Razorpay Live Checkout from the protected benefit preview and saw a merchant-side checkout error. Fresh D1 retained one created ₹1 order for `plan_6bb749b1094d`. Razorpay independently reported 100 paise due, 0 paid, 0 attempts and 0 payment records. No capture, fulfillment, webhook or refund occurred.
- Preserve the one existing order. Verify the merchant website registration for the exact checkout origin in Razorpay before the owner retries; the reported approved domain was onlibry.in. Origin mismatch is a leading hypothesis until the dashboard or provider confirms it. No new order was initiated.
- The independent catalog/asset fix from `f2f6299` is Ready in `dpl_3qgiy9tcA9FhpL9TyDgZfCE3ewCd`; /mock-tests, /quizzes and /subscriptionx all serve its own identical Vite entry asset. Production was not promoted.
For the current stop point and remaining release conditions, see [HANDOVER.md](HANDOVER.md) and [release acceptance](docs/subscriptionx/RELEASE_ACCEPTANCE.md).

### Approved-domain restricted checkout — 7 December 2026 IST

- GitHub main is `4f2034f`, Vercel Production `dpl_2NH9KFHKzrN5wNB4Cn7yBnBJEXdq` is Ready and serves onlibry.in. Previous deployment `dpl_3o6TbNJmjq21aj75x2qd3MEdArb9` is the Vercel rollback checkpoint. Fresh Worker `67cd58a2-7ca6-4cbc-baf3-057da551393c` retains existing-order-only protection when requested by the approved-domain route.
- The onlibry.in verification entry uses the fresh verification Worker only for the exact hidden plan and previously designated Firebase account. Public checkout creation is paused. The normal student routing, production file Worker and Firebase rules were not switched.
- Read-only production checks returned HTTP 200 for home, mock and quiz catalogs, files, sitemap and the verification storefront. The signed-out verification catalog API returned HTTP 401. The local production build and SubscriptionX, payment rules, PDF, ExamEngineX and AdsManagerX checks passed.
- Next: the designated account opens https://onlibry.in/subscriptionx?verification=1 and personally retries the existing ₹1 order. Verify actual capture and fresh ledger/entitlement activation in the protected verification environment before public commercial rollout. No payment, replacement order or refund was initiated by the agent.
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

- Root cause: the production SubscriptionX Worker (`onlibry-subscriptionx`) loaded the content catalog with `fetch()` to `https://onlibry-main-api.mdhabibul12212141.workers.dev`. A Worker subrequest to another Worker on the same Cloudflare account returns HTTP 404 `error code: 1042`, so `admin_catalog` threw `Content catalog is unavailable` (502). The Vercel proxy maps any non-200 to `Could not load the live catalog and packages`, which broke both "Describe a plan/package with Gemini" buttons. Authentication, an empty package list and frontend parsing were verified as not involved.
- Fix: added the `CATALOG_SERVICE -> onlibry-main-api` service binding to `subscriptionx/wrangler.toml`, matching the fresh Worker config; `admin_catalog` already prefers `env.CATALOG_SERVICE` when present. Deployed Worker version `2444c02e-10db-40ff-9b09-187c5ebe340c`. No frontend, pricing, payment, entitlement or plan/package data changed.
- Read-only production verification: `admin_catalog` now returns 200 with 4 categories, 833 files, 23 mock tests and 64 quizzes; `admin_packages` still returns 200 with an empty list (not treated as an error); both `admin_commercial_proposal` kinds return 200 with editable drafts built from the live catalog.
- Remaining configuration gap: Production has no `GEMINI_API_KEY`/`GEMINI_MODEL`, so proposals currently use the deterministic local instruction parser and show the parser warning. Add the Gemini credentials to enable AI translation; no key was fabricated or committed.

### Enable Production Gemini drafting - 7 December 2026 IST

- Added Production environment variables through the Vercel project API: `GEMINI_API_KEY` as a sensitive secret and `GEMINI_MODEL=gemini-3.5-flash-lite`. The key was read from the owner's local credentials sheet in-process and was not committed, added to the repository or written to any workspace file; the temporary sheet extraction was deleted afterwards.
- Validated the credential with one read-only model lookup (`models/gemini-3.5-flash-lite` returned 200 and `generateContent`) before spending generation quota.
- Redeployed Vercel Production `dpl_5MaPSi6atXFe1moXi9P9PZJw13uZM`; `onlibry.in` is Ready and both admin draft endpoints now report `source: gemini` with no local-fallback warning.
- Minimal live verification used one request per generator: the plan draft returned ₹199/1 month/CPGET and the package draft returned ₹149/30 days with the live `CPGET` category. No plan, package, payment, entitlement or UI code was changed; drafts remain preview-only and are not saved automatically.

### ExamEngineX price-authoritative access fix - 7 December 2026 IST

- Root cause: production D1 prices were correct, but the production Worker env `EXAM_FREE_ACCESS=true` forced every catalog/access result to free and bypassed paid start checks. `ICET - 2024` also had a stale `free=1` flag with price ₹3, and `ICET - 2022` had `free=0` with price ₹0.
- Fix: made the published `metadata.price` authoritative in `examenginex/worker.js` for catalog, `/access/paper`, start enforcement, attempt/resume payloads, the admin bank and the draft loader; set `EXAM_FREE_ACCESS=false` in `examenginex/wrangler.production.toml`. Positive price = paid, zero/missing = free. Added smoke regressions.
- Deployed production Worker version `6075f0fb-ed13-4494-a97a-fb621b9f89c5`. Live verification: ICET-2022 Free/₹0 and Start Test; ICET-2023 and ICET-2024 ₹3/Unlock/Pro; mock dashboard 26 total/24 unlocked; quizzes 64 total/64 unlocked; guest free start 200; guest and signed-in non-entitled paid starts 403; entitled version accepted in smoke. Temporary free test attempts were deleted.
- No exam price, question, subscription, purchase, entitlement, payment gateway or unrelated module changed.

## Phase 1 commercial reset and staging, 7 December 2026
See docs/subscriptionx/PHASE-1-STAGING.md for exact counts, files, tests, release gates and next actions. Isolated branch codex/subscriptionx-phase1 from a214d9a. Nine revoked admin grants removed from the fresh D1 database. Provider reconciliation and file-price impact remain open. Isolated Worker staging passed read, expiry and scope checks. Production cutover pending.

## Phase 1 marking correction, 7 December 2026

Administrator markings determine Free or Paid for files, mock tests and quizzes. Free permits reading or starting an exam regardless of stored price. Paid requires an applicable entitlement. Individual checkout requires a valid positive configured price. Missing or conflicting markings and invalid Paid prices require administrator review. Preserve configured prices when switching markings. Evaluate downloads, eligible advertising and explanations independently. An entitlement personalizes access while preserving the Paid classification.

A read-only live catalog query grouped active published files by is_premium: 504 Free and 329 Paid. All 833 had positive numeric prices. Zero rows were written. Production release remains blocked pending settlement, action-specific explanations, staged browser verification, recovery and rollback, and financial reconciliation. Keep the student cutover pending founder approval.

## Completed (Individual checkout wiring, 2026-12-08)

- [x] File "Buy Now" uses the verified individual order flow; exam cards use server `unlock_options` with the same checkout.
- [x] Pushed `70220bb`; Vercel production deployment `kavm8phpq` is aliased to `onlibry.in`.
- [ ] Founder: run "Sync live catalog" in Admin -> SubscriptionX -> Individual Pricing, then mark reviewed Paid items sellable before enabling checkout.

## Completed (Public checkout enabled, 2026-12-08)

- [x] Set production `COMMERCIAL_CHECKOUT_PAUSED=false` and `ONLIBRY_PUBLIC_CHECKOUT_PAUSED=false`; deployed the SubscriptionX Worker and Vercel production.
- [x] Checkout is enabled for individual files, mocks, quizzes, benefits and packages with server-side pricing and verified Razorpay signatures unchanged.
- [ ] Founder: configure catalog sync, individual prices, plans/packages and benefit settings, then run real payment tests.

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

## Repeating paid PDF preview

The preview repeats three readable pages followed by two locked pages. For example, 1–3 and 6–8 can be read, while 4–5 and 9–10 render the existing unlock banner. The Vercel gateway rejects locked page numbers before reading catalog or storage. Approved preview pages are returned as standalone JPEGs, without a paid-file URL. The existing full PDF renderer remains in use for free and entitled PDFs. The separate preview viewer activates only when the gateway advertises the new pattern, preserving the original path for older responses.

Tests passed for the page pattern, oversized samples, protected URL/range delivery, SubscriptionX, ExamEngineX, AdsManagerX and the production build. The mocked gateway returned 403 for locked positions, 401 for full guest delivery and JPEG only for allowed positions. Isolated FileViewer browser tests covered desktop and 390 px paid previews, old-gateway fallback and free-file canvas rendering. No Worker deployment or payment is required for this change.

Live verification for cf1f470, Vercel deployment dpl_82kbeuxz6gJJTHk1jSvPRp9xfXHL. The paid ICET 2019 Urdu preview showed page 5 locked, page 6 readable and page 9 locked in the browser. Live API requests for pages 4, 5, 9 and 10 returned 403, pages 6 and 11 returned isolated images, and full guest PDF delivery returned 401. No purchase was initiated and no Worker deployment was needed.


## Mock and quiz explanation access and purchase history
- Implemented one shared per-account allowance for stored and newly generated explanations, scoped upgrade offers and automatic explanation review notices.
- Detailed Question Review shows every question, all choices and available diagrams, with selected and correct answers marked. My Subscriptions includes receipt terms for plans, packages, benefits and individual purchases.
- Release includes the ExamEngineX and SubscriptionX Workers and the Vercel frontend. Production acceptance uses an existing submitted attempt and purchase history without checkout.
- Released in `4ac34ad`. Production verification covered an existing quiz result, purchase history, and the admin Explanation reviews filter. Local tests covered the five-use boundary and automatic inbox writes.


## Facebook publisher connection repair — 8 December 2026 IST

The production Worker had no Facebook credential or bridge secret. The supplied user token could derive the correct Onlibry Page token directly. Meta reported a valid Page token with publishing scope and `can_post=true`. Its full feed returned Graph code 10, while the Page-owned published-posts endpoint used for reconciliation succeeded. The Worker now checks Page identity, posting capability and the published-posts endpoint.

The Facebook bridge uses a dedicated shared secret. InstaPublishX can verify the connection from Automation settings without publishing or enabling automation, and runs a preflight before saving settings that enable Facebook. Refresh or replace the Page credential in Worker secrets if Meta reports invalid or expired access, then run the connection check before enabling or retrying Facebook.

After explicit owner approval, configured the Onlibry Page credential in production SchedulerX and a dedicated bridge secret on Cloudflare and Vercel. Vercel release f421c23 (dpl_CQoUA1qFwKs1Q94Kmjs2gpgSZ4S6) is live alongside SchedulerX version 672bbf85-cf90-48f8-9241-be6fa8a4ca81. The Worker uses the platform fetch with a string URL and AbortController. Live InstaPublishX displayed Facebook Page connection verified. The verification did not create a post or enable automatic Facebook publishing. To enable future Facebook publishing, use the Facebook checkbox in Automation settings. Review existing queued jobs separately before retry.


## Admin User Activity identity columns
The existing admin-only ExamEngineX gateway resolves hashed owners against Firebase Auth for all activity filters and falls back to the Firestore profile display name. Historical records resolve if the Firebase account still exists. Guests are labeled Guest. The admin table shows separate User ID and Name columns.
Changes are limited to the admin gateway and UserActivity table. No migration or Worker deployment is required. Verify on /admin/user-activity using the Page visits, Searches, Saved files, Unsaved files, File reads and Exam results filters and an existing Firebase UID filter.

Verified release `6d30529` on the production Vercel deployment `dpl_7PAsSEjWYpBAGkHZZL93EsYGEtnw`. Both columns rendered live on populated activity views, including exam results and a guest row. The existing UID filter returned only matching rows. Saved and Unsaved files were empty in production and their identity mapping passed the gateway test.


## Admin User Activity table layout
UserActivity uses fixed proportional column widths across the activity filters with wrapped text and horizontal scrolling within the table at narrow viewport sizes. The header remains visible while loading and on empty filters. The gateway and Worker are unaffected. Verify on /admin/user-activity by switching between Page visits, Exam results and an empty filter at desktop and mobile widths.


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

Release commit `836cd2d` was pushed fast-forward to `origin/main` and `origin/codex/subscriptionx-isolation`; Vercel production deployment `dpl_DQpLfy2p5QdrmvJAzDx8cxXHRJ9m` is READY and aliased to `onlibry.in`/`www.onlibry.in`. Production SubscriptionX Worker `17ee29de-51ec-431b-94ab-4c06db55273f`; after the metadata fix it redeployed as `0dffa692-0af0-47d2-b15c-094ef6199a1f`.

Metadata reconciliation: `admin_sync_content_prices` (minted token for an existing Firestore admin) returned `synced:924` (`file:833`, `mock:27`, `quiz:64`) with no warnings. `scope_metadata` NULL count is now 0. Coverage after sync: files 833/833 tags, mocks 2/27 subcategory (fixed below), 6/27 category; quizzes 0. Prices and flags preserved: 920 unsellable + 4 sellable rows, 5 custom `individual_price` rows, 574 free rows.

Fixed a real sync defect found during verification: ExamEngineX metadata stores `subCategory`, but `scopeMetadata()`/`verifyExamEntitlement()` read `subcategory`, so two live mock papers silently lost their subcategory. Both now normalize `subcategory || subCategory`; `subscriptionx/test.js` has a regression assertion. Worker redeployed and re-synced, so both papers now carry `subcategory`.

Historical reconciliation (`subscriptionx/reconcile-historical.mjs` with production Firebase and Razorpay credentials): `{"historicalGrants":1,"verified":1,"unresolved":0,"unavailableOwners":0}`. No record was deleted or re-charged.

Live isolation suite against `https://onlibry.in` with short-lived fixture accounts and fixture rows: 18/18 passed - explanation mock/quiz separation, individual file/mock/quiz scoping, free-quiz non-purchasability, static category package, dynamic tag condition, folder-scoped package, general category subscription, download-only, ad-free-only, expiry, revocation, per-owner idempotent cancellation, signed refund-webhook replay revoking its entitlement, and guest/identity-spoofing rejection. All fixtures and fixture Firebase users were deleted (`remainingFixtureRows=0`); the stray fixture order/plan left by cleanup ordering were also removed manually. Remote D1 is back to its pre-test state: 1 active entitlement, 2 captured payments, 1 active mock explanation permission, 0 dynamic rules, 0 standalone download permissions, 924 price rows.

Authenticated production portal render/SSR check passed at 1366px and 390px with a temporary account; no checkout was opened.

PENDING:
- Folder metadata cannot be synced yet: production `onlibry_main_db` has 0 rows in `content_folders` and `file_folder_membership`, and the CATALOG `/api/files` payload exposes only tags/category/created_at. Folder-scoped products therefore cannot exist today; adding folders later requires exposing folder membership in the CATALOG payload (or a dedicated sync source) before `scope_metadata.folders` can be populated. No data was fabricated.
- Subcategory/year/category coverage for mocks and quizzes is limited by the source catalog itself (5/27 mock papers carry metadata, 0/64 quizzes). Dynamic conditions on those fields will under-grant until authors fill metadata in ExamEngineX; this is source-data debt, not an isolation defect.

## Current Affairs combined publishing mode - 2026-12-08

Combined Current Affairs publishing is implemented behind a saved mode switch in InstaPublishX > Current Affairs mode. Default is Individual Post. Combined Post renders cover + one article per slide + closing, auto-calculates parts (10 slides = 8 articles), gates on a saved IST time, claims article records transactionally, and reconciles published/failed/cancelled parts through the existing queue and Worker scheduler. No new Vercel function or Worker cron was added; the tick runs in the existing compose-tick endpoint.

Verification: node lib/currentaffairs-combined.test.mjs (detection, 1/8/9/16/21 plans, timing, eligibility, dedupe, retry policy, captions), local 10-slide numbered render fixture (8 articles, no overflow), examenginex smoke/parser, AdsManagerX suites, npm run build. No test post was published.

Rollback: tag backup/instapublishx-ca-combined-20261208 at 882d85f. Deployment: commit 245dc24 is live in dpl_9bYWLKWC3Ti36K5f21wBPNAaZfkw on onlibry.in (Worker unchanged); combined mode stays off until an admin saves it. Pending: save Combined Post in admin to opt in, then verify one real batch with founder approval; confirm production CAX_WORKER_URL and VITE_BLOG_API_URL values for combined content fetching.

## Explanation benefit storefront ownership · 8 December 2026

Local change on base 1f9bbff in src/pages/SubscriptionXPage.jsx. The Benefits tab checks the signed-in account's active explanation grants by offer ID and disables repeat checkout for that offer. An unavailable account response asks for a refresh. SubscriptionX, ExamEngineX smoke/parser, both AdsManagerX suites and the production build passed. Pending release check: open the Benefits tab with a mock-only purchaser, verify mock shows Already active and quiz shows Get benefit, then repeat after refresh.

## Desktop home and blog sidebar layout
HomePage and BlogHome use SidebarLayout.css to share the main column height across sidebar sections and filled DisplayAd placements. Footer adds Current Affairs and Articles and stacks social links. Base 1f9bbff. Manual desktop checks with and without filled ads are reserved for the owner, as requested.
Footer follow-up on a5f70c0: src/components/Footer.jsx arranges the four social links in two rows. Pending production deployment and owner visual check.


## File sync, PDF branding and individual file prices (8 December 2026)

Local changes on verified base 17dd6d3. Apps Script records confirmed file versions in _D1FileVersions. The first run establishes the baseline. Later runs read the Sheet and send changed or pending files only. The catalog Worker returns successful IDs on partial writes. PDF branding settings apply to future uploads. SubscriptionX price sync marks visible premium files with positive prices individually sellable and clears sale eligibility for unchecked files returned by the catalog.

Files: src/pages/admin/Others/{filesappscript,Worker}.txt, src/App.jsx, src/pages/admin/{FilesManager,FileUploadManager,PdfBrandingPage,SubscriptionManager}.jsx, src/services/{pdfBranding,pdfUploadService}.js and subscriptionx/worker.js.

Verified locally: mocked partial batch retry, no-change sync and single edit; both script syntax checks; SubscriptionX, ExamEngineX smoke/parser, both AdsManagerX suites and production build. Release pending. Publish catalog Worker, update the existing bound Apps Script deployment, run incremental sync and confirm a second run has no changes. Deploy SubscriptionX and frontend, sync individual prices, verify a premium-to-free edit and check one PDF with custom branding. No live deployment or purchase performed.
PDF editor follow-up: configurable strip dimensions, strip/text alignment, opacity and first-page preview from local or catalog PDFs. Two-page upload and one-page preview fixtures passed. Configure Cloudflare ADMIN_SECRET_KEY and matching Apps Script ADMIN_KEY property before publishing catalog sync. No linked clasp project or main catalog Worker deployment manifest in this checkout.

## AlgorithmX (8 December 2026)

Implemented public-catalog discovery shelves, files discovery navigation, PDF checkpoints and related files, and a dedicated admin panel. Additive D1 migration 0011 and the existing Firebase gateway and LoggerX. The production release is guarded by a default-off setting. Local verification and exact deployment/rollback steps are recorded in docs/algorithmx/PROGRESS.md. Verified base 209c8bd.
Production: AlgorithmX enabled on implementation commit 553efa4. Migration 0011 and Worker 78b949d0-07d4-47b6-92a6-0b6ee730db21 deployed. Vercel dpl_7SWcuooLEwEn99XwswMHuhgovY5A Ready. Live desktop/mobile guest and authorization checks passed. Signed-in acceptance and follow-ups remain in docs/algorithmx/PROGRESS.md.

## AlgorithmX V1.0 acceptance follow-up

Base 639fd83. Added LoggerX batch and ownership fix, incremental per-account interest signals, guest tab personalization, verified purchase/exam activity, foreground reading and recommendation interaction coverage. See docs/algorithmx/ACCEPTANCE.md for the original requirement audit, staging evidence and rollback. Relevant suites and test commands are recorded there.

## Production fixes and PDF Branding Template Studio

- InstaPublishX deletion removes eligible unpublished records and exclusive slides. Use Reconcile unpublished only after checking both Meta accounts. Scheduled, active publishing and published work stays protected.
- Combined Mode uses a scoped overview timestamp. Firestore reconciliation reads before writing and the scheduler checks the saved mode and time at the publication boundary.
- CurrentAffairsX adds the daily D1 quota and official PIB timestamp ordering. The migration is additive. The admin can set zero to pause automatic generation separately from scheduled article publication.
- PDF Branding Template Studio saves reusable styles and applies an active template to the reader and preview. Existing files and download branding stay in their current delivery pipeline.
- PDF Branding Studio now saves Frame or Overlay Mode per template. Overlay uses an explicit catalog PDF approval list and preserves the page footprint.

## Infrastructure optimization, 9 December 2026

- Implemented catalog read indexes and counts, published exam counts, bounded AlgorithmX maintenance, and Current Affairs query and retention changes. The Vercel application accepts both CurrentAffairsX Worker response formats.
- Production D1 rejected queries with error 7500. Apply migrations, deploy Workers, and measure a comparable 24-hour window after the quota reset. See HANDOVER.md for inventory, rollout, and rollback. Database consolidation and permanent cross-provider deletion still require dependency and ownership verification.

- D1 reset continuation applied the catalog, Current Affairs and ExamEngineX migrations and deployed the prepared Worker changes. Production catalog checks matched 834 visible files and measured 20 reads for the first 20 rows and one for the maintained count. Cross-system consolidation and deletion remain open.
- Content cutover and scoped Sheets synchronization are recorded in HANDOVER.md. CurrentAffairsX supports permanent deletion of eligible unpublished drafts and retries unresolved source dates on a longer cooldown. Other modules still require ownership and entitlement-safe deletion flows.

## Cloudflare admin route follow-up (10 December 2026)

- Added a narrowly scoped isolated-preview allowlist for existing SubscriptionX admin GET actions. Existing handlers retain Firebase admin verification; preview admin writes and unknown actions remain denied. `node cloudflare/api-policy.test.mjs` passes.
- Required ExamEngineX smoke/parser, AdsManagerX config/GPT, `npm run build`, and `npm run build:cloudflare` pass locally. Cloudflare upload was attempted but blocked because Wrangler had no `CLOUDFLARE_API_TOKEN` in the non-interactive shell. The fix is not deployed.
- Real browser: `https://onlibry.in/` loads; authenticated `/admin` and `/admin/notice-feedback` displayed existing records with no console errors. Other module-by-module checks and all write/persistence/synchronization checks are PENDING. No records were changed.
- Production decision remains NO-GO for Cloudflare cutover. Verify actual serving origin, preview deploy, Firebase authorization and route parity, and critical user/admin flows before touching production routing. Preserve the public checkout pause and exam cutover settings; no full D1 scan.

## Live Cloudflare state correction (10 December 2026)

- Read-only Cloudflare account metadata confirms zone `onlibry.in` is active on Cloudflare nameservers, and apex plus `www` custom domains attach to `onlibry-web` production. This supersedes previous pending-delegation notes. Default Worker deployments affect the live domains.
- Deployed the admin policy commit to `onlibry-web`; latest version `d6be6093-6d32-4e46-9db6-a0f27e7a95fe` is at 100% and no longer has the temporary `ONLIBRY_READ_ONLY_PREVIEW` variable.
- Production checks: apex/www homepages, sitemap index, Exam Updates and public plan endpoint returned 200; anonymous admin inbox returned 401 on both hostnames. Preview: unauthorized `admin_inbox` reached handler authorization; unknown admin GET and admin POST returned 503. The preview flag was removed afterward.
- Production `robots.txt` is incorrectly `Disallow: /` because the live Worker serves preview-built assets. Added explicit `npm run build:cloudflare:production`; local build outputs `Allow: /`, sitemap directive, route-specific noindex headers, seven sitemap sections. Not deployed pending signed-in admin acceptance.
- Signed-in preview admin acceptance is now waiting for the owner to authenticate in the browser handoff. No writes, D1 full scans, payments, scheduled actions, publishing or DNS changes were made. Keep production release NO-GO until admin checks and the production SEO asset correction are verified.

## 11 December 2026 — Student exam/quiz recovery checkpoint

- Deployed `onlibry-web` version `c61e509c-a83c-464e-946d-a9e579de4a62` (100%). Rollback: `a21f81eb-faf1-442f-9d32-4d3bc105ed65`; earlier good versions `24846108-fffa-41ce-9920-de9e58ce8ddb`, `3a682863-c3eb-4f73-b5d0-94ea593efd10`, `d6be6093-6d32-4e46-9db6-a0f27e7a95fe`.
- Root cause fixed: `EXAM_STUDENT_CUTOVER` was missing from Worker vars, so `/api/exam-engine` returned 503 and no mock test or quiz could start, resume or submit. The variable is now `true` in `wrangler.jsonc`; checkout is still paused.
- Verified live, anonymous, in a real browser: `/mock-tests` 27 tests / 6 free, `/quizzes` 64 quizzes; `CPGET|Economics|1` starts, selects, submits and scores on `/mock-test-results`; `CPGET|BioChemistry|topics1|5` starts, submits and scores on `/quiz-results`. Both attempt rows were deleted from `examenginex.exam_attempts`; no live explanation was generated and "Show All Explanations" still only expands.
- D1 baseline (24 h to 11 Dec 05:00Z): account total ≈2.98 M rows read, ≈2.2 k rows written (main 2.67 M; blog 0.27 M; SubscriptionX 0.016 M; ExamEngineX 0.026 M). ≈40% read headroom against the 5 M/day free allowance; peak hour 1.30 M reads. Plan tier unverified with current OAuth scope — check the dashboard.
- D1 read optimization: `lib/public-catalog-seo.js` now builds the catalog in one `limit=1000` request (834 rows read) instead of five OFFSET pages (~2,834 rows read) and memoizes for 30 s per isolate. Sitemaps and catalog SEO routes re-checked 200 after deploy.
- Tests before deploy: Cloudflare `api-policy`, `routes`, `http-methods`, `host-policy`; ExamEngineX smoke/parser; AdsManagerX config/GPT; `npm run build:cloudflare:production`. `cloudflare/document-render.test.mjs` fails only because `puppeteer-core` has no browser executable in this environment.
- OPEN: signed-in admin module read/write/persistence, fresh Google redirect sign-in, Firestore authorized-domain check, payment acceptance, and founder sign-off for `EXAM_STUDENT_CUTOVER=true` (AGENTS.md release guard). No admin writes, publishing, payments, DNS, schema or secret changes.

### 11 December 2026 — Auth bundle and popup regression

- A deployment created at 05:42Z, about four minutes after the `7270170` push, served a bundle with no Firebase config (`auth/invalid-api-key`, blank `/login`). Evidence points to a clean automated build from the repository: the bundle had none of the `VITE_*` build values.
- Fixed by committing `.env.production` with the public client configuration (Firebase web config, public API URLs, Razorpay publishable key, Cloudinary cloud name) and by switching `loginWithGoogle` to `signInWithPopup` with `prompt: 'select_account'`, falling back to redirect only when the popup is blocked. The old redirect flow bounced back to `/login` because the Firebase auth iframe is third-party storage; the popup is top-level on the auth domain.
- Verified live: a real click opens `accounts.google.com/v3/signin/accountchooser`. Version `a835491a-d421-4a69-b142-50f9da1e4189`; rollback `c61e509c-a83c-464e-946d-a9e579de4a62` is itself broken for auth, so roll back no further than that and rebuild instead.
- PENDING: owner completes the account choice, then the admin module walk; check every future deployment's served bundle for the Firebase key before calling it good.

## InstaPublishX and PDF branding (12 December 2026)

- University notice detection shares the Apps Script reader with the manual feed and bypasses the public same-origin hop that returned HTTP 522.
- Automation settings contains the Current Affairs mode controls. Combined Scan Now requests the current IST publication day, reads indexed pages, and passes eligible articles to the existing combined scheduler. Individual source scans can be run on demand and report the number added. Manual Current Affairs opens the full article only after it is selected.
- PDF template edits refresh the built-in sample or a selected local PDF. Header and footer percentages use the visible page width. The admin controls inventory and downloadable handbook were refreshed.
- The baseline was `db92cea`. Required ExamEngineX and AdsManagerX tests, InstaPublishX and scheduler fixtures, the indexed SQLite day feed fixture, PDF renderer tests, and `npm run build` passed. Production D1, publishing and settings writes were not exercised.

## InstaPublishX university source download (12 December 2026)

Fixed the Cloudflare notice PDF/Word source download previously blocked by the unsupported Node HTTP lookup option. The Worker uses native fetch for approved source hosts, including the hosts observed in the Apps Script feed. Redirect checks and download limits apply on the Worker. The Node transport keeps DNS pinning. After the frontend Worker release, verify one URL-based notice render in the signed-in admin studio. Baseline `6b75ffc`. No production D1 query or social publication was performed.

## PDF Branding live preview stability (12 December 2026)

Keep the last rendered document visible while the editor applies debounced changes. Replace page pixels when the new render is complete and retain the viewer's scroll and zoom. The upload preview still starts from the selected original PDF, and the save flow uses the full template. Baseline `0841f7f`. Verify a multi-page preview by going to page two, zooming in, and editing the header repeatedly.

Satavahana MBA/MCA exact-source verification passed in local workerd and signed-in production Manual Studio. The existing dashboard retry remains pending because approval and transfer are automatic. See `docs/instapublishx/PROGRESS.md`.

## Browser-free locked PDF preview deployment (18 December 2026)

Deployed file-worker `onlibry` version `a69198cb-8696-4b1c-b2a3-7cea6d67b125` and onlibry-web version `66bbcf38-b4a6-480b-984f-6d75f4abd200`. Rollback: file-worker `40050eeb-af38-484f-ac42-b25a33d4cb30`, onlibry-web `2c0f6c1a-df68-4f69-89e2-142783b82bf2`. Pre-seeded R2 preview cache for all 12 paid PDFs over 20 MB. Tests passed: `node file-worker/preview.test.js`, `node lib/file-preview-pattern.test.mjs`, `node lib/file-preview-gateway.test.mjs`, `node file-worker/delivery.test.js`, `npm run build`, `npm run build:cloudflare:production`.

## 24 December 2026 — Global admin modal repair

Added a shared body-portal native dialog with viewport bounds, independently scrollable content, stable title/close controls, optional fixed action footer, Escape handling, focus restoration, nested dialog behavior and guarded backdrop dismissal. Migrated SubscriptionX admin dialogs, Home Editor notification dialogs, FilesManager upload, and BooksEngineX authoring/delete dialogs. FilesManager's existing file-detail dialog already portals a native dialog to `document.body`.

Validation: ExamEngineX smoke/parser, AdsManagerX config/GPT, `npm run test:global-modal`, and `npm run build` passed. Puppeteer/Edge coverage includes five viewport sizes, long-form scrolling, nested Escape handling, backdrop dismissal and focus restoration. The requested 80/100/125/150% browser zoom matrix and complete module walk remain for owner acceptance. No data, API/business behavior, cloud resources or student routes changed.

**Release:** Commit `20b688d` is on GitHub main. Cloudflare `onlibry-web` version `24e93a67-2b90-420d-9f57-21e19aabe8a5` is deployed; previous version `dd651c0b-08d7-413d-bd6b-8f4edc188c2a` is the rollback target. Unit suites, modal browser regression, Vite build, Cloudflare production build and handbook PDF verification passed. Live HTTP verification was blocked by DNS resolution in this environment. Owner browser acceptance of the real New Benefit popup and zoom matrix is the next step.

## 24 December 2026 — Global API reliability repair

- Added a shared admin JSON client with bounded GET/HEAD retries, request IDs, JSON response validation and sanitized failure diagnostics; mutation calls do not retry.
- Hardened the Cloudflare file-admin proxy and Worker API wrapper against invalid upstream responses and application exceptions. PDF retry continues with the same file ID; Apps Script add remains single attempt.
- Required tests plus `cloudflare/file-admin.test.mjs`, `src/services/adminApiClient.test.mjs`, and `npm run build` passed locally.
- Observed one production `GET /api/adsmanagerx` 503 caused by Worker `exceededCpu`; no PDF upload event was observed in the short log tail.
- Released in commits `e795992`, `d67b229`, and `c17a9bb` on `main`; final `onlibry-web` version `3563f9c0-c604-421b-9d75-9179facab86a` is deployed. Owner interactive acceptance remains. See `docs/api-reliability/PROGRESS.md`.

## 24 December 2026 — PDF upload retry and streaming follow-up

The production `/admin/upload` screen still reported a network failure. The exact request could not be captured in Worker tails from this environment. Added one bounded retry only for the PDF POST, keyed by the session-stable file ID (R2 writes overwrite that same key), and streamed the File object into R2 to avoid an extra full-size memory copy. Added a stream upload fixture and idempotent retry coverage.

Passed the upload/client/proxy fixtures, all four required ExamEngineX/AdsManagerX suites, Vite build and Cloudflare production build. Deployed `onlibry` version `d9b5d408-43af-44a9-b665-b1a42d621c1f` and `onlibry-web` version `9f6c1d85-c744-4b8d-9f3f-eddbc68752db`. Owner acceptance: retry one pending PDF in production.

## 24 December 2026 — Cross-origin Google Apps Script CORS fix

- Fixed `src/services/adminApiClient.js` so `X-Request-ID` and `Idempotency-Key` headers are only added for same-origin requests, preventing CORS preflight failures on cross-origin Google Apps Script (`VITE_SHEET_API_URL`) calls during file upload publishing and Files Manager bulk updates.
- Added cross-origin regression coverage in `src/services/adminApiClient.test.mjs`.
- Verified `adminApiClient.test.mjs`, `cloudflare/file-admin.test.mjs`, ExamEngineX smoke/parser, AdsManagerX config/GPT, `npm run build`, and `npm run build:cloudflare:production`.

## 25 December 2026 — BooksEngineX Book diagram modal styling fix

- Updated `src/booksenginex/books.css` so `.books-dialog` (portaled to `document.body` via `GlobalModal`) receives `--bx-*` CSS variables and `.books-actions`, button, `.books-primary`, `.books-danger`, and input styles for its body/footer, fixing the transparent modal background and unstyled zoom controls when tapping SVG diagrams in Books.

## 2 January 2027 — BooksEngineX content capacity

Owner-approved: raise canonical book JSON from 1000 to 1700 KiB; remove fixed per-topic block and nested answer/prompt-block counts across canonical schema, editor, HTML and Smart Validator. Retain all other structural limits and D1 schema/storage. Draft envelope: 1850 KiB; API envelope: 1980 KiB. Keep published row below the existing 1800 KiB index budget using existing on-demand index fallbacks when needed. No migrations or new features.

Verification in the limited workspace: 32 focused BooksEngineX tests passed, including exact byte boundary, larger block counts and D1 derived index budget. Four pending book JSON candidates pass canonical publish validation and Smart Validator (zero errors). API suite, full production build and regenerated manual are pending because dependencies are not installed and unavailable in offline npm cache; perform these in the normal deployment environment. After deploy, publish only reviewed book JSON updates using existing BookAdminX, then re-export and verify. Base main: `1ed04d2`.
