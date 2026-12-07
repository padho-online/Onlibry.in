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

## Question bank, source recovery and legacy import checkpoint

### Completed and tested

- Question Bank lists versioned mock and quiz drafts with server-side pagination, title search and paginated question lookup. The staging admin can load a version into a question-level editor and save a new draft with KaTeX preview, option edits, original crop references, and per-question review.
- A duplicate-next-ID pattern can be repaired as a proposal only when both neighbors, source option order, and the printed answer support it. The original extraction is retained, repair is visible, and approval still requires review. Missing option text is flagged for transcription or source crop. The live CPGET extraction detected the Q4 repair and Q27 omission without another AI call.
- Independently supplied final-key records are immutable and bound to a source checksum. They take precedence over the PDF's printed key and extracted answer. Disagreements are flagged in review, and staging publication requires agreement with all final-key entries and resolution of review flags.
- Source region crops are generated from the original PDF by Poppler, stored privately in R2 with source checksum, page and coordinates, and rendered with zoom in the staging question/result view. A real CPGET page 12 option crop was inspected, retrieved through authenticated staging, and attached to an unpublished draft. No AI reconstruction was used.
- Explanation backfill queues only answers missing a stored explanation, checkpoints version batches in D1, deduplicates retries, and independently requests an answer without sending the stored answer. Conflicts remain reviewable. Mocked-provider smoke passed including duplicate delivery, resume and persistence; a full legacy Gemini backfill was not started.
- Historic result import preserves the supplied original result representation and provenance with a unique source ID and checksum. Dry-run, repeat apply, detection of changed historical records and protection of the stored score passed in SQLite. Real history export remains unavailable.
- One tiny synthetic mixed PDF exercised both a digital page and an image-only page in the same Gemini extraction. OCR, corrected final-key precedence and conflict flagging passed. This used one Gemini request, and no new request was made for the real CPGET paper.
- Read-only legacy snapshot returned 113 of 119 paper responses. Reconciled 112 papers / 8,950 questions and imported them as immutable-version drafts, with no exam activation. Direct staging D1 count confirms 39 mocks / 4,200 questions and 73 quizzes / 4,750 questions.
- pnpm is not needed. npm run build and node examenginex/smoke.test.js passed. The live Worker bank, original crop storage/read, auth rejection, source repair, and mixed-PDF/key conflict were checked. No new student route was switched.

### Recovery

- Legacy backup manifest: %TEMP%\onlibry-exam-snapshot-dec06\manifest.json. Rerun snapshot in the same directory to reuse saved papers and retry missing responses. Review status counts before importing. Use the staging EXAM_GATEWAY_SECRET without printing or committing it.
- Legacy reconciliation: the 6 sheets with no usable Apps Script response (cpget-english-part-a, cpget-english-part-b, cpget-history-part-b1-4, cpget-history-part-b5-8, cpget-history-part-b9-12, quiz-battle-sunday-14/9/2025-english) are **intentionally dropped per founder decision (2026-12-06)** — not required, not blockers, do not request/import them again. Only cpget-economics-part-5's count mismatch remains tracked.
- Historical result input is private NDJSON. Each row uses sourceId (stable source row identity), kind (mock or quiz), optional paperId/userId/loggedAt, and original (unchanged exported object). Commands:

      node examenginex\import-results.js "<private-export.ndjson>" https://examenginex-staging.mdhabibul12212141.workers.dev validate
      node examenginex\import-results.js "<private-export.ndjson>" https://examenginex-staging.mdhabibul12212141.workers.dev apply

- CPGET draft with the verified original Q27 option crop: 59b3cb920316babe5309ed80d1cd93c4fcf9eeed4cfc9cfb04ef4f3943a883c7. Original corrected draft preserved. Both remain unpublished.
- Mixed synthetic fixture job: 528c5de4d003d06eb35aee204499b1e83569fae34816d0a4ca3b1f6e1a7e41df. Its supplied revised answer is deliberately wrong to exercise the conflict gate; never publish it as a real exam.
- New additive staging D1 migrations: 0003_explanation_batches.sql and 0004_legacy_result_guard.sql. No new production resources.
- Manual original crop command (normalized top-left rectangle; page and crop boundaries require checking against the original):

      node examenginex\crop-source.js "<original.pdf>" 12 0.116 0.038 0.50 0.017 https://examenginex-staging.mdhabibul12212141.workers.dev

### Still pending

- Individual wording and explanation approval for the CPGET draft, pure-scanned paper acceptance and real mixed-paper acceptance, automatic region attachment for arbitrary diagrams, independent verification of all existing AI explanations, optional question selection rules, and bilingual/shared-passage acceptance.
- Original exports for seven legacy questions sets and all protected historical result logs. Confirm entitlements and paid access against trusted records, then reconcile historical imports and run a staging rollback drill.
- Full legacy explanation backfill, authenticated public candidate integration, guest capability issuance, production result info buttons, AdsManagerX parity and cutover regression suite. The explanation buttons are available in the staging attempt result. Existing public exams and results continue to use their existing flow.
- The admin workflow has paginated bank and review functions. Full source/AI mock generation, production examination analytics and admin management coverage remain incomplete. Leave production routing unchanged until reconciliation, regression testing and explicit approval.

## Multi-format import, clickable editable Question Bank, candidate gateway & advanced exam/quiz UI checkpoint

### Completed and tested

