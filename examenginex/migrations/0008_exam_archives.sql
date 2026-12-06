CREATE TABLE IF NOT EXISTS exam_archives (
  kind TEXT NOT NULL,
  paper_id TEXT NOT NULL,
  archived_at INTEGER NOT NULL,
  PRIMARY KEY (kind,paper_id),
  FOREIGN KEY (kind,paper_id) REFERENCES exam_papers(kind,id)
);
