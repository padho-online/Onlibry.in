ALTER TABLE books_catalog ADD COLUMN metadata TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata) AND json_type(metadata)='object');
ALTER TABLE books_versions ADD COLUMN metadata TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata) AND json_type(metadata)='object');

CREATE INDEX books_discovery_access_slug ON books_discovery(reading_access,slug);
CREATE INDEX books_discovery_category_access_slug ON books_discovery(category COLLATE NOCASE,reading_access,slug);

CREATE TABLE books_cover_refs (
  book_id TEXT NOT NULL REFERENCES books_catalog(id),
  version INTEGER NOT NULL,
  asset_id TEXT NOT NULL REFERENCES books_media(id),
  PRIMARY KEY(book_id,version)
);
CREATE INDEX books_cover_refs_asset ON books_cover_refs(asset_id);
CREATE TRIGGER books_cover_draft_insert AFTER INSERT ON books_catalog
WHEN json_extract(NEW.metadata,'$.coverAssetId') IS NOT NULL
BEGIN
  INSERT INTO books_cover_refs
  VALUES(NEW.id,0,(SELECT id FROM books_media WHERE id=json_extract(NEW.metadata,'$.coverAssetId') AND retired=0));
END;
CREATE TRIGGER books_cover_draft_update AFTER UPDATE OF metadata ON books_catalog
WHEN json_extract(OLD.metadata,'$.coverAssetId') IS NOT json_extract(NEW.metadata,'$.coverAssetId')
BEGIN
  DELETE FROM books_cover_refs WHERE book_id=NEW.id AND version=0;
  INSERT INTO books_cover_refs
  SELECT NEW.id,0,(SELECT id FROM books_media WHERE id=json_extract(NEW.metadata,'$.coverAssetId') AND retired=0)
  WHERE json_extract(NEW.metadata,'$.coverAssetId') IS NOT NULL;
END;
CREATE TRIGGER books_cover_publication AFTER INSERT ON books_versions
WHEN json_extract(NEW.metadata,'$.coverAssetId') IS NOT NULL
BEGIN
  INSERT INTO books_cover_refs
  VALUES(NEW.book_id,NEW.version,(SELECT id FROM books_media WHERE id=json_extract(NEW.metadata,'$.coverAssetId') AND retired=0));
END;
