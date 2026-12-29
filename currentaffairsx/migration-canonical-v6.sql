-- Additive CurrentAffairsX repair migration (CAX-05/06/08/09).
-- Safe to apply while the previous Worker version is still serving traffic:
-- only indexes, one private revision table and one operational state table are
-- added. Existing rows, publication dates, slugs, IDs, versions and historical
-- logs are untouched. No historical rows are rewritten or backfilled.

CREATE INDEX IF NOT EXISTS cax_articles_status_published_order
  ON articles(status,published DESC,id);
CREATE INDEX IF NOT EXISTS cax_articles_status_updated_order
  ON articles(status,updated DESC,id);
CREATE INDEX IF NOT EXISTS cax_articles_status_category_order
  ON articles(status,category,published DESC,id);
CREATE INDEX IF NOT EXISTS cax_releases_status_created_order
  ON releases(status,created DESC,id);
CREATE INDEX IF NOT EXISTS cax_versions_article_id
  ON versions(article_id,id);

-- A private draft revision for an already-published article. Saving or
-- restoring on a live article writes here instead of overwriting or
-- unpublishing the public row. Publishing the revision copies these fields
-- onto articles while keeping the stable ID, slug, published date and
-- analytics identity.
CREATE TABLE IF NOT EXISTS article_drafts (
  article_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  body TEXT NOT NULL,
  mcqs TEXT NOT NULL DEFAULT '[]',
  created TEXT DEFAULT CURRENT_TIMESTAMP,
  updated TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Small operational state store (admin count cache, discovery heartbeat and
-- combined scan state). Keeping this separate from settings protects the
-- admin automation form from internal keys.
CREATE TABLE IF NOT EXISTS cax_runtime_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
