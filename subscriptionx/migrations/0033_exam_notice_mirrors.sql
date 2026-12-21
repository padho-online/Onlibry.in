-- ExamFetchX R2 PDF Mirroring & Backfill State
CREATE TABLE IF NOT EXISTS exam_notice_mirrors (
  notification_id TEXT PRIMARY KEY,
  source_url TEXT NOT NULL,
  resolved_url TEXT,
  source_host TEXT,
  title TEXT,
  university TEXT,
  published TEXT,
  r2_key TEXT,
  mirrored_url TEXT,
  file_size INTEGER,
  content_hash TEXT,
  mime_type TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at INTEGER,
  last_attempt_at INTEGER,
  last_success_at INTEGER,
  error_reason TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_exam_notice_mirrors_status
  ON exam_notice_mirrors (status, next_retry_at);

CREATE INDEX IF NOT EXISTS idx_exam_notice_mirrors_success
  ON exam_notice_mirrors (last_success_at);

CREATE TABLE IF NOT EXISTS exam_notice_mirror_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  paused INTEGER NOT NULL DEFAULT 0,
  last_run_at INTEGER,
  last_batch_processed INTEGER NOT NULL DEFAULT 0,
  last_batch_succeeded INTEGER NOT NULL DEFAULT 0,
  last_batch_failed INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO exam_notice_mirror_state (id, paused, updated_at)
VALUES (1, 0, 0);
