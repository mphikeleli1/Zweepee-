-- Split merchant collection from home delivery without losing existing order history.
-- Existing rows were all created with a live courier quote and delivery address,
-- so they are correctly reclassified as DELIVERY.
CREATE TABLE core_v2_merchant_orders_new (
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
  delivery_address TEXT,
  fulfilment_method TEXT NOT NULL CHECK (fulfilment_method IN ('CLICK_AND_COLLECT','DELIVERY')),
  basket_json TEXT NOT NULL,
  goods_subtotal_cents INTEGER NOT NULL CHECK (goods_subtotal_cents >= 0),
  courier_provider_id TEXT,
  courier_quote_id TEXT,
  courier_amount_cents INTEGER,
  courier_quote_expires_at INTEGER,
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
  courier_booking_provider TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED'
    CHECK (delivery_status IN ('NOT_REQUIRED','NOT_BOOKED','BOOKING_PENDING','BOOKED','PICKED_UP','IN_TRANSIT','DELIVERED','FAILED','UNCERTAIN')),
  lifecycle_status TEXT NOT NULL DEFAULT 'PREPARED'
    CHECK (lifecycle_status IN ('PREPARED','AWAITING_APPROVAL','APPROVED','PAYMENT_PENDING','MERCHANT_PENDING','READY_FOR_COLLECTION','READY_FOR_COURIER','IN_DELIVERY','COMPLETED','CANCELLED','UNCERTAIN','RECONCILIATION_REQUIRED')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(actor_id, task_id),
  CHECK (
    (fulfilment_method='DELIVERY' AND delivery_address IS NOT NULL AND
      courier_provider_id IS NOT NULL AND courier_quote_id IS NOT NULL AND
      courier_amount_cents IS NOT NULL AND courier_amount_cents > 0 AND
      courier_quote_expires_at IS NOT NULL AND delivery_status <> 'NOT_REQUIRED')
    OR
    (fulfilment_method='CLICK_AND_COLLECT' AND delivery_address IS NULL AND
      courier_provider_id IS NULL AND courier_quote_id IS NULL AND
      courier_amount_cents IS NULL AND courier_quote_expires_at IS NULL AND
      courier_booking_id IS NULL AND courier_tracking_url IS NULL AND
      courier_booking_provider IS NULL AND delivery_status='NOT_REQUIRED')
  )
);
INSERT INTO core_v2_merchant_orders_new (
  order_id,actor_id,task_id,idempotency_key,payload_hash,merchant_id,merchant_name,merchant_category,
  branch_id,branch_name,collection_address,delivery_address,fulfilment_method,basket_json,
  goods_subtotal_cents,courier_provider_id,courier_quote_id,courier_amount_cents,
  courier_quote_expires_at,platform_margin_cents,customer_total_cents,currency,approval_id,
  approval_payload_hash,payment_provider,payment_reference,payment_status,merchant_order_reference,
  merchant_status,courier_booking_id,courier_tracking_url,courier_booking_provider,delivery_status,
  lifecycle_status,version,created_at,updated_at
)
SELECT order_id,actor_id,task_id,idempotency_key,payload_hash,merchant_id,merchant_name,merchant_category,
  branch_id,branch_name,collection_address,delivery_address,'DELIVERY',basket_json,
  goods_subtotal_cents,courier_provider_id,courier_quote_id,courier_amount_cents,
  courier_quote_expires_at,platform_margin_cents,customer_total_cents,currency,approval_id,
  approval_payload_hash,payment_provider,payment_reference,payment_status,merchant_order_reference,
  merchant_status,courier_booking_id,courier_tracking_url,courier_booking_provider,delivery_status,
  lifecycle_status,version,created_at,updated_at
FROM core_v2_merchant_orders;
DROP INDEX IF EXISTS idx_core_v2_merchant_orders_actor_status;
DROP INDEX IF EXISTS idx_core_v2_merchant_orders_payment_reference;
DROP INDEX IF EXISTS idx_core_v2_merchant_orders_courier_booking;
DROP TABLE core_v2_merchant_orders;
ALTER TABLE core_v2_merchant_orders_new RENAME TO core_v2_merchant_orders;
CREATE INDEX idx_core_v2_merchant_orders_actor_status
  ON core_v2_merchant_orders(actor_id,lifecycle_status,updated_at);
CREATE INDEX idx_core_v2_merchant_orders_payment_reference
  ON core_v2_merchant_orders(payment_reference) WHERE payment_reference IS NOT NULL;
CREATE INDEX idx_core_v2_merchant_orders_courier_booking
  ON core_v2_merchant_orders(courier_booking_id) WHERE courier_booking_id IS NOT NULL;
