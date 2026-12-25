# ExamEngineX progress

## 25 December 2026 — ExamBulkX V1.0

Added independent bulk metadata management (`examenginex/migrations/0011_exambulkx.sql`, `examenginex/bulk.js`, `examenginex/worker.js`, `lib/examenginex-admin.js`, `src/pages/admin/ExamBulkX.jsx`, `docs/exambulkx/ExamBulkX-Code.gs`). Supports all exam metadata fields, 14 bulk operations, formula-injection protection, canonical taxonomy normalization, stale version conflict detection, idempotent batched execution with resume, metadata backup/rollback, `/catalog` visibility filtering, and full preservation of questions, options, answers, KaTeX, SVG, passages, and attempts. Verified with `node examenginex/bulk.test.js` and `node examenginex/smoke.test.js`.

## 23 December 2026 — Live paid mock plan expiry

On deployed main commit `43a64e9`, a disposable signed-in plan holder started **ICET - 2023** with 200 questions. After the plan expired, a fresh start for the same paid mock returned 403 and created no attempt, even though the child grant had a later expiry. The active test attempt was removed without submission. No student route or release configuration changed.

The live renewal follow-up confirmed that the same paid mock returned 403 before renewal and started with all 200 questions after a hidden ₹0 test order activated a fresh term. The new test attempt was removed without submission.

## 23 December 2026 — Full ExamEngineX JSON file picker

**Create New Exam → Import Exam JSON** parses the file locally and fills the editor with the supplied metadata, section and question marking, options, keys, passages and explanations. The import creates a fresh exam identity and retains review statuses. **Save Draft** persists the edited paper. Existing student routes and explanation generation are outside the import path.

Verified on baseline `d64ccec` with the supplied UGC NET Management file, which contains 150 questions, two sections, 180 minutes and a 300-mark maximum. Chromium opened the editor from the file picker, and the isolated Worker saved and reopened the matching question payload. Released to Cloudflare production and GitHub main at `a396de1`. The live admin reopened the saved UGC NET Management draft with all 150 questions after a page reload. See [the handover](../../HANDOVER.md) for the deployed version and review steps.

## Guest book, PDF, mock and quiz access

The attempt insert atomically enforces one guest attempt per effective exam kind. Existing attempt IDs still resume. The smoke suite covers concurrent starts, mock and quiz independence and a signed-in attempt. The gateway uses a first-party cookie to retain the existing guest owner.

## Books catalog links (13 December 2026)

BookAdminX selects published mocks and quizzes from the existing exam catalog. SmartReaderX links to existing student URLs by catalog slug. Chromium verified a fixture link. Verify against real published records during Books staging acceptance.

## Admin recovery and checkout activation (12 December 2026)

Exam SVG previews accept a valid viewBox or positive numeric width and height. KaTeX continues to render alongside SVG shapes. The student cutover and protected route settings retain their existing configuration.


## Authoritative exam pricing marks (12 December 2026, local)

The legacy D1 fallback used by `/mock-tests` and `/quizzes` invented a price when a row had none (`price || 49` / `|| 29`) and treated only `is_free === 1` as free, so a free exam could display and charge a fee. `lib/content-price.js` now exposes `examFreeMark`, `examSalePrice` and `examPriceLabel`: ExamEngineX's explicit `free` boolean and the legacy `is_free`/`isFree` 1/0 marks are normalized, contradictory or missing marks resolve to "Administrator review", and no fee is ever synthesized. `src/services/mockTestService.js` and `src/services/quizService.js` use the helpers for `isFree`, `price` and `displayPrice`. SubscriptionX resolves `isFreeResource` for mock/quiz from the published ExamEngineX `/access/paper` record (60s cache) before falling back to its cached `sub_content_prices.free_mark`, and `verifyExamEntitlement` forwards the published `free` flag instead of hardcoding `false`.

