-- Canonical blog analytics (BloggerX Analytics / Master Blogger / LoggerX).
--
-- A qualifying blog view is recorded only through the validated log_event path.
-- Summary tables keep admin reads bounded and indexed; raw legacy posts.views in
-- the blog database stays untouched and is never mixed with these counters.

CREATE TABLE IF NOT EXISTS blog_canonical_views (
  event_key TEXT PRIMARY KEY,
  event_id TEXT,
  post_id TEXT NOT NULL,
  slug TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  visitor_key TEXT NOT NULL,
  confirmed INTEGER NOT NULL DEFAULT 0,
  session_id TEXT,
  viewed_at INTEGER NOT NULL,
  ist_date TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  page_path TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS blog_canonical_views_post_time
  ON blog_canonical_views (post_id, viewed_at);
CREATE INDEX IF NOT EXISTS blog_canonical_views_date_time
  ON blog_canonical_views (ist_date, viewed_at);

-- One qualifying view per post per visitor per rolling 30 minutes.
CREATE TABLE IF NOT EXISTS blog_view_receipts (
  post_id TEXT NOT NULL,
  visitor_key TEXT NOT NULL,
  last_viewed_at INTEGER NOT NULL,
  last_event_key TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, visitor_key)
);

CREATE TABLE IF NOT EXISTS blog_post_totals (
  post_id TEXT PRIMARY KEY,
  slug TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  views INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  unique_readers INTEGER NOT NULL DEFAULT 0,
  confirmed_readers INTEGER NOT NULL DEFAULT 0,
  last_viewed_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS blog_post_totals_slug ON blog_post_totals (slug);

CREATE TABLE IF NOT EXISTS blog_daily (
  ist_date TEXT PRIMARY KEY,
  views INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS blog_post_daily (
  post_id TEXT NOT NULL,
  ist_date TEXT NOT NULL,
  slug TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  views INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, ist_date)
);
CREATE INDEX IF NOT EXISTS blog_post_daily_date ON blog_post_daily (ist_date, post_id);

-- Distinct visitor-day rows (never summed as global readers).
CREATE TABLE IF NOT EXISTS blog_reader_days (
  ist_date TEXT NOT NULL,
  visitor_key TEXT NOT NULL,
  confirmed INTEGER NOT NULL DEFAULT 0,
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY (ist_date, visitor_key)
);
CREATE INDEX IF NOT EXISTS blog_reader_days_visitor ON blog_reader_days (visitor_key, ist_date);

CREATE TABLE IF NOT EXISTS blog_post_reader_days (
  post_id TEXT NOT NULL,
  ist_date TEXT NOT NULL,
  visitor_key TEXT NOT NULL,
  confirmed INTEGER NOT NULL DEFAULT 0,
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, ist_date, visitor_key)
);
CREATE INDEX IF NOT EXISTS blog_post_reader_days_date
  ON blog_post_reader_days (ist_date, post_id, visitor_key);
CREATE INDEX IF NOT EXISTS blog_post_reader_days_visitor
  ON blog_post_reader_days (visitor_key, ist_date, post_id);

-- Global reader registry supports exact all-time unique reader counts without
-- scanning event history.
CREATE TABLE IF NOT EXISTS blog_readers (
  visitor_key TEXT PRIMARY KEY,
  confirmed INTEGER NOT NULL DEFAULT 0,
  first_viewed_at INTEGER NOT NULL,
  last_viewed_at INTEGER NOT NULL,
  views INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS blog_readers_confirmed ON blog_readers (confirmed);

CREATE TABLE IF NOT EXISTS blog_post_readers (
  post_id TEXT NOT NULL,
  visitor_key TEXT NOT NULL,
  confirmed INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  first_viewed_at INTEGER NOT NULL,
  last_viewed_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, visitor_key)
);
CREATE INDEX IF NOT EXISTS blog_post_readers_post ON blog_post_readers (post_id, confirmed);

