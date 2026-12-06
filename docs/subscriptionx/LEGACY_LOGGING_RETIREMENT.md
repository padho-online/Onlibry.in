# SubscriptionX - Legacy Logging Retirement

## Decision

Legacy Google Sheets activity logging is permanently retired. Historical activity
logs are not required. LoggerX is the only activity system.

## Code and configuration state

| Item | State |
| --- | --- |
| `src/services/loggerService.js` | Rewritten as a LoggerX-only client (no Sheets writes). |
| `src/services/firebaseLogger.js` | Deleted (unused hardcoded Apps Script logger). |
| `VITE_LOGS_SHEET_API_URL` | No code references remain. Removed from Vercel Production and Preview. |
| Historical activity data | Intentionally discarded; not migrated. |
| Firebase accounts, saved files, purchases, entitlements | Preserved. |

## Google Sheets / Apps Script endpoints that must be preserved

These are **not** activity logging and must not be deleted:

| Endpoint | Used for |
| --- | --- |
| `VITE_SHEET_API_URL` | File catalog, folders, payment/financial records, admin file management. |
| `src/services/mockTestService.js` Apps Script URL | Mock-test question sets (educational data). |
| `src/services/quizService.js` Apps Script URL | Quiz question sets (educational data). |
| `api/exam-updates.js` Apps Script URL | Exam-update feed (educational data). |

Only the Apps Script deployment previously referenced by
`VITE_LOGS_SHEET_API_URL` is logging-only.

## Remote deletion procedure (requires Google account access)

This session has no Google credentials, so the remote deletion below is the only
remaining step and needs the founder or an authorized Google account.

1. Open the Apps Script project that owns the old activity-log deployment.
2. Check **Deployments** and match the `/exec` URL against the value that was in
   `VITE_LOGS_SHEET_API_URL` (do not paste the URL into chat or commit it).
3. Confirm the project contains only activity logging:
   - it does not serve the file catalog, folders, payments, quizzes or mock tests;
   - it does not contain financial records that must be retained.
4. Delete that deployment (or archive the whole project if nothing else uses it).
5. Delete the backing spreadsheet tabs only if they contain activity logs alone.
   Keep any sheet that holds financial or catalog records.
6. Do not delete the Apps Script projects behind `VITE_SHEET_API_URL`,
   `mockTestService.js`, `quizService.js` or `api/exam-updates.js`.

If the old logging script shares a project with the catalog script, remove only
the logging deployment/handler and leave the shared project running.

## Verification after deletion

- The site still loads files, folders, quizzes and mock tests.
- Admin file management still works.
- No browser console errors mention a missing Apps Script endpoint.
- LoggerX still receives new events (check `/admin/subscriptionx` -> LoggerX).
