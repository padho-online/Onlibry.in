CREATE TABLE IF NOT EXISTS cax_expired_release_ids (
  id TEXT PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS cax_date_checks (
  id TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS cax_date_checks_due ON cax_date_checks(next_at,id) WHERE attempts<3;
CREATE TABLE IF NOT EXISTS cax_retention_run (
  id INTEGER PRIMARY KEY CHECK(id=1),
  day TEXT NOT NULL
);
INSERT OR IGNORE INTO cax_date_checks(id)
SELECT r.id FROM releases r LEFT JOIN cax_release_dates d USING(id) WHERE d.id IS NULL;
CREATE TRIGGER IF NOT EXISTS cax_queue_source_date
AFTER INSERT ON releases
WHEN NOT EXISTS (SELECT 1 FROM cax_release_dates WHERE id=NEW.id)
BEGIN
  INSERT OR IGNORE INTO cax_date_checks(id) VALUES(NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS cax_finish_source_date
AFTER INSERT ON cax_release_dates
BEGIN
  DELETE FROM cax_date_checks WHERE id=NEW.id;
END;

-- Preserve the substring ownership check, restricting it to rows where a
-- generated Instagram public ID can occur.
CREATE INDEX IF NOT EXISTS cax_instagram_image_candidates
ON release_images(id) WHERE instr(images,'onlibry-instagram/')>0;
