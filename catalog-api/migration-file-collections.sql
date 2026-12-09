CREATE TABLE IF NOT EXISTS file_collections (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  parent_id TEXT REFERENCES file_collections(id) ON DELETE RESTRICT,
  mode TEXT NOT NULL CHECK (mode IN ('manual','dynamic','hybrid')),
  match_mode TEXT NOT NULL CHECK (match_mode IN ('all','any')),
  access_filter TEXT NOT NULL CHECK (access_filter IN ('all','free','paid')),
  published INTEGER NOT NULL CHECK (published IN (0,1)),
  featured INTEGER NOT NULL CHECK (featured IN (0,1)),
  pinned INTEGER NOT NULL CHECK (pinned IN (0,1)),
  position INTEGER NOT NULL DEFAULT 0,
  thumbnail TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '',
  accent TEXT NOT NULL DEFAULT '',
  seo_title TEXT NOT NULL DEFAULT '',
  seo_description TEXT NOT NULL DEFAULT '',
  revision TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS file_collections_feed ON file_collections(published,pinned DESC,featured DESC,position,name);
CREATE INDEX IF NOT EXISTS file_collections_parent ON file_collections(parent_id);

CREATE TABLE IF NOT EXISTS file_collection_files (
  collection_id TEXT REFERENCES file_collections(id) ON DELETE CASCADE,
  file_id TEXT REFERENCES files(id) ON DELETE CASCADE,
  excluded INTEGER NOT NULL CHECK (excluded IN (0,1)),
  position INTEGER NOT NULL,
  PRIMARY KEY (collection_id,file_id,excluded)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS file_collection_files_file ON file_collection_files(file_id);

CREATE TABLE IF NOT EXISTS file_collection_tags (
  collection_id TEXT REFERENCES file_collections(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('include','require','exclude')),
  PRIMARY KEY (collection_id,kind,tag)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS file_collection_tags_lookup ON file_collection_tags(tag,collection_id,kind);

CREATE TABLE IF NOT EXISTS file_collection_tag_aliases (
  alias TEXT PRIMARY KEY,
  canonical TEXT NOT NULL
) WITHOUT ROWID;
INSERT OR IGNORE INTO file_collection_tag_aliases VALUES
  ('maths','mathematics'),('math','mathematics'),
  ('pyq','previous year question papers'),('pyqs','previous year question papers'),
  ('previous year question paper','previous year question papers'),
  ('ts icet','tg icet'),('first year','year 1'),('1st year','year 1');

CREATE VIEW IF NOT EXISTS file_collection_source_tags AS
SELECT id AS file_id, token, COALESCE(alias.canonical,token) AS tag FROM (
  SELECT files.id,
    trim(replace(replace(replace(replace(replace(lower(j.value),'.',''),'-',' '),'  ',' '),'  ',' '),'  ',' ')) AS token
  FROM files, json_each('[' || replace(json_quote(COALESCE(tags,'') || ',' || COALESCE(category,'')), ',', '","') || ']') AS j
) AS tokens LEFT JOIN file_collection_tag_aliases alias ON alias.alias=tokens.token
WHERE token<>'';

CREATE TABLE IF NOT EXISTS file_collection_indexed_tags (
  file_id TEXT REFERENCES files(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (file_id,tag)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS file_collection_indexed_tags_lookup ON file_collection_indexed_tags(tag,file_id);

INSERT OR IGNORE INTO file_collection_indexed_tags
SELECT file_id,tag FROM file_collection_source_tags;

CREATE TRIGGER IF NOT EXISTS file_collection_tags_insert AFTER INSERT ON files
BEGIN
  INSERT OR IGNORE INTO file_collection_indexed_tags
  SELECT file_id,tag FROM file_collection_source_tags WHERE file_id=NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS file_collection_tags_update AFTER UPDATE OF tags,category ON files
WHEN NEW.tags IS NOT OLD.tags OR NEW.category IS NOT OLD.category
BEGIN
  DELETE FROM file_collection_indexed_tags WHERE file_id=NEW.id;
  INSERT OR IGNORE INTO file_collection_indexed_tags
  SELECT file_id,tag FROM file_collection_source_tags WHERE file_id=NEW.id;
END;
