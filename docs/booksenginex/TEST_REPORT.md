# Verification

| Check | Status | Evidence |
|---|---|---|
| Books API lifecycle | PASS | In-memory SQL fixture covers authorization denial, wrong method, disabled routes, draft isolation, duplicate slug and IDs, stale revisions, immutable updates, restore and unpublish. |
| Local Wrangler migration | PASS | All four statements in migration 0016 applied to a fresh local D1 instance. EXPLAIN used the public catalog index and version primary key. |
| Local browser | PASS | Chromium with intercepted localhost API verified listing, details, read navigation, answer reveal, search in answers, question link, reload, back navigation and 390 px layout. HTML round-trip and rejection of unsafe attributes passed. |
| Existing regression suites | PASS | ExamEngineX smoke and parser, AdsManagerX config and GPT service, SubscriptionX worker, Cloudflare SPA routes, API policy, methods and host policy. |
| Vite build | PASS | Default production build and initial feature-enabled build. Existing chunk size, ineffective dynamic import and legacy file path warnings appeared. |
| Handbook | PASS | Inventory refreshed, templates validated, PDF exported in cached headless Chrome. 191 pages, zero blanks or text outside margins. Default installed Edge could not start in this environment. |
| Live deployment version | PASS | Read-only Wrangler inspection confirmed `af2e827e-3843-4c11-ac59-621f47876d99` at 100%. |
| Admin UI with live Firebase and D1 together | NOT TESTED | Browser fixture covered public UI. The API test injected the verifier. |
| Staging, production and resource consumption | NOT TESTED | No network fixture or production writes. Catalog reads are bounded to 25 candidate rows per page, with an indexed version lookup per candidate. This is a query design bound, not a production measurement. |

See [acceptance checklist](ACCEPTANCE.md) for scope-by-scope release status.

## Advanced authoring and device-local study milestone

| Check | Status | Evidence |
|---|---|---|
| Advanced canonical blocks | PASS | Node validation accepts structured rows, list items, rich source and allowed URLs. It rejects ragged tables, conflicting fields and unsafe URL forms. |
| Browser block and round-trip fixture | PASS | Table headings, checklist, KaTeX, SVG, restricted HTML, safe links and lossless structured HTML round-trip exercised. |
| Browser authoring fixture | PASS | Actual draft editor mounted with intercepts. Visual table authoring, undo and redo each took effect. Opt-in autosave sent the expected content and revision. |
| Device-local reader persistence | PASS | Browser confirmed theme, completion and difficult flags survived refresh. Bookmarks were toggled. IndexedDB was exercised on localhost. |
| Live auth, storage, PDF delivery and payment integration | NOT TESTED | New R2 media, cross-device state, commercial integration, book PDFs and offline content remain unimplemented. |
| Builds and regressions | PASS | Default and feature-enabled Vite builds, Cloudflare production build, Books validation and API, Cloudflare routes/API policy, ExamEngineX, AdsManagerX and SubscriptionX passed. Existing cover pre-render could not fetch its source. |
| Updated handbook | PASS | Local Chromium PDF export verified 193 pages, zero blanks and zero out-of-margin text lines. |

## Media, templates, imports and account progress

| Check | Status | Evidence |
|---|---|---|
| Books media API and reference rules | PASS | SQLite/D1 adapter and R2 fixture covered auth rejection, SVG normalization, hash deduplication, indexed name/type search, draft isolation, exact current free-version serving, restricted denial, retired asset rejection and historical publication protection. |
| Template snapshots | PASS | API fixture covered nine presets, custom creation/deletion, fresh IDs and copied settings in book drafts. |
| Tabular imports | PASS | Node fixtures covered quoted records, automatic mapping, valid-row application, duplicate checks and stable-ID replacement. Existing XLSX reader parsed the shipped sample. |
| Account progress API | PASS | Fixture covered missing identity, cross-account isolation, stale revisions, merged updates, note deletion, question completion and My Books visibility. |
| Local Cloudflare migrations and packaging | PASS | Wrangler applied 0016, 0017 and 0018 to disposable local D1. The media/template-stage Worker dry-run bundle completed without publishing. |
| Build and existing regressions | PASS | Feature-enabled Cloudflare production build plus Books, Cloudflare routing/host/method, ExamEngineX, AdsManagerX and SubscriptionX tests passed. Existing cover pre-render skipped an unavailable fetch. |
| Chromium fixture | PASS | Managed-image zoom, narrow-screen layout, canonical settings/media HTML round-trip, real XLSX browser-worker preview, and draft autosave. The browser sync fixture simulated a stale revision and merged a remote bookmark with new local completion and note updates. |
| Staging and premium media | NOT TESTED | No remote R2 privacy check, real Firebase multi-device staging, premium entitlements, book PDF generation or production deployment. |

