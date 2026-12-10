-- Preserve provider-reported settlement facts for every verified food charge.
-- A missing fee is UNKNOWN, never silently treated as zero.
ALTER TABLE restaurant_orders ADD COLUMN actual_restaurant_share_cents INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN actual_courier_share_cents INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN actual_integration_share_cents INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN actual_paystack_share_cents INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN paystack_fee_cents INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN fee_reconciliation_state TEXT NOT NULL DEFAULT 'UNKNOWN'
  CHECK (fee_reconciliation_state IN ('UNKNOWN','REPORTED'));
