CREATE TABLE IF NOT EXISTS file_folder_membership (
  file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL,
  PRIMARY KEY (file_id, folder_id)
);