## SubscriptionX and protected reading

| Check | Status | Evidence |
|---|---|---|
| Commercial access | PASS | SubscriptionX SQLite fixture covers static and dynamic packages, exclusions, cross-account isolation, active generation, independent PDF/offline/ad-free grants, expiry, server-side price and permission snapshots, signed payment verification, repeat checkout, idempotent confirmation and refund. Razorpay calls were intercepted. |
| Authorization and managed media | PASS | API fixture covers restricted metadata without content, capability isolation, authenticated media, revocation, stale admin revisions and denied account progress. |
| Chromium | PASS | Local Chromium fixture covers the free reading and admin flows and a restricted direct reader URL with neither content nor search controls. |
| Existing suites and build | PASS | ExamEngineX smoke/parser, AdsManagerX config/GPT, Cloudflare API policy and SPA routes, Books Node tests, SubscriptionX and Vite build. |
| External fallback and staging | PENDING | The upstream test's external fallback could not resolve example.com. Remote Firebase, R2 privacy, real staging sessions and all production checks remain pending. |

## Protected delivery and AdsManagerX

| Check | Status | Evidence |
|---|---|---|
| Version and scope isolation | PASS | API fixture exercises manifest projection, topic lookup, protected query and media routes, revoked reading, sample metadata and stale publication rejection. Also covers fallback for earlier snapshots without stored indexes. |
| SmartReaderX and ads | PASS | Chromium uses intercepted local manifests, topic and search endpoints. It checks deep links, managed image zoom, guest free-book ad eligibility and restricted redaction. No provider call is allowed by the fixture. |
| Regression and production build | PASS | Books, SubscriptionX, ExamEngineX and AdsManagerX suites and default Vite build. |
| Infrastructure acceptance | PENDING | Firebase staging, R2 privacy, real AdsManagerX inventory and comparative D1 usage are pending. |

## Book PDF jobs

| Check | Status | Evidence |
|---|---|---|
| Secure delivery and recovery | PASS | SQLite and R2 fixture verifies PDF-only access, read-only denial, pending status, capacity retries, single render, cache hits, revocation and stale-version rejection. |
| Chromium PDF rendering | PASS | Local headless Chromium rendered real PDF bytes with Letter landscape, managed SVG, print header variables and page count. Fixture checks that unsafe embedded HTML images are removed. |
| Regression and build | PASS | Books API and editor tests, scheduler and shared render-queue regressions, ExamEngineX, AdsManagerX, SubscriptionX and Vite build. |
| Hosted PDF jobs | PENDING | Existing Browser Run and the private R2 binding still need a real isolated staging test. |

## Offline reading

| Check | Status | Evidence |
|---|---|---|
| Independent permission and lease | PASS | SQLite API fixture covers offline-only access, read-only denial, free opt-in, exact media, capped expiry and online revocation. |
| Offline application build | PASS | Feature-enabled build emits a separate scoped shell and a precache manifest with static assets only. |
| Local Chromium | PASS | Local fixture saves a free book, reloads without network, opens a managed image, retains progress and removes the copy after withdrawal. |
| Authenticated offline staging | PENDING | Verify the existing Firebase session across offline restart, paid leases, account switching and multi-device continuation. |

## SmartReaderX highlights

| Check | Status | Evidence |
|---|---|---|
| Highlight validation | PASS | API rejects stale quote ranges and saves exact matching passages. |
| Local selection and sync | PASS | Chromium selects text, adds and removes a highlight, reloads to verify device persistence, and verifies a signed-in fixture sends highlights alongside note and completion patches. |
| Regression | PASS | Books APIs, SubscriptionX, ExamEngineX and AdsManagerX, and Vite build. |

## Discovery and ecosystem links

