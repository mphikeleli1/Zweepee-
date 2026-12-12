-- Durable one-attempt WhatsApp notices for exact replacement courier offers.
ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN customer_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (customer_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN customer_notice_error TEXT;

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN owner_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (owner_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));

ALTER TABLE restaurant_food_delivery_recovery_quotes
  ADD COLUMN owner_notice_error TEXT;

CREATE INDEX idx_food_recovery_offer_notices
  ON restaurant_food_delivery_recovery_quotes(customer_notice_state, owner_notice_state, created_at);
