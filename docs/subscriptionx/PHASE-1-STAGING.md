# Phase 1 staging and reset inventory

7 December 2026. Branch codex/subscriptionx-phase1 based on verified remote main a214d9a. Production release pending.

## Reconciled inventory and deletion ledger

| Store | Inventory | Deleted during this run |
|---|---|---:|
| onlibry-subscriptionx-db | sub_orders, sub_payments, sub_refunds, sub_subscriptions, sub_entitlements and sub_coupon_redemptions each 0 | 0 |
| onlibry-commerce-fresh | sub_orders 1 (created, INR 1), sub_payments 0, sub_refunds 0, sub_subscriptions 0, sub_coupon_redemptions 0 | 0 |
| onlibry-commerce-fresh.sub_entitlements | 9 revoked admin grants, all without an order ID | 9, final count 0 |
| onlibry_main_db.user_purchases | 44 rows with payment references, 16 file and 28 mock test | 0 |
| onlibry_main_db.cart_logs | 163 log rows. This count does not establish the number of open carts | 0 |
| Firestore paymentLogs | 60 documents, 1 success, 48 pending, 7 failed, 4 cancelled | 0 |
| Firestore users | purchasedFiles present in 133 profiles with 26 array entries. purchasedMockTests present in 135 with 26 array entries. purchasedQuizzes present in 133 with four nonempty values and zero array entries. subscription present in 138, with 5 marked active and 133 marked free. One additional field has a trailing space in its name. lastPurchaseAt present in 32 and lastSubscriptionAt in 4. No user subcollections returned | 0 |
| ExamEngineX | exam_explanations and exam_explanation_batches identified. These also represent generated question content and generation work. User-specific historical usage still requires identification | 0 |

Live provider reconciliation remains open. Local Firebase credentials supported the aggregate reads. Vercel CLI sign-in worked, but the accessible environment did not provide a usable live Razorpay credential pair for account-wide reconciliation. The counts above do not establish zero obligations or disputes. The owner reiterated permanent removal. Financial retention applicability and provider reconciliation remain open before clearing the financial records. No new backup or replacement grants. No production files, prices, questions, identities, permissions, provider configuration, Gemini configuration or catalog bindings were edited.

## Foundation changes and evidence

The official file Worker checks the active published catalog row and its price, rejects unknown pricing and verifies operation-bound grants before serving protected bytes. The reader uses the delivery gateway. The exam gateway and file gateway no longer consult legacy Firestore grants. File pricing and admin inputs preserve zero. The SubscriptionX Worker snapshots plans, packages and linked packages at order time, evaluates purchased selectors with exclusions, and validates fixed-term or lifetime durations. Weeks are stored as equivalent days within the existing schema. Months and years clamp to the last valid UTC day. Individual checkout settlement and every remaining legacy consumer still require end-to-end verification.

Application changes: file-worker/delivery.js, file-worker/delivery.test.js, file-worker/worker.js, lib/content-price.js, lib/subscriptionx-core.js, src/components/FileCard.jsx, src/components/FileViewer.jsx, src/pages/admin/FileUploadManager.jsx, src/pages/admin/FilesManager.jsx, src/pages/admin/SubscriptionManager.jsx, src/services/cloudflareFileService.js, src/services/fileService.js, subscriptionx/test.js and subscriptionx/worker.js. Staging configuration: subscriptionx/wrangler.phase1-staging.toml. Migration: subscriptionx/migrations/0004_purchased_exclusions.sql. Tracking files: this report, docs/subscriptionx/PROGRESS.md, TASKS.md and HANDOVER.md.

Seven local suites passed: SubscriptionX, PDF delivery, ExamEngineX smoke and parser, both AdsManagerX suites and payment rules. Production-mode frontend build passed. Isolated Cloudflare staging was created with checkout paused, authenticated gateway and existing catalog service binding. Migrations 0001–0004 were applied only there. Live fixture verified allowed read, denied unrelated paid content, no download or ad-free grant, and denial after expiry. Unauthenticated access returned 401. Staging ended with zero grants, orders and payments.

## Release impact and continuation

The main file catalog contains 833 active published items, all with positive numeric prices. Exactly 504 disagree with their premium flag. Price-based enforcement would make these 504 previously free-flagged files paid. No catalog price edits were authorized or performed. Verify the intended student-facing result with the owner. Confirm live provider obligations, tax-record retention and session stores. Recount immediately before deletion. Complete individual future-purchase settlement, action-level explanation enforcement, staged frontend/desktop/mobile and signed-in end-to-end exam recovery/rollback before promoting main. No production student route, Worker or Vercel release was made. Local in-memory tests discard their fixtures. Production grant deletions are permanent. Application rollback point is a214d9a.

## Phase 1 marking correction, 7 December 2026

Administrator markings determine Free or Paid for files, mock tests and quizzes. Free permits reading or starting an exam regardless of stored price. Paid requires an applicable entitlement. Individual checkout requires a valid positive configured price. Missing or conflicting markings and invalid Paid prices require administrator review. Preserve configured prices when switching markings. Evaluate downloads, eligible advertising and explanations independently. An entitlement personalizes access while preserving the Paid classification.

A read-only live catalog query grouped active published files by is_premium: 504 Free and 329 Paid. All 833 had positive numeric prices. Zero rows were written. Production release remains blocked pending settlement, action-specific explanations, staged browser verification, recovery and rollback, and financial reconciliation. Keep the student cutover pending founder approval.

The corrected local checkout passed all seven baseline suites and the production-mode build. The earlier live staging evidence predates the marking correction. Local settlement validation fixtures cover a captured payment and rejected identity, amount, currency, order and capture-status mismatches. Durable individual entitlement delivery, duplicate settlement and staged end-to-end use still need verification. Preserve the 44 referenced D1 purchases, provider-related Firestore records and unresolved profile obligations until reconciled. No further reset deletions were performed.

The corrected PDF verification Worker deployed as version 60232471-ff0d-4919-b132-9f22ea2618c9. Anonymous HEAD requests against one live published file from each marking returned 200 for Free viewing, 403 for Free download, 403 for Paid viewing and 403 for Paid download. The verification endpoint uses the existing catalog and bucket with file administration disabled. These results cover PDF delivery only.
