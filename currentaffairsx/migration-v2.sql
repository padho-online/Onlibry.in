CREATE INDEX IF NOT EXISTS cax_releases_status ON releases(status,created);
CREATE INDEX IF NOT EXISTS cax_articles_status ON articles(status,published);
CREATE INDEX IF NOT EXISTS cax_versions_article ON versions(article_id,id);
UPDATE settings SET value='false' WHERE key IN ('engine','auto_publish');
