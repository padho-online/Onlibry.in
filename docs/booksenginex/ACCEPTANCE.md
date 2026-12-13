# Release acceptance

PASS applies to the local implementation and the evidence in [Verification](TEST_REPORT.md). BooksEngineX V1.0 is released on `https://onlibry.in`; the only open acceptance item is manual capture at the fixed desktop and phone widths listed in the redesign section. See [Master specification coverage](MASTER_COVERAGE.md) for all 57 sections. PARTIAL indicates incomplete implementation or acceptance. NOT TESTED includes pending features.


## Existing functionality

| Requirement | Status |
|---|---|
| Existing PDF Files remain functional. | NOT TESTED |
| Existing file URLs remain compatible. | NOT TESTED |
| Existing file collections remain functional. | NOT TESTED |
| Existing purchases remain intact. | NOT TESTED |
| Existing subscriptions remain intact. | NOT TESTED |
| Existing authentication remains functional. | NOT TESTED |
| Existing admin modules remain functional. | NOT TESTED |
| Existing mock tests and quizzes remain functional. | NOT TESTED |

## BooksEngineX

| Requirement | Status |
|---|---|
| Onlibry Books is available as a separate module. | PARTIAL |
| Admin can create books. | PARTIAL |
| Admin can select reusable templates. | PARTIAL |
| Admin can create custom templates. | PARTIAL |
| Admin can manage units and topics. | PARTIAL |
| Duplicate and move authorized draft structure without reusing copied IDs. | PASS (local UI and canonical fixtures) |
| Admin can save revisioned Books defaults and runtime limits. | PASS (local API and UI) |
| Admin can create questions and answers. | PASS (local plain and rich answer fixtures) |
| Admin can create theory-based books. | PARTIAL |
| Admin can insert images. | PARTIAL |
| Admin can insert SVG. | PARTIAL |
| Admin can insert equations. | PARTIAL |
| Admin can insert tables. | PARTIAL |
| Admin can manage media. | PARTIAL |

## Editors

| Requirement | Status |
|---|---|
| Visual Editor works. | PARTIAL |
| JSON Editor works. | PARTIAL |
| HTML Editor works. | PARTIAL |
| All editors share the canonical model. | PASS |
| Stable IDs are preserved. | PARTIAL |
| Invalid content is rejected. | PASS |
| Autosave works. | PARTIAL |
| Undo and redo work. | PARTIAL |
| Excel import works. | PARTIAL |
| CSV import works. | PARTIAL |
| JSON import and export work. | PARTIAL (content and full-book JSON implemented, hosted acceptance pending) |
| HTML import and export work. | PARTIAL |

## Publishing

| Requirement | Status |
|---|---|
| Draft preview works. | PARTIAL |
| Published versions are immutable. | PASS |
| Publishing works. | PASS |
| Publish Update works. | PASS |
| Version history works. | PASS |
| Restore works. | PASS |
| Failed publication preserves the previous version. | NOT TESTED |

## SmartReaderX

| Requirement | Status |
|---|---|
| Reader loads published content. | PASS |
| Desktop reader works. | PASS |
| Mobile reader works. | PASS |
| Dynamic index works. | PASS |
| Exact question navigation works. | PASS |
| Continuous scrolling works. | PASS (local browser) |
| Search questions works. | PARTIAL |
| Search answers works. | PASS |
| Images render correctly. | NOT TESTED |
| Equations render correctly. | PARTIAL |
| SVG renders correctly. | PARTIAL |
| Tables render correctly. | PARTIAL |
| Reader themes work. | PARTIAL |
| Large books load efficiently. | PARTIAL (362,533-byte book exercised locally, hosted performance pending) |

## Student tools

| Requirement | Status |
|---|---|
| Continuous reading keeps adjacent topics on the page. | PASS (local browser) |
| Reading position is saved. | PARTIAL |
| Resume Reading works. | PARTIAL |
| Viewed and Completed are independent. | PARTIAL |
| Completion percentages are accurate. | PARTIAL |
| Bookmarks work. | PARTIAL |
| Personal notes work. | PARTIAL |
| Highlights persist. | PASS (local selection, persistence and sync fixture) |
| Difficult question tracking works. | PARTIAL |
| Self Study Mode works. | PARTIAL |
| Revision Mode works. | PARTIAL |
| My Books works. | PARTIAL |
| Continue Reading shows the account's recent positions. | PASS (local API) |
| Cross-device synchronization works. | PARTIAL |
| Content reporting works. | PASS (local signed-in API fixture) |

