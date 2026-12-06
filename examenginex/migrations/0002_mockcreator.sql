CREATE TABLE exam_processing_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  source_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued','processing','review','failed')),
  result_key TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_token TEXT,
  lease_until INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX exam_jobs_state ON exam_processing_jobs(state,created_at DESC);
