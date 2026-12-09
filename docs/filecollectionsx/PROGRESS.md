# FileCollectionsX

## Architecture and local verification

Catalog Worker routes are in `catalog-api/file-collections.js`. The additive migration creates collection metadata, indexed normalized tags and file references in the existing catalog database. Membership always joins live files, excludes hidden and inactive files and resolves public prices using the existing shared resolver. Edit revisions prevent lost updates. Catalog deletion cascades membership references.

SubscriptionX migration `0013_file_collections.sql` adds per-account saved collections and projects collection activity through LoggerX. Quotes use fresh catalog data, sale eligibility and existing entitlement rules. Snapshot-priced orders use the existing Razorpay callback, webhook and reconciliation. Verified bulk checkout grants each file individually for reading. Active access is excluded by default and can be included explicitly. Previously purchased files are excluded.

Public library and collection detail, authenticated admin management, XLSX/CSV/TSV/JSON intake, pagination, saved collections, shared recommendation settings, activity and sitemap integration are under `src/pages/FileCollections.jsx`, `src/pages/admin/FileCollectionsAdmin.jsx`, and the existing gateway. Import batches are restricted to ten rows, and a composite order supports up to 100 paid files.

Run `node catalog-api/file-collections.test.mjs`, `node subscriptionx/test.js`, `node algorithmx/algorithmx.test.js`, `node lib/currentaffairs-combined.test.mjs` and `npm run build`. The browser fixture is `node algorithmx/browser-test.js` with `ALGORITHMX_TEST_BROWSER` pointing at a local Chromium browser. Additional ExamEngineX, AdsManagerX, catalog query cost, secure PDF delivery, Current Affairs generation and retention, and settlement suites passed.

## Production rollout and rollback

Baseline `4beae7d`. Vercel rollback `dpl_8HSiCZpfkkua1uc1Mc58d6Zm1KS1`. Catalog Worker rollback version `8246bb64-6633-47ec-b274-19f98ec6c486`, SubscriptionX `cc3b3147-ea11-4951-a489-b86f734c4a44`, Blog API `9bc46a22-9bc4-44d4-b713-0e1d446dfd97`. Keep the additive tables, triggers and indexes intact during rollback. The catalog migration verified 3,718 normalized references and a preserved total of 834 visible files. SubscriptionX migration 0013 applied successfully.

Apply the catalog migration with `wrangler d1 execute onlibry_main_db --remote --config catalog-api/wrangler.toml --file catalog-api/migration-file-collections.sql` and reconcile SubscriptionX migrations with `wrangler d1 migrations list onlibry-subscriptionx-db --remote --config subscriptionx/wrangler.toml`. Deploy catalog, Blog, and SubscriptionX to their existing Workers with environment settings preserved. Promote the verified Git release, seed through the admin gateway and compare live membership counts and sitemap URLs. No additional Workers, databases or AI services are required.

## Remaining acceptance

Verify live signed-in saves and quotes, worker polling and admin analytics. Obtain approved original source PDFs before replacing files with embedded legacy branding. Run authenticated exam attempt recovery, reconciliation and rollback with founder approval before staging the local candidate changes. A real collection payment and social post remain outside this verification. Measure production D1 and Worker usage after a comparable traffic window.
