-- Durable, one-attempt WhatsApp confirmation state for successful courier bookings.
ALTER TABLE restaurant_orders ADD COLUMN courier_booking_customer_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (courier_booking_customer_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN courier_booking_owner_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (courier_booking_owner_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
CREATE INDEX IF NOT EXISTS idx_restaurant_orders_courier_notices
  ON restaurant_orders(courier_booking_id, courier_booking_customer_notice_state, courier_booking_owner_notice_state);
ALTER TABLE restaurant_orders ADD COLUMN courier_booking_customer_notice_error TEXT;
ALTER TABLE restaurant_orders ADD COLUMN courier_booking_owner_notice_error TEXT;
