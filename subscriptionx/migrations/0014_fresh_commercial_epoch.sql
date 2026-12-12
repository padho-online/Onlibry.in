-- 0014_fresh_commercial_epoch.sql
--
-- Fresh commercial cutover isolation.
--
-- Every commercial record carries a `generation`. Records created before this
-- migration (and any record written by an older Worker version that does not
-- stamp a generation) are marked `legacy`. The Worker authorizes and displays
-- only records whose generation matches the active commercial generation, so
-- historical purchases, subscriptions, permissions and entitlements can never
-- grant fresh access. Nothing is deleted: legacy rows are preserved verbatim
-- for support, settlement, refund and audit purposes.
--
-- The column default is `legacy` on purpose: an unstamped write fails closed
-- (no access) instead of silently inheriting fresh access.

ALTER TABLE sub_orders ADD COLUMN generation TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE sub_payments ADD COLUMN generation TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE sub_subscriptions ADD COLUMN generation TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE sub_entitlements ADD COLUMN generation TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE sub_entitlement_rules ADD COLUMN generation TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE sub_download_permissions ADD COLUMN generation TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE sub_explanation_permissions ADD COLUMN generation TEXT NOT NULL DEFAULT 'legacy';

-- A late-settled pre-cutover order is preserved as a paid financial record but
-- is flagged so support can resolve access or a refund instead of the Worker
-- silently granting fresh commercial access.
ALTER TABLE sub_orders ADD COLUMN legacy_settlement INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_sub_orders_generation
  ON sub_orders(user_id, generation, status);
CREATE INDEX IF NOT EXISTS idx_sub_entitlements_generation
  ON sub_entitlements(user_id, generation, status);
CREATE INDEX IF NOT EXISTS idx_sub_subscriptions_generation
  ON sub_subscriptions(user_id, generation, status);
CREATE INDEX IF NOT EXISTS idx_sub_download_permissions_generation
  ON sub_download_permissions(user_id, generation, status);
CREATE INDEX IF NOT EXISTS idx_sub_entitlement_rules_generation
  ON sub_entitlement_rules(user_id, generation, status);
CREATE INDEX IF NOT EXISTS idx_sub_explanation_permissions_generation
  ON sub_explanation_permissions(user_id, generation, status);

-- Audit/ops record of the cutover. The Worker treats its code-defined
-- generation as authoritative, and this row records when the fresh commercial
-- boundary started so support and reporting can reason about the split.
CREATE TABLE IF NOT EXISTS sub_commercial_epoch (
  generation TEXT PRIMARY KEY,
  cutover_at INTEGER NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL
);

-- Operator alerts that need human resolution and are not a content request
-- (the admin inbox kind CHECK only allows file/mock/quiz/feedback).
CREATE TABLE IF NOT EXISTS sub_ops_alerts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  reference TEXT NOT NULL,
  user_id TEXT,
  title TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  UNIQUE(kind, reference)
);

CREATE INDEX IF NOT EXISTS idx_sub_ops_alerts_open
  ON sub_ops_alerts(status, created_at);

INSERT INTO sub_commercial_epoch (generation, cutover_at, note, created_at)
SELECT 'fresh-1', CAST(strftime('%s','now') AS INTEGER) * 1000,
       'Fresh commercial cutover. All earlier commercial records are legacy and grant no access.',
       CAST(strftime('%s','now') AS INTEGER) * 1000
WHERE NOT EXISTS (SELECT 1 FROM sub_commercial_epoch WHERE generation='fresh-1');
