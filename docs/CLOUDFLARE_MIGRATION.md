# Onlibry Cloudflare migration

## Admin route restoration audit (10 December 2026)

### Finding and code correction

The 503 text is intentionally emitted by the migration preview guard for stateful routes. `ONLIBRY_READ_ONLY_PREVIEW=true` is explicitly constrained to `ONLIBRY_DEPLOYMENT_ENV=preview`, and it is read-only. It must not be enabled as a production workaround. During route review, a separate defect was found: `/api/instagram-autorender` was rejected for every non-GET request, including legitimate production admin operations already implemented by the handler. The InstaPublishX UI sends POSTs for rendering configuration, approval, composition, publishing, templates and Current Affairs mode. The policy now routes production GET/POST to that handler; its Firebase admin verification and scheduler-secret verification remain authoritative. Preview POST remains refused, including isolated read-only preview. Other non-GET methods remain rejected.

Changed files: `cloudflare/api-policy.js`, `cloudflare/api-policy.test.mjs`, `PROJECT_CONTEXT.md`, `TASKS.md`, `HANDOVER.md`, and this report. No runtime bindings, production records, DNS, Worker or domain settings were changed.

### Verification performed

| Check | Result |
| --- | --- |
| `node cloudflare/api-policy.test.mjs` | PASS: 12 same-origin routes, 14 legacy handlers, and preview-read policy (13 allowed reads); production InstaPublishX POST and preview write refusal asserted |
| Required ExamEngineX smoke/parser tests | PASS |
| Required AdsManagerX config/GPT tests | PASS |
| `npm run build` | PASS; existing large-chunk and ineffective dynamic-import warnings |
| Real browser anonymous control: `GET /api/instagram-autorender?action=attention-count` on the existing Workers preview | PASS: handler returns `{"error":"Admin access required"}`; unauthorized access was rejected |
| Live signed-in admin browser, existing record reads and persistence | PENDING: approved authenticated admin session required; `/admin` rendered blank in the available Edge session |
| Unauthorized admin rejection across modules | PENDING: broad live browser acceptance not performed |
| Production hostname / Cloudflare Worker routing | PENDING: DNS/custom domain and deployment gates remain closed |

### Admin module acceptance matrix

Inventory source: `src/pages/admin/adminNavigation.js`, `src/App.jsx`/`cloudflare/routes.js`, and admin API calls. All page URLs below are the existing Onlibry routes. A policy fix is not evidence that each module's data and workflows have passed end-to-end acceptance.

| Module / page | Data/API surface | Read/write, auth, persistence, browser status |
| --- | --- | --- |
| Admin Dashboard `/admin` | Instagram dashboard, Firebase admin | PENDING; browser and real data not checked |
| Files Management `/admin/files` | Catalog/API, Google Apps Script and Sheets | PENDING; project has pre-existing dirty UI/service files; no changes made |
| Folder Management `/admin/folders` | Catalog/Firestore | PENDING; route not separately present in `adminTabs`; app route and controls require audit |
| FileCollectionsX `/admin/filecollectionsx` | Catalog D1 and SubscriptionX | PENDING; no signed-in browser acceptance |
| Upload `/admin/upload` | Firebase Storage/Cloudinary/catalog | PENDING |
| Homepage Management `/admin/home` | Firestore/Cloudinary | PENDING |
| User Management `/admin/users` | Firebase Auth/Firestore via IndexX | PENDING |
| User Activities `/admin/user-activity` | LoggerX and ExamEngineX | PENDING |
| ExamEngineX `/admin/examenginex` | ExamEngineX D1/R2/Queue | PENDING; local engine suites pass, live admin workflow not exercised |
| Mock Tests Management | ExamEngineX admin APIs / existing student catalog | PENDING; preserve existing production student routes |
| Quiz Management | ExamEngineX admin APIs / existing student catalog | PENDING; preserve existing production student routes |
| SubscriptionX `/admin/subscriptionx` | Firestore and SubscriptionX D1 | PENDING |
| Orders and Payments | Payments/Firestore/Razorpay | PENDING; checkout remains paused; no transactions run |
| AlgorithmX `/admin/algorithmx` | AlgorithmX D1, Catalog and Blog services | PENDING |
| IndexX `/admin/seo` | Firestore, Search Console integration | PENDING |
| CurrentAffairsX `/admin/currentaffairsx` | Blog/Current Affairs D1, Gemini | PENDING; no publish/generation run |
| AutoBlogX / RecruitFetchX `/admin/recruitfetchx` | RecruitFetchX and Blog D1, integrations | PENDING |
| AdsManagerX `/admin/adsmanagerx` | Firestore/AdsManagerX | PENDING; local config/GPT tests pass |
| InstaPublishX `/admin/instagram` | Firestore, SchedulerX, Instagram/Meta | ROUTE FIXED LOCALLY; functionality PENDING; no social publishing run |
| TemplateStudioX (InstaPublishX tab) | Firestore templates, render service | PENDING |
| PDF Template Builder `/admin/pdf-branding` | Firestore/Storage and PDF processor | PENDING |
| SchedulerX (InstaPublishX/tab or controls) | SchedulerX/Firestore | PENDING; no trigger or job run |
| Notifications | Firestore/LoggerX | PENDING; navigation and control inventory needed |
| Website Settings | Firestore | PENDING; identify all entry points and persistence behavior |
| Banners and Sliders | Firestore/Cloudinary | PENDING; Homepage editor entry points |
| Quick Access Management | Firestore | PENDING; Homepage editor entry points |
| Admin Manual `/admin/user-manual` | handbook source/PDF | PENDING browser render; no manual content changed |

### Release status and continuation

This audit does not meet the user's full acceptance criteria. Every operation-level capability (pagination/search, CRUD, publish toggles, templates, uploads, import/export, automation, analytics, and website synchronization) is still PENDING live browser review. Obtain an approved admin browser session as needed, use isolated disposable fixtures for any deletion/write, and avoid production mutations without explicit fixture boundaries. Preserve the production checkout pause and exam cutover settings. Domain delegation, SSL, Search Console confirmation, SEO production verification, Worker build authorization, and measured mixed render behavior remain separate cutover gates. Do not activate production routing until all critical checks pass.

