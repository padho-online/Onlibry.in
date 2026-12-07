# TASKS.md — Onlibry.in Active Task Tracker

## Completed (Session 2026-12-06, OpenCode continuation)

### Homepage slider templates, admin light theme, dropped legacy papers (2026-12-06)
- [x] Added 6 simple banner templates to Home Editor → Slider Cards (Emerald, Sunset, Ocean, Violet, Rose, Midnight). Choosing one stores `template:<key>` in the existing `image_url` column — no DB migration, no image upload needed. Live gradient preview + active ring; admins can still paste an image URL or remove the template.
- [x] `NotificationSlider.jsx` renders templates and now uses a strong fallback gradient + dark overlay, so white slide text stays readable even when an image is missing/broken. Dots/arrows changed to white for contrast (`src/utils/bannerTemplates.js` + passing `bannerTemplates.test.mjs`).
- [x] Fixed admin coloring at the root: Tailwind v4's default `dark:` variant follows the OS setting, but admin pages only had `dark:` backgrounds (no matching text), so dark-mode devices showed dark cards/rows with dark text. `src/index.css` now binds `dark:` to an explicit `.dark` class and `ThemeContext` no longer adds it; the app is consistently the readable light theme (fixes the FileUploadManager and FilesManager screenshots).
- [x] Real PDF acceptance on `68_QP_26.pdf` (46 pages, CPGET Mathematics): detection improved to recognise "Common Post Graduate Entrance Tests", bare `Duration : 90`, and `Correct Marks : 1 / Wrong Marks : 0`. It now auto-fills Mock, CPGET, Mathematics, 90 min, +1 / -0 locally.
- [x] Founder decision: the 6 missing legacy sheets are permanently dropped (not required); cutover no longer lists them as blockers.
- [x] All required tests + `npm run build` pass; ESLint clean on changed files.

### Mock test & quiz timer fix
- [x] Added `src/utils/examTimer.js` + `src/utils/examTimer.test.mjs` (passing): deadline-based remaining time, elapsed time and formatting.
- [x] `ExamPage.jsx` / `QuizExamPage.jsx` now use a fixed wall-clock deadline, recalculate on `visibilitychange`, keep the original start time on resume, and reload no longer resets/extends the timer.
- [x] Auto-submit is a guarded effect at zero; manual submit stops the timer. `timeTaken` is derived from elapsed paper time.
- [x] Removed dead code (duplicate `formatTime`, unused imports/variables/helpers).
- [x] Production verified (commit `233d1bb`): timer ticks, reload continues instead of resetting; quiz timer ticks too.

### Admin importer, audit UI cleanup and dark-surface readability (2026-12-06)
- [x] Removed the "Quality Audit" button/panel and the audit findings text from `src/pages/admin/ExamEngineX.jsx` on founder request. The CLI (`node examenginex\quality-audit.js`) and the Worker `GET /admin/audit` endpoint are unchanged (no UI entry point).
- [x] PDF/import metadata now auto-fills from the selected file: new pure `src/utils/examMetaDetect.js` (+ `src/utils/examMetaDetect.test.mjs`, passing) detects Type, Category, Sub-Category, Duration, +Marks/-Neg and Free Paper from the file name and (for PDFs) the first two pages read locally with `pdfjs-dist` — no AI cost. All fields remain editable; Gemini draft metadata is applied again when an extraction job is opened.
- [x] Fixed the real dark-surface readability bug: `src/index.css` had an unlayered global `* { color: black }` (plus duplicated `@import`, duplicate `:root`/`.dark`, `input{background:white}`, `.text-center{background:white}`, `.py-16` and a `main{background:#fff}` override). These beat Tailwind text colors, so white text on the green hero, Start buttons, timer, `Q1` badge and the Q1/Q2 palette rendered black and disappeared. CSS is rewritten cleanly; `text-white`/dark variants now apply. `MainLayout` marks exam/catalog routes with `is-exam-area` for the dark gutter.
- [x] Added dark-mode variants to the mock/quiz catalog and exam player surfaces (cards, header, options, palette, submit modal) so devices with `prefers-color-scheme: dark` get readable light-on-dark text.
- [x] Verified locally on `vite` (port 5199): `Start Test` = white on green, `Q1` badge = white on slate, palette `1` = white on blue, timer = white; timer keeps ticking. All required tests + `npm run build` pass.

