# Onlibry D1 OptimizationX — Phase 2: Structural Database Optimization Report

**Date:** 01 January 2027 (IST)  
**Branch:** `feat/d1-phase2-structural` (isolated from `main`; **NOT merged, pushed, migrated, or deployed**)  
**Mode:** Local implementation, SQLite benchmarking, regression verification, and migration preparation only.

---

## 1. Root Causes & Proposed Architecture

1. **FileCollectionsX (`onlibry_main_db`):**
   - **Root cause:** Every cache-miss `index()` or `detail()` call executed `storedMembers + countsSql` across `file_collections`, `file_collection_files`, `file_collection_tags`, `file_collection_indexed_tags`, and `files` (~19,589 rows/call even with `rule_counts` CTE).
   - **Architecture:** Additive materialized tables (`file_collection_membership`, `file_collection_counts`) in [catalog-api/migration-file-collections-v2.sql](file:///c:/Users/mdhab/HABIBUL/PROJECT%20HUB/Onlibry.in/catalog-api/migration-file-collections-v2.sql), with incremental refresh (`refreshCollectionMembership` on collection save/bulk, `refreshCollectionsForFile` on file sync/delete), chunked backfill (`backfillCollections`), and automatic fallback to CTE for any unbackfilled row.
2. **File Library Listing (`onlibry_main_db`):**
   - **Root cause:** `GET /api/files` used `OFFSET` pagination and `file-list-v3-*` cache keys that were not invalidated by `files_page1..3`, while `FilesPage.jsx` and `public-catalog-seo.js` walked multi-page `OFFSET`s.
   - **Architecture:** Added keyset cursor pagination (`?cursor=`) using `(is_premium, name, id)` on the existing `files_visible_order` index, plus epoch-versioned cache keys (`file-list-v4-${filesCacheEpoch}-${popEpoch}-...`) invalidated on file sync/delete (`max-age=120, stale-while-revalidate=300`).
3. **Notice View Analytics Protection (`POST /api/notifications/:id/view`):**
   - **Root cause:** Client `sessionStorage` deduplication could be bypassed by direct `POST` bursts.
   - **Architecture:** SHA-256 hashed visitor identity (`CF-Connecting-IP | User-Agent`, no raw IP stored) + PoP-local `caches.default` 30-minute per-notice deduplication (`max-age=1800`) and 1-minute burst rate limit (`max 10/min` → `429 Retry-After: 60`), while keeping `status = 'published'` enforcement. *(Limitation: `caches.default` is PoP-local, not globally atomic across Cloudflare regions.)*

---

## 2. Migration SQL & Backfill Plan (Not Applied to Production)

- **Schema:** [catalog-api/migration-file-collections-v2.sql](file:///c:/Users/mdhab/HABIBUL/PROJECT%20HUB/Onlibry.in/catalog-api/migration-file-collections-v2.sql) (additive `CREATE TABLE IF NOT EXISTS` + `CREATE INDEX IF NOT EXISTS`; zero locks or destructive changes).
- **Bounded Backfill Procedure:**
  1. Apply `migration-file-collections-v2.sql` to `onlibry_main_db` after approval.
  2. Deploy updated `onlibry-main-api` (reads fall back cleanly to CTE until each collection is backfilled).
  3. Call `POST /api/admin/collections/backfill` in chunks of `limit: 5` using `cursor` until `done: true`.
  4. Verify each collection via `POST /api/admin/collections/verify` (`verifyCollectionEquivalence`).
- **Rollback Strategy:** Redeploy previous `onlibry-main-api` version (`de48a0a0-92fc-47b2-aac5-593095103219`); the additive tables remain harmlessly unused.

---

## 3. Before / After SQLite Benchmarks (1,326 to 50,000 Files)

*Measured locally in `catalog-api/phase2-structural.test.mjs` using `node:sqlite`:*

| Catalog Size | CTE `index()` (Before) | Materialized `index()` (After) | Speedup | Backfill (4 Collections) |
|---:|---:|---:|---:|---:|
| **1,326 files** | 28.53 ms | **0.89 ms** | **32.1x** | 19.60 ms |
| **5,000 files** | 22.67 ms | **0.79 ms** | **28.7x** | 54.04 ms |
| **10,000 files** | 41.97 ms | **0.85 ms** | **49.4x** | 100.36 ms |
| **50,000 files** | 226.80 ms | **0.73 ms** | **310.7x** | 517.28 ms |

- **Estimated Production Impact (Requires Post-Migration Telemetry):** Cold-cache `file_collections` reads on `onlibry_main_db` are expected to drop from ~19,589 rows/call to ~24 rows/call (one row per collection in `file_collection_counts`), eliminating the ~293.8k rows/hour cold-miss spike observed in Phase 1 monitoring.

---

## 4. Regression & Build Verification

- **Tests Passed:** `examenginex/smoke.test.js`, `examenginex/parser.test.js`, `src/adsmanagerx/config.test.mjs`, `src/adsmanagerx/services/gptService.test.mjs`, `catalog-api/query-cost.test.mjs`, `catalog-api/file-collections.test.mjs`, **`catalog-api/phase2-structural.test.mjs`** (5/5, including file deletion count refresh and row-value `SEARCH` cursor verification), `subscriptionx/batch-access.test.mjs`, `subscriptionx/test.js`, `cloudflare/worker-routes.test.mjs`, `tests/blog-api-canonical.test.mjs`.
- **Lint:** `npx eslint catalog-api/phase2-structural.test.mjs lib/public-catalog-seo.js` passed with **0 errors**.
- **Builds & Dry-Runs:** `npm run build` (3.06s), `npm run build:cloudflare:production` (28ms render), and `wrangler deploy --dry-run` for `catalog-api` (92.55 KiB / gzip 18.36 KiB) and `onlibry-web` (12,760.21 KiB) passed.

---

## 5. Production Approval Checklist

Before merging/deploying Phase 2:
1. Approve `catalog-api/migration-file-collections-v2.sql` execution on `onlibry_main_db`.
2. Approve deploying `onlibry-main-api` (`catalog-api/wrangler.toml`) and `onlibry-web` (`wrangler.jsonc`).
3. Approve running the bounded `POST /api/admin/collections/backfill` (`limit: 5`) and `verify` loop.
