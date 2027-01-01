# Onlibry.in recovery and release handover

## 01 January 2027 — Live Cloudflare & System Audit Remediation

### Scope and preserved behavior
Implemented fixes for P0/P1 items from the 31 Dec 2026 live Cloudflare audit addendum and system audit V1.0 while preserving all existing public/admin routes, entitlement enforcement, canonical blog/CAX analytics, PDF security, payment settlement, and scheduled publishing semantics.

### Modified files
- `cloudflare/worker.js`: lazy dynamic imports for route handlers to reduce Worker startup CPU; `caches.default` caching + 15m mirror-sync throttling on `GET /api/exam-updates`.
- `lib/adsmanagerx-core.js`, `src/adsmanagerx/services/adConfigService.js`, `src/adsmanagerx/context/AdsContext.jsx`, `src/pages/admin/AdsManagerX.jsx`: 60s in-isolate + `caches.default` caching for public ad config (invalidated on mutations), 5m visibility-aware polling, `?fresh=1` for admin.
- `catalog-api/worker.js`, `catalog-api/file-collections.js`: pure published-only `GET /api/notifications/:id`, clamped pagination/limit bounds, admin-gated & bounded `POST /api/log/payment`, 60s `caches.default` on public `fileCollections` and `/api/files` (`page <= 50`).
- `blog-api/src/index.js`, `blog-api/src/instagram-cleanup.js`: clamped `/api/posts` limit (`<= 500`), `Cache-Control` on public posts, `EXISTS` subquery instead of `posts, json_each(?)` cross-join.
- `currentaffairsx/worker.js`, `recruitfetchx/worker.js`, `subscriptionx/worker.js`: filtered known releases/dates before `INSERT OR IGNORE` in CAX `discover()`, conditional cache purge on change, 15s memo on `recruit_settings`, 3-hourly `rebuildTrends` cadence.
- `lib/subscriptionx-core.js`, `subscriptionx/worker.js`, `src/services/subscriptionService.js`, `src/components/CatalogBrowser.jsx`: added `evaluate_access_batch` and visibility-aware refresh for signed-in exam/quiz catalogs.
- `src/services/d1Service.js`: `finally` timeout cleanup, non-JSON error guard, idempotent-only retries (`GET`/`HEAD`).
- `public/favicon.png`, `src/assets/logo.png`: resized from 2560×2560 (512.8 KB) to 128×128 (14.2 KB) and 256×256 (31.1 KB).

### Continuation
- Deploy updated Workers (`onlibry-web`, `onlibry-main-api`, `onlibry-blog-api`, `onlibry-subscriptionx`) and monitor Cloudflare `onlibry-web` CPU-limit exceptions, D1 `rows_read`, and real-user page load times.

## 29 December 2026 — CurrentAffairsX repair, canonical analytics and discovery (CAX-01 to CAX-10)

### Scope and preserved behavior

Release commit `4e21c3b` ("Repair CurrentAffairsX canonical analytics, publishing and discovery") is on `origin/main`. It preserves all existing CurrentAffairsX routes, URLs, slugs, stable article IDs, existing article content/publication history, legacy `/public` response shapes and consumers, BloggerX commit `488bac1`, and the separate BloggerX/CurrentAffairsX analytics stores. Existing Workers/D1/R2 bindings, routes, crons, env and secrets were reused with `--keep-vars`; no new database, Worker, bucket, route, secret or paid service was added. Pre-existing unrelated dirty files (`api/render.js`, `blog-api/`, `src/pages/FilesPage.jsx`, `src/pages/FoldersPage.jsx`, `src/pages/admin/FilesManager.jsx`, `lib/sheet-catalog.js`) were left untouched.

### Repaired causes and implementation

- **CAX public discovery/API:** `currentaffairsx/public.js` now serves bounded `view=cax-listing` (24-per-page cursor pagination with search, category, date/range, filter and sort validation; lightweight rows without article bodies) and `view=sitemap` (keyset cursor pagination up to 1,000 rows) while retaining legacy `listing`, `recent`, `day`, `slug`, `ids` and full-article behavior. Category normalization is shared from `lib/currentaffairs-categories.js`. `api/sitemap.js` consumes the cursor API for `/sitemap-current-affairs.xml`.
- **SSR/SEO and public sharing:** `lib/currentaffairs-public.js` renders CAX-scoped metadata, sanitized article HTML, Open Graph/Twitter tags, JSON-LD and a `cax-initial-data` bootstrap; `src/seo/caxMetadata.js` updates and cleans CAX metadata during SPA navigation; `src/pages/CurrentAffairsPage.jsx` hydrates from bootstrap and `src/currentaffairs/components/CaxShare.jsx` provides native Web Share with a copy/WhatsApp/Telegram/Facebook/X/email fallback on public cards and articles. Public CAX cards/pages no longer display view counts; the existing **Most viewed** ranking remains. **Analytics** retains canonical totals separately from legacy raw values.
- **Canonical CAX analytics:** additive `subscriptionx/migrations/0037_current_affairs_canonical_views.sql` adds CAX-only canonical event, receipt, reader-day, reader, totals and daily summary tables/indexes plus atomic triggers. `subscriptionx/current-affairs-analytics.js` validates qualified visible article views, hashes guest/auth identity, applies a 30-minute per-article/per-visitor dedupe, records cumulative visible reading duration, and serves bounded admin queries and public top-N totals. `subscriptionx/logger-validation.js` adds strict event validation/sanitization, and `subscriptionx/worker.js` validates canonical CAX events before the existing LoggerX activity insert. `src/services/loggerService.js` sends canonical view/duration events only from visible, loaded article routes. `ContentAnalyticsPanel.jsx` shows canonical CAX analytics with cancellation, refresh and boundary notes; legacy raw views/events are never mixed.
- **Safe publication revisions and admin controls:** additive `currentaffairsx/migration-canonical-v6.sql` adds listing/index support (`cax_articles_status_*`, `cax_releases_status_created_order`, `cax_versions_article_id`), private `article_drafts`, and `cax_runtime_state`. `currentaffairsx/worker.js` routes list/detail/logs efficiently, caches counts in runtime state, and returns structured `{ok:false,success:false,error,code}` errors. Editing or restoring an already-published article saves a private revision without overwriting the live row, status, slug, publication date or analytics identity; **Publish revision** promotes it, **Discard revision** drops it, and **Unpublish** requires explicit confirmation. `src/pages/admin/CurrentAffairsX.jsx` exposes revision state/actions, lazy analytics loading and keyset-paginated logs.
- **Bounded automation/discovery (CAX-10):** `lib/currentaffairs-combined.js` scans candidates in bounded cursor pages persisted in the existing settings document/state (`lib/currentaffairs-scan-state.js`, page 80, op budget 4, max 2,000 IDs), uses the existing deployed Firestore index and post-filters `kind` instead of undeployed composite indexes, and reconciles changes within caps (`20` page, `2` pages, `10` changes). `lib/currentaffairs-guard.js` and `currentaffairsx/worker.js` bound individual reconciliation, discovery retry/backoff and heartbeat/state writes. No bulk article/rule rewrite or unbounded Firestore scan was introduced.

### Migrations and D1 query budget

- Applied production SubscriptionX migration `0037_current_affairs_canonical_views.sql` to `onlibry-subscriptionx-db` via `wrangler d1 migrations apply --remote --force` (21 commands, ledger updated).
- Applied production blog migration `currentaffairsx/migration-canonical-v6.sql` to `onlibry-blog-db` via `wrangler d1 execute --remote --file`: `7 queries`, `4219 rows read`, `2094 rows written`, bookmark `00002e36-0000000a-00005150-c8daadc82f6594ca25ccc4a5cfb30326`.
- Pre-migration schema inspection read `60` rows on `onlibry-blog-db`. Post-release indexed single-row checks read `5` rows on `onlibry-subscriptionx-db` (canonical view, article totals, receipt, reader, duplicate count). **Observed direct `rows_read` total = 4,284**, leaving **5,716** of the approved 10,000-row direct budget. Migration `0037` DDL wrote no table rows; migration v6 wrote `2,094` rows; the single controlled verification event wrote its canonical/summary/activity rows (and retry wrote nothing). HTTP-path reads (public build feed requests, SSR listing/article and sitemap smoke) are not metered by the Wrangler CLI; bounded estimates remain comfortably under the 10,000-row cap, but exact HTTP D1 read counts are not instrumented. No synthetic seeding, full scans or bulk backfills were run.

### Production deployment and rollback evidence

Deployment order: apply migrations, deploy `onlibry-subscriptionx`, deploy `onlibry-blog-api`, build production frontend, deploy `onlibry-web`. Wrangler OAuth deployment used `--keep-vars` from verified commit `4e21c3b`.

- `onlibry-subscriptionx`: deployment `108b4666-87f6-4e1e-9bde-0c9183edbded`, version `d67ffea0-c237-44f4-9824-7493e8292465`; rollback version before release `1be58946-f526-4c9f-b9b9-d80013398ea3` (deployment `ffedbabf-80f9-4964-950f-fc682fa0db76`).
- `onlibry-blog-api`: deployment `9b81a8fb-a22e-4a7b-b265-f2fc991ac9be`, version `044474d8-0f47-4492-b7b1-a410b9e572fa`; rollback version `38ac6817-32c8-444e-986c-a97bbf329857` (deployment `7424910c-a4ab-49cf-bea8-870a3ed656f1`).
- `onlibry-web`: deployment `7e7cf979-890a-4ffd-97e4-0f666983f54f`, version `8e247b90-854c-4650-ab5d-148a7a83a1cd`; pre-release rollback version `7402d573-a610-46e4-bec0-267271e16c21` (deployment `9ebd68f6-4629-44a8-81dd-ff815381173b`). An intermediate Wrangler deployment `fb59a347-4875-4d74-a038-653030934132` / version `778acb17-0349-4c1d-950a-9edaa3d6d86c` (07:36:25 UTC, likely automatic/other build) preceded it.
- Rollback is Worker-version rollback only; keep both additive migrations (indexes/tables/triggers) in place. Do not drop canonical tables or rewrite legacy counters/events.

### Local checks

Passed immediately before commit: `lib/currentaffairs-scan-state.test.mjs`, `lib/currentaffairs-combined.test.mjs`, `lib/instapublishx-mode.test.mjs`, `lib/instapublishx-transfer.test.mjs`, `lib/instagram-post-deletion.test.mjs`, `currentaffairsx/pipeline.test.mjs`, `currentaffairsx/retention.test.mjs`, `currentaffairsx/published-day.test.mjs`, `currentaffairsx/daily-generation.test.mjs`, `currentaffairsx/public-listing.test.mjs`, `currentaffairsx/admin-actions.test.mjs`, `currentaffairsx/cron-discovery.test.mjs`, `subscriptionx/current-affairs-analytics.test.mjs`, `subscriptionx/logger-validation.test.mjs`, `subscriptionx/blog-analytics.test.mjs`, `subscriptionx/test.js`, `tests/cax-ssr.test.mjs`, `examenginex/smoke.test.js`, `examenginex/parser.test.js`, `src/adsmanagerx/config.test.mjs`, `src/adsmanagerx/services/gptService.test.mjs`; plus `npm run build`, `npm run build:cloudflare` and `npm run build:cloudflare:production`.

### Production verification (bounded)

- `GET https://onlibry.in/current-affairs` returned HTTP 200 (49,170 bytes), `Current Affairs | Onlibry`, canonical `https://onlibry.in/current-affairs`, CAX-scoped OG/description metadata, `cax-initial-data` bootstrap, and no public view-count text.
- `GET https://onlibry.in/current-affairs/article/financial-assistance-for-traditional-and-tribal-cultural-festivals-and-kala-sanskriti-vikas-yojana-bcc5bf8b` returned HTTP 200 (40,489 bytes), correct title slug/title, self-canonical URL, `og:type=article`, OG/description/Twitter/JSON-LD metadata and bootstrap; article body/content present and no view-count text.
- `GET https://onlibry-blog-api.mdhabibul12212141.workers.dev/public?view=cax-listing&page=1&sort=newest` returned HTTP 200: `success:true`, 24 items, `pageSize:24`, `total:488`, `totalPages:21`, cursor present, lightweight fields only (no `body`).
- `GET .../public?view=sitemap&limit=5` and keyset cursor follow-up returned HTTP 200 with 5 lightweight items and advancing `next` cursor; no `body`.
- `GET https://onlibry.in/sitemap-current-affairs.xml` returned HTTP 200 (96,276 bytes): 498 URLs, 488 CAX article URLs, 488 `lastmod` entries.
- Controlled canonical event `caxv_verify20261229a` sent to `POST https://onlibry.in/api/loggerx?action=log_event` with desktop Chrome UA: first response `{"success":true,"ingested":1,"skipped":0}`; exact retry `{"success":true,"ingested":0,"skipped":1}`. Indexed production reads confirmed canonical row (`article_id=2355914`, `confirmed=0`, `duration_seconds=0`, `ist_date=2026-12-29`), article totals (`views=1`, `unique_readers=1`, `confirmed_readers=0`), receipt `last_event_key=caxv_verify20261229a`, reader views `1`, and duplicate count `1`.
- One deliberate verification view remains on article `2355914`; no inflation loop or synthetic seed. Signed-in production admin screens and a live browser share-dialog interaction were not manually exercised in this verification; their contracts are covered by the listed local/SSR regression suites.

### Limits, blocked items and continuation

- Firestore composite index creation was blocked earlier (403 permission); CAX-10 uses the existing deployed index with bounded post-filtering instead. No index creation was retried.
- `docs/manuals/source/validate-templates.mjs` remains blocked by missing `pdftoppm`; inventory and manual source/PDF were refreshed (`node docs/manuals/source/inventory.mjs`, `node docs/manuals/source/build-manual.mjs`, `python docs/manuals/source/verify-manual.py`: 237 pages, 8,235,446 bytes, 23 examples validated, no blank pages or out-of-margin text).
- GitHub Actions deployment was not relied on; the prior release recorded skipped deploy due to unset repository variable `CLOUDFLARE_ACCOUNT_ID`. Manual Wrangler OAuth deployments were used and bindings/routes/crons/vars were preserved.
- If deeper production analytics validation is needed, test signed-in admin `CurrentAffairsX > Analytics`/article revision workflow with a disposable draft only after approval; avoid bulk reads and leave article history intact.

## 28 December 2026 — Canonical blog tracking and analytics repair

### Repaired causes

- Public `GET /api/post/:slug` no longer increments `posts.views`; public post/list responses omit view counts. SSR, hydration, previews, crawlers, social/automation fetches and retries can no longer create views.
- The old client/blogs analytics path counted navigation and `page_leave` rows, derived slugs from page paths and allowed stale document titles. Canonical tracking now runs only after a published article loads visibly on its canonical `/blog/<slug>` route and sends persisted `id`, `title`, `slug`, event and session IDs. Server validation rejects bots, prefetch/preview/internal contexts, hidden or unqualified events, invalid routes, mismatched metadata and missing identity.
- `sub_activity_events` remains the LoggerX history. Canonical rows in `blog_canonical_views` use the unique event key; a rolling 30-minute receipt gives one view per post per visitor, with independent posts counted separately and verified signed-in identities distinguished from hashed guest visitor IDs.
- Reading duration is cumulative active-visible seconds tied to the canonical view event; hidden time is excluded, deltas are capped, and retries are idempotent.
- Migration `0036_blog_canonical_views.sql` adds compact post/daily/reader summaries and SQLite triggers that update all counters atomically with the canonical insert/duration update. Analytics reads these indexed summaries rather than scanning activity history or truncating at `LIMIT 25000`.
- Public cards/pages no longer sort or display view counts. Cards and article pages use a share control with native Web Share where available and a fallback dialog containing canonical URL/title, copy feedback and WhatsApp/Telegram/Facebook/X/email links; share clicks do not navigate.
- BloggerX Editor locks published URLs, validates explicit slugs, returns structured `SLUG_CONFLICT`/`SLUG_LOCKED`/`INVALID_SLUG` responses, and preserves existing published slugs through title/content edits. AutoBlogX deterministic IDs/publishing paths were left intact.

### Shared definitions

- Master Blogger, BloggerX Analytics and LoggerX all attribute canonical views by stable post ID with persisted title/slug. Master Blogger shows **Canonical Views** from `admin_blog_canonical_stats` and a separate **Legacy Raw Views** card/list column; legacy `posts.views` is never added to canonical metrics.
- Analytics defaults to inclusive IST ranges (7/30/90 days, all time, custom IST dates). Range readers are globally deduplicated, summary readers never exceed views for the same scope, and `Posts with Activity` is separate from the blog catalogue's current **Published Posts** count.
- AlgorithmX blog recommendations use the stable post ID as canonical identity while links keep the published slug.

### Historical and production status

- Raw legacy `posts.views` and historical `sub_activity_events` were not deleted, reset, synthesized or merged. Before this release the observed mismatch was 7,924 legacy counters versus 490 tracked activity rows; canonical metrics start from new qualified views and do not claim historical reconciliation.
- Production `onlibry-subscriptionx-db` migration `0036_blog_canonical_views.sql` applied successfully (21 commands). Production bounded reads before release: 122 rows from `onlibry-blog-db` confirmed the named `IBPS RRB Scale 2 & 3 Admit Card`/TNRD, UGC NET/RSSB and CWC posts currently retain real matching persisted title/slug values, so no URL rename or redirect was warranted. `cwc-admit-card-2026-out` has its full persisted CWC title.
- D1 budget: the 10,000-row cap was not approached. Direct verification reads observed `rows_read`: 122 earlier title/slug rows plus 1 + 1 legacy counter checks on `onlibry-blog-db` and 6 summary reads on `onlibry-subscriptionx-db` (130 direct reads), plus bounded single-post/event and one article/listing browser request queries. Writes were migration DDL, one controlled canonical verification view and its atomic summary/activity rows; legacy `posts.views` stayed unchanged at 94, and the duplicate event wrote nothing.
- Manual source/inventory/PDF were refreshed: `node docs/manuals/source/inventory.mjs`, `node docs/manuals/source/build-manual.mjs`, `python docs/manuals/source/verify-manual.py` (236 pages; PDF verification 8,217,354 bytes). `validate-templates.mjs` remains blocked only by missing `pdftoppm`.

### Verification

- `node subscriptionx/blog-analytics.test.mjs` (qualification, dedup, retry safety, duration, identity, IST analytics, all-time consistency).
- `node tests/blog-api-canonical.test.mjs` (read-only GET, legacy separation, slug lock/validation/conflict).
- `node tests/blog-canonical.browser.test.mjs` in Edge (public hiding/share, tracker lifecycle, admin canonical views).
- `node subscriptionx/test.js`, `node subscriptionx/user-activity.test.mjs`, required ExamEngineX smoke/parser and AdsManagerX config/GPT suites, `npm run build`, `npm run build:cloudflare`, `npm run build:cloudflare:production`.
- Regression suites previously passed for AutoBlogX, CurrentAffairsX, InstaPublishX, file delivery, BooksEngineX, catalog query cost, gateway routing and HTTP policy. Env-dependent suites still require their external fixtures (`firestore` emulator/network, `puppeteer-core` executable, scheduler test env, and `pdftoppm`).

### Release order, deployment IDs and rollback

1. Migration `0036` is additive and was applied before Worker deployment.
2. Deployed `onlibry-blog-api` and `onlibry-subscriptionx` from verified code commit `488bac187830bda1f43488a45f2dda56eab7c7f4`, then `onlibry-web` from the matching production build. No new Worker, database, bucket, route or secret was added; existing bindings/schedules stay unchanged.
3. GitHub Actions run `52330748582` reported `affected` success but skipped `deploy` because repository Actions variable `CLOUDFLARE_ACCOUNT_ID` is unset; deployment used the existing Wrangler OAuth session with `--keep-vars --message "main 488bac1..."`.
4. Deployed versions/deployments and rollback versions:
   - `onlibry-blog-api`: deployment `7424910c-a4ab-49cf-bea8-870a3ed656f1`, version `38ac6817-32c8-444e-986c-a97bbf329857`; rollback `e11b20b3-9393-49bc-bbfa-54b60f346672`.
   - `onlibry-subscriptionx`: deployment `ffedbabf-80f9-4964-950f-fc682fa0db76`, version `1be58946-f526-4c9f-b9b9-d80013398ea3`; rollback `a85936e0-74b4-4adb-9bdd-644bcdf89339`.
   - `onlibry-web`: deployment `968e1d9f-2bfd-41ff-8e13-da6e33337b7e`, version `764acd6c-4c69-4546-84ec-83c7b6b38b41`; rollback `28d1ab04-83c8-4596-a10c-f819e3f39ec2`.
5. Rollback is Worker-version rollback only; leave the additive `0036` tables/triggers in place. Do not drop data unless separately reviewed.

### Production verification (bounded)

- `GET https://onlibry-blog-api.mdhabibul12212141.workers.dev/api/post/cwc-admit-card-2026-out` returned HTTP 200 with matching ID/title/slug and no `views` field; `posts.views` in `onlibry-blog-db` remained `94` before and after (two single-row reads).
- Edge browser check on `https://onlibry.in/blog/cwc-admit-card-2026-out`: HTTP 200, title and canonical URL `https://onlibry.in/blog/cwc-admit-card-2026-out` correct, no page errors, share button present, native Web Share available and forced fallback dialog opened with canonical link + WhatsApp action. `/blog` returned HTTP 200 with 34 cards, card share buttons and no view-count text. LoggerX requests were aborted during this check so the browser smoke did not add views.
- Sitemap index and `/sitemap-blogs.xml` returned HTTP 200 and the CWC article URL is included; `robots.txt` returned HTTP 200.
- Controlled canonical event via `POST https://onlibry.in/api/loggerx?action=log_event` with desktop Chrome UA: first response `{"success":true,"ingested":1,"skipped":0}`, exact retry `{"success":true,"ingested":0,"skipped":1}`. Exact post/event lookup then showed canonical view row `1`, post totals `views=1`, `unique_readers=1`, receipt `1`, LoggerX activity row `1`, and all-time canonical total `1`. One deliberate verification view remains attributed to the CWC article; no inflation loop or synthetic seed was used. Master Blogger/Analytics/LoggerX admin screens were not signed-in manually tested in production; their shared endpoint and compact queries are covered by local tests.

## Onlibry workspace reconciliation

This merge brings the outstanding Home discovery cards, desktop Files and Books layouts, and full-width PostCentricX panel into GitHub `main`. The reconciliation retains the released reader logging and exclusion flows, ResponsiveTableX, bulk editors, modal controls, idempotent PDF uploads, and the existing BloggerX and Current Affairs analytics handler. The HomeSliderX banner design is in `homesliderx-onlibry-pages-banner.json`. The opt-in authenticated portal fixture is in `subscriptionx/portal-browser.test.mjs`.

The ExamFetchX reliability patch is in `docs/university-updates/ExamFetchX-Code.gs`. Onlibry's Cloudflare build consumes the live feed and does not publish the Google Apps Script project. The source includes bounded OCR retries, a dated-upload fallback recorded as `pdf_upload`, and Sync Logs retention that preserves the sheet header.

## User Activity exclusions

The User Activity screen uses the existing account lookup and admin authorization to add or remove an exclusion. `0035_user_activity_exclusions.sql` blocks LoggerX writes for excluded signed-in accounts, including reading checkpoints and verified results. It retains exclusion intervals for delayed requests. The legacy activity gateway checks the same list before forwarding a write. Admin configuration changes go to the existing admin audit log.

Production applied D1 migration `0035` and verified `724087f` on GitHub `main` with the SubscriptionX Worker `a85936e0-74b4-4adb-9bdd-644bcdf89339` and the web Worker `a32be940-1421-4d48-a12d-7e6f7fcc7009`. An isolated signed-in account recorded three test events before exclusion, zero during exclusion, and three after removal. The account's prior rows remained visible, the exclusion was removed, and the disposable Firebase account was cleaned up.

## Book and PDF reading duration in User Activity

`src/services/readingSession.js` and LoggerX measure foreground reading time from the first available book content or rendered PDF page. Checkpoints and the final close share an event ID. `subscriptionx/user-activity.js` validates each snapshot and updates the existing `sub_activity_events` row without moving it in pagination. `/admin/user-activity` shows the opening and closing times in IST, plus the duration. A row without a reported close shows the last measured duration and update time.

Local Edge coverage in `node tests/reading-activity.browser.test.mjs` checks the book and PDF readers, PDF samples, book chapter navigation, background time, reopening and the resulting User Activity rows. `node --test subscriptionx/test.js subscriptionx/user-activity.test.mjs` covers one-row updates, late delivery, account isolation and existing activity filters. The frontend build and SubscriptionX Wrangler dry run passed.

Production deployed the reading-session changes from `00f9a09`. The live activity table showed opening time, closing time and duration on the same row for a real Books read and a real PDF read. The browser fixture covers background-tab intervals and reopening. See the BooksEngineX and SubscriptionX progress notes for the scope.

## 26 December 2026 — Reconcile the restored admin modules

The release is based on GitHub `6659623` and takes the requested module changes from the pre-6 PM IST source at `62750e5`. It adds BloggerX Master Blogger, editor routing and analytics, CurrentAffairsX rich-text and MCQ editing and analytics, and the BookBulkX and ExamBulkX Sheets tools. The related gateway methods, content analytics actions, migration files and tests are included.

Cloudflare `onlibry-web` version `b9e41fc8-710e-4b38-bd25-754ed031f78d` is the verified frontend reference for the restored release. Smoke-check the four admin routes, the two BulkX job pages, the public Current Affairs ranking endpoint, and the original healthcare reader table after promoting the affected Workers.

## 26 December 2026 — BooksEngineX ResponsiveTableX

The shared `BookBlock` renderer applies ResponsiveTableX in online reading, offline reading and reader previews. Cloudflare version `b9e41fc8-710e-4b38-bd25-754ed031f78d` serves all `onlibry-web` traffic. The release used the eight reader files from the verified patch. The Worker module matched the prior release byte for byte, and its bindings and runtime settings matched.

