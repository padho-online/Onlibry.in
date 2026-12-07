-- D1 Database Migration: 0006_commercial_ecosystem.sql
-- Independent benefit products, dynamic package rules, explanation allowance,
-- separate download permissions and server-verified individual pricing.

CREATE TABLE IF NOT EXISTS sub_benefits (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  benefit_type TEXT NOT NULL CHECK (benefit_type IN ('download','ad_free','explanation')),
  price REAL NOT NULL DEFAULT 0,
  original_price REAL NOT NULL DEFAULT 0,
  currency TEXT DEFAULT 'INR',
  validity_duration INTEGER NOT NULL DEFAULT 30,
  validity_unit TEXT NOT NULL DEFAULT 'days' CHECK (validity_unit IN ('days','weeks','months','years','lifetime')),
  is_lifetime INTEGER DEFAULT 0,
  scope TEXT NOT NULL DEFAULT '[]',
  free_allowance INTEGER DEFAULT 0,
  reset_policy TEXT NOT NULL DEFAULT 'lifetime' CHECK (reset_policy IN ('lifetime','daily','weekly','monthly')),
  status TEXT NOT NULL DEFAULT 'inactive' CHECK (status IN ('active','inactive','archived')),
  visibility TEXT NOT NULL DEFAULT 'hidden' CHECK (visibility IN ('public','hidden')),
  display_order INTEGER DEFAULT 0,
  active_version_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sub_benefits_status ON sub_benefits(status, benefit_type);

-- Download access is an independent permission. It is deliberately kept out of
-- sub_entitlements so a download grant can never unlock paid viewing.
CREATE TABLE IF NOT EXISTS sub_download_permissions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  order_id TEXT,
  scope TEXT NOT NULL DEFAULT '[]',
  starts_at INTEGER NOT NULL,
  expires_at INTEGER,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','revoked')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sub_download_user ON sub_download_permissions(user_id, status);

-- Dynamic package rules are evaluated at request time against live catalog
-- metadata, so newly published matching content is covered while the
-- entitlement is active. The purchased rule version is stored per order.
CREATE TABLE IF NOT EXISTS sub_entitlement_rules (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  order_id TEXT,
  rule_version TEXT,
  conditions TEXT NOT NULL DEFAULT '[]',
  condition_operator TEXT NOT NULL DEFAULT 'AND',
  excluded_content TEXT NOT NULL DEFAULT '[]',
  download_scope TEXT NOT NULL DEFAULT '[]',
  starts_at INTEGER NOT NULL,
  expires_at INTEGER,
  download_allowed INTEGER DEFAULT 0,
  ad_free INTEGER DEFAULT 0,
  explanation_allowed INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','revoked')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sub_rules_user ON sub_entitlement_rules(user_id, status);

-- One row per unique explanation the user has unlocked. The unique index makes
-- allowance consumption idempotent across devices and repeated requests.
CREATE TABLE IF NOT EXISTS sub_explanation_usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('mock','quiz')),
  resource_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  consumed_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sub_explanation_unique
  ON sub_explanation_usage(user_id, resource_type, resource_id, question_id);
CREATE INDEX IF NOT EXISTS idx_sub_explanation_user ON sub_explanation_usage(user_id, consumed_at);

-- Server-side catalog snapshot used for individual sales and for the admin
-- "Paid content with an invalid price" review. Sync keeps source values fresh
-- but never overwrites an admin sellable/individual price decision.
CREATE TABLE IF NOT EXISTS sub_content_prices (
  content_type TEXT NOT NULL CHECK (content_type IN ('file','mock','quiz')),
  content_id TEXT NOT NULL,
  name TEXT,
  category TEXT,
  subject TEXT,
  free_mark INTEGER,
  source_price REAL,
  individual_price REAL,
  sellable INTEGER NOT NULL DEFAULT 0,
  review TEXT NOT NULL DEFAULT 'ok' CHECK (review IN ('ok','missing_mark','missing_price','invalid_price')),
  synced_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (content_type, content_id)
);
CREATE INDEX IF NOT EXISTS idx_sub_content_prices_review ON sub_content_prices(review, content_type);

ALTER TABLE sub_packages ADD COLUMN conditions TEXT NOT NULL DEFAULT '[]';
ALTER TABLE sub_packages ADD COLUMN condition_operator TEXT NOT NULL DEFAULT 'AND';
ALTER TABLE sub_packages ADD COLUMN explanation_benefits INTEGER NOT NULL DEFAULT 0;

INSERT OR IGNORE INTO sub_settings (key, value, updated_at) VALUES
  ('explanation_free_allowance', '5', 0),
  ('explanation_reset_policy', 'lifetime', 0),
  ('benefits_enabled', 'true', 0),
  ('individual_sales_enabled', 'true', 0),
  ('recommendations_enabled', 'true', 0);
