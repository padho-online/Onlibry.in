CREATE TABLE books_catalog (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','unpublished','archived')),
  revision INTEGER NOT NULL DEFAULT 1,
  published_version INTEGER,
  draft TEXT NOT NULL CHECK (json_valid(draft)),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE books_versions (
  book_id TEXT NOT NULL REFERENCES books_catalog(id),
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  content TEXT NOT NULL CHECK (json_valid(content)),
  published_by TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (book_id, version)
);
CREATE INDEX books_public_listing ON books_catalog(status, slug);
CREATE INDEX books_admin_listing ON books_catalog(updated_at DESC, id DESC);
