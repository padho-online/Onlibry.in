# Onlibry production acceptance checklist

Every item is mandatory for the corresponding release. Mark a production item
complete only after a named production check passes. Link evidence or record
the date, environment, deployed version and result. Local and preview checks
are recorded separately. A configuration flag, checkbox or saved row does not
verify a customer benefit.

## Payments and commercial cutover

- [x] Deploy the isolated fresh SubscriptionX Worker and verify gateway authentication.
- [x] Apply SubscriptionX migrations to an empty D1 database and verify zero orders, entitlements and activity before connecting customer traffic.
- [x] Keep the 44 historical purchase records out of fresh operational storage.
- [x] Verify encrypted archival copies of historical D1 and Firebase financial records.
- [ ] Verify complete Razorpay and shared payment-sheet offline archives.
- [ ] Record fulfillment, refunds or another resolution for all outstanding historic paid obligations before withdrawing existing access.
- [ ] Configure and verify the protected fresh preview frontend and admin against the exact fresh Worker and database.
- [ ] Purchase a plan from the actual browser, verify currency, order identity, amount, signature and capture, and observe activation without admin intervention.
- [ ] Purchase a package through the same checkout and verify its exact activated access.
- [ ] Purchase an individual file, mock test and quiz through the new payment path and verify each product grants access.
- [ ] Verify rejected payments, cross-user order access, wrong amounts, wrong currency, duplicate callbacks and signed webhook retries.
- [ ] Verify refunds and cancelled or failed orders produce the intended entitlement and ledger state.
- [ ] Verify an existing paid customer retains promised access during cutover without importing their record.
- [ ] Verify fresh checkout routes all new payments and dashboard entries through the new commercial system.

## PlansX and Package Maker

- [ ] Create, edit, duplicate, activate, deactivate and archive plans from the visual admin UI. Reload and confirm each change.
- [ ] Create, edit, duplicate, activate, deactivate and archive packages from the visual admin UI. Reload and confirm each change.
- [ ] Verify selling price, original price, discount and supported validity periods against customer display, checkout and applied entitlement dates.
- [ ] Verify package search, category selection, individual selection and bulk selection from the actual catalog.
- [ ] Verify customer previews for plans and packages reflect the active saved configuration.
- [ ] Verify Gemini creates and edits plans in English, Hindi and Hinglish and asks for clarification when needed.
- [ ] Verify Gemini creates and edits packages in English, Hindi and Hinglish and asks for clarification when needed.
- [ ] Verify Gemini subscription-grant proposals require a resolved customer and explicit admin confirmation, and never directly issue access.
- [ ] Verify Gemini sends only the entered instruction, resolves real catalog names locally and cannot save, invent content IDs or bypass payment.
- [ ] Verify unsupported benefits are unavailable to purchase and the UI tells administrators which options are unavailable.
- [ ] Verify old plans routes redirect to the new storefront and legacy commercial writers are retired after cutover.

## SubscriptionX lifecycle and benefit enforcement

- [ ] Verify activation, start date and expiry date after captured payment. Repeat with a free plan and an authorized admin grant.
- [ ] Verify renewal extends the selected subscription, preserves concurrent grants and does not double-extend on repeated payment callbacks.
- [ ] Verify expiry revokes only the expired scope across files, exams, packages, downloads and ads.
- [ ] Verify cancellation and cancellation of any offered auto-renewal. Confirm which access survives until expiry.
- [ ] Verify upgrades, downgrades and overlapping active subscriptions with independent validity and scope.
- [ ] Verify admin extensions, revocations and access grants with audit history and server-only authorization.
- [ ] Verify purchase and subscription history against real payments, renewals, cancellations and refunds.
- [ ] Verify a manually created plan combines supported benefits without a code change. Repeat with a Gemini-generated plan.
- [ ] Verify both plans activate the same advertised combinations after purchase and renewal and lose only their own benefits at expiry.
- [ ] Verify public PDFs remain accessible and protected PDF reads require the correct active grant.
- [ ] Verify read-only grants deny download. Verify download-enabled grants actually deliver the file.
- [ ] Verify package grants cover only their configured files, folders, exams, categories, subjects and other supported premium content.
- [ ] Verify a purchased category does not unlock unrelated categories. Repeat with a subject and a single content item.
- [ ] Verify file wildcards cover files only and mock/quiz wildcards cannot grant sitewide access.
- [ ] Verify full-site plans cover all advertised resources and ad-free plans suppress ads on home, blogs, current affairs, files and exam transitions.
- [ ] Verify excluded resources, usage restrictions, and advertised university exam and current affairs benefits. Keep unsupported combinations unavailable for sale.
- [ ] Keep folder selling disabled until the reviewed membership import matches the existing hierarchy. Verify nested membership and denial for unrelated folders before enabling it.

