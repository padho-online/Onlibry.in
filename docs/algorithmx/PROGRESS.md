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
