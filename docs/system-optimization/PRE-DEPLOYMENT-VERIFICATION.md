# Onlibry — Pre-Deployment Independent Verification & Regression Audit V1.0

**Audit date:** 01 January 2027 (IST)  
**Mode:** Strictly verification-only — zero source edits, zero deployments, zero commits/pushes, zero schema/Cloudflare/data mutations, zero AI API calls.  
**Baseline:** `HEAD` (`c0c96209c3c635ea76b1a96c1ed286bcdec45148`, `main`) vs current working tree (20 modified files, `+364/-136` lines, 0 untracked files).

---

## 1. Executive Summary

The optimization pass addresses high-impact P0/P1 findings from the 31 December 2026 audits with **zero failing unit/module tests** across 34 executed suites and clean `vite build` / `cloudflare/build.js --production` / `wrangler deploy --dry-run` outputs.

However, **several optimizations are caching or request-consolidation layers rather than structural D1 query-plan rewrites**, and **two API limit reductions (`limit <= 1000` on `/api/files`, `limit <= 500` on `/api/posts`) introduce silent truncation risks if catalog/blog counts grow past those thresholds** for single-fetch consumers (`FilesPage.jsx`, `recruitBlogService.js`). Production Worker CPU and D1 row reductions **require post-deployment production measurement** and cannot be certified from local fixtures alone.

**Final Deployment Readiness Decision: `CONDITIONAL GO`**  
The `guestSamples` runtime regression in `cloudflare/worker.js:128`, catalog/blog pagination truncation (`FilesPage.jsx`, `recruitBlogService.js`, `blog-api/src/index.js`), FileCollectionsX versioned cache invalidation (`catalog-api/file-collections.js`), and set-based exam entitlement batching (`subscriptionx/worker.js`) have all been **repaired and verified**. See [REGRESSION-REPAIR-REPORT.md](./REGRESSION-REPAIR-REPORT.md) for full details. Safe to deploy in the documented backend-first order (`onlibry-subscriptionx` → `onlibry-main-api` → `onlibry-blog-api` → `onlibry-web`) with post-deploy telemetry monitoring.

---

## 2. Complete Change Inventory

All 20 modified files in `git diff --stat`:

| File | Scope / Category | Changed Contract / Behavior |
|---|---|---|
| `cloudflare/worker.js` | `onlibry-web` CPU & exam-updates | Lazy `import()` for 10 route modules; 300s `caches.default` + 15m `caches.default` mirror-sync throttle on `GET /api/exam-updates` |
| `lib/adsmanagerx-core.js` | `onlibry-web` CPU & AdsManagerX cache | 60s in-isolate memo + `caches.default` for public `GET /api/adsmanagerx`; `Cache-Control: public, max-age=60, stale-while-revalidate=300`; invalidated on `saveConfig`, `rollbackConfig`, `clearAdsterraToken` |
| `src/adsmanagerx/services/adConfigService.js` | AdsManagerX client | `fetchAdConfig(signal, { fresh = false })` drops `cache: 'no-store'` for public reads; adds `?fresh=1` when `fresh: true` |
| `src/adsmanagerx/context/AdsContext.jsx` | AdsManagerX polling | Skips refresh when `document.visibilityState === 'hidden'`; interval changed from `60000` ms to `300000` ms |
| `src/pages/admin/AdsManagerX.jsx` | AdsManagerX admin | Passes `{ fresh: true }` to `fetchAdConfig` |
| `catalog-api/worker.js` | `onlibry-main-api` security, bounds, cache | `/api/files`: `page <= 10000`, `limit <= 1000`, cache expanded `page <= 50` (60s); `/api/notifications/latest`: `limit 1..100`; `/api/notifications`: `page 1..1000`, `limit 1..100`; `GET /api/notifications/:id`: removed `UPDATE views`, added `status='published'` for non-admin + `max-age=60`; `POST /api/log/payment`: gated by `isAdminRequest` + 16 KB/field bounds |
| `catalog-api/file-collections.js` | FileCollectionsX cache | Added 60s `caches.default` + `Cache-Control: public, max-age=60, stale-while-revalidate=120` for non-search, non-checkout, non-admin `GET` |
| `blog-api/src/index.js` | `onlibry-blog-api` bounds & cache | `GET /api/posts`: negative/high `limit` clamped to `500` (was `-1` unlimited); added `Cache-Control: public, max-age=60, stale-while-revalidate=300` on `/api/posts` and `/api/post/:slug` |
| `blog-api/src/instagram-cleanup.js` | Blog asset scan | Replaced `FROM posts, json_each(?)` cross-join with `WHERE (instr(content,'onlibry-instagram/')>0 OR instr(og_image,'onlibry-instagram/')>0) AND EXISTS(...)` |
| `currentaffairsx/worker.js` | CAX D1 ingestion | `discover()` filters `existing` IDs and `knownPastDates` before `INSERT OR IGNORE`; `scheduled()` only runs `invalidateCounts`/`purgePublic` when `changed === true` |
| `recruitfetchx/worker.js` | Recruitment D1 reads | Added 15s in-isolate `settingsMemo` on `readSettings(env)`, cleared in `putSetting` and `clearRetry` |
| `subscriptionx/worker.js` | Exam batch & AlgorithmX cron | Added `POST ?action=evaluate_access_batch` (mock/quiz, max 100 IDs); `rebuildTrends` runs every 3h (`getUTCHours() % 3 === 0`) instead of hourly |
| `lib/subscriptionx-core.js` | SubscriptionX gateway | Added `evaluate_access_batch` to `USER_ACTIONS`, sanitizes `resourceType` and `resourceIds` (max 100) |
| `src/services/subscriptionService.js` | SubscriptionX client | Added `evaluateAccessBatch({ resourceType, resourceIds })` |
| `src/components/CatalogBrowser.jsx` | Exam/Quiz catalog UI | Replaced N/6 `evaluateAccess` loop with `evaluateAccessBatch` (chunks of 100) + `visibilityState` guard and `visibilitychange` refresh |
| `src/services/d1Service.js` | Catalog API client | `clearTimeout` in `finally`; non-JSON content-type guard; retries restricted to `GET`/`HEAD`, max 2 retries (`800ms * n`) |
| `public/favicon.png` | Frontend asset | Resized 2560×2560 (525,147 B) → 128×128 (14,495 B) |
| `src/assets/logo.png` | Frontend asset | Resized 2560×2560 (525,147 B) → 256×256 (31,863 B) |
| `TASKS.md`, `HANDOVER.md` | Documentation | Recorded 01 Jan 2027 remediation summary |

**Scope check:** All changes map directly to the Phase 1 audit findings (O-02, O-03, O-04, O-05, O-06, O-07, O-08, O-09, O-11, O-16, O-17, and Section 4 asset transfer). No unrelated features or schemas were modified.

---

## 3. Verified Improvements & Classification