## Secure PDF delivery

- [ ] Verify Firebase session identity, server-owned entitlement and actual file membership before issuing a signed URL.
- [ ] Verify unsigned raw file, view and download URLs, tampered or expired URLs, and cross-mode grants cannot deliver protected bytes.
- [ ] Verify signed-in reading and downloading on desktop and mobile, including range requests, seek, resume, long reads and safe grant refresh.
- [ ] Verify cache headers, direct R2 exposure, existing public file access and legacy paid obligations before deploying the File Worker.
- [ ] Verify administrative upload, list and delete continue to use authorized production paths.

## ExamEngineX

- [ ] Verify admin approval of all questions persists, clears obsolete review flags and permits on-demand explanations while retaining structural validation.
- [ ] Verify paid exam creation, free-to-paid, paid-to-free, price updates and authoritative student checkout after publication.
- [ ] Verify published updates preserve the exam ID, active attempt and results when exam type changes.
- [ ] Verify actual Google Sheet import with config and exam data tabs, exact metadata, questions, options, answer keys and images, and zero Gemini calls.
- [ ] Verify Excel, CSV and manual authoring remain available.
- [ ] Verify direct PDF upload, background processing after tab close, editable holds, clean automatic publication and single-button manual publication.
- [ ] Verify ordinary and scanned PDF inputs, diagrams, tables, KaTeX and fractions in original production workflow.
- [ ] Verify official key and pattern checks, duplicate extraction, dispute handling and final audit only where required by the accepted PDF workflow.
- [ ] Verify configured section names, order, question assignment, positive and negative marks, duration and totals in editor, student UI and results.
- [ ] Verify exam title instead of ID in student and admin pages, results, purchase history, activity, saved content and selectors.
- [ ] Verify normal question/option wrapping and mathematical layout in mock tests, quizzes, previews, results and review at desktop and mobile widths.
- [ ] Verify timer, navigation, mark for review, autosave, active-attempt resume, grading and rollback before switching student routes.

## LoggerX, sitewide analytics and user management

- [ ] Verify UID, actual name and email and search by each in page, search, file, download, saved content, exam, purchase and subscription activity.
- [ ] Verify full analytics against authoritative records for traffic, unique users, file views and downloads, attempts and completions, revenue, conversion, package sales, active and expired subscriptions and content performance.
- [ ] Verify fresh operational activity and analytics contain no historical rows or duplicate events.
- [ ] Verify legacy Google Sheets logger endpoint ownership and archive/remove only logging records and integrations.
- [ ] Verify user search, identity, registration, account status and authorized enable/disable actions.
- [ ] Verify user detail shows subscriptions, expiry, purchases, packages, entitlements, activity, exam attempts and results.
- [ ] Verify customers cannot mutate admin role, payment status, subscription or access via direct client calls or Firebase.

## TemplateStudioX and InstaPublishX

- [ ] Verify template save, reload, save-as, rename, duplicate, archive and default by category.
- [ ] Verify category-specific fields and sections come from actual content, support reorder and visibility, and skip empty sections.
- [ ] Verify visual field insertion, live preview and styling controls on mobile and desktop.
- [ ] Verify all article image sources, fallback behavior, layout, sizing, crop, opacity, overlay and final render.
- [ ] Verify saved default templates are used in automated category detection and carousel rendering.
- [ ] Verify thumbnail and full-size previews, select-all and multi-select, removal, undo, drag reorder and persistence after reload.
- [ ] Verify upload, replacement and single-slide regeneration preserve the rest of the carousel.
- [ ] Verify approved slide order through scheduling and actual Instagram publication across supported categories.
- [ ] Verify removed assets do not reappear or get published and cleanup preserves referenced Cloudinary assets and already-published posts.

