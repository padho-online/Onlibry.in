-- Match the deployed public catalogue order, saved-file join, and delivery lookups.
CREATE INDEX IF NOT EXISTS files_visible_order ON files(is_premium,name,id) WHERE show_on_website=1;
CREATE INDEX IF NOT EXISTS files_cloudflare_key_lookup ON files(cloudflare_key);
CREATE INDEX IF NOT EXISTS files_active_object_key ON files(COALESCE(NULLIF(cloudflare_key,''),id)) WHERE status='active';
CREATE INDEX IF NOT EXISTS user_saved_recent ON user_saved(user_id,saved_at DESC) WHERE action='save';

-- Update the visible count only when visibility changes.
CREATE TABLE IF NOT EXISTS catalog_file_totals (
  id INTEGER PRIMARY KEY CHECK(id=1),
  visible INTEGER NOT NULL CHECK(visible>=0)
);
INSERT INTO catalog_file_totals(id,visible)
SELECT 1,COUNT(*) FROM files WHERE show_on_website=1
ON CONFLICT(id) DO UPDATE SET visible=excluded.visible;

CREATE TRIGGER IF NOT EXISTS catalog_visible_file_insert
AFTER INSERT ON files WHEN NEW.show_on_website=1
BEGIN
  UPDATE catalog_file_totals SET visible=visible+1 WHERE id=1;
END;

CREATE TRIGGER IF NOT EXISTS catalog_visible_file_delete
AFTER DELETE ON files WHEN OLD.show_on_website=1
BEGIN
  UPDATE catalog_file_totals SET visible=visible-1 WHERE id=1;
END;

CREATE TRIGGER IF NOT EXISTS catalog_visible_file_change
AFTER UPDATE OF show_on_website ON files
WHEN COALESCE(OLD.show_on_website=1,0)<>COALESCE(NEW.show_on_website=1,0)
BEGIN
  UPDATE catalog_file_totals SET visible=visible+COALESCE(NEW.show_on_website=1,0)-COALESCE(OLD.show_on_website=1,0) WHERE id=1;
END;
