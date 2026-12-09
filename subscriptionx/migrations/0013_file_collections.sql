CREATE TABLE IF NOT EXISTS sub_saved_collections (
  user_id TEXT NOT NULL,
  collection_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  saved_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,collection_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS sub_saved_collections_recent ON sub_saved_collections(user_id,saved_at DESC);

CREATE TRIGGER IF NOT EXISTS ax_project_collection_event AFTER INSERT ON sub_activity_events
WHEN NEW.user_id IS NOT NULL AND NEW.resource_type='collection'
  AND length(NEW.resource_id) BETWEEN 1 AND 160
  AND NEW.event_type IN ('collection_open','collection_revisit','collection_read',
    'collection_saved','collection_unsaved','recommendation_click','not_interested')
  AND (NEW.event_type NOT IN ('collection_saved','collection_unsaved') OR NEW.source='server')
  AND (NEW.event_type<>'collection_read' OR CASE WHEN json_valid(NEW.metadata)
    THEN json_extract(NEW.metadata,'$.time_spent') BETWEEN 30 AND 7200 ELSE 0 END)
  AND NEW.timestamp BETWEEN unixepoch('now')*1000-86400000 AND unixepoch('now')*1000+59999
  AND COALESCE((SELECT enabled FROM ax_preferences WHERE uid=NEW.user_id),1)=1
  AND COALESCE((SELECT reset_at FROM ax_preferences WHERE uid=NEW.user_id),0)<NEW.timestamp
  AND COALESCE((SELECT json_extract(value,'$.enabled') FROM ax_settings WHERE id=1),0)=1
BEGIN
  INSERT INTO ax_interest_signals VALUES (NEW.user_id,'collection',NEW.resource_id,NEW.event_type,NEW.timestamp)
  ON CONFLICT(uid,resource_type,resource_id,event_type) DO UPDATE SET seen_at=excluded.seen_at
  WHERE excluded.seen_at >= ax_interest_signals.seen_at+3600000;
END;
