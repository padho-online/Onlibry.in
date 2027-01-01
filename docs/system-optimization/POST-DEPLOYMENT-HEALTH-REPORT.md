# Onlibry — Post-Deployment Production Health & Resource Monitoring Report V1.0

**Status:** **INTERIM MONITORING SNAPSHOT (~55 minutes post-deploy; < 24 hours elapsed)**  
**Observation Window:** `2027-01-01T09:02Z` – `2027-01-01T09:59Z` (`14:32` – `15:29 IST`)  
**Deployment Age:** ~45–57 minutes (`onlibry-subscriptionx` `09:02:35Z`, `onlibry-main-api` `09:04:06Z`, `onlibry-blog-api` `09:05:42Z`, `onlibry-web` `09:13:45Z` auto-build `2036fd1f`).  
**Mode:** Strictly read-only — zero source edits, zero deployments, zero D1/cache/setting mutations.

---

## 1. Actual UTC-Day D1 Quota & Consumption (Jan 1 UTC)

*Source: Cloudflare Dashboard → Storage & databases → D1 SQLite Database (Jan 1 – Jan 1 UTC; quota resets 00:00 UTC = **05:30 IST**).*

| Metric | Observed (Jan 1 UTC) | Free Daily Limit | Utilization | Remaining Allowance |
|---|---:|---:|---:|---:|
| **Rows read (UTC day)** | **2.37M** | 5.00M | **47.4%** | **2.63M** |
| **Rows written (UTC day)** | **7.24k** | 100k | **7.24%** | **92.76k** |
| **Total storage** | **159.51 MB** | 5 GB | **3.12%** | 4.84 GB |
| **Databases** | **4** | 10 | **40.0%** | 6 |

| Database (Jan 1 UTC) | Queries | Rows Read | Rows Written | Size |
|---|---:|---:|---:|---:|
| `onlibry_main_db` (APAC) | 2.15k | **1.92M** (81.0%) | 0 | 2.32 MB |
| `onlibry-blog-db` (APAC) | 4.14k | **329.44k** (13.9%) | 871 | 10.31 MB |
| `onlibry-subscriptionx-db` (APAC) | 2.15k | **101.43k** (4.3%) | **6.37k** | 107.64 MB |
| `examenginex` (WEUR) | 26 | **21.35k** (0.9%) | 0 | 39.24 MB |

- **Exhaustion Risk:** **MODERATE on `onlibry_main_db`**. Rolling 24h `onlibry_main_db` reads reached **3.28M** (+155.9% vs prior day), driven by `SELECT * FROM files` and `file_collections`. At 47.4% UTC-day utilization with ~14 hours remaining until 05:30 IST reset, `onlibry_main_db` remains the primary quota risk if traffic spikes.

---

## 2. Worker CPU & Error Metrics (`onlibry-web`)

*Separating 24h (95.5% pre-deploy `365bcb4f`: 17.09k invocations, 1k errors) vs 30m post-deploy (`2036fd1f`: 611 invocations, 100% post-deploy).*

| Metric | 24h Window (Mostly Pre-Deploy) | Last 30m (100% Post-Deploy `2036fd1f`) | Change |
|---|---:|---:|---|
| **Invocations** | 17.89k | 611 | — |
| **Exceeded CPU limit** | **886** | **0** | **-100%** (30m sample) |
| **Exception rate** | **5.0%** | **0.0%** | **-5.0 pp** |
| **HTTP 5xx rate / 503s** | **5.4%** (944 × 503, 22 × 502) | **0.0%** (0 × 503/502) | **-5.4 pp** |
| **CPU time P50 / P90 / P99** | 8.9 ms / 54 ms / **156 ms** | 9.1 ms / 41 ms / **73 ms** | **P99 -53.2%** |
| **Wall time P50 / P90 / P99** | 1.82 s / 6.46 s / **14.25 s** | 1.33 s / 4.00 s / **6.02 s** | **P99 -57.8%** |
| **Startup time P50 / P90 / P99** | 209 ms / 341 ms / **443 ms** | 193 ms / 268 ms / **274 ms** | **P99 -38.1%** |
| **Memory P99** | 66.04 MB | 48.11 MB | -27.2% |

- **Related Workers (Today):** `onlibry-main-api`: 4.1k req (5.4 ms avg CPU, 0 errors shown); `onlibry-blog-api`: 3.7k req (3.3 ms); `onlibry-subscriptionx`: 1.1k req (7.7 ms).
- **Assessment:** Strongly positive 30-minute post-deploy signal (0 CPU-limit failures, 0 503s, P99 CPU halved), but classified as **IMPROVED (requires 24h confirmation)** due to the 30-minute sample size.

---

## 3. D1 Query Analytics Breakdown

### `onlibry_main_db` (24h: 3.76k queries, 3.28M rows read | 1h post-deploy: 178 queries, 377k rows read)
1. **`SELECT * FROM files WHERE show_on_website = 1 ORDER BY is_premium ASC, name ASC, id ASC LIMIT ? OFFSET ?`**
   - 24h: 1,615 calls, **1.87M rows read** (1,158/call), 81.9% runtime, P99 17.4 ms.
   - 1h (post-deploy): 71 calls, **81.43k rows read** (1,147/call), 52.3% runtime.
2. **`WITH selected AS (SELECT * FROM file_collections ...)`** (`rule_counts` CTE visible in 1h)
   - 24h: 19 calls, **958.7k rows read** (~50,458/call), 8.51% runtime, P99 58.9 ms.
   - 1h (post-deploy): 15 calls, **293.83k rows read** (~**19,589/call**, -61% per call), 43.77% runtime.

