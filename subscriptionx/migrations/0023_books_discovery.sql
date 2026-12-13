CREATE TABLE books_discovery (
  book_id TEXT PRIMARY KEY REFERENCES books_catalog(id),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  sample_text TEXT NOT NULL,
  reading_access TEXT NOT NULL,
  published_at TEXT NOT NULL,
  indexable INTEGER NOT NULL
);
CREATE INDEX books_discovery_title ON books_discovery(title COLLATE NOCASE,slug);
CREATE INDEX books_discovery_category ON books_discovery(category COLLATE NOCASE,slug);
CREATE INDEX books_discovery_indexable ON books_discovery(slug) WHERE indexable=1;

INSERT INTO books_discovery
SELECT b.id,b.slug,v.title,v.category,v.description,v.sample_text,b.reading_access,v.published_at,
       (b.reading_access='free' OR v.sample_text<>'')
FROM books_catalog b JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
WHERE b.status='published';

CREATE TRIGGER books_discovery_catalog_update AFTER UPDATE OF status,published_version,reading_access ON books_catalog
BEGIN
  DELETE FROM books_discovery WHERE book_id=NEW.id AND NEW.status<>'published';
  INSERT INTO books_discovery
  SELECT NEW.id,NEW.slug,v.title,v.category,v.description,v.sample_text,NEW.reading_access,v.published_at,
         (NEW.reading_access='free' OR v.sample_text<>'')
  FROM books_versions v WHERE v.book_id=NEW.id AND v.version=NEW.published_version AND NEW.status='published'
  ON CONFLICT(book_id) DO UPDATE SET title=excluded.title,category=excluded.category,description=excluded.description,
    sample_text=excluded.sample_text,reading_access=excluded.reading_access,published_at=excluded.published_at,indexable=excluded.indexable;
END;

CREATE TABLE books_collection_refs (
  collection_slug TEXT NOT NULL,
  book_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  PRIMARY KEY(collection_slug,book_id,version),
  FOREIGN KEY(book_id,version) REFERENCES books_versions(book_id,version)
);
CREATE TRIGGER books_collection_ref_publish AFTER INSERT ON books_versions
BEGIN
  INSERT INTO books_collection_refs
  SELECT DISTINCT link.value,NEW.book_id,NEW.version
  FROM json_each(NEW.content,'$.settings.relatedCollections') link;
END;
