-- Persistent, shared, on-demand explanations.
-- One row per (question version, question, canonical content hash, language).
-- `not_generated` is represented by the absence of a row. A content edit changes
-- the hash, so the previous row is preserved as historical work but can never be
-- served for the new wording.
CREATE TABLE exam_explanations (
  version_id TEXT NOT NULL REFERENCES exam_versions(id),
  question_id TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL CHECK (status IN ('generating','ready','failed','needs_review','outdated')),
  explanation TEXT,
  answer_option_id TEXT,
  provider TEXT,
  model TEXT,
  prompt_version TEXT,
  validation TEXT CHECK (validation IS NULL OR validation IN ('valid','conflict','blocked','manual')),
  attempts INTEGER NOT NULL DEFAULT 0,
  failure TEXT,
  lease_token TEXT,
  lease_until INTEGER,
  manual INTEGER NOT NULL DEFAULT 0 CHECK (manual IN (0,1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (version_id, question_id, content_hash, language)
);
CREATE INDEX exam_explanations_lookup ON exam_explanations(version_id, question_id);
CREATE INDEX exam_explanations_status ON exam_explanations(status, lease_until);
