-- Record independently verified Paystack evidence for delivery-only recovery payments.
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN paystack_transaction_id TEXT;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN payment_event_id TEXT;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN paid_at INTEGER;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN actual_courier_share_cents INTEGER;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN actual_integration_share_cents INTEGER;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN actual_paystack_share_cents INTEGER;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN paystack_fee_cents INTEGER;

CREATE UNIQUE INDEX idx_food_recovery_paystack_transaction
  ON restaurant_food_delivery_recovery_quotes(paystack_transaction_id)
  WHERE paystack_transaction_id IS NOT NULL;

CREATE UNIQUE INDEX idx_food_recovery_payment_event
  ON restaurant_food_delivery_recovery_quotes(payment_event_id)
  WHERE payment_event_id IS NOT NULL;
