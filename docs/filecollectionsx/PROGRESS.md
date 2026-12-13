# FileCollectionsX

## Books backlinks (13 December 2026)

Migration 0023 adds an index in the existing Books database for published book-to-collection links. Books-enabled collection detail pages display those links after the collection loads. Local tests cover unpublication and existing collection prices and membership. Hosted verification is pending.

## Admin recovery and checkout activation (12 December 2026)

Collection quotes distinguish the emergency pause from disabled individual file sales. The owner authorized public checkout. The live checkout flow still requires a signed-in user and the verified quote and ownership checks.


## Production infrastructure and security (12 December 2026)

Release the authenticated Saved Files client and gateway before activating the Catalog guard. The file-admin client uses its existing Firebase-authenticated endpoint.

## Gateway credential rotation (10 December 2026)

File Delivery `FILE_DELIVERY_SECRET` and Catalog API `ADMIN_SECRET_KEY` were rotated in place. Both Workers accept the previous value and their deployed `*_NEXT` overlap bindings, so outstanding signed PDF links, in-flight reads and the Catalog Sheets sync keep working. The caller `onlibry-web` holds the new values; the old values were not retired. See the [rotation plan](../CLOUDFLARE_MIGRATION.md#gateway-credential-recovery-and-rotation-plan).

## Cloudflare preview quota handling Phase 3 (10 December 2026)

Protected PDF rendering now uses the shared single-session budget. Capacity failures return a temporary response with `Retry-After`. Access checks, page locking and the lightweight vector sample path remain in place. The authenticated staging delivery checks still require the matching gateway secrets and isolated accounts. See the [Phase 3 report](../CLOUDFLARE_MIGRATION.md#phase-3-verification-10-december-2026).

## Cloudflare rendering Phase 2 (10 December 2026)

SubscriptionX now selects the Browser Run PDF raster implementation under Workers. Local fixtures matched the native preview dimensions, rejected locked page positions, and preserved the compact sample layout. Signed webhook replay exercised one entitlement through the actual settlement code against emulated Firestore. The authenticated staging gateway and delivery credentials are still required before cutover. See the [Phase 2 check matrix](../CLOUDFLARE_MIGRATION.md#phase-2-verification-10-december-2026).

## Cloudflare hosting preview (10 December 2026)

The existing library and collection routes are present in the Cloudflare Static Assets preview. Local collection authorization, membership, price and visibility tests pass, and the fixture files sitemap omits paid records. Signed-in saved collections, real quotes and checkout remain staging gates. The preview has no D1 bindings and uses fixture-only SEO data. See the [migration report](../CLOUDFLARE_MIGRATION.md) for the NO-GO decision and continuation steps.

## Deployment check (10 December 2026)

FileCollectionsX and the verified Admin User Manual were regression tested locally for the main release. Live Vercel verification is blocked at a static route by HTTP 402 `DEPLOYMENT_DISABLED`. No D1 reads or production catalog scans were performed.

## Admin handbook integration (9 December 2026)

The owner handbook is available in the local app through **Admin Panel → User Manual**. Update the FileCollectionsX or PDF upload chapter in `docs/manuals/source/handbook.md` when a corresponding admin workflow changes. The HTML route consumes this source and provides a downloadable PDF snapshot.

## Owner documentation (9 December 2026)

The FileCollectionsX and PDF upload chapters are in the consolidated owner manual `docs/manuals/Onlibry_Complete_Admin_User_Manual.pdf`. It includes locally validated collection input and PDF design examples. Runtime and production status were not changed.

## Library and upload refinement (9 December 2026)

Library, collection search, See All, detail lists and Saved Collections share responsive library styles and cards. The old Saved Collections URL redirects to the authenticated Saved Files page. File access badges and paid-file counts use the collection catalog and server quote. Subscription recommendations report newly unlocked paid files. Existing checkout and fulfillment paths are reused.

PDF templates now use the same deterministic browser-worker processor for preview and upload. The processor reserves page margins, applies supported elements, validates page count and leaves the original vector and text streams in place. The original catalog has no bulk reprocessing path. Use an original source PDF for a future reversible version workflow. An 82-page isolated fixture verified page count, all rotations, original text, page numbers and storage retry. Live Razorpay verification is PENDING.

Browser verification captured Library and collection detail views at 360, 390, 768, 1024, 1280, 1440 and 1920px in light and dark modes. Chromium fixtures covered rail navigation, collection search and access filters, signed-in saved collection navigation and removal, the real PDF browser worker, retry after storage failure and catalog reconciliation after an ambiguous result. Poppler and PyMuPDF verified the generated PDF beyond the reader. Release `4b08186` is pushed to main. Production browser checks remain blocked by Vercel HTTP 402 `DEPLOYMENT_DISABLED`.

## Architecture and local verification

Catalog Worker routes are in `catalog-api/file-collections.js`. The additive migration creates collection metadata, indexed normalized tags and file references in the existing catalog database. Membership always joins live files, excludes hidden and inactive files and resolves public prices using the existing shared resolver. Edit revisions prevent lost updates. Catalog deletion cascades membership references.

SubscriptionX migration `0013_file_collections.sql` adds per-account saved collections and projects collection activity through LoggerX. Quotes use fresh catalog data, sale eligibility and existing entitlement rules. Snapshot-priced orders use the existing Razorpay callback, webhook and reconciliation. Verified bulk checkout grants each file individually for reading. Active access is excluded by default and can be included explicitly. Previously purchased files are excluded.

Public library and collection detail, authenticated admin management, XLSX/CSV/TSV/JSON intake, pagination, saved collections, shared recommendation settings, activity and sitemap integration are under `src/pages/FileCollections.jsx`, `src/pages/admin/FileCollectionsAdmin.jsx`, and the existing gateway. Import batches are restricted to ten rows, and a composite order supports up to 1,000 paid files.

Run `node catalog-api/file-collections.test.mjs`, `node subscriptionx/test.js`, `node algorithmx/algorithmx.test.js`, `node lib/currentaffairs-combined.test.mjs` and `npm run build`. The browser fixture is `node algorithmx/browser-test.js` with `ALGORITHMX_TEST_BROWSER` pointing at a local Chromium browser. Additional ExamEngineX, AdsManagerX, catalog query cost, secure PDF delivery, Current Affairs generation and retention, and settlement suites passed.

## Production rollout and rollback

Baseline `4beae7d`. Vercel rollback `dpl_8HSiCZpfkkua1uc1Mc58d6Zm1KS1`. Catalog Worker rollback version `8246bb64-6633-47ec-b274-19f98ec6c486`, SubscriptionX `cc3b3147-ea11-4951-a489-b86f734c4a44`, Blog API `9bc46a22-9bc4-44d4-b713-0e1d446dfd97`. Keep the additive tables, triggers and indexes intact during rollback. The catalog migration verified 3,718 normalized references and a preserved total of 834 visible files. SubscriptionX migration 0013 applied successfully.

Apply the catalog migration with `wrangler d1 execute onlibry_main_db --remote --config catalog-api/wrangler.toml --file catalog-api/migration-file-collections.sql` and reconcile SubscriptionX migrations with `wrangler d1 migrations list onlibry-subscriptionx-db --remote --config subscriptionx/wrangler.toml`. Deploy catalog, Blog, and SubscriptionX to their existing Workers with environment settings preserved. Promote the verified Git release, seed through the admin gateway and compare live membership counts and sitemap URLs. No additional Workers, databases or AI services are required.

## Remaining acceptance

Compare Worker and D1 usage at comparable traffic. The owner confirmed verification of the stored PDFs is complete. Run authenticated exam attempt recovery, reconciliation and rollback with founder approval before staging the local candidate changes. A real collection payment and social post remain outside this verification. Measure production D1 and Worker usage after a comparable traffic window.

## Production release evidence

The initial application release is `40b1f2a`, Vercel deployment `dpl_BW4rvfswZp7WSLLuWiAg22Ni2c3d`. Catalog Worker `4726daaf-5605-480a-a08e-cd8c6ac09fb1`, SubscriptionX `a05c28e4-15cf-4eb8-b046-6cb3ccd5a114` and Blog API `4c291454-2b82-462d-98a1-101120c7ed64` received the updates. Vercel retained 12 API functions. Catalog migration verification found the same 834 visible files.

Validated and seeded 42 rows through the authenticated admin gateway. Thirteen collections were published from clear rules with file matches. The remaining 29 are drafts, including all seven combined-tag suggestions. Each published collection count was matched against its public detail. A mixed collection returned 39 eligible paid files in both guest and signed-in quotes. Production `sub_plans` returned zero rows, so Suggested Plans has no live offers. A local fixture verified exact scoped coverage of two out of four files. Configure plans only with approved prices and coverage.

The signed-in CurrentAffairsX and AutoBlogX read checks returned HTTP 200 after release. Unauthenticated checks returned 401. Signed-in saved collection lookup and collection activity reporting returned HTTP 200. The live ExamEngineX API returned 27 mock tests and 64 quizzes. The guarded student-facing error-state and cache edits remain local.

The prior file price flag discrepancy was confirmed by comparing the stored CUET source metadata with public output. The files Worker now returns an effective zero price when the free flag is authoritative. Original PDF text and dimensions were preserved in a two-page watermark-only upload fixture. Existing storage was not rewritten.

Final frontend commit `7682819` is live on `onlibry.in` and `www.onlibry.in` through Vercel deployment `dpl_8KmQu15banqi3Vd4CaprX7MmW8GS`. Live browser checks passed at 390px and 1366px for the homepage, library and collection detail. Production confirmed the CUET file's effective ₹0 price and public view grant, rejected a guest paid-file view with 401, and included CPGET in the files sitemap. Signed-in collection saving and restoration passed, and the save appeared in the authenticated LoggerX report. The InstaPublishX mode status returned successfully. Production EXPLAIN confirmed a covering index lookup for the CPGET tag. The free CUET PDF rendered on production with zero reader recommendation requests.

See the follow-through below for the MBA plan, draft review and student catalog release checks.


## Production follow-through (9 December 2026)

Published 26 validated drafts for 39 total. TU and the two BTech Year 1 semester collections remain unpublished because the university or matching file membership has no reliable source metadata. The MBA PDF Pass is available at ₹19 for 30 days and covers the present 53 MBA PDFs. The release keeps existing file prices. Historical PDF verification is closed per owner instruction.


The verified production commit is `7a83af4`, Vercel `dpl_Ghyx5BypyDEzZ8yiQx955vz1yRaa`, and SubscriptionX Worker `59af89e2-8e9c-46fb-a9d2-f9cfe506cb91`. If needed, roll Vercel back to the working gateway release `dpl_Fvm1aPwjqBDAXXSYDn7cQgnBgJ4C` and SubscriptionX to `a05c28e4-15cf-4eb8-b046-6cb3ccd5a114`. Preserve the MBA plan, published collections, and skipped-slot state during a code rollback. Live checks confirmed 27 mocks, 64 quizzes, 39 sitemap collections, ₹19 MBA plan, and the next combined slot at 18:00 IST on 10 December.

The latest sampled catalog D1 hour reported 13,145 reads across nine executions for its highest-read query, with a mean query duration of about 2 ms. The sample includes the release and collection review. Use comparable traffic windows for a sustained comparison.
