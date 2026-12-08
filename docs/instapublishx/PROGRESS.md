# InstaPublishX and TemplateStudioX

The local backup checkpoint is codex/backup-insta-upgrade-20261208 at 040aba7. Changes use the existing admin interface, publishing queue, Firestore collections, Vercel API routes, and SchedulerX Worker.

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
