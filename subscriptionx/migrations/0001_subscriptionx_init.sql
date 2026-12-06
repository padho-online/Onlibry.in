-- D1 Database Migration: 0001_subscriptionx_init.sql
-- Initial Schema for SubscriptionX, LoggerX, CRMX, and Recommendation Engine

CREATE TABLE IF NOT EXISTS sub_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  icon TEXT,
  category TEXT NOT NULL,
  plan_type TEXT NOT NULL,
  original_price REAL NOT NULL,
  selling_price REAL NOT NULL,
  currency TEXT DEFAULT 'INR',
  validity_duration INTEGER NOT NULL,
  validity_unit TEXT NOT NULL CHECK (validity_unit IN ('days','months','years','lifetime')),
  is_lifetime INTEGER DEFAULT 0,
  is_renewable INTEGER DEFAULT 1,
  is_featured INTEGER DEFAULT 0,
  popular_label TEXT,
  display_order INTEGER DEFAULT 0,
  status TEXT DEFAULT 'active' CHECK (status IN ('active','inactive','archived')),
  visibility TEXT DEFAULT 'public' CHECK (visibility IN ('public','hidden')),
  start_date TEXT,
  end_date TEXT,
  included_benefits TEXT DEFAULT '[]',
  excluded_benefits TEXT DEFAULT '[]',
  terms_conditions TEXT,
  active_version_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sub_plan_versions (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES sub_plans(id),
  version_number INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sub_packages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  thumbnail TEXT,
  original_price REAL NOT NULL,
  selling_price REAL NOT NULL,
  currency TEXT DEFAULT 'INR',
  validity_duration INTEGER NOT NULL,
  validity_unit TEXT NOT NULL CHECK (validity_unit IN ('days','months','years','lifetime')),
  is_lifetime INTEGER DEFAULT 0,
  is_featured INTEGER DEFAULT 0,
  display_order INTEGER DEFAULT 0,
  status TEXT DEFAULT 'active' CHECK (status IN ('active','inactive','archived')),
  visibility TEXT DEFAULT 'public' CHECK (visibility IN ('public','hidden')),
  inclusion_mode TEXT DEFAULT 'static' CHECK (inclusion_mode IN ('static','dynamic')),
  included_content TEXT DEFAULT '[]',
  excluded_content TEXT DEFAULT '[]',
  ad_free_benefits INTEGER DEFAULT 0,
  download_permissions INTEGER DEFAULT 1,
  active_version_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sub_package_versions (
  id TEXT PRIMARY KEY,
  package_id TEXT NOT NULL REFERENCES sub_packages(id),
  version_number INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sub_plan_packages (
  plan_id TEXT NOT NULL REFERENCES sub_plans(id),
  package_id TEXT NOT NULL REFERENCES sub_packages(id),
  PRIMARY KEY (plan_id, package_id)
);

CREATE TABLE IF NOT EXISTS sub_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL REFERENCES sub_plans(id),
  plan_version_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending','trial','active','expiring_soon','expired','cancelled','suspended','refunded','revoked')),
  starts_at INTEGER NOT NULL,
  expires_at INTEGER,
  is_lifetime INTEGER DEFAULT 0,
  auto_renew INTEGER DEFAULT 0,
  order_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sub_subscriptions_user ON sub_subscriptions(user_id, status);

CREATE TABLE IF NOT EXISTS sub_entitlements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('subscription','package','individual','trial','admin_grant')),
  source_id TEXT NOT NULL,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('file','folder','mock','quiz','category','subject','all_website','ad_free')),
  resource_id TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  expires_at INTEGER,
  download_allowed INTEGER DEFAULT 1,
  ad_free INTEGER DEFAULT 0,
  status TEXT DEFAULT 'active' CHECK (status IN ('active','expired','revoked')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sub_entitlements_user ON sub_entitlements(user_id, status);
CREATE INDEX IF NOT EXISTS idx_sub_entitlements_resource ON sub_entitlements(resource_type, resource_id);

CREATE TABLE IF NOT EXISTS sub_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  razorpay_order_id TEXT UNIQUE,
  razorpay_payment_id TEXT,
  item_type TEXT NOT NULL CHECK (item_type IN ('plan','package','individual')),
  item_id TEXT NOT NULL,
  amount REAL NOT NULL,
  currency TEXT DEFAULT 'INR',
  discount_amount REAL DEFAULT 0,
  coupon_code TEXT,
  status TEXT NOT NULL CHECK (status IN ('created','paid','failed','refunded','partially_refunded')),
  snapshot TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sub_orders_user ON sub_orders(user_id, status);

CREATE TABLE IF NOT EXISTS sub_payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES sub_orders(id),
  razorpay_payment_id TEXT UNIQUE NOT NULL,
  razorpay_signature TEXT,
  amount REAL NOT NULL,
  currency TEXT DEFAULT 'INR',
  method TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sub_refunds (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  amount REAL NOT NULL,
  reason TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sub_coupons (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  description TEXT,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percentage','fixed')),
  discount_value REAL NOT NULL,
  min_order_amount REAL DEFAULT 0,
  max_discount REAL,
  valid_from INTEGER,
  valid_until INTEGER,
  total_limit INTEGER,
  user_limit INTEGER DEFAULT 1,
  used_count INTEGER DEFAULT 0,
  applicable_plans TEXT DEFAULT '"*"',
  applicable_packages TEXT DEFAULT '"*"',
  status TEXT DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sub_coupon_redemptions (
  id TEXT PRIMARY KEY,
  coupon_id TEXT NOT NULL REFERENCES sub_coupons(id),
  user_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  discount_amount REAL NOT NULL,
  created_at INTEGER NOT NULL
);

-- LoggerX Activity Logging
CREATE TABLE IF NOT EXISTS sub_activity_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  schema_version TEXT DEFAULT 'v1',
  user_id TEXT,
  session_id TEXT,
  resource_type TEXT,
  resource_id TEXT,
  category TEXT,
  module TEXT NOT NULL,
  source TEXT DEFAULT 'web',
  metadata TEXT DEFAULT '{}',
  timestamp INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_events_user ON sub_activity_events(user_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_activity_events_type ON sub_activity_events(event_type, timestamp);
CREATE INDEX IF NOT EXISTS idx_activity_events_category ON sub_activity_events(category, timestamp);

-- CRMX Customer Profiles
CREATE TABLE IF NOT EXISTS sub_customer_profiles (
  user_id TEXT PRIMARY KEY,
  name TEXT,
  email TEXT,
  phone TEXT,
  registered_at INTEGER,
  last_active_at INTEGER,
  total_spend REAL DEFAULT 0,
  segments TEXT DEFAULT '[]',
  preferred_categories TEXT DEFAULT '[]',
  notes TEXT,
  updated_at INTEGER NOT NULL
);

-- In-App Notifications
CREATE TABLE IF NOT EXISTS sub_notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL,
  link TEXT,
  is_read INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON sub_notifications(user_id, is_read);

-- Admin Audit Trail
CREATE TABLE IF NOT EXISTS sub_audit_logs (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  details TEXT DEFAULT '{}',
  timestamp INTEGER NOT NULL
);

-- Precomputed Periodic Analytics
CREATE TABLE IF NOT EXISTS sub_daily_analytics (
  date TEXT PRIMARY KEY,
  active_users INTEGER DEFAULT 0,
  new_users INTEGER DEFAULT 0,
  gross_revenue REAL DEFAULT 0,
  refunds REAL DEFAULT 0,
  orders_count INTEGER DEFAULT 0,
  subscriptions_active INTEGER DEFAULT 0,
  metrics_json TEXT DEFAULT '{}',
  updated_at INTEGER NOT NULL
);
