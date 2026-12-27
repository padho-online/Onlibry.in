# ExamBulkX V1.0 & BookBulkX V1.0 — Implementation & Operations Guide

## 1. Independent Architecture
- **ExamBulkX V1.0** (`/admin/examenginex/bulk`): Independent D1 tables (`examenginex/migrations/0011_exambulkx.sql`), backend engine (`examenginex/bulk.js`), admin gateway (`lib/examenginex-admin.js`), Google Apps Script (`docs/exambulkx/ExamBulkX-Code.gs`), and UI (`src/pages/admin/ExamBulkX.jsx`).
- **BookBulkX V1.0** (`/admin/books/bulk`): Independent D1 tables (`subscriptionx/migrations/0034_bookbulkx.sql`), backend engine (`booksenginex/bulk.mjs`), API routes (`booksenginex/api.mjs`), Google Apps Script (`docs/bookbulkx/BookBulkX-Code.gs`), and UI (`src/booksenginex/BookBulkX.jsx`).
- Shared pure utilities live in `lib/bulk-sync-core.js` and `src/components/admin/BulkSyncWorkspace.jsx`.

## 2. API Endpoints

### ExamBulkX (via `POST /api/examenginex` with Firebase Admin Bearer token)
- `bulkExport`: Returns catalog items, safe sheet rows, read-only counts/marks, summary, and taxonomy.
- `bulkPreview`: `{ rows }` — validates every row, checks `versionId` / `updatedAt` conflicts, normalizes taxonomy, returns field-level diffs.
- `bulkApply`: `{ rows, idempotencyKey, jobId, batchSize }` — applies a bounded batch, records `exam_bulk_backups` and `exam_bulk_logs`, persists job cursor for resume.
- `bulkRollback`: `{ backupId }` — restores pre-sync metadata snapshot.
- `bulkHistory`: Returns recent jobs, audit logs, and backup snapshots.
- `bulkSettings` / `bulkSettingsSave`: Manages `spreadsheetId`, `appsScriptUrl`, write-only `gasSecret`, `batchSize` (1–50), `autoImport` (default `false`), `autoPublish` (default `false`).
- `bulkTaxonomy` / `bulkTaxonomySave` / `bulkTaxonomyDelete`: Manages canonical taxonomy values and aliases.
- `bulkGas`: Server-side authenticated proxy to Google Apps Script (never exposes `gasSecret` to browser).

### BookBulkX (via `/api/books?action=bulk-*` with Firebase Admin Bearer token)
- `GET bulk-export`, `POST bulk-preview`, `POST bulk-apply`, `POST bulk-rollback`, `GET bulk-history`, `GET bulk-settings`, `POST bulk-settings-save`, `GET bulk-taxonomy`, `POST bulk-taxonomy-save`, `POST bulk-taxonomy-delete`, `POST bulk-gas`.

## 3. Google Sheets & Apps Script Setup
1. Create **two separate Google Spreadsheets**: one for **ExamBulkX** and one for **BookBulkX**.
2. In each spreadsheet, open **Extensions → Apps Script**, paste `docs/exambulkx/ExamBulkX-Code.gs` (or `docs/bookbulkx/BookBulkX-Code.gs`).
3. In **Project Settings → Script Properties**, add `BULK_SECRET` with a strong random secret (do not put secrets in spreadsheet cells).
4. Run `setupExamBulkXSheets` (or `setupBookBulkXSheets`) once to initialize all 8 sheets (`Catalog`, `Editor`, `Taxonomy`, `Settings`, `Sync Logs`, `Errors`, `Trash`, `Backup`), frozen headers, filters, dropdown validations, protected read-only columns, and conditional formatting.
5. Deploy as **Web App** (Execute as: *Me*, Who has access: *Anyone*) and paste the `/exec` URL, Spreadsheet ID, and `BULK_SECRET` into the corresponding admin **Settings** tab, then click **Test Connection**.

## 4. Safe Sync Workflow
`Export → Edit → Preview → Validate → Confirm → Apply → Verify → Acknowledge`
- Blank cells mean **unchanged**.
- Use `__CLEAR__` in a cell or `CLEAR_FIELD` operation to clear a metadata field explicitly.
- Exporting `Catalog` never overwrites pending `Editor` rows; successful `Editor` rows are cleared only after database verification.

## 5. Rollback & Deployment Checklist
1. Apply D1 migrations before deploying Workers:
   - `npx wrangler d1 migrations apply examenginex --remote --config examenginex/wrangler.production.toml`
   - `npx wrangler d1 migrations apply onlibry-subscriptionx-db --remote --config wrangler.jsonc`
2. Deploy `examenginex` Worker (`examenginex/wrangler.production.toml`) and `onlibry-web` Worker (`wrangler.jsonc`).
3. **Rollback**:
   - Individual record metadata: use **History & Rollback** tab in ExamBulkX / BookBulkX.
   - Worker code: `npx wrangler rollback --config examenginex/wrangler.production.toml` and `npx wrangler rollback --config wrangler.jsonc`.
