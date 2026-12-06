# TASKS.md — Onlibry.in Active Task Tracker

## Completed (Session 2026-12-06)
- [x] Added optional section selection (`choose N`), per-section `selectionLimit`, bilingual `translations`, and unpublished draft metadata updates in `examenginex/scoring.js` & `examenginex/worker.js`.
- [x] Added `/catalog` Worker endpoint and `/api/exam-engine` public candidate gateway (`lib/examenginex-public.js`) with Firebase entitlement verification and HMAC guest capability tokens.
- [x] Built pure-JS multi-format importer (`src/utils/examImportParser.js`) for `.xlsx`, `.xlsm`, HTML/XML `.xls`, `.csv`, `.tsv`, `.json`, `.docx`, `.txt`, and `.md`, plus sample CSV template download.
- [x] Upgraded `src/pages/admin/ExamEngineX.jsx`: clickable Question Bank (clicking any question opens inline editor), Add/Delete/Reorder questions, bilingual Hindi translation editor, live KaTeX preview, and multi-format upload preview.
- [x] Upgraded `src/pages/MockTestsPage.jsx` and `src/pages/QuizzesPage.jsx` with `src/utils/examCatalog.js` + `src/components/CatalogBrowser.jsx` for automated category-wise grouping, filters, sorting, and fast batch purchase checks.
- [x] Upgraded `ExamPage.jsx`, `QuizExamPage.jsx`, `ExamResultsPage.jsx`, and `QuizResultsPage.jsx` via `ExamPlayerShell.jsx` & `ExamResultsShell.jsx` (KaTeX, keyboard shortcuts, mobile palette drawer, Clear Response, `ⓘ Explanation` buttons).
- [x] Created shared multi-agent docs (`AGENTS.md`, `PROJECT_CONTEXT.md`, `TASKS.md`, `HANDOVER.md`) and updated `docs/examenginex/PROGRESS.md`.

## Pending / Next
- [x] Deployed updated `examenginex` Worker to staging (`4edc309f-6a1a-4b2c-a830-d93399273cc8`).
- [ ] Commit and push ExamEngineX/catalog/UI/docs changes on `feature/examenginex-v1` / `main` for Vercel frontend + `/api/exam-engine` deployment (excluding unrelated dirty files).
- [ ] **Blocked on Founder Exports:** Obtain original question sheets for the 7 missing/mismatched legacy papers (`cpget-english-part-a`, `cpget-english-part-b`, `cpget-history-part-b1-4`, `cpget-history-part-b5-8`, `cpget-history-part-b9-12`, `quiz-battle-sunday-14/9/2025-english`, `cpget-economics-part-5`) and protected historical result exports (`examenginex/import-results.js`).
- [ ] **Content & PDF QA:** Review CPGET 100-question draft wording/explanations; validate real scanned & mixed PDFs in staging; implement automatic PDF diagram region detection/cropping; run full legacy explanation backfill when ready.
- [ ] **Security & Production Cutover:** Move Razorpay purchase grants (`purchaseService.js`) server-side before hardening `firestore.rules` `users/{uid}`, run staging rollback drill, and switch student routes to `/api/exam-engine` only after explicit founder approval.
