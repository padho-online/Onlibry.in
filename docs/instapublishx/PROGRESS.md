

## 18 December 2026 — Palamuru Browser Run font fetch timeout fix

Palamuru LLB still timed out after the capacity/retry fixes. Cloudflare Browser Run session history showed its 71.8 s session stayed alive and closed with `NormalClosure` only at our cutoff, so Browser Run did not crash or idle-close. An instrumented render on the real Browser Run binding reproduced the hang right after PDF.js requested the standard font `FoxitSerifBold.pfb`: Puppeteer request interception in `cloudflare/pdf-renderer.js` stopped worker-originated font fetches from continuing. With interception off, both Palamuru pages rendered in 1.56 s. Removed `setRequestInterception` from `cloudflare/pdf-renderer.js` and `cloudflare/pdf-text.js`; the renderer page now sets `connect-src 'self' data: blob:` CSP in `cloudflare/build.js` to keep network connections same-origin, and PDF text extraction closes the page safely. Checks passed: `node --check`, `cloudflare/pdf-renderer.test.mjs`, `lib/render-retry.test.mjs`, `cloudflare/render-queue.test.mjs`, `lib/render-pdf.test.mjs`, `npm run build:cloudflare:production`. Deployed `onlibry-web` production version `a26553d2-316f-4d4d-a8fd-965388d0bf92`. Verified `renderBrowserNoticePages` on the real Browser Run binding rendered Palamuru's 2 pages in 1561 ms. Palamuru, KNRUHS third-year and MGU notices stay deferred until the UTC browser budget reset; no production data was changed.

## 18 December 2026 — University notice render capacity and retry fixes

Follow-up to `d86d7f97-b577-4863-bbb6-43ac02933062`: production still had 3 pending exam notices with `Rendering capacity is temporarily unavailable` (KNRUHS BUMS third year, MGU B.Ed., Palamuru LLB) and 1 failed with `Remote PDF unavailable (HTTP 500)` (KNRUHS BUMS second year). R2 queue state showed 436.7 s of the daily browser budget used and 103 s left; the old reserve rule refused any session unless a full 120 s fit. The 45 s render-session deadline covered PDF page rendering plus template rendering, was reported as capacity (429), and retried the whole render while spending budget. Fixed only the render path: `cloudflare/render-session.js` allows 90 s for Instagram/PDF renders, closes the browser and releases its lease before Cloudinary uploads, uses a distinct `RenderTimeoutError` for local timeouts, bounds browser close waits, and launches with `keep_alive: 120000` so a long PDF page render does not hit Browser Run's 60 s idle close; `cloudflare/instagram-render.js` and `cloudflare/pdf-renderer.js` no longer let a page-close error hide the real render error; `cloudflare/render-queue.js` reserves only the remaining daily budget (minimum 15 s, 585 s of the 600 s free cap), refunds the unused partial lease, and treats timeouts as retryable; `lib/render-pdf.js` retries transient DNS lookup failures (ENOTFOUND/EAI_AGAIN/ETIMEDOUT) up to 3 times; `lib/render-retry.js` and `lib/autorender-core.js` retry capacity errors forever, retry timeouts and transient upstream/browser errors (HTTP 5xx/408/429, DNS, timeout, protocol/target closed) with backoff up to 6 attempts, keep permanent errors failed, and let previously failed posts with retryable errors render again. Checks passed: `node --check`, `lib/render-retry.test.mjs`, `cloudflare/render-queue.test.mjs`, `lib/render-pdf.test.mjs`, required ExamEngineX/AdsManagerX and `npm run build:cloudflare:production`. Deployed `onlibry-web` production final version `8cc64b81-e7a1-424d-aaaf-e06cbcf0c75a`; live `/` returned 200 and unauthenticated `/api/instagram-autorender` returned 401. Live result: KNRUHS BUMS second year rendered successfully (1 part) and automation composed, approved and queued it (1 draft, 1 approval, 1 transfer). KNRUHS BUMS third year, MGU B.Ed. and Palamuru LLB are pending with retryAt `2026-12-19T00:00:00.000Z` (05:30 IST) because the Cloudflare Workers Free browser quota was exhausted by earlier failures; their next automatic retry is after UTC midnight.

