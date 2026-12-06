# ExamEngineX architecture and migration audit

## Current production flow

| Area | Actual source and behavior |
| --- | --- |
| Catalog | The existing main Cloudflare Worker exposes D1-backed /api/mock-tests and /api/quizzes. Live responses contained 39 active mocks and 80 quizzes. Each item includes the D1 ID, original name, pricing, marking defaults, duration, and a questions_json field. Presence of that field does not establish completeness or freshness. |
| Questions | mockTestService.js and quizService.js fetch full papers from separate Apps Script getExamData deployments and cache them in the browser. Live samples returned 100 mock and 60 quiz questions with id, text, options, correct, image, and notes. Config includes Duration, PositiveMark, NegativeMark, TotalQuestions, PassingPercent, Instructions, and Link. Neither sampled payload exposed a section identifier. The legacy response already includes correct answers before completion. |
| Routes | App.jsx owns /mock-test/:examName, /quiz/:quizName, /mock-test-results, and /quiz-results. Links use the original paper name. Preserve route aliases independently from names displayed to students. |
| Attempts | ExamPage.jsx and QuizExamPage.jsx handle countdowns, progress, and scoring in the browser. They persist progress and result records in localStorage. Mock elapsed time is logged in minutes while quiz elapsed time is seconds. |
| Results | Both results pages reload the Apps Script question set and calculate displayed points with paper-wide marking and a zero floor. The stored score field is a count of correct answers. Both default to Incorrect and have a print/download path. A current question set must never be used to re-score historical attempts. |
| Result logging | Active submit handlers call loggerService.js, which queues batched, retried events for LoggerX only (Google Sheets logging is retired). Mock and quiz attempts, starts and completions are logged with verified identity via the Vercel proxy; guests are stored as anonymous sessions. Validate existing D1 result tables independently before treating them as a migration source. |
| Access | Exam pages allow free guests, active Firebase subscriptions, existing D1 purchases and older Firestore purchase grants. D1 purchase identifiers must be preserved. Payment routes and shared telemetry have their own data flows and remain outside exam cutover. |
| Ads | ExamTransition and AdsManagerX's four exam placements run before the test or after result data is saved. Preserve these placements and decouple ad failures from scoring and submission. |
| Legacy writes | The archived main Worker includes sync/mock-tests and sync/quizzes. The attached files Apps Script is primarily file/mirror infrastructure. The live question and results Apps Script sources and historical exports are external to the repository. |

Audit scope included the tracked project tree, routes, active service callers, archived Worker and Apps Script source, rules and subscription checks, purchase services, ad placements, PDF tools, admin routes, and existing dirty files. The dirty file-library, blog Worker, and RenderX changes were recorded and excluded from exam edits.

## Target model

A dedicated Worker owns authoritative D1 exams, immutable published versions, timed attempts, answer mutations and results. R2 stores original documents and source-derived crops. Vercel keeps the public application and Firebase authentication. The ExamEngineX gateway resolves the Firebase identity and existing entitlements before forwarding a trusted subject to the Worker. Guest access uses a random bearer capability and applies only to free publications. Expose candidate content with an explicit field allowlist.

Each PDF extraction produces a reviewable draft. Preserve question order and wording, and record the page and evidence for each marking rule, question and visual. Model the paper-wide rule, section overrides and question overrides independently. Use the effective scheme for maximum points, awarded points and deductions, with an explicit policy for published paper score floors. Require review of ambiguous penalties, optional-section rules, answer conflicts and missing diagrams. Freeze the reviewed rules with the permanent published version and retain signed net section scores. A historical result keeps both its original score and semantics even when backfill adds metadata.

Use one durable Queue job per source/extraction or explanation batch. Store attempt count, lease, stage, and errors in D1. Gemini PDF document understanding is a candidate for scanned and mixed pages. Validate it on actual documents and keep original crops from the source via a PDF renderer in a supported environment. The existing Node canvas and Chromium modules are not a deployable Worker OCR stack by assumption. Library sources will resolve through the existing authorized file service. Remote official sources need validation, redirects and size limits. Official final answers override AI suggestions; disagreements block publishing until reviewed. Store verified explanations and structured content in the published version.

## Migration and release

1. Snapshot catalog, paper responses, historical results, entitlements and saved mappings under restricted storage. Retain source identity, dates and checksums. Fetch by existing sheet_name when available and reconcile original route aliases. Collect historical result sheet exports using authorized read access; public paper endpoints cannot provide that history.
2. Dry-run identity mapping, question order, counts, answer mappings, time units and marking reconciliation. Preserve the source payload, including historical scores. Record missing or ambiguous rows. Import with stable source IDs, version hashes and unique result keys so reruns are safe.
3. Apply additive D1 migrations to isolated staging, then replay and compare counts, IDs, entitlement mapping, marks, and historical samples. Validate ads, score floor differences and legacy guest behavior. Store migration manifests without secrets.
4. Compare staging result parity, run acceptance tests and obtain production cutover approval. Keep Apps Script read/write behavior available through validation. Roll back routing to legacy and retain all migrated snapshots and new results for reconciliation. A Git push does not grant production cutover permission.

Backup ref is backup/pre-examenginex-v1 at the pre-change commit. Implementation branch is feature/examenginex-v1.
