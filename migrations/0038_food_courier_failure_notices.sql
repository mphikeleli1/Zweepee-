-- Durable one-attempt notices for paid orders whose courier booking failed or is uncertain.
ALTER TABLE restaurant_orders ADD COLUMN courier_failure_customer_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (courier_failure_customer_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN courier_failure_owner_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (courier_failure_owner_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN courier_failure_customer_notice_error TEXT;
ALTER TABLE restaurant_orders ADD COLUMN courier_failure_owner_notice_error TEXT;

CREATE INDEX IF NOT EXISTS idx_restaurant_orders_courier_failure_notices
  ON restaurant_orders(courier_booking_state, courier_failure_customer_notice_state, courier_failure_owner_notice_state, updated_at);