## Release and preservation

- [x] Preserve the live public SEO discovery release on main and Vercel.
- [ ] Verify all requested SEO routes and canonical metadata, exam/file categories and tags, public thumbnails, university/course/subject pages, structured data and sitemap updates without exposing protected content.
- [ ] Confirm user accounts, files, folders, exams, questions, articles, templates, posted content and existing automation still work.
- [ ] Prepare backups and rollback checkpoints for each service being changed.
- [ ] Apply and verify required Firebase rules, database migrations and Cloudflare Worker changes in release order.
- [ ] Merge verified changes into GitHub main, verify the Vercel production deploy and complete the signed-in smoke check.

## Current evidence

- Local SubscriptionX checkout tests show a typed file wildcard grants file
  reads without enabling downloads or quizzes. Global ad-free access is issued
  separately and disappears on expiry. Checkout rejects unsupported exclusion
  rules and folder products while their guards are active.
- Other local checks cover captured payment state, duplicate activation,
  category/package access, signed PDF byte ranges, and attempt versioning.
  Those checks do not close the corresponding production items above.
 - Cloudflare fresh Worker a0d672b7-8409-4742-a555-05bc1ea055c8 returned 401 without authentication, 200 with zero plans for authenticated catalog, and 503 for checkout. Live exam sitemap returned 200.

- Live controlled checkout preparation: the isolated Worker saved a hidden INR 1
  plan and package, resolved the designated Firebase account, returned the plan
  only to that account and denied a different account before order creation.
  The catalog binding served 833 files, 23 mock tests and 64 quizzes. D1 still
  held zero orders, payments and entitlements. The concurrent-order test uses
  mocked Razorpay and verifies one gateway order. Live capture and renewal stay
  unchecked. Never start a verification order from an automated probe.

### Handover evidence — 7 December 2026 IST

- Application checkpoint `41e4ea0`; Worker `onlibry-subscriptionx-fresh`,
  version `bafe25de-b237-4e5c-92ff-a9214335ded1`. The INR 1 plan
  `plan_release_verification_1` was created for the designated Firebase
  account. Trusted-gateway verification showed the plan only for that
  account and returned 404 to an unrelated account before order creation.
