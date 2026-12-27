ALTER TABLE books_catalog ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
UPDATE books_catalog SET created_at = updated_at WHERE created_at = '';

CREATE TABLE IF NOT EXISTS book_bulk_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  spreadsheet_id TEXT NOT NULL DEFAULT '',
  apps_script_url TEXT NOT NULL DEFAULT '',
  gas_secret TEXT NOT NULL DEFAULT '',
  batch_size INTEGER NOT NULL DEFAULT 10 CHECK (batch_size BETWEEN 1 AND 50),
  auto_import INTEGER NOT NULL DEFAULT 0 CHECK (auto_import IN (0, 1)),
  auto_publish INTEGER NOT NULL DEFAULT 0 CHECK (auto_publish IN (0, 1)),
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS book_bulk_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  idempotency_key TEXT UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'partial', 'failed', 'cancelled')),
  operation_type TEXT NOT NULL DEFAULT 'bulk_sync',
  total_rows INTEGER NOT NULL DEFAULT 0,
  processed_rows INTEGER NOT NULL DEFAULT 0,
  succeeded_rows INTEGER NOT NULL DEFAULT 0,
  failed_rows INTEGER NOT NULL DEFAULT 0,
  cursor INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(payload_json)),
  summary_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(summary_json)),
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS book_bulk_jobs_recent ON book_bulk_jobs(created_at DESC);

CREATE TABLE IF NOT EXISTS book_bulk_logs (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT,
  book_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('success', 'failed', 'skipped', 'rolled_back')),
  before_json TEXT,
  after_json TEXT,
  error_message TEXT,
  actor TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS book_bulk_logs_recent ON book_bulk_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS book_bulk_logs_job ON book_bulk_logs(job_id, created_at DESC);

CREATE TABLE IF NOT EXISTS book_bulk_backups (
  id TEXT PRIMARY KEY NOT NULL,
  job_id TEXT NOT NULL,
  book_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL CHECK (json_valid(snapshot_json)),
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS book_bulk_backups_book ON book_bulk_backups(book_id, created_at DESC);

CREATE TABLE IF NOT EXISTS book_taxonomy (
  field TEXT NOT NULL,
  canonical_key TEXT NOT NULL,
  canonical_value TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(aliases_json)),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (field, canonical_key)
);
