-- Durable replacement courier offers for already-paid food orders.
-- A fresh quote is only an offer: this table cannot authorize a charge or booking.
CREATE TABLE restaurant_food_delivery_recovery_quotes (
  approval_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  provider_quote_id TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  goods_subtotal_cents INTEGER NOT NULL CHECK (goods_subtotal_cents > 0),
  courier_cost_cents INTEGER NOT NULL CHECK (courier_cost_cents > 0),
  courier_margin_cents INTEGER NOT NULL CHECK (courier_margin_cents >= 0),
  customer_total_cents INTEGER NOT NULL CHECK (customer_total_cents > 0),
  -- This is the additional delivery-only payment; the already-paid food subtotal is never charged again.
  currency TEXT NOT NULL CHECK (currency = 'ZAR'),
  eta_minutes INTEGER NOT NULL CHECK (eta_minutes > 0),
  quote_expires_at INTEGER NOT NULL,
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  offer_state TEXT NOT NULL CHECK (offer_state IN (
    'PENDING_APPROVAL','APPROVED','DECLINED','EXPIRED','PAYMENT_PENDING',
    'PAYMENT_VERIFIED','BOOKING_PROCESSING','BOOKED','UNCERTAIN','REJECTED'
  )),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (order_id) REFERENCES restaurant_orders(order_id)
);

CREATE UNIQUE INDEX idx_food_recovery_one_pending_offer
  ON restaurant_food_delivery_recovery_quotes(order_id)
  WHERE offer_state IN ('PENDING_APPROVAL','APPROVED','PAYMENT_PENDING','PAYMENT_VERIFIED','BOOKING_PROCESSING','UNCERTAIN');

CREATE INDEX idx_food_recovery_customer
  ON restaurant_food_delivery_recovery_quotes(customer_phone, created_at);

CREATE INDEX idx_food_recovery_expiry
  ON restaurant_food_delivery_recovery_quotes(offer_state, quote_expires_at);
