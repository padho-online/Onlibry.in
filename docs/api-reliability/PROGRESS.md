# API reliability repair — 24 December 2026

## Scope

This release candidate adds `src/services/adminApiClient.js` for admin JSON fetches, with bounded retries only for idempotent GET/HEAD calls, request IDs, content type and payload validation, and sanitized Cloudflare Ray ID diagnostics. File upload POST requests and Apps Script `action=add` calls remain single attempt. PDF upload sessions retain their stable file ID so a user retry targets the same R2 object.

The Cloudflare file-admin proxy now validates upstream JSON and returns controlled JSON errors for HTML, empty, or malformed replies. The main Worker stamps API responses with a request ID and catches application exceptions into JSON. Cloudflare platform CPU termination can happen outside JavaScript and cannot be caught by the Worker; clients normalize its HTML error page.

## Evidence and verification

A live `wrangler tail --status error` observation during this repair showed `GET /api/adsmanagerx` returning 503 with Worker outcome `exceededCpu`. No file upload request was observed in that short tail, so a specific upload failure is not confirmed. Diagnostics must not log authorization headers, upload bodies, or personal data.

Passed: `node cloudflare/file-admin.test.mjs`, `node src/services/adminApiClient.test.mjs`, `node examenginex/smoke.test.js`, `node examenginex/parser.test.js`, `node src/adsmanagerx/config.test.mjs`, `node src/adsmanagerx/services/gptService.test.mjs`, and `npm run build`.

## Release state and continuation

Released in commits `e795992`, `d67b229`, and `c17a9bb` on `main`. Final `onlibry-web` Cloudflare version `3563f9c0-c604-421b-9d75-9179facab86a` is deployed at `https://onlibry-web.mdhabibul12212141.workers.dev`. Owner will perform interactive production acceptance. Rollback to the previous Worker version through Cloudflare deployment history if needed.

## 24 December 2026 — Upload follow-up

The reported error is from the production `/admin/upload` page. Worker tails could not capture the request in this environment, so the precise transport failure is still unconfirmed. Added a bounded one-time retry only for PDF uploads with the session's stable file ID as the idempotency key, forwarded that key through the API proxy, and changed the file Worker to stream the parsed file to R2 instead of copying it into a second full-size ArrayBuffer. Added upload-stream and idempotent-retry fixtures.

Passed: `node file-worker/file-admin-upload.test.mjs`, `node src/services/adminApiClient.test.mjs`, `node cloudflare/file-admin.test.mjs`, the four mandatory ExamEngineX/AdsManagerX suites, `npm run build`, and `npm run build:cloudflare:production`.

Deployed storage Worker `onlibry` version `d9b5d408-43af-44a9-b665-b1a42d621c1f` and frontend Worker `onlibry-web` version `9f6c1d85-c744-4b8d-9f3f-eddbc68752db`. Owner needs to retry the pending PDF once to confirm production acceptance.

## 24 December 2026 — Cross-origin CORS preflight fix

Root cause of both `/admin/upload` (`publishUploadedDocument`) and `/admin/files` bulk update (`getEditorData` / `sendToSheetGet`) failing with `"Could not reach the service. Check your connection and retry."` was `adminApiFetch` unconditionally setting `X-Request-ID` on cross-origin requests to Google Apps Script (`VITE_SHEET_API_URL`), triggering a CORS preflight `OPTIONS` request that Apps Script rejects.

Updated `src/services/adminApiClient.js` so `X-Request-ID` and `Idempotency-Key` are only attached to same-origin requests, leaving cross-origin requests as CORS simple requests while preserving normalized JSON error handling and diagnostics. Added a cross-origin regression test in `src/services/adminApiClient.test.mjs`.
