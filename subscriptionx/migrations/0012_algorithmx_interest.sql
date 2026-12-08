-- LoggerX is authoritative. Store the latest bounded signal per user/resource/kind.
CREATE TABLE IF NOT EXISTS ax_interest_signals (
  uid TEXT NOT NULL, resource_type TEXT NOT NULL, resource_id TEXT NOT NULL,
  event_type TEXT NOT NULL, seen_at INTEGER NOT NULL,
  PRIMARY KEY(uid, resource_type, resource_id, event_type)
);
CREATE INDEX IF NOT EXISTS ax_interest_recent ON ax_interest_signals(uid, seen_at DESC);
CREATE INDEX IF NOT EXISTS ax_interest_retention ON ax_interest_signals(seen_at);
CREATE TABLE IF NOT EXISTS ax_processing (
  task TEXT PRIMARY KEY, started_at INTEGER NOT NULL, completed_at INTEGER, status TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS ax_project_logger_event AFTER INSERT ON sub_activity_events
WHEN NEW.user_id IS NOT NULL AND NEW.resource_id IS NOT NULL
  AND length(NEW.resource_id) BETWEEN 1 AND 160
  AND NEW.timestamp BETWEEN unixepoch('now')*1000-86400000 AND unixepoch('now')*1000+59999
  AND COALESCE((SELECT enabled FROM ax_preferences WHERE uid=NEW.user_id),1)=1
  AND COALESCE((SELECT reset_at FROM ax_preferences WHERE uid=NEW.user_id),0)<NEW.timestamp
  AND COALESCE((SELECT json_extract(value,'$.enabled') FROM ax_settings WHERE id=1),0)=1
  AND (
    (NEW.resource_type='file' AND NEW.event_type IN ('file_view','file_saved','file_unsaved','reading_progress'))
    OR (NEW.resource_type='file' AND NEW.event_type='file_read'
      AND CASE WHEN json_valid(NEW.metadata) THEN json_extract(NEW.metadata,'$.time_spent') BETWEEN 30 AND 7200 ELSE 0 END)
    OR (NEW.resource_type='file' AND NEW.event_type='file_purchased' AND NEW.source='server')
    OR (NEW.resource_type='mock' AND NEW.event_type IN ('mock_complete','mock_start'))
    OR (NEW.resource_type='quiz' AND NEW.event_type IN ('quiz_complete','quiz_start'))
    OR (NEW.resource_type IN ('blog','current_affairs','notice') AND NEW.event_type IN ('blog_view','current_affairs_view','article_open','article_read'))
    OR (NEW.resource_type='category' AND NEW.event_type IN ('category_explored','category_search'))
    OR (NEW.resource_type IN ('file','mock','quiz','blog','notice','current_affairs')
      AND NEW.event_type IN ('recommendation_click','not_interested'))
  )
BEGIN
  INSERT INTO ax_interest_signals VALUES (NEW.user_id,NEW.resource_type,NEW.resource_id,NEW.event_type,NEW.timestamp)
    ON CONFLICT(uid,resource_type,resource_id,event_type) DO UPDATE SET seen_at=excluded.seen_at
    WHERE excluded.seen_at >= ax_interest_signals.seen_at + 3600000;
END;
