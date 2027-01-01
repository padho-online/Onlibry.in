# Onlibry D1 OptimizationX — Phase 2 Controlled Production Deployment Report V1.0

**Deployment Date:** 01 January 2027 (IST)  
**Git Branch & Release Commit:** `main` @ `e4e343dc9909b16c741e7b07ef144d2bdb423785` (merged from `feat/d1-phase2-structural` @ `1e25fd3`)  
**Push Status:** Pushed to `origin/main` (`cd1876b..e4e343d`)  
**Final Release Status:** **COMPLETED & VERIFIED**

---

## 1. Pre-Release Quota & Safety Gate

- **Cloudflare UTC-Day D1 Quota (Jan 1 UTC, pre-migration):**
  - Rows Read: **2.85M / 5.00M** (57.0% used, **2.15M** remaining; `onlibry_main_db`: 2.32M)
  - Rows Written: **8.16k / 100k** (8.16% used, **91.84k** remaining)
  - `onlibry-web` 1h metrics (pre-Phase 2): 785 invocations, 25 CPU-limit failures (3.2%), 3.2% 5xx.
- **Target Database (`onlibry_main_db`):** 40 collections, 1,326 visible files, 2.32 MB.
- **D1 Time Travel Recovery Bookmark (pre-migration):**
  `00004b97-00000000-00005153-55316a3f498668e27f8fb75128feb726`

---

## 2. Migration, Backfill & Equivalence Verification

- **Migration (`catalog-api/migration-file-collections-v2.sql`):**
  - Executed via `npx wrangler d1 execute onlibry_main_db --remote --file`.
  - **Result:** 4 queries executed in `4.84 ms` (**6 rows read, 7 rows written**, `size_after: 2,342,912 B`, `num_tables: 24`, bookmark `00004b98-00000006-00005153-9dd44973f6d1cad88ea16682e257ef07`).
  - Verified `file_collection_membership`, `file_collection_counts`, and both indexes exist; `collections=40`, `visible=1326`.
- **Bounded Backfill (8 batches of 5 collections):**
  - Batch 1 (`urdu, ss, cpget-ma, ptsp, edc`): `read=2,858`, `written=364`
  - Batch 2 (`mba-hrm, all-competitive-exams, jntuh-btech-r18, previous-year-question-papers, mm`): `read=13,884`, `written=2,974`
  - Batch 3 (`r24-year-1-semester-2, cpget-msc, masters, mba, ble`): `read=4,700`, `written=652`
  - Batch 4 (`btech-year-2-semester-1, brm, ma, aihca, bee`): `read=2,429`, `written=397`
  - Batch 5 (`msc, jntuh, fm, ece-notes, ece`): `read=2,965`, `written=547`
  - Batch 6 (`cpget-psychology, ed, notes-collection, tu, btech`): `read=3,655`, `written=505`
  - Batch 7 (`cpget-mathematics, hrm, dsd, mlibsc, cpget`): `read=4,994`, `written=778`
  - Batch 8 (`mped, c-programming, tg-icet, applied-physics, ece-year-2-semester-1`): `read=1,430`, `written=160`
  - **Backfill Total:** **36,955 rows read**, **6,377 rows written**.
- **Exact Membership & Count Equivalence Verification:**
  - Checked all 40 collections (`cte_total/free/paid` vs `mat_total/free/paid` vs `COUNT(file_collection_membership)`):
  - **Result:** **`40/40` matched, `0` mismatches**, **23,744 rows read**.
- **Total Phase 2 Migration + Backfill + Verification Cost:** **60,705 rows read** (~1.2% of 5M daily allowance) and **6,384 rows written** (~6.4% of 100k daily allowance) — leaving >40% read headroom and >85% write headroom.

---

## 3. Worker Deployments & Rollback Commands

| Worker | Previous Version (Rollback Target) | New Phase 2 Version |
|---|---|---|
| `onlibry-main-api` | `de48a0a0-92fc-47b2-aac5-593095103219` | **`a05e7aa3-3a7f-4fd3-94df-d7e6af8e79e1`** |
| `onlibry-web` | `2036fd1f-e416-48a2-9e7c-d7dac338f144` | **`fdb86a97-c2fa-485c-82aa-1ede51e60af2`** |

**Rollback Commands (if needed; preserve additive tables):**
```bash
npx wrangler rollback de48a0a0-92fc-47b2-aac5-593095103219 -c catalog-api/wrangler.toml
npx wrangler rollback 2036fd1f-e416-48a2-9e7c-d7dac338f144
```

---

## 4. Production Smoke-Test Results

- `onlibry-main-api`:
  - `GET /api/files?page=1&limit=2` → 200 OK (`total: 1326`, `nextCursor` returned)
  - `GET /api/collections` → 200 OK (`ttfb=0.679s`)
  - `GET /api/collections/cpget` → 200 OK (`ttfb=0.383s`)
  - `POST /api/admin/collections/backfill` (unauth) → 401
  - `POST /api/admin/collections/verify` (unauth) → 401
- `https://onlibry.in`:
  - `/` (200), `/files` (200), `/files/collections/cpget` (200), `/books` (200), `/mock-tests` (200), `/quizzes` (200), `/blog` (200), `/current-affairs` (200), `/exam-updates` (200), `/sitemap.xml` (200), `/api/adsmanagerx` (200). *(Note: `/files/collections` without a slug returned 404 as expected because `cloudflare/routes.js` routes `/files/collections/:slug`.)*

---

## 5. Pending Monitoring Checkpoints

Inspect Cloudflare Dashboard at **1h, 6h, 24h, and 72h** post-deploy:
- `onlibry_main_db` `file_collections` query-family `rows_read` (expected drop from ~19,589/call to ~24–40/call on cold misses and 0 on warm PoP hits).
- `onlibry_main_db` UTC-day total reads (baseline 2.32M).
- `onlibry-web` CPU-limit failures and 5xx rate.
