# SubscriptionX - Frontend Production Deployment

Status: **executed 7 December 2026.** Main `71cdc70` is live on
`https://onlibry.in` as production `dpl_KvsQS5aid7FUJMvN5b1oJhZeLGWY`. Public
checkout remains paused and the account-restricted verification route is the
only enabled checkout path. Keep the guardrails below for future releases.

## Release identity

| Item | Value |
| --- | --- |
| Branch | `main` |
| Deployed commit | `71cdc70` (reconciled with `codex/onlibry-system-upgrade`) |
| Prepared commit | `a38ec1c` (originally prepared on `subscriptionx-v1`) |
| Backend | Worker `90212beb-f8ff-477f-aa14-3cdc3a0e9f22`; D1 migrations `0001`-`0003` present |
| Vercel | `dpl_KvsQS5aid7FUJMvN5b1oJhZeLGWY` (Ready, alias `onlibry.in`) |
| Build | `npm run build` passes |
| Tests | `node subscriptionx/test.js` and the ExamEngineX/AdsManagerX suites pass |

## Guardrails

- Do not modify or force-push `feature/examenginex-v1` or any `examenginex/`
  source owned by the ExamEngineX workstream.
- Keep the existing student routes on their current flow: `/mock-tests`,
  `/mock-test/:examName`, `/mock-test-results`, `/quizzes`, `/quiz/:quizName`,
  `/quiz-results`. Do not switch them to ExamEngineX.
- Keep `EXAM_STUDENT_CUTOVER` unset until the cutover is approved.
- Keep `/pricing`, the cart, existing purchases, saved files and free content
  working. SubscriptionX routes are additive.
- Do not deploy frontend changes before the ExamEngineX branch is reconciled;
  the only overlapping files are `src/pages/ExamPage.jsx` and
  `src/pages/QuizExamPage.jsx` (small LoggerX instrumentation additions). This
  reconciliation was completed at `71cdc70`; keep the rule for future releases.

## Pre-deployment checklist

1. Reconcile with the latest `main` and `feature/examenginex-v1`:
   ```bat
   git fetch origin
   git checkout subscriptionx-v1
   git rebase origin/main
   ```
   Resolve `ExamPage.jsx` / `QuizExamPage.jsx` by keeping both the ExamEngineX
   logic and the LoggerX calls. Do not drop either side.
2. Run the full gate:
   ```bat
   node subscriptionx/test.js
   node examenginex/smoke.test.js
   node examenginex/parser.test.js
   node src/adsmanagerx/config.test.mjs
   node src/adsmanagerx/services/gptService.test.mjs
   npm run build
   ```
3. Confirm the production environment has these Vercel variables (names only):
   - `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`,
     `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`,
     `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`
   - `VITE_RAZORPAY_KEY_ID`
   - `SUBSCRIPTION_GATEWAY_SECRET` (must match the Worker secret)
   - `VITE_SHEET_API_URL`, `VITE_D1_API_URL`, `VITE_BLOG_API_URL`,
     `VITE_NOTIFICATION_API_URL`, `VITE_CLOUDFLARE_WORKER_URL`
   - `VITE_LOGS_SHEET_API_URL` **must be absent** (retired logging).
4. Confirm the Worker secrets and webhook from `DEPLOYMENT.md`.

## Deployment options

### Option A - Git integration (preferred)

1. Open a pull request from `subscriptionx-v1` into `main`.
2. Review the diff; confirm no ExamEngineX-owned files are overwritten.
3. Merge after founder approval. Vercel builds `main` automatically.
4. Watch the deployment logs and the post-deploy checks below.

### Option B - Vercel CLI (only from a clean, approved checkout)

```bat
npx vercel@latest pull --yes --environment=production
npm run build
npx vercel@latest deploy --prebuilt --prod
```

Do not run this from the ExamEngineX worktree.

## Post-deployment smoke checks

1. `/` loads; header shows Plans / My Plan when signed in.
2. `/pricing` still works and legacy purchases still resolve.
3. `/subscriptionx` shows the empty state (no catalog yet) without errors.
4. Admin -> SubscriptionX -> Plans: create a draft plan, preview it, duplicate it,
   view version history, publish it, then archive it.
5. Create a package and attach it to a plan; confirm package-based inclusion.
6. As a signed-in customer: save/unsave a file; confirm the LoggerX tab records
   `file_saved` / `file_unsaved` once each and the CRM profile shows the current
   saved file.
7. Confirm LoggerX shows verified name/UID/email; guests show `Guest` with an
   anonymous session.
8. Confirm search, download, login/logout, page view and exam-start events appear.
9. Confirm existing purchases and saved files are unchanged.
10. Confirm no Google Sheets activity logging requests are made (network tab).

## Rollback

- Frontend: revert the merge commit or promote the previous Vercel deployment.
  The SubscriptionX routes are additive, so the legacy `/pricing` flow is
  unaffected.
- Worker: `npx wrangler@4 deployments list --config subscriptionx\wrangler.toml`
  then roll back to the previous version.
- D1: do not drop tables. Disable the storefront with the `storefront_enabled`
  setting instead of deleting data.