- **Optional sections, per-section selection limits & bilingual support:** Updated `examenginex/scoring.js` and `examenginex/worker.js` to support `scheme.sectionSelection` (`'all'` or `{ mode: 'choose', count }`), per-section `optional` and `selectionLimit`, `passageTitle`, and `translations` (e.g. Hindi `hi`) across `candidatePaper`, `gradePaper`, `validateAnswers`, and `result`. Updated `saveDraft` to allow updating title/slug/free metadata on unpublished drafts while keeping published papers immutable. Added `/catalog` endpoint and `kind`/`state` filters on `/admin/bank`.
- **Public Candidate Gateway:** Added `lib/examenginex-public.js` routed via `/api/exam-engine` (`vercel.json` -> `api/indexx.js?engine=examenginex-public`, keeping Vercel function count at 12). Handles Firebase ID token verification, server-side D1 + Firestore entitlement checks, and HMAC-signed guest capability tokens for free papers.
- **Multi-format Importer (`src/utils/examImportParser.js`):** Added pure-JS zero-external-CVE parsing for Excel (`.xlsx`, `.xlsm`, HTML/XML `.xls`), `.csv`, `.tsv`, `.json`, Word (`.docx`), and structured `.txt`/`.md` files (with bilingual Hindi column support and downloadable sample CSV template). Updated `lib/examenginex-admin.js` to also accept CSV/TSV/Markdown/JSON as `text/plain` for Gemini extraction.
- **Clickable & Editable Admin Question Bank (`src/pages/admin/ExamEngineX.jsx`):** Clicking any paper opens its question list; clicking any question in the Question Bank or Review Drafts expands an inline/full editor with live KaTeX + `^sup^`/`^^sub^^` preview (`src/components/ExamContent.jsx`), options, correct answer, per-question marking overrides, passage, language, bilingual Hindi fields, add/delete/reorder questions, and 1-click Save Draft Version.
- **Automated Category-wise Mock Tests & Quizzes (`src/utils/examCatalog.js`, `src/components/CatalogBrowser.jsx`, `src/pages/MockTestsPage.jsx`, `src/pages/QuizzesPage.jsx`):** Added smart auto-categorization, category pill rail with counts, topic sub-filters, grouped category sections / compact grid views, access filters, sorting, in-progress resume badges, last-attempt score badges, and single-round parallel D1+Firestore purchase lookup.
- **Advanced Exam/Quiz Player & Results (`src/components/ExamPlayerShell.jsx`, `src/components/ExamResultsShell.jsx`, `src/pages/ExamPage.jsx`, `src/pages/QuizExamPage.jsx`, `src/pages/ExamResultsPage.jsx`, `src/pages/QuizResultsPage.jsx`):** Added KaTeX + safe superscript/subscript rendering, bilingual toggle, font size toggle, Clear Response, Mark & Next, keyboard shortcuts (`ArrowLeft`/`ArrowRight`/`A-D`/`1-4`), mobile Question Palette drawer, interactive `ⓘ Explanation` toggle buttons on every result question + "Show All Explanations", and Retake button while preserving `AdsManagerX` (`ExamTransition`), `loggerService`, and `localStorage` compatibility.
- **Verification:** `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`, `node src/adsmanagerx/config.test.mjs`, `node src/adsmanagerx/services/gptService.test.mjs`, and `npm run build` all passed after the final code edit. Deployed `examenginex-staging` Worker (`4edc309f-6a1a-4b2c-a830-d93399273cc8`) at `https://examenginex-staging.mdhabibul12212141.workers.dev`.

### Still pending (requires external exports, live staging/AI runs, or cutover approval)

- Original exports for the 7 missing/mismatched legacy question sets and protected historical student result logs (external to repository).
- Real scanned PDF, real mixed PDF, and CPGET 100-question wording/explanation review in staging, plus automatic PDF diagram region detection/cropping.
- Full legacy explanation backfill run in staging, Firestore `users/{uid}` rule hardening (only after moving Razorpay client purchase writes in `src/services/purchaseService.js` server-side), staging rollback drill, and explicit production student route cutover approval.


## Payment security and legacy quality-audit checkpoint (OpenCode continuation)

### Completed and tested

- **Server-side payments:** `lib/payment-rules.js` + `lib/payment-core.js` implement `POST /api/payments` (`api/indexx.js?engine=payments`, `vercel.json` rewrite, still 12 Vercel functions). Prices are resolved on the server (Firestore `config/plans` with reviewed fallback, D1 file/mock/quiz catalogs); the browser never supplies an amount. `create-order` authenticates the Firebase user and stores `paymentIntents/{orderId}`. `verify`/`reconcile` checks the Razorpay HMAC signature, re-reads the payment from the gateway, matches order, amount and currency, then grants entitlements in a Firestore transaction with `entitlementGrants/{paymentId}` idempotency and a `purchases/{paymentId}` ledger; D1 purchase rows are mirrored best-effort.
- **Webhook safety net:** `api/razorpay-webhook.js` now performs the same verified settlement for `payment.captured` with a timing-safe signature comparison.
- **Client self-grant paths removed:** `PricingPage.jsx` uses `createPaymentOrder`/`verifyPayment` and `refreshSubscription`; `purchaseService.js` is read-only; `fileService.purchaseFile` removed; `razorpay.js` no longer creates orders; `api/create-order.js` returns 410.
- **Rules prepared:** `paymentIntents`, `entitlementGrants` and `purchases` are excluded from the public read catch-all and restricted to owner/admin. Not deployed yet (deploy after the first verified real payment). `users/{uid}` self-write intentionally unchanged.
- **Deterministic quality audit:** `examenginex/quality-audit.js` (CLI + pure API) with `examenginex/quality-audit.test.js`. Full migration audit result: 112 papers / 8,950 questions, 106 errors, 131 warnings, 52 papers affected. Findings include 6 Excel date-serial corruptions (`cpget-m.sc.mathematics` q2/q96/q98 are review-only because fractions were destroyed), 35 duplicate-option questions, 65 placeholder `Question:` stems, 6 raw-HTML texts, 2 two-option questions, 31 duplicate question texts. Report: `%TEMP%\onlibry-quality-audit-dec06.json`.
- **Migration recovery tooling:** `migrate.js` supports `--only <sourceId>` and `--allow-count-mismatch`; `legacy.js` records `sourceConfiguredQuestions` so count disagreements stay visible.
- **Exception status re-verified live:** `cpget-economics-part-5` returns 59 questions against a configured 60 and now validates with a warning; the other six papers have no question sheet in the Apps Script spreadsheet and require founder exports.
- **Production verification (commit `5d07225`):** Vercel deployment Ready and aliased; `/api/payments` returns 401 without/with an invalid token and 400 JSON for an unsupported action; `/api/create-order` returns 410; `/api/exam-engine` still returns the staging catalog.

