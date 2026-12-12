ALTER TABLE books_catalog ADD COLUMN reading_access TEXT NOT NULL DEFAULT 'free' CHECK(reading_access IN ('free','restricted'));
CREATE TABLE books_media (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  name TEXT NOT NULL,
  retired INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL
);
CREATE TABLE books_media_refs (
  book_id TEXT NOT NULL REFERENCES books_catalog(id),
  version INTEGER NOT NULL,
  asset_id TEXT NOT NULL REFERENCES books_media(id),
  PRIMARY KEY (book_id, version, asset_id)
);
CREATE INDEX books_media_ref_asset ON books_media_refs(asset_id);
CREATE INDEX books_media_listing ON books_media(retired, name COLLATE NOCASE, id);
CREATE INDEX books_media_format_listing ON books_media(retired, mime, name COLLATE NOCASE, id);
CREATE TABLE books_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  content TEXT NOT NULL CHECK (json_valid(content)),
  revision INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL
);

CREATE TRIGGER books_media_draft_insert AFTER INSERT ON books_catalog
BEGIN
  INSERT INTO books_media_refs (book_id, version, asset_id)
  SELECT DISTINCT NEW.id, 0, (SELECT id FROM books_media WHERE id = j.value AND retired = 0)
  FROM json_tree(NEW.draft) j WHERE j.key = 'assetId';
END;

CREATE TRIGGER books_media_draft_update AFTER UPDATE OF draft ON books_catalog
BEGIN
  DELETE FROM books_media_refs WHERE book_id = NEW.id AND version = 0;
  INSERT INTO books_media_refs (book_id, version, asset_id)
  SELECT DISTINCT NEW.id, 0, (SELECT id FROM books_media WHERE id = j.value AND retired = 0)
  FROM json_tree(NEW.draft) j WHERE j.key = 'assetId';
END;

CREATE TRIGGER books_media_version_insert AFTER INSERT ON books_versions
BEGIN
  INSERT INTO books_media_refs (book_id, version, asset_id)
  SELECT DISTINCT NEW.book_id, NEW.version, (SELECT id FROM books_media WHERE id = j.value AND retired = 0)
  FROM json_tree(NEW.content) j WHERE j.key = 'assetId';
END;

CREATE TABLE books_template_media (
  template_id TEXT NOT NULL REFERENCES books_templates(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES books_media(id),
  PRIMARY KEY(template_id, asset_id)
);
CREATE INDEX books_template_media_asset ON books_template_media(asset_id);
CREATE TRIGGER books_template_media_insert AFTER INSERT ON books_templates
BEGIN
  INSERT INTO books_template_media
  SELECT DISTINCT NEW.id, (SELECT id FROM books_media WHERE id=j.value AND retired=0)
  FROM json_tree(NEW.content) j WHERE j.key='assetId';
END;
CREATE TRIGGER books_template_media_update AFTER UPDATE OF content ON books_templates
BEGIN
  DELETE FROM books_template_media WHERE template_id=NEW.id;
  INSERT INTO books_template_media
  SELECT DISTINCT NEW.id, (SELECT id FROM books_media WHERE id=j.value AND retired=0)
  FROM json_tree(NEW.content) j WHERE j.key='assetId';
END;
