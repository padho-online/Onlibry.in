CREATE TABLE books_module_settings (
  id INTEGER PRIMARY KEY CHECK (id=1),
  values_json TEXT NOT NULL CHECK (json_valid(values_json) AND json_type(values_json)='object'),
  revision INTEGER NOT NULL CHECK (revision>0),
  updated_by TEXT NOT NULL
);

ALTER TABLE books_versions ADD COLUMN public_preview INTEGER NOT NULL DEFAULT 1 CHECK (public_preview IN (0,1));

DROP TRIGGER books_discovery_catalog_update;
CREATE TRIGGER books_discovery_catalog_update AFTER UPDATE OF status,published_version,reading_access ON books_catalog
BEGIN
  DELETE FROM books_discovery WHERE book_id=NEW.id AND NEW.status<>'published';
  INSERT INTO books_discovery
  SELECT NEW.id,NEW.slug,v.title,v.category,v.description,
         CASE WHEN v.public_preview=1 THEN v.sample_text ELSE '' END,NEW.reading_access,v.published_at,
         (NEW.reading_access='free' OR (v.public_preview=1 AND v.sample_text<>''))
  FROM books_versions v WHERE v.book_id=NEW.id AND v.version=NEW.published_version AND NEW.status='published'
  ON CONFLICT(book_id) DO UPDATE SET title=excluded.title,category=excluded.category,description=excluded.description,
    sample_text=excluded.sample_text,reading_access=excluded.reading_access,published_at=excluded.published_at,indexable=excluded.indexable;
END;