### Commands

    node lib\payment-rules.test.mjs
    node examenginex\quality-audit.test.js
    node examenginex\quality-audit.js "%TEMP%\onlibry-exam-snapshot-dec06" --out "%TEMP%\onlibry-quality-audit-dec06.json"
    node examenginex\migrate.js validate "%TEMP%\onlibry-exam-snapshot-dec06" --only cpget-economics-part-5 --allow-count-mismatch

### Still pending

- Founder: one real ₹1 production purchase to verify the grant path, then `firebase deploy --only firestore:rules`.
- Founder: economics single-paper import (needs `EXAM_GATEWAY_SECRET`), six missing question sheets, historical result exports.
- Engineering: `/admin/audit` Worker endpoint + admin findings panel, source-backed repair of the audit findings, real scanned/mixed PDF acceptance, automatic diagram region detection, authorized Gemini explanation sample and backfill, staging rollback drill, cutover approval.

## Admin quality-audit endpoint (OpenCode continuation)

### Completed and tested

- Split the deterministic audit rules into `examenginex/audit-rules.js` (no Node imports) so the same checks run in Node and in the Cloudflare Worker; `examenginex/quality-audit.js` is now the Node CLI/snapshot runner and re-exports the rules.
- Added `GET /admin/audit?version=<64-hex>` to `examenginex/worker.js`: loads the version, its questions and scheme, and returns `auditPaper()` output plus `versionId` and `state`. Invalid or unknown versions return 400/404.
- Added the `audit` action to `lib/examenginex-admin.js` (GET, strict ID validation) so the admin page can call it through the existing authenticated `/api/examenginex` function (still 12 Vercel functions).
- Added a "Quality Audit" button + findings panel to the Question Bank detail view in `src/pages/admin/ExamEngineX.jsx`: error/warning counts, version, code, question position and compact detail per finding.
- Fixed a false positive: marking schemes may use fraction strings (`"1/3"`), which the scoring engine accepts; the audit now parses them instead of reporting `INVALID_MARKING_SCHEME`.
- Tests: `node examenginex/smoke.test.js` now covers the audit route (200 + counts, 400 invalid id, 404 unknown version); `node examenginex/quality-audit.test.js` covers the fraction marking scheme; full legacy audit output is unchanged (112 papers / 8,950 questions, 106 errors, 131 warnings).
- `npm run build` passed; all module tests passed (`parser`, `adsmanagerx` x2, `payment-rules`).
- Deployed staging Worker version `e017855e-a94c-46bc-aa2a-be16ccac3ab8` (`https://examenginex-staging.mdhabibul12212141.workers.dev`); the audit route returns 401 without the gateway secret as expected.

### Commands

    node examenginex\smoke.test.js
    node examenginex\quality-audit.test.js
    npm run build
    wrangler.cmd deploy --config examenginex\wrangler.toml

### Next

- Founder/admin: open ExamEngineX → Question Bank → a paper → "Quality Audit" and work through the findings from the source papers.
- Still pending: source-backed repair of the 6 date-serial and 35 duplicate-option findings, `/admin/audit` summary across all versions, answer-key/diagram verification, authorized Gemini explanation sample, cutover approval.

## Mock test / quiz timer fix (OpenCode continuation)

### Problem
- The student timer decremented local state in a `setInterval` that was recreated every second (`useEffect(..., [timeLeft])`). It drifted in background tabs/phones (browsers throttle timers), and the saved `startTime` was rewritten on every load, so reloading an in-progress paper could push the timer back up. Auto-submit ran as a side effect inside a state updater, which is unsafe.
- `Duration` was used without numeric coercion; a non-numeric duration produced `NaN` and a frozen `00:00`.

### Fix
- New `src/utils/examTimer.js` (pure, tested): `examDeadline`, `remainingSeconds`, `elapsedSeconds`, `formatDuration`.
- `ExamPage.jsx` and `QuizExamPage.jsx` now derive the timer from a fixed wall-clock deadline (`startTime + duration`), recalculate it on an interval and on `visibilitychange`, and keep the original start time when resuming from localStorage. Reloading no longer resets or extends the timer.
- Auto-submit moved to a guarded `useEffect` that fires once when the deadline is reached; manual submit clears the deadline so the timer cannot restart.
- Result `timeTaken` now comes from the elapsed portion of the paper (`elapsedSeconds`) instead of raw wall time, so resumed attempts report the real attempt time.
- Removed dead code: duplicate `formatTime` in `ExamPlayerShell`, unused `React` imports, unused `progressPercent`/`currentQ` variables, and the unused `saveProgressToLocal` helper.

### Verified
- `node src/utils/examTimer.test.mjs` passed.
- Production (commit `233d1bb`, Ready): free mock test timer ticked `1:23:34 -> 1:23:31` and after a full reload continued at `1:23:27` (no reset). Free quiz timer showed `29:59` and ticked.
- `node examenginex/smoke.test.js`, `parser.test.js`, `quality-audit.test.js`, `lib/payment-rules.test.mjs` and `npm run build` passed; ESLint reports 0 errors on the changed files (only pre-existing hook-dependency warnings).

## Admin importer auto-fill + audit UI removal + readable dark surfaces (2026-12-06)

- Removed the Quality Audit button/panel and audit findings text from `src/pages/admin/ExamEngineX.jsx`; the Worker endpoint and CLI stay available.
- Added `src/utils/examMetaDetect.js` + `examMetaDetect.test.mjs`: detects Type, Category, Sub-Category, Duration, +Marks/-Neg and Free Paper from file names; PDFs are read locally with `pdfjs-dist` (first two pages, no AI cost). All values remain editable, and Gemini job drafts apply duration/marking again.
- Fixed the invisible-text root cause in `src/index.css`: unlayered `* { color: black }`, `input { background: white }`, `.text-center { background: white }`, `.py-16`, `main { background: #fff }` and duplicate `@import`/`:root`/`.dark` blocks were overriding Tailwind text colours. Rewritten cleanly.
- Added `dark:` variants to the mock/quiz catalog and exam player (header, cards, options, palette Q1/Q2, submit modal) and an `is-exam-area` dark gutter in `MainLayout`.
- Local verification: Start Test white-on-green, Q1 badge white-on-slate, palette 1 white-on-blue, timer ticking; all required tests and `npm run build` pass.
- Student cutover remains approved but NOT activated: 6 legacy papers are still missing, so routing production students to ExamEngineX now would drop papers.

