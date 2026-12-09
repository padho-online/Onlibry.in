CREATE TABLE IF NOT EXISTS recruit_protected_posts (post_id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS recruit_deleted_drafts (post_id TEXT PRIMARY KEY);

-- Older records cannot prove they were never published because the previous
-- unpublish action cleared the timestamp.
INSERT OR IGNORE INTO recruit_protected_posts(post_id)
SELECT id FROM posts WHERE substr(id,1,4)='rfx_'
AND NOT EXISTS (SELECT 1 FROM recruit_protected_posts WHERE post_id='legacy-baseline');
INSERT OR IGNORE INTO recruit_protected_posts(post_id) VALUES ('legacy-baseline');
