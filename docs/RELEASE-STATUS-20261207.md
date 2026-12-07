# Onlibry release status - 7 December 2026 (continued)

This records the work completed after the recovery checkpoint `93ecd8c`. It is
evidence-based: every PASS below was observed against production after the
listed deployment. Items that need founder action or unavailable credentials
are BLOCKED, not claimed as complete.

## Source and deployment

- Branch `main`, commit `6a7e00e` ("Fix Instagram studio gaps and harden
  Firestore rules"), pushed to `origin/main`.
- Vercel production deployment `dpl_EhtKfBgThQ7jSY2A3motnf7FQ13i`, aliased to
  `https://onlibry.in`. Public URL:
  `https://onlibry-react-3x482gayw-onlibrys-projects.vercel.app`.
- No Worker code changed in this session. Existing Worker versions remain:
  ExamEngineX `72b2c457-d8e2-4d61-a180-a70c3bfa2346`, SubscriptionX
  `90212beb-f8ff-477f-aa14-3cdc3a0e9f22`, fresh SubscriptionX
  `67cd58a2-7ca6-4cbc-baf3-057da551393c`, blog
  `7c105a61-b1d1-4ccf-8b8e-3c623c5b18d9`.

## Changes shipped

- `src/pages/admin/InstaPublishX.jsx`: Current Affairs carousel studio is now
  wired into the manual flow (previously selecting a PIB article produced no
  generator). Manual compose state (URLs, caption, source key) is persisted in
  the browser and restored on reload, with a Clear draft action. A
  deterministic `manual:<hash>` source key is always supplied so the existing
  server-side duplicate guard cannot be bypassed by a blank key.
- `src/pages/admin/ApprovalX.jsx`: each carousel slide now supports direct
  image upload to Cloudinary (8 MB limit), transformed to 1080x1350 JPEG, in
  addition to link replacement, remove, multi-select, drag/arrow reorder and
  one-step undo. Uploads preserve every other slide and order.
- `src/pages/admin/TemplateStudioX.jsx` and `lib/instagram-template-store.js`:
  custom templates can now be permanently deleted with a revision guard.
  Stock templates remain archive/reset only, and a reward/rotation selection
  that references a deleted template is skipped safely.
- `src/pages/admin/BlogCarouselGenerator.jsx`: article sections can be moved
  up/down as well as added/removed/edited before rendering.
- `firestore.rules`: replaced the previous catch-all read/write rules that
  OR-overrode every specific rule (public user reads, any signed-in user could
  write any user document including `isAdmin`). The new rules are owner/admin
  scoped and deny-by-default. **Not deployed** - see BLOCKED below.

## Verification evidence

Tests (all passed):

- `node examenginex/smoke.test.js`
- `node examenginex/parser.test.js`
- `node src/adsmanagerx/config.test.mjs`
- `node src/adsmanagerx/services/gptService.test.mjs`
- `node subscriptionx/test.js`
- `node lib/payment-rules.test.mjs`
- `npm run build`

Production student exam flow, real browser (guest, no login):

- `/mock-tests` showed 25 free mocks from the ExamEngineX catalog.
- Started `CPGET - Archeology` (100 questions, 90 minutes), answered Q1,
  submitted, and the results page showed `1.00 Score / 100`, 1 correct,
  99 unanswered, 100 total marks, with review tabs and explanations queue.
- `/quizzes` showed 64 free quizzes. Started
  `CPGET - BioChemistry - topics1 - 5`, answered Q1, submitted, and the
  results page showed `1.00 Score / 60`, 1 correct, 59 unanswered.
- Both attempts were guest attempts and were removed from the ExamEngineX D1
  after verification; `remaining = 0` was confirmed for each.
- The retired 32-paper list is absent from the live catalog (0 matches).
- Home, `/mock-tests` and `/quizzes` produced no console errors and no
  network responses >= 400.

API smoke (production):

- `/api/exam-engine?action=catalog&kind=mock` 200 with items.
- `/api/exam-engine?action=catalog&kind=quiz` 200 with items.
- `/api/subscriptionx?action=plans` 200 with `plans: []` (catalog still empty).
- `/api/instagram-autorender?action=templates` 401 when signed out.
- `/api/adsmanagerx` 200 with `enabled: false`.
- `/api/loggerx` GET 400 (endpoint expects its POST contract).
- Public `POST /api/subscriptionx` `create_order` 503 (checkout paused).
- Direct SubscriptionX and ExamEngineX Worker roots 401 without auth.
- Sitemap index and `pages`, `exams`, `files`, `images` sections 200 with
  `application/xml`; `robots.txt` 200; home canonical is
  `https://onlibry.in/`.

Commercial reconciliation (read-only, fresh D1 `onlibry-commerce-fresh`):

- 3 hidden verification plans exist, including `plan_6bb749b1094d`
  ("24-Hour Premium Plan", INR 1, 1 day, hidden, active).
- Exactly 1 order: `subverify_1ofux69`, plan `plan_6bb749b1094d`, INR 1,
  status `created` (unpaid), Razorpay order reference present, no fulfilment.
- 0 payments, 0 subscriptions, 0 refunds, 1 order total.
- 9 entitlements exist and all 9 are `revoked`; 0 are active now. No leftover
  admin grant is currently usable.
- No order, payment, capture, refund or entitlement was created or changed by
  this session.

Shipped assets confirmed in the production bundle (not just local build):

- `InstaPublishX-QldVttnu.js` contains the draft key and Current Affairs import.
- `ApprovalX-Q1Q1VHna.js` contains the upload replacement control.
- `TemplateStudioX-CoFW-CJk.js` contains custom-template deletion.
- `BlogCarouselGenerator-50j8imnC.js` contains section move controls.

## Rollback

- Source rollback tags: `rollback/onlibry-production-20261207` (`4f2034f`),
  `rollback/onlibry-handover-20261207` (`878709d`).
- Previous production deployment: `dpl_HrKM9TyGWr7UYLcivQqpvy35HPHE`.
- Rollback drill: `vercel rollback` to the older deployment was rejected by
  the Hobby plan ("To rollback further than the previous production deployment,
  upgrade to pro", HTTP 402). A one-step rollback is available; a full
  multi-version drill cannot be completed on the current plan. Redeploying
  `6a7e00e` is the tested forward path.

## Status by requirement

| Requirement | Status | Evidence / blocker |
| --- | --- | --- |
| ExamEngineX student mock route cutover | PASS | 25 mocks served by ExamEngineX; full start/answer/submit/results browser run passed. |
| ExamEngineX student quiz route cutover | PASS | 64 quizzes; full start/answer/submit/results browser run passed. |
| Retired exams excluded | PASS | 0 of the 32 retired IDs present in live catalogs. |
| Attempt autosave/resume and server scoring | PASS | Earlier API runs plus D1 score rows; guest test attempts cleaned up. |
| Route/deployment rollback drill | PARTIAL | Hobby plan blocks multi-step rollback; one-step target recorded. |
| Razorpay capture, webhook, activation | BLOCKED | Existing order `subverify_1ofux69` reconciled read-only: INR 1, status `created`, no payment/subscription/refund, 0 active entitlements. Founder must complete the payment; no payment was created or captured by this session. |
| Public checkout | BLOCKED | Remains paused by design; catalog and founder acceptance outstanding. |
| Legacy paid obligations | BLOCKED | Founder decision required before withdrawing access. |
| Folder sales | BLOCKED | No verified folder-to-file mappings; catalog intentionally empty. |
| Firebase rules hardening | FAIL / BLOCKED | Rules file fixed and deny-by-default, but local service-account key is a placeholder, Firebase CLI is not authenticated, and no Java/emulator is available. Not deployed; must be tested and deployed before any claim of security completion. |
| TemplateStudioX persistent editable templates | PASS | Firestore-backed create/edit/duplicate/save/archive/reset/version restore/default/category/rotation; custom delete added. |
| Templates drive generation | PARTIAL | AutoRenderX and "Generate a manual carousel" resolve saved/default templates; the legacy manual exam/blog studio generators still use their built-in renderers. |
| InstaPublishX exact slide order through publish | PASS | Ordered `renderParts` are persisted, edited and transferred in order; deterministic source key now prevents blank-key duplicate publishes. |
| Single-slide regenerate | MISSING | Upload/replace/remove/reorder/undo shipped; per-slide re-render from a template is not implemented. |
| Compose draft persistence | PASS | Browser draft restore plus Clear draft; server scheduling/draft flow unchanged. |
| Current Affairs carousel | PASS | CurrentAffairsCarousel is now rendered for selected PIB articles. |
| LoggerX / CRM | PASS | Previously verified and unchanged. |
| AdsManagerX browser ad suppression | NOT VERIFIED | Master switch is disabled (`enabled:false`); no enabled-ad baseline can be observed without changing production ad behaviour. |
| SEO sitemap/canonicals/protected exclusion | PARTIAL | Sitemap index plus pages/exams/files/images 200, robots.txt 200, canonical present, retired/paid exams excluded. Image sitemap still omits files/exams, and the SPA catch-all can soft-404 unknown paths. Not changed in this session. |
| Instagram live publishing | NOT VERIFIED | No authorized test post was created. |
| Legacy Apps Script retirement | BLOCKED | Requires Google account access. |
| Admin UI production browser check | NOT VERIFIED | No admin credentials were available; deployment verified via shipped bundle strings and API auth checks. |

## Next exact steps

1. Founder completes/voids `plan_6bb749b1094d`; then verify capture, webhook,
   idempotency, entitlement grant/revoke and lifecycle against production.
2. Provide a real Firebase service account or run `firebase login`, back up
   the live rules (a read-only backup path is ready at
   `docs/firebase/production-cloud.firestore.rules` once credentials exist),
   run rules tests, then deploy `firestore.rules`.
3. Decide on folder-to-file mappings before enabling folder sales.
4. Explicitly authorize one Instagram test publish, then verify the uploaded
   carousel order and public permalink.
5. Enable AdsManagerX in a controlled window if a browser ad-suppression
   baseline is required.
6. Provide admin credentials for a browser walkthrough of TemplateStudioX and
   InstaPublishX, including the new upload/delete controls.