## Homepage slider templates, admin light theme, real-PDF detection (2026-12-06)

- Added `src/utils/bannerTemplates.js` (+ `bannerTemplates.test.mjs`): 6 ready gradients (Emerald, Sunset, Ocean, Violet, Rose, Midnight). Home Editor -> Slider Cards has a template picker; stored as `template:<key>` in the existing `image_url` column, so no migration. Live preview and active ring; admins can paste an image URL or remove the template.
- `NotificationSlider.jsx`: renders templates, uses a strong fallback gradient plus a dark overlay so white slide text is readable even when an image is missing; dots/arrows are white.
- Admin coloring fixed at the root: `src/index.css` now uses `@custom-variant dark (&:where(.dark, .dark *))` and `ThemeContext` no longer adds `.dark`. The app stays on the readable light theme regardless of OS `prefers-color-scheme`, fixing dark cards/rows with dark text in FileUploadManager and FilesManager.
- Real PDF `68_QP_26.pdf` (46 pages, CPGET Mathematics) verified: detection recognises "Common Post Graduate Entrance Tests" -> CPGET, bare "Duration : 90" -> 90 minutes, "Correct Marks : 1 / Wrong Marks : 0" -> +1 / -0.
- Founder decision: the 6 missing legacy sheets are permanently dropped (not required); they are removed from cutover blockers.

## On-demand release and cutover gate

- Reused the in-progress backend/admin work from the other session rather than replacing it. Staging Worker c48f9774-4701-4aa7-ac80-e042b4c14c8d now uses migrations 0005_ondemand_explanations.sql and 0006_explanation_run_claim.sql.
- Expired leases can be retried on an explicit click. Polling is read-only. Queue delivery uses a second atomic execution token, independent answer mapping is validated, existing reviewed explanations are reused, and conflicting or unresolved visual questions stay in review. Provider failures enter a cooldown without replaying an uncertain request automatically. A timeout may still have reached the provider; there is no absolute exactly-once guarantee.
- Removed bulk explanation generation and disabled legacy publication bypasses. The admin-only staging attempt result can open and poll one explanation after submission. Public student routes remain at their existing implementations and preserve the fixed deadline timer from 233d1bb.
- Tests: exact staged export passed on-demand lifecycle, duplicate Queue delivery, engine smoke, import/parser, deadline, AdsManagerX config/GPT and Vite build. One real synthetic staging explanation was shared across two authorized guests and repeated concurrent requests, with one recorded generation claim and persisted cache reuse.
- Production Worker examenginex was not found. Production D1 exists but all migrations were pending when inspected. Existing Vercel production remained Ready. Do not provision live routing until data and security gates pass.
- Data: 112 drafts and 8,950 reconciled questions remain the verified baseline. The six missing sheet IDs are documented with the previous founder exclusion in TASKS.md; retain source evidence and count them explicitly. Economics Part 5 evidence is 59 actual vs 60 configured and does not authorize silent reconciliation. Protected historical exports, old purchases/subscriptions and legacy active browser attempts have not been reconciled or migrated. The rollback drill and end-to-end paid regression remain pending.
- Next: collect protected historical exports and verified entitlement source records, reconcile the 59/60 exception against source, add preservation/transition for old active attempts, then test an isolated production cutover and rollback. The student-route changes and draft production Wrangler configuration remain in the working tree for this continuation.

## Direct source upload checkpoint
- Removed the 3,000,000-byte client gate and Base64 Vercel proxy for source uploads. Onlibry admin requests a ten-minute grant bound to the exact origin, size, MIME and SHA-256, then sends the binary directly to the Worker. The current Gemini inline path accepts up to 14 MiB.
- Staging Worker 3b20fdeb-32dd-4026-809d-a915e391e666 accepted the exact 3,005,075-byte 68_QP_26.pdf as HTTP 202. A modified PDF and invalid token were rejected; cross-origin preflight passed.
- Processing checkpoint: 2907051fe6e0522e099a51333777edfcf87b9213e75e5fb5a3ec09af20ec560e. Check the existing job rather than re-uploading the file. Upload acceptance does not certify extraction accuracy.
- No student cutover. The active mock/quiz question loaders and result logging still depend on Apps Script. Removing those dependencies requires the production Worker, verified student routing and data/entitlement reconciliation from the prior checkpoint.

- The first extraction of 68_QP_26.pdf returned invalid JSON escaping in the model response. Added deterministic recovery of single-backslash TeX commands while retaining structural JSON validation, and a retry action that reuses the source in R2. Smoke coverage includes valid JSON escapes, TeX commands and truncated JSON rejection.

## Production infrastructure checkpoint

- User approved student cutover. Applied migrations 0001–0006 to production D1 and deployed the isolated ExamEngineX Worker with the production queue, dead-letter queue, and R2 bindings. Initial Worker version: `82bb098a-4de8-4438-aad4-faad3bbd67a2`. Gateway secret installed; production Gemini configuration remains pending.
- ExamEngineX smoke, on-demand lifecycle, and payment rules tests passed locally. Student traffic still uses the legacy backend. The production catalog has no activated legacy papers. The public bridge still declines paid access, and the protected legacy result export and active-attempt reconciliation are outstanding.
- Next: obtain the protected result export and reconcile it with `examenginex/import-results.js`, verify paid entitlement and active-attempt parity, reconcile and activate the migrated catalog, and complete the live-route regression and rollback drill before switching student traffic.

## Fresh student-record cutover checkpoint

- The owner approved starting with fresh student result history. Protected legacy result export is no longer a launch prerequisite. Existing purchase entitlements are distinct from exam result history.
- Imported the content-only staging snapshot into production D1 as 112 inactive legacy drafts with 8,950 questions. No legacy student results or attempts were copied. Production D1 bookmark: `00000004-00000463-00005139-da3b5aca2adddc40bed3998d99e6e149`.
- The candidate student routes now omit the legacy local-result fallback and Google Sheets result writes. Vite build, Worker smoke and on-demand tests passed. Candidate changes are in the working tree. No student deployment or main push was made.
- Launch gates remaining: reconcile and activate the question versions, implement and verify trusted paid authorization in the public Vercel gateway, and run a production mock and quiz through completion after configuring the gateway. The separate Exam Updates news feed is outside the ExamEngineX student routes.

