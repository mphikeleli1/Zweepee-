-- Add durable state for the separate, delivery-only Paystack recovery payment.
-- The original restaurant/food payment remains untouched and is never re-used.
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN approval_expires_at INTEGER;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN payment_reference TEXT;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN expected_courier_share_cents INTEGER
  CHECK (expected_courier_share_cents IS NULL OR expected_courier_share_cents > 0);

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN expected_platform_share_cents INTEGER
  CHECK (expected_platform_share_cents IS NULL OR expected_platform_share_cents >= 0);

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN payment_initialization_state TEXT NOT NULL DEFAULT 'NOT_STARTED'
  CHECK (payment_initialization_state IN ('NOT_STARTED','PROCESSING','READY','UNCERTAIN'));

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN payment_initialization_error TEXT;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN payment_state TEXT NOT NULL DEFAULT 'NOT_STARTED'
  CHECK (payment_state IN ('NOT_STARTED','PENDING','VERIFIED','UNCERTAIN','FAILED'));

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN payment_authorization_url TEXT;

CREATE UNIQUE INDEX idx_food_recovery_payment_reference
  ON restaurant_food_delivery_recovery_quotes(payment_reference)
  WHERE payment_reference IS NOT NULL;

CREATE INDEX idx_food_recovery_payment_reconciliation
  ON restaurant_food_delivery_recovery_quotes(payment_state, payment_initialization_state, updated_at);