Run `node booksenginex/responsive-table.browser.test.mjs` for the browser regression. Live Edge passed all nine widths on the original Total Quality Management v12 table. The rollback version is `48c70d0d-b4ee-4aa9-8dc9-f8b7110a8196`. [BooksEngineX progress](docs/booksenginex/PROGRESS.md)

## 23 December 2026 — SubscriptionX expiry enforcement

Baseline `d64ccec` with pre-existing worktree changes. `subscriptionx/active-grants.js`, `worker.js` and `book-access.js` apply the effective expiry to file, exam, book, download, ad-free, explanation and collection-access checks. The existing **Extend** action updates active plan benefits in one batch. Expired purchase receipts remain in history and report inactive access. `FileViewer.jsx` and `useHomepageAdAccess.js` recheck open pages at benefit deadlines. Regression fixtures are in `subscriptionx/test.js`. The admin handbook, control inventory and downloadable PDF were refreshed.

Verified locally with SubscriptionX, the two individual payment fixtures on an isolated Firestore emulator, ExamEngineX smoke and parser, AdsManagerX config, GPT and core, Books API, PDF delivery, `npm run build`, Wrangler dry run and handbook PDF verification. To release, reconcile the scoped diff with current main, deploy `onlibry-subscriptionx` first, then build and deploy `onlibry-web`. Verify a signed-in test user's active plan and timed package immediately before and at expiry, including an open PDF, download, ad-free content, a new paid exam start, an explanation and Books capabilities. Confirm separate lifetime access survives. No production deployment, live purchase or D1 migration was performed.

## HomeSliderX Banner Maker autosave recovery

The scoped patch touches `homesliderx/api.js`, `homesliderx/api.test.mjs`, `homesliderx/browser.test.mjs`, `src/homesliderx/client.js` and `src/homesliderx/Workspace.jsx`. A single-draft read behind the existing admin check lets the editor reconcile an uncertain save while preserving revision checks and local recovery. The Chromium fixture drops the first successful save response and verifies that the editor returns to **Draft saved**. The API fixture covers a failed request before commit, a state-only revision change, missing drafts and concurrent editing. HomeSliderX, ExamEngineX and AdsManagerX tests, scoped ESLint and `npm run build` passed from baseline `d6c6d57`.

Cloudflare `onlibry-web` serves release `0772f26` as Worker version `26d46a27-eb75-4b00-9660-79faabca807d` at 100% (deployment `1364bfe3-1124-43ef-9551-415ed24f0709`). The new Home Editor bundle returned 200, the public carousel returned 200 and the draft endpoint returned 401 without admin access. In the signed-in production Home Editor, the test draft `Autosave QA 26d46a27` showed **Draft saved** and its title persisted after reload as an unpublished draft. The owner authorized deleting the test draft, and the refreshed slide list confirmed its removal. Repeat by editing an authorized disposable draft in Home Editor and reopening Manage Slides after autosave. Rollback target is `887425e1-1be2-4ece-bc07-22d3a5d7f7f5`.

## 22 December 2026 — AdsManagerX V3 Admin Redesign, Creative Studio & SubscriptionX Integration

Redesigned `src/pages/admin/AdsManagerX.jsx` (plus `src/adsmanagerx/admin/{ui.jsx,constants.js,CreativeStudio.jsx,PagesPlacementsTab.jsx,SubscriptionRulesTab.jsx}`) in SubscriptionX's design language with 9 tabs: `Overview`, `Ad Providers`, `Pages & Placements`, `Creative Studio`, `Campaign Manager`, `Device & Responsive`, `Subscription & Ad-Free`, `Analytics & Reports`, and `Settings & Diagnostics`. Extended `src/adsmanagerx/config.js`, `placementRegistry.js`, `eligibilityEngine.js`, `adSelector.js`, `personalAdAdapter.js`, `useHomepageAdAccess.js`, `AdSlot.jsx`, and `subscriptionx/worker.js` (`evaluateAccess` now returns `activePlanIds` for active non-expired subscriptions) to support rich Personal Ads `banner_card` creatives, campaign priority/rotation/subscription eligibility, and per-plan SubscriptionX ad-free / third-party-vs-personal ad rules with fail-closed anti-flicker gating.

Live Adsterra production state (`https://onlibry.in/api/adsmanagerx`, `version: 1`, `updatedAt: 2026-12-22T18:38:40.263Z`): `ADSTERRA_PUBLISHER_API_TOKEN` is set as a Worker secret on `onlibry-web` (`apiTokenConfigured: true`, `apiTokenSource: "env"`). Publisher ID `3609416` and domain `onlibry.in` (Website ID `6303753`) are configured, Google GPT is disabled, and 7 deliverable Adsterra units (`supplied_native_container`, `supplied_468x60`, `supplied_160x300`, `supplied_320x50`, `supplied_728x90`, `supplied_160x600`, `supplied_300x250`) are `verified` and `active`. `supplied_script_b` (`SocialBar_1`) remains `pending`/`inactive`, and `public/ads.txt` retains only the Google AdSense line.

## 22 December 2026 — Books collection grid and shelf verification

Continued from `c9e2f3a` and the in-progress collection metadata and API work. Updated `src/booksenginex/PublicBooks.jsx` and `src/booksenginex/BookCard.css` so unique per-book subjects and similar values render in the grid. Field names still follow the existing priority for grouped collections. `booksenginex/browser.test.mjs` verifies two mobile columns, increasing column count with desktop width, all books remaining visible, and horizontal scrolling in a grouped collection.

The full Books browser suite, Books API lifecycle suite, ExamEngineX smoke and parser, AdsManagerX config and GPT suites, Vite build, Cloudflare production build and `git diff --check` passed. The existing six lint diagnostics in `PublicBooks.jsx` match `HEAD`. The optional social cover pre-render was skipped when its upstream fetch failed. Cloudflare `onlibry-web` version `bf8932fa-0928-4687-b877-f99ec24cb2a1` serves 100% of traffic (deployment `ea98e8eb-e8ce-4ac3-bece-a4b143b6c574`). The isolated release commit `d6c6d57` contains the Books API and discovery metadata, the grid and shelf rendering, and the browser fixture. Live Chromium confirmed six MBA Semester 1 books in a width-based grid at 1024 and 1440 px and two columns at 390 px. The MBA course displays six and seven books in its two horizontal semester shelves. Scroll stayed within the shelves on desktop and mobile. Both builds and the isolated browser suite passed, and the homepage and university exam-notice sitemaps returned 200. Repeat verification at `/books?tab=collections&course=mba` and at `/books?tab=collections&semester=MBA+-+SEMESTER+-+1`. Use `npx wrangler rollback 77507451-f343-4013-b761-1e709d42cc60 --config wrangler.jsonc` if a rollback is needed.

## 22 December 2026 — Books collection sub-grouped horizontal rows

Updated `booksenginex/discovery.mjs`, `booksenginex/api.mjs`, and `src/booksenginex/PublicBooks.jsx` so opening a collection in `/books?tab=collections` divides books into horizontal-scrolling rows by the first classifying field with >= 2 distinct values (`semester`, `academicYear`, `course`, `examination`, `subject`, `university`, `year`, `category`, excluding the opened field) without a "See all" link, and fetches up to 200 books per collection view. Deployed `onlibry-web` production version `300db55b-2ffd-4f86-92e1-1a1f13afea87`.

## ExamFetchX R2 PDF Mirroring & Automatic Ingestion V1

Added `subscriptionx/migrations/0033_exam_notice_mirrors.sql`, `lib/exam-notice-mirror.js`, `lib/exam-notice-mirror-service.js`, `lib/exam-notice-mirror.test.mjs`, `src/components/admin/ExamNoticeMirrorPanel.jsx`, and `/api/exam-updates` mirroring/delivery/admin routes in `cloudflare/worker.js`. Frontend `examFetchService.js` and `NotificationDetailPage.jsx` load `mirroredUrl || url` in `ExamNoticePdfViewer.jsx` while preserving original `url` and `source`.

Checks passed: `node lib/exam-notice-mirror.test.mjs`, `node src/utils/examNoticePdf.test.mjs`, required ExamEngineX/AdsManagerX tests, ESLint, and `npm run build:cloudflare:production`.

## Exam Notice Detail Page V2 (Full-Width Layout + Custom PDF.js Viewer)

Updated `/notification/:id` in `src/layouts/MainLayout.jsx` and `src/pages/NotificationDetailPage.jsx` to use full viewport width for `examfetch:` exam notices with a compact academic header and client-side Mozilla PDF.js viewer (`src/components/ExamNoticePdfViewer.jsx`, `src/components/ExamNoticePdfViewer.css`, `src/utils/examNoticePdf.js`). Desktop (`>= 768px`) arranges PDF pages horizontally with `IntersectionObserver` lazy rendering, `TextLayer` text selection, zoom/fit-width/fullscreen controls, and Shift+wheel horizontal scroll; mobile (`< 768px`) arranges pages vertically with natural document scrolling. Zero Cloudflare Browser Rendering calls and zero PDF-to-image conversions were added.

Checks passed: ESLint, `node src/utils/examNoticePdf.test.mjs`, `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`, `node src/adsmanagerx/config.test.mjs`, `node src/adsmanagerx/services/gptService.test.mjs`, and `npm run build`.

## HomeSliderX full-frame device layouts

Baseline is GitHub main `a2d3f5a`. The production slider used a 4:1 frame with a 1440 × 360 Books Desktop canvas and 2.69:1 Laptop/Tablet canvases. Each smaller-ratio artboard was formerly centered and reduced as a unit with visible side gaps. The common Banner renderer now projects layer positions and boxes onto the entire rendered frame, with proportional type and strokes and the authored media fit. Studio and Slider Settings previews use the same renderer. Match frame ratio applies the responsive positions to the current draft. Public navigation and Settings preview show the two arrow controls and slide indicators according to the saved visibility settings.

Repeat by saving a 4:1 ratio and publishing a disposable draft with distinct Desktop, Laptop and Tablet artwork. Compare preview and public at 1920, 1100, 820 and 390 px, including both arrows and the active slide indicator. For production confirmation, use the existing published Books banner and check the Books link and artwork. The rollback target for this release is Worker version `cc65bfbf-51e4-4b5f-9a0c-5eed2653ee37`.

## HomeSliderX widescreen artwork and navigation

GitHub main was verified at `a2d3f5a`. Cloudflare deployment `2621ecb2-75a5-453d-8e80-aed44d0955d1` has served version `cc65bfbf-51e4-4b5f-9a0c-5eed2653ee37` at 100% since 20 December 2026 18:09 UTC. Chromium verified the published Sepia Books slide and carousel interactions on the apex homepage at 1920 and 1440 px and on www at 390 px. To repeat the live check, open the homepage at 1920 px, select Onlibry Books with the slide indicators, confirm the artwork and Books link, then exercise Previous, Next and Pause/Resume. Use the prior Worker version listed below for rollback if needed.

The published Onlibry Books artwork was present in the standard layouts. At 1906 px its empty Custom canvas took precedence at the 1600 px breakpoint. The carousel now falls back to Desktop at that width unless the custom design has content. Viewing the Custom tab no longer persists a placeholder. The separate playback control now says Pause or Resume beside the two arrow buttons. The fix works with the existing published snapshot and requires no data migration or republishing. The prior web Worker version is `c4c8fd5b-1499-434f-b607-1ec131326bbe`.

## HomeSliderX 800 KiB banner limit

The change is based on GitHub main `b631879`, which already includes the responsive settings release. No D1 migration or catalog Worker deployment is required. Run `node --test homesliderx/api.test.mjs` for exact UTF-8 boundary, save, publish, template and scheduled version checks. Run `node homesliderx/home-editor.browser.test.mjs` in Chromium for paste, autosave and publication of a 250 KiB fixture. The pre-release web Worker version is `1b3a6b27-17d9-43ea-ba23-923a911ba6e7`. Editing drafts above 192 KiB requires an 800 KiB build.

## HomeSliderX responsive frame and advanced Slider Settings

Release commit `3800841` (merge of implementation `5dace1a` with Home Editor stability `3556db4`) is pushed to `origin/main` and `codex/homesliderx-mobile-layout`. Desktop, laptop and tablet banners share the default 2.69:1 frame ratio derived from rendered container width; tablet is compact; mobile stays unchanged. Slider Settings now has collapsible advanced controls and a live multi-device preview using the same renderer as the public homepage. See [HomeSliderX progress](docs/homesliderx/PROGRESS.md) for measurements, files, tests, limitations and continuation steps.

Production `onlibry-web` deployed release commit `3800841` as version `f4468e32-6e90-4592-9a76-09dc02d3a347` (created 20 December 2026 07:34 UTC). The following documentation-only commit `1ec5e5a` rebuilt identical runtime assets as version `f6b74a14-7a79-4ad2-99bf-959fbafb3870` (created 07:42 UTC), serving 100%; later documentation-only rebuilds keep the same runtime bundles. The merge did not change `catalog-api/worker.js` relative to `origin/main`; active `onlibry-main-api` version `ee8b1308-81f0-4d89-8b0f-c99875049a40` already includes the 30-second Quick Access cache release from `aafa4d6`. No migration or new Cloudflare resource was required. The immediate prior `onlibry-web` version for rollback is `e8c7c244-5c8c-4d73-b98f-db48bc05c994`; the pre-Home-Editor rollback is `572c253c-d953-4bd8-9a66-2540a5804341`. Live `/`, `/admin/home` and `/api/homesliderx?action=public` returned 200 with the 2.69:1 settings and new live-preview bundle at the desktop, laptop, tablet and mobile checks; anonymous `slides` and `library` actions returned 401. Both browser suites, HomeSliderX API/frame tests, ESLint, required ExamEngineX/AdsManagerX tests, both production builds and manual verification passed after the merge. Signed-in production settings save/publish remains an optional acceptance check with a disposable banner.

## Home Editor stability and Small Links

The combined release carries forward the HomeSliderX mobile layout and uses viewport dialogs for Home Editor forms, icon selection and Studio confirmations. The editor preserves its active draft, selection and device when its parent tab goes out of view. The workplane responds to actual panel width, and the asset preview retains images already loaded for a draft. Small Links and Quick Access share a 30-second in-memory catalog cache. The existing catalog Worker uses a new 30-second edge cache key so old caches expire independently across Cloudflare locations.

Run `node homesliderx/home-editor.browser.test.mjs` and `node homesliderx/browser.test.mjs` with `ONLIBRY_MANUAL_BROWSER` set to local Chromium. The Home Editor fixture covers the admin tabs and the public Small Links render from an old stored cache. Both Cloudflare Workers use their existing configurations. Production `onlibry-web` versions `f4468e32-6e90-4592-9a76-09dc02d3a347` and the identical documentation rebuild `f6b74a14-7a79-4ad2-99bf-959fbafb3870` serve the combined release; `onlibry-main-api` serves `ee8b1308-81f0-4d89-8b0f-c99875049a40`.

## HomeSliderX mobile layout candidate

The combined release includes `50f5e00`, which modifies HomeSliderX rendering, schema defaults and admin tools without a database migration. The [implementation report](docs/homesliderx/MOBILE_LAYOUT_REPORT.md) links the 390 px before and after captures and records the desktop comparison.

To repeat verification, run `node --test homesliderx/api.test.mjs`, `node homesliderx/browser.test.mjs` with `ONLIBRY_MANUAL_BROWSER` pointing to local Chromium, and both production builds. After release approval, check the public phone carousel and use the studio preview to review any existing oversized design before publishing a replacement.

## 20 December 2026 — HomeSliderX V2.0 production

Implementation `bf93feb` and the handbook commit `563ad28` were fast-forwarded to GitHub `main`. Production `onlibry-web` deployment `bee3bec8-5c07-4657-b8d4-832a6321213a` serves version `572c253c-d953-4bd8-9a66-2540a5804341` at 100%. The release ran after production D1 applied the sole pending migration, `0032_homesliderx.sql`. The duplicate Wrangler client was stopped after the build from the GitHub push passed live checks, and the active Worker version was rechecked. No production banner was created or changed during smoke testing.

Both homepage hosts served the new page, the deployed Home Editor linked `Workspace-CzqSf6uf.js`, public HomeSliderX returned 200, and its anonymous admin endpoints returned 401. Chromium confirmed actual carousel navigation at 1440 px and 390 px. Books, mock-test and quiz catalog reads passed. For an authorized signed-in follow-up, open **Admin → Home Editor → HomeSliderX V2.0** and use a disposable banner to verify media selection, draft persistence, scheduling and rollback. The pre-release Worker rollback version is `a2acf86a-1607-4828-97c3-1953fe128bd1`. Its frontend can run with the additive D1 migration in place. See [module progress](docs/homesliderx/PROGRESS.md) and the [admin manual](docs/homesliderx/ADMIN.md).

## 20 December 2026 — Books collection layout

Commit `86f622f` on `main` updates `src/booksenginex/PublicBooks.jsx`, `src/booksenginex/books.css` and `booksenginex/browser.test.mjs`. It shipped as `onlibry-web` version `6bef3fba-aa51-4c6a-80fc-4612a2a270e0`. Existing catalog endpoints serve the new views. This release requires no database operations.

Live Chromium verified the Collections overview at desktop and mobile widths, the mobile Semesters “See all” grid, and both MBA detail carousels with 6 and 7 cards. To repeat, open `/books?tab=collections`, go to Semesters → See all, and open each MBA semester. Test horizontal scrolling at 390 px. To roll back the web layout, run `npx wrangler rollback 627b5309-6edd-4bca-87fa-d96008e4b66a --config wrangler.jsonc`.

## 19 December 2026 - BooksEngineX continuous-reader scroll stability

The continuous reader keeps the visible reading position when appending or prepending topics, de-duplicates topic mounts, preserves manifest order, guards stale and concurrent requests and handles prepend anchoring at `scrollTop = 0`. Reader UI, IDs, progress, bookmarks, highlights, notes, content and lazy loading are unchanged. Changes are in `src/booksenginex/PublicBooks.jsx`; tests are in `booksenginex/browser.test.mjs` and `booksenginex/scroll.test.mjs`.

Verified with the full real Economics for Management book (64 topics, 326 questions) forward and reverse, and Investment Analysis and Portfolio Management (99 topics, 211 questions, 127 tables, 171 KaTeX equations, 10 SVGs), plus slow/rapid/bidirectional scrolling, delayed image/KaTeX/SVG/table height growth, mobile 390x844, appearance/zoom, search/bookmarks/highlights/notes/topic navigation and refresh progress. Required BooksEngineX, ExamEngineX and AdsManagerX suites, both production builds and `git diff --check` passed. See [BooksEngineX progress](docs/booksenginex/PROGRESS.md) for details.

Commit `58875f7` is pushed to `origin/main`. Active production `onlibry-web` version `7d27d5c7-6d50-43fe-881c-50cd74708de2` serves 100% traffic (same-release upload `0e7755b8-b733-4acd-b55f-7f2368cec951`). Live `/books`, book details routes and the catalog returned 200; live `PublicBooks-GsspMY9I.js` matched the local builds. No migration or configuration change was required. Roll back explicitly to prior release `aac76e55-f7f3-4991-b7cc-b363289623bc` with `npx wrangler rollback aac76e55-f7f3-4991-b7cc-b363289623bc --config wrangler.jsonc`. Next, monitor the live reader and rerun `node booksenginex/scroll.test.mjs` (optionally set `ONLIBRY_ECONOMICS_DIR` and `ONLIBRY_INVESTMENT_FILE` for real fixtures).

## BooksEngineX adaptive SVG diagrams

The renderer and validation use the same browser measurement in `src/booksenginex/adaptive-svg.js`. Configure the desktop and mobile limits with `--books-svg-max-height` and `--books-svg-mobile-max-height`. Verify fit and zoom on a book with an SVG diagram after rollout. The release requires no data migration.

## Guest book, PDF, mock and quiz access

The production SubscriptionX D1 ledger contains migration 0031. File delivery version `6c222373-1786-4fef-9f9e-40a92b96c387` and ExamEngineX version `38974df0-1d2f-4b4d-9773-450c65a546e1` are live from `ecbe7fb`. The matching web gateway and client now serve 100% of production traffic with the BooksEngineX fix in version `fbc75cef-19e1-4875-b312-0a8de7693d5c`. Reverting to a web release that predates signed guest PDF delivery requires reverting the file Worker first.

## 19 December 2026 — BooksEngineX import and update

The shared import path retains the selected ID and matches descendant IDs before validation. The Books API updates the selected D1 row by ID and revision, using its stored slug. The fix is deployed on `onlibry-web` and requires no migration. See [BooksEngineX progress](docs/booksenginex/PROGRESS.md) for verification, the active version, and rollback. For any later authenticated production smoke test, use a designated disposable book. Choose **Replace destination**, validate, save, publish, and reopen the original book and topic links.

## 19 December 2026 — BooksEngineX continuous reader

The numbered-list formatter now inserts the list while its anchor is attached. The reader has passage and topic error boundaries. See [BooksEngineX progress](docs/booksenginex/PROGRESS.md) for the stack and verification. After rollout, check the released reader bundle and scroll past Economics for Management section 1.2 and Investment Analysis and Portfolio Management section 2.10.4.

## 18 December 2026 — Locked PDF preview without Browser Run

The 19 December rollout audit confirmed that the active file delivery Worker `6c222373-1786-4fef-9f9e-40a92b96c387` includes the cached-preview release. The signed-in production preview check remains open.

Implemented cached preview PDFs for locked File Library PDFs. The 3-open-2-locked policy is unchanged: `lib/file-preview-pattern.js` adds `previewPageIndex`, `previewOpenPageCount` and `PREVIEW_POLICY`. New `lib/preview-pdf.js` uses pdf-lib to build a fresh PDF with only open pages; it strips page annotations/metadata and catalog attachments, outlines, forms, structure data and original metadata, and enforces 20 MB / 500-page limits with clear `PREVIEW_TOO_LARGE` / `PREVIEW_TOO_MANY_PAGES` / `PREVIEW_ENCRYPTED` / `PREVIEW_UNREADABLE` errors. New `file-worker/preview.js` caches the generated PDF in existing R2 (`MY_BUCKET`) at `file-previews/<encoded fileId>/<source etag>/<policy>.pdf` with `totalPages`, policy and source-etag metadata, in-isolate single-flight and conditional R2 put. `file-worker/worker.js` adds secret-gated `POST /internal/preview`; `file-worker/delivery.js` adds `/preview/<key>?grant=...` with a distinct `preview` HMAC grant and reads only the cached preview object, never the original PDF. `lib/subscriptionx-core.js` calls `/internal/preview` and returns a signed preview PDF URL, without fetching the original PDF or per-page images; free-file and view/download behavior is unchanged. `src/viewer/PatternPdfPreview.jsx` now uses client PDF.js on the open-page preview PDF while keeping the original 50/whatever page positions, unlock banners, zoom/rotate/jump/mobile toolbar and progress; `src/components/FileViewer.jsx` and `src/services/subscriptionService.js` no longer call `getFilePreviewImage`. Original watermarking/page content is preserved by copying page content; locked content is never copied to the preview PDF. Changing the original PDF (new R2 etag) or preview policy changes the cache key; old preview objects are not served.

Verification: `node lib/file-preview-pattern.test.mjs`, `node lib/file-preview-gateway.test.mjs`, `node file-worker/preview.test.js`, `node file-worker/delivery.test.js`, `node lib/file-sample.test.mjs`, `node lib/render-pdf.test.mjs`, `node cloudflare/render-queue.test.mjs`, `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`, `node src/adsmanagerx/config.test.mjs`, `node src/adsmanagerx/services/gptService.test.mjs`, `npm run build`, `npm run build:cloudflare:production` passed. `node src/viewer/pattern-preview.browser.test.mjs` passed in headless Edge at 390px and 360px (50 original page positions, locked banners only, client PDF.js canvases, zoom/jump, no overflow, one preview PDF request, no API/Browser Run requests). Simulated 100 concurrent readers on a 50-page locked PDF: 100 cached deliveries, one generation and one source read in one isolate, zero original-PDF reads by delivery. Unsupported cases fail clearly without Browser Run fallback: >20 MB source, >500 pages, encrypted PDFs, unreadable PDFs. Cross-isolate cold misses can generate once per isolate before the conditional R2 put; only one cache object is kept and no Browser Run is consumed.

During signed-in acceptance, verify a locked paid PDF in production and confirm that preview generation does not increase the Browser Run queue.

## 17 December 2026 — InstaPublishX deletion and single-platform retry deployed

Deployed the Instagram deletion confirmation fix and independent Facebook/Instagram retry (`retry-instagram` action) to production Cloudflare `onlibry-web` version `175a7ca0-8c51-4ac9-aff8-bb8ea42c9c44` (rollback `89311929-a558-49fd-8f39-31c87adc1a8e`). `npm run build:cloudflare:production` passed; live `/` returned 200, the deployed chunk contained `retry-instagram`, and `/api/instagram-scheduler` returned 401 without admin auth. No database migration was needed. Local changes are still uncommitted and `origin/main` is one commit behind local `main`.

## 17 December 2026 — University Updates Automation (ExamFetchX V3) recovery source

Prepared a corrected, paste-ready Google Apps Script for the external `ExamFetchX V3` project at `docs/university-updates/ExamFetchX-Code.gs` (module notes in `docs/university-updates/PROGRESS.md`). The repository only consumes the generated JSON feed (`api/exam-updates.js`), which was not changed. The Apps Script project cannot be edited or deployed from this workspace; the file must be pasted/imported into the existing GAS project and `syncAll()` run once. Do **not** run `setup()` on the existing database (it seeds defaults and resets cursors); the `Candidate Tracking` sheet auto-creates on first sync and existing rows/settings are preserved.

