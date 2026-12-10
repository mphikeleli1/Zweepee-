-- A Paystack initialization request may succeed remotely while its response is lost.
-- Persist a single-use claim before contacting Paystack; uncertain attempts are not replayed.
ALTER TABLE restaurant_orders ADD COLUMN payment_initialization_state TEXT NOT NULL DEFAULT 'NOT_STARTED'
  CHECK (payment_initialization_state IN ('NOT_STARTED','PROCESSING','READY','UNCERTAIN'));
ALTER TABLE restaurant_orders ADD COLUMN payment_initialization_error TEXT;
CREATE INDEX IF NOT EXISTS idx_restaurant_orders_payment_initialization
  ON restaurant_orders(payment_initialization_state, updated_at);