## Commercial integration

| Requirement | Status |
|---|---|
| SubscriptionX recognizes books. | PASS (local) |
| Package Maker supports books. | PASS (local API and build) |
| Dynamic book packages work. | PASS (local) |
| Free reading works. | PASS |
| Premium reading works. | PASS (local API) |
| Public previews work. | PASS (local published sample) |
| PDF entitlement is independent. | PASS (local decision) |
| Offline entitlement is independent. | PASS (local decision) |
| Ad-free entitlement is independent. | PASS (local decision) |
| Subscription expiry is enforced. | PASS (local grant window) |
| Permanent purchases are preserved. | PASS (local mocked settlement and refund) |
| Unauthorized premium access is rejected. | PASS (local API and Chromium lock state) |
| AdsManagerX integration works. | PASS (local placement and eligibility) |

## PDF and offline

| Requirement | Status |
|---|---|
| Server-side PDF generation works. | PASS (local Chromium) |
| PDF templates work. | PASS (local layout, variables and pagination) |
| PDF caching works. | PASS (local job/object fixture) |
| Secure PDF delivery works. | PASS (local API) |
| Unauthorized PDF access is rejected. | PASS (local API) |
| Free offline reading works when enabled. | PASS (local API and Chromium) |
| Premium offline policy is enforced within documented technical limitations. | PASS (local independent grant and capped lease) |
| Offline synchronization works. | PARTIAL (queued device progress and API checks, authenticated staging pending) |

## Integration and infrastructure

| Requirement | Status |
|---|---|
| ExamEngineX linking works. | PASS (local published reference and student URL) |
| FileCollectionsX linking works. | PASS (local version-scoped links) |
| Global search discovers books. | PASS (local API and Chromium) |
| Books catalog filters and sorting work with keyset pagination. | PASS (local API and Chromium) |
| SEO metadata works. | PASS (local RenderX fixture) |
| Sitemap integration works. | PASS (local sitemap fixture) |
| Book activity tracking works. | PASS (local LoggerX activity fixture) |
| Admin can inspect privacy-safe book activity totals. | PASS (local authorization, deduplication and browser panel) |
| Existing infrastructure is reused. | PASS |
| No unauthorized infrastructure resources were created. | PASS |
| Database queries are optimized. | PARTIAL |
| Security tests are completed. | PARTIAL |
| Regression tests are completed. | PARTIAL |
| Admin documentation is complete. | PARTIAL |
| Deployment and rollback procedures are documented. | PARTIAL |
| Authenticated hosted Books staging and rollback drill | BLOCKED (no suitable isolated environment confirmed) |
| Authenticated production Books authoring, reading, PDF and offline verification | BLOCKED (staging and release gates pending) |

## Master UI/UX redesign (13 December 2026)

| Requirement | Status |
|---|---|
| Full-width desktop workspaces without narrow centered containers. | PASS |
| Books design system, secondary Books navigation and professional dashboard with real stats and a table. | PASS |
| Two-column Create Book page and a template gallery. | PASS |
| Three-panel Visual Book Builder with a sticky header, compact toolbar, hierarchical structure sidebar and context properties panel. | PASS |
| Proper JSON/HTML workspaces, guided bulk import and a dedicated Access and Monetization section. | PASS |
| Media library, publication/version UI and PDF settings. | PASS |
| Module settings and activity reporting with real data only. | PASS |
| Redesigned public catalog, discovery layout, book cards and catalog filter sidebar. | PASS |
| Multi-column Book Details with real counts and a contents section. | PASS |
| Three-panel SmartReaderX with contents, reading canvas and optional study panel. | PASS |
| Compact reader header, progress bar, hierarchical contents and continuous reading canvas. | PASS |
| Reader appearance settings with themes, fonts, spacing and narrow/standard/wide/full width. | PASS |
| Dedicated mobile reader with sticky controls and reading-safe spacing. | PASS (CSS rules verified; manual phone-width capture open) |
| Loading, empty and error states. | PASS |
| Existing functionality, routes and entitlement checks preserved. | PASS |
| Browser verification at 1920/1536/1440/1366/1024/tablet/430/390/360. | PARTIAL: in-app browser viewport is fixed at 912 CSS px; shipped media queries audited, manual capture pending |
