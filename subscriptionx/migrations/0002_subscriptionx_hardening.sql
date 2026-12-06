-- D1 Database Migration: 0002_subscriptionx_hardening.sql
-- Adds settings, order linkage on entitlements, refund gateway ids and
-- idempotency keys for LoggerX events.

CREATE TABLE IF NOT EXISTS sub_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

ALTER TABLE sub_entitlements ADD COLUMN order_id TEXT;
ALTER TABLE sub_orders ADD COLUMN fulfilled_at INTEGER;
ALTER TABLE sub_refunds ADD COLUMN razorpay_refund_id TEXT;
ALTER TABLE sub_activity_events ADD COLUMN event_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_activity_events_key
  ON sub_activity_events(event_key);
CREATE INDEX IF NOT EXISTS idx_entitlements_order ON sub_entitlements(order_id);
CREATE INDEX IF NOT EXISTS idx_orders_razorpay ON sub_orders(razorpay_order_id);
CREATE INDEX IF NOT EXISTS idx_payments_order ON sub_payments(order_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_order ON sub_subscriptions(order_id);
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_coupon ON sub_coupon_redemptions(coupon_id, user_id);

INSERT OR IGNORE INTO sub_settings (key, value, updated_at) VALUES
  ('storefront_enabled', 'true', 0),
  ('support_email', 'support@onlibry.in', 0),
  ('currency', 'INR', 0),
  ('expiring_soon_days', '7', 0),
  ('refund_window_days', '7', 0),
  ('recommendation_weights', '{"category":35,"recency":25,"subject":20,"popularity":10,"freshness":10}', 0);
