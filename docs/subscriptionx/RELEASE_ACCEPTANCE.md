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
