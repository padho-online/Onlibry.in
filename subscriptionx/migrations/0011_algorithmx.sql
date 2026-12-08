CREATE TABLE IF NOT EXISTS ax_settings (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ax_preferences (uid TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1, reset_at INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS ax_reading (
  uid TEXT NOT NULL, content_id TEXT NOT NULL, page INTEGER NOT NULL, total INTEGER NOT NULL,
  updated_at INTEGER NOT NULL, PRIMARY KEY(uid, content_id)
);
CREATE INDEX IF NOT EXISTS ax_reading_recent ON ax_reading(uid, updated_at DESC);
CREATE INDEX IF NOT EXISTS ax_reading_retention ON ax_reading(updated_at);
CREATE TABLE IF NOT EXISTS ax_feedback (
  uid TEXT NOT NULL, content_key TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(uid, content_key)
);
CREATE INDEX IF NOT EXISTS ax_feedback_retention ON ax_feedback(updated_at);
CREATE TABLE IF NOT EXISTS ax_trending (
  window_days INTEGER NOT NULL, content_type TEXT NOT NULL, content_id TEXT NOT NULL,
  score REAL NOT NULL, actors INTEGER NOT NULL, PRIMARY KEY(window_days, content_type, content_id)
);
CREATE INDEX IF NOT EXISTS ax_trending_rank ON ax_trending(window_days, score DESC);
