CREATE TABLE IF NOT EXISTS content_folders (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES content_folders(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  source_path TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS file_folder_membership (
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL REFERENCES content_folders(id) ON DELETE CASCADE,
  PRIMARY KEY (file_id, folder_id)
);