| Check | Status | Evidence |
|---|---|---|
| Metadata and SEO | PASS | SQLite fixture covers draft and unpublished visibility, title discovery, exclusion of restricted titles without samples, RenderX metadata and the Books sitemap. |
| Links and global search | PASS | Chromium checks mock and collection paths and a book result on the global search route. The FileCollectionsX suite covers existing membership and pricing. |
| Report and activity | PASS | Fixtures cover authenticated topic reporting, duplicate retries and Book read activity display data. |
| Build and regressions | PASS | Books, FileCollectionsX, ExamEngineX, AdsManagerX, SubscriptionX, User Activities and Worker route tests plus Vite build. |
| Hosted integration | PENDING | Real Firebase, published exam and collection records, sitemap discovery, ad inventory and activity ingestion in staging. |

## Continuous reading

Online Chromium verifies authorized topic loading, previous content retained on the page, focus transfer and return to single-topic navigation. The offline Chromium fixture appends a cached topic without network access. Books, SubscriptionX, ExamEngineX and AdsManagerX regressions and the feature-enabled Vite build passed.

## Rich answers

Node validates nested answer types, stable IDs, template copies and publication rules. Chromium opens a rich answer, searches its text, round-trips the structured HTML and includes the answer in the PDF renderer fixture.

## 13 December release reconciliation

| Check | Status | Evidence |
|---|---|---|
| Pending migration review and rehearsal | PASS | Reviewed all nine SQL files. Wrangler applied 0001–0024 to fresh local D1 and reported no pending migrations. A populated SQLite upgrade fixture preserved customer, plan, package, payment, order, subscription, entitlement and rule records, including separate PDF Files, mock and quiz grants. It also exercised discovery backfill and the metadata default on a pre-0024 Books publication. |
| Books and adjacent regressions | PASS | 15 TAP assertions/files passed for Books API, content, import, migrations, host/routes/method policy, REST Firestore transport, render queue, scheduler, payment rules and activity. SubscriptionX, File Worker delivery, ExamEngineX smoke/parser and AdsManagerX configuration/GPT tests passed separately. |
| Metadata, cover and commercial guards | PASS | Runtime validation, publication and restore snapshots, authorized asset references, stale cover denial, private diagram denial, restricted catalog filters, dynamic future publications, whole-tag matching and independent book benefits passed local fixtures. |
| Browser, PDF and offline | PASS | Chromium exercised catalog covers, detail metadata, protected reader, mobile layout, rich HTML round-trip, XLSX preview, editor and progress. The local PDF fixture rendered a landscape book and checked the new author variable. The offline fixture passed local copy, networkless reload, images, progress and withdrawal. |
| Large book fixture | PASS | Encoded content was 362,533 bytes. Authorized manifest JSON was 3,043 bytes and one topic response was 12,091 bytes. Hosted latency and resource usage under representative reader load remain unmeasured. |
| Build and bundle | PASS | Default Vite build and Books-enabled Cloudflare production build passed. Cloudflare dry runs bundled both Workers without uploading. Existing route and large-chunk warnings appeared. The cover pre-render skipped a source fetch. |
| Firebase and commercial emulator | PARTIAL | The `--auth-only` test process exited 0 after Firebase Auth sign-in, Firestore REST role reads, authorized Books draft creation in local SQLite, anonymous/student write denial and disabled-account rejection. The Firebase CLI exited 2 during emulator shutdown. The direct individual settlement fixture passed. The separate legacy gateway fixture reached settlement, then failed the expected owner access assertion at line 52. The rest of the combined Firebase fixture lacks a passing result. |
| Handbook checkpoint | PASS | Regenerated the inventory and the 201-page PDF. It has 96 outline entries, 708 clickable links, 23 validated JSON examples, zero blank pages and zero out-of-margin text lines. |
| Production ledger, live baseline and recovery | PASS | Read-only D1 ledger and schema review confirmed 0016–0024 pending. Active versions, D1 bookmark, bounded resource reads and anonymous endpoint results are in [deployment and rollback](DEPLOYMENT.md). |
| Authenticated staging and live Books | BLOCKED | Previous isolated staging resources were retired. No suitable isolated D1 was identified. Manual Google sign-in, hosted Browser Rendering/R2 privacy verification and rollback acceptance remain open. |

## 13 December implementation sprint