### Payment & entitlement security (Priority 3)
- [x] Added `lib/payment-rules.js` (pure rules + `lib/payment-rules.test.mjs`) and `lib/payment-core.js` (`POST /api/payments`, routed via `api/indexx.js?engine=payments` with a `vercel.json` rewrite; Vercel function count stays 12).
- [x] Server resolves prices itself (Firestore `config/plans` with reviewed fallback + D1 catalog `/api/files`, `/api/mock-tests`, `/api/quizzes`) and ignores any browser amount.
- [x] Verifies Firebase ID token, Razorpay HMAC signature, gateway payment status, order ID, amount and currency before granting anything; idempotent grants (`entitlementGrants` keyed by payment id) for subscription and item purchases.
- [x] Razorpay webhook is now a server-side safety net (`payment.captured` → same verified settlement path, timing-safe signature compare).
- [x] Removed client-side self-granting: `src/pages/PricingPage.jsx` now uses `createPaymentOrder`/`verifyPayment`, `purchaseService.js` is read-only, `fileService.purchaseFile` removed, `api/create-order.js` returns 410, `src/services/razorpay.js` no longer creates orders.
- [x] `firestore.rules` restricts new `paymentIntents`/`entitlementGrants`/`purchases` collections to owner/admin (prepared, not yet deployed — deploy after the first real verified purchase). `users/{uid}` self-write intentionally still open.
- [x] Production verification (commit `5d07225`): `POST /api/payments` → 401 without token, 401 with invalid token, 400 JSON for unsupported action; `/api/create-order` → 410. A real ₹1 Razorpay purchase test by the founder is still required.

### Legacy question quality audit (Priority 4)
- [x] Added `examenginex/quality-audit.js` + `examenginex/quality-audit.test.js` (passing). Deterministic checks: Excel date-serial corruption (date-cued proposals vs review-only for lost mathematics), duplicate/empty/placeholder options, invalid or empty correct option, duplicate question IDs/text, placeholder stems, unbalanced `$`/parentheses/braces, mojibake/raw HTML, missing/broken source images, marking/duration/count mismatches.
- [x] Audited all migrated legacy content from `%TEMP%\onlibry-exam-snapshot-dec06`: 112 papers / 8,950 questions → 106 errors, 131 warnings, 52 papers affected. Report saved at `%TEMP%\onlibry-quality-audit-dec06.json` (not committed; regenerate with `node examenginex\quality-audit.js "%TEMP%\onlibry-exam-snapshot-dec06" --out "%TEMP%\onlibry-quality-audit-dec06.json"`).
- [x] Key findings: 6 Excel-date-serial corruptions (incl. `cpget-m.sc.mathematics` q2/q96/q98 where fractions were destroyed → review-only, no guessed repair), 35 duplicate-option questions, 65 placeholder stems (`Question:`), 6 raw-HTML texts, 2 two-option questions, 31 duplicate question texts.
- [x] Added `--only <sourceId>` and `--allow-count-mismatch` to `examenginex/migrate.js` for single-paper resume/recovery; `normalizeLegacyPaper` keeps `sourceConfiguredQuestions` for transparency.
- [x] Exposed the same audit inside ExamEngineX: pure rules in `examenginex/audit-rules.js`, `GET /admin/audit?version=<id>` in the Worker, `audit` action in `lib/examenginex-admin.js`, and a "Quality Audit" panel in the admin Question Bank detail view. Staging Worker version `e017855e-a94c-46bc-aa2a-be16ccac3ab8` deployed; route returns 401 without the gateway secret.

