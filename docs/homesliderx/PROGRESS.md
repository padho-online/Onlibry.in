# HomeSliderX progress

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

### Open release checks and limits

Apply the additive migration first to a disposable D1 copy. Verify Firebase owner sign-in, existing R2 upload/reuse, legacy conversion against that catalog and real Worker delivery. Rehearse scheduling, publishing, rollback and the old Worker fallback. Record the outcome with the feature commit before asking for production approval. No production databases, records or deployments were modified during development.

Course, university and semester audience rules need trusted account attributes. The delivered variable list covers book totals, free books, file totals, exam/quiz totals and countdown. Free-file totals, collection and plan variables are pending. Specific article or plan links can be pasted. QR supports imported artwork, video uses hosted URLs, and custom fonts use existing safe font stacks. Raster exports are stills and remain subject to browser/CORS limitations. Unique impressions estimate first visibility per tab session and device. Legacy analytics begins after conversion.