## Cutover preflight follow-up

- Re-ran the deterministic audit against the exact production import artifact. The catalog has 77 free and 35 paid papers. 60 papers had no deterministic findings. The other 52 have 106 errors and 131 warnings in total. The audit does not constitute manual answer-key or source review.
- Found that the Firestore generic match permitted authenticated writes to the three payment collections despite their specific server-only rules. Updated the local rules to exclude those collections from the generic write clause. The rule update is undeployed. Existing ledger rows require independent provider verification before they can authorize paid exams.
- No student traffic switched. Payment-rules unit tests pass. Next checkpoints are deploying and testing the payment collection rules, reconciling grants against provider records, and explicit legacy publication after content reconciliation.

## Production D1 paper activation

- Activated 60 audit-clean versions from the reconciled content snapshot in the isolated production Worker database. Authenticated Worker catalog verified 15 mocks (1 free) and 45 quizzes (all free), totaling 4,440 questions. The other 52 papers are drafts pending source review. This check did not independently validate official answer keys.
- D1 activation bookmark: `00000005-0000000e-00005139-6f1070851d2e0d393f77815ee2db0228`. Activation used version IDs and question counts and was replay-tested in local SQLite. No application source changes in this step. The prior live Google Sheets result-write cleanup is `cbeab23` on main.
- Worker smoke, parser, both AdsManagerX suites and Vite build passed. Student routes and payments were untouched. Continue with source-backed review of the 52 drafts and run full free mock and quiz attempts against the isolated Worker before any routing change.

## Remaining-paper source review

- Reviewed the 52 held papers and activated 25 unchanged versions after confirming their warnings came from valid options, repeated prompts with distinct choices, or numbered list markers. No answer keys or exam text were modified. Production bookmark: `00000006-00000012-00005139-8601675957272a9733162d1eb5623906`. The prior deployed code remains `cbeab23`.
- 27 drafts remain. Resume from `C:\Users\mdhab\AppData\Local\Temp\examenginex-prod-drafts-decision.json`, excluding the subsequently cleared `cpget-m.a.english` and `cpget-nutrition-n-dietetics-1`. Review image-only questions against their original Cloudinary stems and restore damaged answer options from the source paper and key before publication.
- Worker smoke, parser, AdsManagerX config and GPT tests, and Vite build passed. Student routes and payments were untouched.

## Image and option review

- Activated Environmental Science Part A after verifying its intentional True/False item. Activated ICET 2023 after visually checking all 14 flagged question stems in the existing Cloudinary images. No text or key edits. Production D1 bookmark `00000007-00000006-00005139-163ea020486dc82acc4914c97a9b374c`.
- Found working images for all 56 flagged ICET stems across 2022–2024. ICET 2022 draft remains held because question 135 asks for sec² with slope 5/12 and none of the stored options match 169/144. Other unresolved drafts include incomplete distractors and corrupted or ambiguous options. Resume from the previous decision JSON, additionally excluding ICET 2023 and Environmental Science Part A.
- Worker smoke, parser, both AdsManagerX tests and Vite build passed. No application code change. Latest verified main cleanup remains `cbeab23`.

## Owner-directed draft removal

- Removed the 25 remaining inactive legacy drafts from production ExamEngineX D1 at the owner's direction, including 25 version rows and 2,470 question rows. Preflight found no linked attempts or explanations. No new backup was created. Production bookmark `00000008-0000000b-00005139-222db3f050b4151b28ce9ca0a740cde9`.
- The previous 25-draft review backlog is closed. Do not reimport those drafts. The verified production code commit for the prior result logging cleanup remains `cbeab23`. Worker smoke, parser, both AdsManagerX tests, and Vite build passed. Continue with the full free mock and quiz attempt verification.

## Result explanation button diagnosis

- The live legacy results shell only toggles existing explanation text. Legacy results do not carry a completed Worker attempt ID. The production ExamEngineX Worker has only the gateway secret. Its Gemini key and model are configured on staging only. Vercel production lists EXAM_STAGING_URL and no student cutover or production gateway URL.
- Updated the local ExamResultsShell candidate so opening a question explanation directly requests generation for an owned D1 attempt when there is no saved explanation. Show All remains display-only. The production-safe candidate remains local under the student release guard. Last verified live result cleanup commit remains `cbeab23`.
- Worker smoke, on-demand, parser, both AdsManagerX tests, and build passed. Next configure GEMINI_API_KEY and GEMINI_MODEL on the production Worker from authorized values, verify an isolated completed D1 attempt through the queue, and release the student result screen after the route checks.

## Production Gemini activation

- Configured the production ExamEngineX Worker secrets directly from the authorized workbook credential and selected `gemini-3.5-flash-lite` after checking Google model metadata. No credentials entered Git.
- Verified one isolated production free quiz end to end. The pre-submission explanation request returned 409. After submitting, the request entered generating and then returned ready with a stored explanation. No bulk generation ran.
- Student UI code is still held by the route release guard. Latest verified main code remains `cbeab23`. Next finish the student regression and rollback checks before releasing the candidate result screen.

## Admin-only production release

- Main commit `3f887ff` introduces `EXAM_ADMIN_URL` for the authenticated Vercel admin gateway. Production points to the production ExamEngineX Worker. Admin labels and the test attempt storage key no longer refer to staging.
- The release excludes the student route changes. Existing public routes remain on their prior flow and payment changes remain deferred. The independent production Worker quiz test had already verified post-submit Gemini generation and storage.
- Worker smoke, on-demand, parser, AdsManagerX config and GPT tests, and the Vite build passed from the clean release checkout. Later student rollout still requires its own route checks.

## One-click admin results explanations

- Main commit `90566c4` makes the first Explanation click on a completed ExamEngineX admin test attempt request the saved explanation or queue a single Gemini generation. Follow-up polling reads status only. Legacy student result routes still use browser-only results, and student rollout remains disabled.
- Independently submitted a second production test attempt. The read and POST both returned the same existing ready explanation immediately, with no generation queued.
- Worker smoke, on-demand, parser, both AdsManagerX tests, and clean production build passed.

