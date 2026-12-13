# Architecture

Inspected main at c8f4137. The production-host architecture in source uses Vite static assets on the onlibry-web Cloudflare Worker. Authenticated read-only Wrangler inspection confirmed version `af2e827e-3843-4c11-ac59-621f47876d99` at 100% on 13 December 2026 IST. The preceding observed deployment was `f527140e-28cc-4a56-b178-7cc3cc67dcf6` at 100%. No rollback was performed.

| Existing contract | BooksEngineX use |
|---|---|
| onlibry-web Worker and its explicit SPA route table | Same-origin Books API and deep links. The legacy api/ entrypoint count stays within its cap. |
| Firebase identity and IndexX server authorization | Admin reads and writes verify the bearer token, UID allowlist and admin profile. |
| SubscriptionX D1 binding | Reused as BOOKS_DB on the frontend Worker. Migration 0016 adds Books tables only. SubscriptionX remains the owner of its existing commerce tables. |
| RENDER_JOBS R2 and shared Browser Run governor | Candidate for a later book PDF job and isolated object prefix. No current Books object operations. |
| Catalog, File Delivery, ExamEngineX, Blog, SubscriptionX and SchedulerX bindings | Existing compatibility surfaces for later integration. |
| AdsManagerX, LoggerX, FileCollectionsX, PWA and sitemap | Existing integration points. Books currently uses ordinary site navigation and the existing page route shell. |

D1 holds a mutable draft and immutable full snapshots. The public queries always resolve the current published pointer. Publishing uses one D1 batch with the same revision predicate on both writes. Restore copies a snapshot to the draft. Slugs remain stable after creation, and the editor uses random stable IDs for units, topics and blocks.

Public catalog pagination uses the status and slug index and fetches at most 25 candidates to show 24. Catalog fetches exclude content JSON. Book details and reading fetch the selected published content as a single bounded document. Subsequent topic navigation and in-book search stay in the browser. Requests return no-store, which keeps unpublished snapshots out of shared caches.

Before enabling large-book production use, split content delivery by immutable version and topic. Add R2 media for durable file storage and indexed references that can authorize access to the exact book’s published media. Retain the draft, publication and authorization contracts through the migration.

## Advanced authoring and device-local progress

The v1 document now supports structured lists and tables, external image URLs, site links, restricted HTML, TeX and sanitized SVG. Draft preview and the reader share one block renderer. Rendering sanitizes markup while mode conversion preserves source text and stable IDs. No pending book image or SVG is fetched by the backend.

Reader preferences are stored locally. IndexedDB progress is keyed by identity and stable book ID. Topic and question state is keyed by stable content IDs. Repeat views of the same topic skip redundant progress writes. These records do not enter D1 and do not provide offline content access or synchronization.

## Media, templates, bulk import and account state

Migration 0017 adds stable asset metadata, templates and reference tables. Triggers update draft, published-history and template references atomically with each content write. Reference-aware retirement removes an asset from the librarian's active results without deleting immutable bytes. Asset hashing happens after SVG normalization. The existing R2 binding stores only the `books/media/` prefix for this module. Public image requests check the exact free publication and never use an object key supplied by the browser. Before premium use, independently verify the shared bucket has no public custom domain or r2.dev access, then apply SubscriptionX entitlement checks at the same boundary.

Templates instantiate canonical snapshots with new content IDs. Reader defaults are applied to new copies when the user has no local override. PDF paper, orientation and pagination settings are retained for a later renderer. Import parsing is client-side. XLSX runs in a separate worker and the editor previews accepted and rejected rows before updating the draft.

Migration 0018 stores authenticated free-book state by verified Firebase UID and book. SQLite JSON merge patches update only changed fields, and revision checks serialize conflicting writes. IndexedDB keeps pending changes on the device until acknowledged. The client rebases when another device advances the revision. The last accepted write to the same field wins. Guest data stays device-local. Saved books use a partial D1 index.

## Version-scoped reader, search and previews

The verified SubscriptionX decision applies to restricted publication manifests, exact topic requests, the scoped search endpoint, managed assets and progress. The reader reads an indexed publication by stable book ID and version, then loads one topic. Search returns at most 30 block links without returning the stored search terms. Older publications build their index in memory when requested. No bulk reindex runs during migration. Responses and protected assets use private, no-store headers.

Migration 0020 stores staff-authored public sample text separately from the manifest and snapshots it on publication. Restricted publications use managed images. Managed asset delivery also verifies the requested version, active publication and exact reference before asking R2 for bytes. The Books ad placements start disabled and use AdsManagerX. Signed-in detail and reader ads wait for the Book-scoped eligibility result. Ads are suppressed for restricted books.

## Book PDF jobs and cache

Migration 0021 stores one render job per book ID, publication version and renderer revision. SubscriptionX PDF permission is checked for request, status and each download. Only the active published version can be rendered or downloaded. The browser renderer reads the bounded publication and exact managed media references, with external resource requests blocked. The existing browser lease and scheduler serve PDF jobs, with existing cover jobs retaining priority on scheduled runs. Successful bytes are stored at a private R2 key derived from the job identity. The queue holds at most 24 current jobs and retries transient failures. Existing R2 objects can be recovered by rerunning the same job without starting Chromium.

## Offline Books

Offline packages require the independent offline benefit or a free book with offline copies enabled. Packs carry the current version, exact managed media, a verified account owner where applicable, and a lease of up to 24 hours for restricted books or seven days for free books. Earlier entitlement expiry shortens a lease. A scoped service worker caches only the offline app shell and versioned static assets. Book data stays in IndexedDB with non-extractable device-side encryption keys and account-scoped lookup. Returning online renews authorized copies and removes revoked or replaced copies. The browser can retain an authorized copy until its lease expires while disconnected. This is application-level access control and cannot prevent a person with control of the device from copying displayed content or tampering with device storage. Account progress uses the existing revisioned merge and can sync for an offline-only account while its grant is active.

## Discovery and related resources

Migration 0023 maintains a public metadata projection when a book is published, unpublished or changes reading access. Title and category searches use prefix indexes, return up to 15 rows, and exclude body text, search indexes and media. RenderX and SitemapX read the same projection. Free titles and restricted titles with a public sample qualify for the Books sitemap, currently bounded to 1,000 URLs. Related collections are indexed by slug and publication version. Books link to existing ExamEngineX student routes and FileCollectionsX. Signed-in topic reports go to the feedback inbox. LoggerX records meaningful reads without copying notes, highlights, search terms or book text.
