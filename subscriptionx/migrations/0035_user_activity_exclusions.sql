CREATE TABLE IF NOT EXISTS sub_activity_exclusions (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL,
  excluded_at INTEGER NOT NULL,
  resumed_at INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS sub_activity_exclusions_active
  ON sub_activity_exclusions (user_id) WHERE resumed_at IS NULL;
CREATE INDEX IF NOT EXISTS sub_activity_exclusions_history
  ON sub_activity_exclusions (user_id, excluded_at);

-- BEFORE INSERT also covers the upsert used by reading-session checkpoints.
-- Keep exclusion windows so buffered events cannot reappear after removal.
CREATE TRIGGER IF NOT EXISTS sub_activity_exclusions_guard
BEFORE INSERT ON sub_activity_events
WHEN NEW.user_id IS NOT NULL
  AND (NEW.source = 'web' OR NEW.event_type IN ('mock_result_verified', 'quiz_result_verified'))
  AND EXISTS (
    SELECT 1 FROM sub_activity_exclusions AS e
    WHERE e.user_id = NEW.user_id AND (
      e.resumed_at IS NULL OR (
        e.resumed_at > NEW.timestamp AND e.excluded_at <= CASE
          WHEN NEW.schema_version = 'reading_v1' AND json_valid(NEW.metadata)
            THEN COALESCE(json_extract(NEW.metadata, '$.updated_at_ms'), NEW.timestamp)
          ELSE NEW.timestamp
        END
      )
    )
  )
BEGIN
  SELECT RAISE(IGNORE);
END;
