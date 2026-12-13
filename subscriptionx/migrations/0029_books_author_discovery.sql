-- Author searches use immutable version metadata and resolve the live pointer.
CREATE INDEX books_versions_author
ON books_versions(json_extract(metadata,'$.author') COLLATE NOCASE,book_id,version)
WHERE json_extract(metadata,'$.author') IS NOT NULL;