## Phase 5 verification (10 December 2026)

**Production decision: NO-GO.** Phase 5 removes the last runtime blocker between the Workers preview and production parity: Firebase Admin's Firestore client could not execute on Workers at all. It now has a Workers-native transport, the preview Worker holds the production runtime bindings it was missing, and the authenticated staging pass completed. Three release gates remain: Workers Builds authorization, the DNS/custom-domain step, and a measured mixed render day. Deployed staging revision is `83450689-bf70-4c8a-a9af-6083dd64f2ab` (`onlibry-web`); ExamEngineX is `0e94b431-cc8a-42d3-b1b9-97795da279e2`.

### Firestore on Workers: root cause and transport

`firebase-admin` reaches Firestore through `google-gax`, whose REST fallback loads the Firestore descriptors with protobufjs and compiles them with `new Function`. Workers rejects that with `EvalError: Code generation from strings disallowed for this context`, so every Firestore read, write and transaction returned HTTP 502. `ONLIBRY_FIRESTORE_REST` did not help because the REST fallback itself is the failing path.

The replacement is a direct Firestore REST client that implements the slice of the admin API this codebase uses. The Node/Vercel path is untouched and still uses the official SDK.

| File | Responsibility |
| --- | --- |
| `lib/firestore-rest.js` | Service-account JWT (RS256 via WebCrypto) with cached OAuth token, document reads, `runQuery`, `commit`, `beginTransaction`/`rollback`, batches, transactions with `ABORTED` retry, `Timestamp`, value encode/decode |
| `lib/firestore-sentinels.js` | `FieldValue` (`serverTimestamp`, `delete`, `arrayUnion`, `arrayRemove`, `increment`) and `FieldPath.documentId()` markers |
| `lib/firestore-fields.js` | Picks admin classes on Node and sentinels on Workers, so call sites keep one import |
| `lib/firebase-admin.js` | Selects the transport from `ONLIBRY_FIRESTORE_REST` or the Workers user agent; `auth` is unchanged |

Implemented semantics: nested maps flatten into write-mask leaf paths and are rebuilt as maps; `merge` and `mergeFields`; `update` with dotted paths; delete sentinels become masked field deletions; transforms become a second field-transform write, so an update carrying only transforms never sends an empty unmasked update; equality/range/`array-contains` filters, `in`/`not-in`, composite `AND`, `orderBy`, `limit`, `offset`, `select`; `startAt`/`startAfter`/`endAt`/`endBefore` mapped onto the REST `startAt`/`endAt` `before` cursors; document-snapshot cursors expand into ordered field values plus the document-name reference; document-id string cursors become reference values; snapshot shapes (`exists`, `data()`, `get('a.b')`, `ref.path`, `docs`, `size`, `empty`, `forEach`).

Evidence:

| Check | Result |
| --- | --- |
| `node cloudflare/firestore-rest.test.mjs` (15 fixture groups) | PASS: masks, transforms, decode, queries and cursors, batch, transactions, retry, token minting, lazy facade |
| Live contract probe against the real project in a `migrationChecks` scratch collection | PASS: create + `serverTimestamp`, decode, merge preserving siblings, increment + `arrayUnion` + nested update, delete sentinel, equality and range queries, snapshot cursor pagination, transaction `3->4`, batch, missing document, `getAll`; scratch documents deleted (`remaining=0`) |
| Missing composite index | Returns Firestore's own `The query requires an index…` message at HTTP 400; `runQuery` stream errors are unwrapped |
| Worker read path | `GET /api/subscriptionx?action=my_subscriptions` and `GET /api/adsmanagerx` returned 200 with real Firestore data |

Admin writes, payment settlement and scheduler writes are fixture-verified only. Exercising them live would need a production admin identity or a real payment/publish, which the release restrictions forbid; the live probe proves the same transport against the real service.

### Runtime binding parity and staging pass

The preview Worker was missing every Firebase, IndexX, Razorpay, Gemini, CurrentAffairsX, SchedulerX, Instagram and file-admin binding, so the migration would have failed at sign-in. Bindings were installed as encrypted secrets and mirrored into the per-user DPAPI store; values were sourced from the scoped local environment files and the owner workbook, and no value was printed or committed. The authenticated Vercel API returned zero-length/`[SENSITIVE]` values, so it was not used as a source.

