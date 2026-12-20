# HomeSliderX progress

## Home Editor stability release

The Home Editor and Studio now share a body-portaled native dialog. Notification forms and icon selection scroll inside the dialog, with actions outside the scrolling region. The workspace stays mounted after first use and restores its current panel, banner and editing device when the Home Editor tab is reopened. Studio breakpoints follow the available panel width. The workplane retains horizontal zoom and observers ignore hidden zero-width measurements. Existing object URLs remain valid while the editor loads additional assets. Media and link results from outdated requests are discarded.

The homepage's Small Links and Quick Access components share a 30-second in-memory read and bypass the old persistent browser cache. The catalog Worker gives the corresponding edge data a new 30-second cache key and invalidates it after edits. The same D1 records, banner versions and Cloudflare resources are used.

## Mobile layout candidate

Implementation `50f5e00` is local on `codex/homesliderx-mobile-layout`, based on production source `563ad28`. Standard mobile uses 390 × 192 to match the legacy reference height. The release adds compact and custom presets, previewable optimization, shared mobile sizing, stable transitions and a dedicated mobile navigation row. Home Editor's standalone Legacy Slider Cards tab and form were removed. Existing cards can be converted in the unified slide list.

See the [implementation report](MOBILE_LAYOUT_REPORT.md) for changed files, before and after captures, measured height, compatibility choices and test coverage. After owner approval, build and release the branch through the existing frontend Worker. Check representative widths and convert an oversized slide only after reviewing its draft. The change needs no migration and remains undeployed.

## 20 December 2026 — Production rollout

GitHub `main` was fast-forwarded from `71b8420` to `563ad28`. The implementation commit is `bf93feb`. Wrangler rehearsed the full migration chain on disposable local D1, then applied the sole pending production migration, `0032_homesliderx.sql`, to `onlibry-subscriptionx-db`. A second remote ledger check reported no pending migrations.

The build triggered by the GitHub push is live at 100% on existing Worker `onlibry-web`, version `572c253c-d953-4bd8-9a66-2540a5804341`, deployment `bee3bec8-5c07-4657-b8d4-832a6321213a`. The duplicate local Wrangler client was stopped after verification, and the deployment was re-read to confirm the active version. The pre-release rollback target is `a2acf86a-1607-4828-97c3-1953fe128bd1`. Restore that Worker version if rollback is needed. The additive migration can stay in place.

Production verification passed on both homepage hosts. The live Home Editor linked `Workspace-CzqSf6uf.js`, which contained the HomeSliderX workspace. Public slider delivery returned 200, the three legacy cards remained eligible, and anonymous slide and library requests returned 401. Chromium rendered the carousel and advanced to the next card at 1440 px and 390 px. Books, mock-test and quiz catalog reads also passed. Local HomeSliderX, ExamEngineX, AdsManagerX and Books migration tests and both builds passed before rollout. The local Cloudflare build skipped cover pre-rendering after an upstream fetch failed.

Signed-in production authoring, R2 media upload and publishing remain pending for an authorized disposable banner. The rollout made no banner content changes.

## Feature branch candidate

The verified implementation is `bf93feb` on `feature/homesliderx-v2`, based on `71b8420`. The homepage keeps one carousel and the existing D1 catalog feed. HomeSliderX draft, immutable version, settings, library and analytics records use the existing `BOOKS_DB` binding. Existing cards can be converted to editable drafts. Publication replaces the matching card in delivery, and a future replacement leaves the current live card active until its start.

### Implementation and files

