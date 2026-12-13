# Implementation status

BooksEngineX V1.0 is released on `https://onlibry.in` (13 December 2026). Authoring, delivery, commerce, PDF, offline and ecosystem integrations are live behind the existing Firebase admin allowlist and SubscriptionX entitlement checks. The only open acceptance item is manual capture at fixed desktop and phone viewport widths.

| Area | State |
|---|---|
| Foundation | Existing Worker and D1 reused. Firebase admin guard, independent Books storage, PDF Files navigation label, conditional public and admin routes, and local migration verified. |
| Canonical engine | Stable IDs, v1 schema, nested rich answers, bounded validation and structured HTML round-trip. Supports rich text, restricted HTML, equations, sanitized diagrams, lists, tables and HTTPS images. Managed raster/SVG images have stable references. Deeper hierarchy and large-book storage remain pending. |
| BookAdminX | Create, visual/JSON/HTML editing, reorder/remove, save, preview, publish, status transitions, history and restore. Visual drag handles, undo/redo, opt-in autosave, bibliographic and educational metadata, public covers and full-book JSON transfer are implemented. Nine starter templates, custom template CRUD, media reuse and mapped XLSX/CSV/TSV/text import have local fixtures. The redesigned dashboard has real status counts, search, a status filter and a book table; templates use a gallery; the builder is a three-panel workspace with a sticky header, compact toolbar, anchored outline and properties rail. Other bulk actions remain open. |
| SmartReaderX | Versioned manifest, topic delivery, continuous reading, protected media/search, responsive reading, deep links and reader preferences. The redesigned reader adds a compact header, progress bar, collapsible contents rail, optional Study tools panel, a mobile control bar and narrow/standard/wide/full reading widths. Manual phone-width capture remains pending. |
| Learner tools | Local and authenticated progress, completion, bookmarks, notes, difficult questions, highlights, My Books and topic reports. Real Firebase staging acceptance remains pending. |
| Commerce and integrations | SubscriptionX packages and individual purchases, independent grants, AdsManagerX, ExamEngineX, FileCollectionsX, global discovery, RenderX, sitemap and LoggerX. |
| PDF and offline | Shared Chromium PDF jobs, private R2 cache, independent permission checks, encrypted device copies, lease renewal and progress reconciliation. Hosted rendering and offline account tests remain pending. |
| Deployment | Additive migrations verified locally and applied to production (`0016`-`0028`), with `PRAGMA foreign_key_check` empty and unchanged commerce counts. Both Workers are deployed and public Books APIs are live. See the deployment evidence and recovery procedure. |

Next finish the remaining reader and authoring requirements in the acceptance matrix. Confirm an approved isolated staging strategy for Firebase, R2, Browser Rendering and rollback. The current downloadable handbook is a checkpoint artifact.