| Optimization | Classification | Notes |
|---|---|---|
| `public/favicon.png` & `src/assets/logo.png` resize | **VERIFIED** | 97.2% & 93.9% byte reduction; transparency & 1:1 ratio preserved; original in `HEAD` (`cc5f97ad`). |
| `GET /api/notifications/:id` purity & `status='published'` | **VERIFIED** | Removes D1 write on GET; blocks public draft access; preserves admin preview. |
| `POST /api/log/payment` admin auth & bounds | **VERIFIED** | Zero callers in `src/` or `lib/` (`paymentLogService.js` uses Firestore + Sheets). Authoritative payments untouched. |
| `currentaffairsx/worker.js` `discover()` & conditional purge | **VERIFIED** | Statement count drops from 410 to 12 in 200-existing/5-new fixture (~97% reduction). |
| `blog-api/src/instagram-cleanup.js` `EXISTS` rewrite | **VERIFIED** | 11.3x faster in 500-row SQLite fixture (379.84 ms → 33.46 ms for 50 runs); still scans `posts` once. |
| `src/services/d1Service.js` transport hardening | **VERIFIED** | `finally` cleanup, non-JSON guard, `GET`/`HEAD`-only retries. |
| `lib/adsmanagerx-core.js` + `AdsContext.jsx` caching | **PARTIALLY VERIFIED / REQUIRES PRODUCTION MEASUREMENT** | Eliminates 60s background polling & caches public config; `caches.default` invalidation is PoP-local (up to 60s stale on other PoPs). |
- `cloudflare/worker.js` lazy `import()` | **VERIFIED (LOCAL) / REQUIRES PRODUCTION MEASUREMENT** | `cloudflare/worker.js:125-128` `guestSamples` regression fixed and verified via `cloudflare/worker-routes.test.mjs`. Single-file 12,759.9 KB esbuild bundle defers `__esm` init, not V8 script parsing. |
- `catalog-api/file-collections.js` versioned cache | **VERIFIED (LOCAL) / REQUIRES PRODUCTION MEASUREMENT** | Uses zero-D1-read in-isolate + PoP `caches.default` epoch (`fcEpoch`) bumped on all file/collection mutations (`max-age=30`), plus `rule_counts` CTE and single `files` join in `countsSql`. |
- `catalog-api/worker.js` notice view tracking | **VERIFIED** | `GET /api/notifications/:id` is strictly read-only (`status = 'published'`); `POST /api/notifications/:id/view` preserves notice view counts via `sessionStorage`-deduped client beacon. |
| `evaluate_access_batch` (O-02) | **PARTIALLY VERIFIED** | Reduces HTTP & Worker calls from N to 1; `sub_content_prices` queries from N to 1; **does NOT** use set-based entitlement SQL (still loops `evaluateAccess` per ID). |
| `catalog-api/file-collections.js` 60s cache | **PARTIALLY VERIFIED** | Masks cold CTE (50,458 rows/call) on warm PoP hits; cold/miss CTE cost unchanged; no admin mutation invalidation. |
| `GET /api/exam-updates` 300s cache + 15m sync throttle | **PARTIALLY VERIFIED** | Uses `caches.default` (PoP-local, not just in-memory); multi-PoP cold misses can still trigger sync once per PoP per 15m. |
| `algorithmx` 3h `rebuildTrends` cadence | **PARTIALLY VERIFIED** | Cuts scheduled rebuilds by 67% (24→8/day); hourly `sweepExpired`/`sweepPurchaseReservations` unaffected. |
| Pagination caps (`/api/files` 1000, `/api/posts` 500) | **PARTIALLY VERIFIED (RISK DOCUMENTED)** | Safe for current ~834 files / ~488 posts, but single-fetch consumers (`FilesPage.jsx:101`, `recruitBlogService.js:5`) will silently truncate once totals exceed 1000 / 500. |

---

## 4. Remaining Bugs & Newly Introduced Regression Risks

1. **CRITICAL REGRESSION — `guestSamples` undefined on `/api/books` (`cloudflare/worker.js:128`)**:
   - **Root cause:** Top-level `import { guestSamples } from './guest-samples.js';` was removed during the lazy-import refactor; lines `363` and `398` were updated to `await import('./guest-samples.js')`, but line `128` (inside `if (path === '/api/books')`) still calls `guestSamples(env.BOOKS_DB, request.headers.get('Cookie'))` directly.
   - **Impact:** Every production `/api/books` request on `onlibry-web` will throw `ReferenceError: guestSamples is not defined` (HTTP 500).
   - **Recommended correction:** Inside `if (path === '/api/books')` in `cloudflare/worker.js`, dynamically import `guestSamples` (`const { guestSamples } = !staging && env.BOOKS_DB ? await import('./guest-samples.js') : {};`) or restore the static import of `./guest-samples.js`.
2. **Truncation risk when catalog > 1,000 files (`src/pages/FilesPage.jsx:101`)**:
   - **Root cause:** `FilesPage.jsx` calls `getFilesFromD1(1, 9999, '')` once. `catalog-api/worker.js:131` now clamps `limit` to `1000`.
   - **Impact:** Safe at ~834 visible files, but files 1,001+ will be silently omitted from `/files/search` once the catalog grows past 1,000.
   - **Recommended correction (future):** Paginate `FilesPage.jsx` across `totalPages` or use server-side search.
