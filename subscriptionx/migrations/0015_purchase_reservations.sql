-- 0015_purchase_reservations.sql
--
-- Concurrency-safe purchase reservations.
--
-- A permanent access purchase (individual resource, shopping cart or collection
-- Buy All) atomically reserves the canonical `(resource_type, resource_id)` it
-- is about to charge for. The primary key is the canonical resource identity per
-- user, so two overlapping checkouts cannot both be charged for the same
-- permanent access:
--
--   Tab A buys File A individually, Tab B buys a collection containing File A.
--
-- Reservations are never released just because a timer expired. They are
-- released only when the Worker knows the order can no longer be paid
-- (settlement recorded, Razorpay reports no payment and the pending checkout was
-- explicitly abandoned, or the order failed / was refunded).

CREATE TABLE IF NOT EXISTS sub_purchase_reservations (
  user_id TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'held',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, resource_type, resource_id)
);

CREATE INDEX IF NOT EXISTS idx_sub_purchase_reservations_order
  ON sub_purchase_reservations(order_id, status);
CREATE INDEX IF NOT EXISTS idx_sub_purchase_reservations_age
  ON sub_purchase_reservations(status, created_at);
