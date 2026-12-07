CREATE TABLE IF NOT EXISTS sub_admin_inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('file','mock','quiz','feedback')),
  actor_key TEXT NOT NULL,
  user_id TEXT,
  resource_id TEXT,
  title TEXT NOT NULL,
  requester_name TEXT,
  requester_email TEXT,
  message TEXT,
  rating INTEGER,
  user_type TEXT,
  feedback_type TEXT,
  submission_key TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  UNIQUE(actor_key, kind, resource_id)
);

CREATE INDEX IF NOT EXISTS idx_sub_admin_inbox_actor_created
  ON sub_admin_inbox(actor_key, created_at);
CREATE INDEX IF NOT EXISTS idx_sub_admin_inbox_unread
  ON sub_admin_inbox(id) WHERE read_at IS NULL;

INSERT OR IGNORE INTO sub_admin_inbox
  (kind, actor_key, user_id, resource_id, title, requester_name, requester_email, created_at)
SELECT 'file', user_id, user_id, file_id, file_name, requester_name, requester_email, created_at
FROM sub_file_access_requests ORDER BY id;