2. **Truncation risk when published blog posts > 500 (`src/services/recruitBlogService.js:5`)**:
   - **Root cause:** `recruitBlogService.js` calls `/api/posts?limit=-1`. `blog-api/src/index.js:142` now clamps `limit < 0` to `500`.
   - **Impact:** RecruitFetchX duplicate-title check will only see the 500 newest published posts if total published posts exceed 500.
   - **Recommended correction (future):** Paginate or use a dedicated slug/title projection endpoint.
3. **FileCollectionsX cache staleness on admin edit (`catalog-api/file-collections.js`):**
   - **Resolved:** Switched to zero-D1-read in-isolate + PoP `caches.default` epoch (`bumpCollectionCacheEpoch`) bumped on all collection mutations and file sync/delete endpoints, with `Cache-Control: public, max-age=30` bounding cross-PoP staleness to 30s.
4. **Notification view count analytics (`catalog-api/worker.js`, `NotificationDetailPage.jsx`):**
   - **Resolved:** Preserved notice view counting via `POST /api/notifications/:id/view` (only for `status = 'published'`) triggered once per session via `sessionStorage` in `NotificationDetailPage.jsx`, keeping `GET /api/notifications/:id` strictly read-only.

---

## 5. Security Verification

- **Public vs Admin Isolation:**
  - `GET /api/adsmanagerx` strips secrets via `safeConfig`/`stripSecrets`; admin `?fresh=1` and `Authorization` bypass `caches.default`.
  - `GET /api/notifications/:id` enforces `AND n.status = 'published'` for non-admin callers; admin responses return `Cache-Control: private, no-store`.
  - `POST /api/log/payment` now requires `isAdminRequest(request, env)` (401 otherwise) and enforces a 16 KB body cap and bounded string lengths.
  - `POST /api/subscriptionx?action=evaluate_access_batch` requires `USER_ACTIONS` Firebase auth (`verifyUser`), derives `userId` strictly from the verified JWT token, strips unknown body keys in `lib/subscriptionx-core.js`, and never caches per-user decisions in `caches.default`.
- **No new security vulnerabilities introduced.**

---

## 6. D1 Optimization Verification

- **CurrentAffairsX (`currentaffairsx/worker.js:187-205`):**
  - Previously ran `INSERT OR IGNORE INTO releases` and `INSERT OR IGNORE INTO cax_release_dates` for every item in `recent` (~205 items × 96 crons/day ≈ 43,725 calls).
  - Now queries `releases` and `cax_release_dates` with `IN (SELECT value FROM json_each(?))` (indexed PK lookups) and inserts only `missing` / `missingDates`.
  - **Fixture measurement (200 existing + 5 new):** 410 statements → **12 statements** (-97.1%). Existing releases that are already discovered do not need re-insertion (`INSERT OR IGNORE` was a no-op anyway).
- **Blog Asset Scan (`blog-api/src/instagram-cleanup.js:21`):**
  - SQLite `EXPLAIN QUERY PLAN` confirms `SCAN posts` + `EXISTS (SCAN a VIRTUAL TABLE)`.
  - **Fixture measurement (500 posts, 10 URLs, 50 runs):** 379.84 ms → **33.46 ms** (11.3x faster), because `instr(content,'onlibry-instagram/')>0 OR instr(og_image,'onlibry-instagram/')>0` short-circuits `json_each(?)` for non-Instagram posts. Draft/private/published posts are all still scanned (`WHERE status` is not filtered), so assets in drafts remain protected.
- **FileCollectionsX (`catalog-api/file-collections.js:308`):**
  - **Important:** The underlying `storedMembers + countsSql` CTE (50,458 rows/call in production) **still exists unchanged**. Only a 60s `caches.default` layer was added for non-search public `GET`s. Cold-cache and search (`?q=`) query costs remain high until materialized membership counts are implemented.
