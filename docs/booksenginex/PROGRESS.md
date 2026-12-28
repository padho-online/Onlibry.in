# BooksEngineX progress

## 26 December 2026 — ResponsiveTableX

Cloudflare deployment `8577127f-2b1f-4a12-acd0-fdffde5b0a4d` restored the pre-6 PM IST site with ResponsiveTableX as `b9e41fc8` at 100%. BloggerX, Current Affairs, BookAdminX and ExamEngineX served their restored route shells and controls. The live healthcare table passed at all nine widths. GitHub `main` contains the reader fix in `6659623`. The local admin feature commits are outside that branch.

`PublicBooks.jsx` and `ReadingTopic.jsx` opt into ResponsiveTableX through `BookBlock.jsx`. Structured rows render in `ResponsiveTableX.jsx`. Sanitized HTML keeps permitted table structure and formatting, then receives the same sizing classes and a single scroll wrapper through `responsive-table.js`. `books.css` sizes compact, medium and prose cells in em units and lets native table layout handle column tracks and spans. `reading-normalize.js` keeps table callout formatting and `mathSvg.js` leaves HTML attributes intact while rendering math in text.

Edge passed `booksenginex/responsive-table.browser.test.mjs` at 320, 360, 375, 390, 430, 768, 1024 and 1440 px. The fixture covers mobile touch and keyboard scrolling, vertical reader scrolling, merged and nested tables, long text, images, links, safe formatting and a table loaded in a later topic. The healthcare-shaped fixture uses the reported column labels and 1,008-word paragraphs.

