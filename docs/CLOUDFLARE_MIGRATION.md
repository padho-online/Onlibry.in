# Onlibry Cloudflare migration

## Phase 2 verification (10 December 2026)

**Decision: NO-GO for production.** Phase 2 builds on `8c3cad7`. The existing staging Worker runs the Browser Run cover renderer and bundles the portable rendering and protected gateway adapters. Production DNS remains at Name.com and its Vercel addresses. The Phase 1 inventory below records the original baseline.

Phase 2 is deployed as Worker version `6f5a2fea-8bd1-4201-8c70-2a708aae0b51`. All 24 sampled staging HTML and XML responses again matched the `cecbfed` renderer byte for byte using the same feeds and HTML template.

| Check | Phase 2 result |
| --- | --- |
| Blog, recruitment and Current Affairs PNG fallback at `/api/render?og=1` | **PASS on staging.** All three reference comparisons kept 1200 × 630 dimensions. Mean channel differences were 0.76, 0.99 and 1.09 on a 0–255 scale. The native and browser implementations share the layout and Liberation Sans assets. |
| Instagram TemplateStudioX, stored templates and slide renumbering | **PASS local fixtures.** Three browser images were compared to native output at 1080 × 1350. Stored template variables and slide-number recipes matched. The Worker bundle uses the browser implementation. **PENDING** for authenticated staging and full automatic rendering with a real template catalog. |
| AutoRenderX exam notice pages and Current Affairs combined rendering | **PASS** for rendering and combined-flow fixtures. The Worker dependency graph bundles. **PENDING** for a disconnected staging job covering the source fetch, template selection, Cloudinary upload and retry. Staging blocks job mutations. |
| SubscriptionX paid-file preview and PDF compact samples | **PASS local fixtures.** The browser rasterizer preserved protected page selection, JPEG dimensions, sample page count and byte limits. Mean channel difference was 0.07 on the test page. The Worker routes compile. **PENDING** for an authenticated staging grant, protected PDF delivery and sample request through existing services. |
| Word-derived output and raster attachments | **PASS local fixtures** for landscape page geometry, sanitizer and external-image rejection, and raster scaling. **PENDING** for remote DOCX/ZIP intake and font/layout checks across representative source documents. The legacy binary DOC limitation remains. |
| Firebase authentication and authorization | **PASS** for the workbook credential's exact Firebase Auth and Firestore role lookups, and emulated sign-in, admin allowlist, role check and disabled-account rejection. **PENDING** for Google OAuth and signed-in user/admin browser workflows against staging. |
| Razorpay raw webhook and idempotency | **PASS** for invalid staging signatures, bounded raw bodies, signed payloads and the actual settlement implementation with an emulated Firestore. A mismatched amount granted nothing, and duplicate delivery left one entitlement and one ledger entry. **PENDING** for deployed settlement configuration and Razorpay test-account routing. |
| SchedulerX and scheduled publishing | **PASS** for fixture-only authenticated dispatch, preview-origin rejection, idle exit and existing combined-publication guard. **PENDING** for deployed callback migration and rendering budget under real burst patterns. Staging has no cron, and no publishing was triggered. |
| Browser Run cold burst | **FAIL** for consecutive cache misses under the Free launch limit. Spaced stage comparisons and cached requests pass. Production needs a verified strategy to pre-render recurring images and keep cold requests within the quota. |
| Raw SEO and browser regression | **PASS** for metadata, canonicals, structured data, all eight sitemap endpoints, robots, redirects, 404s and 390 px and 1440 px fixture layouts. Production static packaging uses the baseline robots file and keeps the path-specific crawler restrictions. **PENDING** for real production content and Search Console ownership verification. |
| GitHub automatic deployment | **PENDING.** The existing Cloudflare login can deploy the Worker but received HTTP 403 from the Workers Builds API. The GitHub CLI has no authenticated session. |
| Exact production parity and elimination of Vercel runtime | **PENDING.** Production routing and service credentials are still release gates. The remaining `/api/indexx` engines, PDF text extraction in RecruitFetchX, external document fetching, and other authenticated API/admin paths need a full staging pass. |