| Area | Files and behavior |
| --- | --- |
| Public carousel | `src/components/NotificationSlider.jsx`, `src/homesliderx/Banner.jsx`, `banner.css`, `tracking.js` and `useReducedMotion.js`. Shared responsive renderer, legacy cards, controls, transitions, reduced motion, lazy media, visible impressions and link tracking. |
| Admin | `src/pages/admin/HomeEditor.jsx` lazy-loads the workspace. `src/homesliderx/Workspace.jsx`, `Studio.jsx`, `Canvas.jsx`, `Inspector.jsx`, `Fields.jsx`, `SourceEditor.jsx`, `studio-tools.js` and `studio.css` implement editing, responsive previews, draft recovery, history, scheduling, settings and analytics. |
| Authoring | `src/homesliderx/model.js`, `formats.js`, `client.js` and `templates.js` define validated JSON, canonical HTML, reusable design assets, 22 editable templates and the data adapters. |
| Worker and database | `cloudflare/worker.js`, `homesliderx/api.js` and `subscriptionx/migrations/0032_homesliderx.sql` add a same-origin action route with existing Firebase admin verification and an additive D1 migration. |
| Shared media | `src/booksenginex/MediaLibrary.jsx` supports selection-only use. Existing uploads are normalized and deduplicated in R2. The migration's SQLite trigger protects files referenced by banner versions from retirement. |
| Verification and docs | `homesliderx/*.test.mjs` and fixture files, `docs/homesliderx/ADMIN.md`, the handbook source and generated inventory/PDF, plus the schema and four MBA authoring examples under `docs/manuals/examples`. |

### API and resource use

`/api/homesliderx` is handled by the existing Cloudflare frontend Worker. Anonymous reads expose the eligible public snapshots, settings, public counters and referenced artwork. The personalized read checks Firebase identity and looks up subscription status only when a rule needs it. Admin mutations and reads use the same owner verification as IndexX. D1 batches commit snapshots, media references and live pointer changes together. Revision checks reject stale updates. The receiver validates event dimensions against delivered versions and combines session counters into idempotent batches.

Migration `0032_homesliderx.sql` creates settings, slides, versions, media-reference, library, daily analytics and batch-deduplication tables, and adds a media retirement trigger. It does not rewrite legacy or commerce data. There are no new Workers, databases, buckets, Vercel functions, paid services or package dependencies. The Worker uses short in-isolate snapshot caching and a short public response lifetime. Variables are fetched only when a token needs a value and use a five-minute source cache. The public carousel adds one initial configuration read and refreshes every 30 seconds in a visible tab. The original catalog feed is still used for unconverted cards. The admin workspace JavaScript was 19.72 kB gzip and the optional raster exporter was 46.49 kB gzip. Fixture network assertions confirmed that neither loaded during initial public rendering. Production traffic, latency and quota impact require observation after an approved rollout.

### Verification

- `node --test homesliderx/api.test.mjs` ran the full D1 migration chain in an isolated SQLite database and passed validation, legacy conversion, authorization, conflicting writes, draft/live isolation, failed media checks, version rollback, scheduled snapshot isolation, targeting and analytics aggregation/replay tests.
- `node homesliderx/browser.test.mjs` passed in Chrome for the public carousel at 320, 360, 390, 414, 768, 1024, 1280, 1440 and 1920 px, and for the studio at 320, 390, 768 and 1440 px. The fixture exercised separate CTAs, legacy controls, visible tracking, layer drag, history commands, device overrides, autosave, JSON/HTML conversions and PNG/WebP export.
- BooksEngineX API, migration and Chrome fixtures, FileCollectionsX tests, SubscriptionX unit tests, ExamEngineX smoke/parser, AdsManagerX config/GPT, and Cloudflare API/route tests passed locally. The SubscriptionX compensation/gateway test process passed and cleaned up its data in a disposable Firestore emulator. The Firebase CLI wrapper reported an error after teardown.
- ESLint on HomeSliderX sources, template validation, handbook PDF verification, both production builds and Git diff checks passed. Wrangler also packaged the existing Worker in dry-run mode. The Cloudflare build skipped cover pre-rendering after the existing upstream fetch failed.

### Authoring acceptance and feature limits

To complete authoring acceptance, use an owner session and a disposable banner. Verify media reuse, draft persistence, scheduled delivery and rollback. Confirm access is refused for a signed-in non-admin account.

Course, university and semester audience rules need trusted account attributes. The delivered variable list covers book totals, free books, file totals, exam/quiz totals and countdown. Free-file totals, collection and plan variables are pending. Specific article or plan links can be pasted. QR supports imported artwork, video uses hosted URLs, and custom fonts use existing safe font stacks. Raster exports are stills and remain subject to browser/CORS limitations. Unique impressions estimate first visibility per tab session and device. Legacy analytics begins after conversion.