The original eight-row, four-column table is `tqm5-q10-a2` in Total Quality Management v12, Unit V, TQM in Health-Care Services, question 10. After activation, Edge loaded the published reader and live topic API at all nine widths. All cells matched the published data. At 320, 360, 375, 390 and 430 px, touch scrolling passed horizontally within the table and vertically in the reader. At 768, 820, 1024 and 1440 px the table fit without horizontal scrolling. Intangibility occupied one line and reader and document horizontal overflow were both zero at all nine widths. [Original healthcare table](https://onlibry.in/books/total-quality-management/read/9b79957d-f0a4-4d36-a59d-ad7709611024/tqm5-healthcare/tqm5-q10)

Cloudflare `onlibry-web` version `b9e41fc8-710e-4b38-bd25-754ed031f78d` serves 100% of traffic. The release changed reader JS and CSS plus their transitive asset references. Previous asset bytes were retained for existing clients. The active Worker module matched the prior release byte for byte. All bindings and runtime settings matched. The rollback version is `48c70d0d-b4ee-4aa9-8dc9-f8b7110a8196`.

The production build with Books enabled, 44 automated tests and the continuous-reader browser suite passed. Repository-wide ESLint reported existing findings, with zero added in a baseline comparison. The broader browser suite timed out at the admin `.books-impact` check on both the baseline and the updated code.

### 25 December 2026 — BookBulkX V1.0

Added independent bulk metadata management (`subscriptionx/migrations/0034_bookbulkx.sql`, `booksenginex/bulk.mjs`, `booksenginex/content.mjs`, `booksenginex/discovery.mjs`, `booksenginex/api.mjs`, `src/booksenginex/BookBulkX.jsx`, `docs/bookbulkx/BookBulkX-Code.gs`). Supports all book metadata fields, 14 bulk operations, price preservation across Free/Premium switches (`metadata.lastPricePaise`), formula-injection protection, canonical taxonomy normalization, stale revision conflict detection, idempotent batched execution with resume, metadata backup/rollback, discovery/sitemap visibility filtering, and full preservation of units, topics, blocks, IDs, media, progress, and purchases. Verified with `node booksenginex/bulk.test.mjs` and `node booksenginex/api.test.mjs`.

### 23 December 2026 — Subscription-backed Book permissions

The SubscriptionX Book access path caps reading, PDF, offline and ad-free grants at the earlier of their grant and parent plan expiry. The fixture verifies the boundary even when linked rules still carry active status and a later end date. SubscriptionX and Books API tests passed. On live commit `43a64e9`, a disposable restricted Book returned its manifest and protected topic before the plan deadline. After expiry, the topic returned 404 and the Book response contained metadata only. No restricted Book was published in the public catalog, so the fixture was unlisted and removed with its activity after the check. Offline lease expiry remains locally verified.

The live protected topic returned 404 for an expired plan and returned its actual text after ₹0 renewal on the same test account. The new term's expiry appeared in the Book read capability. The Books checkout setting was preserved.

### 22 December 2026 — Responsive layout for collections without subgroups

Continued the existing grouping implementation. A metadata field qualifies when it has at least two distinct named values and at least one value shared by multiple books. Grouped collections use the existing horizontal shelves, including a row for books without a value in the chosen field. Other collections use a width-based desktop grid and two columns on mobile. The breakpoint is scoped to collection book grids.

The full browser fixture passed, including a single-semester collection with unique subjects and a grouped linked collection with a scrollable shelf. The Books API suite, required regressions and both builds passed. Released from baseline `c9e2f3a` as local commit `d6c6d57`. Cloudflare version `bf8932fa-0928-4687-b877-f99ec24cb2a1` serves 100% of `onlibry-web` traffic. Live Chromium verified the single-semester grid at 1024, 1440 and 390 px and the MBA semester shelves at 1440 and 390 px. See [the handover](../../HANDOVER.md) for production verification and rollback.

### 22 December 2026 — Collection sub-grouped horizontal rows

Opening any collection in `/books?tab=collections` now groups its books into horizontal-scrolling `BookShelf` rows by the highest-priority classifying field with at least 2 distinct values (`semester`, `academicYear`, `course`, `examination`, `subject`, `university`, `year`, `category`, excluding the currently opened collection field), with all books rendered in each row and no "See all" button. `booksenginex/discovery.mjs` and `booksenginex/api.mjs` return the classifying metadata fields and support up to 200 books per collection view. Deployed to Cloudflare `onlibry-web` production version `300db55b-2ffd-4f86-92e1-1a1f13afea87`.

### 20 December 2026 — Collection browsing layout

The public Books catalog now uses the PDF Files arrangement for Collections. The overview groups collection cards into horizontal rows with “See all” grids and collection search. Collection pages show breadcrumbs, a header and horizontal rows of existing BookCard components. Metadata collections support search within the collection. The earlier filtered catalog URLs and linked collection URLs still resolve.

Chromium verified mobile scroll controls, “See all”, metadata and linked collection navigation, and the existing reader flow. The Books API lifecycle, required ExamEngineX and AdsManagerX tests, `npm run build` and the Cloudflare production build passed. Live checks after deploying `86f622f` as `6bef3fba-aa51-4c6a-80fc-4612a2a270e0` confirmed 6 MBA Semester 1 and 7 MBA Semester 3 cards, with page overflow confined to their horizontal rows at 390 px. Previous web version for rollback is `627b5309-6edd-4bca-87fa-d96008e4b66a`.

### 19 December 2026 — Continuous-reader scroll stability

Continuous reading no longer jumps when topics append or prepend. Removed automatic heading focus and `scrollIntoView`, deduplicated topic entries, preserved canonical manifest order, guarded concurrent and stale topic requests with topic-ID refs and abort cleanup, used functional state updates, and kept a one-time layout-effect anchor correction for prepends at `scrollTop = 0` where Chromium suppresses native scroll anchoring. Reader UI, IDs, stored progress, bookmarks, highlights, notes, educational content and lazy topic loading are unchanged.

Changes are in `src/booksenginex/PublicBooks.jsx`. `booksenginex/browser.test.mjs` now asserts continuous append scroll stability, ordered unique topic IDs and one-time loading; new `booksenginex/scroll.test.mjs` verifies synthetic and real large books. Real-content verification used Economics for Management (5 units, 64 topics, 326 questions) for full forward 1->64 and reverse 64->1 traversal with delayed responses, repeated bidirectional and rapid scrolling, slow-network anchoring checks, unique ordered IDs, refresh progress restoration, search, bookmarks, highlights, notes, topic navigation, appearance/theme/font/width/spacing and zoom. Delayed managed-image, KaTeX, measured SVG and table growth above the viewport preserved the visible anchor. Mobile 390x844 verified append/prepend, collapsed/expandable contents and no horizontal overflow. Investment Analysis and Portfolio Management (5 units, 99 topics, 211 questions, 127 tables, 171 KaTeX equations, 10 SVGs) passed full forward and reverse traversal. All BooksEngineX API/content/import/math-svg/reading-normalize/highlights/reader-index/smart-validator/migrations/browser/scroll suites, required ExamEngineX smoke/parser and AdsManagerX config/GPT suites, both builds (`npm run build`, `npm run build:cloudflare:production`, which pre-rendered 99 covers), and `git diff --check` passed. The synthetic scroll suite also passes without local fixture paths.

Committed as `58875f7` and pushed to `origin/main`. Production `onlibry-web` active version `7d27d5c7-6d50-43fe-881c-50cd74708de2` (after same-release upload `0e7755b8-b733-4acd-b55f-7f2368cec951`) serves 100% traffic; no migration or configuration change was needed. Live `/books`, both book details routes and the catalog returned 200, and live `/assets/PublicBooks-GsspMY9I.js` matched the local production build SHA-256. For rollback explicitly restore the prior release version `aac76e55-f7f3-4991-b7cc-b363289623bc`: `npx wrangler rollback aac76e55-f7f3-4991-b7cc-b363289623bc --config wrangler.jsonc` (the default rollback would target the same-release intermediate).

### 19 December 2026 — Adaptive SVG production release

Commit `62e632d` deployed to `onlibry-web` as `aac76e55-f7f3-4991-b7cc-b363289623bc`. The required ExamEngineX and AdsManagerX tests, BooksEngineX browser tests, and both production builds passed. Live `/books` returned 200 and the public reader asset matched the verified build. The Cloudflare build skipped cover pre-rendering after a fetch failure. No database migration was required. To roll back, restore the previous Worker version in Cloudflare deployment history.

## Adaptive SVG diagrams

The shared SVG block renderer measures sanitized artwork in the browser, including text, transformed shapes, strokes and markers. A padded viewBox contains artwork outside the original bounds while retaining the original coordinate system. Diagrams fit the reader width proportionally and use adjustable height limits of 500 px on desktop and 350 px on mobile. Measurements refresh after fonts load and when the reader width changes. Diagrams open in a zoomable dialog.

Source validation reports potential label overlaps, connector crossings and disconnected geometry. The renderer repairs framing and scaling automatically. Author intent determines how labels and connectors should be rearranged. Stored SVG source, book data and reader progress retain their existing formats. Baseline `6012989` on main.

The BooksEngineX, ExamEngineX and AdsManagerX regression suites passed. Chromium verified small, oversized, wide, tall, malformed and overflowing SVGs, local references, stripped executable content, layout warnings, width limits and the zoom dialog. Offline browser verification and the refreshed admin manual PDF checks passed.

## Guest book, PDF, mock and quiz access

Production web routes enforce the book quota through the shared guest-sample table. Book pages expose table-of-contents data for browsing. Reading, direct content and offline package requests enforce the selected book. The API lifecycle fixture covers anonymous and signed-in access.

## 19 December 2026 — Stable IDs during HTML and JSON replacement

The scoped editor rejected source IDs before normalization. Smart Validator separately rewrote a scoped HTML attribute and tried to find a chapter ID outside the JSON wrapper. Whole-book replacement could pass a source ID or slug into the draft schema. The save handler already updated by selected catalog ID and revision. It now uses the selected row's slug and discards any nested source book ID before validating.

The authoring import pipeline normalizes HTML and JSON before checking the resulting draft. Scoped replacements keep the selected ID. Whole-book and nested replacements retain explicit IDs and match regenerated IDs by unique titles or block text under the corresponding parent. A single-question replacement changes only the selected question. The source validator uses the same draft check as preview and apply. The publish path still writes a version under the existing catalog row.

The implementation is in `booksenginex/import-identity.mjs`, `api.mjs`, `smart-validator.mjs` and the Books admin import, source editor and HTML parser. The disposable SQLite lifecycle fixture verifies the old slug and topic route, stable question and passage IDs, unchanged progress, bookmarks, highlights, notes and a purchased-book entitlement, and stable catalog row count across save and publish. Verified baseline `15776af` on `main`.

All 48 BooksEngineX, ExamEngineX and AdsManagerX regression tests passed. Chromium covered ordinary HTML creation, scoped JSON and HTML updates, non-blocking warnings, malformed source, chapter replacement, whole-book HTML replacement, saving and publishing. The offline Chromium fixture, `npm run build`, `npm run build:cloudflare:production`, and the regenerated admin manual's PDF checks passed.

Rebased the fix onto GitHub main `ecbe7fb`, retaining the upstream scoped HTML parser, localized repairs and guest access controls. The combined release passed BooksEngineX, ExamEngineX, AdsManagerX, guest access and PDF delivery regression suites. The online and offline browser fixtures and admin handbook PDF verification passed again.

GitHub main commit `bb5e88b` is deployed to production `onlibry-web` as version `fbc75cef-19e1-4875-b312-0a8de7693d5c`. Both builds passed. A live check confirmed that the Books admin bundle matches the verified build, the Books and mock exam catalogs load, anonymous Books admin requests return 401, and the guest table of contents loads without claiming a sample. Migration 0031 and the matching file and ExamEngineX Workers were already live before this rollout.

Production `onlibry-web` version `39829e81-7c5b-4139-a293-1b1d5bb78d9a` was deployed from the verified workspace build. Rollback version `3b88ef06-b93b-4130-bf7c-c15ce1e073a8` restores the prior Worker. The release requires no database migration.

The live homepage, Books catalog, admin shell and catalog API returned 200. The live Books admin bundle matched the verified local asset byte for byte. The anonymous admin API returned 401. Authenticated save and publish were covered in disposable fixtures. Production Books records were left untouched during verification.

## 19 December 2026 — Continuous reader blank-screen fix

Production reproduced the reported `PublicBooks-CsbNboei.js` stack in Economics for Management at section 1.2 and in Investment Analysis and Portfolio Management at 2.10.4 Beta Coefficient. The Chromium source stack maps `Be` to `numberedHtmlList`, `He` to `normalizeBookMarkup`, and `Ze` to `Markup` and its `useMemo` callback. The formatter removed every paragraph in a numbered run and then tried to insert its list before the first detached paragraph.

The list now takes its place while the anchor is attached. It retains inline nodes, paragraph attributes and intervening whitespace used for selection offsets. Nested list-title emphasis respects existing emphasis and heading normalization moves the original child nodes. Both transformations operate on detached templates. A formatting error renders the sanitized passage, and a topic boundary offers a retry while the rest of the reader stays mounted. The collapsed-answers preference now evaluates per question, including direct question links. The note editor keeps its anchor when focus moves to the textarea.

Reader source changes are in `reading-normalize.js`, `BookBlock.jsx`, `ReadingTopic.jsx`, `PublicBooks.jsx` and `ReaderErrorBoundary.jsx`. `booksenginex/browser.test.mjs` covers nesting, title emphasis and idempotence.

The DOM audit covered HTML import templates, numbered paragraph moves, heading replacement, automatic bold, highlight text splitting and replacement, the editor's range insertion, SVG attribute normalization and KaTeX generation. Highlight application walks validated non-overlapping ranges from right to left in its own template. SVG normalization edits a parsed tree and KaTeX generates markup strings. Reader memo callbacks work with strings and detached nodes.

Verified from baseline `9936f45`. The BooksEngineX, ExamEngineX and AdsManagerX run passed 47 tests. The online and offline Chromium fixtures and both production builds passed. The online fixture exercised topic-only mode, appearance settings, zoom, question and search navigation, highlights, notes, bookmarks and progress persistence. The offline fixture uses Chromium's native reconnect event to avoid racing the withdrawal check. An injected formatting exception kept the sanitized source passage and the surrounding reader visible with zero uncaught errors.

## 15 December 2026 — Study tools and reader settings (deployed; browser checks pending)

**Release status:** Commit `bf45c21` is pushed and `onlibry-web` version `42044e6b-75aa-4824-ba64-10640982ee9a` serves 100% traffic. The live Books catalog loaded the new reader bundles. Browser interaction checks remain unverified; see `HANDOVER.md` for the manual checklist.

Added conservative render-time point-title emphasis and definition/example/note callouts; a persisted left/justify setting; anchored color highlights and personal notes with contextual actions, editing, deletion, navigation and Markdown export; and a dedicated Bookmarked Questions list with search, chapter filter, count and direct question navigation. Existing question `difficult` flags remain stored and map to bookmarked state unless the new explicit bookmark state overrides them. Uses current progress storage/sync and stable IDs; no stored content or schema changed. BooksEngineX unit/API/content/import/math/SVG/smart-validator tests, required ExamEngineX/AdsManagerX tests, both production builds and `git diff --check` pass. Browser fixture is blocked because Puppeteer cannot launch Edge (process exits with code 0 and no stderr); desktop/mobile/theme and end-to-end verification is pending. Work is uncommitted and undeployed. Run browser test in a launchable Edge environment, complete responsive/theme checks, then rerun verification before release.

Browser follow-up: headless Edge cannot launch (exit code 0), while in-app Chromium and desktop Edge cannot reach local Vite (`ERR_CONNECTION_TIMED_OUT`). No fixture assertions executed. Release still requires manual desktop/mobile/theme, settings persistence, highlighting/notes, question bookmark/search/filter/navigation, authenticated sync, search/zoom/SVG/KaTeX checks; see the current task entry in `HANDOVER.md` for the checklist. Not committed or deployed.

Release update: commit `bf45c21` is pushed to `origin/main`; Cloudflare `onlibry-web` version `42044e6b-75aa-4824-ba64-10640982ee9a` is at 100%. Live `/books` loaded `PublicBooks-DBWTOe8j.js` and `books-DLq89Io0.css`. Feature-level interactive desktop/mobile/theme/persistence/sync checks remain unverified; see `HANDOVER.md` for the manual checklist.

## 15 December 2026 — Reader content formatting

Added non-destructive reader normalization for `data-type="subheading"`, unambiguous standalone heading labels, HTML heading levels, and sequential numbered paragraphs in HTML and JSON blocks. Numbering style, starting value and block IDs remain intact. Scoped `books.css` improvements cover natural paragraph wrapping, hierarchy, question/answer spacing, semantic lists, tables, equations, SVG and images. No stored book content/schema or unrelated modules changed. `reading-normalize.test.mjs`, BooksEngineX content/import/math/API suites, required ExamEngineX/AdsManagerX suites, both production builds and diff checks passed. Extended `browser.test.mjs`, but its Edge process exited immediately (code 0), leaving theme/viewport visual verification pending. Commit `6b65b6f` is pushed to `origin/main`; **not deployed**. Run the browser fixture successfully before release.

## 15 December 2026 — Production admin access recovery check

An already-open production admin tab initially reported `Book administrator authorization required`. After a full page refresh, the existing authorized account loaded all 7 books from BookAdminX; the production Users admin panel also loaded and continued to mark the owner as `Protected admin`. Anonymous `GET /api/books?action=list` remains denied. Commit `68780e7` only changed the public Razorpay key ID; no Books/Admin auth source or Worker binding changed. Evidence points to stale tab/session auth state recovered by reload, but does not isolate a specific token/cache mechanism. No source change or production write was made. Authenticated ordinary-user denial still needs the Firebase Auth emulator, which was unavailable locally (`127.0.0.1:9199` refused the test connection).

## 14 December 2026 — 1000 KiB Book Content Limit

Increased per-book content limit from 384 KiB to 1000 KiB (`1,024,000` bytes) across `booksenginex/content.mjs`, `booksenginex/api.mjs`, `booksenginex/smart-validator.mjs`, `src/booksenginex/authoring.js`, `src/booksenginex/SourceWorkspace.jsx`, and docs. Verified 990,797-byte create/save/publish/manifest/topic lifecycle in `api.test.mjs`, `smart-validator.test.mjs`, and `npm run build:cloudflare:production`.

## 14 December 2026 — KaTeX/SVG Rendering & Smart Auto-Fix V2

Added `src/booksenginex/mathSvg.js` and `booksenginex/math-svg.test.mjs`, upgraded `BookBlock.jsx` (`BookSvgDiagram`, `MathText`, `Equation`, `Markup`, `formula`), `html.js`, `authoring.js`, `SourceWorkspace.jsx` (scoped HTML/JSON validation & Auto-Fix-on-Apply), and `booksenginex/smart-validator.mjs` (LaTeX backslash JSON repair, HTML named entities, `<thead>`/`<th>` normalization, attribute stripping, delimiter/SVG/MCQ/table auto-fixes). Passed 25/25 `smart-validator.test.mjs`, 5/5 `math-svg.test.mjs`, `content.test.mjs`, `import.test.mjs`, ExamEngineX/AdsManagerX regressions, and `npm run build`.

## 14 December 2026 — Compact cards and reader defaults

The public catalog, reader shelves, Home, search and linked collections use the shared 184 px book card with access, progress and resume navigation. Removed per-card topic completion counts. SmartReaderX uses Comic Sans MS by default, with Smaller text on mobile and Device default on desktop. Existing overrides remain available and cover rendering stays on book details. Baseline `50b4751`. See `HANDOVER.md` for release verification.

## 14 December 2026 — English public SmartReaderX guide

Translated the public Books and SmartReaderX instructions in `src/pages/UserManualPage.jsx` into English. This is a copy update to the public guide. BookAdminX handbook source and PDF retain their existing wording.

## 14 December 2026 — BookAdminX and SmartReaderX guides

On baseline `6c5f4db`, expanded `docs/manuals/source/handbook.md` and refreshed `ADMIN_MANUAL.md` for BookAdminX authoring and publishing. Documented the visual editor and supported paste shortcuts, source validation and import review, commercial benefits, PDF, offline copies, templates, media and support tools. The public `/user-manual` now covers catalog search, SmartReaderX, progress, PDF preparation and offline reading. Regenerated the admin control inventory and verified the 212-page handbook PDF. Release `07e5eb1` is deployed to Cloudflare `onlibry-web` version `a2068203-5927-41e1-b2c1-d31186d5cf53`. The production bundle and PDF were checked against the release and the public guide was verified in Chromium. See `HANDOVER.md` for the signed-in check.

## 14 December 2026 — Smart Import Validator & Auto-Fix System V1.0

Added the deterministic single-pass validation, diagnostic, formatting normalization, ID preservation, and one-click auto-fix engine in `booksenginex/smart-validator.mjs` with the compact `src/booksenginex/ValidationPanel.jsx` integrated into `SourceWorkspace.jsx`, `ImportWorkspace.jsx`, and `BookAdmin.jsx`. Supports Strict, Smart, and Auto-Fix modes, exact line/column **Go to Error** navigation, before/after diff preview, undo/restore, structural limit usage indicators, and safe splitting for oversized topics (>150 blocks), paragraphs (>12,000 chars), lists (>100 items), tables (>100 rows), and `answerBlocks` (>20). Added 20 regression test groups in `booksenginex/smart-validator.test.mjs` and reference docs in `docs/booksenginex/SMART_IMPORT_REFERENCE.md`.

## 14 December 2026 — Books in Home Continue Learning

The shared account progress query powers signed-in Home Continue Learning as of `1a2edca`. Production Home displayed Total Quality Management at 11% and linked to the saved topic.

## 14 December 2026 — Reading progress

Verified live on release `a93e285`. In a signed-in Edge session, the Total Quality Management reader advanced from 9% to 11% on scroll. Continue Reading showed 11% on direct navigation with zero manually completed topics. The live catalog and Books API returned HTTP 200.

Baseline `836d3e2`. The reader measures visible topic progress while scrolling, stores it through IndexedDB and syncs it through the existing signed-in progress API. Continue Reading combines synced partial percentages with manually completed topics. Changes cover `PublicBooks.jsx`, `progress.js`, the account progress route and its tests. The targeted Chromium reader test advanced from 22% to 33% and retained progress across reload. API fixtures checked partial Continue Reading progress and monotonic sync. Verify the signed-in shelf after deployment.

## Books V2 theme, homepage search and import follow-up

The PDF and Books libraries use the site's light palette even when the device requests dark mode. File card actions and tags have stronger contrast. The cart menu owns header commerce links, and Home opens grouped public search results in a dialog. Books source editing and import accept ordinary HTML, code fences, and Books JSON with omitted default schema fields. The reader continues to use its own theme preferences.

The verified baseline is `33c8851`. This patch touches the Header, Home, search, Library styles, PDF file cards, Books source editors and parsers, the Chromium fixture and admin manual. The Chromium fixture, Books API and parser tests, ExamEngineX and AdsManagerX regressions, `npm run build`, and handbook PDF verification passed locally.

Production serves the `main` fix at `16e3e7e`. Cloudflare reported `onlibry-web` version `8525b7d1-597a-4936-aeec-1f1abf92bba9` at 100% traffic, with `c068a2ce-1f73-4b77-af39-6084683b4d16` as the preceding version. The live browser verified Home search, the cart menu and contrast on `/files?tab=all` and `/books` with dark system preferences. The BookAdminX create route and deployed import bundle responded. The signed-in draft import passed in the local browser fixture. No production draft was created and no migration was needed.

If further import acceptance is needed, use a disposable draft in signed-in BookAdminX and validate both an HTML fragment and JSON with a `units` array before applying either to an existing book.

## Books V2 rollout (13 December 2026)

The release candidate continues from verified GitHub main `d84d90c`. BookAdminX now provides chapter, topic and question workspaces, rich question and answer blocks, scoped JSON and HTML editing, import review, and dependency-aware deletion. Books discovery uses PDF Files-style shelves and collections, and SmartReaderX uses a dedicated accessible document viewport. Changes are scoped to `booksenginex/`, `src/booksenginex/`, the Books branches in `MainLayout.jsx`, the handbook and migration `0029_books_author_discovery.sql`.

Local verification passed for Books API and migration, Chromium admin and reader fixtures, offline reading, SubscriptionX emulator and the ExamEngineX, AdsManagerX and Cloudflare regressions. Chromium captured 170 screenshots at ten viewport sizes. The admin control inventory and downloadable handbook were rebuilt and verified.

Released commit `344f226` to GitHub main and deployed `onlibry-web` version `5980f23b-8afc-447a-8dcf-cfaad35153b1`. Production D1 applied `0029_books_author_discovery.sql`, which adds a partial author index to immutable publication metadata. The pre-release Worker version recorded for rollback is `91108006-ab7d-4d07-83b5-efc07d297886`.

Verified on `onlibry.in` with the signed-in admin and a public browser tab. BookAdminX imported and published a clearly labeled fixture with two chapters, three topics and two questions. The public catalog linked to its details page, and the reader loaded the new Books stylesheet, fit the 1280 px browser viewport and zoomed from 100% to 110%. The fixture `books-v2-qa-reader-verification` was then unpublished and archived. It disappeared from discovery and its direct public URL displayed Book not found. Live payment and paid-reader entitlement checks were outside this production smoke test. Continue with the archived fixture for an authorized follow-up when needed.

## 13 December 2026 — Master UI/UX redesign and production release

BooksEngineX V1.0 is live on `https://onlibry.in`. The release followed the production migration/activation sprint recorded below: migrations `0016`-`0028` are applied, `BOOKS_ENGINE_ENABLED=true` and `VITE_BOOKS_ENGINE_ENABLED=true` are set on the existing Workers, and `/api/books` is serving.

The master redesign replaced the narrow `.books-shell { max-width: 1180px }` stylesheet with a scoped Books design system in `src/booksenginex/books.css` (tokens, full-width workspaces, tables, badges, cards, three-panel editor and reader, breakpoints at 1500/1240/980/720/430, reader themes and reduced motion). `BookAdmin.jsx`, `PublicBooks.jsx`, `ReadingTopic.jsx`, `MediaLibrary.jsx`, `BookAnalytics.jsx` and `ReaderSettings.jsx` were restructured to use it:

- BookAdminX now has a secondary navigation (All books, Create book, Templates, Media, Settings), a real dashboard table with counts/search/status filters, a two-column create page, a template gallery and a three-panel Visual Book Builder. A new `admin-counts` Books API action supplies the dashboard totals.
- The public catalog has a filter sidebar and cover-first card grid; Book Details is multi-column with real counts and a dedicated contents section.
- SmartReaderX adds a compact header, progress bar, collapsible contents rail, optional Study tools panel, sticky mobile controls and a Full width reading option.

All existing handlers, routes, entitlement checks and student mock-test/quiz flows are untouched. Live checks: admin dashboard/create/templates/media/settings/edit, catalog, details and reader render with no console errors and no horizontal overflow. The in-app browser viewport is fixed at 912 CSS px and blocks zoom and popups, so the fixed-width screenshot set at 1920/1536/1440/1366/1024/430/390/360 is still open; the shipped media queries were audited in the browser instead. The handbook chapter, control inventory and 202-page PDF were regenerated.

Next: capture the manual viewport set, then close the remaining non-blocking gaps (recommended/popular discovery rows and nested section numbering). See [verification](TEST_REPORT.md), [acceptance](ACCEPTANCE.md) and [coverage](MASTER_COVERAGE.md).

## 13 December 2026

Starting commit c8f4137 on main. Verified BooksEngineX foundation commit e39bf86. The foundation spans `booksenginex/`, `src/booksenginex/`, Worker and SPA routes, app and admin navigation, Vite flag handling, `wrangler.jsonc`, D1 migration `0016_books.sql` and the admin handbook. The worktree already contained separate InstaPublishX documentation and temporary commerce review files when work started.

Local D1 migration and indexed catalog plan, browser smoke and HTML round-trip, Books API lifecycle, SubscriptionX, required ExamEngineX and AdsManagerX regressions and Vite build passed. Public flags remain absent. See [implementation status](IMPLEMENTATION_STATUS.md) and [verification](TEST_REPORT.md).

Continue from the existing implementation. Start with git status and run the Books API test. Extend v1 content validation and rendering for nested blocks and durable media before broad import and template tools. Verify authenticated authoring with an isolated Firebase/D1 fixture. Follow the [deployment gate](DEPLOYMENT.md) before release.

## 13 December 2026 — Advanced content and local study

Continued from e39bf86. Added structured rich blocks, one preview and reader renderer, visual editing controls, opt-in autosave, canonical file transfer, reader preferences and IndexedDB study tools. No migrations or production settings changed. See the [57-section coverage index](MASTER_COVERAGE.md) for incomplete release areas.

Next define the book-scoped media reference and authorization contract, reuse the existing R2 binding under a Books prefix, add template snapshots and mapped spreadsheet import, and verify real authenticated authoring with isolated Firebase and D1. Implement account-scoped synchronization before integrating paid Books access. Production BooksEngineX stays disabled.

## 13 December 2026 — Media, templates, imports and free-book account progress

Continued from 8863a58. Migration 0017 adds the media library, immutable reference protection and template snapshots. Migration 0018 adds revisioned authenticated progress and saved books. The authoring UI adds the media view, template builder, and reviewed bulk import. The reader uses publication-scoped image URLs and keeps a local pending queue for authenticated progress. Production flags, checkout, resources and records were untouched. The shared handbook chapter and its control inventory were updated. The downloadable PDF is deferred until release acceptance.

Next define and implement the authoritative SubscriptionX grant contract for reading, PDF download and offline access. Test revocation, expiry and independent benefit grants before connecting restricted media delivery. Confirm the shared R2 bucket is private through isolated staging checks. Then implement book PDF jobs and caching, package and ad integration, offline reading and remaining ecosystem/staging acceptance.

## 13 December 2026 — SubscriptionX and restricted reading

Continued from verified baseline `3f3232d`. Migration 0019 extends the shared D1 schema for book prices and versioned package and purchase permissions. SubscriptionX keeps book entitlements in its existing scoped rule, order, reservation and refund lifecycle. BookAdminX sets prices and purchase terms. The Books Worker uses verified identity and current publication state for reading, managed media and account progress. Both Books and Books checkout flags are unset in production configuration.

Continue with secure publication manifests, opt-in samples and protected server search. Add AdsManagerX placements wired to the independent ad-free decision, then implement server-side PDF jobs and offline delivery. Run isolated Firebase and R2 acceptance before enabling Books anywhere public.

## 13 December 2026 — Protected delivery and AdsManagerX

Continued from verified `a072a7c`. Migration 0020 adds an optional published sample, reader manifest and bounded search projection to the existing Books tables. SmartReaderX loads one authorized topic at a time, searches the current version on the server, and uses version-scoped managed image requests. The three Books ad placements reuse AdsManagerX and default to off.

Next build server-side book PDFs with the existing Browser Rendering governor and private R2. Check the independent PDF capability before requesting a job or receiving the cached file. Then add offline content leases and remaining ecosystem integrations. Staging and handbook PDF remain release gates.

## 13 December 2026 — Book PDF jobs and secure delivery

Continued from verified `e243d70`. Migration 0021 and the existing render-queue entry support entitlement-gated PDF generation, status and download from a publication-scoped private R2 cache. BookAdminX snapshots three PDF layouts and plain-text header/footer variables. The Chromium renderer embeds managed assets and blocks external resource loads. No production PDF jobs or publishing took place.

Continue with account-scoped offline packages, expiry and progress reconciliation, followed by remaining reader, ExamEngineX, FileCollectionsX, global search, SEO and activity integration. Run authenticated staging acceptance and final handbook generation before production assessment.

## 13 December 2026 — Offline books

Continued from verified `666a495`. Migration 0022 allows explicit offline access for free books. The versioned offline endpoint reuses SubscriptionX permissions and the existing managed media binding. The offline shell reuses the reader and its IndexedDB progress pipeline. Account-scoped copies can be read within their lease and are revalidated on reconnect.

Next implement remaining study tools, ExamEngineX and FileCollectionsX links, global title search, SEO and activity. Finish authenticated offline synchronization and revocation in the existing staging environment. Production remains disabled.

## 13 December 2026 — Highlights and study overview

Continued from verified `a8c1902`. SmartReaderX supports passage selection, persistent highlights, per-topic review and removal, and a summary of completion, bookmarks, notes and highlights. The same reader and progress schema support local offline copies. The server validates highlighted quotes against the current published source.

Continue with ExamEngineX and FileCollectionsX links, public title discovery, SEO and LoggerX. Continuous reading, reporting and authenticated acceptance remain open.

## 13 December 2026 — Ecosystem links, discovery and reporting

Continued from verified `adbeff9`. Migration 0023, Books endpoints, Site Search and RenderX/SitemapX add indexed public title discovery. BookAdminX links to the existing exam catalog and published FileCollectionsX URLs. User Activities receives meaningful book reads. Notice & Feedback receives signed-in topic reports.

Next finish continuous reading and remaining acceptance gaps. The original master brief has not been located in the checkout. Authenticated staging, R2 privacy, hosted jobs, rollback and the final handbook export remain release gates.

## 13 December 2026 — Continuous reading

Continued from verified `d9deecd`. Continuous reading now keeps adjacent topics on the page, loads each requested topic within the active publication, and updates the saved reading position. The same topic renderer supports the online and offline modes.

Continue with rich answer blocks and remaining authoring and release acceptance. See `ACCEPTANCE.md` for the manual and staging gates.

## 13 December 2026 — Rich question answers

Continued from verified `393c16a`. Questions and MCQs now support structured answer blocks. Stable IDs, template copies, safe HTML round-trip, restricted media handling, search, the reader and PDF rendering use the same content. Existing plain answers remain supported.

Continue with the remaining metadata and authoring requirements, then complete authenticated staging and the final release inventory.

## 13 December 2026 — Release reconciliation

Starting commit `a3e36b4`, independently verified on GitHub main. Recovered the original 57-section specification from the prior attachment. The `codex/booksenginex-reconciliation` checkpoint preserves the recovered Books and SubscriptionX changes, full metadata and book JSON transfer, version-scoped public covers, category/access discovery, PDF metadata and commercial condition fixtures. The complete local D1 sequence and existing commerce records passed upgrade checks. The handbook PDF and its inventory were refreshed. The [test report](TEST_REPORT.md) records the scope and failures.

Production D1 has all nine Books migrations pending. The [deployment evidence](DEPLOYMENT.md#13-december-production-reconciliation) captures the live baseline and rollback information. No isolated hosted Books staging database was found. Continue from this branch with the [remaining requirements](MASTER_COVERAGE.md) and the [write-isolated authenticated acceptance proposal](DEPLOYMENT.md#authenticated-acceptance-proposal). Keep the production release held until both hosted and implementation gates pass.

## 13 December 2026 — Settings, authoring, discovery and activity

Started from `9f6d2c4`. Module settings are versioned and enforced through draft defaults, publication, media upload, PDF retries and progress sync. The catalog supports indexed facets, title/date pagination and private Continue Reading. The editor duplicates nested content with new IDs and preserves identities when items move. The reporting panel shows actual deduplicated activity without study text. The gateway regression now tests current D1-only ownership. See [verification](TEST_REPORT.md).

Continue with the isolated Google sign-in workflow on loopback and the remaining nested sections, numbering, non-destructive retention and hosted acceptance. Production has not received the new migrations or feature flags.


## 13 December 2026 - Version retention and loopback isolation

Continued from `aec8b3e`. Publishing now applies a module-level version retention window (`38910d9`). The prune runs in the same batch as the publish: dependent PDF jobs and collection references are deleted first, then snapshots older than the window, and the live version is never eligible. Zero keeps the full history, so the default behaviour is unchanged. `api.test.mjs` proves a four-publication book keeps `[4,3,2]` with retention 2, that collection references follow the same window and that `PRAGMA foreign_key_check` stays clean; the settings validator rejects out-of-range values. The control appears under BookAdminX **Settings -> Service limits** and is documented in the handbook.

The loopback acceptance harness now records a one-way actor hash per verified identity and exposes read-only evidence endpoints (`/_acceptance/state`, `/_acceptance/books`, `/_acceptance/progress`), so acceptance can be verified without printing account identifiers. `isolation-preflight.mjs` passes 21/21: loopback-only HTML, CSP without hosted Firestore or Razorpay, disabled checkout, no `/api/*` proxying beyond Books, 401 for anonymous admin actions, 403 for cross-origin writes and foreign hosts, and in-memory D1 at 28 migrations.

Still open: the authenticated admin and student run. The in-app browser cannot complete Firebase sign-in, so it has to happen in Chrome/Edge at `http://localhost:4179/login`. After that, hosted Browser Rendering, private R2 verification and the production migration/rollback rehearsal unblock.
## 24 December 2026 — Shared admin dialog surface

BooksEngineX authoring and deletion dialogs now use the shared body-portal native dialog surface. The shared shell provides top-layer rendering, viewport-bounded independent body scrolling, a stable header, Escape handling, focus restoration and nested modal support. Local verification is pending; do not claim responsive browser acceptance until desktop/mobile/zoom interactions are exercised.
