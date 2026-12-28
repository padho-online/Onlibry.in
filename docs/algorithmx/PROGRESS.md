# AlgorithmX

## 28 December 2026 - Canonical blog identity

`algorithmx/worker.js` now projects blog items with their stable post ID as both `id` and fallback `canonicalId`, matching LoggerX canonical blog events, while public links continue to use the published slug. This keeps recommendation signals attached to the correct post across title edits without changing existing file, book, mock, quiz or current-affairs identities. Local `algorithmx/algorithmx.test.js` passed. Released 28 December 2026 with `onlibry-subscriptionx` version `1be58946-f526-4c9f-b9b9-d80013398ea3` (code commit `488bac1`), which bundles `algorithmx/worker.js`.

## 14 December 2026 — Books in Home Continue Learning

Home Continue Learning reads account-owned unfinished Books independently of the public recommendation pool. The existing Home and Continue reading controls gate the shelf. Released as `1a2edca`. The fixture verified PDF coexistence, account isolation, renamed chapters, and fallback when an old topic is missing.

## 14 December 2026 — Onlibry Books discovery

The SubscriptionX Worker and frontend carrying Books recommendations were deployed from main `a93e285`. The production Books catalog responded and the AlgorithmX fixture verified published book eligibility and detail URLs.

Baseline `836d3e2`. AlgorithmX home discovery ranks published Books from the existing Books catalog. Cards use the public book route and price or access labels. Existing meaningful book reads participate in personalization and trend aggregation. Changes are in the AlgorithmX Worker/ranker, browser discovery cards and guest signal allowlist. Verify the Home shelves with AlgorithmX and Books enabled after deploying the SubscriptionX Worker and frontend.

The infrastructure release prepares bounded expiry for existing checkpoints, feedback and interest signals and an atomic trend refresh claim. Deployment is pending the D1 quota reset.

AlgorithmX uses the existing SubscriptionX gateway, Worker, and D1 database. LoggerX remains the activity source. Discovery consumes only public catalog metadata. All file and exam links still enter the normal viewer and attempt routes. Recommendation responses carry private no-store headers.

## Release

- Base and rollback tag target: 209c8bd on main. The release tag is backup/algorithmx-prerelease-20261208.
- Migration 0011 creates ax_settings, ax_preferences, ax_reading, ax_feedback, and ax_trending with no writes to existing tables. Apply on the existing D1 database before deploying the Worker. Preserve the tables on rollback.
- The Cloudflare Worker hosts AlgorithmX actions under the existing Firebase-verified SubscriptionX gateway. The hourly cron refreshes three trend windows. Public ranks require activity from at least three signed-in accounts and cap each account to one weighted contribution per item per window.
- The engine defaults off. After gateway and Vercel smoke checks, set enabled true in /admin/algorithmx. Turn that control off for immediate application rollback. For deployment rollback, restore the previous Vercel deployment and Worker version 79c396da-73c9-47a2-9553-6a23d00989f0.
- File progress is debounced. Signed-in progress is keyed by verified UID and expires after 180 days of inactivity. Guest progress uses tab session storage. Recommendations combine the documented 35/20/15/10/10/5/5 weights with category diversity, feedback suppression, 14-day default behavioural half-life, and stable tie-breaking.
- Main files: algorithmx/{rank,worker,algorithmx.test,browser-test}.js, src/algorithmx/, src/pages/admin/AlgorithmX.jsx, and subscriptionx/migrations/0011_algorithmx.sql. Integration touches HomePage, FilesPage, FileViewer, PdfViewer, HomeEditor, admin navigation, and the existing subscription client, gateway and worker.

## Verification

- Production build and full and production-only npm audits passed. AlgorithmX SQLite fixtures, local Wrangler D1 migrations 0001–0011, desktop/mobile browser fixture, SubscriptionX unit suite, ExamEngineX smoke/parser, and both AdsManagerX suites passed.
- Browser fixture command after a build: set ALGORITHMX_TEST_BROWSER to the Chromium executable, then run node algorithmx/browser-test.js.
- Shared staging and signed-in production end-to-end acceptance require authenticated test accounts. Public smoke and authorization checks are part of rollout. No real purchase or social publish is needed.
- V1 limitations: bounded public catalog pools, no materialized interest profile, no authenticated admin preview of private user histories, and no new publication/purchase telemetry. Guest progress is per tab. Ranking reuses available LoggerX events and cannot infer interests for categories absent from the public candidate pools.

