# Deployment and rollback

Release status is NO-GO. Both feature flags are absent from checked-in production configuration. Existing production routes and bindings retain their settings.

## Local acceptance

1. Run the Books API test against its in-memory SQLite migration fixture.
2. Run the browser test with an installed Chromium executable selected by ONLIBRY_MANUAL_BROWSER. It starts Vite on localhost and intercepts book API calls.
3. For a real local Worker test, apply migration 0016 to isolated local state with Wrangler using the root config and BOOKS_DB binding. Prefer a fresh, dedicated persistence path. Start the Worker with BOOKS_ENGINE_ENABLED=true and BOOKS_LOCAL_DEVELOPMENT=true. Build with VITE_BOOKS_ENGINE_ENABLED=true for that environment.
4. A verified, authorized Firebase admin identity is needed to accept the true admin path. The API fixture tests authorization decisions with an injected verifier.

## Release rehearsal

Record the active production Worker version and the remote D1 migration ledger read-only. Confirm the isolated staging database and staging hostname policy before making any staging write. Exercise publish, update, unpublish and withdrawal of access with disposable data. Finish paid entitlement, assets, caching, and full regression work before enabling public flags.

On rollback, disable API access and rebuild with the UI flag absent or roll back to the independently verified prior Worker version. Retain Books D1 tables and version snapshots. A rollback drill must verify that existing student, PDF Files, account and payment routes continue to work.

For disposable local D1 apply the SubscriptionX migrations through 0021 in order. Media and PDFs require the existing RENDER_JOBS R2 binding. Signed-in book decisions use the existing SubscriptionX service binding and gateway. PDF jobs use RENDER_BROWSER and the existing authenticated render-queue route. Set the UI and Worker Books flags only in the authorized test environment. Keep BOOKS_CHECKOUT_ENABLED absent unless exercising checkout against an isolated fixture. Use the existing global checkout pause for the environment. Verify the R2 binding has no public delivery route before loading restricted materials.

Apply 0022 before testing offline packages. Build with VITE_BOOKS_ENGINE_ENABLED=true to emit the offline reader shell and its asset manifest. Verify authorized download, airplane-mode restart, synchronization, account changes, expiry, and online withdrawal. Existing disconnected copies can remain accessible on their device until lease expiry after a rollback.

Apply 0023 for Books discovery and related collections. An enabled public host advertises `/sitemap-books.xml`. Direct reader, offline, saved and search pages should stay out of search indexes. Confirm an unpublished title disappears from collection links, metadata search and sitemap.
