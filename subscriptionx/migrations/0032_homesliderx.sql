CREATE TABLE homeslider_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL DEFAULT 0,
  content TEXT NOT NULL CHECK (json_valid(content))
);
INSERT INTO homeslider_settings VALUES (1, 0, '{}');

CREATE TABLE homeslider_slides (
  id TEXT PRIMARY KEY,
  legacy_id TEXT UNIQUE,
  draft TEXT NOT NULL CHECK (json_valid(draft)),
  revision INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL,
  live_version TEXT,
  next_version TEXT,
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'inactive', 'archived')),
  updated_at INTEGER NOT NULL
);
CREATE TABLE homeslider_versions (
  id TEXT PRIMARY KEY,
  slide_id TEXT NOT NULL REFERENCES homeslider_slides(id),
  content TEXT NOT NULL CHECK (json_valid(content)),
  actor TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX homeslider_history ON homeslider_versions(slide_id, created_at DESC, id);
CREATE TABLE homeslider_media_refs (
  version_id TEXT NOT NULL REFERENCES homeslider_versions(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES books_media(id),
  PRIMARY KEY (version_id, asset_id)
);
CREATE INDEX homeslider_media_asset ON homeslider_media_refs(asset_id, version_id);
CREATE TRIGGER homeslider_keep_version_media BEFORE UPDATE OF retired ON books_media
WHEN NEW.retired = 1 AND EXISTS (SELECT 1 FROM homeslider_media_refs WHERE asset_id=OLD.id)
BEGIN
  SELECT RAISE(IGNORE);
END;
CREATE TABLE homeslider_library (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('template', 'brand')),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  content TEXT NOT NULL CHECK (json_valid(content)),
  modified_at INTEGER NOT NULL
);
CREATE TABLE homeslider_analytics (
  day TEXT NOT NULL,
  slide_id TEXT NOT NULL,
  device TEXT NOT NULL,
  link_id TEXT NOT NULL,
  impressions INTEGER NOT NULL DEFAULT 0,
  sessions INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, slide_id, device, link_id)
);
CREATE TABLE homeslider_batches (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL
);
CREATE INDEX homeslider_batch_day ON homeslider_batches(day);
