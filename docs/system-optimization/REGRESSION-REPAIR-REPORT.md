# Onlibry — Pre-Deployment Regression Repair & Optimization Completion Report V1.0

**Date:** 01 January 2027 (IST)  
**Mode:** Approved corrective source repairs — zero deployments, zero commits/pushes, zero production data or schema mutations.  
**Decision:** **`CONDITIONAL GO`** (ready for backend-first staged deployment; production CPU/D1 metrics require post-deploy observation; structural FileCollectionsX materialized counts remain approval-gated behind a future D1 migration).

---

## 1. Confirmed Regressions & Gaps Repaired

| Issue | File & Line | Root Cause | Implemented Correction | Verification |
|---|---|---|---|---|
| **P0 `guestSamples` undefined on `/api/books`** | `cloudflare/worker.js:125-128` | Top-level `guestSamples` import was removed in the lazy-import refactor, leaving `/api/books` calling `guestSamples(...)` without importing it. | Added lazy `await import('./guest-samples.js')` inside `if (path === '/api/books')` when `!staging && env.BOOKS_DB`. | `cloudflare/worker-routes.test.mjs` executes `worker.fetch('/api/books?op=discover')` (HTTP 200); `npx eslint cloudflare/worker.js` shows 0 `guestSamples` errors. |
| **Catalog truncation > 1,000 files** | `src/pages/FilesPage.jsx:99-120` | `FilesPage.jsx` requested `getFilesFromD1(1, 9999, '')` once while `catalog-api/worker.js` caps `limit` at `1000`. | Updated `loadAllFiles` to fetch `page=1` (`limit=1000`, cached on `catalog-api`) and loop `page=2..min(totalPages, 20)`. | Preserves all search/filter/sort modes up to 20,000 files without restoring unlimited queries. |
| **Blog truncation > 500 posts** | `blog-api/src/index.js:138-174`, `src/services/recruitBlogService.js:3-14` | `recruitBlogService.js` called `/api/posts?limit=-1` while `blog-api` capped `limit` at `500` without `page`/`OFFSET`. | Added `page` (`1..1000`) + `LIMIT ? OFFSET ?` (`limit + 1` for exact `hasMore`) in `blog-api/src/index.js`; updated `recruitBlogService.js` to paginate `limit=500` across pages (`<= 20` pages). | `tests/blog-api-canonical.test.mjs` passes; `npx eslint src/services/recruitBlogService.js` reports 0 errors. |
| **FileCollectionsX cache invalidation & query cost** | `catalog-api/file-collections.js:72-125,304-328` | 60s `caches.default` key was static (`/__cache/fc-v1...`) and `countsSql` re-joined `files` a second time. | Added versioned cache key (`MAX(updated_at)` + `COUNT(*)` from `file_collections` + `catalog_file_totals.visible`) with `max-age=30, stale-while-revalidate=60`; added `rule_counts` CTE and eliminated duplicate `JOIN files` in `countsSql`. | `catalog-api/file-collections.test.mjs` passes. |
| **Per-exam SQL loop in `evaluate_access_batch`** | `subscriptionx/worker.js:469-530,4090-4125` | `evaluate_access_batch` wrapped N individual `evaluateAccess` calls (4 SQL queries each). | Implemented set-based `evaluateAccessBatch` loading `sub_content_prices`, `sub_entitlements`, and `sub_entitlement_rules` once per batch (3 SQL statements total for up to 100 exams). | `subscriptionx/batch-access.test.mjs` proves 3 SQL statements for 30 exams, cross-user isolation, expiry & revocation enforcement. |

---

## 2. Modified & Added Files

- **Modified:**
  - `cloudflare/worker.js`
  - `src/pages/FilesPage.jsx`
  - `blog-api/src/index.js`
  - `src/services/recruitBlogService.js`
  - `catalog-api/file-collections.js`
  - `subscriptionx/worker.js`
- **Added Tests:**
  - [cloudflare/worker-routes.test.mjs](file:///c:/Users/mdhab/HABIBUL/PROJECT%20HUB/Onlibry.in/cloudflare/worker-routes.test.mjs)
  - [subscriptionx/batch-access.test.mjs](file:///c:/Users/mdhab/HABIBUL/PROJECT%20HUB/Onlibry.in/subscriptionx/batch-access.test.mjs)

---

## 3. Before / After Resource Measurements

| Area | Before | After | Evidence |
|---|---|---|---|
| `onlibry-web` `/api/books` | `ReferenceError: guestSamples is not defined` (500) | Executes cleanly (200) | **Measured (`worker-routes.test.mjs`)** |
| Exam batch (30 paid papers) | 30 HTTP calls, 121 SQL statements | 1 HTTP call, **3 SQL statements** (-97.5%) | **Measured (`batch-access.test.mjs`)** |
| CAX `discover()` (200 existing, 5 new) | 410 SQL statements | 12 SQL statements (-97.1%) | **Measured (SQLite fixture)** |
| Blog asset scan (500 posts, 50 runs) | 379.84 ms | 33.46 ms (11.3x faster) | **Measured (SQLite fixture)** |
| `favicon.png` / `logo.png` | 525 KB / 525 KB | 14.5 KB / 31.9 KB | **Measured** |
| FileCollectionsX cold-cache | `countsSql` double-joined `files` + correlated subqueries | `rule_counts` CTE + single `files` join + versioned 30s edge cache | **Source-verified; production rows_read requires telemetry** |
| `onlibry-web` Worker CPU (1.08k/day) | 7.7% exception rate | Deferred `__esm` init + cached `/api/adsmanagerx` + 5m polling | **Requires production telemetry** |

---

## 4. Verification Summary

- **36/36 Node unit & integration test suites passed** (exit code 0), including new `cloudflare/worker-routes.test.mjs` and `subscriptionx/batch-access.test.mjs`.
- **`npm run build`** (5.95s) and **`npm run build:cloudflare:production`** (60ms render build) passed.
- **Wrangler dry-runs:** `onlibry-web`, `onlibry-subscriptionx`, `onlibry-main-api`, and `onlibry-blog-api` bundled cleanly.
- **Lint:** Targeted `npx eslint` on `src/services/recruitBlogService.js`, `cloudflare/worker-routes.test.mjs`, and `subscriptionx/batch-access.test.mjs` passed with 0 errors; `cloudflare/worker.js` has 0 `guestSamples` errors (only 3 pre-existing errors); `FilesPage.jsx` has 5 pre-existing errors; full-repo `eslint .` exceeds Node's 2 GB heap limit.
- **Known Limitations:**
  - `cloudflare/upstreams.test.mjs` requires external DNS (`example.com`), unavailable in sandbox.
  - Permanent FileCollectionsX materialized counts (`file_collection_counts`) would require a D1 schema migration on `onlibry_main_db` (kept unapplied and approval-gated).

---

## 5. Deployment Sequence & Rollback

1. `npx wrangler deploy -c subscriptionx/wrangler.toml --keep-vars` (`onlibry-subscriptionx`, rollback: `d67ffea0-c237-44f4-9824-7493e8292465`)
2. `npx wrangler deploy -c catalog-api/wrangler.toml --keep-vars` (`onlibry-main-api`, rollback: `ee8b1308-81f0-4d89-8b0f-c99875049a40`)
3. `npx wrangler deploy -c blog-api/wrangler.toml --keep-vars` (`onlibry-blog-api`, rollback: `044474d8-0f47-4492-b7b1-a410b9e572fa`)
4. `npm run build:cloudflare:production && npx wrangler deploy --keep-vars` (`onlibry-web`, rollback: `8e247b90-854c-4650-ab5d-148a7a83a1cd`)