Verification: `node --test lib/exam-pricing.test.mjs` (new), `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`, `node subscriptionx/test.js`, `npm run build`.

## Gateway credential rotation (10 December 2026)

`EXAM_GATEWAY_SECRET` was rotated in place. The Worker accepts the previous value and the deployed `EXAM_GATEWAY_SECRET_NEXT` overlap binding, and a foreign value is rejected before any D1 access. Source-upload grants, guest tokens, the separate SubscriptionX internal key and the student cutover guard are unchanged. The caller `onlibry-web` now holds the new value; the old value was not retired. See the [rotation plan](../CLOUDFLARE_MIGRATION.md#gateway-credential-recovery-and-rotation-plan).

## Legacy activity history (9 December 2026)

The User Activities screen can load the existing legacy visit, search and file-read records through the authorized admin gateway. Both deletion modes constrain the legacy scope to activity rows. The dated filter and bulk snapshot preserve newer rows. The source table contained 143 historical rows before release. Exam attempts and saved-item activity continue to use their existing routes and storage. Run `node subscriptionx/user-activity.test.mjs` and `node examenginex/smoke.test.js`.

The staging and verification Workers, the `examenginex-staging` D1, its R2 bucket and its queues were retired on 9 December 2026. Production now runs only the `examenginex` Worker, D1 and R2 through `examenginex/wrangler.production.toml`. Local fixtures replace the former staging dependencies. Keep the production student cutover unset until reconciliation.

Migrations 0009 and 0010 are live. Migration 0010 supports permanent removal of eligible mock and quiz drafts through the authenticated admin gateway. It protects publications, attempts, active explanation work and attached source assets, and stores only an identifier to block draft recreation. Worker version `a6c7b2a9-292b-43e1-abd5-2dad0b0db9ef`. Keep the production student cutover unset.

ExamEngineX Worker `9421ac71-10f6-4242-953a-9534db451523` includes the legacy activity admin endpoints. Vercel is blocked by the team's fair-use limit. Production student cutover settings and routes were preserved.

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

## Fresh student cutover checkpoint

- Owner approved final student cutover and cancelled historical student migration. Main `bd83a87` removes the historical import CLI and Worker route. Production Worker `fd842637-abcf-45e6-af63-4e68480a5e5e` returns 404 for the retired endpoint. Production Vercel `EXAM_ENGINE_URL` is configured; the student gate remains disabled.
- Live comparison found 39 legacy mocks and 80 legacy quizzes, versus 23 D1 mocks and 64 D1 quizzes. The difference is 32 IDs, including 15 paid mocks. See `docs/examenginex/CUTOVER-GAPS.md`. Paid verification remains open. The present gateway denies paid starts, and the legacy purchase/profile records alone are not trusted proof of purchase.
- Production D1 free mock and quiz passed start, no answer leak, owned access, autosave, reload/resume with unchanged deadline, submit, repeat-submit grading and post-submit explanation access. Both temporary attempts were removed and the live D1 attempt count returned to zero. Smoke, on-demand, parser, AdsManagerX tests and build passed.
- Legacy Sheets backups and deletions remain pending access to the original examination result and marks sheets. The legacy practice sessions live in browser storage and cannot be centrally inventoried. Stage a no-new-starts maintenance window with the existing maximum paper duration before retiring old routes, then run a routing rollback drill. Next: reconcile the listed paper sources and independently verify paid purchase/subscription grants before switching routes.

## Approved paper retirement and paid access

- Owner permanently retired all 32 IDs in CUTOVER-GAPS.md. Production retirement commit `e97a03f` excludes them from listings, new purchases and migrations. The legacy D1 catalog has 23 active mocks and 64 active quizzes, matching ExamEngineX exactly after excluding stale legacy cache entries. Four D1 triggers prevent reactivation by sync. Unexpired existing browser attempts can still resume through the legacy player. No paper source recovery is required.
- Legacy D1 showed 14 purchase records across 13 accounts for retired paid mocks. All 44 purchase rows remained intact. Customer reconciliation is in the private local `onlibry-retired-exam-purchases-private.json` file outside Git. These records need provider confirmation and an owner decision on refunds or replacement access.
- The new student gateway can verify captured exam item purchases against Razorpay order notes, matching UID, exact item, amount, status and no refunds. Tests used fixtures; legacy mirrors and subscriptions are not yet reconciled, and no real paid student access was certified. Public student routes were preserved pending paid parity and a full route rollback drill. Historical results and missing retired papers are no longer launch blockers.


## Trusted exam import and exam-centric editor

- Verified code `66d8820` on `codex/examenginex-trusted-import`, rebased onto SubscriptionX/LoggerX main `7fb0d4e`. Staging ExamEngineX Worker `8a4f45b2-c9cc-40cf-9015-cfa1f95260ef`; staging archive migration `0008_exam_archives.sql` applied with bookmark `00000023-00000006-00005139-72e066acdb69c8be2d9c3cff536b9b81`. Production Worker, database and shared frontend were left at their current deployments.
- Changed only ExamEngineX Worker, scoring, PDF and explanation modules, its authorized Vercel gateway, parser, admin page, archive migration and tests. Trusted sheets and structured files use exam-level structural publication with no Gemini. Google import reads `config` and `exam data`, preserves supported text and references, and uses the existing image-host restrictions. Numeric Instructions is retained as text as in existing display behavior. Price is separate from access.
- Tests passed for exact-format Sheets fixtures, section zero/inheritance and decimal marks, PDF checkpoint and targeted rechecks, ExamEngineX smoke/parser/on-demand, both AdsManagerX suites, SubscriptionX and the reconciled production build. Local desktop and 390 px mobile fixture completed import, preview and publish. Live staging mock and quiz fixtures, mock autosave/resume and original versus updated version scoring passed. Live staging PDF job `15346261643a74dfebabdcd487c03b9a59f9aa98f429bb2b495d6b43eb7f50b8` auto-published. Staging fixtures were archived after verification.
- Pending before production: verify a real Onlibry Google Sheet using the intended public or private sharing mode in the deployed admin, then run a production sign-in/catalog/attempt smoke pass. Private Sheets access requires an authorized server credential; grid parsing was verified with a mocked Sheets response. Existing exam type remains part of its catalog identity. To change type, create a copy and configure its type before the first save. Embedded assets with no accessible URL require replacement in the editor.
- Release order after verification: apply archive migration 0008 to the production ExamEngineX D1 database, deploy the production Worker with its current access flags, then release the shared Vercel gateway and frontend from the reconciled branch. Keep the consumer and existing student routing configuration in place.

## Website simplification checkpoint

- Based on verified production main `3c6220a`. ExamEngineX now supports confirmed bulk approval with structural validation and persists approval to a draft, supports section titles and order, uses display names in the student player and server result titles in results, and scopes math overflow to formulas. The LoggerX event feed has dedicated UID, name and email columns.
- The existing sitemap function now serves a sitemap index and pages, blog, Current Affairs and image feeds using existing published content endpoints. TemplateStudioX can bind published blog and PIB images and preserve fit, opacity and corner radius. ApprovalX persists carousel removal, ordering and URL replacement, with one undo and approval invalidation before scheduling. Existing media is retained for undo.
- Verified trusted import/bulk structural approval, PDF review, exam smoke/parser/on-demand, both AdsManagerX suites, SubscriptionX, sitemap output and image rendering smoke, and production build. No production migration or deployment was made for this partial upgrade.
- Continue with end-to-end ExamEngineX pricing and versioned entitlement integration. Production has an explicit free-access override, student catalog mapping hardcodes Free, and the existing payment price lookup is still wired to the legacy catalog. Preserve existing purchases before switching price authority or removing old plans. Then complete the PDF admin workflow, remaining account and commerce interfaces, visual plan/package AI, carousel upload/single-slide regeneration and production persistence checks, category/file/exam SEO pages, and corroborate exact legacy logger sheet IDs so backup and removal cannot touch unrelated records.
- Before release, confirm the previous Worker/Vercel deployments and D1 bookmarks, verify paid purchase and access in a controlled test, verify signed-in admin and student UI, and confirm all pending scope is complete.

## Exam analytics and paid access verification

- ExamEngineX now supplies the admin dashboard with starts, completions, unique students and normalized scores from stored attempts by exam type.
- Paid exam starts consult verified SubscriptionX entitlements and existing Razorpay grants. SubscriptionX combines valid access flags across grants and checks the authenticated user ID.
- ExamEngineX smoke and parser, SubscriptionX unit tests, AdsManagerX config and GPT service tests, and the production build passed locally.
- Changes are in the exam and subscription workers, their gateway handlers, and the admin subscription dashboard. No database migration is required for this change.
- Before release, reconcile with current main and verify a signed-in paid attempt, a previously purchased exam after a type edit, and existing subscription access. Sitewide entitlement enforcement, remaining analytics coverage, and production deployment are still pending.

Paid exam order pricing now reads the active published ExamEngineX version server-side and honors the production free-access override. Historical mocktest payment grants map to the ExamEngineX mock identity. Local build and exam, subscription, payment and AdsManagerX checks passed. GitHub main was fetched and had no commits missing from the candidate branch. Live checkout, student cutover and remaining system acceptance checks are pending. No migrations were applied.

Current handover and exact continuation: [root handover](../../HANDOVER.md) and [mandatory acceptance](../subscriptionx/RELEASE_ACCEPTANCE.md). No ExamEngineX Worker or student routing change was made in the handover.

### Protected paid-content delivery — 7 December 2026 IST

- Upgrade commit `94899c6` is pushed to `codex/onlibry-system-upgrade`. Protected preview `dpl_AU4aVBBoxjqD7sWka1YZiKGX1GHj` at `onlibry-react-5s8822j15-onlibrys-projects.vercel.app` is Ready. Firebase authorized this exact hostname after owner approval and retained every existing domain.
- Separate verification ExamEngineX and PDF Workers are deployed. ExamEngineX uses staging D1/R2 and has an original paid mock and paid quiz fixture. The PDF Worker uses the existing catalog and bucket, disables file-admin routes and folder scopes, and rejects raw, unsigned read and unsigned download requests for a known premium PDF with HTTP 403. Production exam and file Worker deployments were not changed.
- The deployed Vercel preview catalog listed both fixtures as paid. Signed-out starts returned Paper access required and zero questions. Signed-out premium PDF view and download requests returned Sign in required and no delivery URL.
- Fresh commerce Worker `5fed8b8a-f31d-42df-87e3-07a0470f6848` still restricts `plan_6bb749b1094d` to the designated account, pauses public checkout and records matched captured webhooks. In live controlled checks with a generated identifier that has no Firebase account, scoped grants allowed only the selected mock, quiz and read-only PDF, denied unrelated content and downloads, respected expiry, and returned a timed ad-free decision. All fixture entitlements were revoked and access removal was rechecked.
- Local PDF, SubscriptionX, ExamEngineX and AdsManagerX suites and the build passed. The new preview build includes the storefront exclusion display.
- Next: sign into the new protected preview and test positive authenticated delivery with scoped temporary access, then remove that access before the owner purchases the exact hidden ₹1 plan. Verify PDF byte ranges and download denial, both paid players, and AdsManagerX behavior. Then reconcile real Razorpay capture and webhook evidence with D1 activation. No payment or refund was initiated.

### Signed-in temporary-grant acceptance — 7 December 2026 IST

- In protected preview `dpl_AU4aVBBoxjqD7sWka1YZiKGX1GHj`, the designated account opened and submitted the paid verification mock and quiz with short-lived, individually scoped grants. Each results screen reported one correct answer. The granted premium PDF rendered in the page reader with no download control. Its unsigned direct Worker download returned 403. An unrelated premium PDF remained locked.
- Revoked all four temporary grants. The same signed-in browser then saw Paper access required for both new exam starts and Premium Content for the previously readable PDF. Isolated D1 reported zero active admin grants and zero payment orders. The ad-free server decision returned false after revocation.
- AdsManagerX served no ads during the grant. The deployed global AdsManagerX setting is disabled, so the browser run could not establish an enabled-ad baseline. The AdsManagerX eligibility tests passed and the fresh Worker verified the scoped ad-free decision and its removal.
- Found a catalog presentation issue: the player accepted the server grant but the catalog card showed Unlock / Pro. RenderX also used the production HTML template for protected preview catalog routes. Upgrade commit `f2f6299` corrects both issues and was pushed to the protected preview branch only. ExamEngineX smoke, AdsManagerX configuration test and production build passed.
- Next: verify the newer preview asset routing. Use the original signed-in protected storefront for the owner-led payment if the newer preview is still waiting for Firebase sign-in. After the owner pays, confirm real Razorpay capture, signed webhook audit, D1 fulfillment and purchased benefits independently of any admin grant. Public checkout remains paused.

## Production deployment — 7 December 2026 IST

- `origin/main` at `71cdc70` is the deployed application source. Vercel production `dpl_KvsQS5aid7FUJMvN5b1oJhZeLGWY` is Ready on `https://onlibry.in`.
- Applied production D1 migration `0008_exam_archives.sql` (additive `CREATE TABLE IF NOT EXISTS` with a foreign key to `exam_papers`) and deployed the production Worker `examenginex` as version `72b2c457-d8e2-4d61-a180-a70c3bfa2346`, with D1 `examenginex`, R2 `examenginex`, queue `examenginex-prod` and `EXAM_FREE_ACCESS=true`.
- The previously deployed Worker already queried `exam_archives` (publish eligibility and paper listing) before the table existed; the migration removes that failure. `wrangler d1 migrations list` now reports no pending ExamEngineX migrations.
- Read-only smoke: `GET https://onlibry.in/api/exam-engine?action=catalog&kind=mock` returned 200 with published items; the Worker root and admin routes still return 401 without the gateway secret.
- Student mock and quiz routes now serve the ExamEngineX catalog and attempt engine in production (deployed in `71cdc70`, re-verified on `6a7e00e`). The stale "legacy flow" note is superseded by the browser verification below. `EXAM_STUDENT_CUTOVER` is an admin-URL selector only; student traffic does not read it.
- Rollback: `npx wrangler@4 rollback 5cc7ec06-98e2-4549-bd39-c89e5dafdfe7 --config examenginex/wrangler.production.toml` (prior observed version; it predates today's source). Do not roll D1 contents back over real records.

## Student cutover verification - 7 December 2026 IST

- Production `https://onlibry.in/mock-tests` listed 25 free mocks from
  `/api/exam-engine?action=catalog&kind=mock`; `/quizzes` listed 64 free
  quizzes. None of the 32 retired IDs appeared.
- Real browser guest run: started `CPGET - Archeology` (100 questions, 90
  minutes), selected option A, submitted, and the results page rendered
  `1.00 Score / 100` with 1 correct, 0 incorrect, 99 unanswered, section marks
  and the review tabs. Attempt id `2751633f-8764-4d34-8397-cb15c1698760` was
  removed from production D1 afterwards (`remaining = 0`).
- Real browser guest run: started `CPGET - BioChemistry - topics1 - 5`
  (60 questions, 30 minutes), selected option A, submitted, and the results page
  rendered `1.00 Score / 60` with 1 correct, 59 unanswered. Attempt id
  `1b9d9422-8830-4b81-82ce-30e8a2e7fed5` was removed from production D1
  afterwards (`remaining = 0`).
- API-level autosave and resume were re-verified before the browser runs:
  save advanced the revision, `GET attempt` returned the saved answer and the
  identical deadline, and D1 stored the server-scored result. No correct
  answers were exposed before submission.
- Home, `/mock-tests` and `/quizzes` produced no browser console errors and no
  network responses >= 400.

## Price-authoritative student access - 7 December 2026 IST

### Root cause

- Production D1 already held the correct prices: `ICET - 2022` (paper `b1`)
  price `0`, `ICET - 2023` price `3`, `ICET - 2024` price `3`.
- The production Worker env `EXAM_FREE_ACCESS=true` forced every `/catalog`,
  `/access/paper` and admin listing response to `free: true` and passed
  `freeAccess=true` to `/attempts`, bypassing paid start enforcement. This was
  the primary mismatch.
- `ICET - 2024` also carried a stale `exam_papers.free=1` and
  `scheme.examination.free=1`, so removing the global override alone would not
  have made it paid.
- `ICET - 2022` had `free=0` with price `0`; removing the override alone would
  have shown `Paid` because the code treated the legacy flag as authoritative.

### Fix

- `examenginex/worker.js`: added `freePrice()` and made the published
  `metadata.price` authoritative for catalog items, `/access/paper`, paid start
  enforcement, attempt/resume payloads, the admin bank and the admin draft
  loader. A missing or non-positive price is free; any positive price is paid.
  The legacy `free` flag no longer opens a priced paper.
- `examenginex/wrangler.production.toml`: set `EXAM_FREE_ACCESS = "false"`.
  The emergency override remains supported when explicitly enabled.
- `examenginex/smoke.test.js`: added price-authority regressions covering a
  stale free flag with price 250 (paid, guest 403, entitled 200), price `0`
  with a paid flag (free, guest 200), and a legacy paper with no price (free,
  guest 200).
- No exam price, question, subscription, purchase, entitlement, payment
  gateway or unrelated module was changed.

### Verification

- Production Worker deployed as version `6075f0fb-ed13-4494-a97a-fb621b9f89c5`.
- `/api/exam-engine?action=catalog&kind=mock`: 26 mocks, 24 free, 2 paid.
  `ICET - 2022` free/₹0, `ICET - 2023` paid/₹3, `ICET - 2024` paid/₹3.
- `/quizzes`: 64 quizzes, 64 free.
- Live `/mock-tests` cards: ICET-2022 `Free / Start Test`; ICET-2023 and
  ICET-2024 `₹3 / Unlock / Pro`; Free filter `24`; dashboard `26 TOTAL /
  2 CATEGORIES / 24 UNLOCKED`. `/quizzes`: `64 TOTAL / 64 UNLOCKED`.
- Live access: guest `ICET - 2022` start returned 200 with 200 questions;
  guest and signed-in non-entitled starts for `ICET - 2023` and `ICET - 2024`
  returned 403 `Paper access required`; the paid page renders that message.
  The two temporary free test attempts were deleted from production D1.
- No active SubscriptionX entitlements or payment grants exist in production,
  so a real entitled production start could not be exercised without creating
  an entitlement. The entitled branch was verified by
  `examenginex/smoke.test.js` with a valid `X-Exam-Entitled-Version`, which
  returned 200, while a mismatched entitlement version returned 403.
- `node examenginex/smoke.test.js`, `parser.test.js`, `ondemand.test.js`,
  `quality-audit.test.js`, `lib/payment-rules.test.mjs`, both AdsManagerX
  suites and `npm run build` passed.



## Shared explanation allowance and detailed review
- The authenticated gateway checks submitted-attempt ownership and enforces SubscriptionX reservations even when a stored explanation is ready. Previously unlocked questions can be reopened without another reservation.
- Needs-review responses send verified exam and question metadata to the existing admin inbox. Submitted results include protected question and option diagrams.
- Run the smoke, on-demand and parser suites. Live acceptance uses an existing owned submission and preserves the current student route configuration.
- Release `4ac34ad` passed the smoke, on-demand, parser and mixed cached/generated gateway checks. The existing production quiz rendered the detailed question review and answer labels.


## Admin User Activity identity columns
The existing admin-only ExamEngineX gateway resolves hashed owners against Firebase Auth for all activity filters and falls back to the Firestore profile display name. Historical records resolve if the Firebase account still exists. Guests are labeled Guest. The admin table shows separate User ID and Name columns.
Changes are limited to the admin gateway and UserActivity table. No migration or Worker deployment is required. Verify on /admin/user-activity using the Page visits, Searches, Saved files, Unsaved files, File reads and Exam results filters and an existing Firebase UID filter.

Verified release `6d30529` on the production Vercel deployment `dpl_7PAsSEjWYpBAGkHZZL93EsYGEtnw`. Both columns rendered live on populated activity views, including exam results and a guest row. The existing UID filter returned only matching rows. Saved and Unsaved files were empty in production and their identity mapping passed the gateway test.


## Admin User Activity table layout
UserActivity uses fixed proportional column widths across the activity filters with wrapped text and horizontal scrolling within the table at narrow viewport sizes. The header remains visible while loading and on empty filters. The gateway and Worker are unaffected. Verify on /admin/user-activity by switching between Page visits, Exam results and an empty filter at desktop and mobile widths.


## FileCollectionsX recovery (9 December 2026)

Production ExamEngineX mock catalog returned 27 and legacy D1 returned 23. Candidate list error/retry states and independent cache expiry were verified in a local build and held under the student release guard. Reconcile records and verify authenticated/guest attempts and rollback before releasing candidate changes.


## Production follow-through (9 December 2026)

The production gateway 503 was fixed by removing the undefined endpoint-check reference in f707f4e. Reconciliation verified 27 mocks, 64 quizzes, zero missing legacy records and zero retired papers. The release adds explicit catalog retry and independent per-kind cache expiry on the existing student pages. Locally, a paid owner can start and resume a fixture, while guests and other signed-in identities are rejected. On desktop and mobile, recovery preserves saved answers and deadline across a Worker rollback and restores the candidate before submission. No live student attempts were created for these checks.

## Cloudflare student cutover restore (11 December 2026)

After the apex moved to the `onlibry-web` Worker, `/api/exam-engine` returned `503 ExamEngineX student cutover is disabled`, so the catalog listed papers but no attempt could start. The Worker config was missing `EXAM_STUDENT_CUTOVER`; it is now `true` in `wrangler.jsonc` (Vercel already passed it, and this document records ExamEngineX as the production student engine). Public checkout stays paused.

Live anonymous verification on production: `/mock-tests` returned 27 items with 6 free, `/quizzes` 64; `CPGET|Economics|1` started at 100 questions with the 90-minute timer, accepted answers and submitted to `/mock-test-results` with correct scoring; `CPGET|BioChemistry|topics1|5` started at 60 questions and submitted to `/quiz-results`. The two disposable `exam_attempts` rows were deleted afterwards. Explanation access still requires a Firebase-owned attempt plus `X-Explanation-Attempt` (anonymous attempts get 403), and "Show All Explanations" expands only — no bulk generation was triggered.

Deployment: `onlibry-web` version `c61e509c-a83c-464e-946d-a9e579de4a62`; rollback `a21f81eb-faf1-442f-9d32-4d3bc105ed65`. Remaining gates: signed-in admin module acceptance, fresh Google sign-in, entitlement/payment acceptance, and founder confirmation of the cutover variable. The catalog SEO render path also switched to a single `limit=1000` read plus a 30 s isolate memo, cutting ~2,000 rows read per cold catalog build; see `HANDOVER.md` for the D1 baseline.
