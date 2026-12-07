CREATE TABLE sub_explanation_permissions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  resource_type TEXT NOT NULL CHECK(resource_type IN ('mock_explanation','quiz_explanation')),
  resource_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  expires_at INTEGER,
  status TEXT NOT NULL CHECK(status IN ('active','revoked')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX sub_explanation_owner_scope
  ON sub_explanation_permissions(user_id,resource_type,resource_id,status);
