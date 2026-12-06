CREATE TABLE exam_explanation_batches (
  id TEXT PRIMARY KEY NOT NULL,
  version_id TEXT NOT NULL REFERENCES exam_versions(id),
  question_ids TEXT NOT NULL CHECK (json_valid(question_ids)),
  state TEXT NOT NULL CHECK (state IN ('queued','processing','review','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_token TEXT,
  lease_until INTEGER,
  result TEXT CHECK (result IS NULL OR json_valid(result)),
  error TEXT
);
CREATE INDEX exam_explanation_version ON exam_explanation_batches(version_id,id);