The hosted AlgorithmX fixture Worker and D1 were retired on 9 December 2026 after verifying synthetic records. Run `node --test algorithmx/algorithmx.test.js` for local recommendation and checkpoint tests. The historical authenticated checks remain recorded in `ACCEPTANCE.md`.

## Production release

- Implementation commit 553efa4 on main. GitHub rollback tag backup/algorithmx-prerelease-20261208 points to 209c8bd.
- D1 production migration 0011 applied successfully. Worker version 78b949d0-07d4-47b6-92a6-0b6ee730db21 is live with hourly refresh at minute 17. The first aggregate refresh completed; production data had no qualifying trends.
- Vercel deployment dpl_7SWcuooLEwEn99XwswMHuhgovY5A was Ready and aliased to https://onlibry.in. Enabled only after verifying the default-off fallback and gateway authorization.
- Live browser verified Homepage and Files discovery at 390px and 1366px, including switching back to All Files and its search input. Live home/files/viewer discovery each returned six public candidates. Homepage, files, mock tests, quizzes, and SubscriptionX plans returned HTTP 200. Unauthorized Worker, admin, and checkpoint-write requests were rejected. Discovery returned Cache-Control no-store and no delivery URLs or storage keys.
- Remaining acceptance: signed-in two-device resume, authenticated admin workflow, paid viewer and AdsManagerX visual acceptance, live scheduling compatibility and production load testing. A hosted staging environment was not deployed. Isolated migration and browser fixtures were used.

## AlgorithmX V1.0 acceptance follow-up

Base 639fd83. Added LoggerX batch and ownership fix, incremental per-account interest signals, guest tab personalization, verified purchase/exam activity, foreground reading and recommendation interaction coverage. See docs/algorithmx/ACCEPTANCE.md for the original requirement audit, staging evidence and rollback. Relevant suites and test commands are recorded there.

## AlgorithmX Card Design, Deduplication and Folder Integration — 2026-12-08

- **Recommendation Cards:** Redesigned shelves in `src/algorithmx/Discovery.jsx` using Onlibry green card styling, thumbnails, type badges, price/entitlement, reading progress, recommendation explanation (`item.reason`), and three-dot (`MoreVertical`) dropdown for "Not Interested", "Save to Library", and "Copy Link".
- **Deduplication:** Added `deduplicateRecommendations` to `algorithmx/rank.js`: canonical content-ID deduplication, source deduplication (`cloudflareKey`/`slug`), title similarity within same category/university, and topic diversity limits. Preserves genuinely different same-title files in different categories without modifying catalogue records.
- **Preferences Relocation:** Removed inline Preferences from Homepage and Files Page. Built `RecommendationPreferencesModal` with personalization toggle, reset interests confirmation, and direct feedback. Placed in mobile hamburger menu and desktop profile/account dropdown in `src/components/Header.jsx` without interfering with cart.
- **Folder Integration:** Built `CategoryFolderBrowser` integrated into `FilesPage` Categories tab with breadcrumbs, grid/tree view, search, and AlgorithmX recommended categories & recent folders. Preserved backwards-compatible `/folders` route; removed redundant separate `/folders` nav link from desktop and mobile headers.
- **Worker Deployment:** Deployed updated `onlibry-subscriptionx` worker to Cloudflare (version `78a9d6da-899c-4b37-a6e9-6a93abe19e4c`). All 6 unit tests in `algorithmx/algorithmx.test.js` passed.



## FileCollectionsX recovery (9 December 2026)

The homepage now renders Continue Learning and Recommended for You as compact horizontal shelves. The reader no longer requests recommendations. LoggerX starts a deduplicated foreground session and projects collection signals to the existing preference-aware profile. FileCollectionsX uses the existing ranking/decay and aggregate collection trends. See the FileCollectionsX progress file for browser coverage.