## 18 December 2026 — University notice render failure check and fix

Production Firestore check (`instagramDetect`, 1240 docs) showed 6 failed exam posts and no `Unsupported notice host on Cloudflare` error. Four KNRUHS posts failed with upstream errors (HTTP 500, DNS ENOTFOUND, timeout x2); the source PDF now returns HTTP 200. MGU Telangana and Palamuru University failed with `Rendering capacity is temporarily unavailable` because `lib/autorender-core.js` stopped deferring render-capacity errors at attempt 5 and marked the post permanently failed. Fixed so capacity/429 errors always stay pending with `retryAt`; other errors still fail as before. Also synced notice download allowlists (`lib/render-pdf.js`: added `kuonline.co.in`, `ouexams.in`; `api/pdf-fetch.js`: added Palamuru, KNRUHS, `mguniversity.in`, `ucwexb.com`). No queue, publishing or other automation code changed. Checks passed: `node --check`, `lib/render-pdf.test.mjs`, `cloudflare/render-queue.test.mjs`, ExamEngineX/AdsManagerX, InstaPublishX fixtures, `npm run build:cloudflare:production`. Deployed `onlibry-web` production version `d86d7f97-b577-4863-bbb6-43ac02933062`; live `/` returned 200 and unauthenticated `/api/instagram-autorender` returned 401. Pending: retry the failed university posts from InstaPublishX; auto-approval is enabled, so a retry may queue publishing.

## 17 December 2026 — Single-platform retry and permanent deletion

Permanent deletion of an Onlibry record now works when one platform published and the other result is uncertain. The admin confirms the Instagram and Facebook history check, and the server accepts `confirmedUncertain` for the internal deletion path. Active publishing still blocks deletion. Uncertain records keep their original reconcile flow elsewhere.

The queue now supports `retry-instagram` beside `retry-facebook`. A job with Facebook published and Instagram failed, blocked or uncertain can retry Instagram only (uncertain needs confirmation first). A job with Instagram published and Facebook failed, blocked or uncertain can retry Facebook, including failed, cancelled and blocked jobs. The retry clears the stale Instagram history marker and resets only the Instagram phase. Local deletion, combined, mode, transfer and API policy fixtures passed; `npm run build` was run. Deployed to production Cloudflare `onlibry-web` version `175a7ca0-8c51-4ac9-aff8-bb8ea42c9c44` (rollback `89311929-a558-49fd-8f39-31c87adc1a8e`); live bundle contains `retry-instagram`.

## 14 December 2026 — Combined parts in Posts