- Fresh isolated D1 had zero orders, payments and entitlements at handover.
  No financial transaction of any kind was initiated. Public checkout and
  folder sales are disabled. The protected
  [preview](https://onlibry-react-at99abs05-onlibrys-projects.vercel.app/subscriptionx)
  returned an empty signed-out plan list. Signed-in browser and payment
  acceptance items above remain unchecked.
- Latest observed secret names on the fresh Worker did not include
  `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` or `RAZORPAY_WEBHOOK_SECRET`.
  Use the existing live pair and a separate webhook secret. Webhook endpoint:
  `https://onlibry-subscriptionx-fresh.mdhabibul12212141.workers.dev/?action=razorpay_webhook`.
  Events: `payment.authorized`, `payment.captured`, `payment.failed`,
  `refund.created`, `refund.processed`. Confirm the binding names and
  webhook on the exact Worker before inviting the designated account to pay.
  No automated order, payment, manual capture or refund is authorized.
- Existing production remains at the safe frontend source checkpoint
  `878709d`. The handover is documentation only. Capture, automatic activation,
  paid benefit enforcement, renewal and expiry remain unverified.

### 7 December 2026 IST — Restricted Live checkout preparation

- Application checkpoint `41e4ea0`, continuation checkpoint `dda3534`; no application source changed. Rollback tag resolves to `878709d`.
- Razorpay accepted the new Live API pair (read-only webhook list, HTTP 200). The exact fresh endpoint is active with all five required events. No other webhook was listed by that query.
- Installed the three Razorpay bindings on the isolated, public-checkout-paused fresh Worker. Active version `1c98710b-56b5-4ca4-af71-baee04e94a03`. Deployed endpoint rejected an invalid signature (401) and accepted a synthetic, correctly signed unknown-order event (200).
- Remote fresh D1 showed zero orders, payments and entitlements. No order, charge, capture, or refund was initiated.
- Vercel reported protected preview `dpl_8BM7kzwUM9X1BbNH6XKcjwpJnEQH` Ready and production alias on newer deployment `dpl_3o6TbNJmjq21aj75x2qd3MEdArb9` Ready. Public sitemap returned 200 in 3.62 s on one request.
- SubscriptionX, ExamEngineX smoke/parser, AdsManagerX config/GPT and production build passed locally. Legacy Vercel and legacy Worker credentials were left as configured pending retirement or a server-side checkout pause.
- Next: use the protected preview and designated Firebase account for the owner-led ₹1 payment. Then reconcile Razorpay capture, authenticated webhook receipt, D1 records, account and admin views, idempotency and actual entitlement enforcement before cutover.

### 7 December 2026 IST — Gemini walkthrough checkpoint

- The owner clarified that the ₹1 payment has not been made. Both commerce databases had zero orders, payments, subscriptions and entitlements. Razorpay had no recent charge matching this run. An older captured ₹1 payment from April 2025 was unrelated.
- Preview changes trim the Firebase client API key and use a structured Gemini response. The PlansX draft can link one exact package for requested benefit scopes without sending catalog data to Gemini. Package Maker exposes typed file, mock and quiz scopes. New plans and packages default to hidden.
- Google Models API returned 200 with the authorized credential. Real Gemini generation through the application code returned the requested ₹1, one-day plan with PDF read, paid mocks, paid quizzes and ad-free access, with PDF downloads excluded. It also returned a separate package draft. Both passed local validation against fixtures. Browser generation, persistence and entitlement checks remain open.
- Scoped Gemini and fresh Worker settings to the upgrade Preview branch. Candidate preview deployment `dpl_CkdMigC9VP6ghEHQWYHBMPkecyDZ`. Production was not promoted. Never invite a payment until the new hidden plan, signed-in preview and actual benefit delivery are ready.
- Public HTTP checks used three requests per route. Median wall times in seconds: homepage 0.230, sitemap 0.262, mocks 0.271, quizzes 0.238, pricing 0.298, SubscriptionX 0.241. Each returned HTTP 200. Retired create-order endpoint returned HTTP 410. These timings exclude browser rendering and authentication.

- Replacement preview `dpl_CNvGHjieXLebTG8mk3Uu7g3HxRHy` is Ready behind Vercel authentication, but its SubscriptionX API still fails Firebase Admin private-key parsing. Firebase login has not authorized its hostname. Automated approval review declined the domain and preview admin allowlist changes pending explicit owner approval. The browser demo and any payment remain pending.
- Next: repair the preview-only Firebase Admin configuration and confirm the administrator. Deploy a fresh protected candidate, authorize only its exact approved sign-in hostname and test signed-out API denial before opening the admin walkthrough. Verify the secure PDF and paid exam paths in isolation before activating a new restricted checkout. Existing legacy integrations still hold obsolete values. Keep new credentials out of legacy writers until their checkout is explicitly paused or those writers are retired.

- Git-triggered protected preview `dpl_FXsXMAJ2MgQuLXiP5imhNsWvAbKR` from `db3d708` is Ready. Added its exact hostname to Firebase Authorized Domains with owner approval and verified all existing entries remained present. Preview-only Firebase Admin settings now initialize, the signed-out storefront returns an empty plan list, and signed-out admin requests are denied.
- Opened both live admin editors. The browser session display name did not match the configured, existing verified Firebase administrator. The exact PlansX instruction was submitted, and the API rejected it at admin authorization, before contacting Gemini. No catalog writes or orders were made. Continue with the approved admin sign-in, then generate and save the hidden plan in the visible browser.

### Visible Gemini walkthrough and restricted storefront — 7 December 2026 IST

- In protected preview `dpl_FXsXMAJ2MgQuLXiP5imhNsWvAbKR` on `db3d708`, the authorized admin saved hidden package `pkg_25da7ccd05fa`, sent the owner's exact instruction from PlansX to live Gemini, applied the returned proposal, saved hidden `24-Hour Premium Plan` (`plan_6bb749b1094d)), and verified price, one-day validity, package, included benefits and PDF download exclusion after browser reload.
- Package Maker also used live Gemini to resolve A Course of Pure Mathematics to an actual catalog resource. Edited the resulting hidden package `pkg_34d79d7bbee2` to ₹6 and three days, saved it and verified it after reload. Saved and reloaded a separate hidden hand-created plan `plan_06bdc1c65e38` using that package.
- Active isolated Worker `f785f95a-6fc7-4f82-9dfc-310f07ea4bd9` points the restricted checkout at `plan_6bb749b1094d`; the designated account saw the ₹1 customer card. Signed-out and unrelated-account catalog checks did not show it or the previous test plan. Public checkout remained paused. D1 confirmed both new plans were hidden, the verification package had ad-free enabled and downloads disabled, and order count was zero.
- Payment handoff is pending benefit readiness. The same preview returns ExamEngineX student cutover disabled. The signed-file Worker is not deployed and the preview still uses legacy file URLs. The storefront card displays included benefits; the exclusion was verified in the saved admin record. Finish the isolated paid exam and signed-file validation before asking the owner to pay, then collect evidence for capture, webhook delivery, automatic activation and all benefits. Preserve existing production routes and historical obligations.
- Local storefront follow-up in src/pages/SubscriptionXPage.jsx renders saved excluded benefits on plan cards. Production build passed. This UI follow-up is not on the currently open protected preview.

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

### Restricted checkout opening failure — 7 December 2026 IST

- The owner attempted to open Razorpay Live Checkout from the protected benefit preview and saw a merchant-side checkout error. Fresh D1 retained one created ₹1 order for `plan_6bb749b1094d`. Razorpay independently reported 100 paise due, 0 paid, 0 attempts and 0 payment records. No capture, fulfillment, webhook or refund occurred.
- Preserve the one existing order. Verify the merchant website registration for the exact checkout origin in Razorpay before the owner retries; the reported approved domain was onlibry.in. Origin mismatch is a leading hypothesis until the dashboard or provider confirms it. No new order was initiated.
- The independent catalog/asset fix from `f2f6299` is Ready in `dpl_3qgiy9tcA9FhpL9TyDgZfCE3ewCd`; /mock-tests, /quizzes and /subscriptionx all serve its own identical Vite entry asset. Production was not promoted.

### Approved-domain restricted checkout — 7 December 2026 IST

- GitHub main is `4f2034f`, Vercel Production `dpl_2NH9KFHKzrN5wNB4Cn7yBnBJEXdq` is Ready and serves onlibry.in. Previous deployment `dpl_3o6TbNJmjq21aj75x2qd3MEdArb9` is the Vercel rollback checkpoint. Fresh Worker `67cd58a2-7ca6-4cbc-baf3-057da551393c` retains existing-order-only protection when requested by the approved-domain route.
- The onlibry.in verification entry uses the fresh verification Worker only for the exact hidden plan and previously designated Firebase account. Public checkout creation is paused. The normal student routing, production file Worker and Firebase rules were not switched.
- Read-only production checks returned HTTP 200 for home, mock and quiz catalogs, files, sitemap and the verification storefront. The signed-out verification catalog API returned HTTP 401. The local production build and SubscriptionX, payment rules, PDF, ExamEngineX and AdsManagerX checks passed.
- Next: the designated account opens https://onlibry.in/subscriptionx?verification=1 and personally retries the existing ₹1 order. Verify actual capture and fresh ledger/entitlement activation in the protected verification environment before public commercial rollout. No payment, replacement order or refund was initiated by the agent.
- Preservation checkpoint: see the top of HANDOVER.md for the verified production deployment, unfinished backup, rollback tag and exact continuation. Payment verification is paused by owner request.
