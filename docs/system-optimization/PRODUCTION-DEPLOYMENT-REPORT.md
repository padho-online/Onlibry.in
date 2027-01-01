# Onlibry — Controlled Production Deployment & Verification Report V1.0

**Deployment Date:** 01 January 2027 (IST)  
**Git Branch & Release Commit:** `main` @ `937c8e9b47e719c32341e70db25aa8907980fb6b`  
**Deployment Status:** **COMPLETED & SMOKE-VERIFIED** (no D1 schema migrations, no paid infrastructure changes, no secret modifications).

---

## 1. Final Release Gate Results

| Gate | Status | Resolution |
|---|---|---|
| **A. FileCollectionsX cache correctness** | **PASSED** | Replaced D1-on-every-hit version check with zero-D1-read in-isolate + PoP `caches.default` epoch (`fcEpoch` / `bumpCollectionCacheEpoch`) bumped on all file sync/delete and collection mutations, with `Cache-Control: public, max-age=30`. Warm-cache D1 overhead = **0 queries / 0 rows**. |
| **B. Pagination correctness** | **PASSED** | Added deterministic `ORDER BY published_at DESC, id DESC` in `blog-api/src/index.js`; `FilesPage.jsx` (up to 20,000 files) and `recruitBlogService.js` (up to 10,000 posts) explicitly error instead of silently truncating if limits are exceeded. |
| **C. Notice analytics preservation** | **PASSED** | `GET /api/notifications/:id` remains strictly read-only (`status = 'published'` for non-admin); added `POST /api/notifications/:id/view` (`status = 'published'`) invoked once per browser session via `sessionStorage` in `NotificationDetailPage.jsx`. |
| **D. Complete Worker deployment inventory** | **PASSED** | Confirmed via `blog-api/src/index.js` and `.github/workflows/deploy-backend-workers.yml` that `currentaffairsx/worker.js` and `recruitfetchx/worker.js` are bundled into `onlibry-blog-api`. Exactly 4 Workers required deployment. |
| **E. Report consistency** | **PASSED** | Updated `PRE-DEPLOYMENT-VERIFICATION.md` and `REGRESSION-REPAIR-REPORT.md` to reflect final verified state. |

---

## 2. Complete Test & Build Results

- **37/37 Node unit & integration suites passed** (including `cloudflare/worker-routes.test.mjs`, `subscriptionx/batch-access.test.mjs`, and `cloudflare/upstreams.test.mjs` with network).
- **Targeted ESLint** on `src/services/recruitBlogService.js`, `src/pages/NotificationDetailPage.jsx`, `cloudflare/worker-routes.test.mjs`, `subscriptionx/batch-access.test.mjs` passed with **0 errors / 0 warnings** (`eslint .` full-repo run hits Node 2 GB heap limit — existing tooling limitation).
- **Builds:** `npm run build` (8.38s) and `npm run build:cloudflare:production` (69ms render build) passed.

---

## 3. Worker Deployment Inventory & Rollback IDs

| Order | Worker | Config | Previous Live Version (Rollback Target) | New Deployed Version | Startup Time |
|---|---|---|---|---|---|
| 1 | `onlibry-subscriptionx` | `subscriptionx/wrangler.toml` | `d67ffea0-c237-44f4-9824-7493e8292465` | `c7318948-2cf5-42a0-b550-29586fdb15d8` | 6 ms |
| 2 | `onlibry-main-api` | `catalog-api/wrangler.toml` | `ee8b1308-81f0-4d89-8b0f-c99875049a40` | `de48a0a0-92fc-47b2-aac5-593095103219` | — |
| 3 | `onlibry-blog-api` | `blog-api/wrangler.toml` | `044474d8-0f47-4492-b7b1-a410b9e572fa` | `c302e23b-bb52-4399-8810-bd47b81c129b` | — |
| 4 | `onlibry-web` | `wrangler.jsonc` | `365bcb4f-e29d-468b-bb03-4420f7f1b67a` | `ccb435b0-26c9-4dac-8db0-4b425ddf7c65` | 18 ms |

