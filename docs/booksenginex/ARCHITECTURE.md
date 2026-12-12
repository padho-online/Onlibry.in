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