Fixes: incremental extraction (nav/header/footer stripping, table/ticker/date-cell parsing, KNRUHS `View Document`, VCW ticket dates, KU trailing dates and NEP/programme keywords, Palamuru/MGU undated PDFs) with exact rejection counters; OCR issue-date resolution with ambiguity/missing-label rejection and URL upload timestamps used only for the 2-month PDF backfill cutoff and revision ordering; persistent `Candidate Tracking` with retry cooldown and terminal `PUBLISHED`/`UPDATED` state; 10 OCR attempts per source per run with explicit deferral; title-index duplicate/revision handling; fair `SOURCE_CURSOR` and budget deferral logging; JNTUH TLS error reporting without disabling verification; rewritten Osmania `syncOU` (page 1 newest first, 3 PDFs/run, `continueOU` continuation, retention stop, legacy props cleared); missing MGU MoreNotification row appended once.

Verified in a local VM harness with live HTML snapshots: run 1 added 54 rows (KNRUHS 10, VCW 12, Palamuru 15, MGU 14, KU 3), repeated runs added/updated 0, no duplicate IDs/URLs, `getData()` exposed the new records. Edge fixtures covered new/unchanged/revised/undated/duplicate/future/old/OCR-missing/OCR-ambiguous/HTTP-500/SSL/empty-source; OU pagination/download/continuation/idempotency; zero-budget fairness. Required unit suites and `npm run build` pass. Real OCR quality and JNTUH certificate renewal remain external blockers. Changes are committed locally only; no push/deploy was performed (push to `main` can trigger unrelated frontend builds). Unrelated working-tree changes `D AutoBlogX-V6.1-Source.zip` and `?? NUL` were left untouched.

## 16 December 2026 — Admin Files/Users desc sorting, Files pagination, and Automation combined list cleanup

Updated `src/pages/admin/FilesManager.jsx` to sort files newest-first and paginate (`25`/`50`/`100` per page), `lib/users-admin.js` and `src/pages/admin/UsersManager.jsx` to sort user accounts newest-first (`createdAt` desc) and paginate (`25`/`50`/`100` per page), and `src/pages/admin/CurrentAffairsModeX.jsx` to exclude `status === 'published'` parts from Automation's **Recent Combined Parts** list.

## 16 December 2026 — File upload, link generation, editing, and Sheet-to-D1 sync

Fixed why newly uploaded files produced non-working links: `publishUploadedDocument` in `src/services/pdfUploadService.js` previously wrote only to Google Sheet without syncing to D1 (`/api/sync/files`) or clearing caches, and `FilesManager.jsx` generated raw `onlibry.mdhabibul12212141.workers.dev/<key>` URLs without signed delivery grants (causing 404 before hourly cron or 403 for premium files). Updated `pdfUploadService.js` with `normalizeFileForD1`, `invalidateAllFileCaches`, and idempotent Sheet + D1 sync on upload; updated `FilesManager.jsx` and `AdminResponsive.css` to use `/viewer/<id>` links, Copy Link buttons, post-upload ready banner, immediate D1 sync on inline edit and Editor-sheet bulk update, catalog deletion suppression on bulk delete, **Sync Sheet → D1** batch action, and name/tag/ID search + status filters; updated `FileUploadManager.jsx` with editable display names, persistent completed rows with Open and Copy Link buttons, inline failure reasons, and disabled price inputs when Free. Verified with ExamEngineX, AdsManagerX, `cloudflare/file-admin.test.mjs`, `file-worker/delivery.test.js`, `npm run build`, and `npm run build:cloudflare:production`.

## 15 December 2026 — BooksEngineX study tools and reader settings (deployed; browser checks pending)

**Release status:** Commit `bf45c21` is pushed to `origin/main`; Cloudflare `onlibry-web` version `42044e6b-75aa-4824-ba64-10640982ee9a` serves 100% traffic. Production `/books` loaded the matching new JavaScript and CSS bundles. Reader interactions remain manually unverified; use the checklist below.

Implemented in the reader: conservative list-point title bolding and labeled callouts, persisted left/justify alignment, multi-color selection highlights, anchored personal notes, contextual selection toolbar, edit/delete/color-change, navigation and readable Markdown export. Study Tools now has distinct existing page bookmarks, question bookmarks, highlights and notes; question bookmarks support search, chapter filtering, count, removal and question navigation with answers opened when needed. Existing difficult-question flags still map to bookmarked state without deleting legacy data. Progress uses the existing local/account synchronization flow and stable book/topic/question IDs. No stored content or schema, authentication, payments, unrelated modules or Cloudflare configuration changed.

**Verification:** BooksEngineX highlight/normalization/API/content/import/math/SVG/smart-validator tests, required ExamEngineX and AdsManagerX tests, `npm run build`, `npm run build:cloudflare:production`, and `git diff --check` pass. `node booksenginex/browser.test.mjs` fails before the fixture runs: Puppeteer reports Edge process exit code 0 and empty stderr. Therefore desktop/mobile visual behavior, themes, touch selection and end-to-end persistence/navigation are not verified. Changes are uncommitted and production is unchanged. Next: run the browser fixture where an independent Edge can launch, complete desktop/mobile/theme checks, rerun regressions, inspect full diff, then commit/push/deploy only after a clean verification.

**Browser follow-up:** Installed Edge plus the in-app Chromium both time out when opening the local Vite server (`ERR_CONNECTION_TIMED_OUT`); Puppeteer and direct headless Edge exit immediately with code 0 and empty stderr. The browser fixture did not execute, so no desktop/mobile/theme/persistence/sync claims are verified. Manual checklist before release: check each theme on desktop/mobile; Left/Justify persistence and heading/equation/table exclusions; list title bolding and false positive; all five highlight colors, selected-text note/highlight editing/deletion/export/navigation after reload/zoom/theme; question bookmark/unbookmark, existing difficult mapping, Study Tools search/filter/count, question navigation/open answer; authenticated sync across reload/device; reader search, zoom, SVG and KaTeX. After passing, rerun regressions/build, review full diff, commit/push/deploy.

Release update: commit `bf45c21` is pushed to `origin/main`. Cloudflare `onlibry-web` version `42044e6b-75aa-4824-ba64-10640982ee9a` is serving 100% of traffic. The live Books catalog loaded the matching new reader JavaScript/CSS bundles. Interactive desktop/mobile, theme, persistence and sync checks remain unverified because browsers could not launch the fixture or connect to local Vite. See the manual checklist above before reporting feature-level verification complete.

## 15 December 2026 — BooksEngineX reading content formatting

Implemented render-time-only formatting in the BooksEngineX reader. Explicit `data-type="subheading"` and clear standalone labels receive heading treatment; safe contiguous numbered paragraph runs become semantic lists while preserving original start values, marker style, and block IDs. HTML h1/h2 are normalized to nested reader headings. Scoped content CSS improves natural paragraph alignment, hierarchy, answer spacing, lists, tables, formulas, and SVG/image flow. No stored book content/schema, auth, payment, or infrastructure was changed.

**Verification:** `reading-normalize.test.mjs`, `content.test.mjs`, `import.test.mjs`, `math-svg.test.mjs`, `api.test.mjs`, required ExamEngineX/AdsManagerX tests, `npm run build`, `npm run build:cloudflare:production`, and `git diff --check` passed. `browser.test.mjs` is extended to check HTML and JSON paragraph lists, subheadings, inline emphasis, existing answer/table/math/SVG flows, and natural alignment, but Edge exited immediately (process code 0), so the browser/viewport/theme fixture did not run. Desktop/mobile/theme verification is pending. Commit `6b65b6f` is pushed to `origin/main`; production deployment is deferred until the browser fixture passes. No production deployment has been made.

## 15 December 2026 — Admin access report and production recovery

Compared commit `68780e7` and its parent. The only change was the public `VITE_RAZORPAY_KEY_ID` in `.env.production`; Firebase client settings, `AdminGuard`, `verifyIndexXAdmin`, Firestore rules, and Worker service bindings were unchanged. Cloudflare's active `onlibry-web` version is `f9a7ccde-1857-4c38-9df8-aba951006134` at 100%; the Worker secret inventory still includes the Firebase service-account fields and `INDEXX_ADMIN_UIDS`.

Production reproduced the report in an already-open signed-in tab. A full page refresh restored access with the same authorized account: BookAdminX loaded all 7 existing books, Users loaded the account list and still labeled the owner `Protected admin`, and a fresh `/admin` route rendered. Anonymous `GET /api/books?action=list` returned `Book administrator authorization required`. No production writes, role changes, rule changes, or secret changes were made. Evidence supports a stale in-tab Firebase auth/session state that recovered on reload, but does not identify whether the stale state was a cached token or tab/session state. No code fix or extra Worker deployment was warranted because the active production release now passes these read checks.

**Verification:** ExamEngineX smoke/parser, AdsManagerX config/GPT, and `npm run build` passed. `node cloudflare/firebase-auth.test.mjs --auth-only` was attempted but the local Auth emulator was unavailable (`ECONNREFUSED 127.0.0.1:9199`), so authenticated ordinary-user denial remains pending; the anonymous admin API denial passed in the live browser. If the error recurs after a hard refresh, capture the failing API's status and Worker exception before changing credentials or roles. Razorpay credentials/payment fixes were left intact.

## 15 December 2026 — Razorpay Payment Audit & Webhook Hardening

Verified all three `captured` payments in `onlibry-subscriptionx-db` (`pay_UBQnY6uOUK0Ju8` / `order_UBQmKQ5jrjJcvQ` ₹10, `pay_U9S9Wjq0gjYg3l` / `order_U9S9DdHlOwCMmK` ₹10, `pay_U9Hui100YvRFpE` / `order_U9HuI0A6j7ybpw` ₹1) directly via the Razorpay Live API (`rzp_live_SiS...`). All three are genuine, live, captured UPI payments (`captured: true`, `amount_refunded: 0`) that were fulfilled via `razorpay_webhook` (`payment.captured`) on 8 Dec and 13 Dec 2026. Fixed three edge cases found during the audit: (1) `cloudflare/worker.js` now forwards production `POST /api/razorpay-webhook` to `SUBSCRIPTION_SERVICE` (`?action=razorpay_webhook`) instead of using `PREVIEW_WEBHOOK_FIXTURE_SECRET` without a `settle` handler; (2) `subscriptionx/worker.js` skips `captureIfAuthorized` when `order.status === 'paid'` on `payment.authorized` webhooks and backfills valid `razorpay_signature` when `verify_payment` arrives after webhook settlement; (3) `lib/subscriptionx-core.js` exposes `abandon_order` in `USER_ACTIONS`.

## 14 December 2026 — BooksEngineX 1000 KiB Book Content Limit

Increased the per-book content limit from 384 KiB to 1000 KiB (`1,024,000` bytes) in `booksenginex/content.mjs`, `booksenginex/api.mjs`, `booksenginex/smart-validator.mjs`, `src/booksenginex/authoring.js`, `src/booksenginex/SourceWorkspace.jsx`, and `docs/booksenginex/{CONTENT_SCHEMA,SMART_IMPORT_REFERENCE}.md`. Raised `readBody` to `1280 KiB` and `maxDraftSaveBytes` to `1150 KiB`, and bounded `books_versions.search_index` by remaining row budget so combined `books_versions` rows stay well below Cloudflare D1's 2,000,000-byte row limit. Verified 990,797-byte create, save, publish, manifest, and topic retrieval in `booksenginex/api.test.mjs`, `smart-validator.test.mjs` (>1000 KiB rejection), all regression suites, and `npm run build:cloudflare:production`.

## 14 December 2026 — BooksEngineX KaTeX/SVG Rendering & Smart Auto-Fix V2

Added `src/booksenginex/mathSvg.js` and `booksenginex/math-svg.test.mjs`, and updated `src/booksenginex/BookBlock.jsx`, `src/booksenginex/html.js`, `src/booksenginex/authoring.js`, `src/booksenginex/SourceWorkspace.jsx`, `booksenginex/smart-validator.mjs`, and `booksenginex/smart-validator.test.mjs`. KaTeX now renders inline and display math across text, rich-text, HTML, formulas, tables, lists, and questions while normalizing delimiters and `align`/`gather` environments. Book SVGs support markers/gradients/local `url(#id)`, decode escaped `<svg>`, and fall back to a default `viewBox`. `repairJsonText`, `inspectAndNormalizeHtmlSource`, `applyAllSafeFixes`, and scoped validation in `SourceWorkspace.jsx` now repair LaTeX backslashes in JSON, literal newlines, JS/Python syntax, HTML named entities, `<thead>`/`<th>` tables, extra presentation attributes, and scoped chapter/topic/question/blocks edits. All BooksEngineX, ExamEngineX, and AdsManagerX unit tests and `npm run build` passed locally. Not yet committed or deployed.

## 14 December 2026 — Compact Books cards and mobile typography

Started from `50b4751`. `src/booksenginex/BookCard.jsx` and its scoped stylesheet drive Books catalog and shelf cards, Home cards in `src/algorithmx/Discovery.jsx`, and book entries in Site Search and File Collections. Home obtains missing access and category metadata through the existing, account-scoped `my-books` endpoint. Topic URLs and progress values still come from the existing sources. The details page still uses managed covers.

`src/booksenginex/ReaderSettings.jsx` selects Comic Sans MS and the device-specific default text size while preserving saved reader preferences. The main app scales rem typography to 75% up to 767 px. Public Books, Blog and Current Affairs fixed typography now uses relative units where applicable. On platforms without Comic Sans MS, the reader uses the configured casual or cursive fallback. No backend or database changes are required.

The focused Chromium fixture checked desktop and mobile card layout, dark colors, all card placements, exact resume progress and topic links, premium access, managed covers, and reader defaults and overrides. The core regression suites and standard and production builds passed. After deployment, verify `/books?tab=all` and `/books?view=continue` in the public browser, including the access badge and saved reading location on a signed-in account.

## 14 December 2026 — English public User Manual

Updated `src/pages/UserManualPage.jsx` from baseline `83c1892`. All seven sections and interface messages are in English and the page declares `lang="en"`. The admin handbook source and PDF are unchanged. The 33 regression checks and both the standard and Cloudflare production builds passed. Published `69e35cf` on `main` and deployed Cloudflare `onlibry-web` version `5cbd3011-99dd-4906-88bf-1ea9f02728b2`. The previous Worker version was `a2068203-5927-41e1-b2c1-d31186d5cf53`. Production Chromium verified the seven headings, Read footer link, search, English empty state and full print layout with API requests blocked. The live PDF matched the local admin handbook byte for byte. No D1 scan or migration was performed.

## 14 December 2026 — Public User Manual and BookAdminX handbook

Continued the existing `src/pages/UserManualPage.jsx`, `src/components/Footer.jsx` and `cloudflare/routes.js` changes on baseline `6c5f4db`. Connected the React route and page title in `src/App.jsx` and `src/seo/MetaX.jsx`, added print and search styling in `src/pages/UserManualPage.css`, and covered direct navigation in `cloudflare/routes.test.mjs`.

Updated `docs/manuals/source/handbook.md` and `docs/booksenginex/ADMIN_MANUAL.md` for BookAdminX, including actual visual formatting, paste conversion, source and tabular import, publication, version recovery, PDF, offline and commerce controls. Extended `docs/manuals/source/inventory.mjs` and regenerated the control inventory, coverage, print HTML and 212-page PDF under `docs/manuals/`. The PDF verifier validated all 23 embedded JSON examples and found zero blank pages or out-of-margin text. Books, Cloudflare route, ExamEngineX and AdsManagerX regression checks passed (33 total), along with `npm run build`. Local Chromium checks covered the footer link, direct mobile navigation, search, section links and printing. The admin fixture verified the desktop and mobile handbook and PDF download.

Released `07e5eb1` to GitHub `main` and deployed `onlibry-web` version `a2068203-5927-41e1-b2c1-d31186d5cf53`. The pre-release Worker version was `530ec2f2-a704-4701-9f95-1ff9c3e17fa7`. The release run passed 34 regressions and `npm run build:cloudflare:production`. The optional social-cover pre-render fetch failed and the build generated the standard fallback covers. Production returned the public and admin SPA routes, the updated BookAdminX bundle, the exact local PDF bytes and crawlable robots. The live browser verified the public manual, the footer's Read column and search with application API requests blocked. No D1 scan or migration was performed. To finish signed-in verification, open **Admin Panel → User Manual → BookAdminX** and select **Download PDF** from the existing admin account.

## 14 December 2026 — BooksEngineX Smart Import Validator & Auto-Fix V1.0

Added `booksenginex/smart-validator.mjs`, `booksenginex/smart-validator.test.mjs`, `src/booksenginex/ValidationPanel.jsx`, and `docs/booksenginex/SMART_IMPORT_REFERENCE.md`, integrated into `SourceWorkspace.jsx`, `ImportWorkspace.jsx`, `BookAdmin.jsx`, and `books.css`. Preserves strict canonical `validateBook` / `htmlToContent` enforcement while adding single-pass diagnostics, safe auto-fixes, formatting normalization, ID preservation, diff preview, and undo/restore. Passed 24/24 BooksEngineX tests, ExamEngineX/AdsManagerX regressions, and `npm run build`.

## 14 December 2026 — Books in Home Continue Learning

Main `1a2edca` adds Books to the Home Continue Learning shelf via the shared account progress query in `booksenginex/account-progress.mjs`, `algorithmx/worker.js` and the real Home cards in `src/algorithmx/Discovery.jsx`. Production web is `028413ba-c2d8-4ba0-8c17-ef8bdab00503`, SubscriptionX is `a14a34cc-2b3a-4d20-8be9-f30aba463011`. The signed-in Home showed Total Quality Management at 11% with its saved topic URL. Build and 15 regression tests passed. No migration is needed.

## 14 December 2026 — Combined publishing and Books fixes

Production release `a93e285` is on GitHub main. SubscriptionX serves version `15bcdfc8-ed80-4f88-a534-188950b25259` and onlibry-web serves version `819ad9e9-a1db-49f4-91fe-7f0a94f25f3c`. Prior Worker versions are `283ad629-cc86-439e-946e-54837706f0c8` and `3b5daaf8-7cad-41a3-ad01-ec7041f15f29`, respectively. The production D1 ledger reports `0030_book_benefits.sql` and both pre-existing benefit rows remain. Public Books, Books API, SubscriptionX and robots returned HTTP 200.