Production web Worker `819ad9e9-a1db-49f4-91fe-7f0a94f25f3c` runs main `a93e285`. Published history showed the December 13 Combined part 2 of 2 and its [Instagram](https://www.instagram.com/p/Dg5p-1pGyt4/) and [Facebook](https://www.facebook.com/571470342726775_122203252052841076) links. Both destination pages rendered. That part published before rollout. At verification there were zero eligible articles and the next saved daily slot was 23:25 IST. For post-rollout publication acceptance, use the next eligible batch and cross-check both permalinks.

Baseline `836d3e2`. The dashboard projects planned and queued Combined parts into the existing Posts filters and Published history. SchedulerX uses the saved Facebook setting for Combined jobs and supports an Instagram-only record's Facebook follow-up when slides remain. Permanent deletion removes internal records and unused media and suppresses regeneration. Active publication or uncertain remote state must settle before deletion.

Changed the Current Affairs mode/planner/combined modules, the dashboard projection and index, scheduler, post deletion, autorender API and Posts UI. Combined planning and Firestore deletion fixtures passed locally. After deploying, verify the Posts filters with a disposable batch and confirm both platform results in an authorized publishing run.

## Admin recovery and checkout activation (12 December 2026)

Fixed Firestore REST serialization for numeric approval and transfer keys. A local transport fixture confirms the approval status write, transfer removal, and timestamp transform use correctly quoted field paths. Existing approval documents require no migration.

Combined Current Affairs checks both the saved mode and the state of the current batch inside the plan transaction. This also applies to empty batches, preventing an overlapping tick from clearing a newer plan.

## Production infrastructure and security (12 December 2026)

SchedulerX production was deployed as `e19b5be2-f7c9-4458-8283-8439ccecd0e4` from baseline `79a17a1`, with its two-minute trigger. SubscriptionX has no pending migrations. The Blog database already has the required Current Affairs tables and indexes.

## Auto-approval save path and Current Affairs mode gate — 12 December 2026

The admin could not save Automation settings; the first body-validated call returned `Invalid auto approval settings`. Root cause was hosting, not validation: `cloudflare/worker.js` dispatched `/api/instagram-autorender` without parsing the request body, so every admin POST reached `api/instagram-autorender.js` as `{}` (the same handler was parsed automatically on Vercel). The Worker branch now reads and parses the JSON body like the gateway/legacy branches, and the handler rejects a missing body explicitly instead of validating an empty object. `lib/autoapproval-core.js` now normalizes the payload (`'true'`/`1`, numeric strings) before the same range checks, and `lib/scheduler-core.js` reads the publish gap/limit from the deployment-aware `instagramDetect[:Preview]/autoapproval-settings` document the form writes.

The saved Current Affairs mode is now enforced in both directions at the real boundaries. `lib/currentaffairs-plan.js` adds `combinedGuardDecision` (the mirror of `individualGuardDecision`), so `lib/currentaffairs-guard.js` blocks a combined part when Individual Post mode is saved at the queue and publish locks; `stopBlockedIndividualTx` cancels it, releases its article claims and preserves published parts. `reconcileCombined` cancels never-published parts while Individual mode is saved and no longer retries them, `cancelPart` also handles failed/blocked parts, and `createPlan` re-checks the saved mode inside its transaction before writing a batch plan. Part capacity moved to the pure, tested `combinedCapacity(pack)` (template slide limit minus cover and closing; still no hardcoded count) and identities remain `currentaffairs-combined:<date>:part:<n>`.

Verification: `node lib/instapublishx-autoapproval.test.mjs`, `node lib/instapublishx-mode.test.mjs`, `node lib/currentaffairs-combined.test.mjs`, `node lib/instagram-post-deletion.test.mjs`, `node cloudflare/api-policy.test.mjs`, `node cloudflare/scheduler.test.mjs`, the four required ExamEngineX/AdsManagerX suites and `npm run build` passed. Not verified: a live signed-in save on `onlibry.in` (needs the Worker deployment) and a Firestore-backed mode switch (no production writes were made).

## Cloudflare admin route audit — 10 December 2026

Found and corrected a local route-policy regression: the Cloudflare Worker policy refused all POST requests to `/api/instagram-autorender`, despite the existing admin interface using POST for render controls, approvals, composition, publishing, template changes and Current Affairs mode. Production now routes GET/POST into the existing API, which verifies Firebase admin access for admin operations and `SCHEDULERX_SECRET` for scheduled ticks. Preview mode still refuses writes even with isolated read-only access enabled. `node cloudflare/api-policy.test.mjs` and the full required repository tests/build passed. No runtime deployment, live setting, render, or social post was performed. Signed-in browser acceptance remains pending; see the [migration audit](../CLOUDFLARE_MIGRATION.md#admin-route-restoration-audit-10-december-2026).

## Cloudflare rendering Phase 3 — 2026-12-10

AutoRenderX and combined Current Affairs persist backoff after a Browser Run capacity failure. The scheduler fixture published one synthetic carousel through the actual queue logic with mocked Meta, including overlapping callbacks and replay. The shared render coordinator batches work without adding an active cron or exposing production publishing tokens. Real staging inputs, downstream media storage and production throughput remain release gates. See the [Phase 3 report](../CLOUDFLARE_MIGRATION.md#phase-3-verification-10-december-2026).

## Cloudflare rendering Phase 2 — 2026-12-10

The Worker build uses Browser Run for template rendering, numbered slide recipes, exam notice pages and Word-derived output. The local carousel test compares three browser images with the native renderer at 1080 × 1350 and verifies that the saved rendering recipes match. The preview has no publishing cron or production social credentials. A disconnected job test still needs to exercise source fetch, template selection, upload, retry and the free browser budget before production. See the [Phase 2 migration report](../CLOUDFLARE_MIGRATION.md#phase-2-verification-10-december-2026).

## Current Affairs Combined Mode Guard, Reconciliation and Admin Redesign — 2026-12-08

## Published record deletion — 2026-12-09

The published detail view lets production administrators remove an Onlibry publishing record after each part and its media cleanup are confirmed. The endpoint preserves minimal platform evidence, rejects uncertain, active and combined publishing, and suppresses rediscovery after deletion.

- **Server-Side Publishing Guard:** Fixed live individual publishing bug in Combined Mode. In `lib/currentaffairs-guard.js`, `lib/currentaffairs-plan.js`, `lib/scheduler-core.js`, and `lib/autopublish-core.js`, an authoritative transactional check at the publishing lock cancels automatic individual Current Affairs jobs and releases article claims to future combined batches. Manual publishing remains available unless claimed by a combined part.
- **Production Database Reconciliation:** Ran `reconcileIndividualCurrentAffairs()` against production Firestore: stopped 1 legacy queue job, released 40 article claims for combined aggregation, safely held 61 previously published jobs.
- **Permanent Post Deletion:** Added secure deletion for Cancelled, Needs Attention, and failed unpublished posts in `lib/instagram-post-deletion.js` and `src/pages/admin/PostCentricX.jsx` with `Trash2` icon, permanence confirmation dialog, exclusive Cloudinary cleanup, and minimal suppression marker.
- **Current Affairs Mode Redesign:** Redesigned `src/pages/admin/CurrentAffairsModeX.jsx` using Onlibry's admin design system: active mode selection cards (Combined Post Recommended vs Individual Post), IST time picker, detailed scheduler & pipeline status block, pending article counter, and responsive recent parts cards.
- **Verification:** `node lib/currentaffairs-combined.test.mjs` passed (including 1, 8, 9, 16, 21 fixtures, guard decisions, publication evidence).


- Template changes are in the template store, shared section planner, browser and server renderers, and TemplateStudioX. The original dynamic registry was superseded by the fixed list below. Existing JSON, defaults and versions remain readable.
- Detection changes are in the detection core and existing settings panel. Turning a source on saves a fresh activation time and source baseline. Automatic queue writes validate source settings and the scan lease in the same transaction.
- Carousel changes are in AutoRenderX, approval, and the existing pending-post view. Removal updates the saved order and clears outdated approval. Recent rendered slides use stored recipes to replace only images with affected numbers. Older carousels can be regenerated from source if their embedded numbering needs to change. The undo list protects media it still references.
- Publishing changes are in the existing queue, scheduler API and Worker. New records carry independent outcomes, IDs, errors and recovery state. An ambiguous Facebook publication only performs reconciliation. Cleanup checks platform completion and shared asset references before removing media.
- Facebook remains disabled. The workbook token authenticated as a user and listed the three requested scopes. A derived Page credential matched the Onlibry Page but Meta returned Graph error 10 on the Page feed. Create Content and long-lived automation validity remain unverified. Obtain suitable access for the Onlibry Automation app and Page, verify identity, scopes and read access, then configure the Worker Secret and explicitly enable Facebook. Existing Instagram credentials were untouched.
- Local verification covered the requested ExamEngineX and AdsManagerX checks, a Vite production build, shared template planning and numbered rendering, detection eligibility, all four publishing selections, and mocked Facebook authentication, uploads, ordered attachments and timeout reconciliation. No test posts were published.

## InstaPublishX admin attention badge — 2026-12-08

The desktop sidebar and mobile admin menu show the total Needs attention count above the InstaPublishX icon. The badge uses the same unfiltered count as the post dashboard, refreshes every 30 seconds while the tab is visible, and updates when the post dashboard reloads. The existing admin API returns only the count for this request.

Changes are in AdminDashboard, PostCentricX, instagram-dashboard, and the existing instagram-autorender API. No Worker deployment is required. To verify after release, compare the sidebar badge with the Needs attention total on /admin/instagram and open the mobile admin drawer to check the same count. The previous verified release is 454186f.

## Fixed TemplateStudioX sections and legacy Plans editor removal — 2026-12-08

Live verification of release 8707bb3 confirmed the 20 section controls and exposed a manual preview bug where the library summary lacked the full saved layout. Browser renderers now load the saved template and reuse its revision for regeneration and upload. The local build and regression checks passed.

TemplateStudioX uses the requested 20 built-in options in order. The old discovered-section registry has no readers or writers in the render pipeline. Saved templates retain designs and settings for recognized sections. Shared mapping groups FAQ and mock-test material and routes unmatched headings to Other Content Sections. Preview, manual and automatic rendering use the same section plan and 10-slide maximum. The legacy Admin Plans tab, route and editor were removed.

This release touches the shared section planner and template store, the browser and server rendering entry points, and the legacy admin route and navigation. The previous verified release is 04de491. Verify the correction on /admin/instagram by opening a saved template and checking all 20 checkboxes and edit controls, then confirm the Admin sidebar exposes SubscriptionX without the former Plans editor. No Worker deployment is required.

## Rich article carousels and unscheduled draft deletion — 2026-12-08

The Archived list and post detail expose Delete Post. Archived jobs linked to the post can be removed from the queue when publishing has never been attempted, including discarded jobs whose approval is invalid. Published and uncertain results remain protected.

Blog and Current Affairs slides use a shared renderer for HTML and Markdown headings, inline styles, ordered and nested lists, tables, captions, and inline images. It uses the saved template body area and the existing 10-slide ceiling. Long articles can require excerpts. Preview and automatic rendering use the same plan.

Generated previews support deleting individual slides and renumbering the rest. The admin can permanently delete an unscheduled post or a standalone queue draft, after confirmation. Pending post deletion removes its database document, recipes, source override chunks, approvals and linked drafts in one transaction. A minimal marker with no source content prevents background detection from recreating the post. Scheduled, publishing and published records are protected.

The prior verified release is 574abae. Files changed include the shared rich article parser and layout, the existing template renderers and preview components, and the existing scheduler and admin rendering endpoints. Local checks use real public article samples and mocked deletion transactions. After deployment, open a published blog and Current Affairs article in the manual studio, render and remove a slide, and inspect the saved pending post menu. No Worker deployment is required.


## Facebook publisher connection repair — 8 December 2026 IST

The production Worker had no Facebook credential or bridge secret. The supplied user token could derive the correct Onlibry Page token directly. Meta reported a valid Page token with publishing scope and `can_post=true`. Its full feed returned Graph code 10, while the Page-owned published-posts endpoint used for reconciliation succeeded. The Worker now checks Page identity, posting capability and the published-posts endpoint.

The Facebook bridge uses a dedicated shared secret. InstaPublishX can verify the connection from Automation settings without publishing or enabling automation, and runs a preflight before saving settings that enable Facebook. Refresh or replace the Page credential in Worker secrets if Meta reports invalid or expired access, then run the connection check before enabling or retrying Facebook.

After explicit owner approval, configured the Onlibry Page credential in production SchedulerX and a dedicated bridge secret on Cloudflare and Vercel. Vercel release f421c23 (dpl_CQoUA1qFwKs1Q94Kmjs2gpgSZ4S6) is live alongside SchedulerX version 672bbf85-cf90-48f8-9241-be6fa8a4ca81. The Worker uses the platform fetch with a string URL and AbortController. Live InstaPublishX displayed Facebook Page connection verified. The verification did not create a post or enable automatic Facebook publishing. To enable future Facebook publishing, use the Facebook checkbox in Automation settings. Review existing queued jobs separately before retry.

## Current Affairs combined publishing mode - 8 December 2026

A dedicated Current Affairs mode now exists beside the existing InstaPublishX automation. The default remains Individual Post, so nothing changes until an admin saves Combined Post in the new Current Affairs mode tab. Current Affairs detection still uses the existing detect/render/compose/queue/Worker path; non-Current-Affairs blog and exam categories are untouched.

Combined posts use one carousel per batch: a DAILY CURRENT AFFAIRS cover with the IST date and Part x of y, exactly one article per middle slide from the saved current-affairs section, and the existing closing slide. The article capacity is the template limit minus cover and closing (10 slides gives 8 articles). Extra articles continue in Part 2, Part 3 and so on. Each part has its own date/part/overview/hashtag caption, stores its article ids, and claims those article records inside the same transaction that creates the queue job. Deterministic source keys (currentaffairs-combined:<date>:part:<n>) and the claims prevent duplicate jobs and duplicate article inclusion on retries or restarts.

Publishing starts only at or after the saved IST time. Before the time the previous day is due so a late run is recovered; after the time the current day is due; late articles stay unclaimed and join the next batch. A 10-minute settings lease keeps ticks single-writer. AutoApproveX, AutoComposeX, AutoRenderX and automatic AutoPublishX transfer skip Current Affairs while Combined mode is active, so the existing per-article pipeline cannot also publish them. Manual approval and manual transfer still work.

Published marking and cleanup are reconciled from the existing queue job: only a queue status of published marks the member articles and stores media id/permalink; failed parts retry up to three times, parts that may have reached Instagram are never retried, cancelled parts release their claims, and Cloudinary media is removed only after every part of the batch is terminal, behind INSTAGRAM_CLEANUP_ENABLED. Switching modes cancels scheduled posts from the other mode and clears their claims; processing jobs are left untouched. A cancelled part can reuse its deterministic queue slot in the same batch, while a published/uncertain part can never be rebuilt. If a saved template's text box is too small for the first summary, the slide is retried with progressively shorter copy instead of failing the part.

Settings live in the existing instagramDetect/currentaffairs-settings document (mode, publishTime, uid, revision, batch plan, lastBatchDate, combinedAt, tick lease). No new Vercel function or Worker cron was added: the tick runs inside the existing POST /api/instagram-autorender?action=compose-tick, which AutoComposeX already calls. Admin API is GET/POST /api/instagram-autorender?action=current-affairs.

Files: lib/currentaffairs-plan.js, lib/currentaffairs-mode.js, lib/currentaffairs-combined.js, lib/currentaffairs-combined.test.mjs, api/instagram-autorender.js, lib/autoapproval-core.js, lib/autocompose-core.js, lib/autopublish-core.js, lib/autorender-core.js, lib/instagram-template-render.js, src/pages/admin/InstaPublishX.jsx, src/pages/admin/CurrentAffairsModeX.jsx.

Verification: node lib/currentaffairs-combined.test.mjs covers metadata detection, 1/8/9/16/21-article plans, time gating and missed-batch recovery, eligibility and floor/cutoff windows, claim-based dedupe, source-key uniqueness, retry/release/never-republish policy, caption limits and summary limits. A local numbered-render fixture rendered a 10-slide carousel with 8 articles on stock-3 without text overflow (caption 905 chars). Existing suites node examenginex/smoke.test.js, node examenginex/parser.test.js, node src/adsmanagerx/config.test.mjs, node src/adsmanagerx/gptService.test.mjs and npm run build passed. No test post was published. The combined tick is wrapped so a render/feed error cannot block the existing compose, approval and transfer phases.

Rollback point: backup/instapublishx-ca-combined-20261208 (882d85f). Deployment status: commit 245dc24 is live in production deployment dpl_9bYWLKWC3Ti36K5f21wBPNAaZfkw on onlibry.in; no Worker deployment was required and Current Affairs mode remains Individual Post until an admin saves Combined Post. Pending: live Combined-mode verification with founder approval of one real batch, and confirmation that the production CAX/Blog API URLs are present for combined rendering.

Note: the legacy Current Affairs source key bug is fixed. Previously approval/compose used currentaffairs:<identity>:<part> but AutoPublishX queued blog:<slug>, so the same article could be keyed twice. AutoPublishX now uses the Current Affairs key and still accepts the legacy key for jobs queued before this release.

## Deletion and mode reconciliation

The admin can delete unpublished posts after cancelling scheduled jobs or draining a render lease. Deletion uses Firestore references, leaves a suppression marker and queues exclusive assets for cleanup. The Combined Mode overview uses a single clock value and queue reconciliation observes the Firestore read-before-write ordering. Use the Firestore transaction fixtures and Combined Mode unit tests for local verification.


## FileCollectionsX recovery (9 December 2026)

Combined mode blocks manual and automatic individual Current Affairs entries in the queue and final publishing lock, including standalone jobs identified by their canonical source key. Uncertain or published records keep their history. The mode and publishing settings were inspected in code and the deterministic suite passed. Production publishing requires separate owner approval.


## Production follow-through (9 December 2026)

The owner skipped the upcoming 9 December 18:00 IST Current Affairs batch only. The production setting recorded that day as skipped before any combined parts existed. Combined publishing stays scheduled for 10 December 18:00 IST. The 18 source articles remain intact. The admin status reports a skipped slot and the next calendar slot.

## Combined Scan Now and source recovery (12 December 2026)

Automation settings hosts Current Affairs Publishing Mode. A manual combined request is stored with the IST date and processed by the current scheduler. The blog Worker exposes the admin-only published-day feed using the existing publication index and a keyset cursor. Existing claims and publication evidence still govern eligibility. A new scan on the same day can add later articles as further parts. University notices use the direct shared feed reader. Blog and individual CA detection use bounded recent feeds. The manual CA studio loads article content by slug on selection.

The previous verified main commit was `db92cea`. Local tests passed for combined mode, auto-approval, deletion safety, scheduler dispatch and publication-day indexing. Verify the signed-in automation dashboard and the scheduler job after frontend and Blog Worker deployment. Do not use an unbounded production scan for acceptance.

## Cloudflare notice file transport (12 December 2026)

The manual and automated notice renderers share the PDF/Word downloader. Workers no longer pass the unsupported custom lookup option to the Node compatibility HTTP client. Native fetch checks the source hosts and redirects and keeps the 4 MiB cap. All six hostnames observed in the live university feed are supported. Existing Google Drive API downloads and Node DNS-pinned downloads retain their paths. Previous verified main commit `6b75ffc`. Verify an affected URL-backed notice render after the frontend Worker rollout. No D1 scan or social post was run.

## Satavahana MBA/MCA notice verification (12 December 2026)

The exact original PDF for *MBA_MCA_CBCS_III SEM Notification_DEC_2026* downloaded successfully through the `0841f7f` Worker transport in local workerd. Both PDF pages rasterized. The signed-in production Manual Studio generated four slides from the original URL with the saved exam template. The Post dashboard record remained in Needs attention with no slides from the earlier failure. Automatic approval and queue transfer were enabled, so the production dashboard retry was left pending to avoid publishing while verifying. No D1 scan, upload, or social publishing was triggered.

## Scheduler stage isolation and Combined source routing — 13 December 2026

Production SchedulerX returned HTTP 200 while the shared compose response contained subrequest-limit errors for composition, Combined planning, approval and queue transfer. SchedulerX now calls each stage through its own signed request. Composition, approval and transfer run in order, and a failed stage is reported independently. Bounded reconciliation and batched Firestore reads keep historical posts out of the hot publishing path. Combined planning and rendering use separate ticks, and renderer assets are reused within a tick.

Combined mode uses published Current Affairs day feeds to complete eligible batches, keeps source records for claims, and excludes pending members from the individual Posts and detection views. The final queue and publishing locks continue to enforce the saved mode. For follow-up, verify the cron summary, the Current Affairs mode view, and a normal platform publication without manually retrying uncertain jobs. Baseline frontend commit `16e3e7e`.
