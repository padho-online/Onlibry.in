CREATE TABLE IF NOT EXISTS sub_file_access_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  file_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  requester_name TEXT,
  requester_email TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, file_id)
);

CREATE INDEX IF NOT EXISTS idx_sub_file_access_requests_user_created
  ON sub_file_access_requests(user_id, created_at);
