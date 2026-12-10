# AGENTS.md — Onlibry.in Multi-Agent Engineering Rules

## Mandatory Onboarding Before Any Task
1. Read `AGENTS.md`, `PROJECT_CONTEXT.md`, `TASKS.md`, `HANDOVER.md`, and relevant module `docs/*/PROGRESS.md`.
2. Run `git status` and `git log -n 10 --oneline` to inspect active branch, latest verified commit, and any pre-existing uncommitted work.
3. Resume existing work rather than rebuilding working modules.

## Safety & Architecture Guardrails
- **Vercel Hobby Function Cap (12 functions):** `api/` currently has 12 serverless functions. Do NOT add new `.js` files directly under `api/`; route new endpoints via `api/indexx.js?engine=<name>` and `vercel.json` rewrites.
- **Preserve Production Student Routes:** `/mock-tests`, `/mock-test/:examName`, `/mock-test-results`, `/quizzes`, `/quiz/:quizName`, `/quiz-results` currently use the existing D1 catalog + Apps Script / localStorage flow. Do NOT switch student traffic to ExamEngineX until reconciliation, regression checks, and founder approval are complete.
- **Pre-existing Unrelated Dirty Files:** Do not modify or revert pre-existing uncommitted work in `api/render.js`, `blog-api/`, `src/pages/FilesPage.jsx`, `src/pages/FoldersPage.jsx`, `src/pages/admin/FilesManager.jsx`, or `lib/sheet-catalog.js` unless explicitly asked.
- **Secrets:** Never commit or print `.env`, `GEMINI_API_KEY`, `EXAM_GATEWAY_SECRET`, Firebase admin credentials, or Razorpay secrets.
- **Payment/Firestore Coupling:** Razorpay orders, signature/amount verification and entitlement grants are now server-side in `lib/payment-core.js` (`POST /api/payments`, routed through `api/indexx.js?engine=payments`). `src/services/purchaseService.js` and `src/services/fileService.js` no longer grant access client-side; `api/create-order.js` returns 410. `firestore.rules` now restricts the new `paymentIntents`/`entitlementGrants`/`purchases` collections to the owning user/admin, but `users/{uid}` self-write is still open — deploy the rules only after at least one real verified purchase, and do not fully lock `users/{uid}` until the subscription/admin flows are migrated.

## Verification & Handover Rules
- Always run relevant unit tests (`node examenginex/smoke.test.js`, `node examenginex/parser.test.js`, `node src/adsmanagerx/config.test.mjs`, `node src/adsmanagerx/services/gptService.test.mjs`) and `npm run build` before finishing.
- Update `TASKS.md`, `HANDOVER.md`, and module `PROGRESS.md` with completed work, pending tasks, blockers, modified files, verified commit, and exact continuation steps.
- When an admin workflow, control, or template changes, update `docs/manuals/source/handbook.md` and any affected examples in the same change. The Admin User Manual page uses that source directly. Refresh the control inventory and downloadable PDF with the commands in `docs/manuals/README.md`.

## On-demand explanation release guard
- Only stage verified ExamEngineX backend/admin changes. Keep the candidate student route files local until reconciliation, entitlement verification, active-attempt recovery and a rollback drill pass.
- Keep EXAM_STUDENT_CUTOVER unset until release. Explanation Queue access is granted only after an owned submitted attempt or for an explicit per-question admin action.
- No bulk explanation generation on import, publish, result load or Show All.