| Check | Status | Evidence |
|---|---|---|
| Legacy gateway owner-access assertion | PASS | The original fixture relied on a Firestore fallback removed by `dd27035`. The rewritten fixture uses the real SubscriptionX Worker over disposable SQLite. It verifies callback and webhook replay, Firestore-only denial, active D1 owner access, denial for other users and content types, expiry, and cleanup. The test process exited 0. The Firebase CLI reported an emulator shutdown error after the test passed. |
| Catalog and resume | PASS | API fixtures exercised grouped facet filters, case-insensitive exact tag matches, title/date cursor pagination, authenticated Continue Reading and account isolation. Chromium checked filter and sort forwarding. |
| Defaults and authoring | PASS | API and UI fixtures exercised authorization, revision conflicts, settings persistence, template defaults, per-book overrides, private publication samples, upload caps, copied descendant IDs and moves that preserve the original ID. |
| Version retention | PASS | `api.test.mjs` publishes one book four times with a retention window of two and asserts the remaining snapshots are `[4,3]`, that collection references follow the same window and that `PRAGMA foreign_key_check` is empty. The settings validator rejects values outside 0-200. The live version is never pruned. |
| Activity | PASS | The fixture checks private admin access, deduplicated report and download retries, measured PDF render and offline delivery, and progress counts with no persisted note or highlight text. Chromium verified the aggregate panel. |
| Builds and regression | PASS | Books and SubscriptionX, payment rules, legacy access, Worker policy and routes, ExamEngineX, AdsManagerX, file delivery, default and Books-enabled builds, and Chromium online and offline fixtures passed locally. |
| Acceptance preflight | PARTIAL | Loopback startup applies the full migration sequence to in-memory SQLite. The role-read boundary has a regression test. Google sign-in and the authenticated browser workflows are separate acceptance steps. |

## 13 December production release and live acceptance

The Books release was applied to the existing production infrastructure only (`onlibry-web`, `onlibry-subscriptionx`, `onlibry-subscriptionx-db`, R2 `buck`, Browser Rendering). No new resources were created.

