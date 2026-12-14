-- Extend the benefit types while preserving existing products and their IDs.
ALTER TABLE sub_benefits RENAME TO sub_benefits_previous;
CREATE TABLE sub_benefits (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  benefit_type TEXT NOT NULL CHECK (benefit_type IN ('download','ad_free','explanation','book_read','book_pdf','book_offline')),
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
INSERT INTO sub_benefits SELECT * FROM sub_benefits_previous;
DROP TABLE sub_benefits_previous;
CREATE INDEX idx_sub_benefits_status ON sub_benefits(status, benefit_type);