**Rollback Commands (if needed):**
```bash
npx wrangler rollback d67ffea0-c237-44f4-9824-7493e8292465 -c subscriptionx/wrangler.toml
npx wrangler rollback ee8b1308-81f0-4d89-8b0f-c99875049a40 -c catalog-api/wrangler.toml
npx wrangler rollback 044474d8-0f47-4492-b7b1-a410b9e572fa -c blog-api/wrangler.toml
npx wrangler rollback 365bcb4f-e29d-468b-bb03-4420f7f1b67a
```

---

## 4. Production Smoke-Test Results (`https://onlibry.in`)

- **Public Pages & Assets:** `/` (200, 5,878 B), `/books` (200, 5,636 B), `/files` (200, 5,870 B), `/mock-tests` (200, 5,730 B), `/quizzes` (200, 5,658 B), `/blog` (200, 5,775 B), `/current-affairs` (200, 44,067 B), `/exam-updates` (200, 12,343 B), `/sitemap.xml` (200, 737 B), `/favicon.png` (200, **14,495 B** vs 525,147 B prior).
- **APIs & Security:**
  - `GET /api/adsmanagerx` → 200 (20,205 B, public safe config, no secrets).
  - `GET /api/books?op=discover` → 200 (6,710 B, confirms `guestSamples` fix live).
  - `GET /api/exam-updates` → 200 (276,271 B).
  - `POST /api/subscriptionx?action=evaluate_access_batch` (unauthenticated) → `{"error":"Sign in required"}` (401).
  - `POST onlibry-main-api/api/log/payment` (unauthenticated) → `{"success":false,"error":"Unauthorized"}` (401).
  - `GET onlibry-main-api/api/files?page=1&limit=2` → 200 (total: 1,326 files, `totalPages: 663`).
  - `GET onlibry-main-api/api/collections` → 200.
  - `GET onlibry-blog-api/api/posts?limit=2&page=1` → 200 (`page: 1, hasMore: true`).
  - `GET onlibry-blog-api/public?view=cax-listing&page=1&sort=newest` → 200 (`total: 518, totalPages: 22`).

---

## 5. Monitoring Plan (1h / 6h / 24h / 72h)

Compare Cloudflare Dashboard metrics against the 31 Dec 2026 baseline (`onlibry-web`: 1.08k CPU-limit failures, 7.7% exception rate, 14.4s P99; `onlibry_main_db`: 549.98k–714k reads/day; `onlibry-blog-db`: 43,725 CAX `INSERT OR IGNORE` calls/day):
1. **1h & 6h:** Confirm `onlibry-web` `Exceeded CPU limit` and HTTP 503 counts drop toward 0; confirm zero new 5xx spikes on `/api/books`, `/api/adsmanagerx`, `/api/subscriptionx`, `/api/files`, and `/api/posts`.
2. **24h & 72h:** Verify `onlibry-blog-db` `CAX INSERT OR IGNORE INTO releases` call count drops by >90%, `onlibry_main_db` `FileCollections` read volume drops on warm PoP hits, and real-user P75 page load / transfer improves from smaller `favicon.png`/`logo.png` and cached `/api/adsmanagerx`.

---

## 6. Remaining Structural Optimization Opportunities

- **FileCollectionsX materialized membership/counts:** Requires an approval-gated D1 schema migration on `onlibry_main_db` to eliminate the 50k-row cold-cache CTE.
- **Server-side search for `/files/search` (`FilesPage.jsx`):** Replace client-side full-catalog filtering (currently capped at 20,000 files across 20 pages) with server-side FTS/cursor search.
- **Targeted blog duplicate check (`recruitBlogService.js`):** Replace full-catalog title fetch with a lightweight slug/title projection endpoint.
- **SchedulerX 2-minute cron fan-out (O-10):** Consolidate idle stage checks behind a due-work/dirty flag.