-- The canonical view insert is the single atomic write. These triggers update
-- every compact summary in the same D1 statement so retries can never leave or
-- double-apply partial increments.
CREATE TRIGGER IF NOT EXISTS blog_canonical_views_after_insert
AFTER INSERT ON blog_canonical_views
BEGIN
  INSERT INTO blog_post_totals
    (post_id, slug, title, views, duration_seconds, unique_readers, confirmed_readers, last_viewed_at, updated_at)
  VALUES
    (NEW.post_id, NEW.slug, NEW.title, 1, 0, 1, NEW.confirmed, NEW.viewed_at, NEW.created_at)
  ON CONFLICT(post_id) DO UPDATE SET
    slug = excluded.slug,
    title = excluded.title,
    views = blog_post_totals.views + 1,
    unique_readers = blog_post_totals.unique_readers +
      (CASE WHEN EXISTS (
        SELECT 1 FROM blog_post_readers pr
        WHERE pr.post_id = NEW.post_id AND pr.visitor_key = NEW.visitor_key
      ) THEN 0 ELSE 1 END),
    confirmed_readers = blog_post_totals.confirmed_readers +
      (CASE WHEN EXISTS (
        SELECT 1 FROM blog_post_readers pr
        WHERE pr.post_id = NEW.post_id AND pr.visitor_key = NEW.visitor_key
      ) THEN 0 ELSE NEW.confirmed END),
    last_viewed_at = MAX(blog_post_totals.last_viewed_at, excluded.last_viewed_at),
    updated_at = excluded.updated_at;

  INSERT INTO blog_post_daily (post_id, ist_date, slug, title, views, duration_seconds, updated_at)
  VALUES (NEW.post_id, NEW.ist_date, NEW.slug, NEW.title, 1, 0, NEW.created_at)
  ON CONFLICT(post_id, ist_date) DO UPDATE SET
    slug = excluded.slug,
    title = excluded.title,
    views = blog_post_daily.views + 1,
    updated_at = excluded.updated_at;

  INSERT INTO blog_daily (ist_date, views, duration_seconds, updated_at)
  VALUES (NEW.ist_date, 1, 0, NEW.created_at)
  ON CONFLICT(ist_date) DO UPDATE SET
    views = blog_daily.views + 1,
    updated_at = excluded.updated_at;

  INSERT INTO blog_reader_days (ist_date, visitor_key, confirmed, viewed_at)
  VALUES (NEW.ist_date, NEW.visitor_key, NEW.confirmed, NEW.viewed_at)
  ON CONFLICT(ist_date, visitor_key) DO UPDATE SET
    viewed_at = MAX(blog_reader_days.viewed_at, excluded.viewed_at),
    confirmed = MAX(blog_reader_days.confirmed, excluded.confirmed);

  INSERT INTO blog_post_reader_days (post_id, ist_date, visitor_key, confirmed, viewed_at)
  VALUES (NEW.post_id, NEW.ist_date, NEW.visitor_key, NEW.confirmed, NEW.viewed_at)
  ON CONFLICT(post_id, ist_date, visitor_key) DO UPDATE SET
    viewed_at = MAX(blog_post_reader_days.viewed_at, excluded.viewed_at),
    confirmed = MAX(blog_post_reader_days.confirmed, excluded.confirmed);

  INSERT INTO blog_readers (visitor_key, confirmed, first_viewed_at, last_viewed_at, views)
  VALUES (NEW.visitor_key, NEW.confirmed, NEW.viewed_at, NEW.viewed_at, 1)
  ON CONFLICT(visitor_key) DO UPDATE SET
    views = blog_readers.views + 1,
    last_viewed_at = MAX(blog_readers.last_viewed_at, excluded.last_viewed_at),
    confirmed = MAX(blog_readers.confirmed, excluded.confirmed);

  INSERT INTO blog_post_readers (post_id, visitor_key, confirmed, views, first_viewed_at, last_viewed_at)
  VALUES (NEW.post_id, NEW.visitor_key, NEW.confirmed, 1, NEW.viewed_at, NEW.viewed_at)
  ON CONFLICT(post_id, visitor_key) DO UPDATE SET
    views = blog_post_readers.views + 1,
    last_viewed_at = MAX(blog_post_readers.last_viewed_at, excluded.last_viewed_at),
    confirmed = MAX(blog_post_readers.confirmed, excluded.confirmed);
END;

CREATE TRIGGER IF NOT EXISTS blog_canonical_views_after_duration
AFTER UPDATE OF duration_seconds ON blog_canonical_views
WHEN NEW.duration_seconds > OLD.duration_seconds
BEGIN
  UPDATE blog_post_totals
     SET duration_seconds = duration_seconds + (NEW.duration_seconds - OLD.duration_seconds),
         updated_at = NEW.updated_at
   WHERE post_id = NEW.post_id;

  UPDATE blog_post_daily
     SET duration_seconds = duration_seconds + (NEW.duration_seconds - OLD.duration_seconds),
         updated_at = NEW.updated_at
   WHERE post_id = NEW.post_id AND ist_date = NEW.ist_date;

  UPDATE blog_daily
     SET duration_seconds = duration_seconds + (NEW.duration_seconds - OLD.duration_seconds),
         updated_at = NEW.updated_at
   WHERE ist_date = NEW.ist_date;
END;
