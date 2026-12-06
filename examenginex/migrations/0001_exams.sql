CREATE TABLE exam_papers (
  kind TEXT NOT NULL CHECK (kind IN ('mock','quiz')),
  id TEXT NOT NULL,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  free INTEGER NOT NULL CHECK (free IN (0,1)),
  active_version TEXT,
  PRIMARY KEY (kind,id),
  UNIQUE (kind,slug)
);

CREATE TABLE exam_versions (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  paper_id TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds BETWEEN 1 AND 86400),
  scheme TEXT NOT NULL CHECK (json_valid(scheme)),
  origin TEXT NOT NULL CHECK (origin IN ('legacy','original','ai')),
  source_key TEXT,
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','published')),
  created_at INTEGER NOT NULL,
  FOREIGN KEY (kind,paper_id) REFERENCES exam_papers(kind,id)
);

CREATE TABLE exam_questions (
  version_id TEXT NOT NULL REFERENCES exam_versions(id),
  position INTEGER NOT NULL CHECK (position >= 0),
  id TEXT NOT NULL,
  content TEXT NOT NULL CHECK (json_valid(content)),
  PRIMARY KEY (version_id,position),
  UNIQUE (version_id,id)
);

CREATE TRIGGER exam_version_preserve_update BEFORE UPDATE ON exam_versions
WHEN old.state='published'
BEGIN SELECT RAISE(ABORT,'Published version is immutable'); END;

CREATE TRIGGER exam_version_preserve_delete BEFORE DELETE ON exam_versions
WHEN old.state='published'
BEGIN SELECT RAISE(ABORT,'Published version is immutable'); END;

CREATE TRIGGER exam_version_draft_first BEFORE INSERT ON exam_versions
WHEN new.state<>'draft'
BEGIN SELECT RAISE(ABORT,'Insert a draft first'); END;

CREATE TRIGGER exam_question_preserve_insert BEFORE INSERT ON exam_questions
WHEN (SELECT state FROM exam_versions WHERE id=new.version_id)='published'
BEGIN SELECT RAISE(ABORT,'Published question is immutable'); END;

CREATE TRIGGER exam_question_preserve_update BEFORE UPDATE ON exam_questions
WHEN EXISTS(SELECT 1 FROM exam_versions WHERE id IN (old.version_id,new.version_id) AND state='published')
BEGIN SELECT RAISE(ABORT,'Published question is immutable'); END;

CREATE TRIGGER exam_question_preserve_delete BEFORE DELETE ON exam_questions
WHEN (SELECT state FROM exam_versions WHERE id=old.version_id)='published'
BEGIN SELECT RAISE(ABORT,'Published question is immutable'); END;

CREATE TRIGGER exam_active_version_guard BEFORE UPDATE OF active_version ON exam_papers
WHEN new.active_version IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM exam_versions WHERE id=new.active_version AND kind=new.kind AND paper_id=new.id AND state='published'
)
BEGIN SELECT RAISE(ABORT,'Active version must be a publication for this paper'); END;

CREATE TABLE exam_attempts (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  version_id TEXT NOT NULL REFERENCES exam_versions(id),
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  answers TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(answers)),
  revision INTEGER NOT NULL DEFAULT 0,
  submitted_at INTEGER,
  score TEXT CHECK (score IS NULL OR json_valid(score))
);
CREATE INDEX exam_attempts_owner ON exam_attempts(owner,started_at DESC);

CREATE TABLE exam_legacy_results (
  source_id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('mock','quiz')),
  legacy_paper_id TEXT,
  user_id TEXT,
  logged_at TEXT,
  original TEXT NOT NULL CHECK (json_valid(original)),
  source_checksum TEXT NOT NULL
);
