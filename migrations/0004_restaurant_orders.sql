CREATE TABLE IF NOT EXISTS restaurant_orders (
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
  status TEXT NOT NULL CHECK (status IN ('PENDING_RESTAURANT','ACCEPTED_BY_RESTAURANT','REJECTED_BY_RESTAURANT','EXPIRED')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_restaurant_orders_owner_status
  ON restaurant_orders (restaurant_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_restaurant_orders_customer
  ON restaurant_orders (customer_phone, created_at);
