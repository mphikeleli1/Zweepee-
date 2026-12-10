-- Prevent duplicate food courier bookings after ambiguous provider outcomes.
ALTER TABLE restaurant_orders ADD COLUMN courier_booking_state TEXT NOT NULL DEFAULT 'NOT_STARTED'
  CHECK (courier_booking_state IN ('NOT_STARTED','PROCESSING','BOOKED','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN courier_booking_attempted_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN courier_booking_error TEXT;
CREATE INDEX IF NOT EXISTS idx_restaurant_orders_courier_work
  ON restaurant_orders(status, payment_status, courier_booking_state, paid_at);