## User management upgrade

- Added local `/admin/users` with a paginated Firebase Auth directory, exact email/UID search, verification and sign-in status, and confirmed enable, disable and session-revocation actions. Uses the existing IndexX allowlisted admin authentication and serverless router. No payment, Firestore rules, or student route changes.
- Mocked handler checks covered authorization, pagination, exact lookup, administrator protection, disable/enable and session revocation. Worker smoke, parser, AdsManagerX tests and local build passed. This change has no verified production commit yet. Next verify with a real allowlisted admin and a disposable account in a test environment.

## Production user management and D1 activity

- Main commit `5753e1d` releases `/admin/users` and `/admin/user-activity`. Removed the application Sheets logger and added authenticated D1 logging through the existing Vercel function. The new D1 activity table begins empty. Signed-in route visits, detected search fields, successful D1 file saves/removals and file reads now have event hooks. Marks come from submitted ExamEngineX attempts rather than client-supplied analytics.
- Applied production migration `0007_user_activity.sql` and deployed the production Worker. D1 validation and isolation checks, smoke/on-demand/parser, both AdsManagerX suites, and a clean build passed. No old Sheets data was imported or deleted. Guest browsing is not recorded. Existing unrelated work was excluded from the release.
- Remaining: student cutover and production Firebase admin session verification. Legacy browser-only student results do not enter the new server-scored results log. Verify paid entitlement parity and rollback before changing those routes. For physical deletion of legacy logs, identify the exact source Sheets and obtain access to their rows.

## Fresh student cutover checkpoint

- Owner approved final student cutover and cancelled historical student migration. Main `bd83a87` removes the historical import CLI and Worker route. Production Worker `fd842637-abcf-45e6-af63-4e68480a5e5e` returns 404 for the retired endpoint. Production Vercel `EXAM_ENGINE_URL` is configured; the student gate remains disabled.
- Live comparison found 39 legacy mocks and 80 legacy quizzes, versus 23 D1 mocks and 64 D1 quizzes. The difference is 32 IDs, including 15 paid mocks. See `docs/examenginex/CUTOVER-GAPS.md`. Paid verification remains open. The present gateway denies paid starts, and the legacy purchase/profile records alone are not trusted proof of purchase.
- Production D1 free mock and quiz passed start, no answer leak, owned access, autosave, reload/resume with unchanged deadline, submit, repeat-submit grading and post-submit explanation access. Both temporary attempts were removed and the live D1 attempt count returned to zero. Smoke, on-demand, parser, AdsManagerX tests and build passed.
- Legacy Sheets backups and deletions remain pending access to the original examination result and marks sheets. The legacy practice sessions live in browser storage and cannot be centrally inventoried. Stage a no-new-starts maintenance window with the existing maximum paper duration before retiring old routes, then run a routing rollback drill. Next: reconcile the listed paper sources and independently verify paid purchase/subscription grants before switching routes.

## Exam Creator marked-PDF import

- Reproduced the live admin upload error on 68_QP_26.pdf. The tracked production source at origin/main 1ded176 fails Node syntax checking in the ExamEngineX admin gateway. The local gateway passes syntax checking and prefers EXAM_ADMIN_URL for admin requests.
- The admin uploader reads supported digital answer marks from the original bytes, attaches the checksum-bound manifest through the authenticated gateway, and recovers an existing failed job for explicit retry. The review draft prefills source-backed answers and marks, preserves final-key precedence, and leaves missing selections empty. Scanned or unsupported marks rely on extraction and manual review.
- Changed lib/examenginex-admin.js, examenginex/marked-pdf.js, examenginex/inspect-marked-pdf.js, examenginex/mockcreator.js, examenginex/answer-review.js and src/pages/admin/ExamEngineX.jsx. Local verification on bb9eca2 plus working changes covered both real CPGET PDFs, all 100 answers per paper, Worker smoke, parser, on-demand, both AdsManagerX suites, gateway syntax and the Vite build.
- Pending release and authenticated live verification. Apply the isolated admin changes on the current main base, release the ExamEngineX Worker and admin frontend/gateway, then reopen 68_QP_26.pdf in MockCreatorX and confirm 100 source marks and correctly prefilled choices. No new release commit exists for these changes.

## Exam Creator production release

- Main commit e272df0 deployed to Vercel production. The onlibry.in frontend serves the updated Exam Creator, and the unauthenticated admin API now returns JSON 401. Cloudflare ExamEngineX Worker version d92551c9-48a2-431b-a1c9-be7e209fe4c5 is active. No migrations or student routing changes were deployed.
- The isolated release checkout passed gateway syntax, Worker smoke, parser, on-demand, both AdsManagerX suites and the production build. The signed-in admin job lookup returned a normal “Job not found” for the 68_QP_26.pdf checksum on the production backend. To verify a fresh production import, refresh Exam Creator, select 68_QP_26.pdf, queue extraction and confirm the 100 source marks and prefilled choices before saving or publishing.

- Live import verified as a signed-in admin for 68_QP_26.pdf. Production job 2907051fe6e0522e099a51333777edfcf87b9213e75e5fb5a3ec09af20ec560e reached review, reported 100 marked PDF answers, and opened a 100-question editor with Q1 prefilled as option 2. Saved production draft 3cab2731bb6777e95b03bdea51d4bc678c0bd17a3cd597fdee711507350e97db. The question wording review and publication remain pending. The verified release is e272df0, with no additional code changes during the demo.

- Continued production review of 68_QP_26.pdf. Saved version 5dc6ff80eb5ee84ad6a8890bb5ac8a8de123942c3df82fb56ce6523a8df3472f contains CPGET / Mathematics metadata, required marking evidence as text, and source-reviewed questions 1–5 with corrected KaTeX rendering. Compared the saved draft answer sequence against all 100 PDF marks. Local scoring with those answers yielded 100/100. Worker smoke, parser, both AdsManagerX suites and build passed. No application code change since e272df0.
- Resume with question 6 on original PDF page 4 (question heading begins on page 3). Compare each image-based stem and four options, fix raw LaTeX delimiters, and record review before publication. Questions 6–100 remain pending. The required question review prevents publication and a student-page attempt for this paper until that review is complete.

