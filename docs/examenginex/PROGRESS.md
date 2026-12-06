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
- Verified one live Gemini extraction through R2 and Queues using gemini-3.5-flash-lite. A two-question synthetic PDF went through manual review, publication and scoring. The official key was preserved. The result scored 1.66666667 / 5, with Mathematics −0.33333333 and General +2. This used a single Gemini document request.
- Verified the Vercel production deployment was Ready after moving the admin bridge to the existing function. The admin endpoint on onlibry.in returned HTTP 401 without authentication.
- One real legacy mock and one quiz passed the new normalization dry-run, with 100 and 60 questions respectively.
- Production student exam and quiz routes still use their current service. No live catalog, question, purchase, result or Apps Script writes were changed.

## Pending and known issues

- The staging Gemini model and key are configured. Validate real digital, scanned and mixed papers with their separately supplied official answer keys. Only the synthetic digital fixture has completed the Gemini path.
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

For draft import, use a shell with the staging EXAM_GATEWAY_SECRET set securely. The snapshot directory must be private and unused for a new snapshot. For Gemini, select a model the existing key is authorized to use that supports document input. Keep provider keys out of chat and Git. The admin panel is /admin/examenginex. The staging smoke paper IDs are staging-check-dec06 and staging-pdf-marking-fixture, type Mock test.

## Last checkpoint and next step

Staging PDF extraction, reviewed publication and weighted scoring verified. Next validate a real paper with a separate official answer key and close the remaining migration and entitlement gates.


## Real-paper validation checkpoint

- Validated the supplied 39-page M.Sc. Data Science CPGET 2026 Shift 3 PDF in staging using one Gemini extraction request.
- Independently read all 100 native PDF question IDs, printed +1/0 marking rules, four option labels per question and green-marked correct options. The paper specifies one mandatory section, 90 minutes and 100 marks. The supplied PDF is the answer evidence for this validation.
- The extraction returned 100 rows. Q4 reused Q5's ID across a page break, and Q27 omitted the fourth option carried onto the next page. Corrected both from the source. Then verified all IDs, option positions and answer choices, and saved a 100-question/400-option staging draft.
- Draft version: 23bbe9470367a35bfb4182f6874a4aae2e4aefac9c984998c3d019fd5f51210b. Extraction job: 37cd9bcd8dac088830ba9eb662e454ddbc31b942cadfcd5818fe4083bafe85fa.
- The scoring engine awarded 63/100 for 63 correct, 17 incorrect and 20 unanswered. The paper has one section, so section analysis correctly contains one row.
- Original wording and generated explanations across the entire question set still need review. The model missed the page-boundary errors without review flags. The draft is unpublished.

## Source-audit checkpoint

- Added deterministic colored-answer PDF inspection for the supplied export format. The private source manifest is bound to the PDF SHA-256 in staging R2.
- The real staging job now automatically flags Q4's source-ID mismatch and Q27's missing option without another Gemini request. A publication with an attached audit must match the source question order, option IDs, key, positive scores, deductions and duration.
- Added loading saved staging versions for review. The corrected 100-question draft matches the audit and remains unpublished while wording and explanation review are pending.
- Local smoke, Vite build and the real staging regression check passed. No production student cutover.
