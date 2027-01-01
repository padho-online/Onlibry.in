-- Additive Phase 2 structural optimization for FileCollectionsX.
-- Safe to apply online; existing tables and queries remain intact.

CREATE TABLE IF NOT EXISTS file_collection_membership (
  collection_id TEXT NOT NULL REFERENCES file_collections(id) ON DELETE CASCADE,
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 500,
  PRIMARY KEY (collection_id, file_id)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS file_collection_membership_file
  ON file_collection_membership(file_id, collection_id);

CREATE INDEX IF NOT EXISTS file_collection_membership_pos
  ON file_collection_membership(collection_id, position, file_id);

CREATE TABLE IF NOT EXISTS file_collection_counts (
  collection_id TEXT PRIMARY KEY REFERENCES file_collections(id) ON DELETE CASCADE,
  total INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  free INTEGER NOT NULL DEFAULT 0 CHECK (free >= 0),
  paid INTEGER NOT NULL DEFAULT 0 CHECK (paid >= 0),
  updated_at TEXT NOT NULL
);
