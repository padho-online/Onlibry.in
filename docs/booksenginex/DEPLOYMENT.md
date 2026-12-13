# Deployment and rollback

Release status is NO-GO. Both feature flags are absent from checked-in production configuration. Existing production routes and bindings retain their settings.

## Local acceptance

1. Run the Books API test against its in-memory SQLite migration fixture.
2. Run the browser test with an installed Chromium executable selected by ONLIBRY_MANUAL_BROWSER. It starts Vite on localhost and intercepts book API calls.
3. For a real local Worker test, apply migrations through 0024 to dedicated local state with Wrangler using the Books migration directory. Start the isolated Worker with BOOKS_ENGINE_ENABLED=true and BOOKS_LOCAL_DEVELOPMENT=true. Build with VITE_BOOKS_ENGINE_ENABLED=true for that environment.
4. A verified, authorized Firebase admin identity is needed to accept the true admin path. The API fixture tests authorization decisions with an injected verifier.

## Release rehearsal

Record the active production Worker version and the remote D1 migration ledger read-only. Confirm the isolated staging database and staging hostname policy before making any staging write. Exercise publish, update, unpublish and withdrawal of access with disposable data. Finish paid entitlement, assets, caching, and full regression work before enabling public flags.

On rollback, disable API access and rebuild with the UI flag absent or roll back to the independently verified prior Worker version. Retain Books D1 tables and version snapshots. A rollback drill must verify that existing student, PDF Files, account and payment routes continue to work.

For disposable local D1 apply the SubscriptionX migrations through 0021 in order. Media and PDFs require the existing RENDER_JOBS R2 binding. Signed-in book decisions use the existing SubscriptionX service binding and gateway. PDF jobs use RENDER_BROWSER and the existing authenticated render-queue route. Set the UI and Worker Books flags only in the authorized test environment. Keep BOOKS_CHECKOUT_ENABLED absent unless exercising checkout against an isolated fixture. Use the existing global checkout pause for the environment. Verify the R2 binding has no public delivery route before loading restricted materials.

Apply 0022 before testing offline packages. Build with VITE_BOOKS_ENGINE_ENABLED=true to emit the offline reader shell and its asset manifest. Verify authorized download, airplane-mode restart, synchronization, account changes, expiry, and online withdrawal. Existing disconnected copies can remain accessible on their device until lease expiry after a rollback.

Apply 0023 for Books discovery and related collections. An enabled public host advertises `/sitemap-books.xml`. Direct reader, offline, saved and search pages should stay out of search indexes. Confirm an unpublished title disappears from collection links, metadata search and sitemap.

## 13 December production reconciliation

