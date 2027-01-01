# Onlibry D1 OptimizationX — Phase 2 Final Migration Safety & Regression Verification

**Verification Date:** 01 January 2027 (IST)  
**Branch Audited:** `feat/d1-phase2-structural` vs `main` (`cd1876b`)  
**Mode:** Strictly verification-only — zero source edits, zero commits/pushes/merges/deployments, zero production migrations.

---

## Final Verification Decision: **`CONDITIONAL GO` (Both Confirmed Blockers Repaired & Verified)**

Both blockers identified in the previous verification pass have been repaired on `feat/d1-phase2-structural` and verified via executable regression tests, `EXPLAIN QUERY PLAN`, production builds, and Wrangler dry-runs:

1. **Bug 1 Repaired — `file_collection_counts` Refresh on File Delete ([`catalog-api/worker.js`](file:///c:/Users/mdhab/HABIBUL/PROJECT%20HUB/Onlibry.in/catalog-api/worker.js), [`catalog-api/file-collections.js`](file:///c:/Users/mdhab/HABIBUL/PROJECT%20HUB/Onlibry.in/catalog-api/file-collections.js)):**
   - Added `findAffectedCollectionsForFile` and `refreshCollectionIds` (which clears stale `file_collection_counts` rows on refresh error so reads safely fall back to CTE).
   - `DELETE /api/admin/files/:id` now selects `tags, category` and captures `affectedCollections` **before** `DELETE FROM files` cascades `ON DELETE CASCADE`, then refreshes those exact collection IDs after deletion.
   - Verified in `catalog-api/phase2-structural.test.mjs` test 4 across manual, dynamic, multi-collection, final-file (`total=0, free=0, paid=0`), and partially backfilled collections.

2. **Bug 2 Repaired — Row-Value Cursor Pagination ([`catalog-api/worker.js`](file:///c:/Users/mdhab/HABIBUL/PROJECT%20HUB/Onlibry.in/catalog-api/worker.js)):**
   - Replaced the nested `OR` cursor clause with SQLite row-value syntax `(is_premium, name, id) > (?, ?, ?)`.
   - `EXPLAIN QUERY PLAN` now reports **`SEARCH files USING INDEX files_visible_order ((is_premium,name,id)>(?,?,?))`** (zero `SCAN files`).
   - Verified in `catalog-api/phase2-structural.test.mjs` test 5 with duplicate file names, 1,328-row full cursor walk (0 duplicates, 0 omissions), and malformed cursor fallback.

---

## 1. Change Inventory & Scope

- **Modified (5):** `catalog-api/file-collections.js` (+171/-19), `catalog-api/worker.js` (+88/-13), `lib/public-catalog-seo.js` (+14/-6), `src/pages/FilesPage.jsx` (+3/-1), `src/services/d1Service.js` (+2/-1).
- **Added (4):** `catalog-api/migration-file-collections-v2.sql`, `catalog-api/phase2-structural.test.mjs`, `docs/system-optimization/PHASE-2-D1-STRUCTURAL-OPTIMIZATION-REPORT.md`, `docs/system-optimization/POST-DEPLOYMENT-HEALTH-REPORT.md`.
- **Backward Compatibility:** Old `onlibry-main-api` (`de48a0a0`) ignores the new additive tables; new `onlibry-main-api` falls back to CTE when `file_collection_counts` does not exist or a collection row is not yet backfilled.

---

## 2. Migration SQL & Backfill Safety

- **`catalog-api/migration-file-collections-v2.sql`:**
  - Strictly additive (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`); idempotent on repeated runs; `WITHOUT ROWID` and `ON DELETE CASCADE` are D1/SQLite-compatible.
  - **Production Backfill Estimate (~1,326 files, ~40–50 collections):**
    - Batches (`limit=5`): ~8–10 admin calls.
    - Estimated `rows_read`: ~50k–100k total (~1–2% of 5M daily allowance).
    - Estimated `rows_written`: ~2k–5k total (~2–5% of 100k daily allowance).
    - Storage increase: < 0.2 MB on `onlibry_main_db` (currently 2.32 MB).
- **Backfill & Verify Auth:** Both `/api/admin/collections/backfill` and `/api/admin/collections/verify` sit under `privateRoute` (`path.startsWith('/api/admin/')`) and require `admin` (`isAdminRequest`) at `catalog-api/file-collections.js:495`, returning 401 for unauthenticated requests. `backfillCollections` clamps `limit` to `1..20`.

---

## 3. Materialized Membership, Incremental Refresh & Checkout Safety

- **Equivalence:** `catalog-api/phase2-structural.test.mjs` verified exact parity (IDs, `total`, `free`, `paid`) across manual, dynamic (`all`/`any`, `include`/`require`/`exclude`), and hybrid collections at 1,326, 5,000, 10,000, and 50,000 files, plus tag/price/visibility updates.
- **Tag Removal on File Sync:** Because `file_collection_membership` still holds the old `file_id` when `refreshCollectionsForFile` runs after `UPDATE files`, collections that *lost* a file due to tag removal are still found via `SELECT collection_id FROM file_collection_membership WHERE file_id = ?` and refreshed accurately.
- **Checkout & Entitlement Isolation:** `view=checkout` (`Buy All Paid Files`) joins `files` directly with `f.show_on_website=1 AND f.status='active' AND f.is_premium=1 AND f.price>0`, never trusting cached counts.
- **Write Amplification:** `refreshCollectionsForFile` only refreshes `DISTINCT collection_id`s matching the file's explicit/materialized membership or tags (capped at 100), leaving unrelated collections untouched.

---

## 4. File Library Pagination, Cache & Notice View Protection

- **Full-Catalog Fetching Remaining:** `src/pages/FilesPage.jsx` (used by `/files/search` legacy routes) still loads all pages (`loadAllFiles`) on mount; ordinary `/files` listing and `public-catalog-seo.js` use bounded pages and now pass `?cursor=`.
- **Cache Keys & Cross-PoP Limits:** `file-list-v4-${filesCacheEpoch}-${popEpoch}-${page}-${limit}-${cursor}` includes all active parameters (`search` and `fresh=1` bypass cache). `caches.default` invalidation is PoP-local (bounded by `max-age=120` for `/api/files` and `max-age=30` for `/api/collections`).
- **Notice View Protection (`POST /api/notifications/:id/view`):**
  - Hashes `CF-Connecting-IP | User-Agent` with SHA-256 (no raw IP stored).
  - Enforces `status = 'published'` in SQL `UPDATE`, 30-minute per-visitor-per-notice dedup (`max-age=1800`), and 10/min burst limit (`429 Retry-After: 60`).
  - Limitation: `caches.default` counters are PoP-local, not globally atomic across regions.

---

## 5. Production Release Sequence & Quota Stop Conditions

1. Apply `catalog-api/migration-file-collections-v2.sql` to `onlibry_main_db` (only after explicit approval).
2. Deploy `onlibry-main-api` (`catalog-api/wrangler.toml --keep-vars`; rollback: `de48a0a0-92fc-47b2-aac5-593095103219`).
3. Deploy `onlibry-web` (`wrangler.jsonc --keep-vars`; rollback: `2036fd1f-e416-48a2-9e7c-d7dac338f144`).
4. Run `POST /api/admin/collections/backfill` (`limit: 5`) in bounded steps, verifying D1 quota headroom stays above 20% remaining (`< 4.0M` daily reads, `< 80k` daily writes). Stop immediately if daily reads exceed 4.2M.
5. Verify collections via `POST /api/admin/collections/verify`.
