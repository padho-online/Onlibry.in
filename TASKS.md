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

## Fresh student cutover checkpoint

- Owner approved final student cutover and cancelled historical student migration. Main `bd83a87` removes the historical import CLI and Worker route. Production Worker `fd842637-abcf-45e6-af63-4e68480a5e5e` returns 404 for the retired endpoint. Production Vercel `EXAM_ENGINE_URL` is configured; the student gate remains disabled.
- Live comparison found 39 legacy mocks and 80 legacy quizzes, versus 23 D1 mocks and 64 D1 quizzes. The difference is 32 IDs, including 15 paid mocks. See `docs/examenginex/CUTOVER-GAPS.md`. Paid verification remains open. The present gateway denies paid starts, and the legacy purchase/profile records alone are not trusted proof of purchase.
- Production D1 free mock and quiz passed start, no answer leak, owned access, autosave, reload/resume with unchanged deadline, submit, repeat-submit grading and post-submit explanation access. Both temporary attempts were removed and the live D1 attempt count returned to zero. Smoke, on-demand, parser, AdsManagerX tests and build passed.
- Legacy Sheets backups and deletions remain pending access to the original examination result and marks sheets. The legacy practice sessions live in browser storage and cannot be centrally inventoried. Stage a no-new-starts maintenance window with the existing maximum paper duration before retiring old routes, then run a routing rollback drill. Next: reconcile the listed paper sources and independently verify paid purchase/subscription grants before switching routes.

## Approved paper retirement and paid access

- Owner permanently retired all 32 IDs in CUTOVER-GAPS.md. Production retirement commit `e97a03f` excludes them from listings, new purchases and migrations. The legacy D1 catalog has 23 active mocks and 64 active quizzes, matching ExamEngineX exactly after excluding stale legacy cache entries. Four D1 triggers prevent reactivation by sync. Unexpired existing browser attempts can still resume through the legacy player. No paper source recovery is required.
- Legacy D1 showed 14 purchase records across 13 accounts for retired paid mocks. All 44 purchase rows remained intact. Customer reconciliation is in the private local `onlibry-retired-exam-purchases-private.json` file outside Git. These records need provider confirmation and an owner decision on refunds or replacement access.
- The new student gateway can verify captured exam item purchases against Razorpay order notes, matching UID, exact item, amount, status and no refunds. Tests used fixtures; legacy mirrors and subscriptions are not yet reconciled, and no real paid student access was certified. Public student routes were preserved pending paid parity and a full route rollback drill. Historical results and missing retired papers are no longer launch blockers.
