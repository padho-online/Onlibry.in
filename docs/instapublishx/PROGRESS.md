# InstaPublishX and TemplateStudioX

The local backup checkpoint is codex/backup-insta-upgrade-20261208 at 040aba7. Changes use the existing admin interface, publishing queue, Firestore collections, Vercel API routes, and SchedulerX Worker.

- Template changes are in the template store, shared section planner, browser and server renderers, and TemplateStudioX. The library learns section headings from rendered articles, using normalized IDs. Existing JSON, defaults and versions remain readable.
- Detection changes are in the detection core and existing settings panel. Turning a source on saves a fresh activation time and source baseline. Automatic queue writes validate source settings and the scan lease in the same transaction.
- Carousel changes are in AutoRenderX, approval, and the existing pending-post view. Removal updates the saved order and clears outdated approval. Recent rendered slides use stored recipes to replace only images with affected numbers. Older carousels can be regenerated from source if their embedded numbering needs to change. The undo list protects media it still references.
- Publishing changes are in the existing queue, scheduler API and Worker. New records carry independent outcomes, IDs, errors and recovery state. An ambiguous Facebook publication only performs reconciliation. Cleanup checks platform completion and shared asset references before removing media.
- Facebook remains disabled. The workbook token authenticated as a user and listed the three requested scopes. A derived Page credential matched the Onlibry Page but Meta returned Graph error 10 on the Page feed. Create Content and long-lived automation validity remain unverified. Obtain suitable access for the Onlibry Automation app and Page, verify identity, scopes and read access, then configure the Worker Secret and explicitly enable Facebook. Existing Instagram credentials were untouched.
- Local verification covered the requested ExamEngineX and AdsManagerX checks, a Vite production build, shared template planning and numbered rendering, detection eligibility, all four publishing selections, and mocked Facebook authentication, uploads, ordered attachments and timeout reconciliation. No test posts were published.

## InstaPublishX admin attention badge — 2026-12-08

The desktop sidebar and mobile admin menu show the total Needs attention count above the InstaPublishX icon. The badge uses the same unfiltered count as the post dashboard, refreshes every 30 seconds while the tab is visible, and updates when the post dashboard reloads. The existing admin API returns only the count for this request.

Changes are in AdminDashboard, PostCentricX, instagram-dashboard, and the existing instagram-autorender API. No Worker deployment is required. To verify after release, compare the sidebar badge with the Needs attention total on /admin/instagram and open the mobile admin drawer to check the same count. The previous verified release is 454186f.
