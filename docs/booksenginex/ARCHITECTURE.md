# Architecture

Inspected main at c8f4137. The production-host architecture in source uses Vite static assets on the onlibry-web Cloudflare Worker. Cloudflare deployment metadata could not be read because Wrangler could not refresh the stored OAuth session. No claim is made about the version currently receiving traffic.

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
