-- D1 Database Migration: 0003_loggerx_identity_savedfiles.sql
-- LoggerX V1.1: trusted identity snapshots, richer event fields, saved-file state,
-- CRM profile fields and supporting indexes for the admin log viewer.

ALTER TABLE sub_activity_events ADD COLUMN user_name TEXT;
ALTER TABLE sub_activity_events ADD COLUMN user_email TEXT;
ALTER TABLE sub_activity_events ADD COLUMN resource_name TEXT;
ALTER TABLE sub_activity_events ADD COLUMN status TEXT DEFAULT 'ok';

CREATE INDEX IF NOT EXISTS idx_activity_events_time ON sub_activity_events(timestamp);
CREATE INDEX IF NOT EXISTS idx_activity_events_module ON sub_activity_events(module, timestamp);
CREATE INDEX IF NOT EXISTS idx_activity_events_session ON sub_activity_events(session_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_activity_events_resource ON sub_activity_events(resource_type, resource_id, timestamp);

-- Authoritative current saved-file snapshot, synced from the client's source of
-- truth (Firestore / the main D1 saved table). Historical save/unsave actions stay
-- in sub_activity_events.
CREATE TABLE IF NOT EXISTS sub_customer_saved_files (
  user_id TEXT NOT NULL,
  file_id TEXT NOT NULL,
  file_name TEXT,
  category TEXT,
  is_saved INTEGER DEFAULT 1,
  first_seen_at INTEGER,
  saved_at INTEGER,
  unsaved_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, file_id)
);
CREATE INDEX IF NOT EXISTS idx_saved_files_user ON sub_customer_saved_files(user_id, is_saved);
CREATE INDEX IF NOT EXISTS idx_saved_files_file ON sub_customer_saved_files(file_id, is_saved);

-- CRM profile additions used by the individual customer view.
ALTER TABLE sub_customer_profiles ADD COLUMN display_name TEXT;
ALTER TABLE sub_customer_profiles ADD COLUMN first_seen_at INTEGER;
ALTER TABLE sub_customer_profiles ADD COLUMN total_sessions INTEGER DEFAULT 0;

-- LoggerX policy defaults. Existing rows are not touched.
INSERT OR IGNORE INTO sub_settings (key, value, updated_at) VALUES
  ('logger_retention_days', '365', strftime('%s','now')*1000),
  ('logger_batch_size', '20', strftime('%s','now')*1000),
  ('logger_rate_limit_per_minute', '300', strftime('%s','now')*1000),
  ('privacy_personalization', 'true', strftime('%s','now')*1000),
  ('recommendation_saved_weight', '6', strftime('%s','now')*1000);