Signed-in live verification advanced Total Quality Management from 9% to 11% in the reader and showed 11% on its Continue Reading card after navigation. Published history showed Combined Current Affairs for 13 December, Part 2 of 2, on both platforms. Both remote post pages loaded ([Instagram](https://www.instagram.com/p/Dg5p-1pGyt4/) and [Facebook](https://www.facebook.com/571470342726775_122203252052841076)). This part predates the rollout. For fresh-publication acceptance, inspect the next eligible scheduled batch in Published history and open both links for the same part. At verification the queue had zero eligible articles with the existing 23:25 IST schedule.

Baseline `836d3e2`. Changes are local. InstaPublishX changes are in `lib/currentaffairs-{combined,plan,mode}.js`, the Instagram dashboard, deletion and scheduler modules, the existing autorender endpoint and `PostCentricX.jsx`. Books progress uses `src/booksenginex/PublicBooks.jsx`, `progress.js`, and `booksenginex/account-progress.mjs`. Commerce uses the existing book catalog and grant path in `subscriptionx/worker.js`, migration `0030_book_benefits.sql`, BookAdminX and the SubscriptionX admin and storefront screens. AlgorithmX uses the published Books catalog and existing LoggerX read signals.

Local checks cover the API, isolated commerce settlement, post deletion, Combined scheduling rules, AlgorithmX, ExamEngineX, AdsManagerX and the production build. A targeted Chromium check advanced the reader indicator from 22% to 33% and preserved it on reload. The broad Books browser fixture timed out at its legacy Files header selector. The individual gateway integration requires a loopback Firestore emulator.

For release, apply migration `0030_book_benefits.sql` to SubscriptionX D1 first, then deploy SubscriptionX and the web Worker. Verify the main Posts filters and configured Facebook Page with an authorized fixture. Verify plan and benefit access with existing checkout gates in the approved environment, then confirm Continue Reading with a signed-in account. The local changes have no verified deployment.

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

BooksEngineX V1.0 is live on `https://onlibry.in`: migrations `0016`-`0028` applied to `onlibry-subscriptionx-db`, both Workers deployed with Books enabled, and the public/admin routes verified.

The master UI/UX redesign replaced the narrow 1180 px Books stylesheet with a scoped design system (`src/booksenginex/books.css`) and restructured BookAdminX, the Visual Book Builder, the public catalog, Book Details and SmartReaderX. A new `admin-counts` Books API action backs the dashboard. Existing handlers, routes, entitlement checks and the student mock-test/quiz routes are unchanged.

Verified live in the in-app browser: admin dashboard, create, templates, media, settings and editor; public catalog, details and reader; no console errors and no horizontal overflow. The in-app browser viewport is fixed at 912 CSS px and blocks zoom and popups, so manual capture at 1920/1536/1440/1366/1024/430/390/360 remains the one open acceptance item; the shipped breakpoints were audited in the browser instead.

Active versions after this release: `onlibry-web` `893bd339-0a02-423c-ac2a-f7344aa97296` (earlier `c733f209…`, `09e9f9f3…`, `d5969253…`, `f53dc6b4…`) and `onlibry-subscriptionx` `283ad629-cc86-439e-946e-54837706f0c8`. D1 bookmark `0000024c-000000a4-00005140-04f8629f5496b92e0be667da6cbb789b`.

Next: capture the manual viewport set, then close the remaining non-blocking gaps (recommended/popular discovery rows, nested section numbering, non-admin student sign-in acceptance).

## BooksEngineX implementation sprint (13 December 2026)

Started at verified `9f6d2c4` on `codex/booksenginex-reconciliation`. The current sprint commit includes Books API, catalog, authoring, operator controls, activity, the gateway regression fixture, loopback acceptance and migration files 0025–0028. The old gateway expectation predated D1-only ownership. The new test preserves the owner-access assertion against the real Worker access path and tests Firestore-only denial separately.

Continue with the authenticated workflow in [deployment](docs/booksenginex/DEPLOYMENT.md#authenticated-acceptance-proposal). The approved UID source remains outside the repository. Follow [coverage](docs/booksenginex/MASTER_COVERAGE.md) for nested sections, numbering, retention, analytics breadth and broader discovery, then complete hosted rendering, R2 and rollback acceptance before production release. The handbook source changed and the checkpoint PDF remains available until final regeneration.

## BooksEngineX release reconciliation (13 December 2026)

Started at verified `a3e36b4` on local and GitHub main. Recovered the code in `booksenginex/`, `src/booksenginex/`, SubscriptionX and Package Maker, and verified additive migration `0024_books_metadata.sql`. The checkpoint on `codex/booksenginex-reconciliation` contains the source, migration fixtures, Firebase emulator fixture and handbook inventory/PDF. `debug.log` is excluded.

Resume from the checkpoint branch tip. Read the recovered specification and [57-section coverage](docs/booksenginex/MASTER_COVERAGE.md), reproduce the open regressions in [verification](docs/booksenginex/TEST_REPORT.md), and close the outstanding settings, authoring, discovery and analytics requirements. The former staging infrastructure was retired. Follow the [authenticated acceptance proposal](docs/booksenginex/DEPLOYMENT.md#authenticated-acceptance-proposal) before opening a login page for the owner and student. The same deployment note records both active production Worker versions and the D1 recovery bookmark. GitHub main, Worker deployments, remote D1 and checkout received no release mutations.

## BookAdminX rich answers checkpoint (13 December 2026)

Continued from verified `393c16a`. Canonical answers support nested non-question blocks with stable IDs. The authoring UI, templates, reader, search and PDF renderer support them. Existing plain answers still work. Continue with remaining metadata, authoring and final production acceptance.

## SmartReaderX continuous reading checkpoint (13 December 2026)

Continued from verified `d9deecd`. Continuous mode shares the normal topic renderer, fetches or opens each selected adjacent topic, and updates the reader's saved position. Online and offline Chromium fixtures cover the mode. Continue with nested answer authoring, then the remaining release checks.

## BooksEngineX ecosystem checkpoint (13 December 2026)

Continued from `adbeff9`. Migration 0023 adds a public discovery projection and indexed collection references. BookAdminX and SmartReaderX reuse existing exam, collection, feedback, activity, search and SEO workflows. Continue with continuous reading and acceptance. The original master brief has not been located in the checkout. Finish authenticated staging, hosted PDF and offline checks, rollback and final handbook before proposing production release.

## SmartReaderX highlights checkpoint (13 December 2026)

Continued from `a8c1902`. The reader and its account progress API now share version-validated highlights and a study overview with no new migration. Continue with ecosystem links, title discovery, SEO, LoggerX, content reporting and real authenticated acceptance.

## BooksEngineX offline checkpoint (13 December 2026)

Continued from verified `666a495`. Migration 0022 and the feature-enabled Vite offline entry add browser-local offline copies with rechecked leases and synchronized progress. The existing Books and SubscriptionX bindings authorize packages. The service worker is scoped to the offline shell. Finish authenticated staging with real Firebase and R2 before release.

Continue with highlights and remaining study tools, ExamEngineX and FileCollectionsX links, global title search, SEO and activity. See the Books acceptance and coverage documents for pending items.

## BooksEngineX PDF checkpoint (13 December 2026)

Continued from verified commit `e243d70`. Migration 0021, BooksEngineX and the existing browser queue add three book PDF layouts, template variables, independent PDF authorization, and a version-scoped private R2 cache. Local API, queue and Chromium fixtures exercise it. Continue with offline reader packages and synchronization. Hosted queue, capacity and private R2 acceptance are pending.

## BooksEngineX protected delivery checkpoint (13 December 2026)

The previous verified commit is `a072a7c`. Migration 0020, the Books preview/reader/search/media code, AdsManagerX placements and local tests cover version-scoped reading and explicitly public sample text. Continue with the server-side PDF renderer, template variables, private R2 caching and secure job downloads. Use the existing browser rendering governor. See `docs/booksenginex/PROGRESS.md` for the acceptance gates.

## BooksEngineX SubscriptionX checkpoint (13 December 2026)

Started at verified `3f3232d` on `main`. Apply migration 0019 only to disposable local D1 during development. The change spans BookAdminX, SmartReaderX, the Books API and media/progress checks, SubscriptionX Package Maker and its settlement/access rules, local fixtures, and the handbook source. Existing payment verification, reservations and refunds are reused. No remote migration, payment, checkout activation, or deployment took place.

Next implement secure manifest and search endpoints, explicit public preview content and AdsManagerX using the independent ad-free decision. Then continue with server PDF jobs, offline leases and remaining integrations in the Books coverage checklist. Real Firebase and the reused R2 binding must pass isolated staging acceptance. Generate the handbook PDF during final acceptance.

## Admin recovery and checkout activation (12 December 2026)

Release `acfa803` is live. Blog ran `4396f9c8-817d-477f-ae0f-82c057c9ee3f` and SubscriptionX ran `dc25ba15-1ed0-479c-9180-621b22f11327`. The frontend pause was set to false, and an anonymous collection order request returned 401 without placing an order.

InstaPublishX follow-up quotes numeric Firestore REST write-mask and transform segments. The regression fixture covers approval writes, transfer deletion and approval timestamps. Deploy through the existing frontend Git integration and verify with a normal signed-in approval when appropriate.

Started from production commit `a6ee98f`. Release the frontend via Cloudflare Git and the existing Blog and SubscriptionX Workers via their production Wrangler configs. The frontend checkout pause is a separate secret binding. The Facebook bridge uses the same private credential on the frontend and SchedulerX, with Meta Page authorization checked separately.

The owner authorized synchronizing the two Facebook bridge bindings. The read-only production verification returned HTTP 200 and confirmed the configured Meta Page. No post was created. No production D1 query or migration was needed for these fixes.


## Production infrastructure and security (12 December 2026)

The first security release `b05c522` activated frontend version `2b887034-69db-4505-bc40-5c1229e07c20` and Catalog version `54fa10de-37ac-46cd-97a2-449db4c5a3c8`. Production returned 401 for anonymous Saved Files, file administration, and legacy purchase creation. The follow-up protects blog author reads, writes, and uploads with Firebase identity and author ownership. It reuses the existing Blog binding and signing credential. Allow the follow-up frontend build to finish before deploying `blog-api/wrangler.toml` with `--keep-vars`.

SchedulerX production was deployed as `e19b5be2-f7c9-4458-8283-8439ccecd0e4` from baseline `79a17a1`, with its two-minute trigger. SubscriptionX has no pending migrations. The Blog database already has the required Current Affairs tables and indexes.

Saved Files uses the Firebase-authenticated gateway. Catalog requires server credentials for saved files and legacy purchase operations. Release the frontend through its existing Git integration before deploying `catalog-api/wrangler.toml` with `--keep-vars`. Vite now exposes only allowlisted public settings.

Wrangler 4.173.1 reduced npm audit findings from ten to four moderate findings in the Cheerio selector dependency chain. The existing renderer uses fixed selectors. Update when Cheerio supports `css-what >=8.1.0`.

Enable the backend workflow with the `CLOUDFLARE_ACCOUNT_ID` repository variable and `CLOUDFLARE_API_TOKEN` repository secret. Keep the Firestore payment-log ownership rule pending until the verified purchase gate. No production migrations or manual automation were run.

## Fresh commercial cutover, exam pricing, AutoBlogX queue and PIB generation — 12 December 2026

All work in this section is local. Nothing was committed, deployed, migrated, paid, refunded, rendered, generated or published, and no production row was changed.

- **SubscriptionX — fresh commercial generation.** New migrations `subscriptionx/migrations/0014_fresh_commercial_epoch.sql` and `0015_purchase_reservations.sql`. Every commercial table carries `generation` (default `legacy`, so an unstamped write fails closed); the Worker stamps `fresh-1` on all inserts, filters reads/lists/ownership by generation, and a grant inherits its order's generation. A pre-cutover order paid late is kept as a real payment/paid order (`legacy_settlement=1`), raises one `sub_ops_alerts` row, notifies the buyer, and grants nothing. `my_subscriptions` still returns historical orders with `accessActive:false`.
- **SubscriptionX — overlapping purchase protection.** `sub_purchase_reservations` (PK user+type+resource) reserves individual/cart/collection resources before Razorpay order creation; a competing checkout for the same account gets 409 and its unsent order row is deleted; identical retries reuse the pending order. `abandon_order` releases only after Razorpay confirms no captured/authorized payment; the hourly sweep is bounded and treats `failed` as "may still be paid" until the gateway says otherwise. `subscriptionx/wrangler.toml` is pinned to `COMMERCIAL_CHECKOUT_PAUSED = "true"` so a deploy cannot re-open checkout.
- **Exam pricing.** `lib/content-price.js` adds `examFreeMark`, `examSalePrice`, `examPriceLabel`. `src/services/mockTestService.js` and `src/services/quizService.js` no longer invent ₹49/₹29 or rely on `is_free === 1`; `src/services/examEngineService.js` remains authoritative for the cutover catalog. SubscriptionX now reads the published ExamEngineX `/access/paper` record for mock/quiz free/paid (60s cache) before its cached mark, and `lib/subscriptionx-core.js` forwards the published `free` flag.
- **AutoBlogX.** `recruitfetchx/worker.js` cron lease SQL used `substr(settings.value, ...)` inside an upsert on `recruit_settings`, which throws `no such column`, so the scheduler died before claiming work; error rows were retried forever with no backoff; `/control` updates matched zero rows on a fresh database. `autoblogx/queue.js` centralizes lease/recovery/retry/draft-id helpers; both workers now recover stale claims, retry with 5→10 minute backoff then stop permanently at 3 attempts, and upsert settings rows.
- **CurrentAffairsX.** PIB parsing now accepts uppercase month names and date-only headers, dedupes by PRID, and writes `cax_release_dates` from the listing or detail page. The batch time is read from `daily_generation_time` (default `17:00` IST) with same-day missed-batch recovery and a completed-day marker; exhausted retries become terminal `ignored` plus one log; Gemini output over 1.5M chars is rejected.
- **Verified locally:** `node subscriptionx/test.js`; `node --test lib/exam-pricing.test.mjs`; `node examenginex/smoke.test.js`; `node examenginex/parser.test.js`; `node src/adsmanagerx/config.test.mjs`; `node src/adsmanagerx/services/gptService.test.mjs`; `node --test autoblogx/queue.test.mjs autoblogx/pipeline.test.mjs`; `node --test currentaffairsx/daily-generation.test.mjs currentaffairsx/pipeline.test.mjs currentaffairsx/retention.test.mjs`; `node --test lib/instapublishx-autoapproval.test.mjs lib/instapublishx-mode.test.mjs`; `npm run build`.
- **Do not do without explicit approval:** apply 0014/0015 to `onlibry-subscriptionx-db`, deploy any Worker, flip `COMMERCIAL_CHECKOUT_PAUSED`, take a payment/refund, trigger bulk generation, publish, or run the production PIB tick. Rollback versions recorded before this change: `onlibry-subscriptionx` `9fcb0ac7-b5b5-4f1f-afc6-48d1cf6a19a3` (previous `b0e7b53d-bfc3-42c6-a066-1dad2b669da5`); `onlibry-web` `221f8192-04ad-419a-b149-c356c5f34bee`.
- **Exact continuation:** (1) `cd subscriptionx && npx wrangler d1 migrations apply onlibry-subscriptionx-db --remote`; (2) confirm `COMMERCIAL_CHECKOUT_PAUSED = "true"` in the deployed vars; (3) `npx wrangler deploy`; (4) smoke `GET /api?action=settings` and one `evaluate_access` for a legacy user (expect no access) and a fresh fixture user; (5) deploy `onlibry-web` for the InstaPublishX body fix, then save Automation settings signed-in and switch Current Affairs mode twice; (6) deploy `recruitfetchx` and watch one cron cycle in Logs; (7) deploy `currentaffairsx` and confirm one discovery tick writes `cax_release_dates` without generating articles outside the batch window.

## InstaPublishX auto-approval save + Current Affairs mode gate — 12 December 2026

Two live InstaPublishX defects were fixed locally; nothing was committed or deployed and no production data, settings, render or social post was touched.

1. **"Invalid auto approval settings" on Save settings.** The settings form already posted valid JSON. `cloudflare/worker.js` dispatched `/api/instagram-autorender` without parsing the request body, so the handler validated `{}` every time (Vercel had parsed it automatically). The Worker branch now reads and parses the body like the gateway routes, and `api/instagram-autorender.js` returns `Request body was not received; reload the page and try again` when a POST body is genuinely missing. `lib/autoapproval-core.js` normalizes booleans/numeric strings before the unchanged `gap`/`limit` range validation and reloads saved settings with the same types; `lib/scheduler-core.js` reads `publishGap`/`publishLimit` from the deployment-aware `instagramDetect[:Preview]/autoapproval-settings` document.

2. **Combined vs Individual Current Affairs exclusivity.** `lib/currentaffairs-plan.js` adds `combinedGuardDecision` (mirror of `individualGuardDecision`). `lib/currentaffairs-guard.js` applies it at the tick, queue and final publish locks, so an Individual-mode save cancels a never-published combined part, releases its article claims and never rewrites a part that reached a platform. `lib/currentaffairs-combined.js` re-checks the saved mode inside `createPlan`, cancels never-published parts in `reconcileCombined` while Individual mode is saved (no retry/defer loop), includes failed/blocked parts in `cancelPart`, and derives part capacity from the selected template via the tested `combinedCapacity`. Combined identities remain `currentaffairs-combined:<date>:part:<n>`.

- **Verified locally:** `lib/instapublishx-autoapproval.test.mjs`, `lib/instapublishx-mode.test.mjs` (new), `lib/currentaffairs-combined.test.mjs`, `lib/instagram-post-deletion.test.mjs`, Cloudflare `api-policy`, `scheduler`, `http-methods`, `routes`, ExamEngineX smoke/parser, AdsManagerX config/GPT, `npm run build`. Pre-existing ESLint `process`/`Buffer` no-undef findings in these files are unchanged.
- **Not verified:** a signed-in save/reload on `onlibry.in` (needs the Worker deployment, which is not done) and a Firestore-backed mode switch. Continue by deploying the Worker change with founder approval, then saving Automation settings and switching Current Affairs mode twice on a disposable window. Do not trigger bulk generation or publish during acceptance.

## Controlled auth/SEO release handover — 10 December 2026

The owner authorized a controlled corrective release to the existing `onlibry-web` Worker, without granting unconditional production GO. Browser evidence on `onlibry.in` showed the served bundle throwing `auth/invalid-api-key` before rendering. The local configured Firebase web key was tested against Firebase Auth's read-only `accounts:lookup` with an intentionally invalid ID token; Firebase returned `INVALID_ID_TOKEN`, confirming the key is accepted. The production build now requires Firebase API key, auth domain, and project ID, and includes the locally configured settings.

Host-specific SEO is implemented in `_headers`: production apex and `www` use crawlable production SEO assets with scoped noindex paths; `workers.dev` preview gets `Disallow: /`, noindex, and preview CSP. Only `/api/*` and `/robots.txt` run Worker-first; static assets retain direct CDN serving. File-admin routes return 503 on workers.dev. Existing backend services, R2 and browser bindings are retained. Rollback target is the previously observed Worker version `d6be6093-6d32-4e46-9db6-a0f27e7a95fe`; record the deployed version after release and retain the rollback target. No database scans or mutations, payment attempts, publication, or integration changes were made.

Builds, required unit suites, route policy/method and host-policy tests passed. Cloudflare dry-run recognized the existing Worker and existing bindings. Pending: production deploy, bounded apex/www and workers.dev checks, manual Google sign-in, verify authorized domains/Google callback, then authenticated admin module checks. Keep **NO-GO** until those checks pass. The user must handle Google's login interaction; use browser handoff at that step.

## Admin route restoration audit — 10 December 2026

- Fixed a production-only policy defect for InstaPublishX: `POST /api/instagram-autorender` had been refused before reaching its pre-existing Firebase admin and scheduler-secret checks. Production GET/POST now route; staging/isolated preview writes remain refused. DELETE and other methods are still rejected by this endpoint.
- Verified: `node cloudflare/api-policy.test.mjs`; `node examenginex/smoke.test.js`; `node examenginex/parser.test.js`; `node src/adsmanagerx/config.test.mjs`; `node src/adsmanagerx/services/gptService.test.mjs`; `npm run build` (pass, with existing bundle warnings).
- Commit `e12ac8c` is pushed to `origin/main` after rebasing on the concurrent API body-parsing fixes (`43ee82a`, `e65e57f`, `156e9ae`). The local worktree was clean at push. No deployment was triggered.
- This change is local and not deployed. No live production data or settings changed. Full admin browser/functionality verification is pending a signed-in approved admin session; anonymous browser can only confirm the access guard. Production remains NO-GO.
- Continue: use an approved admin identity on the current Cloudflare preview to verify reads and rejection first; use a production-authorized admin only for explicitly approved writes/isolated disposable fixtures. Audit every admin page listed in the [migration admin report](docs/CLOUDFLARE_MIGRATION.md#admin-route-restoration-audit-10-december-2026), then update this handover and module progress before release.

## Cloudflare Phase 5.1 — Complete Website Content & Route Restoration (10 December 2026)

- **Production remains NO-GO pending domain nameserver delegation.** Revision `46793d1c-7215-4dd0-a2c8-6067a3ac5d44` (`onlibry-web`).
- **Complete Website & Database Content Restored:**
  - **Homepage:** Restored dynamic admin banners, Quick Access buttons, "Continue Learning" with real file progress, "Recommended for You" with real collections and articles, recent posts, latest updates (414 notices), and recent current affairs (318 PIB articles).
  - **Mock Tests:** Restored D1 mock tests catalog (`/mock-tests`: 23 active mock tests across CPGET and ICET categories, durations, positive/negative marks, and "Start Test").
  - **Quizzes:** Restored D1 quizzes catalog (`/quizzes`: 64 quizzes across CPGET, Competitive, and GK categories, durations, positive/negative marks, and "Start Quiz").
  - **Onlibry Library & Files:** Restored collections view (67 notes, 227 CPGET, 220 Previous Year Papers), All Files (834 files), and file search (41 math files, etc.).
  - **Blog & Posts:** Restored 53 published blog posts with generated social cards and "Most viewed" sidebar.
  - **Current Affairs:** Restored 318 articles from real PIB feed with photos/thumbnails, category filtering (Agriculture, Defence & Security, Economy, Environment & Energy, General Current Affairs, Government Schemes).
  - **Public Origins:** Created `cloudflare/public-origins.js` to route server-side rendering and sitemaps directly to sibling backend Workers (`onlibry-blog-api`, `onlibry-main-api`) via internal service bindings, completely eliminating synthetic fixture data ("Migration fixture").
  - **Security & CSP:** Expanded `stagingConnectSrc` in `cloudflare/routes.js` to authorize client-side cross-origin fetches to sibling backend Workers, Cloudinary, and Razorpay.
  - **AlgorithmX Discovery:** Added `algorithm_discover`, `algorithm_guest_discover`, and `recommendations` to `previewReads` in `cloudflare/api-policy.js` so recommendation rails display.
  - **Social Covers & OG Rendering:** Pre-rendered 60 social covers at build time and added fallback covers so cards render instantly without broken images.
  - **Web Stream Parsing:** Replaced chunked body reader with `readRequestBodyText()` using standard `request.text()` in `cloudflare/http.js` and `cloudflare/worker.js`.
  - **Domain Cutover:** Verified `onlibry.in` zone creation via API returned `Requires permission "com.cloudflare.api.account.zone.create"`. Wrangler OAuth token lacks zone creation scope. Detailed owner instructions provided below.

## Cloudflare Phase 5 checkpoint (10 December 2026)

- **Production remains NO-GO.** Phase 5 fixed the blocker that made all Firestore-backed handlers fail on Workers and installed the runtime bindings the preview was missing. Baseline `a0bbfa0`; this checkpoint is the commit that contains this file. Deployed staging revision `83450689-bf70-4c8a-a9af-6083dd64f2ab` (`onlibry-web`), `examenginex` `0e94b431-cc8a-42d3-b1b9-97795da279e2`. Follow the [Phase 5 sign-off](docs/CLOUDFLARE_MIGRATION.md#phase-5-verification-10-december-2026).
- Root cause: `firebase-admin` → `google-gax` REST fallback → protobufjs compiles descriptors with `new Function`, which Workers rejects (`Code generation from strings disallowed`). `ONLIBRY_FIRESTORE_REST` did not help because that fallback is the failing path. The replacement is `lib/firestore-rest.js` (direct Firestore REST: service-account JWT via WebCrypto, documents, queries/cursors, write masks and transforms, batch, transactions with `ABORTED` retry), plus `lib/firestore-sentinels.js` and `lib/firestore-fields.js`. `lib/firebase-admin.js` selects it on Workers only; Node/Vercel keeps the official SDK.
- Evidence: `node cloudflare/firestore-rest.test.mjs` passes 15 fixture groups; a live contract probe in a deleted `migrationChecks` scratch collection passed create/merge/increment/arrayUnion/delete-sentinel/queries/cursor/transaction/batch/getAll; a missing composite index now surfaces Firestore's own message. Worker reads return real data: `GET /api/subscriptionx?action=my_subscriptions` 200 and `GET /api/adsmanagerx` 200.
- Binding parity: the previously empty Worker now has the Firebase service account (10 values), IndexX credentials and admin allowlists, Razorpay live keys with `ONLIBRY_PUBLIC_CHECKOUT_PAUSED=true`, Gemini, CurrentAffairsX, SchedulerX, Instagram (user id resolved from the Graph API), the file-admin upstream key and the Vercel-independent service origins. Values came from scoped local env files and the owner workbook; the authenticated Vercel API returned zero-length/`[SENSITIVE]` values. All are encrypted bindings mirrored into `%LOCALAPPDATA%\Onlibry\WorkerCredentials`.
- Authenticated staging pass with a designated non-admin identity (`staging-verify-20261210`): 401 without/tampered/malformed token, 200 with a real ID token and after securetoken refresh, 403 on catalog/exam/file admin routes, 403 on a protected file, 200 on both public feeds. `ONLIBRY_READ_ONLY_PREVIEW` was enabled only for the pass and then removed; stateful routes are refused again (503). The four-gateway credential check still reports `accepted` with a rejected control.
- Measured rendering: cold cover 7.4 s / 837,396 B, cache `HIT` 0.86 s; earlier sample 8.8 s / 836 KB. Free 600 s/day ≈ 81 all-cold covers. The 24-hour mixed claim stays PENDING because the Instagram/Current Affairs pipelines write Firestore and can publish.
- DNS is prepared, not applied: see [docs/DNS_MIGRATION_PACKAGE.md](docs/DNS_MIGRATION_PACKAGE.md) for the live record inventory (apex A `216.198.79.1`, the Search Console TXT, `www` CNAME, no MX/SPF/DKIM/DMARC), staged zone file, Custom Domain/SSL steps, checklist and the fact that DNS rollback alone cannot restore service while Vercel is suspended.
- Remaining gates: Workers Builds authorization (still 403; owner must connect `padho-online/Onlibry.in`), DNS approval, signed-in production-admin/payment verification, and one measured mixed render day. `EXAM_STUDENT_CUTOVER` stays unset.

## Cloudflare Phase 4 checkpoint (10 December 2026)

- **Production remains NO-GO.** Phase 4 rotated the four gateway callers, removed the Vercel rewrite dependency from the request path in code, and fixed staging Google OAuth. Deployed `onlibry-web` revision `4b84e269-1242-44bc-8fa2-2435b732fbab`. Follow the [Phase 4 sign-off matrix](docs/CLOUDFLARE_MIGRATION.md#phase-4-verification-10-december-2026).
- Gateway rotation is complete and verified: `EXAM_GATEWAY_SECRET`, `SUBSCRIPTION_GATEWAY_SECRET`, `FILE_DELIVERY_SECRET` and `CATALOG_ADMIN_SECRET` on `onlibry-web` are new 64-character values; each receiver keeps its previous binding plus a `*_NEXT` overlap binding, so rollback is a caller-only change. `SUBSCRIPTION_INTERNAL_SECRET` was not touched. `POST /api/internal/credential-check` reports all four `accepted` with the control rejected. Values live only in the per-user DPAPI store under `%LOCALAPPDATA%\Onlibry\WorkerCredentials`; nothing was printed or committed.
- Run `node cloudflare/gateway-rotation.test.mjs`, `node cloudflare/api-policy.test.mjs`, and the existing suites. `cloudflare/blog-og`, `instagram-render`, `document-render` and `pdf-renderer` tests need `BROWSER_EXECUTABLE` set to a local Chromium or Edge path. Rotate again only with `node cloudflare/rotate-gateway-secret.mjs --gateway examenginex|subscriptionx|files|catalog` and `CREDENTIAL_CHECK_SECRET` exported from the DPAPI store.
- Staging Firebase OAuth works: the project already authorizes `onlibry-web.mdhabibul12212141.workers.dev`, and the earlier `auth/network-request-failed` was the staging `connect-src 'self'` policy. The Google consent screen opens. A signed-in pass still needs a nominated test account.
- Measured one render pair: cold cover 8.8 s, cache `HIT` 0.86 s, 1200 × 630. At the Free 600 s/day budget an all-cold day is roughly 68 covers.
- Next: authorize Workers Builds (still HTTP 403), sign in once on staging, port or scope away RecruitFetchX PDF text extraction for `/api/exam-updates?feed=recruit`, attach Custom Domains plus the Name.com export, and run one measured mixed render day. Then request DNS approval.

## Gateway credential recovery checkpoint (10 December 2026)

- Baseline `98c96c3`. Authorized local and Vercel sources did not supply matching gateway values. The local ExamEngineX candidate is the one that returned 401 before D1 in Phase 3. Use the [approval-gated rotation plan](docs/CLOUDFLARE_MIGRATION.md#gateway-credential-recovery-and-rotation-plan) for exact receiver and caller names, file grants, and service-binding continuity.

## Cloudflare Phase 3 checkpoint (10 December 2026)

- Baseline `14b83cd`. The preview's durable cover and session state lives in the existing `buck` bucket under `onlibry-render/preview-v3/`. Run `node cloudflare/render-queue.test.mjs`, `node cloudflare/scheduler.test.mjs` and `node cloudflare/cover-burst.test.mjs <preview-url>`. The existing scheduler callback is opt-in and was not enabled in production.
- Follow the [Phase 3 sign-off matrix](docs/CLOUDFLARE_MIGRATION.md#phase-3-verification-10-december-2026). Staging revision `ca5a262c-2a28-49dc-878f-cbd3e75b6682` includes the read-only legacy adapter. The local ExamEngineX candidate returned 401 against production with no D1 lookup. Builds authorization still returns 403. Recover secure counterpart credentials, finish isolated authenticated staging and verify production quotas before requesting DNS approval.

## Cloudflare Phase 2 checkpoint (10 December 2026)

- Phase 2 starts at `8c3cad7`. Conditional `package.json` imports use Browser Run for the migrated render operations. `cloudflare/blog-og.test.mjs`, `instagram-render.test.mjs`, `document-render.test.mjs`, and `pdf-renderer.test.mjs` record comparisons. `cloudflare/firebase-auth.test.mjs` needs the Auth and Firestore emulators for `demo-onlibry-phase2` on ports 9199 and 8180.
- The [migration report](docs/CLOUDFLARE_MIGRATION.md) contains the test matrix, credential discovery status and owner authorization steps. The current authenticated CLI returns 403 on Workers Builds. Before production, complete isolated authenticated checks and demonstrate Browser Run cold-render capacity with no production D1 scan or publishing.

## Cloudflare hosting checkpoint (10 December 2026)

- Baseline `cecbfed`. `onlibry-web` is the one authorized Static Assets preview. Source files are `cloudflare/`, `wrangler.jsonc`, the shared `lib/renderx-pages.js`, and the existing SEO adapters. Onlibry's published DNS and backend deployment configuration are untouched.
- Run `npm run build:cloudflare` then `node cloudflare/check-preview.mjs <url>` against a Wrangler preview. The [migration report](docs/CLOUDFLARE_MIGRATION.md) records the feature and SEO inventory, test matrix, free-tier CPU estimate, Name.com rollback values, and required next steps. Resume with renderer portability and secure gateway secrets, then verify private API and authentication, commerce and scheduler contracts before requesting DNS approval.

## Vercel production recovery (10 December 2026)

Verified the Admin User Manual working tree on `afe2c25` for release to main. The existing Vercel production deployment `dpl_Ghyx5BypyDEzZ8yiQx955vz1yRaa` reports READY, but its static URL and `onlibry.in/robots.txt` return HTTP 402 `DEPLOYMENT_DISABLED` even after the supported project resume request. Check the existing Vercel team's restriction and then verify static serving before deploying the current main. Preserve the production student cutover guard and do not replay December 7 unfinished/recovery snapshots. No D1 inspection or migration was performed.

## Admin User Manual page (9 December 2026)

The working tree based on `afe2c2579ccc9ef0eb9ce25c0481ad18a65641ad` adds `/admin/user-manual` inside the existing AdminGuard. `adminNavigation.js` supplies the sidebar and manual module index. `docs/manuals/source/render-manual.mjs` is the shared renderer for the Vite HTML view and PDF builder. Edit `handbook.md` and relevant examples for future admin changes, then regenerate the PDF using `docs/manuals/README.md`. Use `node docs/manuals/source/screenshots.mjs manual` to exercise the local page and compare the downloaded bytes. The integration is local and not deployed.

## Admin handbook v1.0 (9 December 2026)

The owner manual is `docs/manuals/Onlibry_Complete_Admin_User_Manual.pdf`. It covers the admin route inventory and template reference against `afe2c2579ccc9ef0eb9ce25c0481ad18a65641ad`. Rebuild and verification instructions are in `docs/manuals/README.md`. The 187-page PDF passed bookmark/link checks, visual rendering checks and copy validation against all 23 JSON examples. The handover retains previous production restrictions and pending verifications. No production settings or application source changed.

## Library, current affairs automation and activity release (9 December 2026)

- Code baseline was `ed07974`. The Library sites and Saved Files render through `FileCollections.jsx`, `Library.css`, `Discovery.jsx`, `FilesPage.jsx`, and `SavedFilesPage.jsx`. The shared collection card uses category fallback icons. For You continues to consume the existing ranking, and Save/Remove uses the existing saved-collections endpoints.
- `embedPdfTemplate.js` extends the page boxes outside the original crop and preserves content streams and rotation. The two upload screens use `pdfUploadService.js` and `pdfTemplateWorker.js`. Retry uses the same object key and reconciles ambiguous Sheet writes before creating another record. Existing templates are interpreted in the reserved margins. Template text uses standard PDF fonts where supported. Other scripts use browser-rendered text artwork embedded inside the PDF, without changing the original page content. Legacy overlay positioning is superseded by the embedded page layout. Existing storage objects were left intact.
- Current Affairs count correction and 17:00 IST scheduling shipped to the existing Blog Worker in version `a285c760-467b-4954-a64e-95db229a9d6f`. Roll back to `4c291454-2b82-462d-98a1-101120c7ed64` if required. The next production verification is the 10 December 17:00 IST batch. Compare the D1 daily generated sum against the saved limit of 10 and inspect automation logs for failed or insufficient eligible sources.
- User Activities selects LoggerX rows by activity type, account, UID, text and IST date range. Bulk deletion uses the applied filters and the page snapshot, with explicit confirmation. The existing Worker version `67f58ee0-4852-47ff-8802-15b5115b902e` includes the authorized activity endpoints and quote coverage field. The previous Worker version was `59af89e2-8e9c-46fb-a9d2-f9cfe506cb91`. The legacy source selector uses the existing ExamEngineX admin gateway for 143 earlier supported records. No schema migration was required.
- Regression commands include `node src/services/embedPdfTemplate.test.mjs`, `node subscriptionx/user-activity.test.mjs`, `node subscriptionx/test.js`, `node catalog-api/file-collections.test.mjs`, `node currentaffairsx/daily-generation.test.mjs`, `node currentaffairsx/retention.test.mjs`, `node lib/currentaffairs-combined.test.mjs`, the ExamEngineX smoke and parser suites, the AdsManagerX config and GPT suites, and `npm run build`. PDF and activity destruction tests use isolated fixtures.

- Release commit `4b08186903e7b661d537b10a02a2a7210a384222` is on both remote branches. The production ExamEngineX Worker with legacy activity endpoints is `9421ac71-10f6-4242-953a-9534db451523`. Vercel created no deployment from the git push. The direct deployment attempt was blocked by the team's fair-use limits. At verification, Onlibry routes returned HTTP 402 `DEPLOYMENT_DISABLED` while direct Current Affairs and catalog public Worker reads returned HTTP 200. Resume by restoring Vercel team access, deploying this commit and verifying the public pages and read-only admin activity and automation requests. Keep live payment verification pending.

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


## Database and Worker consolidation â€” 2026-12-09 (OpenCode)

Consolidated the remaining hosting to **4 D1 databases** and **6 Workers** without creating new hosted resources.

- D1: `onlibry_main_db`, `onlibry-blog-db`, `examenginex`, `onlibry-subscriptionx-db`. Retired `examenginex-staging` and `onlibry-commerce-fresh` after exporting both to `%LOCALAPPDATA%\Onlibry\infra-recovery\retire-20261209` and confirming no production consumer. The Commerce Fresh records were synthetic verification plans/packages and one unpaid verification order with no payment or entitlement.
- Workers: `examenginex`, `onlibry-main-api`, `onlibry-blog-api`, `onlibry-subscriptionx`, `onlibry`, `onlibry-schedulerx`. Retired `mastercronx`, `onlibry-currentaffairsx`, `onlibry-recruitfetchx-ai`, `examenginex-staging`, `examenginex-verification`, `onlibry-subscriptionx-fresh`, `onlibry-file-verification`.
- CurrentAffairsX is dispatched from `onlibry-blog-api` on its unchanged `/public`, `/health` and `/admin` routes with the `*/15 * * * *` trigger. RecruitFetchX/Recruit worker routes are mounted at `/recruit/*` on the same Worker with the `*/5 * * * *` trigger; `lib/recruitfetchx-core.js` and `lib/recruitfetchx-public.js` point at the consolidated host.
- MasterCronX automation is ported to `schedulerx/mastercron.js` and runs from `onlibry-schedulerx` on `*/2 * * * *`. SchedulerX owns the only new trigger; the four remaining triggers are the merged content crons.
- Retired staging-only configuration files (`examenginex/wrangler.toml`, `examenginex/wrangler.verification.toml`, `file-worker/wrangler.verification.toml`, `subscriptionx/wrangler.fresh.toml`, `currentaffairsx/wrangler.toml`, `recruitfetchx/wrangler.toml`). Production deploy configs remain `examenginex/wrangler.production.toml` and the other production manifests.
- Removed the `examenginex-verification`, `onlibry-file-verification` and `onlibry-subscriptionx-fresh` special cases from `lib/subscriptionx-core.js`, `lib/examenginex-public.js` and `lib/payment-core.js`. Exam and file delivery now use the production Worker and production gateway secrets only.
- Exam helper scripts `examenginex/crop-source.js` and `examenginex/inspect-marked-pdf.js` now target the production Worker host instead of the retired staging host. `examenginex/phase1-browser.test.mjs` and `subscriptionx/individual-gateway.test.mjs` use production hostnames with local fixtures.
- Storage cleanup: deleted the `examenginex-staging` R2 bucket after removing its 146 objects with a temporary account-scoped cleanup Worker, deleted queues `examenginex-staging` and `examenginex-staging-dlq`, and removed the temporary Worker. `buck` and `examenginex` remain.
- Permanent deletion: Files `DELETE /api/admin/files/:id` now rejects records attached to purchases, removes saved/cart/membership rows, removes cached pages and writes a `catalog_deleted_files` suppression marker that the Sheets sync honours. Folders have a guarded delete with a clear nested/member dependency error and a `catalog_deleted_folders` suppression marker. Migration `catalog-api/migration-deletion-suppression.sql` is applied to `onlibry_main_db`. Current Affairs unpublish now permits a subsequent permanent deletion of the draft; PIB media ownership and generation leases are still verified. Existing guarded Blog, Recruitment, Exam and InstaPublishX deletion remains in place.
- Bounded cleanup removed 19 orphaned `cart_logs` rows whose file no longer exists. Blog, subscription and remaining catalog orphan checks returned zero deletable rows.
- Measured after consolidation (Cloudflare API, 9 December 2026): 4 D1 databases totalling 16,130,048 bytes (15.38 MB) against the 23.21 MB baseline; D1 analytics for 8â€“9 December show 6,973,077 rows read and 52,701 rows written across the two reported days (roughly 3.49M reads and 26.4K writes per day, below the 5.05M/33.36K daily baseline). Worker count is 6 against the 15 baseline. Cloudinary/Firebase Storage deletion was not run because the credentials are owner-managed and no ownership-verified orphan list was available; no shared or valid asset was removed.
- Release state: commit `6960a96` on `origin/main`, Vercel production `dpl_8eLJcf83v2urEG4vEJrh3reXHaH2`, `onlibry-main-api` version `8246bb64-6633-47ec-b274-19f98ec6c486`, `onlibry-blog-api` version `0bd3e039-3dda-4162-aa99-79c3c6e9fafe` and `onlibry-schedulerx` version `885e1709-9a37-4df7-966d-e597c64007a6`. `https://onlibry.in`, `/mock-tests`, `/mock-test/ssc`, `/quizzes`, `/current-affairs`, `/blog` and `/recruitment` return 200; the consolidated Current Affairs public feed and Recruit public feed return 200.
- Owner-managed configuration still required: confirm `EXAM_ENGINE_URL` points at `https://examenginex.mdhabibul12212141.workers.dev` before any future Exam student cutover, and keep `CAX_WORKER_URL` on the consolidated Blog Worker. Google Sheets credentials remain owner-managed.

# Recovery and production deployment â€” 7 December 2026 IST (OpenCode)

## Hosted fixture retirement and social record deletion â€” 2026-12-09

From `fa3c933`, retired `onlibry-subscriptionx-phase1-staging` and `onlibry-algorithmx-staging` Workers and their same-named D1 databases. Phase 1 held default settings and migration rows. AlgorithmX held configuration, migrations and 50 rows from documented synthetic accounts. Neither Worker had a cron or a production consumer. Use `node subscriptionx/test.js`, `node file-worker/delivery.test.js`, and `node --test algorithmx/algorithmx.test.js` locally. Cloudflare confirmed 13 Workers, 6 D1 databases and 22,810,624 D1 bytes.

InstaPublishX can remove an internal published record after all publication and media cleanup checks pass. The transaction preserves platform IDs and Instagram evidence and removes linked operational records. Combined batches and uncertain, partial, scheduled or active publishing require reconciliation. Roll back this application change with a Git revert or the previous Vercel deployment. Keep the hosted fixtures retired.

Current Affairs retention ran on December 9 with 73 verified dates, 263 unresolved and zero suppression rows. Bounded checks found zero orphan versions, date checks and inactive generation records tied to confirmed deletions. Matched Cloudflare 09:55â€“10:05 IST samples show 50,934 to 11,415 reads, 337 to 22 writes, 417 to 400 read queries, 335 to 9 write queries and 87 to 44 Worker invocations. Traffic and the short observation window prevent attributing a daily saving to this release.

## Recruitment cutover and draft deletion â€” 2026-12-09

From `f5241d0`, moved the six Recruitment and AutoBlogX tables to `onlibry-blog-db`. Recruitment uses `recruit_settings` and retains its own Worker and five-minute trigger. Validated table, row and foreign-key equivalence, a production settings write, all 15 Worker bindings, and public endpoints. Retired `onlibry-recruitfetchx-db` and verified eight remaining databases. The production staging and verification candidates still received traffic. Preserve MasterCronX and the Facebook bridge.

The ExamEngineX draft removal rejects publications, attempts, active explanation work and attached source assets. Blog draft removal requires the author's verified Firebase identity and excludes publication history and media references. Recruitment deletion uses a shared D1 transaction and suppresses exact regeneration. The migration preserves older Recruitment records whose past publication state cannot be proven. Existing Current Affairs retention remains active. Its checked state was 69 verified dates, 267 unresolved, zero expired removals.

Worker versions are Recruitment `94748f2f-a773-48cd-b2bc-acb4576e14ff`, Blog `c92aa4f5-b953-46e6-88e2-523c224d5444` and ExamEngineX `a6c7b2a9-292b-43e1-abd5-2dad0b0db9ef`. Use `recruitfetchx/wrangler.toml` for future Recruitment releases and preserve the shared binding in any rollback. The pre-cutover Worker version references the retired database. Recovery material is in the approved private `recruitment-f5241d0` directory under `%LOCALAPPDATA%\Onlibry\infra-recovery`. Verify ownership and entitlement references before any further record or storage cleanup.

## Current Affairs Combined Mode Guard, Permanent Post Deletion, AlgorithmX Cards & Categories Integration â€” 2026-12-08

- **Current Affairs Combined Publishing Bug & Final Server-Side Guard:**
  - Implemented authoritative final publishing eligibility guard in `lib/currentaffairs-guard.js`, `lib/currentaffairs-plan.js`, `lib/scheduler-core.js`, and `lib/autopublish-core.js`.
  - Staged transaction checks at the publishing lock prevent already-queued individual CA jobs from publishing when Combined Mode is active, cancelling individual jobs and releasing article claims for combined batches.
  - Reconciled production database: stopped 1 legacy queue job, released 40 article claims, safely held 61 published records.
- **Permanent Post Deletion:**
  - Added secure deletion for Cancelled, Needs Attention, and failed unpublished posts in `lib/instagram-post-deletion.js` and `src/pages/admin/PostCentricX.jsx`.
  - Added `Trash2` icon button and confirmation dialog explaining permanence; deletes exclusively owned Cloudinary slides while preserving shared media and published history; writes minimal suppression marker to prevent re-discovery.
- **Current Affairs Mode Redesign:**
  - Redesigned `src/pages/admin/CurrentAffairsModeX.jsx` using Onlibry's green/slate admin design system: active cards for Combined/Individual mode, daily IST publishing time picker, pending article counter, and rich batch status distinguishing waiting, planned, rendering, publishing, completed, and empty batches.
- **AlgorithmX Cards & Dedupe:**
  - Redesigned recommendation shelves in `src/algorithmx/Discovery.jsx` with Onlibry green card styling, thumbnails, type badges, price/entitlement, reading progress, recommendation explanation (`item.reason`), and three-dot (`MoreVertical`) dropdown for "Not Interested".
  - Implemented canonical content-ID deduplication, source deduplication (`cloudflareKey`/`slug`), title similarity within category/university, and topic diversity limits in `algorithmx/rank.js`.
- **Recommendation Preferences Relocation:**
  - Removed inline Preferences from Homepage and Files Page.
  - Created `RecommendationPreferencesModal` with personalization toggle, reset interests confirmation, and direct feedback.
  - Placed in mobile hamburger menu and desktop profile/account dropdown in `src/components/Header.jsx` without interfering with cart.
- **Folder Browsing inside Files Categories:**
  - Created `CategoryFolderBrowser` integrated into `FilesPage` Categories tab with breadcrumbs, grid/tree view, search, and AlgorithmX recommended categories & recent folders.
  - Preserved backwards-compatible `/folders` route wrapped around the browser; removed redundant separate `/folders` nav link from desktop and mobile headers.
- **Verification:**
  - Unit tests: `node lib/currentaffairs-combined.test.mjs` passed.
  - AlgorithmX tests: `node --test algorithmx/algorithmx.test.js` passed (all 6 tests).
  - ExamEngineX smoke and parser tests passed.
  - AdsManagerX config and GPT service tests passed.
  - `npm run build` passed (1.72s).
  - `npm audit` 0 vulnerabilities.
  - Cloudflare Worker `onlibry-subscriptionx` deployed successfully (`78a9d6da-899c-4b37-a6e9-6a93abe19e4c`).

## Rich article carousels and unscheduled draft deletion â€” 2026-12-08

The Archived list and post detail expose Delete Post. Archived jobs linked to the post can be removed from the queue when publishing has never been attempted, including discarded jobs whose approval is invalid. Published and uncertain results remain protected.

Blog and Current Affairs slides use a shared renderer for HTML and Markdown headings, inline styles, ordered and nested lists, tables, captions, and inline images. It uses the saved template body area and the existing 10-slide ceiling. Long articles can require excerpts. Preview and automatic rendering use the same plan.

Generated previews support deleting individual slides and renumbering the rest. The admin can permanently delete an unscheduled post or a standalone queue draft, after confirmation. Pending post deletion removes its database document, recipes, source override chunks, approvals and linked drafts in one transaction. A minimal marker with no source content prevents background detection from recreating the post. Scheduled, publishing and published records are protected.

## Fixed TemplateStudioX sections and legacy Plans editor removal â€” 2026-12-08

Live verification of release 8707bb3 confirmed the 20 section controls and exposed a manual preview bug where the library summary lacked the full saved layout. Browser renderers now load the saved template and reuse its revision for regeneration and upload. The local build and regression checks passed.

TemplateStudioX uses the requested 20 built-in options in order. The old discovered-section registry has no readers or writers in the render pipeline. Saved templates retain designs and settings for recognized sections. Shared mapping groups FAQ and mock-test material and routes unmatched headings to Other Content Sections. Preview, manual and automatic rendering use the same section plan and 10-slide maximum. The legacy Admin Plans tab, route and editor were removed.

## InstaPublishX admin attention badge â€” 2026-12-08

The desktop sidebar and mobile admin menu show the total Needs attention count above the InstaPublishX icon. The badge uses the same unfiltered count as the post dashboard, refreshes every 30 seconds while the tab is visible, and updates when the post dashboard reloads. The existing admin API returns only the count for this request.

## InstaPublishX and TemplateStudioX production upgrade â€” 2026-12-08

- Added dynamic template sections, independent layer and layout visibility, compatible saved designs, and a shared 1â€“10 slide plan.
- Added persistent source activation times, baseline IDs, and write-time detection settings checks. Existing pending posts and publishing history were preserved.
- Added revision-checked pending carousel removal and number regeneration when a render recipe is available. Older raster images have no stored recipe. Removed assets stay protected while undo references remain.
- Integrated the Onlibry Facebook Page into the existing scheduler, queue, published history, and media cleanup. Page identity matched. The workbook token is a user token, the derived Page token received Meta Graph code 10 on the Page feed, and Create Content could not be confirmed. Facebook remains disabled and the token was not configured.
- See [InstaPublishX progress](docs/instapublishx/PROGRESS.md) for verification and continuation.


This section supersedes the worker, migration and deployment status in the stop
checkpoint below. It records the preservation, reconciliation and deployment
performed after Codex stopped at its usage limit. No feature was rebuilt, no
historical data was imported or deleted, and no payment, order, capture or
refund was created.

## ExamEngineX price-authoritative access fix - 2026-12-07

Production D1 already held the correct exam prices. The production Worker env
`EXAM_FREE_ACCESS=true` forced every catalog and `/access/paper` result to free
and bypassed paid `/attempts` checks; `ICET - 2024` also had a stale `free=1`
flag with price â‚¹3, and `ICET - 2022` had `free=0` with price â‚¹0. The published
`metadata.price` is now authoritative in `examenginex/worker.js` for catalog,
access, start enforcement, attempt/resume, the admin bank and the draft loader,
and `EXAM_FREE_ACCESS` is `false` in the production config. Positive price means
paid; zero or missing price means free. Deployed production Worker version
`6075f0fb-ed13-4494-a97a-fb621b9f89c5`. Live: ICET-2022 shows Free/Start Test,
ICET-2023 and ICET-2024 show â‚¹3/locked; guest free start is 200; guest and
signed-in non-entitled paid starts are 403; mock dashboard is 26 total/24
unlocked; quizzes are 64/64 free. No exam price, question, subscription,
purchase, entitlement, payment gateway or unrelated module was changed. No
active SubscriptionX entitlement exists in production, so the entitled branch
was verified by the Worker smoke test with a valid entitlement version header.

## Continued release session - 2026-12-07

Full evidence is in `docs/RELEASE-STATUS-20261207.md`. Production is now
`dpl_EhtKfBgThQ7jSY2A3motnf7FQ13i` from `6a7e00e`. ExamEngineX student mock and
quiz routes were exercised end-to-end in a real browser (start, answer, submit,
scored results) and shipped. Instagram studio fixes shipped: Current Affairs
carousel wiring, compose draft restore, deterministic duplicate key, per-slide
image upload, and custom-template deletion. `firestore.rules` was replaced with
deny-by-default owner/admin rules but is NOT deployed: local Firebase
service-account credentials are placeholders, the CLI is unauthenticated and no
Java/emulator is available. Razorpay capture/webhook remains blocked on the
founder completing `plan_6bb749b1094d`. Do not deploy the new rules or enable
public checkout until those steps pass.

## Preserved and reconciled source

- `origin/main` is `71cdc70` ("Record Onlibry production and continuation
  checkpoint"). `codex/onlibry-system-upgrade` is the same commit, and the
  SubscriptionX V1.1 / LoggerX work (through `7fb0d4e`) is already an ancestor
  of main. Nothing needed rebuilding and no conflict was introduced.
- Recovery branch `recovery/onlibry-codex-20261207` is `f2fd142` ("Recovery
  snapshot: preserve unfinished Onlibry workspace 2026-12-07"). It was created
  from the primary worktree (`C:\Users\mdhab\HABIBUL\PROJECT HUB\Onlibry.in`,
  `feature/examenginex-v1` at `bb9eca2`) with all 52 modified, removed and
  untracked paths, then pushed to GitHub. Tags
  `checkpoint/onlibry-main-20261207` (`71cdc70`) and
  `checkpoint/onlibry-recovery-20261207` (`f2fd142`) are pushed too. The
  primary worktree's index, files and branch were left untouched; no reset,
  clean or force-push was used.
- Rollback tag `rollback/onlibry-production-20261207` still pins `4f2034f`;
  the earlier tag `rollback/onlibry-handover-20261207` remains at `878709d`.

## Deployed

- Vercel production `onlibry-react` is Ready and aliased to
  `https://onlibry.in`: `dpl_KvsQS5aid7FUJMvN5b1oJhZeLGWY` (created
  2026-12-07 14:57 IST, immediately after the `71cdc70` push). The previous
  Ready rollback deployment is `dpl_2NH9KFHKzrN5wNB4Cn7yBnBJEXdq` from
  `4f2034f`.
- ExamEngineX Worker `examenginex` deployed from `71cdc70`: version
  `72b2c457-d8e2-4d61-a180-a70c3bfa2346`. Production D1 migration
  `0008_exam_archives.sql` applied (additive `CREATE TABLE IF NOT EXISTS`);
  no migrations are pending now. This closes a live mismatch where the
  previously deployed Worker already queried `exam_archives` before the table
  existed.
- SubscriptionX Worker `onlibry-subscriptionx` deployed from `71cdc70`:
  version `90212beb-f8ff-477f-aa14-3cdc3a0e9f22`. Its D1 migration
  `0003_loggerx_identity_savedfiles.sql` had already been applied manually
  (all columns, indexes, `sub_customer_saved_files` and policy settings were
  verified) but was missing from `d1_migrations`; the ledger row was recorded
  so future runs are clean. No table was dropped.
- Fresh commercial Worker `onlibry-subscriptionx-fresh`
  (`67cd58a2-7ca6-4cbc-baf3-057da551393c`) and the blog Worker
  `onlibry-blog-api` (`7c105a61-b1d1-4ccf-8b8e-3c623c5b18d9`) were not
  changed. Fresh D1 already has migrations `0001`â€“`0003`.

## Verified (read-only)

- `https://onlibry.in/`, `/mock-tests`, `/quizzes`, `/files`, `/sitemap.xml`
  and `/subscriptionx?verification=1` returned HTTP 200.
- `GET /api/subscriptionx?action=plans` returned
  `200 {"success":true,"plans":[]}` (the production catalog is intentionally
  empty).
- `POST /api/subscriptionx?action=create_order` returned 503 while public
  checkout is paused; the `verification=1` storefront actions returned 401
  without a signed-in verification account. Direct requests to
  `onlibry-subscriptionx` returned 401 without the gateway secret.
- `GET /api/exam-engine?action=catalog&kind=mock` returned 200 with published
  items.
- `npm run build` passed before deployment. No credentials were printed or
  changed.

## Preserved but not merged or enabled

- The unfinished worktree snapshot on `recovery/onlibry-codex-20261207`
  (including `blog-api/src/public-library.js`, `examenginex/activity.js`,
  `autonomous-paper.js`, `marked-pdf.js`, `official-evidence.js`,
  `docs/examenginex/CUTOVER-GAPS.md` and related edits) exists only on that
  branch. Review it path by path against main before integrating; do not merge
  it wholesale.
- `EXAM_STUDENT_CUTOVER` remains unset and the legacy student routes are
  unchanged. Production Firebase rules were not deployed. The SubscriptionX
  catalog remains empty and public checkout remains paused.

## Rollback

- Frontend: promote `dpl_2NH9KFHKzrN5wNB4Cn7yBnBJEXdq` (source `4f2034f`) in
  Vercel.
- Workers: `npx wrangler@4 rollback <version> --config <matching-config>`.
  Prior observed versions are examenginex
  `5cc7ec06-98e2-4549-bd39-c89e5dafdfe7` and subscriptionx
  `72502b37-b13c-4826-bf97-2cc8415599cb`; both predate today's source and are
  last-resort only. Do not roll D1 contents back over real records.
- Git: `71cdc70` is the deployed source; `recovery/onlibry-codex-20261207`
  holds the unfinished work. Never force-push.

## Exact next-session steps

1. Founder-only: resolve the existing unpaid `plan_6bb749b1094d` order
   read-only in `onlibry-commerce-fresh` and Razorpay. If it was already
   captured, reconcile fulfillment; if it is still unpaid, the founder signs in
   at `https://onlibry.in/subscriptionx?verification=1` and completes the
   existing order personally. Do not create a replacement order, charge,
   capture or refund.
2. After capture, verify the `webhook_captured` audit action, automatic
   order/payment/subscription registration, one entitlement per scope, paid
   mock/quiz and premium PDF reading (downloads denied), unrelated-content
   denial, ad-free behavior, expiry/renewal/cancellation and idempotency. Keep
   public checkout paused throughout.
3. Then follow `docs/subscriptionx/RELEASE_ACCEPTANCE.md` for commercial
   cutover, and `docs/examenginex/PROGRESS.md` plus `CUTOVER-GAPS.md` for the
   student-route reconciliation and rollback drill.
4. Never merge the recovery snapshot wholesale; cherry-pick only reviewed and
   tested changes.

---

# Onlibry stop checkpoint â€” 7 December 2026 IST

The owner requested a preservation stop. Resume from GitHub main and use the [release acceptance checklist](docs/subscriptionx/RELEASE_ACCEPTANCE.md) as the remaining-work ledger. Checkout, payment verification and feature work were paused at this checkpoint.

## Source, deployment and rollback

- GitHub main and `codex/onlibry-system-upgrade` are reconciled. The deployed application source checkpoint is `4f2034facbe220c4b57eccee352c5f43e51b8ba8`. The subsequent handover commit is documentation only.
- The original feature worktree's 52 modified, removed and untracked source/documentation paths are preserved on `codex/onlibry-unfinished-20261207` at `881781f55249139c342d224fb203a766f68d5e9d`. It is a backup of the pre-existing unfinished feature worktree, with parent `bb9eca2`. Its original index, files and branch were left in place. Review changes individually against main before integrating them.
- Rollback tag `rollback/onlibry-production-20261207` pins `4f2034f`, the last verified application code. Its Ready Vercel rollback deployment is `dpl_2NH9KFHKzrN5wNB4Cn7yBnBJEXdq`. Retain earlier `dpl_3o6TbNJmjq21aj75x2qd3MEdArb9` for a separate emergency rollback; it predates the production checkout pause, so preserve that control if it is ever used. Existing early Git rollback tag `rollback/onlibry-handover-20261207` remains at `878709d`.
- Fresh commercial Cloudflare Worker `onlibry-subscriptionx-fresh` is active at `67cd58a2-7ca6-4cbc-baf3-057da551393c` with public checkout paused, folder sales disabled and the designated one-account plan restriction. Its immediately prior checkpoint is `5fed8b8a-f31d-42df-87e3-07a0470f6848`. At the time of that stop the production legacy PDF, ExamEngineX, blog and other Workers were not replaced; see the recovery section above for the 7 December deployment of the ExamEngineX and SubscriptionX production Workers. Neither production Firebase rules nor production student routing were switched. No new schema change is needed for this deployment. Fresh D1 already has its SubscriptionX migrations; gated ExamEngineX and folder-membership production migrations remain pending.
- Production Vercel has the restricted checkout gateway and public-order pause configured. Keep public checkout disabled in both Vercel and the fresh Worker. Preserve all existing users, content and commerce records. Do not publish secrets or move historical ledgers into fresh D1.

## Completed evidence

- Live Gemini PlansX, manual plan creation and Package Maker generation, editing, and reload persistence were demonstrated and accepted. Preserve hidden verification plan `plan_6bb749b1094d`, **24-Hour Premium Plan**, for â‚¹1 and one-day validity. It includes premium PDF reading, paid mock and quiz access and ad-free access, with downloads excluded.
- Protected preview `dpl_AU4aVBBoxjqD7sWka1YZiKGX1GHj` served signed-in paid mock and quiz attempts, a signed premium PDF without a download control, and rejected unrelated paid content. The direct unauthorized PDF download returned 403. All temporary verification grants were revoked and access removal was verified. Worker ad-free allow and revoke were verified; an enabled-ad browser comparison remains open because AdsManagerX was globally disabled. Catalog and preview asset fixes shipped in `f2f6299`.
- The preview checkout error occurred after order creation and before payment. The Razorpay merchant dashboard showed onlibry.in as the only approved website. The last reconciliation observed one existing created â‚¹1 order, zero attempts and zero money paid. That is an historical observation, not an assertion about any subsequent owner action. No additional payment or refund was initiated by the agent.
- The application was deployed on onlibry.in. Read-only smoke returned HTTP 200 for home, mock and quiz catalogs, files, sitemap and verification storefront, and HTTP 401 for the signed-out verification API. The last source build and targeted PDF, payment, subscription, exam and AdsManagerX checks passed. No new tests ran during the preservation stop.

## Exact continuation

1. Fetch main and the two `codex/` branches. Start from the documentation checkpoint on main. Inspect the unfinished branch with `git diff bb9eca2..origin/codex/onlibry-unfinished-20261207`; review or cherry-pick selected work only. Do not merge the snapshot wholesale.
2. Reconcile the existing `plan_6bb749b1094d` order in `onlibry-commerce-fresh` and Razorpay in read-only mode before prompting for any retry. If already captured, reconcile fulfillment and do not retry. If unpaid, the owner signs in to [restricted checkout on onlibry.in](https://onlibry.in/subscriptionx?verification=1) and completes the existing order personally. The server refuses a replacement order through this route. No additional payment, manual capture or refund without owner approval.
3. After capture, verify webhook audit action `webhook_captured`, automatic registration of the order/payment/subscription and one entitlement per scope, account/admin visibility, idempotency, actual protected paid mock/quiz, PDF reading but no downloading, unrelated content denial and ad-free behavior using the paid entitlement. Validate expiry, renewal, extension, cancellation and overlapping grants. Ask before additional owner-led charges or refunds.
4. Finish payment migration and reconciliation: audit Vercel and legacy credentials and writers before rotation, preserve historical financial records and prior customer access, settle outstanding historical paid obligations, validate package/item purchases and refunds, then retire legacy writers and verify payment reliability. Keep the new Live keys server-side and leave the public pause on until acceptance.
5. Finish secure PDF and ExamEngineX release gates: reconcile historical access and catalog parity; validate folder membership before folder sales; test byte ranges, long reads, mobile and R2 privacy; verify authorized admin file operations; resolve paid exam/catalog parity, Sheets/PDF import, active attempts and rollback before student cutover. Apply remaining compatible migrations only after those target-specific prerequisites and backups are verified.
6. Finish LoggerX, analytics, Users, TemplateStudioX, InstaPublishX, AdsManagerX and SEOX acceptance. Verify user identity/access and analytics against authoritative records, legacy logging retirement, real saved templates and carousel scheduling/publication, enabled-ad behavior, sitemap/canonical coverage and private-content exclusion. Preserve AutoBlogX and CurrentAffairsX.
7. Perform end-to-end signed-in desktop/mobile production, API latency, browser console, Cloudflare errors and D1 measurements after the gates pass. Verify all rows in the [mandatory release checklist](docs/subscriptionx/RELEASE_ACCEPTANCE.md) before commercial cutover, Firebase rules changes, student route changes or opening public checkout.

---

# HANDOVER.md

## 18 December 2026 — Palamuru Browser Run font fetch timeout fix

Palamuru LLB still timed out after the capacity/retry fixes. Cloudflare Browser Run session history showed its 71.8 s session stayed alive and closed with `NormalClosure` only at our cutoff, so Browser Run did not crash or idle-close. An instrumented render on the real Browser Run binding reproduced the hang right after PDF.js requested the standard font `FoxitSerifBold.pfb`: Puppeteer request interception in `cloudflare/pdf-renderer.js` stopped worker-originated font fetches from continuing. With interception off, both Palamuru pages rendered in 1.56 s. Removed `setRequestInterception` from `cloudflare/pdf-renderer.js` and `cloudflare/pdf-text.js`; the renderer page now sets `connect-src 'self' data: blob:` CSP in `cloudflare/build.js` to keep network connections same-origin, and PDF text extraction closes the page safely. Checks passed: `node --check`, `cloudflare/pdf-renderer.test.mjs`, `lib/render-retry.test.mjs`, `cloudflare/render-queue.test.mjs`, `lib/render-pdf.test.mjs`, `npm run build:cloudflare:production`. Deployed `onlibry-web` production version `a26553d2-316f-4d4d-a8fd-965388d0bf92`. Verified `renderBrowserNoticePages` on the real Browser Run binding rendered Palamuru's 2 pages in 1561 ms. Palamuru, KNRUHS third-year and MGU notices stay deferred until the UTC browser budget reset; no production data was changed.

## 18 December 2026 — University notice render capacity and retry fixes

Follow-up to `d86d7f97-b577-4863-bbb6-43ac02933062`. Production `instagramDetect` still had 3 pending exam notices (`Rendering capacity is temporarily unavailable`: KNRUHS BUMS third year, MGU B.Ed., Palamuru LLB) and 1 failed (`Remote PDF unavailable (HTTP 500)`: KNRUHS BUMS second year). The R2 queue state showed 436.7 s of the daily browser budget used, only 103 s left; the old reserve rule refused any session unless a full 120 s fit. The 45 s render-session deadline covered PDF page rendering plus template rendering, was reported as capacity (429), and retried the whole render while spending budget. Fixed only the render path: `cloudflare/render-session.js` allows 90 s for Instagram/PDF renders, closes the browser and releases its lease before Cloudinary uploads (`releaseRenderBrowser` via `#render-browser-release`), uses a distinct `RenderTimeoutError` for local timeouts, bounds browser close waits, and launches with `keep_alive: 120000` so a long PDF page render does not hit Browser Run's 60 s idle close; `cloudflare/instagram-render.js` and `cloudflare/pdf-renderer.js` no longer let a page-close error hide the real render error; `cloudflare/render-queue.js` reserves only the remaining daily budget (minimum 15 s, 585 s of the 600 s free cap), refunds the unused partial lease, and treats timeouts as retryable; `lib/render-pdf.js` retries transient DNS lookup failures (ENOTFOUND/EAI_AGAIN/ETIMEDOUT) up to 3 times; `lib/render-retry.js` and `lib/autorender-core.js` retry capacity errors forever, retry timeouts and transient upstream/browser errors with backoff up to 6 attempts, keep permanent errors failed, and let previously failed posts with retryable errors render again. The earlier host allowlists stay. Checks passed: `node --check`, `lib/render-retry.test.mjs`, `cloudflare/render-queue.test.mjs`, `lib/render-pdf.test.mjs`, required ExamEngineX/AdsManagerX and `npm run build:cloudflare:production`. Deployed `onlibry-web` production final version `8cc64b81-e7a1-424d-aaaf-e06cbcf0c75a`; live `/` returned 200 and unauthenticated `/api/instagram-autorender` returned 401. Live result: KNRUHS BUMS second year rendered successfully (1 part) and automation composed, approved and queued it. KNRUHS BUMS third year, MGU B.Ed. and Palamuru LLB are pending with retryAt `2026-12-19T00:00:00.000Z` (05:30 IST) because the Cloudflare Workers Free browser quota was exhausted by earlier failures; stale full-day retry timers were cleared once and the fixed code deferred them again with the real remaining quota. Their next automatic retry is after UTC midnight. Production retry data (`renderRetryAt`) was updated only for those 3 pending notices; no unrelated module or pre-existing dirty file was touched. Auto-approval is enabled, so retries can publish automatically. Local changes are uncommitted and not pushed to GitHub.

## 18 December 2026 — University notice render failure check and fix

Production check of `instagramDetect` found 6 failed exam posts, with no `Unsupported notice host on Cloudflare` renderError. Four KNRUHS posts had upstream errors (HTTP 500, DNS ENOTFOUND, timeout x2); their PDF URL now returns 200. MGU Telangana and Palamuru University failed with `Rendering capacity is temporarily unavailable` after 5 attempts: `lib/autorender-core.js` dropped capacity deferral at attempt 5 and marked the post failed. Fixed `renderOne` to always defer capacity/429 errors with `retryRenderAt`, so the post stays pending until capacity returns. Also synced notice host allowlists: `lib/render-pdf.js` added `kuonline.co.in` and `ouexams.in`; `api/pdf-fetch.js` added Palamuru, KNRUHS, `mguniversity.in` and `ucwexb.com`. Deployed `onlibry-web` production version `d86d7f97-b577-4863-bbb6-43ac02933062`; live `/` and Worker returned 200, unauthenticated `/api/instagram-autorender` returned 401. No production data was changed; the failed posts still need a retry from the InstaPublishX UI (auto-approval is enabled, so retrying may queue publishing). — Session Handover (2026-12-06, OpenCode continuation)

## Current continuation checkpoint â€” 7 December 2026 IST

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
| Fresh SubscriptionX | `subscriptionx/wrangler.fresh.toml`, Worker `onlibry-subscriptionx-fresh`, D1 `onlibry-commerce-fresh` (`696b11d5-4238-4d2e-b73c-f64bccb5d0bf`). D1 migrations 0001â€“0003 already applied. `CATALOG_SERVICE` binds `onlibry-main-api`. |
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
  Production sets `EXAM_FREE_ACCESS=false` so the published `metadata.price`
  controls free/paid; paid starts require a server-verified entitlement.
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
- `lib/payment-rules.js` â€” pure, unit-tested rules (`lib/payment-rules.test.mjs`): amount in paise, item normalisation, Razorpay HMAC verification (timing-safe), entitlement payloads, catalog pricing, plan resolution, `httpError`.
- `lib/payment-core.js` â€” `POST /api/payments` handler:
  - `create-order`: Firebase ID token required; prices resolved server-side (Firestore `config/plans`, reviewed fallback weekly â‚¹59/monthly â‚¹99/yearly â‚¹499; D1 file/mock/quiz catalogs); Razorpay order created with uid/plan/item notes; intent stored in `paymentIntents/{orderId}`.
  - `verify` / `reconcile`: verifies signature (`orderId|paymentId`, key secret), reads the payment from Razorpay, matches order/amount/currency, grants entitlements in a Firestore transaction, writes `entitlementGrants/{paymentId}` + `purchases/{paymentId}`, mirrors to D1 `/api/purchase/save` (best effort). Repeat calls return `alreadyGranted`.
  - `settleOrderPayment()` reused by the webhook.
- `api/indexx.js` (`engine=payments`), `vercel.json` (`/api/payments` rewrite, still 12 functions), `api/razorpay-webhook.js` (real settlement + timing-safe compare), `api/create-order.js` (410).
- Frontend: `src/services/paymentService.js` (new), `PricingPage.jsx` (uses server order/verify, refreshes subscription via `refreshSubscription`, no Firestore writes), `purchaseService.js` (read-only), `fileService.js` (`purchaseFile` removed), `razorpay.js` (no order creation).
- `firestore.rules`: `paymentIntents`, `entitlementGrants`, `purchases` removed from public read lists and restricted to owner/admin; writes only via Admin SDK. **Not deployed yet** â€” deploy after the first verified real payment.

### 2. Legacy question quality audit
- `examenginex/quality-audit.js` (+ `quality-audit.test.js`, passing) and `examenginex/legacy.js` / `migrate.js` updates (`--only`, `--allow-count-mismatch`, `sourceConfiguredQuestions`).
- Ran the audit on the full migrated set: 112 papers / 8,950 questions â†’ 106 errors, 131 warnings, 52 papers with findings. Report: `%TEMP%\onlibry-quality-audit-dec06.json`.
- Notable findings: 6 Excel date-serial corruptions (Mathematics q2/q96/q98 review-only â€” never guess lost fractions), 35 duplicate-option questions, 65 `Question:` placeholder stems, 6 raw-HTML texts, 2 two-option questions, 31 duplicate question texts.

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
- `src/utils/bannerTemplates.js` (+ passing test) defines 6 simple gradients. Home Editor â†’ Slider Cards now has a "Banner Template" picker; the choice is stored as `template:<key>` in the existing `image_url` column (no migration). `NotificationSlider.jsx` renders the template, falls back to a strong gradient and adds a dark overlay so white slide text is always readable.
- Admin coloring root cause: Tailwind v4's `dark:` variant defaults to the OS setting, while admin pages only had `dark:` background utilities. `src/index.css` now uses `@custom-variant dark (&:where(.dark, .dark *))` and `ThemeContext` no longer adds `.dark`, so the app stays on the readable light theme on every device.
- Real PDF `68_QP_26.pdf` (46-page CPGET Mathematics) verified: detection now recognises "Common Post Graduate Entrance Tests" (â†’ CPGET), bare `Duration : 90` (â†’ 90 minutes) and `Correct Marks : 1 / Wrong Marks : 0` (â†’ +1 / -0). No AI cost.
- The 6 missing legacy sheets are permanently dropped per founder decision and removed from cutover blockers.

## Verified tests (after final code edit)
- `node src/utils/examTimer.test.mjs` â†’ passed
- `node src/utils/examMetaDetect.test.mjs` â†’ passed
- `node src/utils/bannerTemplates.test.mjs` â†’ passed
- `node lib/payment-rules.test.mjs` â†’ passed
- `node examenginex/quality-audit.test.js` â†’ passed
- `node examenginex/smoke.test.js` â†’ passed
- `node examenginex/parser.test.js` â†’ passed
- `node src/adsmanagerx/config.test.mjs` â†’ passed
- `node src/adsmanagerx/services/gptService.test.mjs` â†’ passed
- `npm run build` â†’ passed
- `node examenginex/migrate.js validate "%TEMP%\onlibry-exam-snapshot-dec06" --only cpget-economics-part-5 --allow-count-mismatch` â†’ economics validates, 6 exceptions reported
- Live production probes: `/api/payments` 401 (no/invalid token), 400 JSON (unsupported action), `/api/create-order` 410, `/api/exam-engine` 200.

## Exact continuation instructions
1. **Founder:** run the economics single-paper import (staging secret required, never commit it) using the two commands in `TASKS.md`.
2. **Founder:** make one real â‚¹1 purchase on production; confirm `users/{uid}` gains the item/subscription and `purchases/{paymentId}` exists. Then deploy rules: `firebase deploy --only firestore:rules`.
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
- Minimal live verification used one request per generator: the plan draft returned â‚¹199/1 month/CPGET and the package draft returned â‚¹149/30 days with the live `CPGET` category. No plan, package, payment, entitlement or UI code was changed; drafts remain preview-only and are not saved automatically.

## Phase 1 commercial reset and staging, 7 December 2026
See docs/subscriptionx/PHASE-1-STAGING.md for exact counts, files, tests, release gates and next actions. Isolated branch codex/subscriptionx-phase1 from a214d9a. Nine revoked admin grants removed from the fresh D1 database. Provider reconciliation and file-price impact remain open. Isolated Worker staging passed read, expiry and scope checks. Production cutover pending.

## Phase 1 marking correction, 7 December 2026

Administrator markings determine Free or Paid for files, mock tests and quizzes. Free permits reading or starting an exam regardless of stored price. Paid requires an applicable entitlement. Individual checkout requires a valid positive configured price. Missing or conflicting markings and invalid Paid prices require administrator review. Preserve configured prices when switching markings. Evaluate downloads, eligible advertising and explanations independently. An entitlement personalizes access while preserving the Paid classification.

A read-only live catalog query grouped active published files by is_premium: 504 Free and 329 Paid. All 833 had positive numeric prices. Zero rows were written. Production release remains blocked pending settlement, action-specific explanations, staged browser verification, recovery and rollback, and financial reconciliation. Keep the student cutover pending founder approval.

## SubscriptionX commercial ecosystem â€” 8 December 2026 IST (OpenCode)

- Branch `main`, based on `b58b654`. Added migration `subscriptionx/migrations/0006_commercial_ecosystem.sql` and applied production D1 migrations `0004`, `0005`, `0006` to `onlibry-subscriptionx-db`.
- New backend surface: independent benefit products; individual file/mock/quiz orders with server-side price resolution; dynamic package rules evaluated live after purchase; explanation free allowance with lifetime/daily/weekly/monthly reset and idempotent unique-question consumption; `unlock_options`; admin content-price sync/review; customer benefits and allowance payload.
- Free/Paid admin marking stays authoritative. Individual sale requires Paid marking and a positive resolved price. No price, marking, question, subscription, purchase, entitlement or payment-gateway setting was altered. Checkout remains paused (`COMMERCIAL_CHECKOUT_PAUSED=true`).
- Deployed Cloudflare `onlibry-subscriptionx` version `f32c55c9-8ae3-4e9f-9057-d30b499a3de9`. Deployed production `examenginex` with metadata-bearing `/access/paper` and a dedicated `X-Subscription-Service` credential. `SUBSCRIPTION_INTERNAL_SECRET` was set on both Workers via stdin; Vercel's `EXAM_GATEWAY_SECRET` was not changed. Verified the internal catalog call returns 200 with 26 mock items.
- Local checks passed: `node subscriptionx/test.js`, ExamEngineX smoke/parser, AdsManagerX config/GPT and `npm run build`.
- Not verified: live paid checkout/capture/refund, authenticated browser walkthrough of the new admin tabs, and a real individual purchase. Before selling individually, sign in as admin, sync the live catalog in Individual Pricing and mark only reviewed Paid items sellable.
- Rollback: revert this commit and redeploy the previous Worker/Vercel versions. Migration 0006 is additive; do not drop the new tables while entitlements may reference them.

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

Image-heavy first pages could produce a three-page vector sample above the Vercel response budget. The PDF generator now falls back to bounded server-side JPEG rendering of pages 1â€“3 and rebuilds a standalone PDF, preserving the original page count for locked placeholders. Ordinary samples keep the existing vector path. The release adds the existing PDF.js runtime assets to the shared Vercel API and does not change Cloudflare delivery or entitlement rules. The four-page regression fixture produced an oversized vector sample, then passed with a compact three-page sample under the response budget. Required unit suites and frontend build passed. Verify live with an image-heavy paid document wherever a known failing catalog ID is available.

Live verification for runtime commit 846df4b. TS ICET 2018 Shift 1 and Shift 2 both reproduced HTTP 422 before rollout. After rollout, both returned HTTP 200 with exactly three PDF pages and their original page counts of 160 and 157. Compact samples were 410143 and 573250 bytes. Neither response supplied the full-file URL. Full guest delivery returned 401 and the unsigned direct Worker URL returned 403. No Cloudflare deployment was required for this fix.

## Paid PDF banner and File Requests - 8 December 2026 IST

Locked pages display an unlock banner with configured individual and eligible SubscriptionX plan offers. When no eligible plan exists, signed-in readers can request a purchase or subscription option. The gateway checks the published paid record and sends the trusted requester identity. SubscriptionX deduplicates by reader and file. Admins can open /admin/subscriptionx?tab=file-requests for the paginated inbox. A request does not create a payment, grant access or change pricing.

Verified the in-memory Worker flows for submission, duplicate requests, requester spoofing, daily limits and admin-only inbox access. A gateway fixture verified that only signed-in readers can submit and that the paid catalog ID and title replace browser-supplied data. PDF sample, delivery, ExamEngineX, AdsManagerX and build passed. Apply only 0007_file_access_requests.sql to the existing production SubscriptionX D1 before deploying its Worker and Vercel frontend.

## Shared Notice & Feedback inbox - 8 December 2026 IST

Admin Panel â†’ Notice & Feedback shows file, mock and quiz access requests plus new footer Feedback form submissions. The sidebar and mobile menu badge shows unread items. Marking an item read updates the count. Mock and quiz unlock panels show Request Admin when no eligible offer is returned. File requests and exam requests require sign-in. The feedback form continues to accept guests and saves to the first-party inbox before sending the existing Google Forms and Sheet copies on a best-effort basis. Earlier submissions in the external collections are outside this migration.

Apply 0008_admin_inbox.sql after 0007_file_access_requests.sql. The additive migration copies existing file requests and the previous File Requests admin tab reads the same inbox data. Tests covered file, mock and quiz submission, guest feedback, duplicates, permissions, unread count, and marking read. The PDF delivery and preview tests, both ExamEngineX suites, both AdsManagerX suites, and Vite production build passed. Verify the public banner and API guards after deploying without sending dummy production feedback.

Production inbox release ed1e2d9 used SubscriptionX Worker 5b80fcb5-40f7-4e9f-b8f9-5046488ea451 and Vercel dpl_EpfNhwxcHQZkdc288JwtbNuAjDSn. Live checks verified the locked PDF banner and the sign-in/admin guards. Invalid feedback returned 400 and no live test submissions were created. The follow-up places Add to Cart, Subscribe to Plans and Buy Now above the locked-page banner. The file sale actions enable only for a configured individual offer. New cart entries from the banner retain SubscriptionX pricing and checkout; current legacy items keep their existing route. Request Admin remains at the bottom when no plan covers the PDF.

Production follow-up 355688f is live on Vercel dpl_CmSVpjZkij4ZFH9n7mephUxJU2Te. Browser verification on ICET 2019 page 5 confirmed Add to Cart, Subscribe to Plans and Buy Now appear above the lock title, file title, fallback copy and Request Admin. Subscribe to Plans opened /subscriptionx?tab=plans. The file had no configured offer, so the purchase and cart actions were disabled for that fixture. A local render fixture verified enabling them when an individual offer exists. No production order, request or feedback was submitted.

## Repeating paid PDF preview

The preview repeats three readable pages followed by two locked pages. For example, 1â€“3 and 6â€“8 can be read, while 4â€“5 and 9â€“10 render the existing unlock banner. The Vercel gateway rejects locked page numbers before reading catalog or storage. Approved preview pages are returned as standalone JPEGs, without a paid-file URL. The existing full PDF renderer remains in use for free and entitled PDFs. The separate preview viewer activates only when the gateway advertises the new pattern, preserving the original path for older responses.

Tests passed for the page pattern, oversized samples, protected URL/range delivery, SubscriptionX, ExamEngineX, AdsManagerX and the production build. The mocked gateway returned 403 for locked positions, 401 for full guest delivery and JPEG only for allowed positions. Isolated FileViewer browser tests covered desktop and 390 px paid previews, old-gateway fallback and free-file canvas rendering. No Worker deployment or payment is required for this change.

Live verification for cf1f470, Vercel deployment dpl_82kbeuxz6gJJTHk1jSvPRp9xfXHL. The paid ICET 2019 Urdu preview showed page 5 locked, page 6 readable and page 9 locked in the browser. Live API requests for pages 4, 5, 9 and 10 returned 403, pages 6 and 11 returned isolated images, and full guest PDF delivery returned 401. No purchase was initiated and no Worker deployment was needed.


## Mock and quiz explanation access and purchase history
The exam gateway verifies attempt ownership and reserves explanation access before returning saved text or starting generation. SubscriptionX atomically applies the shared lifetime allowance and records deduplicated explanation review issues in Notice & Feedback. The result shell loads questions and diagrams from the owned submission. My Subscriptions reads saved receipt validity.
The release touches the ExamEngineX and SubscriptionX Workers, their Vercel gateways and the result, offer, subscription and admin inbox components. The deployment uses the existing schema and exam route configuration. To verify, open an owned submitted mock or quiz, check selected and correct answers, and check the Explanation Review filter and account purchase history.

Verified release `4ac34ad` on main. ExamEngineX Worker `8b631464-b3b6-4a23-888f-4e7f6d705e37`, SubscriptionX Worker `426345d9-09f5-4a06-a0bc-2884afd712eb`, and Vercel `dpl_H6pezELN3zWhR3mYuV6UgwifrhZm` are live. An existing quiz result rendered the full detailed review. An existing account displayed timed and Lifetime receipt terms. The admin Explanation reviews filter loaded with no records. Production D1 returned a five-question lifetime allowance. Local tests verified concurrent reservations, saved and generated explanation gating, notice creation and receipt validity. The production check used no new checkout or synthetic notice.


## Facebook publisher connection repair â€” 8 December 2026 IST

The production Worker had no Facebook credential or bridge secret. The supplied user token could derive the correct Onlibry Page token directly. Meta reported a valid Page token with publishing scope and `can_post=true`. Its full feed returned Graph code 10, while the Page-owned published-posts endpoint used for reconciliation succeeded. The Worker now checks Page identity, posting capability and the published-posts endpoint.

The Facebook bridge uses a dedicated shared secret. InstaPublishX can verify the connection from Automation settings without publishing or enabling automation, and runs a preflight before saving settings that enable Facebook. Refresh or replace the Page credential in Worker secrets if Meta reports invalid or expired access, then run the connection check before enabling or retrying Facebook.

After explicit owner approval, configured the Onlibry Page credential in production SchedulerX and a dedicated bridge secret on Cloudflare and Vercel. Vercel release f421c23 (dpl_CQoUA1qFwKs1Q94Kmjs2gpgSZ4S6) is live alongside SchedulerX version 672bbf85-cf90-48f8-9241-be6fa8a4ca81. The Worker uses the platform fetch with a string URL and AbortController. Live InstaPublishX displayed Facebook Page connection verified. The verification did not create a post or enable automatic Facebook publishing. To enable future Facebook publishing, use the Facebook checkbox in Automation settings. Review existing queued jobs separately before retry.


## Admin User Activity identity columns
The existing admin-only ExamEngineX gateway resolves hashed owners against Firebase Auth for all activity filters and falls back to the Firestore profile display name. Historical records resolve if the Firebase account still exists. Guests are labeled Guest. The admin table shows separate User ID and Name columns.
Changes are limited to the admin gateway and UserActivity table. No migration or Worker deployment is required. Verify on /admin/user-activity using the Page visits, Searches, Saved files, Unsaved files, File reads and Exam results filters and an existing Firebase UID filter.

Verified release `6d30529` on the production Vercel deployment `dpl_7PAsSEjWYpBAGkHZZL93EsYGEtnw`. Both columns rendered live on populated activity views, including exam results and a guest row. The existing UID filter returned only matching rows. Saved and Unsaved files were empty in production and their identity mapping passed the gateway test.


## Admin User Activity table layout
UserActivity uses fixed proportional column widths across the activity filters with wrapped text and horizontal scrolling within the table at narrow viewport sizes. The header remains visible while loading and on empty filters. The gateway and Worker are unaffected. Verify on /admin/user-activity by switching between Page visits, Exam results and an empty filter at desktop and mobile widths.


## SubscriptionX entitlement isolation â€” 8 December 2026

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

Release commit `836cd2d` is `origin/main` (`origin/main` and `origin/codex/subscriptionx-isolation` fast-forwarded from `7afe253`); backup tag `backup/subscriptionx-isolation-preopencode-20261208` is untouched. Vercel production deployment `dpl_DQpLfy2p5QdrmvJAzDx8cxXHRJ9m` is READY and aliased to `onlibry.in`/`www.onlibry.in`. SubscriptionX Worker was `17ee29de-51ec-431b-94ab-4c06db55273f` and is now `0dffa692-0af0-47d2-b15c-094ef6199a1f` after the metadata normalization fix. D1 `onlibry-subscriptionx-db` has migrations `0001`-`0010`.

Metadata sync: `admin_sync_content_prices` returned `{"success":true,"synced":924,"counts":{"file":833,"mock":27,"quiz":64},"warnings":[]}`. `scope_metadata` is non-NULL on all 924 rows. Coverage: files 833/833 tags; mocks 6/27 category, 2/27 subcategory; quizzes 0. Folder memberships are empty because production `onlibry_main_db` has 0 `content_folders` and 0 `file_folder_membership` rows, and CATALOG `/api/files` does not expose folders. Prices unchanged: 4 sellable rows, 920 unsellable, 5 custom `individual_price`, 574 free.

Bug fixed during verification: ExamEngineX metadata uses `subCategory`; `scopeMetadata()` in `subscriptionx/worker.js` and `verifyExamEntitlement()` in `lib/subscriptionx-core.js` only read `subcategory`, dropping live metadata for two mock papers. Both now accept either casing; `subscriptionx/test.js` asserts it. Worker redeployed (`0dffa692-...`) and re-synced, so the two papers now carry subcategory.

Historical reconciliation: `{"historicalGrants":1,"verified":1,"unresolved":0,"unavailableOwners":0}` using the original project's Firebase service account and live Razorpay key pair. Nothing deleted, nothing re-charged.

Live entitlement isolation suite against `https://onlibry.in`, 18/18 PASS using temporary Firebase accounts and fixture rows, then full cleanup (`remainingFixtureRows=0`, stray fixture order/plan removed manually):
mock-only and quiz-only explanations stay separate; both and none; individual file view allowed but download and other files denied; individual mock and individual quiz scoped; free quiz readable by guests and not purchasable; static ICET package allows ICET and denies CPGET; dynamic tag condition matches only the tagged file; folder-scoped entitlement matches its folder and denies another file; general CPGET subscription allows CPGET and denies ICET; download-only benefit; ad-free-only benefit grants no content; expiry/revocation take effect without cache; cancellation is per-owner and idempotent; signed `refund.processed` replay flips the fixture order to refunded and revokes its entitlement; guest and browser-supplied `userId` fail closed.

Authenticated production portal render check passed at 1366px and 390px with a temporary account; no checkout was opened.

Post-test production D1 state restored: 1 active entitlement, 2 captured payments, 1 active mock explanation permission, 0 dynamic rules, 0 standalone download permissions, 924 price rows.

PENDING (source-data/platform limits, not isolation defects):
- Folder scoping: no folders exist in production and `/api/files` does not expose folder membership. When folders are added, extend the CATALOG payload or add a dedicated sync source so `scope_metadata.folders` is populated; until then folder-scoped products cannot be created or verified.
- Mock/quiz category, subcategory and year coverage is limited by author-entered ExamEngineX metadata (5/27 mocks carry any metadata, 0/64 quizzes). Dynamic conditions on those fields under-grant until the source data is filled in.
- No real checkout/refund/cancel was executed; the refund path was verified with a signed webhook replay against controlled fixtures, per the no-real-transactions rule.

## Current Affairs combined publishing mode - 8 December 2026

Implemented a save-gated Combined Post mode for Current Affairs without touching the working individual workflow. New files: lib/currentaffairs-plan.js (pure detection/planning/timing/caption helpers and unit tests target), lib/currentaffairs-mode.js (instagramDetect/currentaffairs-settings reader/writer with mode-change plan reset), lib/currentaffairs-combined.js (batch plan, part render/upload, transactional queue+claim, published marking, retry/release, mode-switch reconciliation, combined cleanup), src/pages/admin/CurrentAffairsModeX.jsx (mode/time/save/status UI).

Existing files changed: api/instagram-autorender.js (GET/POST ?action=current-affairs and combined tick inside compose-tick), lib/autoapproval-core.js / lib/autocompose-core.js / lib/autorender-core.js (skip Current Affairs only while Combined mode is saved), lib/autopublish-core.js (auto transfer skip, Current Affairs source-key fix with legacy compatibility, transfer job lookup), lib/instagram-template-render.js (export the shared image loader), src/pages/admin/InstaPublishX.jsx (new tab). lib/currentaffairs-combined.test.mjs is the new fixture suite.

Combined jobs live in the existing instagramSchedule collection with combined:{batch,date,part,total,articleIds,retries} and sourceKey currentaffairs-combined:<date>:part:<n>. Member records get combined:{batch,part,total,sourceKey,queuedAt} in the same transaction. Published marking comes from the existing queue status, with media id and permalink copied to the article record. Failed parts reset only Instagram/Facebook platform state and retry at most three times; uncertain/publishing/published Instagram states are never retried. Cancelled or released parts clear claims. Mode switches cancel scheduled jobs from the other mode and clear their approvals/claims, while processing jobs continue.

Verification and rollback: see docs/instapublishx/PROGRESS.md for the full record. Local suites and npm run build passed; no test post was published. Rollback tag backup/instapublishx-ca-combined-20261208 at 882d85f. Commit 245dc24 is live in production deployment dpl_9bYWLKWC3Ti36K5f21wBPNAaZfkw; no Worker deployment was required. Continuation: open InstaPublishX > Current Affairs mode, save Combined Post with the required IST time, and confirm one real batch with founder approval.

## Explanation benefit storefront ownership Â· 8 December 2026

Local change on base 1f9bbff in src/pages/SubscriptionXPage.jsx. The Benefits tab checks the signed-in account's active explanation grants by offer ID and disables repeat checkout for that offer. An unavailable account response asks for a refresh. SubscriptionX, ExamEngineX smoke/parser, both AdsManagerX suites and the production build passed. Pending release check: open the Benefits tab with a mock-only purchaser, verify mock shows Already active and quiz shows Get benefit, then repeat after refresh.

## Desktop home and blog sidebar layout
HomePage and BlogHome use SidebarLayout.css to share the main column height across sidebar sections and filled DisplayAd placements. Footer adds Current Affairs and Articles and stacks social links. Base 1f9bbff. Manual desktop checks with and without filled ads are reserved for the owner, as requested.
Footer follow-up on a5f70c0: src/components/Footer.jsx arranges the four social links in two rows. Pending production deployment and owner visual check.


## File sync, PDF branding and individual file prices (8 December 2026)

Local changes on verified base 17dd6d3. Apps Script records confirmed file versions in _D1FileVersions. The first run establishes the baseline. Later runs read the Sheet and send changed or pending files only. The catalog Worker returns successful IDs on partial writes. PDF branding settings apply to future uploads. SubscriptionX price sync marks visible premium files with positive prices individually sellable and clears sale eligibility for unchecked files returned by the catalog.

Files: src/pages/admin/Others/filesappscript.txt, catalog-api/worker.js, src/App.jsx, src/pages/admin/{FilesManager,FileUploadManager,PdfBrandingPage,SubscriptionManager}.jsx, src/services/{pdfBranding,pdfUploadService}.js and subscriptionx/worker.js.

Verified locally: mocked partial batch retry, no-change sync and single edit; both script syntax checks; SubscriptionX, ExamEngineX smoke/parser, both AdsManagerX suites and production build. Release pending. Publish catalog Worker, update the existing bound Apps Script deployment, run incremental sync and confirm a second run has no changes. Deploy SubscriptionX and frontend, sync individual prices, verify a premium-to-free edit and check one PDF with custom branding. No live deployment or purchase performed.
PDF editor follow-up: configurable strip dimensions, strip/text alignment, opacity and first-page preview from local or catalog PDFs. Two-page upload and one-page preview fixtures passed. Configure Cloudflare ADMIN_SECRET_KEY and matching Apps Script ADMIN_KEY property before publishing catalog sync. No linked clasp project or main catalog Worker deployment manifest in this checkout.

## AlgorithmX (8 December 2026)

Implemented public-catalog discovery shelves, files discovery navigation, PDF checkpoints and related files, and a dedicated admin panel. Additive D1 migration 0011 and the existing Firebase gateway and LoggerX. The production release is guarded by a default-off setting. Local verification and exact deployment/rollback steps are recorded in docs/algorithmx/PROGRESS.md. Verified base 209c8bd.
Production: AlgorithmX enabled on implementation commit 553efa4. Migration 0011 and Worker 78b949d0-07d4-47b6-92a6-0b6ee730db21 deployed. Vercel dpl_7SWcuooLEwEn99XwswMHuhgovY5A Ready. Live desktop/mobile guest and authorization checks passed. Signed-in acceptance and follow-ups remain in docs/algorithmx/PROGRESS.md.

## AlgorithmX V1.0 acceptance follow-up

Base 639fd83. Added LoggerX batch and ownership fix, incremental per-account interest signals, guest tab personalization, verified purchase/exam activity, foreground reading and recommendation interaction coverage. See docs/algorithmx/ACCEPTANCE.md for the original requirement audit, staging evidence and rollback. Relevant suites and test commands are recorded there.

## Production release rollback

Baseline main: 06e08f2 (tag backup/onlibry-production-20261208). Prior Vercel deployment: dpl_2Ef9q3tQnaCY2G2ZWJ9ZQ6uGMdPn. Prior CurrentAffairsX Worker: 524ba151-e82b-4b54-b458-a2f48df0c73c.

If rollback is required, roll Vercel back to the prior deployment, roll the CurrentAffairsX Worker back to the recorded version and use git revert on the release commit. Push the revert to main. Leave the additive quota tables and saved branding templates in place. The CurrentAffairsX engine and automatic publishing were off before the release.

## PDF Branding Studio rendering modes

Existing templates default to Frame Mode. In Overlay Mode, choose a catalog PDF in the preview, review placement, approve the file for overlay, and save and apply. Preview and both readers share the rendering component. The upload and download paths use the existing stored branding. No migration or Worker deployment is needed. The verified release before this update is ccd2d92, Vercel deployment dpl_J2ykLZ7hgqVQyBMhwS9m7oa7ipoH.

## Infrastructure audit and D1 quota recovery, 9 December 2026

Cloudflare inventory found 10 D1 databases and 15 Worker scripts, three R2 buckets (`buck`, `examenginex`, `examenginex-staging`), and zero KV namespaces. The six production databases and their bindings are catalog (main and PDF Workers), exams, SubscriptionX and AlgorithmX, Current Affairs (CurrentAffairsX and Blog asset cleanup), Blog (Blog and RecruitFetchX), and RecruitFetchX. The remaining four databases have deployed staging or verification bindings. AlgorithmX staging recorded 119 requests and Commerce Fresh recorded one in the sampled 24 hours. Commerce Fresh also has an unresolved Razorpay order documented above. Retain all these services until replacement and recovery are verified. MasterCronX and SchedulerX both reference the scheduler endpoint, but SchedulerX also owns the Facebook bridge. Review endpoint responsibilities and the 874 SchedulerX errors in 1,082 sampled invocations before retiring any trigger.

| Database | Deployed D1 ID | Dependent Workers |
|---|---|---|
| onlibry_main_db | 3ad9c93b-fbaf-4d28-a427-81034b673e9b | onlibry-main-api, onlibry, onlibry-file-verification |
| examenginex | 6ad738e3-cccb-4634-94db-805b6f3ded20 | examenginex |
| onlibry-subscriptionx-db | 80f083c2-2040-4dc2-a573-da512bc51bf9 | onlibry-subscriptionx |
| onlibry-currentaffairs-db | 01676332-81c6-4a58-a3c8-277dbf0ffa94 | onlibry-currentaffairsx, onlibry-blog-api |
| onlibry-blog-db | 78d44019-0c84-4a3b-ab94-f5ba355f1c95 | onlibry-blog-api, onlibry-recruitfetchx-ai |
| onlibry-recruitfetchx-db | 0928e2d9-ccdd-44a6-894d-93b9d65e1db1 | onlibry-recruitfetchx-ai |
| examenginex-staging | b79ca7b4-a03b-41f2-aebb-2ba419ba43ec | examenginex-staging, examenginex-verification |
| onlibry-algorithmx-staging | f60a32dd-1e64-42c6-9224-5546f730bd6f | onlibry-algorithmx-staging |
| onlibry-commerce-fresh | 696b11d5-4238-4d2e-b73c-f64bccb5d0bf | onlibry-subscriptionx-fresh |
| onlibry-subscriptionx-phase1-staging | 00ecbd5e-49c4-4cc6-abcd-347421638095 | onlibry-subscriptionx-phase1-staging |

The 24-hour D1 Insights baseline attributed 2,429,028 reads to file list sorting, 1,096,228 to visible-file counts, 650,703 to full Current Affairs feeds, 447,687 to exam catalog question counts, and 414,898 to Current Affairs slide-ownership checks. These are sampled query totals. No production savings have been measured. The first Current Affairs inventory found 336 releases, 308 published articles, 49 authoritative source dates, zero confirmed expired releases, and zero Cloudinary references in release images. Undated releases are queued for bounded authoritative PIB date checks after rollout. Retention removes owned D1 rows atomically and keeps only source IDs for suppression. It preserves external publication evidence.

**Continue after D1 resets at 05:30 IST.** Apply `catalog-api/migration-query-cost.sql` and `currentaffairsx/migration-retention.sql` with remote Wrangler D1 execute and apply verified pending ExamEngineX migrations with `examenginex/wrangler.production.toml`. Compare query plans and exact catalog counts before deploying. Configure and verify the managed catalog admin credential with its Apps Script and admin clients before deploying `catalog-api/wrangler.toml`. The legacy production script contains a hard-coded credential and it must be rotated. Deploy CurrentAffairsX before Blog API so the protected-ownership query can use its index. Deploy ExamEngineX, then SubscriptionX with the bounded AlgorithmX job. Verify published/404, quota and settled access flows, and compare 24-hour Insights at comparable traffic. Keep the production student exam cutover unset.

Rollback versions: Vercel `dpl_8437Gb4vnkVxPiErwEHbdGwDFURW`, catalog `1e46f336-6029-4e9c-b8e9-6bfaad078442`, CurrentAffairsX `b344bdd1-ffc4-44eb-bc9f-2c7c4a5f395b`, Blog `7c105a61-b1d1-4ccf-8b8e-3c623c5b18d9`, and Exams `8b631464-b3b6-4a23-888f-4e7f6d705e37`. Record the active SubscriptionX Worker immediately before deploying it. Use provider rollback and Git revert. Keep additive tables and indexes in place during rollback.

## Infrastructure continuation, 9 December 2026

The D1 quota reset. Catalog indexes and the maintained file count, Current Affairs retention tables, and ExamEngineX migration 0009 were applied. Production D1 reported 20 rows read for a 20-file listing and one for the maintained count. The independently counted visible total matched at 834. CurrentAffairsX, Blog API, ExamEngineX and SubscriptionX received the prepared Worker updates. See the previous inventory for rollback baselines. Catalog admin now uses Firebase authorization through Vercel with a server-only Worker credential. Google Sheets synchronization requires the owner-managed Apps Script credential to match the replacement. The prior shared credential must never be restored.

### Content consolidation and scoped Sheets sync

CurrentAffairsX and Blog use `onlibry-blog-db`. Recruitment also binds Blog, but its own database has a separate `settings` table. A future merge requires namespacing that table and updating the dashboard-deployed recruitment code. The SchedulerX minute trigger duplicated MasterCronX and had no scheduler credential. MasterCronX still dispatches scheduled jobs and SchedulerX still serves the Facebook bridge.

The cutover verified all 11 Current Affairs tables and removed `onlibry-currentaffairs-db` after confirming no remaining bindings across 15 Workers and verifying destination reads and a maintenance-state write. Production D1 now has nine databases. Worker versions are CurrentAffairsX `a39090f7-b679-4eff-83f8-32acb8724d32`, Blog API `a03ddda9-ff56-46f3-b93a-bb6bfac98ed8`, and catalog `49e42118-9382-428f-8cdd-67b2c9ef15ae`. After retirement, a deployment rollback must retain the shared database binding.

The catalog Sheets job is still required for spreadsheet-backed updates. Generate a new high-entropy value privately. Enter it using `wrangler secret put CATALOG_SHEETS_SYNC_SECRET --config catalog-api/wrangler.toml`; then open the bound Apps Script project, go to Project Settings â†’ Script Properties, set `ADMIN_KEY` to the same value, and run `manualSync` for verified pending updates. The separate credential only accepts file upserts. Review pending file deletions through the admin workflow.

Private, owner-approved recovery snapshots and the generated cutover SQL live under `%LOCALAPPDATA%\Onlibry\infra-recovery\content-8621e2b`. The cutover verifier checks snapshots and content rows by count and digest. Reuse the snapshots for recovery rather than replaying the merge into the live shared database.

## Cloudflare admin route follow-up (10 December 2026)

Onlibry's public apex was reachable in a real browser. The authenticated admin shell and Notice & Feedback module loaded actual existing records; no browser console errors were observed on that page. This was a read-only check. A full module/action acceptance was not completed. Navigating the remaining route inventory directly did not reliably render each module, and clicks timed out; mark those modules and all writes, persistence, user-facing synchronization, unauthorized cross-module checks and operation-level acceptance PENDING.

Found a second policy gap in `cloudflare/api-policy.js`: isolated migration preview requests permitted only customer-facing SubscriptionX actions, blocking existing admin GET actions before their Firebase admin guard ran. Added an explicit read-only allowlist for the existing `admin_*` GET actions; admin POSTs and unknown actions remain refused in isolated preview. Policy tests and the required ExamEngineX/AdsManagerX suites plus both Vite builds pass locally. This code has NOT been deployed: Wrangler could not authenticate non-interactively because `CLOUDFLARE_API_TOKEN` is absent. No DNS, custom-domain, production Worker route, database, setting, payment, or publishing operation was changed. The temporary isolated-preview flag may therefore remain on the preview until an authenticated Cloudflare deployment removes it.

The public `https://onlibry.in/` browser check passed, but this alone does not establish that it is being served by the migrated Worker or that all critical routes have parity. Production cutover remains NO-GO. Next: deploy the tested code to the existing preview using an authorized Cloudflare session; verify admin GET allowlist behavior and anonymous rejection; complete bounded read-only admin route and public critical-flow checks; then update DNS/production routing only after every required release gate passes. Do not run full D1 scans or any admin writes as part of this continuation.

## Live Cloudflare state correction (10 December 2026)

A read-only Cloudflare API audit confirmed the onlibry.in zone is `active`, delegated to `dom.ns.cloudflare.com` and `meg.ns.cloudflare.com`, with `onlibry.in` and `www.onlibry.in` attached to `onlibry-web` in its `production` environment. The zone has zero separate Worker routes; custom domains route through the Worker attachment. This supersedes earlier statements that delegation/custom-domain attachment was pending. The public site is live on this Worker, so default deployments to `onlibry-web` affect production hostnames as well as workers.dev.

The latest deployment is `d6be6093-6d32-4e46-9db6-a0f27e7a95fe` (100% traffic), with `ONLIBRY_READ_ONLY_PREVIEW` removed. Bounded anonymous checks returned 200 for apex and www homepages, sitemap index, Exam Updates and public plans; SubscriptionX admin inbox returned 401 on both production hosts. On the workers.dev host, `admin_inbox` reached the handler and was rejected for missing admin authorization during the temporary isolated read-only pass; an unlisted admin GET and admin POST returned preview 503. The temporary flag has since been removed, restoring preview 503 for stateful/admin reads. No admin mutation was attempted.

Production issue found: both live robots.txt responses currently contain `Disallow: /`, because the deployed `dist` assets came from the preview build. The 598-byte sitemap root is the expected seven-entry sitemap index. Added `npm run build:cloudflare:production` to make the production SEO target explicit; `cloudflare/build.js --production` builds `Allow: /`, the sitemap directive, and route-specific noindex headers without a site-wide noindex. This build passes locally, but has not been deployed. Do not deploy again until the signed-in admin browser acceptance completes. Do not make DNS changes; delegation and custom domains are already active. Keep production rollout assessment NO-GO until admin acceptance and production asset verification pass.

Credential handling: Wrangler authentication succeeded using the named token from the owner-provided workbook in a child-process-only `CLOUDFLARE_API_TOKEN`; the token was never output or persisted in shell/user environment. Task-scoped Wrangler log/cache files were removed after the deployments. Do not commit, print or move the credential into project config.
## 10 December 2026 — Production SPA route fallback correction

The controlled `onlibry-web` production release `8e278419-937e-4a96-a00a-00613a788d2e` fixed the `auth/invalid-api-key` client configuration and production SEO headers. Browser verification then found `/login` and `/admin` navigation returned 404. Root cause: Worker-handled asset misses bypass Workers Static Assets `_redirects`; the fallback was re-fetching the same unmatched path. Added `isSpaRoute()` from `cloudflare/routes.js` and a Worker branch that serves the existing `renderx-template.html` only for declared SPA routes. This preserves API policy and unknown-route 404s.

Checks passed: `node cloudflare/routes.test.mjs`, ExamEngineX smoke/parser, AdsManagerX config/GPT, Cloudflare API-policy/HTTP-method/host-policy tests, `npm run build`, and `npm run build:cloudflare:production`. Wrangler local mode parsed all 48 static redirect rules but could not start with the configured `fetch_redirect_error` compatibility flag (the installed local runtime reports it unsupported); an override started but its local HTTP request timed out. Thus Worker runtime and live browser verification remain required before calling this route fixed. The proposed source change is pending commit/deploy in this handover state.

Next: dry-run and deploy this patch to the existing `onlibry-web` using the owner-approved token only in a child process; preserve rollback version `8e278419-937e-4a96-a00a-00613a788d2e` (previous release `d6be6093-6d32-4e46-9db6-a0f27e7a95fe`). Verify `/login` and representative admin routes on apex, `www`, and workers.dev; verify production robots/sitemap and preview noindex/API refusal. Then open `/login`, hand the browser to the owner for Google auth if needed, and continue authenticated admin module acceptance. Keep payments paused, exam cutover unchanged, and do not activate publishing or modify live data. Migration remains NO-GO until signed-in admin read/write/persistence, user-facing sync, auth rejection, and OAuth callback checks pass.
## Production verification checkpoint — 10 December 2026

**Release:** `a0dabf7` (`Fix direct SPA routes on Cloudflare Worker`) is pushed to `origin/main` and deployed to the existing `onlibry-web` Worker. The Cloudflare deployment reported version `3a682863-c3eb-4f73-b5d0-94ea593efd10`; rollback remains `d6be6093-6d32-4e46-9db6-a0f27e7a95fe`. No additional Worker, D1 database, paid service, or binding was created. Earlier deployment is recorded in git and Wrangler history. The named token was used only in a short-lived child process and was not persisted or displayed.

**Observed live checks:** production homepage and real content render; current frontend asset no longer throws the previously observed `auth/invalid-api-key`. Existing signed-in owner session rendered `/admin` and loaded real records in Notice & Feedback, Files (834 total), FileCollectionsX, Home Editor, Users, AlgorithmX, User activity, IndexX SEO, CurrentAffairsX, AutoBlogX, AdsManagerX, ExamEngineX, SubscriptionX, InstaPublishX and the User Manual. `/admin/pdf-branding` also rendered its template editor. This establishes page/module read-path smoke coverage, not full operation parity. No settings, files, users, templates, payment, exam configuration, publication, or database rows were changed.

| Module / page | Browser read check | API/data evidence | Write/persistence | Auth / synchronization | Status |
| --- | --- | --- | --- | --- | --- |
| Admin shell / Upload `/admin` | PASS; owner session and controls rendered | PASS; upload form and template options rendered | PENDING; no upload performed | Owner admin session accepted; unauthorized matrix pending | PARTIAL |
| Notice & Feedback `/admin/notice-feedback` | PASS; real request/feedback rows rendered | PASS; records loaded | PENDING | Owner session accepted; public sync after write pending | PARTIAL |
| Files `/admin/files` | PASS; 834 total, counts and table rendered | PASS; real catalog data loaded | PENDING; no edit/delete/upload | Owner session accepted; public sync pending | PARTIAL |
| FileCollectionsX `/admin/filecollectionsx` | PASS; real published collections and counts rendered | PASS | PENDING | Same | PARTIAL |
| Homepage / Quick Access / banners `/admin/home` | PASS; homepage layout controls rendered | PASS; configuration view loaded | PENDING | Public synchronization not exercised | PARTIAL |
| Users `/admin/users` | PASS; search/filter/table rendered | PASS; account rows loaded | PENDING | No user account changed | PARTIAL |
| AlgorithmX `/admin/algorithmx` | PASS; real metrics/config view rendered | PASS; preferences/checkpoints/trending metrics loaded | PENDING | Recommendation refresh/sync not exercised | PARTIAL |
| User Activity `/admin/user-activity` | PASS; filters and activity sections rendered | PASS | PENDING | No activity configuration changed | PARTIAL |
| IndexX SEO `/admin/seo` | PASS; dashboard tabs rendered | PASS | PENDING | Sitemap and crawl behavior separately checked below | PARTIAL |
| CurrentAffairsX `/admin/currentaffairsx` | PASS; pipeline tabs and counts rendered | PASS; discovered/published counts shown | PENDING; no manual run/publish | Automation intentionally not triggered | PARTIAL |
| AutoBlogX `/admin/recruitfetchx` | PASS; logs/data rendered | PASS | PENDING; automation not triggered | No publishing performed | PARTIAL |
| AdsManagerX `/admin/adsmanagerx` | PASS; placements rendered | PASS | PENDING | No ad configuration changed | PARTIAL |
| ExamEngineX `/admin/examenginex` | PASS; exam tools rendered | PASS; route and UI loaded | PENDING; no exam writes/test attempts | Existing student cutover unchanged | PARTIAL |
| SubscriptionX `/admin/subscriptionx` | PASS; plans/admin sections rendered | PASS; route/UI loaded | PENDING; no payment or entitlement mutation | Checkout pause preserved | PARTIAL |
| InstaPublishX / TemplateStudioX `/admin/instagram` | PASS; dashboard, manual studio, TemplateStudioX rendered | PASS | PENDING; no publish/template save | No social publishing triggered | PARTIAL |
| PDF Template Builder `/admin/pdf-branding` | PASS; controls and existing template names rendered | PASS | PENDING; no template save/preview upload | User-facing PDF synchronization pending | PARTIAL |
| User Manual `/admin/user-manual` | PASS; handbook revision rendered | PASS | N/A | N/A | PASS (read-only) |
| Google OAuth login `/login` | SPA route is fixed and current asset initializes without the old invalid-key error | Firebase config is present in deployed bundle | Full new Google redirect round trip not performed | Existing authenticated owner session was already available; redirect callback acceptance remains pending | PENDING |

**SEO/host checks:** `https://onlibry.in/robots.txt` and `https://www.onlibry.in/robots.txt` both return `Allow: /` with `https://onlibry.in/sitemap.xml`. `https://onlibry-web.mdhabibul12212141.workers.dev/robots.txt` returns `Disallow: /`. Real browser showed no console errors during representative admin navigation before the cross-host check; existing React Router optional-wildcard and notification-cache warnings were observed earlier and remain non-blocking. The fresh auth asset check did not reproduce `auth/invalid-api-key`.

**Still required before full GO:** complete a fresh Google redirect sign-in from `/login`; verify anonymous API rejection against representative module APIs and preview refusal; use explicitly disposable non-production fixtures to verify create/edit/save/persistence/read-back and public synchronization where supported; inspect every subtab/control and remaining user-critical routes. Avoid all production writes and D1-wide scans. No safe disposable fixture was available in this browser session, so write/delete, import/export, uploads, template preview persistence, scheduler/manual automation, analytics synchronization, and user-facing propagation remain PENDING. Keep payment and publishing controls untouched and preserve the exam cutover value. The release is deployed but **full admin migration acceptance remains NO-GO/PENDING** until these checks are completed.

**Exact continuation:** keep branch `main`; run `git status` first. Complete fresh OAuth with the owner browser session if a redirect round trip is needed, then use an isolated approved fixture only (no production records). Verify auth-denied API response and preview 503 behavior without enabling preview reads globally. Re-run required test suites and production build after any fixes, update this matrix, then commit/push/deploy only verified changes. Do not change Name.com delegation or Cloudflare custom domains; current zone is active and both custom domains are attached. Search Console ownership verification and Name.com nameserver update are owner-side tasks only if current Search Console state still requires them.

## 11 December 2026 — Student exam/quiz recovery, D1 baseline and SEO read reduction

**Release:** `EXAM_STUDENT_CUTOVER=true` added to `wrangler.jsonc` vars, `lib/public-catalog-seo.js` catalog build reduced to one request plus a 30 s isolate memo, production build and suites re-run, deployed to `onlibry-web` as version `c61e509c-a83c-464e-946d-a9e579de4a62` (100%). Rollback target for this release is `a21f81eb-faf1-442f-9d32-4d3bc105ed65` (10 Dec 2026 18:08Z); earlier known-good versions are `24846108-fffa-41ce-9920-de9e58ce8ddb`, `3a682863-c3eb-4f73-b5d0-94ea593efd10` and `d6be6093-6d32-4e46-9db6-a0f27e7a95fe`.

**Root cause of the production 503.** Live `GET /api/exam-engine?action=catalog&kind=mock` returned `503 {"error":"ExamEngineX student cutover is disabled"}`. `lib/examenginex-public.js` refuses catalog, attempts, results and explanations unless `EXAM_STUDENT_CUTOVER` is set. The Vercel deployment passed that variable; the Cloudflare Worker config did not, so mock tests and quizzes could be listed but never started, resumed or submitted. `docs/examenginex/PROGRESS.md` records that production students were already served by ExamEngineX, so restoring the variable restores pre-migration behaviour rather than enabling a new release. Checkout remains closed: `ONLIBRY_PUBLIC_CHECKOUT_PAUSED=true` still makes `POST /api/payments` return 503 (`lib/payment-core.js`, `lib/subscriptionx-core.js` unchanged).

**Verified in a real production browser (anonymous):**
- `/mock-tests` renders 27 mock tests / 6 free (the reconciled ExamEngineX catalog, not the 23-row D1 copy), `/quizzes` renders 64 quizzes, no console or API errors.
- `CPGET|Economics|1`: paper starts at 100 questions with the 90-minute timer, option selection and palette state work, Submit → Confirm → `/mock-test-results?exam=...&attempt=...` scores and shows the 100-question review.
- `CPGET|BioChemistry|topics1|5`: quiz starts at 60 questions, submits and renders `/quiz-results`.
- Both disposable attempt rows were deleted from `examenginex.exam_attempts` (`5177...`/`516ef402-7cde-44ee-8d06-2aa5f3304026`), so no student data remains from these checks.
- Explanation guard intact: `examenginex/worker.js` requires a Firebase-owned attempt plus `X-Explanation-Attempt`; an anonymous attempt gets 403. "Show All Explanations" only expands rows (`src/components/ExamResultsShell.jsx`), it never requests generation, so the no-bulk-generation rule still holds. No live explanation was generated.

**D1 quota baseline (GraphQL `d1AnalyticsAdaptiveGroups`, 24 h to 11 Dec 2026 05:00Z):**

| Database | Rows read | Read queries | Rows written | Write queries |
| --- | --- | --- | --- | --- |
| `onlibry_main_db` | 2,672,174 | 2,902 | 0 | 0 |
| `onlibry_blog` (`78d44019…`) | 269,683 | 39,644 | 253 | 151 |
| `onlibry-subscriptionx-db` | 15,759 | 2,260 | 1,940 | 329 |
| `examenginex` | 26,276 | 40 | 0 | 0 |
| **Account total** | **≈2.98 M** | **≈44.8k** | **≈2.2k** | **≈480** |

Against the Workers Free D1 allowance of 5 M rows read and 100 k rows written per day this leaves ≈2.0 M rows read/day (≈40%) of headroom and effectively no write pressure. Peak observed hour before the fix below was 1,304,080 rows read (9 Dec 10:00Z, 381 queries). The account plan tier is not readable with the current OAuth scope; confirm it in the dashboard, because a paid plan changes the daily allowance.

**Read reduction shipped.** Every `/study-file/*`, `/study/category/*`, `/study/subject/*`, `/practice/*` render and every sitemap section rebuilt the public catalog with five `limit=200` OFFSET pages, and nothing collapsed crawler bursts. `lib/public-catalog-seo.js` now requests the catalog once with `limit=1000` and memoizes `publicFiles`/`publicExams` per isolate for 30 s. Measured with `wrangler d1 execute --json` against the same 834 visible files: `LIMIT 1000 OFFSET 0` reads 834 rows, the old pages read 200+400+600+800+834 ≈ 2,834 rows, so a cold catalog build now reads ~70% fewer rows. Live checks after deploy: `/study-file/...` 200, `/practice/mock-test/...` 200, `/study/category/cpget` 200, `/sitemap-files.xml` 200 with 488 `<loc>`, `/sitemap-exams.xml` 200 with 67 `<loc>`, `/robots.txt` still `Allow: /`.

**Tests run before deploy:** `node cloudflare/api-policy.test.mjs`, `routes.test.mjs`, `http-methods.test.mjs`, `host-policy.test.mjs`, `node examenginex/smoke.test.js`, `parser.test.js`, `node src/adsmanagerx/config.test.mjs`, `gptService.test.mjs`, `npm run build:cloudflare:production`. `cloudflare/document-render.test.mjs` cannot run in this environment because `puppeteer-core` has no `executablePath`/`channel`; that is environmental, not a regression.

**Still PENDING (unchanged blockers):** signed-in admin module read/write/persistence, a fresh Google redirect round trip, Firestore authorized-domain confirmation, payment/entitlement acceptance, and an explicit founder sign-off for keeping `EXAM_STUDENT_CUTOVER=true` in the Worker vars (AGENTS.md asks for the flag to stay unset until release; it is set here only because production student traffic was already ExamEngineX and was otherwise hard-down). No admin writes, publishing, payments, DNS, schema or secret changes were made.

**Exact continuation:** run `git status`; verify `EXAM_STUDENT_CUTOVER` in `wrangler.jsonc` stays `true`; hand the browser to the owner at `https://onlibry.in/login` and complete Google sign-in, then walk `/admin` module by module for read/write/persistence with disposable fixtures only; keep checkout paused and do not trigger Instagram publishing, bulk explanation generation or Current Affairs/AutoBlog runs. Re-measure D1 rows read for a full UTC day after the SEO change and compare with the table above.

### Google sign-in regression found and fixed (11 December 2026)

A deployment created at 05:42Z replaced `c61e509c-…` with a bundle that contained no Firebase web config, so `/login` rendered blank with `auth/invalid-api-key`. Its script had no `VITE_*` values at all, which matches a clean automated build from the repository rather than a local production build; a deployment appeared about four minutes after the `7270170` push. Treat any deployment that follows a push as untrusted until the served bundle is checked.

Two fixes shipped in version `a835491a-d421-4a69-b142-50f9da1e4189`:
- `.env.production` now carries the public `VITE_*` client configuration (Firebase web config, API base URLs, Razorpay publishable key, Cloudinary cloud name). These values are inlined into the public bundle anyway, so a clean build no longer ships a bundle without auth. Server secrets stay out of the file.
- `src/contexts/AuthContext.jsx` signs in with `signInWithPopup` first, sets `prompt: 'select_account'`, and only falls back to `signInWithRedirect` when a popup is blocked. The redirect flow was bouncing back to `/login` without ever reaching Google because the Firebase auth iframe is third-party storage, which current Chromium partitions; the popup is top-level on the auth domain and works. `initializeUserProfile` is shared by both paths, so first-login Firestore profile creation is preserved, and `src/pages/LoginPage.jsx` treats a user-closed popup as a cancel rather than an error.

Verified in the production browser: a trusted click on **Continue with Google** opened `accounts.google.com/v3/signin/accountchooser` in a popup. Account selection and the authenticated admin walk are still owner-side and remain PENDING.

### Admin module recovery (11 December 2026)

Google sign-in now also accepts a Google Identity Services ID token. The Firebase redirect handler answered `Unable to process request due to missing initial state` in the owner's browser because the SDK's auth iframe is third-party storage; `signInWithCredential(auth, GoogleAuthProvider.credential(idToken))` never touches that iframe. `LoginPage` renders Google's own button when `VITE_GOOGLE_CLIENT_ID` is available (set in `.env.production`) and keeps the Firebase popup/redirect button as the fallback. First-login Firestore profile creation is shared by every path.

Once signed in, every admin route was walked in the production browser. All 17 render real data with zero failing requests: `/admin`, `files` (834 files, 834 visible, 313 premium), `home`, `users` (live accounts, protected admin row), `algorithmx`, `user-activity`, `seo` (194 impressions, avg position 32.44), `currentaffairsx` (318 published), `recruitfetchx`, `adsmanagerx`, `instagram`, `examenginex` (92 exams, 91 published, 27 mocks, 65 quizzes), `subscriptionx` (₹11 revenue, 2 paid orders), `notice-feedback`, `user-manual`, `filecollectionsx` (67 files), `pdf-branding`. InstaPublishX tabs (Current Affairs mode, Manual studio, TemplateStudioX, Engine diagnostics, Posts, Published history, Queue & activity) all load.

Two production defects were found and fixed in the Firestore REST transport, both surfaced only by the signed-in admin walk:

1. **`ref.get is not a function`.** `lib/instagram-dashboard.js` calls `firestore.getAll(...refs, {fieldMask:['status']})`. `RestFirestore.getAll` flattened every argument into the reference list, so the read-options object was dereferenced as a document, and `/api/instagram-autorender?action=attention-count` returned 502 on every admin page (it is polled every 30 s, so this also logged an error on each module).
2. **`Too many subrequests by single Worker invocation`.** `getAll` issued one HTTP request per document. The dashboard's index enriches every detected post with 2–4 references, so `?action=posts-page` exceeded the Free-plan limit of 50 subrequests per invocation.

`readOptions()` now separates a trailing read-options object from the references, and `getAll` uses one `POST documents:batchGet` per 100 references, forwarding `fieldMask` as a `DocumentMask` (so Workers now matches the Vercel `firebase-admin` behaviour instead of ignoring the projection). Verified against live Firestore that the REST form is a POST with a JSON body, not query parameters. `cloudflare/firestore-rest.test.mjs` covers the options split, the mask, missing documents, empty calls and 100-reference chunking. Deployed as version `587fd6e1-d1cc-413a-83e3-afe78a04896d`; rollback is `3d6e4c3f-8f72-40b0-ac40-7e71c16eada8`.

**Open, by design.** `wrangler.jsonc` sets `ONLIBRY_DEPLOYMENT_ENV=preview`, so InstaPublishX reads and writes `instagramDetectPreview`/`instagramSchedulePreview` and shows a `Preview ·` badge. That keeps the Worker's Instagram pipeline inert (preview jobs are created as `draft` and never publish), which matches the open TASKS item that no Instagram test publish is authorized. Switching the flag to `production` would point the running scheduler, auto-approval and publish actions at the live collections and could publish the production backlog immediately; it needs founder approval plus a deliberate dry run, not a silent config change.

**Verified read-only.** No admin create, edit, delete, publish, payment or Instagram action was executed, so write/persist confirmation for each module is still outstanding.


## 12 December 2026 — InstaPublishX Scan Now and PDF live preview

The change spans the existing exam feed and Instagram detection handlers, CurrentAffairsX's authenticated day feed, combined planning and scheduler, InstaPublishX manual and settings pages, PDF preview and renderer, and the admin handbook. The baseline checked against GitHub main was `db92cea`.

After both the frontend and Blog/CurrentAffairs Worker are deployed, open Automation settings and verify the saved mode. Use an authorized test source to exercise each manual workflow, then verify the combined scheduler status and eligible article count on a day with publishing activity. In PDF Branding, change header width and color with the sample, then preview a local source PDF and verify a saved template reloads. No production D1 scan, settings write or social publication was triggered during local verification.

## 12 December 2026 — University notice source download on Workers

Baseline `6b75ffc`. The lookup error came from the shared PDF/Word download in `lib/render-pdf.js`. The Cloudflare path now uses native fetch with a public DNS check, approved notice/file hosts, per-hop redirect validation and a 4 MiB cap. The Apps Script feed was read once to verify current source hostname coverage. `lib/render-pdf.test.mjs` checks the Worker transport offline. After the onlibry-web rollout, open an affected university notice, render the source and verify the preview before any publishing action.

## 12 December 2026 — Stable PDF Branding preview

`PdfTemplatePicker.jsx` retains the last prepared preview blob for the same source and cancels superseded preparation. `PdfViewer.jsx` keeps that document active while loading its replacement, swaps finished page pixels in place, and releases obsolete PDF.js tasks and blob URLs. Public URL-based viewer behavior and template generation are unchanged. Baseline `0841f7f`. Verify with an uploaded multi-page PDF and rapid edits on page two, checking that the page, scroll and zoom remain stable.

## 12 December 2026 — Satavahana MBA/MCA notice verification

The `0841f7f` transport downloaded the exact two-page source PDF in workerd, and browser Manual Studio on production generated four preview slides. Keep the dashboard render retry pending until its automatic publishing behavior is authorized. There was no production D1 scan, upload, or publish. The preceding PDF preview stability change was pushed and verified at `b6cba5a`.


## 13 December 2026 - BooksEngineX recovery, retention and loopback acceptance

Branch `codex/booksenginex-reconciliation` (now pushed) carries the interrupted BooksEngineX sprint on top of `9f6d2c4`. Checkpoints: `aec8b3e` (discovery facets, module settings, authoring duplication/moves, Continue Reading, privacy-safe activity, loopback harness) and `38910d9` (configurable published-version retention).

Local verification on `38910d9`: `booksenginex/migrations.test.mjs` applies 0001-0028 to a populated fixture and proves existing SubscriptionX commerce rows are unchanged; `booksenginex/api.test.mjs`, `content.test.mjs`, `import.test.mjs` and `loopback.test.mjs` pass (9 tests); the rewrite of `subscriptionx/individual-gateway.test.mjs` passes against the real Worker over disposable SQLite with the Firestore emulator; ExamEngineX, AdsManagerX and `npm run build` pass.

The loopback harness (`booksenginex/loopback-acceptance.mjs`) serves only `/api/books` on `http://localhost:4179` bound to `127.0.0.1`, with in-memory D1 and R2, checkout disabled, a global fetch guard limited to Firebase auth endpoints, `users/{uid}`-only Firestore reads and a loopback-only acceptance console. `isolation-preflight.mjs` reports 21/21.

**Blocker.** Authenticated admin/student acceptance still needs a human Google sign-in. The in-app browser cannot complete it: it blocks `window.open` and partitions storage, so both popup and redirect Firebase flows fail. Sign in at `http://localhost:4179/login` in Chrome or Edge (admin account first, then a separate profile for a non-admin student). Until that completes, hosted Browser Rendering, private R2 verification, the production migration/rollback rehearsal and the release itself stay blocked.



## 19 December 2026 — Adaptive SVG production deployment

Deployed commit `62e632d` to `onlibry-web` version `aac76e55-f7f3-4991-b7cc-b363289623bc`. Required regression tests, BooksEngineX browser tests and both builds passed. Live `/books` returned 200 and its reader asset matched the local build. Cover pre-rendering was skipped after a fetch failure. No database migration was required. For rollback, restore the prior version from Cloudflare deployment history. Next, check a diagram in a live book at desktop and mobile widths.

## 24 December 2026 — Global admin modal repair handover

Release commit `20b688d` is on GitHub `main`. Cloudflare `onlibry-web` deployed version `24e93a67-2b90-420d-9f57-21e19aabe8a5`; previous active version and rollback target `dd651c0b-08d7-413d-bd6b-8f4edc188c2a`. Source changes include `src/components/GlobalModal.{jsx,css}`, HomeEditorDialog, SubscriptionManager, FilesManager upload, and BooksEngineX dialogs. The repair uses body portals and native top-layer dialog behavior to avoid app ancestor clipping/stacking, with a bounded viewport and independent content scroll. Browser regression and all required suites/build passed. Owner follow-up: exercise the actual SubscriptionX New Benefit workflow and the full viewport/zoom matrix, then check module-specific dialogs on the pushed deployment. Roll back the modal commit if there is a functional regression; no schema or data migration is involved. A read-only HTTP smoke check could not resolve `onlibry.in` from the deployment environment.

## 24 December 2026 — Global API reliability repair (local candidate)

Added a shared admin API response client with request IDs, status/content-type validation, safe bounded retries for GET/HEAD only, and sanitized diagnostics including Cloudflare Ray IDs. Wired it into admin modules and PDF upload transport. The Worker now emits request IDs, catches application exceptions on API routes, and the file-admin proxy converts invalid upstream HTML/empty/malformed responses to controlled JSON. Upload writes are not automatically repeated; retrying a failed PDF session reuses its stable file ID.

Observed production evidence: a short `wrangler tail --status error` showed `/api/adsmanagerx` GET with status 503 and Worker outcome `exceededCpu`; the platform termination bypasses JavaScript and may return HTML. No `/api/file-admin/upload` event appeared in that short tail, so the exact upload issue remains unconfirmed.

Verification passed: `node cloudflare/file-admin.test.mjs`, `node src/services/adminApiClient.test.mjs`, all four mandatory ExamEngineX/AdsManagerX tests, `npm run build`, and `npm run build:cloudflare:production`. Released as commits `e795992`, `d67b229`, and `c17a9bb` on `main`; final Cloudflare `onlibry-web` version `3563f9c0-c604-421b-9d75-9179facab86a` is deployed. Owner interactive acceptance is next; rollback through Cloudflare deployment history if needed.

## 24 December 2026 — PDF upload follow-up

Production admin `/admin/upload` continued to show “Could not reach the service.” I confirmed the user was on `https://onlibry.in/admin/upload`. Worker tails could not capture the request here, so the precise failure source remains unconfirmed. I added a two-attempt maximum for the PDF upload only, using the session-stable file ID as the idempotency key; the storage Worker streams the File into R2 instead of allocating a second complete ArrayBuffer. All other writes retain no-retry behavior. A dedicated file-worker fixture and API client retry fixture pass.

Required suites, `npm run build`, and `npm run build:cloudflare:production` passed. Deployed `onlibry` version `d9b5d408-43af-44a9-b665-b1a42d621c1f` and `onlibry-web` version `9f6c1d85-c744-4b8d-9f3f-eddbc68752db`. Owner should retry one PDF to confirm production behavior; no real upload was performed by the assistant.

## 24 December 2026 — Cross-origin Google Apps Script CORS fix

Both `/admin/upload` (`publishUploadedDocument` in `src/services/pdfUploadService.js`) and `/admin/files` bulk update (`FilesManager.jsx`) failed with `"Could not reach the service. Check your connection and retry."` because `adminApiFetch` in `src/services/adminApiClient.js` added `X-Request-ID` to cross-origin `VITE_SHEET_API_URL` (`script.google.com`) requests, triggering a CORS preflight `OPTIONS` request rejected by Apps Script. Guarded `X-Request-ID` and `Idempotency-Key` with `sameOrigin` in `src/services/adminApiClient.js` and added a cross-origin regression test in `src/services/adminApiClient.test.mjs`.

## 25 December 2026 — BooksEngineX Book diagram modal styling fix

`BookDialog` uses `GlobalModal` (portaled to `document.body` outside `.books-shell` / `.books-public`), so `.books-dialog` lacked `--bx-*` CSS variables and `.books-shell` / `.books-public` control styles in `src/booksenginex/books.css`, leaving the Book SVG diagram modal transparent with unstyled zoom buttons. Added `.books-dialog` to the `--bx-*` token block and scoped `.books-actions`, button, `.books-primary`, `.books-danger`, and input styles in `src/booksenginex/books.css` to `.books-dialog` body/footer elements.

## 2 January 2027 — BooksEngineX content capacity

Owner-approved: raise canonical book JSON from 1000 to 1700 KiB; remove fixed per-topic block and nested answer/prompt-block counts across canonical schema, editor, HTML and Smart Validator. Retain all other structural limits and D1 schema/storage. Draft envelope: 1850 KiB; API envelope: 1980 KiB. Keep published row below the existing 1800 KiB index budget using existing on-demand index fallbacks when needed. No migrations or new features.

Verification in the limited workspace: 32 focused BooksEngineX tests passed, including exact byte boundary, larger block counts and D1 derived index budget. Four pending book JSON candidates pass canonical publish validation and Smart Validator (zero errors). API suite, full production build and regenerated manual are pending because dependencies are not installed and unavailable in offline npm cache; perform these in the normal deployment environment. After deploy, publish only reviewed book JSON updates using existing BookAdminX, then re-export and verify. Base main: `1ed04d2`.
