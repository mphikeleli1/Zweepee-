-- Universal merchant order lifecycle. Core DB only; no Worker DB or production mutation.
CREATE TABLE IF NOT EXISTS core_v2_merchant_orders (
  order_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  payload_hash TEXT NOT NULL,
  merchant_id TEXT,
  merchant_name TEXT NOT NULL,
  merchant_category TEXT NOT NULL,
  branch_id TEXT,
  branch_name TEXT,
  collection_address TEXT NOT NULL,
  delivery_address TEXT NOT NULL,
  fulfilment_method TEXT NOT NULL CHECK (fulfilment_method = 'CLICK_AND_COLLECT'),
  basket_json TEXT NOT NULL,
  goods_subtotal_cents INTEGER NOT NULL CHECK (goods_subtotal_cents >= 0),
  courier_provider_id TEXT NOT NULL,
  courier_quote_id TEXT NOT NULL,
  courier_amount_cents INTEGER NOT NULL CHECK (courier_amount_cents > 0),
  courier_quote_expires_at INTEGER NOT NULL,
  platform_margin_cents INTEGER NOT NULL CHECK (platform_margin_cents >= 0),
  customer_total_cents INTEGER NOT NULL CHECK (customer_total_cents > 0),
  currency TEXT NOT NULL CHECK (currency = 'ZAR'),
  approval_id TEXT,
  approval_payload_hash TEXT,
  payment_provider TEXT,
  payment_reference TEXT,
  payment_status TEXT NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (payment_status IN ('NOT_STARTED','INITIALIZING','PENDING','PAID','FAILED','UNCERTAIN','REFUND_REQUIRED')),
  merchant_order_reference TEXT,
  merchant_status TEXT NOT NULL DEFAULT 'NOT_SUBMITTED'
    CHECK (merchant_status IN ('NOT_SUBMITTED','SUBMISSION_PENDING','ACCEPTED','REJECTED','UNCERTAIN','CANCELLED')),
  courier_booking_id TEXT,
  courier_tracking_url TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'NOT_BOOKED'
    CHECK (delivery_status IN ('NOT_BOOKED','BOOKING_PENDING','BOOKED','PICKED_UP','IN_TRANSIT','DELIVERED','FAILED','UNCERTAIN')),
  lifecycle_status TEXT NOT NULL DEFAULT 'PREPARED'
    CHECK (lifecycle_status IN ('PREPARED','AWAITING_APPROVAL','APPROVED','PAYMENT_PENDING','MERCHANT_PENDING','READY_FOR_COURIER','IN_DELIVERY','COMPLETED','CANCELLED','UNCERTAIN','RECONCILIATION_REQUIRED')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(actor_id, task_id)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_merchant_orders_actor_status
  ON core_v2_merchant_orders(actor_id, lifecycle_status, updated_at);
CREATE INDEX IF NOT EXISTS idx_core_v2_merchant_orders_payment_reference
  ON core_v2_merchant_orders(payment_reference) WHERE payment_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_core_v2_merchant_orders_courier_booking
  ON core_v2_merchant_orders(courier_booking_id) WHERE courier_booking_id IS NOT NULL;
