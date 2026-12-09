-- Minimal suppression for permanently deleted catalog records.
-- Rows contain no source content; they only stop the Sheets sync from
-- recreating an administrator-deleted file or folder.
CREATE TABLE IF NOT EXISTS catalog_deleted_files (
  id TEXT PRIMARY KEY,
  cloudflare_key TEXT,
  deleted_at TEXT NOT NULL,
  reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_catalog_deleted_files_key
  ON catalog_deleted_files(cloudflare_key);

CREATE TABLE IF NOT EXISTS catalog_deleted_folders (
  id TEXT PRIMARY KEY,
  source_path TEXT,
  deleted_at TEXT NOT NULL,
  reason TEXT
);