### Rendering and resource decisions

- Browser Run keeps the existing Canvas drawing, font loading and Chromium print behavior across cover images, carousel layouts and documents. PDF.js runs in a browser with the existing CMaps, fonts and WebAssembly codecs. Static assets, their font files and worker scripts go through the asset binding. Native Canvas and the packaged Chromium executable remain available through conditional Node imports for Vercel rollback.
- SVG alone covers shapes and text but would require a second implementation of layout, text metrics, rich carousel pagination and PDF rasterization. Worker WebAssembly can help with bounded image operations. There is no measured full-quality raster/print path within the Free Worker CPU allowance for every template and PDF workload. The existing backend Workers do not provide native Canvas or a Chromium subprocess.
- Browser sessions are opened only when a render is needed. Child stages share one browser in a request, pages are closed, generated public covers are cached by title and category, and HEAD requests skip Browser Run. A burst of cold cover requests hit the provider session limit. Spaced requests passed. Free allows 600 seconds of browser use per day, three active browsers and one new browser instance every 20 seconds. Daily capacity depends on measured browser seconds per real job and cache hit rate. Do not enable the live job workload based on fixture timings. [Browser Run limits](https://developers.cloudflare.com/browser-run/limits/)
- Cloudflare control-plane inventory confirms **7 Workers**. The existing **4 D1 databases** remain the only databases. This phase performed no production D1 data queries, real payments, social publishes or DNS changes.

### Owner actions and cutover gates

1. In the [Onlibry Worker dashboard](https://dash.cloudflare.com/a0e2edd139e0eeab58b621aaf7d60c3b/workers/services/view/onlibry-web/production), open **Settings → Builds → Connect → GitHub**. Authorize the Cloudflare GitHub App for `padho-online/Onlibry.in` only. Select `main` for the existing `onlibry-web` preview Worker. The build command is `npm run build:cloudflare` and deploy command is `npx wrangler deploy`. Add the approved public Vite build settings. Verify an automatic build while the Worker still has only the `workers.dev` route. [Workers Builds setup](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/)
2. The workbook supplied Firebase service credentials, IndexX settings and SchedulerX credentials. Local configuration supplied a Razorpay key ID under the Vite alias, its server and webhook keys, and the file admin key under the legacy alias. Confirm account and mode before transferring them through encrypted secrets. The named local sources did not supply the matching `SUBSCRIPTION_GATEWAY_SECRET`, `EXAM_GATEWAY_SECRET`, `FILE_DELIVERY_SECRET`, or `CATALOG_ADMIN_SECRET`. Control-plane inventory confirmed the first three on their existing Workers and the catalog counterpart under `ADMIN_SECRET_KEY`. Cloudflare exposes the names only. Recover these from the secure owner source or coordinate rotation at both ends. Feature-specific settings still to confirm include `ADSMANAGERX_ADMIN_UIDS`, `RFX_AI_ADMIN_SECRET`, `FACEBOOK_BRIDGE_SECRET`, and the Gemini provider key. Keep all real payment and publishing secrets out of the preview until the test environment is isolated.
3. Run a disconnected authenticated staging pass through Google OAuth, purchase and ledger fixtures, SubscriptionX, protected PDF delivery, automatic and manual Instagram rendering, and the scheduler callback. Recheck content and SEO parity with authorized snapshots or bounded fixtures. Review cold-render volume against Browser Run quotas and fix any quota failures before enabling the live scheduler.
4. Confirm the cutover artifact has no staging-wide noindex, retain the original robots rules, verify production routes and outbound callback URLs, confirm an exact Name.com backup and Cloudflare Free zone, and rehearse rollback. Request DNS approval only once every critical check passes.

## Phase 1 baseline

**Decision: NO-GO for production.** Baseline `cecbfed`. The Cloudflare frontend preview uses synthetic SEO feeds and serves the existing Vite build. Treat its route and browser checks as staging evidence. Production API, authorization, rendering and scheduled-job parity remain release gates.

- [Cloudflare preview](https://onlibry-web.mdhabibul12212141.workers.dev/)
- [Production hostname](https://onlibry.in/)
- [Cloudflare Worker dashboard](https://dash.cloudflare.com/a0e2edd139e0eeab58b621aaf7d60c3b/workers/services/view/onlibry-web/production)

Verified preview Worker version `f481620c-4d97-43ec-8645-f4f159ab0329`.

## Hosting choice and resource estimate

Workers Static Assets serves compiled HTML, JavaScript, CSS, fonts, images, the PDF worker and the Admin User Manual directly. RenderX builds the ten fixed public HTML documents and the sitemap index and pages sitemap at build time using the existing metadata builders. Static rewrites serve the existing React application on recognized client routes. The Worker handles `/api/*`, dynamic SEO and genuine HTTP 404s. Cloudflare Pages Functions has the same Workers runtime constraints for native code. Workers Static Assets was selected for the asset binding and routing controls in one frontend project. [Cloudflare Static Assets](https://developers.cloudflare.com/workers/static-assets/) · [Pages and Workers capabilities](https://developers.cloudflare.com/pages/migrate-to-workers/)

| Resource | Baseline | After preview |
| --- | ---: | ---: |
| Backend Workers | 6 | 6 |
| Frontend Workers | 0 | 1 (`onlibry-web`) |
| D1 databases | 4 | 4, verified via inventory metadata |
| New D1 bindings, SQL statements and migrations | 0 | 0 |
| New scheduled jobs | 0 | 0 |
| Paid services enabled | 0 | 0 |

The existing Workers are `onlibry-main-api`, `onlibry-blog-api`, `examenginex`, `onlibry-subscriptionx`, `onlibry`, and `onlibry-schedulerx`. Under the Workers Free limits, asset-only requests are free and unlimited. Dynamic handlers share the account's Worker request quota and have a 10 ms CPU allowance per invocation. The preview has approximately 230 assets. The largest asset is the approximately 6.8 MB manual, below the 25 MiB per-asset limit. Exact production API, rendering and scheduler CPU usage is pending. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [Static Asset billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)

The observed Vercel outage is a team-level fair-use block. Per-function Fluid Active CPU data was unavailable for attribution. Code inspection found likely drivers. SchedulerX can make 4,320 to 6,480 endpoint calls per day at its existing two-minute cadence. AutoRenderX performs Canvas composition, PDF rasterization and Chromium document conversion. RenderX used dynamic execution and an HTML-template network fetch for fixed-content routes. The Cloudflare build eliminates fixed-page rendering and that template fetch for the new hosting path. Production profiling must isolate rendering time and idle scheduler costs before enabling the full workload. Existing production scheduler cadence is recorded in `schedulerx/wrangler.toml`.

## Route and integration inventory

| Area | Baseline entry points | Dependency and preservation check | Status |
| --- | --- | --- | --- |
| Homepage and public browse | `/`, `/pricing`, `/files`, `/folders`, `/mock-tests`, `/quizzes`, `/blog`, `/exam-updates`, `/notifications`, `/info` | Fixed RenderX HTML and existing Vite app. Raw metadata checked against the shared baseline renderer. Interactive data and signed-in homepage are pending. | PASS HTML, PENDING data |
| Account navigation | `/login`, `/saved-files`, `/saved-collections`, `/my-subscriptions`, `/subscriptionx` | Firebase Auth popup and account state, Firestore preferences, Catalog saved files, collection bookmarks and SubscriptionX. Login UI verified. Authenticated persistence and callback verification are pending. | PASS UI, PENDING auth |
| FileCollectionsX and search | `/files/collections/:slug`, `/files/search/*`, `/files` | Existing catalog `/api/collections`, `/api/files`, same-origin payment quote and SubscriptionX. Route shell and local collection tests pass. Staging commerce and saved items are pending. | PENDING |
| ExamEngineX and legacy student routes | `/mock-test/:examName`, `/quiz/:quizName`, `/mock-test-results`, `/quiz-results`, `/admin/examenginex`, `/api/exam-engine`, `/api/examenginex` | Legacy D1 and Apps Script/localStorage student flow, ExamEngineX Worker, existing D1, R2 and queue. Unit and parsing fixtures pass. Signed-in admin import, attempts, results, authorization and Word/PDF operations are pending. | PENDING |
| Notification and Info | `/notifications`, `/notification/:id`, `/info`, `/info/:tab`, `/info/habibul`, `/habibul.html` | Catalog notifications and Apps Script. Shell and fixed metadata pass. The checked-in baseline references `habibul.html` but lacks that asset. Its legacy alias requires a verified source or baseline response. | PENDING |
| Blog and recruitment | `/blog`, `/blog/:slug`, `/blog/dashboard`, `/blog/create`, `/blog/edit/:id`, `/exam-updates`, `/api/exam-updates`, `/api/recruitfetchx`, `/admin/recruitfetchx` | Existing Blog Worker, Apps Script, recruit feed and Cloudinary. Article HTML passes with fixture data. Author workflows, Google Sheets and PDF text extraction are pending. | PENDING |
| CurrentAffairsX | `/current-affairs`, `/current-affairs/{articles,daily,weekly,monthly,schemes,reports}`, `/current-affairs/{article,category}/:value`, `/current-affairs/{pdf,quiz,sitemap.xml}`, `/api/currentaffairsx`, `/api/render?engine=currentaffairsx` | Existing Blog Worker feed, D1 and cron. Local daily-cap tests and preview rendered fixture routes pass. Authorized admin actions and actual feed parity are pending. | PENDING |
| Admin shell and manual | `/admin`, `/admin/{upload,files,home,users,algorithmx,user-activity,seo,currentaffairsx,recruitfetchx,adsmanagerx,instagram,examenginex,subscriptionx,notice-feedback,pdf-branding,filecollectionsx,user-manual}` | Existing React routes and generated PDF asset. Anonymous admin redirect checked in a browser. The signed-in admin route, manual download button and protected admin controls require end-to-end verification. | PENDING |
| PDF and TemplateStudioX | `/viewer`, `/viewer/:fileId`, `/api/pdf-fetch`, SubscriptionX view/download grants, templates in `/admin/pdf-branding` and `/admin/instagram` | Existing R2 delivery Worker, Firebase Storage, PDF.js and pdf-lib. Protected-delivery and Range tests pass. The Cloudflare build sends file administration through a same-origin Firebase-authenticated transport and excludes the R2 key from the browser. Multipart upload, listing, deletion and denied requests pass with fixtures. Native sample previews and authenticated live storage remain release gates. | FAIL native preview, PENDING live storage |
| SubscriptionX and commerce | `/api/subscriptionx`, `/api/payments`, `/api/razorpay-webhook`, `/api/create-order`, `/admin/subscriptionx`, `/pricing` | Existing Firestore and Subscription Worker, Razorpay checkout, payment intents, entitlement grants and webhook raw request body. Retired order endpoint still returns HTTP 410. Local payment rules pass. Test-mode order, settlement, replay, refund and webhook signature checks are pending. | PENDING |
| Analytics and AdsManagerX | `/api/loggerx`, `/api/indexx?engine=activity`, `/api/adsmanagerx`, `/admin/user-activity`, `/admin/adsmanagerx` | LoggerX Worker service, legacy activity and AdsManager config. Local delete/filter and ads config/service tests pass. Signed-in event ingress, controls and consent behavior are pending. | PENDING |
| InstaPublishX and scheduler | `/api/instagram`, `/api/instagram-autodetect`, `/api/instagram-autorender`, `/api/instagram-scheduler`, `/admin/instagram` | Firestore queues and locks, Cloudinary, Graph APIs, Facebook bridge, SchedulerX and local rendering assets. Local combined-post and guard tests pass. Native Canvas build fails under Workers. Preserve the existing single scheduler and test with disconnected social fixtures. | FAIL rendering, PENDING scheduling |
| Remaining same-origin gateways | `/api/indexx` and `engine` values `activity`, `adsmanagerx`, `blog-draft-deletion`, `catalog-admin`, `currentaffairsx`, `examenginex`, `examenginex-public`, `loggerx`, `payments`, `recruitfetchx`, `subscriptionx`, `users-admin`, plus `/api/sync-users` | Search Console, Firebase authorization, admin gateway credentials and existing service requests. Full stage dispatch, tokens and safe write contracts remain pending. | PENDING |
| Mobile and PWA | Existing Vite assets, PDF reader worker, browser navigation | Sign-in UI checked at 390 and 1440 px. The baseline tree contains no web manifest or service worker. Full mobile workflows and any external PWA configuration still require environment verification. | PENDING |

All 12 Vercel function filenames, rewrites and crawler restrictions are enumerated in `vercel.json` and `api/`. The frontend additionally calls the catalog, blog, notification and file-delivery Workers directly where it did before. It also calls Firebase Auth, Firestore and Storage, Google Apps Script and Google Sheets, Razorpay, Cloudinary, Google ads and analytics. Production service bindings, origins, callbacks, storage rules and credentials need parity tests before approving the switch. The preview uses a same-origin `connect-src` policy so it cannot issue those browser API reads against production while testing.

## SEO comparison

| Preserved behavior | Evidence | Status |
| --- | --- | --- |
| Fixed route titles, descriptions, canonical URLs, Open Graph and Twitter metadata | Raw HTML comparison on all ten fixed routes | PASS preview |
| Dynamic blog, article, category and catalog metadata | Raw HTML at original route shapes with synthetic feeds | PASS fixtures, PENDING live data |
| Article/WebPage/CollectionPage structured data | Raw preview HTML with synthetic feeds. Canonicals retain `https://onlibry.in`. | PASS fixtures |
| OG image generation | `/api/render?og=1`; part of the native Canvas path | FAIL migration parity |
| `/sitemap.xml`, `/sitemap-pages.xml`, `-blogs`, `-current-affairs`, `-images`, `-exams`, `-files`, `-categories` sitemaps | Actual XML responses including fixture images, categories, exams, files and collections. Paid file excluded. Existing indexed entry set requires a comparison with existing exports or cached production responses. | PASS fixtures, PENDING production |
| `/robots.txt` and `ads.txt` | Preview sets a full crawl disallow and noindex. The production robots template and ad authorization file remain checked in. | PASS preview, PENDING production |
| Legacy Current Affairs PDF and quiz redirects | Actual 301 responses to `/current-affairs` | PASS preview |
| Unknown paths, missing JS, missing API, articles and hidden paid files | Actual 404 responses. Resource existence on React-only paths needs signed-in/live-data verification. | PASS fixtures, PENDING production |
| Search Console ownership and verification | Check DNS ownership records, any external verification HTML, `INDEXX_*` configuration and `/api/indexx` before cutover | PENDING |

Twenty-four deployed HTML and XML response bodies matched `cecbfed` byte for byte when both versions used the same Vite HTML template and public fixture feeds. This check covered all ten fixed HTML routes, six dynamic SEO paths and all eight sitemap endpoints.

## Regression runs

| Run | Result |
| --- | --- |
| Vite production build and Cloudflare preview build | PASS |
| Local and deployed HTTP and raw SEO checks | PASS with synthetic data |
| Desktop and mobile browser renders at 1440 px and 390 px | PASS for the homepage with synthetic content, sign-in screen and anonymous admin guard |
| ExamEngineX import parser and smoke, AdsManagerX config and GPT service | PASS |
| Local catalog query-cost, collection access and pricing, activity filters and deletion, protected PDF delivery and byte Range | PASS |
| File admin server transport and staged anonymous rejection | PASS with fixture and HTTP 401 |
| Preview JavaScript scan against known server credentials in local configuration | PASS |
| Published Admin User Manual asset response | PASS HTTP 200 `application/pdf`, authenticated UI still PENDING |
| Local SubscriptionX commerce and payment rules, Current Affairs daily cap, retention and combined publication guards | PASS |
| Full legacy function bundle on Workers | FAIL on native Canvas |
| Authenticated admin and user flows, live dataset SEO, payment webhook and scheduler migration | PENDING |

## Blocking work and continuation

1. Port native document and image rendering while keeping the same templates, output formats, routes and queue behavior. A Wrangler probe that imports the original route graph fails on the native Canvas `.node` binary. The current implementation also launches bundled Chromium. Evaluate a representative PDF, Word-to-PDF and image batch on Cloudflare Browser Run within the free allowance before selecting it. [Browser Run limits](https://developers.cloudflare.com/browser-run/limits/)
2. The Firebase Admin REST probe initializes in local workerd and bundles to approximately 1.1 MB gzip. Verify token revocation checks, Firestore transactions and timing under load with a fixture environment, then preserve the existing purchase and entitlement transaction semantics. The file administration transport requires the authorized Firebase service configuration, admin allowlist and encrypted `FILE_ADMIN_UPSTREAM_SECRET` matching the existing file Worker `ADMIN_SECRET_KEY`. The preview has no upstream key. Verify the transport with isolated storage before any production write. Rotate the legacy browser-exposed key in coordination with existing clients at release.
3. Vercel's export supplied placeholders for 53 sensitive values. Twenty-five had no value under the same name in the local environment files before applying verified defaults and service mappings. Recover remaining required credentials from their existing provider owners or secure stores, skipping obsolete preview and student cutover settings. Use Cloudflare encrypted secrets for server credentials and only public client configuration for the build. Keeping a backend key under a Vite-prefixed name exposes it to client builds if referenced. Validate the artifact against the local known-sensitive values before upload.
4. Configure GitHub Workers Builds against `padho-online/Onlibry.in` and branch `main` after production eligibility. If the GitHub App installation is missing, use the Cloudflare Worker's **Settings → Builds → Connect to Git**, authorize the single repository, and select `main`. The production workflow remains pending and should gate deploy on the completed compatibility tests. Keep the preview revision in hand for rollback.
5. Reuse existing delivery, Catalog, Blog, Exam and Subscription services. Record the production D1/Workers volume using provider analytics metadata and bounded fixtures, rather than ad hoc production queries. Keep the existing queue and cron controls and verify scheduler signatures without sending a real publishing or payment request.

## Domain cutover and rollback

Public DNS identifies Name.com as authoritative. Cloudflare Workers Custom Domains require a Cloudflare-managed zone. Before requesting approval, export the entire authoritative DNS record set from Name.com and compare it against a staged Cloudflare Free zone. Preserve email, TXT verification, SPF/DKIM/DMARC, MX, CDN and other service records. Inspect DS and coordinate DNSSEC before changing delegation. The apex and `www` records are the only application routes to replace. Attaching Custom Domains for both through the dashboard requires removing any conflicting Vercel CNAME in the staged DNS config. Copy the exact Cloudflare-assigned nameserver pair and DNS records into the cutover request. [Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)

The public lookup observed apex A `216.198.79.1`, `www` CNAME `df532a69a8db0db4.vercel-dns-017.com`, and the Name.com nameservers `ns1crv.name.com`, `ns2nsw.name.com`, `ns3jnr.name.com`, `ns4dls.name.com`. Use the authoritative export to confirm the full rollback record set and exact TTLs. The production Cloudflare zone and certificate have yet to be configured.

After approval and all critical PASS results, activate delegation, confirm SSL certificates for both hostnames and exercise the production routing, crawler, OAuth callback, webhook and signed scheduler checks. Confirm `www` behavior against the baseline before configuring a redirect. Disable automatic Vercel deployments only after the production observation window and leave its project intact. For app rollback, restore the last compatible Cloudflare Worker version. For DNS rollback, restore the exported web records and, if required, the original Name.com delegation and DNSSEC configuration. The existing Vercel suspension means DNS rollback alone cannot recover availability before Vercel restores service.

## Reproduce the preview

Run `npm run build:cloudflare`, then `wrangler dev --local` for local checks. Set `BROWSER_EXECUTABLE` to the browser path and run `node cloudflare/check-preview.mjs <preview-url>` for HTTP plus browser acceptance. Set `BROWSER_EXECUTABLE` only if browser coverage is needed. Screenshots are written to the Git-ignored `.wrangler/onlibry-evidence/` directory. Deploy with `wrangler deploy` using `wrangler.jsonc`, explicitly targeting the one `onlibry-web` preview. This preview configuration has no production route declarations, cron triggers, D1 bindings, or server secrets.