- GitHub `main` was independently observed at `a3e36b4b82d06a7b0087cff4550a8cbbe0f98d3d`. The live web deploy was produced from a dirty checkout. The active version does not identify the exact source tree or Vite assets.
- Active Workers were `onlibry-web` at `427edda9-4831-4ccd-bd22-f733521365e1` and `onlibry-subscriptionx` at `dc25ba15-1ed0-479c-9180-621b22f11327`, both at 100%.
- The production D1 ledger ends at `0015_purchase_reservations.sql`. All nine Books migrations from 0016 through 0024 are pending. No `books_*` objects or `book_permissions` columns were present. The schema and ledger audit reported 197 D1 rows read and zero written. D1 reported 2,424,832 bytes at the time of inspection.
- Read-only recovery bookmark at inspection was `00000243-00000000-00005140-2e48e0e73adcee6fc8034ca353e18bc8`. Capture a fresh bookmark immediately before applying any later production release. Bookmarks expire under the [D1 Time Travel retention policy](https://developers.cloudflare.com/d1/reference/time-travel/).
- The homepage, PDF Files, mock tests, quizzes and main sitemap returned 200. The Books SPA shells returned 200, the Books catalog and admin-list APIs returned 503, and the Books sitemap returned 404. The anonymous Instagram attention endpoint returned 401. These requests checked HTTP availability and did not exercise authenticated workflows or scheduled jobs.

## Release order and rollback

1. Finish the open implementation items and authenticated staging acceptance. The existing workers.dev preview policy blocks Books writes. Use an approved isolated environment and approved admin and student accounts. Verify restricted media with the actual R2 settings, hosted PDF rendering through the shared governor, cross-device progress, offline leases and existing product workflows. Complete the rollback drill there.
2. Fetch and reconcile GitHub main. Review the exact commit and confirm both Worker configurations still point to the existing infrastructure. Keep Books checkout disabled. Rebuild frontend assets from the release commit and retain its SHA, build flags and asset manifest in the release evidence.
3. Recheck the remote ledger and the migration prerequisites, then record fresh versions and a fresh D1 bookmark. Apply only the expected pending migrations using `npx wrangler d1 migrations apply onlibry-subscriptionx-db --remote --config wrangler.jsonc`. Repeat the corresponding `migrations list` command and confirm zero required migrations remain.
4. Deploy SubscriptionX before the public Books web activation because SubscriptionX resolves Books decisions from publication metadata read from 0024. The GitHub backend workflow also deploys SubscriptionX after a main push that changes its top-level JavaScript. Complete the D1 migration first and verify the automatic deployment resolves to the same release SHA. Verify the web bundle and the Worker-side Books flag together before checking live behavior. Preserve checkout, Instagram and existing service bindings.
5. Verify the live release as a designated admin and student with isolated records. Record the active versions, SHA, results and D1/Browser Rendering measurements. If regression occurs, disable the Books API and rebuild without the Books UI flag or roll back the affected Worker to the approved pre-release version. Leave additive D1 objects and existing commerce rows in place. A D1 Time Travel restore overwrites live data and requires a separate recovery decision that accounts for every later commerce write.

## Authenticated acceptance proposal

The old ExamEngineX and SubscriptionX staging Workers and their isolated storage were retired. The Cloudflare D1 inventory returned the production ExamEngineX and SubscriptionX databases and no matching isolated staging database. The `onlibry-web` workers.dev hostname belongs to the production Worker. Its host policy refuses Books API writes.

Start with a loopback-only Books candidate using the current source, disposable local D1 and R2, local SubscriptionX decisions and disabled checkout. Confirm that Google sign-in supports the chosen loopback origin. In the acceptance harness, allow the existing Firebase Authentication sign-in, token verification and approved role reads. Block live Firestore profile writes, activity ingestion, live checkout and production gateway calls before opening the browser. The normal app can create a user profile on first Google sign-in, so verify an existing student profile or use the write-isolated harness. Have the owner sign in with their existing admin and separate non-admin Google accounts in separate browser profiles. Exercise authoring, publication, cross-device progress, package decisions, restricted delivery and offline revocation with disposable Books records.

Loopback can validate real identities together with local storage. A hosted Browser Rendering and R2 privacy acceptance remains a separate gate. Use an existing access-restricted hosted environment only after its data bindings are proven isolated. If one remains unavailable, obtain an explicit decision on how to arrange hosted acceptance before any public activation. A version preview on the existing production Worker is not isolated solely because it has a different URL.

The implementation sprint adds local migrations `0025_books_discovery_facets.sql`, `0026_books_module_settings.sql`, `0027_books_continue_reading.sql` and `0028_books_activity.sql`. Include these in the expected pending set once the verified release is prepared. The 0016–0024 ledger observation above predates these additions.

The local harness runs with `node booksenginex/loopback-acceptance.mjs` after injecting the approved admin UID allowlist into the current process. It serves `http://localhost:4179/login` with the existing Firebase Google provider and runs Books over an in-memory database and object store. Only the local Books API is mounted. SubscriptionX decisions use the isolated fixture database, and checkout is disabled. The backend limits Firestore to exact user-role reads. The browser acceptance shell omits global profile initialization and activity ingestion and limits external connections to Firebase Authentication. Keep the service on loopback and use separate browser profiles. The harness does not provision hosted services. Google sign-in requires the Firebase project to already authorize the local origin.

## UI/UX redesign release (13 December 2026)

The redesigned Books UI shipped to the existing `onlibry-web` Worker; no new infrastructure, bindings or migrations were added. Build and deploy:

1. `npm run build:cloudflare:production`
2. `npx wrangler deploy --config wrangler.jsonc` with `WRANGLER_HIDE_BANNER=true`
3. `onlibry-subscriptionx` is unchanged for this release (`283ad629-cc86-439e-946e-54837706f0c8`); deploy it with `npx wrangler deploy --config subscriptionx/wrangler.toml` only when its code or variables change.

Active `onlibry-web` versions in order: `d5969253-a032-4d2c-bedc-19dd595b33c8` (feature enablement and routing fix), `09e9f9f3-1718-4515-a189-2a7dc17c9386`, `c733f209-a115-40f2-ab53-892fbed00f68`, `893bd339-0a02-423c-ac2a-f7344aa97296` (design-system and layout fixes).

Rollback: `npx wrangler rollback --config wrangler.jsonc` or redeploy the prior version. No data changes accompany the redesign, so a rollback only restores the previous Worker script.

Verification limitation: the in-app browser viewport is fixed at 912 CSS px and blocks page zoom and scripted popups, so the fixed-width screenshot set (1920/1536/1440/1366/1024/430/390/360) must be captured manually. The shipped media-query rules and overflow behaviour were audited in the browser as a substitute.