- Live publication attempt for version 5dc6ff80eb5ee84ad6a8890bb5ac8a8de123942c3df82fb56ce6523a8df3472f was rejected by the existing per-question review gate. The draft remains unpublished. Complete source review of Q6–Q100, save the reviewed version, publish, and then start and submit an attempt from Mock Tests.

- Completed source comparison for all 100 questions of 68_QP_26.pdf and saved production draft 814a4509435cc03175220fd8206490929a6e66b13d2289d2d43b56355680516b with 96 approved questions and the original marked answer sequence intact. Restored missing Telugu option text, fixed formula delimiters and corrected source transcription in Q38 and Q95. No application code changed.
- Four original-paper issues are documented on the held questions. Q42 prints a limit of 1/2 yet marks 3/4 and offers no 1/2. Q74 assumes a cyclic central quotient of order 3 would come from a nonabelian group. Q80 offers both division ring and field for a commutative quotient. Q83 offers two equivalent subspace-union criteria. Resolve the marked questions using a corrected source or verified editorial decisions, then save, publish and submit a student attempt.

- Published corrected CPGET M.Sc. Mathematics Shift 2 mock, 100 questions, 90 minutes, +1/−0, free. The published production version is 18853196f6cd3aabad38e0061d21b651e954e7c6f35f49f8ad117b1408a014bd on release e272df0. Q42 option 2 is now 1/2. Q74 uses a realizable group of order 6 with trivial center and option 3 equal to 6. Q80 and Q83 have revised distractors to remove equivalent correct options. The four keyed option positions still match the PDF.
- Verified the published paper through live Mock Tests search, started a signed-in candidate attempt, answered Q1 correctly and Q2 incorrectly, and submitted. Result 99e260f3-ca25-4070-b55a-9641b1d1ae19 shows 1/100, 1 correct, 1 incorrect and 98 unanswered. No application files or routing changed.

## Automated PDF review

- PDF selection now queues extraction, followed by a separate Gemini source review. Review compares wording, languages, formulas and options, checks for wrong printed keys or competing valid options, and suggests editorial fixes for flagged source defects. Only inventory- and key-matched digital papers with supported marking rules qualify for automatic question approval. Source fixes are checked against the original option IDs and key. Missing answers can be stored in pending original PDF drafts and are rejected at publication.
- The Worker checkpoints both Gemini stages in private R2, retries transient failures without re-extracting, and keeps the extracted review draft when verification is unavailable. Older PDF jobs can be verified on demand. The admin polls automatically, resumes pending uploads after a same-tab refresh, saves a valid draft, and runs scoring and KaTeX checks. Flagged questions expose suggestions and original page/region previews while the original file is selected. Publication remains an explicit admin action, and source-region previews are restricted to the editor.
- Changed examenginex/mockcreator.js, pdf-review.js, pdf-review.test.js, scoring.js and worker.js, plus src/pages/admin/ExamEngineX.jsx and src/utils/examPdfDraft.js. The existing API dispatcher and D1 schema are reused. No application release commit was created. Production baseline remains e272df0.
- Verified locally with node examenginex/pdf-review.test.js, Worker smoke, parser, on-demand, both AdsManagerX suites and npm run build. The dedicated test mocks the Gemini API and exercises upload, preferred source key, a transient verification retry, persisted correction, unresolved answer, draft save, scoring preview and publication guard. Before a production release, port only these changes onto current main, run an authenticated staging PDF upload with the configured Gemini model and check the suggestions against the original. Reuse the published production paper only as a reference and leave its active version intact.

- Released automated PDF review on main commit d39f0ba. Staging Worker 0b65ad09-b90d-4b94-879b-6dff7b3aee59 verified the original 68_QP_26.pdf with real Gemini, marking 96 questions verified and flagging Q18, Q42, Q63 and Q96. It missed three previously identified semantic issues at Q74, Q80 and Q83, so AI review still needs editorial oversight. Production Worker ec171c45-0b73-4f70-8c5b-2ed142823544 and Vercel deployment dpl_F6uoK6ktaFNeiv8mcGHBFbTimEtG are live.
- Fresh signed-in production demo selected 78_QP_26.pdf in Exam Creator. The UI automatically extracted, read 100 marked answers, verified the source, ran scoring preview (100 all-correct, 0 blank), and saved M Sc Data Science 9th July 2026 Shift 3 draft 6693a7d0a1d5923c5dcabdde542a6c9d4554eb8447e3bfbecaef2826908b29e6. It reported 97 verified and three flags: Q4 and Q38 source visual checks, Q16 TeX delimiters. The demo draft remains unpublished. The isolated release checkout passed PDF automation, smoke, parser, on-demand, AdsManagerX suites and build. No student routing changed.

## Complete question-coverage checks

- Gemini now recovers missing printed question IDs and incomplete option lists from the original PDF using the checksum-bound source inventory. Source comparison retries if Gemini omits any row. A separate queue phase then solves all questions without sending the printed key or the first verifier’s verdicts. Batches checkpoint their valid results, retry only omitted or invalid rows, and compare independent answers against the authoritative key. Coverage counters distinguish source comparison from answer checking. Incomplete coverage cannot receive automatic approval.
- Changed examenginex/mockcreator.js, pdf-review.js, pdf-review.test.js and worker.js, and src/pages/admin/ExamEngineX.jsx. Existing published papers and student routing remain untouched. Local dedicated PDF test, smoke, parser, on-demand, both AdsManagerX suites and Vite build passed. The regression test verifies recovery of an omitted source question, targeted retry of a missed solver result and an independent answer disagreement.
- Staging Worker b12a1232-6f4b-427f-b207-18615fa72e3e processed the known 68_QP_26.pdf. Real Gemini compared 100/100 source rows and independently answered 100/100, with 73 approved and 27 flagged. Q42 was caught; Q74, Q80 and Q83 still were not flagged. Coverage is therefore complete for this source, while semantic accuracy is not guaranteed. No production release was made. Production remains on d39f0ba. Before releasing the five isolated changes from the existing release checkout, keep the explicit publish action and validate the semantic gate against additional known-defect fixtures.