### `onlibry-blog-db` (24h: 27k queries, 887k read, 3k written | 1h post-deploy: 386 queries, 32k read, 161 written)
- **24h top families:** (1) `posts, json_each(?)` asset scan: 137 calls, 131.76k read; (2) `posts` list: 352 calls, 90.98k read; (3) `articles` by slug: 1,366 calls, 4.03k read; (4) `blog_queue`: 269 calls, 28.71k read; (5) `recruit_settings`: 2,259 calls, 44.88k read; (6) `notices`: 319 calls, 38.87k read; (7) `articles` list: 275 calls, 13.27k read; (8) **CAX `INSERT OR IGNORE INTO releases`**: 9,136 calls, 9.14k read, 656 written; (9) `posts` by slug: 670 calls, 670 read; (10) **CAX `INSERT OR IGNORE INTO cax_release_dates`**: 8,189 calls, 16.38k read.
- **1h post-deploy:** CAX `releases`, `cax_release_dates`, and `recruit_settings` **dropped completely out of the top 10**; total queries fell to **386/hr** (vs ~1,125/hr 24h avg).

### `onlibry-subscriptionx-db` (24h: 6k queries, 131k read, 17k written | 1h: 195 queries, 10k read, 565 written)
- **24h top families:** `sub_activity_events` insert (1,305 calls, 11.44k written), `ax_trending` rebuild (52 calls, 21.54k read, 318 written), `books_versions` (48 calls, 96 read), `books_catalog` admin list (3 calls, 13.46k read), `homeslider_versions` (31 calls, 279 read), `current_affairs_canonical_views` (164 calls, 3.91k written). `sub_entitlements` did not appear in the top 9.

### `examenginex` (24h: 52 queries, 29k read, 0 written)
- Published-paper list (38 calls, 13.87k read), `WITH versions` (1 call, 13.66k read), single paper lookup (13 calls, 1.61k read).

---

## 4. Domain Cache & Real-User Monitoring (`onlibry.in`)

- **Requests & Cache:**
  - 24h: 21.26k requests, **60.46% cache hit**, 608.94 MB transfer, 20 × 5xx (0.09%), top path `/api/render` (771 req).
  - 30m (post-deploy): 316 requests, **62.03% cache hit**, **0.00% 5xx** (0 errors).
- **Core Web Vitals (RUM):**
  - 24h (49 visits / 139 views): P75 Page Load **4,090 ms** (Processing 2,429 ms), FCP 2,396 ms, LCP 1,064 ms, INP 64 ms, CLS 0.
  - 6h (12 visits / 65 views): P75 Page Load **3,212 ms**, FCP 1,420 ms, LCP 678 ms, INP 64 ms, CLS 0.
  - 30m (1 visit): P75 Page Load **2,162 ms**, LCP 1,704 ms, CLS 0.

---

## 5. Notice View Endpoint Security Review (`POST /api/notifications/:id/view`)

- Client deduplicates via `sessionStorage` in `NotificationDetailPage.jsx`, which can be bypassed by direct `POST` requests to `onlibry-main-api`.
- **Recommended lightweight fix (future release):** Add PoP-local `caches.default` deduplication keyed by `noticeId + CF-Connecting-IP` with a 30-minute TTL (`max-age=1800`) inside `catalog-api/worker.js` before executing the `UPDATE notifications SET views = ...` statement (zero D1 reads, zero schema changes).

---

## 6. Issue Classification Summary

| Issue | Classification | Evidence |
|---|---|---|
| `guestSamples` `/api/books` regression | **RESOLVED IN PRODUCTION** | 200 OK in smoke & 0% 5xx in 30m `onlibry-web` metrics. |
| `onlibry-web` CPU-limit failures (O-06) | **IMPROVED (24h pending)** | 886 CPU failures in 24h pre-deploy → **0** in 30m post-deploy (`2036fd1f`); CPU P99 156 ms → **73 ms**. |
| CurrentAffairsX `INSERT OR IGNORE` & `recruit_settings` (O-11) | **IMPROVED** | Absent from `onlibry-blog-db` 1h top 10; 1h queries dropped to 386. |
| FileCollectionsX CTE (O-16) | **IMPROVED (61% per-call) / BOTTLENECK REMAINS** | 50,458 → 19,589 rows/call in 1h; still 293.8k rows/hr on misses. |
| File Library `SELECT * FROM files` (O-13) | **UNCHANGED** | Still 1.87M rows/24h (81.4k/1h); requires projection/cursor/cache expansion. |
| Exam entitlement batching (O-02) | **INSUFFICIENT DATA** | `sub_entitlements` absent from top queries; verify over 24h. |
| AlgorithmX 3h `rebuildTrends` (O-08) | **INSUFFICIENT DATA** | 52 calls in 24h; verify 8/day cadence after 24h. |
| Favicon / Logo transfer bloat | **RESOLVED IN PRODUCTION** | `/favicon.png` verified at 14,495 B. |

---

## 7. Recommended Next Optimization Priorities

1. **FileCollectionsX materialized counts (`onlibry_main_db`):** Approval-gated D1 migration (`file_collection_counts`) to cut 19.6k rows/call to ~1 row/call.
2. **File Library listing (`catalog-api/worker.js`):** Project only required list columns instead of `SELECT *`, and investigate why `page=1&limit=20` still incurs 1,147 rows/call (likely `fresh=1`, search queries, or `OFFSET` > 1).
3. **Notice view rate-limit:** Add PoP `caches.default` IP+noticeId 30-minute dedup on `POST /api/notifications/:id/view`.
4. **24h & 72h follow-up:** Re-check `onlibry-web` 24h `Exceeded CPU limit` and `onlibry_main_db` daily reads after a full UTC day on `2036fd1f`.
