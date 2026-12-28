# HomeSliderX progress

## Banner Maker autosave recovery

When the save response fails or the revision is stale, Banner Maker reads that draft through the existing administrator authorization. It acknowledges a save that already landed and retries a revision-only change against the latest revision. Genuine draft conflicts retain the local edits for recovery. Verified from `d6c6d57` with a dropped 502 response in Chromium, SQLite fixtures, required regressions, lint and a production-mode Vite build. Release commit `0772f26` is live at 100% on Cloudflare `onlibry-web` version `26d46a27-eb75-4b00-9660-79faabca807d`. Production Banner Maker showed **Draft saved** for an unpublished test draft, and the new title persisted after reload. See [the handover](../../HANDOVER.md) for verification steps and rollback.

## Full-frame rendering and navigation

The published Books design showed large side margins at the 4:1 slider setting when an artboard retained its original 2.69:1 dimensions. `Banner.jsx` and `banner.css` map element positions and boxes to the actual frame. Style lengths use the smaller side's scale so fonts and strokes stay proportional. Authoring values stay available and Studio's Match frame ratio reshapes the current canvas without recentering its layer widths. The carousel and Settings preview share the arrow and dot controls in `SliderNav.jsx`. Existing autoplay, manual interaction, swipe, per-device settings and the mobile canvas ratio remain supported.

The release updates the Studio, Slider Settings preview, carousel, frame helper and both HomeSliderX regression suites, plus the admin handbook text, control inventory and PDF. The 14 unit suites, ESLint, Vite build, production Cloudflare build, Wrangler dry run, and handbook PDF verification passed. The optional cover pre-render fetch was skipped during the build. For a device-specific publishing check, run `node homesliderx/browser.test.mjs`. To verify mobile and nonmobile controls in production, follow the current [handover](../../HANDOVER.md).

## Widescreen fallback and navigation controls

Verified release commit `a2d3f5a` is on GitHub main. The active Cloudflare `onlibry-web` version is `cc65bfbf-51e4-4b5f-9a0c-5eed2653ee37` at 100%. The earlier version for rollback is `c4c8fd5b-1499-434f-b607-1ec131326bbe`. Live captures confirmed the full sepia artwork, readable text and the `/books` link at 1920, 1440 and 390 px. Previous and Next, the indicators, and Pause/Resume passed on each viewport with no page errors or horizontal overflow. The HomeSliderX API/frame, ExamEngineX smoke/parser, and AdsManagerX config/GPT suites passed (14 total), as did `npm run build`. The Chromium fixture passed at eleven widths and covered swipe, inside navigation, preview parity and conversion. Admin handbook and generated manual changes are already included in the release commit. The existing published banner supplied every live check.

The Onlibry Books banner inherited an empty Custom canvas above 1600 px despite having complete standard artwork. The public device resolver and both previews use the nearest standard layout until the custom design has visible layers or a nondefault background. That choice also controls columns and frame selection on the homepage. The smaller navigation group has two directional chevrons, slide indicators and an explicit Pause or Resume button.

## 800 KiB banner authoring

The editor and Worker accept up to 819,200 UTF-8 bytes of compact and normalized banner JSON. JSON files allow extra space for indentation and HTML files for canonical markup. Autosave, publishing and the template library use the same validation. The admin slide list reads schedule metadata from the immutable versions and the public carousel loads each active snapshot only, with its cache expiring at the next scheduled start. This keeps the existing D1 layout within its row and result limits and requires no migration.

## Responsive frame and advanced Slider Settings

Implementation is on `codex/homesliderx-mobile-layout` and merged with the Home Editor stability release from `origin/main`. Desktop, laptop and tablet banners now share the default **2.69:1** frame ratio, calculating height from the actual rendered container width instead of the viewport width. Desktop, laptop and tablet artboards are 1440 × 535, 1024 × 381 and 768 × 286. Mobile layout, geometry and ratio are unchanged. A contain-fitted, centred artboard sits inside the frame so existing cqw-based artwork never clips or distorts; full-bleed backgrounds cover the frame.

New shared geometry lives in `src/homesliderx/frame.js` (`RATIO_PRESETS`, `frameRatio`, `frameSize`, `frameFor`, `sliderStyle`, device/navigation visibility and `shrinkLayout`). `model.js` gained ratio presets and per-device overrides, linked-ratio toggling, min/max/fixed height, container/max width, full/contained layout, device visibility and columns, keyboard and reduced-motion options, pause-on-interaction, per-group navigation visibility and styling, background/shadow/overflow/image-fit/align/margin/padding settings, and proportional `adaptLayout` for same-shape artboards. `SettingsPanel.jsx` replaces the flat settings list with collapsible sections and a live preview offering Desktop, Laptop, Tablet landscape/portrait, Mobile landscape/portrait and custom widths with real rendered dimensions/ratio, validation, Save, Restore last saved and Reset to defaults. `SliderNav.jsx` centralises public/preview controls; `NotificationSlider.jsx` uses the shared frame, visibility and keyboard/reduced-motion rules while preserving mobile behavior. `templates.js` and legacy conversion keep content inside the new artboards. Studio gained **Match frame ratio** and passes the frame into preview `Banner`. The merged Home Editor release retains body-portaled dialogs, stable tab switching, panel-based canvas sizing, persistent asset previews and fresh Small Links/Quick Access reads.

### Measurements (V2 template fixture)

