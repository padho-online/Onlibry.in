CREATE TABLE IF NOT EXISTS release_images (id TEXT PRIMARY KEY, images TEXT NOT NULL DEFAULT '[]');
CREATE INDEX IF NOT EXISTS cax_release_status_created ON releases(status,created);
CREATE INDEX IF NOT EXISTS cax_article_status_updated ON articles(status,updated);
