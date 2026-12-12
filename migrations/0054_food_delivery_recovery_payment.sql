-- Separate, durable payment lifecycle for an approved replacement delivery quote.
-- The food subtotal is not part of this amount: it was already paid.
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN payment_reference TEXT;
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN payment_authorization_url TEXT;
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN payment_initialization_state TEXT NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (payment_initialization_state IN ('NOT_STARTED','PROCESSING','READY','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN payment_state TEXT NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (payment_state IN ('NOT_STARTED','PENDING','VERIFIED','UNCERTAIN','FAILED'));
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN expected_courier_share_cents INTEGER;
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN expected_platform_share_cents INTEGER;
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN actual_courier_share_cents INTEGER;
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN actual_integration_share_cents INTEGER;
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN actual_paystack_share_cents INTEGER;
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN paystack_fee_cents INTEGER;
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN payment_event_id TEXT;
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN paystack_transaction_id TEXT;
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN paid_at INTEGER;

CREATE UNIQUE INDEX idx_food_recovery_payment_reference
  ON restaurant_food_delivery_recovery_quotes(payment_reference)
  WHERE payment_reference IS NOT NULL;

CREATE UNIQUE INDEX idx_food_recovery_payment_event
  ON restaurant_food_delivery_recovery_quotes(payment_event_id)
  WHERE payment_event_id IS NOT NULL;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN approval_expires_at INTEGER;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN payment_initialization_error TEXT;
