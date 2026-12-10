# PROJECT_CONTEXT.md — Onlibry.in Architecture Overview

Cloudflare staging uses Workers Static Assets and the existing Vite frontend. The staging Worker now owns the same-origin API surface in code (`cloudflare/api-policy.js`), so production routing no longer depends on a Vercel rewrite; production DNS still points at Vercel pending the release gates in [Cloudflare migration](docs/CLOUDFLARE_MIGRATION.md). The four frontend gateway credentials were rotated on 10 December 2026 using in-place overlap bindings, so each receiving Worker still accepts its previous value.

10 December admin route audit found and fixed a production policy bug: `/api/instagram-autorender` had been GET-only even though authorized InstaPublishX controls use POST. Production now allows GET/POST to reach the existing handler authorization; migration preview remains read-only, including isolated preview mode. Commit `e12ac8c` is pushed to `main`, not deployed; Cloudflare production remains NO-GO pending full admin acceptance.

Firestore runs on Workers through `lib/firestore-rest.js`, a native REST transport selected by `lib/firebase-admin.js` (Node/Vercel keeps the official `firebase-admin` SDK). It replaced google-gax's REST fallback, whose protobufjs code generation is rejected by the Workers runtime. Server handlers keep the same admin Firestore API surface through `lib/firestore-fields.js`. Phases 4 and 5 also moved the production runtime bindings (Firebase service account, IndexX, Razorpay, Gemini, CurrentAffairsX, SchedulerX, Instagram, file-admin upstream) onto `onlibry-web` as encrypted secrets.

## Stack & Deployment
- **Frontend:** React 19 + Vite 8 + Tailwind CSS v4 (`src/`), deployed on Vercel.
- **Vercel API Layer:** `api/` (12-function Hobby cap). Shared router `api/indexx.js` dispatches `examenginex`, `examenginex-public`, `currentaffairsx`, `adsmanagerx`, and `recruitfetchx` via `vercel.json` rewrites.
- **Auth & Client DB:** Firebase Auth + Firestore (`src/config/firebase.js`, `lib/firebase-admin.js`).
- **Main Cloudflare Worker & D1:** `onlibry-main-api` serves `/api/mock-tests`, `/api/quizzes`, `/api/files`, and `/api/purchase/*` (`src/services/d1Service.js`).
- **ExamEngineX Production Worker:** `examenginex/` (`examenginex` Worker, D1 `examenginex`, R2 `examenginex`, Queue `examenginex-prod`). Deploy with `examenginex/wrangler.production.toml`. The former `examenginex-staging`/`examenginex-verification` Workers, D1, R2 and queues are retired.

## Key Modules
- **ExamEngineX (`examenginex/`, `lib/examenginex-admin.js`, `lib/examenginex-public.js`, `src/pages/admin/ExamEngineX.jsx`):**
  - Immutable draft -> published versioning in D1 (`0001_exams.sql`–`0004_legacy_result_guard.sql`).
  - Scoring engine (`examenginex/scoring.js`): paper/section/question marking precedence, optional section selection (`choose N`), per-section `selectionLimit`, bilingual `translations`, and shared passages.
  - Multi-format importer (`src/utils/examImportParser.js`): pure-JS parsing for `.xlsx`, `.xlsm`, HTML/XML `.xls`, `.csv`, `.tsv`, `.json`, `.docx`, `.txt`, `.md` plus Gemini queue extraction for PDFs/images.
  - Deterministic quality audit (`examenginex/audit-rules.js`, CLI `node examenginex/quality-audit.js <snapshot-dir> --out <report.json>`, Worker `GET /admin/audit?version=<id>` + admin "Quality Audit" panel): Excel date-serial corruption, duplicate/empty options, invalid keys, placeholder stems, math/markup, diagram and marking checks with proposal-only repairs.
- **Payments (`lib/payment-core.js`, `lib/payment-rules.js`, `src/services/paymentService.js`):** `POST /api/payments` resolves prices on the server (Firestore `config/plans` + D1 catalog), creates the Razorpay order, verifies signature/amount/order, and grants entitlements idempotently (`paymentIntents`, `entitlementGrants`, `purchases`); the Razorpay webhook is a server-side safety net.
- **SubscriptionX (`subscriptionx/`, `lib/subscriptionx-core.js`, `lib/legacy-commercial-access.js`, `lib/individual-settlement.js`):** the Vercel gateway verifies the Firebase session, forwards only verified identity, and strips browser-supplied identity and resource metadata. The Worker (`onlibry-subscriptionx`, D1 `onlibry-subscriptionx-db`) evaluates access from scoped `sub_entitlements`, `sub_entitlement_rules`, `sub_download_permissions`, and `sub_explanation_permissions` rows with active windows, exclusions, and folder/category/subject/subcategory/tag conditions. Individual and historical Firestore purchases bridge only through exact resource matches, and legacy grants are re-verified with Razorpay before they grant.
- **Public Exam & Quiz Experience:**
  - Catalog (`src/pages/MockTestsPage.jsx`, `src/pages/QuizzesPage.jsx`, `src/components/CatalogBrowser.jsx`, `src/utils/examCatalog.js`): automated category-wise grouping, topic sub-filters, access filters, sorting, resume & last-score indicators.
  - Player & Results (`src/pages/ExamPage.jsx`, `src/pages/QuizExamPage.jsx`, `src/components/ExamPlayerShell.jsx`, `src/pages/ExamResultsPage.jsx`, `src/pages/QuizResultsPage.jsx`, `src/components/ExamResultsShell.jsx`): KaTeX + safe superscript/subscript rendering, bilingual switch, palette filters, keyboard shortcuts, and per-question `ⓘ Explanation` toggles while preserving `AdsManagerX` (`ExamTransition`) and `loggerService`.
- **Other Active Modules:** `AdsManagerX` (`src/adsmanagerx/`), `InstaPublishX` (`src/pages/admin/InstaPublishX.jsx`), `CurrentAffairsX`, `RecruitFetchX` / `AutoBlogX`, `IndexX` SEO, `RenderX` (`api/render.js`).

## SubscriptionX Production Status (8 December 2026)
- Release commit `836cd2d` on `origin/main`; Vercel production `dpl_DQpLfy2p5QdrmvJAzDx8cxXHRJ9m`; worker `onlibry-subscriptionx` version `0dffa692-0af0-47d2-b15c-094ef6199a1f`; D1 migrations `0001`-`0010`.
- `sub_content_prices` holds 924 synced rows with non-NULL `scope_metadata` (833 file, 27 mock, 64 quiz). ExamEngineX stores `subCategory`, so both `subscriptionx/worker.js#scopeMetadata` and `lib/subscriptionx-core.js#verifyExamEntitlement` normalize `subcategory || subCategory`.
- Folder scoping is dormant: production `onlibry_main_db` has no `content_folders` / `file_folder_membership` rows and CATALOG `/api/files` does not expose folder membership. File scoping currently works through tags.
- Verified end to end against `https://onlibry.in` with temporary accounts: individual, package, subscription, download, ad-free, explanation, expiry, revocation, cancellation and refund-replay isolation (18/18), plus authenticated desktop/mobile portal renders.