| Viewport | Before banner | Before ratio | After banner | After ratio |
| --- | --- | ---: | --- | ---: |
| 1920 × 1080 | — | — | 1316 × 489 | 2.69 |
| 1440 × 900 | — | — | 980 × 364 | 2.69 |
| 1366 × 768 | 928 × 271 | 3.429 | 928 × 345 | 2.69 |
| 1100 × 800 | 742 × 275 | 2.695 | 742 × 276 | 2.69 |
| 1024 × 768 | 689 × 256 | 2.695 | 689 × 256 | 2.69 |
| 820 × 1180 | 796 × 373 | 2.133 | 796 × 296 | 2.69 |
| 768 × 1024 | 744 × 349 | 2.133 | 744 × 277 | 2.69 |
| 430 × 932 (mobile) | 406 × 200 | 2.031 | 406 × 200 | 2.031 |
| 390 × 844 (mobile) | 366 × 180 | 2.031 | 366 × 180 | 2.031 |
| 360 × 800 (mobile) | 336 × 165 | 2.031 | 336 × 165 | 2.031 |

All ten viewports reported zero horizontal overflow, zero clipped text and zero content overlaps after the change. Tablet height dropped from 373/349 px to 296/277 px while keeping the same width.

### Files and tests

New files: `src/homesliderx/frame.js`, `src/homesliderx/SettingsPanel.jsx`, `src/homesliderx/SliderNav.jsx`, `src/homesliderx/assets.js`, `homesliderx/frame.test.mjs`. Modified: `src/homesliderx/model.js`, `templates.js`, `Banner.jsx`, `Canvas.jsx`, `Studio.jsx`, `Workspace.jsx`, `banner.css`, `studio.css`, `src/components/NotificationSlider.jsx`, `homesliderx/browser.test.mjs`, `docs/homesliderx/ADMIN.md`, `docs/manuals/source/handbook.md`, generated handbook examples/schema/inventory/PDF, and top-level handover/task docs. No API route, migration, dependency, Worker configuration or Cloudflare resource was added.

Verification passed:

- `node --test homesliderx/api.test.mjs homesliderx/frame.test.mjs` (8 tests, including frame ratio math, validation, presets/overrides, proportional adaptation, containment and built-in layout bounds/overlaps).
- `node homesliderx/browser.test.mjs` (Edge 390/360/430 mobile and 768/1024/1100/1366/1440/1920 widths, ratio consistency, preview devices/custom width, live ratio updates, invalid ratio blocking, save/reload persistence, public tablet ratio after save, hidden-device preview, restore/reset, keyboard/reduced-motion/nav/image-fit fields, swipe, inside navigation, preview parity and conversion).
- `node homesliderx/home-editor.browser.test.mjs` (Home Editor dialogs, tab persistence, responsive authoring at 390/820/1440 and fresh catalog reads).
- `npx eslint src/homesliderx src/components/NotificationSlider.jsx src/components/HomeEditorDialog.jsx src/components/useHomeEditorConfirmation.jsx`; required ExamEngineX smoke/parser and AdsManagerX config/GPT suites; `node homesliderx/examples.mjs`; `node docs/manuals/source/inventory.mjs`; `node docs/manuals/source/build-manual.mjs`; `python docs/manuals/source/verify-manual.py`; `npm run build`; `npm run build:cloudflare`; `git diff --check`.
- `node docs/manuals/source/validate-templates.mjs` could not finish because `pdftoppm` is not installed/on PATH in this environment; the failure is tooling-related after template validation began, and its temporary PDF was removed.

### Release and continuation

1. Release commit `3800841` is pushed to `origin/main` and `codex/homesliderx-mobile-layout`. Production `onlibry-web` deployed it as version `f4468e32-6e90-4592-9a76-09dc02d3a347` at 100% (created 20 December 2026 07:34 UTC); documentation-only commit `1ec5e5a` rebuilt identical runtime assets as version `f6b74a14-7a79-4ad2-99bf-959fbafb3870` (created 07:42 UTC). Later documentation-only rebuilds keep the same runtime bundles. The merge did not change `catalog-api/worker.js` relative to `origin/main`, so active `onlibry-main-api` version `ee8b1308-81f0-4d89-8b0f-c99875049a40` already includes the 30-second Quick Access cache release from `aafa4d6`. No SQL migration or new Cloudflare resource was needed. Immediate `onlibry-web` rollback target before this release is `e8c7c244-5c8c-4d73-b98f-db48bc05c994` (`npx wrangler rollback e8c7c244-5c8c-4d73-b98f-db48bc05c994 --config wrangler.jsonc`); the pre-Home-Editor rollback is `572c253c-d953-4bd8-9a66-2540a5804341`.
2. Live verification passed: `https://onlibry.in/` and `/admin/home` returned 200, `/api/homesliderx?action=public` returned 200 with one slide, `ratioDesktop`/`ratioLaptop`/`ratioTablet` all `2.69`, `layoutMode=full` and `imageFit=cover`; anonymous `slides` and `library` actions returned 401. The live workspace chunk included the live-preview controls and stylesheet. Headless Edge on production measured 1440 × 900 → 980 × 364.3 (2.69), 1366 × 768 → 928.19 × 345.05 (2.69), 820 × 1180 → 796 × 295.91 (2.69), 430 × 932 → 406 × 197.78 (existing mobile artboard preserved) and 390 × 844 → 366 × 178.3, with zero horizontal overflow and no page errors.
3. Pending external checks only: confirm authorized Home Editor playback/settings save with a disposable production banner, and run `node docs/manuals/source/validate-templates.mjs` where `pdftoppm` is available; no code blockers remain.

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
## 24 December 2026 — Home Editor notification dialog migration

The notification editor now uses the shared global modal shell. Its action buttons remain in the fixed footer and its fields scroll independently within the viewport. Automated and browser checks are pending.
