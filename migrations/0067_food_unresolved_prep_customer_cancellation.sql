-- Record an explicit, customer-owned cancellation request after a paid order
-- remains UNRESOLVED through the preparation escalation. This does not cancel
-- the paid order or issue a refund; the existing two-person refund workflow
-- remains mandatory.
ALTER TABLE restaurant_orders ADD COLUMN customer_cancel_requested_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_food_customer_cancel_review
  ON restaurant_orders(prep_status, customer_cancel_requested_at, status);
