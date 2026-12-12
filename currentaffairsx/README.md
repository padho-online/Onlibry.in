# CurrentAffairsX initial implementation (not production verified)
1. Create a separate D1 database `onlibry-currentaffairs-db`; execute schema.sql in its console.
2. Create Worker `onlibry-currentaffairsx`, paste worker.js, bind D1 as DB. Set secret ADMIN_SECRET (random strong value) and GEMINI_API_KEY. Add cron `*/15 * * * *` only after testing. Engine is off by default.
3. In Vercel set server-only CAX_WORKER_URL and CAX_ADMIN_SECRET (same secret). Existing Firebase Admin credentials are reused. Deploy preview branch first.
4. Open /admin/currentaffairsx. Enter a verified direct PIB RSS XML URL and available Gemini model. Discover, generate, inspect source, edit, approve, publish. Do not enable engine until tested. Submit /current-affairs/sitemap.xml separately in Search Console.
5. Test unauthorized API requests, draft invisibility, publication, scheduling, invalid article 404, sitemap and existing site regression before merging.
Limitations: RSS URL and HTML extraction not live tested; extraction is basic text, not faithful structured tables. Manual publishing only; scheduled publication requires enabled engine and working discovery. Plain text editor and MCQ JSON; no rich editor, automatic PDF files, ad integration, social integration, advanced SEO schema, independent edition management, or full blueprint implementation yet. Public pages use standalone server-rendered HTML, not existing React layout. Public list limited to 1000 articles. No production deployment performed.

## Daily generation quota

Apply migration-daily-generation.sql to onlibry-currentaffairs-db before deploying the Worker with this directory's Wrangler configuration. CurrentAffairsX reserves durable IST-day slots and saves a counted draft atomically. The existing cron and credentials are managed on the production Worker.

The batch time is the `daily_generation_time` setting (`HH:MM` in IST, default `17:00`) and the cap is `daily_generation_limit`. A later same-day tick recovers a missed batch without duplicating releases. Discovery identity is the PIB PRID, and a discovered release stays a source until generation creates a separate article.
