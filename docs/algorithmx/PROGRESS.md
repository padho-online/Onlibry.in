# AlgorithmX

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

## Production release

- Implementation commit 553efa4 on main. GitHub rollback tag backup/algorithmx-prerelease-20261208 points to 209c8bd.
- D1 production migration 0011 applied successfully. Worker version 78b949d0-07d4-47b6-92a6-0b6ee730db21 is live with hourly refresh at minute 17. The first aggregate refresh completed; production data had no qualifying trends.
- Vercel deployment dpl_7SWcuooLEwEn99XwswMHuhgovY5A was Ready and aliased to https://onlibry.in. Enabled only after verifying the default-off fallback and gateway authorization.
- Live browser verified Homepage and Files discovery at 390px and 1366px, including switching back to All Files and its search input. Live home/files/viewer discovery each returned six public candidates. Homepage, files, mock tests, quizzes, and SubscriptionX plans returned HTTP 200. Unauthorized Worker, admin, and checkpoint-write requests were rejected. Discovery returned Cache-Control no-store and no delivery URLs or storage keys.
- Remaining acceptance: signed-in two-device resume, authenticated admin workflow, paid viewer and AdsManagerX visual acceptance, live scheduling compatibility and production load testing. A hosted staging environment was not deployed. Isolated migration and browser fixtures were used.

## AlgorithmX V1.0 acceptance follow-up

Base 639fd83. Added LoggerX batch and ownership fix, incremental per-account interest signals, guest tab personalization, verified purchase/exam activity, foreground reading and recommendation interaction coverage. See docs/algorithmx/ACCEPTANCE.md for the original requirement audit, staging evidence and rollback. Relevant suites and test commands are recorded there.