| Area | Installed bindings |
| --- | --- |
| Firebase service account | `FIREBASE_TYPE`, `FIREBASE_PROJECT_ID`, `FIREBASE_PRIVATE_KEY_ID`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_CLIENT_ID`, `FIREBASE_AUTH_URI`, `FIREBASE_TOKEN_URI`, `FIREBASE_AUTH_PROVIDER_X509_CERT_URL`, `FIREBASE_CLIENT_X509_CERT_URL` |
| IndexX / admin allowlists | `INDEXX_CLIENT_EMAIL`, `INDEXX_PRIVATE_KEY`, `INDEXX_ADMIN_UIDS`, `ADSMANAGERX_ADMIN_UIDS` |
| Commerce | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `ONLIBRY_PUBLIC_CHECKOUT_PAUSED=true` |
| Content and publishing | `GEMINI_API_KEY`, `CAX_ADMIN_SECRET`, `SCHEDULERX_SECRET`, `INSTAGRAM_ACCESS_TOKEN`, `INSTAGRAM_USER_ID` (resolved from the Graph API, because the workbook stored it in scientific notation), `INSTAGRAM_CLEANUP_SECRET` |
| Service targets | `EXAM_ENGINE_URL`, `EXAM_ADMIN_URL`, `CAX_WORKER_URL`, `VITE_BLOG_API_URL`, `VITE_D1_API_URL`, `VITE_CLOUDFLARE_WORKER_URL`, `VITE_CLOUDINARY_CLOUD_NAME`, `FILE_ADMIN_UPSTREAM_SECRET` |

Authenticated staging pass with a designated non-admin test identity (`staging-verify-20261210`, custom token minted with the service account; refreshed token's `user_id` matches):

| Check | Result |
| --- | --- |
| `my_subscriptions` with no token / tampered token / malformed token | 401 / 401 / 401 |
| `my_subscriptions` with a real ID token, and after securetoken refresh | 200 with real Firestore data / 200 |
| Admin routes with the same token | `catalog-admin` 403, `examenginex-admin` 403, `file-admin` 403, ads config read 200 |
| Protected file without a grant | 403 |
| Public feeds | `/api/exam-updates` 200, `/api/exam-updates?feed=recruit` 200 |

`ONLIBRY_READ_ONLY_PREVIEW` was enabled only for that pass and then removed; the preview is back to refusing stateful routes with 503. The Firestore-backed routes are therefore verified in isolation and stay refused on the public preview.

### Measured rendering capacity

| Measurement | Value |
| --- | --- |
| Cold cover `GET /api/render?og=1` | 7.4 s, 837,396 B PNG (earlier sample the same day: 8.8 s, 836 KB) |
| Cache `HIT` | 0.86 s, identical bytes |
| Free Browser Run budget | 600 s/day; at the measured cold cost that is about 81 all-cold covers (about 68 at the earlier 8.8 s sample) |
| Capacity refusal | One extraction observed `Rendering capacity is temporarily unavailable` while the render lease was held; the queue deferred instead of failing |

The mixed 24-hour claim remains PENDING. The Instagram and Current Affairs pipelines write Firestore queues and can publish, so a representative mixed day cannot be run on the production project without owner approval; the measured cover numbers above are actual, not extrapolated.

### Remaining gates

1. **Workers Builds** — still HTTP 403 with this session and `gh` is unauthenticated. The owner must authorize the GitHub App for `padho-online/Onlibry.in` (Settings → Builds → Connect to Git). This is the only interactive owner action left.
2. **DNS and custom domains** — prepared in [the DNS migration package](DNS_MIGRATION_PACKAGE.md). Zone creation and delegation are not authorized and production DNS must not change yet.
3. **Signed-in production-admin verification** — admin write routes, payment settlement and scheduler writes need a nominated admin identity or an isolated fixture environment.
4. **Measured mixed render day** — PENDING as described above.
5. `EXAM_STUDENT_CUTOVER` stays unset and the production student routes keep their existing D1/Apps Script flow.

## Gateway credential recovery and rotation plan

**Production remains NO-GO.** The four callers were rotated on 10 December 2026 with independent 64-character values under the in-place overlap procedure below. Every receiver continues to accept its existing value, so rollback is a caller-only change, and `SUBSCRIPTION_INTERNAL_SECRET` was not touched. [Phase 4](#phase-4-verification-10-december-2026) records the verified results and versions. The audit paragraphs that follow are the reason the original values could not be read back, and the plan is kept as the record of what was executed.

Audited from `98c96c3`. The attached workbook had no exact or descriptive labels for the four requested gateways. The scoped local search covered 14 Onlibry checkout or recovery roots. Its only candidate was the local ExamEngineX value rejected by the live gateway in Phase 3. The in-memory Vercel production check could read none of the four values. Cloudflare confirmed the receiver binding names. The staging Worker had none of the four caller bindings.

The current Cloudflare credential cannot list account-level Secrets Store metadata. Store secrets are not exportable in either case. If the owner kept encrypted source copies or existing account-level bindings, identify them before authorizing rotation. [Cloudflare Secrets Store](https://developers.cloudflare.com/secrets-store/manage-secrets/)

Local synthetic probes verified the expected authenticated no-D1 responses for ExamEngineX, SubscriptionX and Catalog API, and the File Delivery rejection path. Database stubs recorded zero accesses. The ExamEngineX, SubscriptionX, file-delivery, file-admin and required build checks passed. Control-plane inventory confirmed 7 Workers and 4 D1 databases.

| Missing caller variable on `onlibry-web` | Existing receiver binding and dashboard | Required owner action |
| --- | --- | --- |
| `EXAM_GATEWAY_SECRET` | `EXAM_GATEWAY_SECRET` on [ExamEngineX](https://dash.cloudflare.com/a0e2edd139e0eeab58b621aaf7d60c3b/workers/services/view/examenginex/production) | Retrieve the matching live value from the authorized owner vault. If unavailable, approve adding `EXAM_GATEWAY_SECRET_NEXT` to this Worker and migrating the caller while retaining the existing secret for compatibility. |
| `SUBSCRIPTION_GATEWAY_SECRET` | `SUBSCRIPTION_GATEWAY_SECRET` on [SubscriptionX](https://dash.cloudflare.com/a0e2edd139e0eeab58b621aaf7d60c3b/workers/services/view/onlibry-subscriptionx/production) | Retrieve the matching live value. If unavailable, approve adding `SUBSCRIPTION_GATEWAY_SECRET_NEXT` and moving the verified storefront, LoggerX, entitlement and activity callers. |
| `FILE_DELIVERY_SECRET` | `FILE_DELIVERY_SECRET` on [File Delivery](https://dash.cloudflare.com/a0e2edd139e0eeab58b621aaf7d60c3b/workers/services/view/onlibry/production) | Retrieve the matching value. If unavailable, approve adding `FILE_DELIVERY_SECRET_NEXT` and moving the metadata bearer and PDF link signer together. |
| `CATALOG_ADMIN_SECRET` | `ADMIN_SECRET_KEY` on [Catalog API](https://dash.cloudflare.com/a0e2edd139e0eeab58b621aaf7d60c3b/workers/services/view/onlibry-main-api/production) | Retrieve the **Catalog API** admin value. If unavailable, approve adding `ADMIN_SECRET_KEY_NEXT` on Catalog API and `CATALOG_ADMIN_SECRET_NEXT` on the caller. Preserve the Sheets updater during the overlap. |

The table records the pre-rotation state and is kept because it names the exact receiver bindings used by the executed rotation. The dashboards, binding names and overlap suffixes in it are still accurate; only the "required owner action" column is superseded by Phase 4.

On each Worker, open **Settings → Variables and Secrets** to find the current binding or configure an approved overlap binding. Existing secret values are hidden. Once isolated staging is ready, add the matching caller binding as a **Secret** on [Onlibry Web](https://dash.cloudflare.com/a0e2edd139e0eeab58b621aaf7d60c3b/workers/services/view/onlibry-web/production). Preserve the existing [Vercel environment variables](https://vercel.com/onlibrys-projects/onlibry-react/settings/environment-variables) during overlap. Use the approved secret store or encrypted input for transfer. [Cloudflare Worker secret management](https://developers.cloudflare.com/workers/configuration/secrets/)

### Compatibility requirements

- **ExamEngineX.** The gateway secret authenticates admin operations, activity ingestion, pricing lookups, analytics and the candidate student gateway. It signs source upload grants and guest tokens. Upload grants last 10 minutes. Guest tokens have no explicit expiry. Preserve the original verifier or use an authenticated verification path in the existing ExamEngineX Worker that returns only the verified guest identity. Preserve the UUID and owner hash. Keep the student cutover unset.
- **SubscriptionX.** Leave `SUBSCRIPTION_INTERNAL_SECRET` in place on both SubscriptionX and ExamEngineX. It authenticates `EXAM_SERVICE` with `X-Subscription-Service`. Preserve the existing `EXAM_SERVICE`, `CATALOG_SERVICE` and `ALGORITHMX_BLOG_SERVICE` targets. Configure the explicit SubscriptionX gateway secret for callers that currently fall back to `EXAM_GATEWAY_SECRET` before retiring any gateway value. Preserve the separate Razorpay webhook HMAC configuration.
- **File delivery.** Accept both overlap keys for the `/internal/file` bearer and time-limited PDF signatures. Keep the existing `[file ID, operation, expiry]` signature and the file access checks. Leave at least 15 minutes after the last old link was issued before retiring its verifier. Maintain the file-admin `ADMIN_SECRET_KEY` and its Cloudflare caller alias `FILE_ADMIN_UPSTREAM_SECRET`. The local `VITE_CLOUDFLARE_ADMIN_KEY` is a legacy file-admin input outside this rotation.
- **Catalog.** The caller sends `CATALOG_ADMIN_SECRET` as `X-Admin-Key` for catalog administration and user sync. The Apps Script sample uses script property `ADMIN_KEY` on `/api/sync/files`. The receiver supports a narrowly scoped `CATALOG_SHEETS_SYNC_SECRET`, but the live inventory did not show that binding. Confirm the deployed script's owner and configuration. If it relies on the old broad key, migrate it to the scoped sync key before retirement. Existing public `CATALOG_SERVICE` calls keep their current binding and permissions.

### Rotation order after approval

1. Record active receiver and caller versions and verify the owner-approved scope for each new binding. Generate an independent high-entropy replacement per gateway in the secure owner store. Stage dual-key support on each existing receiver first. Preserve the old binding under its current name because its value is not exportable. Retain authentication, authorization and expiry semantics.
2. Run dual-key acceptance against isolated fixtures with database stubs. For an approved live validation, ExamEngineX's `GET /admin/audit?version=invalid` returns 400 after authentication and before D1. SubscriptionX checks its bearer before returning 400 for a malformed JSON body, ahead of action dispatch. Catalog's `GET /api/admin/health` returns `authorized:true` after the gate and before D1. File Delivery's successful protected paths access the catalog, so use isolated D1/R2 fixtures or first implement an approved pre-D1 authentication-only probe. Run a rejected-key control for each probe.
3. Move one caller at a time to its new overlap key. Verify old and new PDF signatures, HEAD and Range handling, source-upload grants and guest identity continuity. Prove that old and new SubscriptionX callers and the separate internal service binding still work. Verify the scoped Sheets path with local fixtures. Avoid production syncs, payments or catalog reads for validation.
4. If a caller fails, restore its previous version and keep both receiver slots active. Retire an old key only after all callers are accounted for, signed links and upload grants have drained, and guest compatibility is verified where applicable. Obtain separate sign-off for retirement. The [cutover and rollback gates](#domain-cutover-and-rollback) still apply.

## Phase 4 verification (10 December 2026)

**Production decision: NO-GO.** Phase 4 completes the credential rotation and removes the Vercel runtime from the request path in code. It does not authorize DNS. The deployed staging revision is `4b84e269-1242-44bc-8fa2-2435b732fbab` (`onlibry-web`).

| Verification | Status and evidence |
| --- | --- |
| Receiver overlap bindings | **PASS.** `EXAM_GATEWAY_SECRET_NEXT`, `SUBSCRIPTION_GATEWAY_SECRET_NEXT`, `FILE_DELIVERY_SECRET_NEXT` and `ADMIN_SECRET_KEY_NEXT` are deployed. Each receiver accepts the overlap value and rejects a foreign control before any D1 access: ExamEngineX 400/401, SubscriptionX 400/401, Catalog 200/401, File Delivery 200/403. `node cloudflare/gateway-rotation.test.mjs` asserts the same contract from fixtures with zero D1 reads. |
| Caller rotation | **PASS.** `onlibry-web` now holds the new `EXAM_GATEWAY_SECRET`, `SUBSCRIPTION_GATEWAY_SECRET`, `FILE_DELIVERY_SECRET` and `CATALOG_ADMIN_SECRET`. The previous receiver values remain valid and were not retired, so rollback is a caller-only change. `SUBSCRIPTION_INTERNAL_SECRET` was not modified. |
| Live credential self-check | **PASS.** `POST /api/internal/credential-check` returns all four gateways `accepted` with `controlRejected: true`. The route is gated by a separate 64-character secret, resolves before D1 or R2, and returns status codes only. Generated values are held in a per-user DPAPI store under `%LOCALAPPDATA%\Onlibry\WorkerCredentials`; no value is printed, logged or committed. |
| Cutover route parity | **PASS in fixtures.** `cloudflare/api-policy.js` holds the staging-versus-production API decision in one place and `node cloudflare/api-policy.test.mjs` proves that all 12 same-origin API routes from `vercel.json`, 14 legacy handlers and 10 preview reads are served on a production hostname, while staging keeps every existing refusal. The previous build-wide `unavailable()` guard on production hostnames is gone, so cutover no longer depends on a Vercel rewrite. |
| Firebase Google OAuth | **PASS on staging.** The Firebase project already authorizes `onlibry-web.mdhabibul12212141.workers.dev`; the earlier `auth/network-request-failed` was the staging `connect-src 'self'` policy, not a domain problem. The policy now allows the Firebase Auth, Firestore, Storage and Google API origins and still blocks advertising and analytics. The Google consent screen now opens from the staging Worker. **PENDING** for a signed-in account; no test identity has been supplied. |
| Rendering measurement | **PASS for one measured pair.** A cold `GET /api/render?og=1` produced a 1200 × 630 PNG in 8.8 s; the repeat was a cache `HIT` in 0.86 s. At the Free 600 s/day browser budget an all-cold day is roughly 68 covers, so repeated covers must come from cache or the durable queue. **PENDING** for a measured mixed day. |
| Production hostname | **PENDING, owner action.** A `workers.dev` request cannot carry a production `Host` header, so production-hostname routing cannot be exercised until a Cloudflare Custom Domain exists. The policy fixtures are the current evidence. |
| Vercel runtime independence | **PASS in code** for `/api/render`, `/api/sitemap`, the engine dispatcher, the standalone functions, `/api/subscriptionx`, `/api/loggerx`, file administration and the webhook. **PENDING**: `/api/exam-updates?feed=recruit` still returns 503 because RecruitFetchX PDF text extraction was never ported, and no production request has been served. |
| Resource restrictions | **PASS.** Inventory remains 7 Workers and 4 D1 databases. No production D1 query, real payment, social publish, paid activation or DNS change occurred. |

Deployed versions after Phase 4: `examenginex` `f6476422-b24b-4578-bb42-40a401da46a7`, `onlibry-subscriptionx` `b0e7b53d-bfc3-42c6-a066-1dad2b669da5`, `onlibry-main-api` `a6f41232-5a08-4351-bb73-2a9d01a37146`, `onlibry` `40050eeb-af38-484f-ac42-b25a33d4cb30`, `onlibry-web` `4b84e269-1242-44bc-8fa2-2435b732fbab`. `onlibry-blog-api` `a285c760-467b-4954-a64e-95db229a9d6f` and `onlibry-schedulerx` `e8ab4f53-51fe-430a-b587-6bc31c7e69ea` are unchanged. The previous `onlibry-web` revisions `97a175df-2e79-4a65-be3e-a40dab508fc5` and `ca5a262c-2a28-49dc-878f-cbd3e75b6682` remain available for rollback.

### What remains before DNS approval

1. Authorize Workers Builds for `padho-online/Onlibry.in` in the Worker dashboard. The current session still receives HTTP 403 from the Builds API and the GitHub CLI has no session.
2. Sign in once through Google on the staging Worker with a nominated test account and exercise the signed-in user and admin flows. Only the consent screen is verified today.
3. Port or explicitly scope away RecruitFetchX PDF text extraction, then confirm `/api/exam-updates?feed=recruit`.
4. Attach the `onlibry.in` and `www` Custom Domains, export the authoritative Name.com record set, and exercise the production hostname, crawler, OAuth callback and webhook checks against the staged zone. No production D1 scan is needed for these checks.
5. Run one measured mixed render day so the daily Browser Run budget is proven rather than extrapolated.

## Phase 3 verification (10 December 2026)

**Production decision: NO-GO.** Progress is based on Git commit `14b83cd`. The existing Cloudflare preview now uses a durable render coordinator in the existing `buck` R2 bucket. Production DNS and the existing SchedulerX deployment remain unchanged.

The final Phase 3 staging revision is `ca5a262c-2a28-49dc-878f-cbd3e75b6682`. Build, rendering and gateway tests distinguish fixture evidence from live workflows in the status table below.

| Verification | Status and evidence |
| --- | --- |
| Cold render burst | **PASS on staging.** Three distinct cold PNGs plus a duplicate were requested concurrently. All four returned HTTP 200 on the first request. The duplicate and subsequent cache hit matched byte for byte. Fixture covers also passed through the build-time PNG path. |
| Persistence, concurrency, retries and daily budget | **PASS in deterministic fixtures.** Conditional R2 writes serialize admission and lease ownership. Tests cover duplicate jobs, expired leases, transient backoff and budget exhaustion. The simulation completed 5 Instagram carousels, 2 combined Current Affairs renders, 8 PDF previews, 3 Word documents and 30 covers in 23 sessions using fixture durations. **PENDING** for a measured full day of real staging inputs. |
| Author rendering and automatic publishing | **PASS in isolated fixtures.** The actual scheduling code created the child and carousel containers and published once with mocked Meta and local Firebase despite overlapping callbacks and replay. Phase 2 rendering comparisons still cover native-to-browser image parity. **PENDING** for a disconnected staging job covering source fetch, media upload and combined rendering. |
| Scheduler callback | **PASS** for signed staging queue drain, unsigned rejection and the existing dispatch fixture. **PENDING** for a controlled live handoff of the existing SchedulerX trigger. No new trigger was enabled. |
| Razorpay webhook | **PASS on staging** with an encrypted, randomly generated fixture-only key. The valid failed-payment fixture returned 200, tampered bytes returned 400, and a signed captured fixture returned 503 because settlement is disconnected. The actual settlement logic also passed against Firebase emulators with a mocked gateway. **PENDING** for Razorpay test-account webhook delivery and settlement on staging. |
| Firebase and authenticated workflow | **PASS** for emulated sign-in, role enforcement, disabled-account rejection and denied staging requests. **PENDING** for real staging Google OAuth, signed-in admin/user flows, SubscriptionX and private PDF delivery with isolated service credentials. A read-only Identity Platform configuration check confirmed the current Firebase project does not authorize the staging hostname. |
| API routes and provider independence | **PASS** for the legacy-handler bundle with the new read-only preview adapter and provider-neutral deployment setting. **PENDING** for authenticated/API parity and the production write path. The production hostname still depends on Vercel. |
| SEO | **PASS** for desktop/mobile fixture browsing and raw metadata, canonicals, structured data, redirects, 404s, staging noindex and all eight sitemaps. **PENDING** for production dataset and Search Console verification. |
| Gateway credentials | **FAIL** for the local ExamEngineX candidate, which returned 401 on malformed audit-version validation before D1. **PENDING** for the live matching ExamEngineX, SubscriptionX, file-delivery and catalog secrets. |
| GitHub automatic deployment | **PENDING.** Workers Builds returned HTTP 403 with the current session. Existing git pushes remain available. |
| Resource restrictions | **PASS.** Control-plane inventory is 7 Workers and 4 D1 databases. No production D1 data queries, real payments, social posts, paid activation, production DNS changes, or deletion of production data occurred. |

### How the rendering limit is enforced

- Build-time PNGs and the cache bypass Chromium for known covers. Cloudflare Cache and content-addressed R2 results also bypass rendering. The existing lightweight `pdf-lib` path still handles vector-preserving samples that fit the size limit.
- The queue uses only the `onlibry-render/preview-v3/` prefix in `buck`. It uses exact object keys and conditional writes without bucket listings. One durable lease covers browser operations. A single session opens serial tabs for up to two bounded cover batches or one multi-stage document/render request, then closes. No idle browser is deliberately kept open between jobs.
- The coordinator spaces planned launches at least 21 seconds apart, admits at most 48 uncached covers per UTC day and holds at most 24 jobs at once. It reserves a conservative 120 seconds before launch, charges measured duration only after confirmed closure, and stops admitting new sessions when their reservation would exceed 540 seconds. A lease left by an interrupted request is charged conservatively. These limits cover Onlibry jobs using the coordinator. Cloudflare enforces the account-wide 600 seconds and launch restrictions. [Browser Run limits](https://developers.cloudflare.com/browser-run/limits/)
- Capacity failures retain jobs with retry timing. Durable cover outputs prevent replayed work. Existing Firestore AutoRenderX and combined-plan state carries capacity backoff. Interactive protected PDF reads return `503` and `Retry-After` when rendering capacity is unavailable. Private PDF bytes are not put in the public cover queue. The optional signed queue endpoint lets the one existing SchedulerX trigger process deferred covers without adding another trigger. Its live scheduler configuration remains pending.
- Actual staging cold-burst and duplicate tests passed. Request load above the daily allowance must defer or use prebuilt images. The observed burst is not a measurement of production load. Production readiness needs representative render timing, daily demand, and a plan for sustained uncached traffic within the free allowance.

### Remaining owner steps

1. In [Cloudflare Workers Builds](https://dash.cloudflare.com/a0e2edd139e0eeab58b621aaf7d60c3b/workers/services/view/onlibry-web/production), open **Settings → Builds → Connect → GitHub** and authorize `padho-online/Onlibry.in`. The current session cannot manage Builds. Automatic deployment can then be verified on the existing preview Worker.
2. Recover the matching `SUBSCRIPTION_GATEWAY_SECRET`, `EXAM_GATEWAY_SECRET`, `FILE_DELIVERY_SECRET` and the catalog caller's `CATALOG_ADMIN_SECRET` from the secure owner store, or rotate both sides together. The catalog Worker stores its corresponding value under `ADMIN_SECRET_KEY`. Worker metadata exposes names only. Do not copy production payment or publishing credentials to the preview.
3. Select the Firebase project and test accounts intended for the isolated staging acceptance. In that project's Firebase Console, open **Authentication → Settings → Authorized domains → Add domain** and authorize `onlibry-web.mdhabibul12212141.workers.dev` for the staged OAuth flow. Complete the isolated OAuth and API workflows, validate a measured mixed render day, and verify the remaining production endpoints, scheduler callbacks and SEO against bounded fixtures or snapshots. Preserve the [existing DNS backup and rollback plan](#domain-cutover-and-rollback). Production DNS approval comes only after every critical row passes.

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
| OG image generation | `/api/render?og=1` on Browser Run with the shared template; cold 7.4 s and cache `HIT` 0.86 s produced identical 837 KB PNG bytes | PASS measured |
| `/sitemap.xml`, `/sitemap-pages.xml`, `-blogs`, `-current-affairs`, `-images`, `-exams`, `-files`, `-categories` sitemaps | Actual XML responses including fixture images, categories, exams, files and collections. Paid file excluded. Existing indexed entry set requires a comparison with existing exports or cached production responses. | PASS fixtures, PENDING production |
| `/robots.txt` and `ads.txt` | Preview sets a full crawl disallow and noindex. `ONLIBRY_BUILD_TARGET=production npm run build:cloudflare` emits `Allow: /` with the API and file-search disallows plus the sitemap line; `staging` detection in the Worker removes the `X-Robots-Tag` for `onlibry.in`/`www.onlibry.in` only. | PASS preview and build, PENDING production |
| Legacy Current Affairs PDF and quiz redirects | Actual 301 responses to `/current-affairs` | PASS preview |
| Unknown paths, missing JS, missing API, articles and hidden paid files | Actual 404 responses. Resource existence on React-only paths needs signed-in/live-data verification. | PASS fixtures, PENDING production |
| Search Console ownership and verification | The only TXT record is `google-site-verification=oUn3…jIU`; it is preserved in the [DNS migration package](DNS_MIGRATION_PACKAGE.md#staged-zone-import-bind-format). No external verification HTML exists in the tree. Confirm `/api/indexx` after cutover. | PENDING |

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
| Firestore REST transport fixtures and live contract probe | PASS |
| Authenticated staging session with a designated non-admin identity | PASS (`ONLIBRY_READ_ONLY_PREVIEW` enabled only for the pass, then removed) |
| Four-gateway credential check after the binding install | PASS, all `accepted`, control rejected |
| Runtime binding parity for Firebase, IndexX, commerce, content and service targets | PASS, installed as encrypted secrets |
| Authenticated admin and user flows, live dataset SEO, payment webhook and scheduler migration | PENDING (admin writes and payments are fixture-verified only) |

## Blocking work and continuation

1. Rendering is ported to Browser Run and measured for covers (7.4 s cold, 0.86 s cache `HIT`). Still evaluate a representative PDF, Word-to-PDF and Instagram/Current Affairs batch inside the free allowance before selecting the production renderer mix, and complete the 24-hour mixed day that the publishing pipelines make unsafe to run against production data. [Browser Run limits](https://developers.cloudflare.com/browser-run/limits/)
2. Firestore now runs on Workers through the native REST transport verified in [Phase 5](#phase-5-verification-10-december-2026). Preserve the purchase and entitlement transaction semantics when settlement is exercised; keep payment verification fixture-based until a test-mode order is approved. `FILE_ADMIN_UPSTREAM_SECRET` is installed and matches the file Worker. Rotate the legacy browser-exposed key in coordination with existing clients at release.
3. Product bindings are installed (see [Phase 5](#phase-5-verification-10-december-2026)). Keep using Cloudflare encrypted secrets for server credentials and only public client configuration for the build. Keeping a backend key under a Vite-prefixed name exposes it to client builds if referenced. Validate the artifact against the local known-sensitive values before upload.
4. Configure GitHub Workers Builds against `padho-online/Onlibry.in` and branch `main` after production eligibility. If the GitHub App installation is missing, use the Cloudflare Worker's **Settings → Builds → Connect to Git**, authorize the single repository, and select `main`. The production workflow remains pending and should gate deploy on the completed compatibility tests. Keep the preview revision in hand for rollback.
5. Reuse existing delivery, Catalog, Blog, Exam and Subscription services. Record the production D1/Workers volume using provider analytics metadata and bounded fixtures, rather than ad hoc production queries. Keep the existing queue and cron controls and verify scheduler signatures without sending a real publishing or payment request.

## Domain cutover and rollback

Public DNS identifies Name.com as authoritative. Cloudflare Workers Custom Domains require a Cloudflare-managed zone. The records, zone import file, SSL steps, verification list and rollback are now prepared in the [DNS migration package](DNS_MIGRATION_PACKAGE.md); nothing has been changed and delegation is not authorized.

The public lookup observed apex A `216.198.79.1`, `www` CNAME `df532a69a8db0db4.vercel-dns-017.com`, and the Name.com nameservers `ns1crv.name.com`, `ns2nsw.name.com`, `ns3jnr.name.com`, `ns4dls.name.com`. Use the authoritative export to confirm the full rollback record set and exact TTLs. The production Cloudflare zone and certificate have yet to be configured.

After approval and all critical PASS results, activate delegation, confirm SSL certificates for both hostnames and exercise the production routing, crawler, OAuth callback, webhook and signed scheduler checks. Confirm `www` behavior against the baseline before configuring a redirect. Disable automatic Vercel deployments only after the production observation window and leave its project intact. For app rollback, restore the last compatible Cloudflare Worker version. For DNS rollback, restore the exported web records and, if required, the original Name.com delegation and DNSSEC configuration. The existing Vercel suspension means DNS rollback alone cannot recover availability before Vercel restores service.

## Reproduce the preview

Run `npm run build:cloudflare`, then `wrangler dev --local` for local checks. Set `BROWSER_EXECUTABLE` to the browser path and run `node cloudflare/check-preview.mjs <preview-url>` for HTTP plus browser acceptance. Set `BROWSER_EXECUTABLE` only if browser coverage is needed. Screenshots are written to the Git-ignored `.wrangler/onlibry-evidence/` directory. Deploy with `wrangler deploy` using `wrangler.jsonc`, explicitly targeting the one `onlibry-web` preview. The preview still has no production route declarations, cron triggers or D1 bindings; it does now hold the encrypted server bindings the handlers need, while `ONLIBRY_DEPLOYMENT_ENV=preview` keeps stateful routes refused unless an isolated read-only pass is explicitly enabled.

Credential rotation uses three commit-ready scripts. `node cloudflare/rotate-gateway-secret.mjs --gateway examenginex|subscriptionx|files|catalog` stages the overlap binding, stores the generated value in the per-user DPAPI store, verifies the receiver, moves the caller and re-checks the deployed environment. `node cloudflare/credential-check-secret.mjs` creates the separate `CREDENTIAL_CHECK_SECRET`, and `node cloudflare/worker-secret.mjs` holds the shared API helpers. Set `CREDENTIAL_CHECK_SECRET` in the shell from the DPAPI store before running a rotation. Verify the result with a `POST /api/internal/credential-check` carrying `X-Credential-Check-Secret`. Run `node cloudflare/gateway-rotation.test.mjs` and `node cloudflare/api-policy.test.mjs` with no credentials.

## Admin gateway policy follow-up (10 December 2026)

An isolated preview previously refused existing SubscriptionX admin GET actions because the preview policy listed only customer-facing reads. `cloudflare/api-policy.js` now explicitly allows the current admin read action names for GET only. The underlying `lib/subscriptionx-core.js` still verifies Firebase admin identity; mutation actions and unknown actions remain denied in preview. `node cloudflare/api-policy.test.mjs` and all required local suites/builds pass.

Deployment is PENDING. A preview deploy attempt failed because the non-interactive Wrangler process has no `CLOUDFLARE_API_TOKEN`; do not treat the local policy as deployed. The public apex homepage was reachable, and an authenticated browser loaded real Notice & Feedback records without console errors. That is limited evidence and does not verify the apex's serving origin or the rest of the module matrix. All other module workflows, unauthenticated API rejection across modules, persistence, and user-facing synchronization remain PENDING. No write, full D1 scan, payment, scheduled job, publish action, DNS change, or production Worker route change was performed. Keep production cutover NO-GO until critical user and admin checks pass.

## Live Cloudflare state correction (10 December 2026)

Read-only Cloudflare account metadata now confirms `onlibry.in` is active with nameservers `dom.ns.cloudflare.com` and `meg.ns.cloudflare.com`; the apex and `www` are custom domains bound to `onlibry-web` in the production environment. Earlier notes saying delegation/custom domains were still pending are stale. The current Worker release is `d6be6093-6d32-4e46-9db6-a0f27e7a95fe`, at 100% traffic, with the temporary read-only preview flag removed.

Bounded checks: apex/www homepages, sitemap index, exam updates and public plans returned HTTP 200; anonymous admin inbox returned HTTP 401 on both production hostnames. Preview `admin_inbox` reached server-side auth and was rejected anonymously; unknown admin GET and admin POST remained HTTP 503. The authenticated module acceptance still needs the owner to sign in through the browser handoff.

Critical production asset issue: `robots.txt` returns `Disallow: /` on apex and www. The root sitemap index is expected to list seven child sitemaps. The deployed assets came from the default preview build. Added `--production` support and `npm run build:cloudflare:production`; local artifact verification confirms `Allow: /`, sitemap declaration, seven sitemap sections and no global `X-Robots-Tag`. This production build is prepared but NOT deployed, pending authenticated admin acceptance. Keep release status NO-GO until the owner-assisted browser checks complete and production assets are re-verified. No DNS, Worker routes, database, checkout or exam settings were changed.

The named API token was read only into a short-lived Wrangler subprocess environment for authentication and deployment. It was not displayed, written to project files or persisted. Task-scoped Wrangler config/log files were removed.

## Firebase redirect sign-in recovery (10 December 2026)

The owner reported that a fresh login attempt still ended in `auth/popup-closed-by-user` on the Workers login host. `AuthContext` now starts Google sign-in with Firebase `signInWithRedirect` and processes `getRedirectResult`; first-login Firestore profile initialization is preserved. `LoginPage` displays callback errors. Required local suites, route-policy/method checks, `npm run build` and `npm run build:cloudflare:production` pass. Production build output has `Allow: /`, seven sitemap children and only scoped noindex headers. Live sign-in remains PENDING until the owner completes a real Google redirect. No Worker deployment was performed: the current custom domains are attached to the Worker, and the signed-in admin acceptance gate remains open. Keep production **NO-GO**.

## Controlled auth and SEO corrective release (10 December 2026)

The owner authorized a controlled corrective deployment. A real production browser showed `auth/invalid-api-key` from `onlibry.in/assets/index-BLVKWYMU.js` before the app could render. A read-only Firebase Auth `accounts:lookup` probe with the local configured web key and an intentionally invalid token returned `INVALID_ID_TOKEN` (rather than `API_KEY_INVALID`); the production bundle now asserts Firebase client config exists and includes that configured key. `authDomain` is the existing `edulibrary-9e42b.firebaseapp.com`; the real project Authorized Domains list and Google return path remain to verify after deploying.

Host-specific SEO is implemented in `_headers`: production apex/`www` receive production robots/sitemaps and scoped noindex; the `workers.dev` hostname receives universal noindex and preview CSP. Its robots body is served dynamically as `Disallow: /`. Only `/api/*` and `/robots.txt` run Worker-first; ordinary static assets keep direct CDN serving. API policy classifies every non-production hostname as preview, and file-admin also returns 503 on preview. Required tests/builds and production artifact checks passed; Wrangler dry-run recognized only the existing Worker/resources. Deploy after recording the current rollback version `d6be6093-6d32-4e46-9db6-a0f27e7a95fe`. After deployment, verify apex/www and preview SEO/API boundaries, then request the user to complete Google's login in the browser. Live OAuth and authenticated module acceptance remain pending; the release is **not** production GO.

## Production direct-route follow-up (10 December 2026)

After release `8e278419-937e-4a96-a00a-00613a788d2e`, a real browser showed `/login` and `/admin` returning 404 while the home page loaded. The asset fallback in Worker code received those unmatched paths, and Cloudflare does not apply `_redirects` to Worker-served requests. Added an explicit application-shell fallback for the existing `spaRewrites` allowlist via `isSpaRoute()`; this leaves `/api/*` policies and unknown-route 404s unchanged. New local route tests pass. Required suites and both standard/production builds pass.

**Pending verification:** local Wrangler could not run with the repo's `fetch_redirect_error` compatibility flag because the installed local runtime does not recognize it; a compatibility override started but its HTTP request timed out. This patch is not yet committed/deployed. Once deployed under the existing controlled-release authorization, verify all declared direct SPA routes on apex and `www`, workers.dev preview restrictions/noindex, production crawlability, and login bundle/runtime in a real browser. Then hand off Google sign-in for user interaction and finish authenticated admin acceptance. Keep rollback `8e278419-937e-4a96-a00a-00613a788d2e` available; no full D1 scan or production writes were made. Production remains **NO-GO**.
## Controlled deployment and live acceptance checkpoint (10 December 2026)

The SPA direct-route fix in commit `a0dabf7` is now pushed to `main` and deployed to the existing `onlibry-web` Worker (reported active version `3a682863-c3eb-4f73-b5d0-94ea593efd10`; rollback `d6be6093-6d32-4e46-9db6-a0f27e7a95fe`). Fresh real-browser checks verified the apex and www crawlable robots responses and the workers.dev `Disallow: /` response. The production client no longer reproduced the former `auth/invalid-api-key`. A signed-in owner session loaded live data in the existing admin modules listed in the latest `HANDOVER.md` section, including PDF Template Builder.

This is representative read-path acceptance only. Full fresh Google redirect authentication, anonymous API rejection across all modules, write/persistence checks with isolated disposable fixtures, and synchronization back to user-facing pages remain pending. No production writes, full D1 scans, payment, publishing, or exam-cutover changes were made. Keep overall migration GO pending until those gates pass. The previous paragraphs in this document are historical snapshots; consult the dated verification checkpoint and `HANDOVER.md` for current status.
