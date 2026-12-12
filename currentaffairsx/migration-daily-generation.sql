CREATE TABLE IF NOT EXISTS cax_release_dates (
  id TEXT PRIMARY KEY,
  published_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cax_release_dates_newest ON cax_release_dates(published_at DESC,id);
CREATE TABLE IF NOT EXISTS cax_auto_generation (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  token TEXT NOT NULL,
  lease_until INTEGER NOT NULL,
  generated INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS cax_auto_generation_day ON cax_auto_generation(day,generated,lease_until);
INSERT OR IGNORE INTO settings(key,value) VALUES ('daily_generation_limit','10');
INSERT OR IGNORE INTO settings(key,value) VALUES ('daily_generation_time','17:00');