## Worker queue PDF publication release

- Code release `cce6a47` on main. Production Worker `093a3dba-5911-4d24-9e53-b71fae12e7c1` enables `EXAM_AUTO_PUBLISH=true` and preserves the live free-access setting. Changes cover Exam Creator, its admin gateway and the Worker PDF review, source inventory, correction and queue publication modules. Production jobs endpoint and auto-publication setting passed read-only smoke checks.
- Staging Worker `5fab0683-a983-461c-ac32-7d48c35b8706` audited all 100 CPGET questions, independently approved the Q42, Q74, Q80 and Q83 corrections and held the full paper for remaining disagreements. The mixed-paper fixture and the verified wrong-key correction published from the queue. Missing options, an unresolved diagram, a scan and one fresh digital extraction remained held. Gemini visual flags can require editorial review even for a clean source.
- PDF workflow, smoke, parser, on-demand and both AdsManagerX tests passed, along with the isolated production build. Continue from Recent import jobs in Exam Creator. Open held papers to review the listed issues against the original. For an emergency Worker rollback use version `ec171c45-0b73-4f70-8c5b-2ed142823544`. No production fixture was uploaded for the release check.
- Vercel production deployment `dpl_J8DrMEo8avnFXhyJQwG2KV5zcENP` is Ready and serves onlibry.in. The live Exam Creator route returned 200 and unauthenticated admin access returned 401.

## Official evidence and disputed-question recovery

- Staging candidate `8a6620e` is deployed on Worker `ea021482-23d4-430f-aeb6-e891b46b98ab` with `EXAM_SOURCE_RECOVERY=true`. Production release remains `cce6a47`. The changes are isolated to Exam Creator, its Worker publication entry point, PDF review and new official evidence code and tests.
- The first supported authority lookup is NTA CUET UG 2025. It follows the issuing authority's final-key and archived bulletin links, requires two matching document readings and complete official question IDs, rejects dropped or multi-answer keys for automatic publication, and keeps ambiguous marking policies held. A real read-only check retrieved both NTA PDFs. The bulletin specifies 50 compulsory questions per test and the prior production demo extracted 85.
- Duplicate choices trigger a targeted original-PDF reread followed by fresh source review. Disputed items receive two separate blind Gemini rounds. Agreement with the authoritative key can clear solver conflicts before another whole-paper final audit. The local queue regression exercised duplicate repair, both blinded rounds and automatic publication. Official evidence, PDF flow, smoke, parser, on-demand, both AdsManagerX suites and clean release build passed.
- Continue by checking staging CUET job `1e821a933518428fd6fcaeb8dc746a6d8779e51ddf359e17a74e62d41767eb8c`. Verify the official sources and hold reason. Before production enablement, test a complete single-shift CUET paper with native NTA IDs through official-key matching and final publication. Add authority adapters and supported scoring rules for other exams as their sources are identified.

- Final staging candidate `e303917`, Worker `88a8c7bc-adc3-4b50-856e-c8b4ee88562c`. Signed uploads now preserve a CUET 2025 lookup hint when extraction omits the exam title. Direct Worker-to-NTA lookup failed in staging, so the published NTA PDFs were retrieved, SHA-256 checked, and cached privately under `official-source/cuet-ug-2025/` in staging R2. The Worker validates cache hashes before use.
- Same CUET demo job completed on the final candidate. Both official links and the 50-question, 60-minute, +5/-1 pattern appeared in the response. Staging extraction returned one usable question, whereas the earlier production extraction returned 85. The new run audited the one available row and correctly held the paper for incomplete extraction and a 50-versus-1 mismatch. Before production rollout, fix full-paper extraction coverage for this input and verify a complete 50-question set with official native IDs, a single-key match and an explicit scoring policy through auto-publication. Final isolated suites and build passed.
- Verified GitHub main at `8c5250d` after pushing the scoped ExamEngineX candidate. Required suites and isolated build passed. Production Worker recovery enablement is still pending a complete official-key match and publish verification.

## Trusted exam import and exam-centric editor

- Verified code `66d8820` on `codex/examenginex-trusted-import`, rebased onto SubscriptionX/LoggerX main `7fb0d4e`. Staging ExamEngineX Worker `8a4f45b2-c9cc-40cf-9015-cfa1f95260ef`; staging archive migration `0008_exam_archives.sql` applied with bookmark `00000023-00000006-00005139-72e066acdb69c8be2d9c3cff536b9b81`. Production Worker, database and shared frontend were left at their current deployments.
- Changed only ExamEngineX Worker, scoring, PDF and explanation modules, its authorized Vercel gateway, parser, admin page, archive migration and tests. Trusted sheets and structured files use exam-level structural publication with no Gemini. Google import reads `config` and `exam data`, preserves supported text and references, and uses the existing image-host restrictions. Numeric Instructions is retained as text as in existing display behavior. Price is separate from access.
- Tests passed for exact-format Sheets fixtures, section zero/inheritance and decimal marks, PDF checkpoint and targeted rechecks, ExamEngineX smoke/parser/on-demand, both AdsManagerX suites, SubscriptionX and the reconciled production build. Local desktop and 390 px mobile fixture completed import, preview and publish. Live staging mock and quiz fixtures, mock autosave/resume and original versus updated version scoring passed. Live staging PDF job `15346261643a74dfebabdcd487c03b9a59f9aa98f429bb2b495d6b43eb7f50b8` auto-published. Staging fixtures were archived after verification.
- Pending before production: verify a real Onlibry Google Sheet using the intended public or private sharing mode in the deployed admin, then run a production sign-in/catalog/attempt smoke pass. Private Sheets access requires an authorized server credential; grid parsing was verified with a mocked Sheets response. Existing exam type remains part of its catalog identity. To change type, create a copy and configure its type before the first save. Embedded assets with no accessible URL require replacement in the editor.
- Release order after verification: apply archive migration 0008 to the production ExamEngineX D1 database, deploy the production Worker with its current access flags, then release the shared Vercel gateway and frontend from the reconciled branch. Keep the consumer and existing student routing configuration in place.