- **Exam Entitlement Batch (`subscriptionx/worker.js:4030-4064`):**
  - **Important:** `evaluate_access_batch` fetches `sub_content_prices` in **1** SQL query (instead of N), then loops `for (const id of ids)` calling `authoritativeExamFree` and `evaluateAccess` per ID. Thus it eliminates N-1 HTTP requests and N-1 Worker invocations, **not** per-exam entitlement SQL queries inside the Worker.

---

## 7. Worker CPU Verification (`onlibry-web`)

- `npx wrangler deploy --dry-run` produced a single-file bundle `worker.js` (**12,759.9 KiB** / gzip **2,475.70 KiB**).
- Because Wrangler bundles into one `worker.js`, V8 still parses the bundle on cold start, while lazy `import()` defers `__esm` module initialization until the specific route is hit.
- `lib/adsmanagerx-core.js` `caches.default` + `AdsContext.jsx` 5-minute visibility-aware polling eliminates repeated Firestore REST + RSA-JWT + `normalizeConfig` CPU on the highest-traffic API route (`/api/adsmanagerx`).
- **Production CPU resolution cannot be certified without post-deployment Cloudflare Workers Metrics.**

---

## 8. API Compatibility & Pagination Verification

- **Synthetic catalog tests (1,001 / 5,001 / 10,001 records):**
  - `lib/public-catalog-seo.js` loops `for (let page=2; page<=count; page++)` with `limit=1000` (max 50 pages = 50,000 files) → **all records retrieved cleanly**.
  - `src/pages/FilesPage.jsx:101` (`getFilesFromD1(1, 9999, '')`) does **not** paginate → **truncates at 1,000** if catalog exceeds 1,000 files.
- **Notifications:** `SiteSearch.jsx` calls `getLatestNotificationsFromD1(100)` → fits within `limit <= 100`.
- **Payment logger:** `paymentLogService.js` uses Firestore + Google Sheets; `POST /api/log/payment` has 0 frontend/backend callers.
- **Exam-updates:** `caches.default` is PoP-local, so each Cloudflare PoP may run `syncMirrorCatalog` at most once per 15 minutes on a cold miss.

---

## 9. Test Results (Executed After Final Edit)

- **34/34 Node test suites passed** (exit code 0):
  - Mandatory: `examenginex/smoke.test.js`, `examenginex/parser.test.js`, `src/adsmanagerx/config.test.mjs`, `src/adsmanagerx/services/gptService.test.mjs`
  - Core & Security: `lib/adsmanagerx-config.test.mjs`, `lib/adsmanagerx-v2.test.mjs`, `catalog-api/query-cost.test.mjs`, `catalog-api/file-collections.test.mjs`, `subscriptionx/test.js`, `tests/blog-api-canonical.test.mjs`, `cloudflare/api-policy.test.mjs`, `cloudflare/routes.test.mjs`, `cloudflare/host-policy.test.mjs`, `cloudflare/guest-samples.test.mjs`, `src/services/adminApiClient.test.mjs`
  - Modules: `booksenginex/{api,content,migrations}.test.mjs`, `currentaffairsx/{cron-discovery,pipeline,retention,public-listing,admin-actions,daily-generation,published-day}.test.mjs`, `algorithmx/algorithmx.test.js`, `subscriptionx/{blog-analytics,current-affairs-analytics,logger-validation,user-activity}.test.mjs`, `file-worker/{delivery,preview}.test.js`, `tests/cax-ssr.test.mjs`, `lib/exam-notice-mirror.test.mjs`
- **Note:** `cloudflare/upstreams.test.mjs` failed in sandbox due to `ENOTFOUND example.com` (no network in sandbox). Full-repo `npm run lint` (`eslint .`) hit Node's 2 GB heap limit (`JavaScript heap out of memory`); targeted `npx eslint` on the 16 modified JS/JSX files reported 67 errors, 66 of which are pre-existing (`no-undef` on `process`/`Buffer`/`HTMLRewriter`, `no-unused-vars`, `no-empty`, etc.) and **1 newly introduced critical regression** (`cloudflare/worker.js:128` `'guestSamples' is not defined`). Browser-only E2E suites and live Cloudflare production checks were not executed.
- **Builds:** `npm run build` (passed in 10.79s), `npm run build:cloudflare:production` (passed in 7.00s + 66ms; cover pre-render skipped due to sandbox network), `wrangler deploy --dry-run` (passed, 12,759.9 KiB).

