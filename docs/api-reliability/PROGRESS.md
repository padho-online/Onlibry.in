# API reliability repair — 24 December 2026

## Scope

This release candidate adds `src/services/adminApiClient.js` for admin JSON fetches, with bounded retries only for idempotent GET/HEAD calls, request IDs, content type and payload validation, and sanitized Cloudflare Ray ID diagnostics. File upload POST requests and Apps Script `action=add` calls remain single attempt. PDF upload sessions retain their stable file ID so a user retry targets the same R2 object.

The Cloudflare file-admin proxy now validates upstream JSON and returns controlled JSON errors for HTML, empty, or malformed replies. The main Worker stamps API responses with a request ID and catches application exceptions into JSON. Cloudflare platform CPU termination can happen outside JavaScript and cannot be caught by the Worker; clients normalize its HTML error page.

## Evidence and verification

A live `wrangler tail --status error` observation during this repair showed `GET /api/adsmanagerx` returning 503 with Worker outcome `exceededCpu`. No file upload request was observed in that short tail, so a specific upload failure is not confirmed. Diagnostics must not log authorization headers, upload bodies, or personal data.

Passed: `node cloudflare/file-admin.test.mjs`, `node src/services/adminApiClient.test.mjs`, `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`, `node src/adsmanagerx/config.test.mjs`, `node src/adsmanagerx/services/gptService.test.mjs`, and `npm run build`.

## Release state and continuation

Released in commit `e795992` on `main`. Deployed `onlibry-web` Cloudflare version `55ca67e5-22f6-4979-962e-e13d8aac2943` at `https://onlibry-web.mdhabibul12212141.workers.dev`. Owner will perform interactive production acceptance. Rollback to the previous Worker version through Cloudflare deployment history if needed.
