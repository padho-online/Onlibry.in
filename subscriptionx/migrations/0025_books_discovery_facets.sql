CREATE TABLE books_discovery_facets (
  book_id TEXT NOT NULL REFERENCES books_discovery(book_id) ON DELETE CASCADE,
  field TEXT NOT NULL,
  value TEXT NOT NULL COLLATE NOCASE,
  PRIMARY KEY(field,value,book_id)
) WITHOUT ROWID;
CREATE INDEX books_discovery_facets_book ON books_discovery_facets(book_id);
CREATE INDEX books_discovery_recent ON books_discovery(published_at DESC,slug DESC);

CREATE VIEW books_discovery_facet_source AS
SELECT d.book_id, field.key AS field, CAST(value.value AS TEXT) AS value
FROM books_discovery d
JOIN books_catalog b ON b.id=d.book_id
JOIN books_versions v ON v.book_id=b.id AND v.version=b.published_version
JOIN json_each(json_object(
  'subject', json_extract(v.metadata,'$.subject'),
  'course', json_extract(v.metadata,'$.course'),
  'university', json_extract(v.metadata,'$.university'),
  'examination', json_extract(v.metadata,'$.examination'),
  'language', json_extract(v.metadata,'$.language'),
  'year', json_extract(v.metadata,'$.year'),
  'academicYear', json_extract(v.metadata,'$.academicYear'),
  'semester', json_extract(v.metadata,'$.semester'),
  'difficulty', json_extract(v.metadata,'$.difficulty'),
  'tag', json_extract(v.metadata,'$.tags')
)) field
JOIN json_each(CASE WHEN field.type='array' THEN field.value ELSE json_array(field.value) END) value
WHERE value.type IN ('integer','text') AND value.value<>'';

INSERT OR IGNORE INTO books_discovery_facets SELECT * FROM books_discovery_facet_source;

CREATE TRIGGER books_discovery_facets_insert AFTER INSERT ON books_discovery
BEGIN
  INSERT OR IGNORE INTO books_discovery_facets
  SELECT * FROM books_discovery_facet_source WHERE book_id=NEW.book_id;
END;

CREATE TRIGGER books_discovery_facets_refresh AFTER UPDATE OF title ON books_discovery
BEGIN
  DELETE FROM books_discovery_facets WHERE book_id=NEW.book_id;
  INSERT OR IGNORE INTO books_discovery_facets
  SELECT * FROM books_discovery_facet_source WHERE book_id=NEW.book_id;
END;