### Legacy migration exceptions (Priority 2)
- [x] Re-checked all 7 exceptions against the live Apps Script endpoint. `cpget-economics-part-5` now validates (59 questions vs configured 60, reported as `SOURCE_COUNT_MISMATCH` warning, not silent).
- [x] **Founder decision (2026-12-06): permanently drop the 6 missing sheets** — `cpget-english-part-a`, `cpget-english-part-b`, `cpget-history-part-b1-4`, `cpget-history-part-b5-8`, `cpget-history-part-b9-12`, `quiz-battle-sunday-14/9/2025-english` are no longer required, are not blockers, and should not be imported or requested again.
- [x] Verified production Vercel deployment of `098ca72` and `5d07225` are Ready and aliased to onlibry.in.

## Pending / Next
- [ ] **Student route cutover (approved by founder, NOT activated):** the 6 legacy papers are intentionally dropped (not required), so they no longer block cutover. Remaining prerequisites: re-run the quality audit, run the regression pass across the migrated catalog, configure production `EXAM_ENGINE_URL` + `EXAM_GATEWAY_SECRET`, and keep the Apps Script path as the rollback (revert the two route components) until one full exam cycle is verified.
- [ ] **Founder action:** run the economics draft import with the staging gateway secret (not present in local env):
      `set EXAM_GATEWAY_SECRET=<staging secret>` then
      `node examenginex\migrate.js validate "%TEMP%\onlibry-exam-snapshot-dec06" --only cpget-economics-part-5 --allow-count-mismatch`
      `node examenginex\migrate.js import-drafts "%TEMP%\onlibry-exam-snapshot-dec06" https://examenginex-staging.mdhabibul12212141.workers.dev --only cpget-economics-part-5 --allow-count-mismatch`
- [ ] **Blocked on Founder Exports:** protected historical result exports (`node examenginex\import-results.js`). The 6 legacy question sheets are intentionally dropped and no longer requested.
- [ ] **Founder action:** one real ₹1 purchase test (single file or mock test) on production to confirm the server grant writes `users/{uid}` and the D1 mirror; then deploy `firebase deploy --only firestore:rules` and only afterwards consider locking `users/{uid}`.
- [ ] **Content QA:** the admin "Quality Audit" panel was removed on founder request. Run the CLI instead (`node examenginex\quality-audit.js <snapshot> --out <report>`) and repair only source-backed findings; the 6 date-serial and 35 duplicate-option findings plus 65 placeholder stems still need original papers.
- [ ] **PDF/diagram processing:** real scanned + mixed PDF acceptance, automatic diagram region detection/cropping, answer-key precedence checks on real keys.
- [ ] **Explanations:** small authorized real-Gemini sample with cost report, then resumable backfill (founder approval required before paid usage).
- [ ] **Cutover:** staging rollback drill, entitlement/historical reconciliation, then explicit approval to switch student routes to `/api/exam-engine`.
- [ ] **InstaPublishX Cloudinary cleanup verification** (priority after ExamEngineX work).

## On-demand AI checkpoint
- [x] Reused and hardened the existing on-demand implementation. Added a separate atomic execution claim so simultaneous Queue deliveries cannot initiate two provider calls for one active lease.
- [x] Verified guest ownership rejection, submitted-only generation, cached reuse, failure cooldown, changed content hashing, corrupted content rejection, and reviewed explanation reuse.
- [ ] Student cutover blocked on trusted paid entitlement parity, protected historical result export/reconciliation, legacy active-attempt recovery and rollback drill. Production Worker is absent and production migrations 0001–0006 were listed as unapplied.
- [ ] Candidate frontend and migration edits remain in the working tree. Rebase them onto the guarded public API after the cutover prerequisites are satisfied.

- [x] Replace the 3 MB admin source upload gate with signed, direct Worker uploads. Verified the exact affected 68_QP_26.pdf. The current Gemini inline ceiling is 14 MiB.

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