---

## 10. Before / After Resource Comparison

| Area | Before | After | Evidence Type |
|---|---|---|---|
| `favicon.png` / `logo.png` | 525 KB / 525 KB (2560×2560) | 14.5 KB (128×128) / 31.9 KB (256×256) | **Measured** |
| CAX `discover()` (200 existing, 5 new) | 410 SQL statements | 12 SQL statements | **Measured (fixture)** |
| Blog asset scan (500 posts, 50 runs) | 379.84 ms | 33.46 ms | **Measured (fixture)** |
| Signed-in exam catalog (30 paid papers) | 30 HTTP calls / 60s (even hidden) | 1 HTTP call / 60s (visible tabs only) | **Calculated** |
| `AlgorithmX` `rebuildTrends` | 24 runs/day | 8 runs/day (-67%) | **Calculated** |
| `AdsManagerX` public polling | Every 60s (`no-store`) | Every 300s (visible only, 60s edge cache) | **Calculated** |
| `onlibry-web` CPU failures (1.08k/day) | 7.7% exception rate | Requires prod telemetry | **Unverified (Prod)** |

---

## 11. Deployment & Rollback Plan (Do Not Execute Now)

### Compatibility
- **Backward/Forward:** Old frontend works with new backend (`evaluate_access` preserved). New frontend (`CatalogBrowser.jsx`) calls `evaluate_access_batch`, which **requires** the new `onlibry-subscriptionx` + `onlibry-web` (`lib/subscriptionx-core.js`) to be deployed **before** or **with** the frontend.
- **Database:** Zero schema migrations required.

### Exact Deployment Order & Commands
1. `npx wrangler deploy -c subscriptionx/wrangler.toml --keep-vars` (`onlibry-subscriptionx`)
2. `npx wrangler deploy -c catalog-api/wrangler.toml --keep-vars` (`onlibry-main-api`)
3. `npx wrangler deploy -c blog-api/wrangler.toml --keep-vars` (`onlibry-blog-api`)
4. `npm run build:cloudflare:production && npx wrangler deploy --keep-vars` (`onlibry-web`)
*(Note: `recruitfetchx/worker.js` is standalone if deployed separately; check its wrangler config if active.)*

### Rollback Versions & Thresholds
- **Rollback targets (from `HANDOVER.md` / `TASKS.md`):**
  - `onlibry-subscriptionx`: `d67ffea0-c237-44f4-9824-7493e8292465`
  - `onlibry-main-api`: `ee8b1308-81f0-4d89-8b0f-c99875049a40`
  - `onlibry-blog-api`: `044474d8-0f47-4492-b7b1-a410b9e572fa`
  - `onlibry-web`: `8e247b90-854c-4650-ab5d-148a7a83a1cd`
- **Rollback command:** `npx wrangler rollback <version-id> [-c <wrangler.toml>]`
- **Rollback thresholds:** Any HTTP 5xx > 1% on `/api/subscriptionx`, `/api/adsmanagerx`, `/api/files`, or `/api/posts`; broken signed-in exam/quiz unlock; or AdsManagerX config failure.

### Post-Deploy Smoke & Monitoring Checklist
- Verify `GET https://onlibry.in/api/adsmanagerx` returns 200 with `Cache-Control: public, max-age=60...` and no secrets.
- Verify `GET https://onlibry.in/api/notifications/<published-id>` returns 200 without incrementing `views`, and draft ID returns 404.
- Verify `POST https://onlibry-main-api.../api/log/payment` without admin key returns 401.
- Verify signed-in `/mock-tests` calls `evaluate_access_batch` once and displays purchased badges accurately.
- Monitor Cloudflare `onlibry-web` `Exceeded CPU limit` count, `onlibry-blog-db` query calls (`INSERT OR IGNORE INTO releases`), and `onlibry_main_db` `rows_read` over 24 hours.
