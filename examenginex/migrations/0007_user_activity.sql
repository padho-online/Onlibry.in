CREATE TABLE user_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('visit','search','save','unsave','file_read')),
  path TEXT NOT NULL,
  detail TEXT NOT NULL,
  value INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX user_activity_kind_id ON user_activity(kind, id DESC);
CREATE INDEX user_activity_owner_id ON user_activity(owner, id DESC);
