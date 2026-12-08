CREATE TABLE IF NOT EXISTS exam_published_question_counts (
  version_id TEXT PRIMARY KEY REFERENCES exam_versions(id) ON DELETE CASCADE,
  total INTEGER NOT NULL CHECK(total>=0)
);

INSERT OR IGNORE INTO exam_published_question_counts(version_id,total)
SELECT v.id,(SELECT COUNT(*) FROM exam_questions q WHERE q.version_id=v.id)
FROM exam_versions v WHERE v.state='published';

CREATE TRIGGER IF NOT EXISTS exam_record_published_question_count
AFTER UPDATE OF state ON exam_versions
WHEN NEW.state='published' AND OLD.state<>'published'
BEGIN
  INSERT OR REPLACE INTO exam_published_question_counts(version_id,total)
  SELECT NEW.id, COUNT(*) FROM exam_questions WHERE version_id=NEW.id;
END;