| Check | Status | Evidence |
|---|---|---|
| Pre-release baseline and recovery | PASS | Recorded the active web (`8327c532-b100-4b22-8101-915d7abcb376`, earlier `427edda9-...`) and SubscriptionX (`283ad629-cc86-439e-946e-54837706f0c8`) versions and the D1 bookmark `00000248-00000000-00005140-620183ec31d8d7ded20e96f4c76fc203` before writing. Commerce row counts before release: entitlements 1, orders 8, payments 3, packages 2, plans 1, inbox 3, activity events 1,893. |
| Migration release | PASS | Applied `0016`-`0028` (thirteen files) with the checked-in migration directory. The remote ledger now reports no pending migrations, `PRAGMA foreign_key_check` is empty, and the commerce counts are unchanged afterwards. |
| Feature gating | PASS | Deployed with `BOOKS_ENGINE_ENABLED` absent, confirmed `/api/books` returned 503 while the site stayed healthy, then enabled the Worker variable on both Workers plus `VITE_BOOKS_ENGINE_ENABLED=true` at build time. |
| Live routing and SEO | PASS | `/`, `/books`, `/mock-tests`, `/quizzes`, `/files`, `/folders`, `/blog`, `/pricing`, `/search`, `/robots.txt` and both sitemaps return 200. `/books` returns the Books RenderX title and description, `/books/missing-title-xyz` returns 404, and reader, offline and saved routes carry `X-Robots-Tag: noindex`. A routing defect (static `_redirects` bypassed the Worker for `/books`) was fixed with `run_worker_first`. |
| Live admin authoring | PASS | Admin UI published Version 5 of an isolated book, listed history, restored an older snapshot into the draft, uploaded an SVG cover, selected it, and saved Books settings with the expected revision and actor. `cover-public` served the pinned cover (200) and rejected a stale version and a foreign book (404). |
| Live reader and study tools | PASS | The reader rendered a published topic, marking it complete advanced 1/2 and synced `books_account_progress` (revision 5) with viewed, completion, bookmark, question and note state; "Continue reading" listed the book; "Send report" returned "Report sent."; the study overview reflected the same state. |
| Live access control | PASS | A restricted book exposed only its sample and `reading_access=restricted` with `pricePaise`, denied read/PDF/offline capabilities, returned 404 for topic, search and manifest content, and showed the locked state on both the detail page and a direct reader URL. Catalog access and facet filters returned the expected rows. |
| Entitlement rule intake | PASS | `/api/subscriptionx?action=evaluate_access` returned `read`, `pdf` and `offline` allowed for the free book once the temporary rule carried canonical conditions. The earlier denial was a fixture defect: the seeded rule used `conditions='[]'`, which `conditionMatches` rejects by design, so the rule could never match. No production code change was required. |
| Live PDF pipeline | PASS | "Prepare PDF" queued a job, the existing render governor produced it (`state=ready`, one attempt, revision 1), the private object `books/pdf/v1/acce91a2-0000-4000-8000-000000000001/5.pdf` existed, and "Download PDF" delivered a 46,561-byte, two-page PDF 1.4 document with embedded fonts. |
| Live offline copy | PASS | "Save for offline reading" wrote an account-scoped copy, the offline shell listed it, and opening it rendered the reader with contents and study controls without console errors. |
| Live import, export, templates and search | PASS | A mapped CSV import appended two units to a draft (verified in D1), a custom template was created, saved and deleted, "Export full book JSON" produced a 2,106-byte document, and `/search?q=Production` returned the published books. |
| Live activity analytics | PASS | The BookAdminX panel showed deduplicated 30-day totals for opens, topics read, completions, questions, bookmarks, study interactions, PDF prepares, downloads, offline copies and reports; `books_activity_events` contained one row of each kind. |
| Version retention defect | PASS (fixed) | Live publishing kept three snapshots with retention `2` because the prune floor subtracted the retention window instead of keeping the newest N. `booksenginex/api.mjs` now computes `version - retention + 1`, so retention `2` keeps `[4,3]`. `api.test.mjs` was updated and the suite passes. |
| Cleanup | PASS | The two isolated books were archived, the temporary entitlement rule was revoked, the test template was deleted and the cover reference stayed with the retained version. Discovery, sitemap and catalog are empty, the Books page stays live, and no production commerce row was deleted. |
| Regression suites | PASS | `booksenginex/{api,content,import,migrations,loopback}.test.mjs`, ExamEngineX smoke and parser, AdsManagerX configuration and GPT, and `cloudflare/{api-policy,host-policy,http-methods,routes,gateway-rotation,upstreams}.test.mjs` all exit 0. `npm run build:cloudflare:production` succeeds. |
| Post-release state | PASS | Active versions: `onlibry-web` `f53dc6b4-45e3-4a0d-9b78-7e10c8b2d851`, `onlibry-subscriptionx` `283ad629-cc86-439e-946e-54837706f0c8`. D1 bookmark `0000024c-000000a4-00005140-04f8629f5496b92e0be667da6cbb789b`. |
| Residual, non-blocking | NOT TESTED | A separate non-admin student Google account sign-in, recommended/popular discovery rows, derived detail counts and nested section numbering are outside the released V1 behaviour. |

## 13 December master UI/UX redesign release

BookAdminX, the Visual Book Builder, the public catalog, Book Details and SmartReaderX were rebuilt on a scoped Books design system in `src/booksenginex/books.css`, with `BookAdmin.jsx`, `PublicBooks.jsx`, `ReadingTopic.jsx`, `MediaLibrary.jsx`, `BookAnalytics.jsx` and `ReaderSettings.jsx` restructured around it. All existing handlers, API actions, routes, entitlement checks and student mock-test/quiz routes are unchanged.

