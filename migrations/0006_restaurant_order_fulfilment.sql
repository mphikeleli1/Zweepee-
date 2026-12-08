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

-- Extend the order state constraint while preserving every existing order.
ALTER TABLE restaurant_orders RENAME TO restaurant_orders_before_fulfilment;

CREATE TABLE restaurant_orders (
  order_id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL UNIQUE,
  customer_phone TEXT NOT NULL,
  restaurant_id TEXT NOT NULL,
  restaurant_name TEXT NOT NULL,
  item_name TEXT NOT NULL,
  item_price_cents INTEGER NOT NULL CHECK (item_price_cents > 0),
  delivery_address TEXT NOT NULL,
  pickup_address TEXT NOT NULL,
  courier_provider TEXT,
  courier_quote_id TEXT,
  courier_amount_cents INTEGER NOT NULL CHECK (courier_amount_cents > 0),
  customer_total_cents INTEGER NOT NULL CHECK (customer_total_cents > 0),
  quote_expires_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'PENDING_RESTAURANT','ACCEPTED_BY_RESTAURANT','REJECTED_BY_RESTAURANT',
    'EXPIRED','CANCELLED','PAYMENT_PENDING','PAID','COURIER_BOOKED',
    'PICKED_UP','IN_TRANSIT','DELIVERED','DELIVERY_FAILED'
  )),
  customer_email TEXT,
  payment_reference TEXT,
  payment_authorization_url TEXT,
  payment_status TEXT NOT NULL DEFAULT 'NOT_STARTED',
  payment_event_id TEXT,
  paid_at INTEGER,
  courier_booking_id TEXT,
  courier_tracking_url TEXT,
  courier_eta_minutes INTEGER,
  delivery_status TEXT NOT NULL DEFAULT 'NOT_BOOKED',
  delivered_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

INSERT INTO restaurant_orders (
  order_id, transaction_id, customer_phone, restaurant_id, restaurant_name,
  item_name, item_price_cents, delivery_address, pickup_address, courier_provider,
  courier_quote_id, courier_amount_cents, customer_total_cents, quote_expires_at,
  status, customer_email, payment_reference, payment_authorization_url, payment_status,
  payment_event_id, paid_at, courier_booking_id, courier_tracking_url,
  courier_eta_minutes, delivery_status, delivered_at, created_at, updated_at
)
SELECT
  order_id, transaction_id, customer_phone, restaurant_id, restaurant_name,
  item_name, item_price_cents, delivery_address, pickup_address, courier_provider,
  courier_quote_id, courier_amount_cents, customer_total_cents, quote_expires_at,
  status, customer_email, payment_reference, payment_authorization_url, payment_status,
  payment_event_id, paid_at, courier_booking_id, courier_tracking_url,
  courier_eta_minutes, delivery_status, delivered_at, created_at, updated_at
FROM restaurant_orders_before_fulfilment;

DROP TABLE restaurant_orders_before_fulfilment;

CREATE INDEX IF NOT EXISTS idx_restaurant_orders_owner_status
  ON restaurant_orders (restaurant_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_restaurant_orders_customer
  ON restaurant_orders (customer_phone, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurant_orders_payment_reference
  ON restaurant_orders(payment_reference) WHERE payment_reference IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurant_orders_courier_booking
  ON restaurant_orders(courier_booking_id) WHERE courier_booking_id IS NOT NULL;
