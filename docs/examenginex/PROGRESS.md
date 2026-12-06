# ExamEngineX progress

## Completed

- Phase 0 audit of routes, data shape, Apps Script dependencies, existing purchases/subscriptions, ads, logging, and scoring. Production reads verified 39 mocks and 80 quizzes with question samples of 100 and 60.
- Created feature/examenginex-v1 and backup/pre-examenginex-v1 without including unrelated edits.
- Implemented immutable D1 publications, stable paper IDs, private server scoring, timed attempts, optimistic answer revisions, recovery, and idempotent submission.
- Implemented marking precedence at paper, section, and question level. Server results store section totals, fractional deductions, earned/max/net points, correctness and unanswered counts.
- Implemented isolated catalog/question snapshots, checksum validation, legacy normalization and idempotent staging draft import commands.
- MockCreatorX accepts PDFs, images and text into staging R2, queues a Gemini extraction and stores a source-linked review checkpoint. Original publication requires source, marking evidence and explicitly compulsory sections.
- Added the admin-only staging workspace with PDF preview, extraction status, reviewed draft submission and staging publication. Staging attempts use debounced saves, recoverable attempt IDs and section analysis. Correct, Incorrect and Unanswered reviews expose stored explanations after submission. KaTeX renders math with a literal-text fallback.
- Verified live staging publication, ownership isolation, resume, server scoring and idempotent submission with a two-question synthetic paper. No AI credits were used for this check.

## Changed files

- docs/examenginex/ARCHITECTURE.md and PROGRESS.md
- examenginex/worker.js, scoring.js, legacy.js, migrate.js, mockcreator.js, smoke.test.js, wrangler.toml and migrations/
- lib/examenginex-admin.js, api/indexx.js and vercel.json (dedicated dispatch through an existing Vercel function)
- src/components/ExamContent.jsx and SectionMarks.jsx
- src/pages/admin/ExamEngineX.jsx, src/pages/admin/AdminDashboard.jsx and src/App.jsx
- package.json and package-lock.json for pinned KaTeX

## Database migrations and resources

- Staging D1 examenginex-staging, ID b79ca7b4-a03b-41f2-aebb-2ba419ba43ec.
- Applied 0001_exams.sql and 0002_mockcreator.sql to staging.
- Isolated R2 bucket examenginex-staging and queues examenginex-staging and examenginex-staging-dlq.
- Staging Worker https://examenginex-staging.mdhabibul12212141.workers.dev.
- Vercel server-only EXAM_STAGING_URL and EXAM_GATEWAY_SECRET connect signed-in allowlisted admins to staging. Keep the matching secret out of source and browser config.

## Verification

- node examenginex/smoke.test.js passed using SQLite and the Worker request handler.
- Remote Cloudflare staging smoke passed. A student payload omitted answers and explanations, a different owner could not read an attempt, saved answers resumed, repeat submission returned the same result, and the weighted fixture scored 2.66666667.
- npm run build passed. The first Vercel deployment failed after the build with the separate 13th API function. The admin endpoint now uses the existing Vercel dispatcher.
- Production student exam and quiz routes still use their current service. No live catalog, question, purchase, result or Apps Script writes were changed.

## Pending and known issues

- Configure the staging Gemini model and key then validate a real digital, scanned and mixed paper with an official answer key. The workbook entry labelled Gemini did not match a Google AI API credential, so it was not submitted to Google. Gemini has not been called in staging.
- Finish official answer key precedence and independent explanation verification, source PDF crop/extraction, native structured question and passage editing, and resumable explanation backfill. Gemini output is a review checkpoint. It cannot publish automatically.
- Implement optional question groups and optional section scoring before accepting such papers, and validate candidate content for bilingual/diagram-heavy inputs.
- Obtain protected legacy result exports. Historical import, authoritative purchase reconciliation, full catalog/question migration, counts/checksums reconciliation and rollback drill are pending. The legacy snapshot/import CLI handles question drafts, not production result transfer.
- Audited Firestore rules currently allow self-writes to user records, including subscription/purchase flags. Before public paid access, establish a trusted server-written entitlement ledger or lock protected fields and verify the deployed D1 purchase write path. The staging admin bridge does not grant paid access.
- Complete public candidate integration, guest capability issuance, UI timeout/recovery, production result route migration, full admin pagination and ad parity, and run acceptance checks before explicit production cutover.

## Commands

From the repository root in Windows CMD:

    node examenginex\smoke.test.js
    node examenginex\migrate.js snapshot "%TEMP%\onlibry-exam-snapshot"
    node examenginex\migrate.js validate "%TEMP%\onlibry-exam-snapshot"
    node examenginex\migrate.js import-drafts "%TEMP%\onlibry-exam-snapshot" https://examenginex-staging.mdhabibul12212141.workers.dev
    wrangler.cmd d1 migrations apply examenginex-staging --config examenginex\wrangler.toml --remote
    wrangler.cmd deploy --config examenginex\wrangler.toml
    wrangler.cmd secret put GEMINI_API_KEY --config examenginex\wrangler.toml
    wrangler.cmd secret put GEMINI_MODEL --config examenginex\wrangler.toml

For draft import, use a shell with the staging EXAM_GATEWAY_SECRET set securely. The snapshot directory must be private and unused for a new snapshot. For Gemini, select a model the existing key is authorized to use that supports document input. Keep provider keys out of chat and Git. The admin panel is /admin/examenginex. The staging smoke paper ID is staging-check-dec06, type Mock test.

## Last checkpoint and next step

Staging attempt and marking foundation verified. Next run a real PDF and official key through extraction/review, then close the remaining migration and entitlement gates.
