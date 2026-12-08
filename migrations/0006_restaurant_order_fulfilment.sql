-- Persist the complete restaurant payment and delivery lifecycle.
ALTER TABLE restaurant_menus ADD COLUMN paystack_subaccount_code TEXT;

ALTER TABLE restaurant_orders ADD COLUMN customer_email TEXT;
ALTER TABLE restaurant_orders ADD COLUMN payment_reference TEXT;
ALTER TABLE restaurant_orders ADD COLUMN payment_authorization_url TEXT;
ALTER TABLE restaurant_orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'NOT_STARTED';
ALTER TABLE restaurant_orders ADD COLUMN payment_event_id TEXT;
ALTER TABLE restaurant_orders ADD COLUMN paid_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN courier_booking_id TEXT;
ALTER TABLE restaurant_orders ADD COLUMN courier_tracking_url TEXT;
ALTER TABLE restaurant_orders ADD COLUMN courier_eta_minutes INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN delivery_status TEXT NOT NULL DEFAULT 'NOT_BOOKED';
ALTER TABLE restaurant_orders ADD COLUMN delivered_at INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurant_orders_payment_reference
  ON restaurant_orders(payment_reference) WHERE payment_reference IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurant_orders_courier_booking
  ON restaurant_orders(courier_booking_id) WHERE courier_booking_id IS NOT NULL;
