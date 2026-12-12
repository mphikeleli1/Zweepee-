-- Persist provider booking evidence separately for the replacement delivery.
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN courier_booking_id TEXT;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN courier_tracking_url TEXT;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN courier_eta_minutes INTEGER;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN courier_booked_at INTEGER;

CREATE UNIQUE INDEX idx_food_recovery_booking_id
  ON restaurant_food_delivery_recovery_quotes(courier_booking_id)
  WHERE courier_booking_id IS NOT NULL;

CREATE UNIQUE INDEX idx_food_recovery_paystack_transaction
  ON restaurant_food_delivery_recovery_quotes(paystack_transaction_id)
  WHERE paystack_transaction_id IS NOT NULL;