| Check | Status | Evidence |
|---|---|---|
| Design system and width | PASS | `books.css` is now the scoped Books design system: tokens, full-width admin workspace (no centered `max-width: 1180px`), tables, badges, cards, three-panel editor and reader, responsive breakpoints at 1500/1240/980/720/430 and reduced-motion handling. The shipped bundle was audited in the browser: base editor is `minmax(220px,260px) minmax(0,1fr) minmax(250px,320px)`, `>=1500px` becomes `260px minmax(0,1fr) 320px`, `<=1240px` drops to two columns, `<=980px` to one; the catalog is `minmax(220px,260px) minmax(0,1fr)` and collapses at 980. |
| BookAdminX dashboard | PASS | Live production dashboard shows real totals from the new `admin-counts` API action (total 2, published 1, draft 0, archived 1), a status filter, a search box and a table with book, category, access, status, updated and edit/preview actions. Secondary navigation: All books, Create book, Templates, Media, Settings. |
| Create book and templates | PASS | Two-column create workspace (book information plus import/publication setup) and a template gallery replacing the dropdown, with built-in starters and custom templates deduplicated; live check shows 9 starter cards plus the new-template card with no duplicates. |
| Visual Book Builder | PASS | Three-panel workspace: sticky editor header (status, version, draft preview, save, publish, unpublish), compact toolbar (Visual/JSON/HTML editor, undo, redo, import/export, full JSON, version history, autosave), anchored structure outline on the left, editor canvas in the centre and the properties rail (access and price, PDF, reader defaults, links, bulk import, activity, version history) on the right. |
| Public catalog | PASS | Header with the Books secondary navigation, filter sidebar on desktop that stacks into a full-width filter card below 980 px, and a cover-first responsive card grid with access labels. No horizontal overflow at the verified width. |
| Book Details | PASS | Cover, metadata, real unit/topic/question counts, access/price and published date in a multi-column layout, an access card with start reading, PDF and offline actions, and a dedicated "Inside this book" contents section moved out of the narrow sidebar. |
| SmartReaderX | PASS | Compact reader header, continued contents rail (collapsed by default below 980 px behind "Show contents"), reading canvas, optional **Study tools** panel with progress, bookmarks, notes, highlights and prev/next, mobile sticky controls and an inline progress bar. Reading width now offers Narrow, Standard, Wide and Full width. |
| Live verification | PASS | Production pages checked in the in-app browser: `/admin/books`, `/admin/books/create`, `/admin/books?panel=templates`, `/admin/books?panel=media`, `/admin/books?panel=settings`, `/admin/books/:id/edit`, `/books`, `/books/acceptance-sprint-book` and `/books/acceptance-sprint-book/read`. No console errors and no horizontal overflow (`scrollWidth === clientWidth`) on any page. |
| Viewport acceptance limit | PARTIAL | The in-app browser viewport is fixed at 912 CSS px; page zoom, `window.resizeTo` and scripted popups are blocked, so 1920/1536/1440/1366/1024/430/390/360 screenshots could not be captured. Desktop and phone behaviour was verified instead by auditing the shipped media-query rules in the browser and checking layout metrics and overflow at 912 CSS px. Manual capture at those widths is the remaining release check. |
| Regression suites | PASS | `booksenginex/{api,content,import,migrations,loopback}.test.mjs`, ExamEngineX smoke and parser, AdsManagerX configuration and GPT, and `cloudflare/{api-policy,host-policy,http-methods,routes,gateway-rotation,upstreams}.test.mjs` all exit 0 after the redesign. `npm run build` and `npm run build:cloudflare:production` succeed. |
| Handbook | PASS | `docs/manuals/source/handbook.md` now documents the dashboard table, the BookAdminX section tabs, the Study tools panel and the Full width reader option. The control inventory was regenerated and the PDF rebuilt and verified (202 pages, 96 outline entries, no blank pages). |

## Books V2 verification on 13 December 2026

- The Books API fixture used the full migration ledger. It exercised immutable publication and restore, author discovery migration, independent read, PDF and offline grants, permanent deletion of an unpublished fixture with a PDF reference, refusal for a paid order, and preservation of shared media and financial records.
- Chromium used disposable Books fixtures. It exercised the public library and collections, the book detail and reader, in-book search, zoom and Fit Width, answer reveal, study state, restricted visibility, XLSX import, individual question entry, JSON and HTML edits, answer-only HTML and account conflict recovery. The screen captures cover 17 UI states at 10 viewport sizes. Production acceptance uses separately authorized accounts.
- The offline Chromium suite verified the app shell, encrypted local copy, networkless restart, image availability, topic navigation, progress and online withdrawal.
- The SubscriptionX Firestore emulator test verified callback and webhook replay, the verified identity boundary, independent grants and expiry. The ExamEngineX, AdsManagerX and Cloudflare route and method suites passed. The standard production-mode Vite build passed.
- The handbook control inventory and PDF were regenerated. Template examples passed validation and the generated PDF passed the link, outline, page boundary and copyable JSON checks.
- Production smoke test passed on `onlibry-web` version `5980f23b-8afc-447a-8dcf-cfaad35153b1`. Verified the public library, book detail and reader, loaded Books stylesheet, 100% to 110% zoom, and the signed-in administrative import and publication flow. Verified that the archived temporary fixture disappeared from discovery and its public detail page displayed Book not found.
