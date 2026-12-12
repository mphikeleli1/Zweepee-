-- Separate refund ledger for the additional replacement-delivery payment.
-- Never share the original food-payment refund row or transaction reference.
CREATE TABLE IF NOT EXISTS food_delivery_recovery_refunds (
  approval_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  payment_reference TEXT NOT NULL UNIQUE,
  refund_reference TEXT NOT NULL UNIQUE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL CHECK (currency='ZAR'),
  status TEXT NOT NULL CHECK (status IN ('AWAITING_REVIEW','PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION','FAILED','PROCESSED')),
  approved_by TEXT NOT NULL,
  reviewed_by TEXT,
  approval_reason TEXT NOT NULL,
  evidence_reference TEXT NOT NULL,
  paystack_refund_id INTEGER,
  paystack_refund_reference TEXT,
  provider_updated_at INTEGER,
  error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (lower(approved_by) <> lower(reviewed_by)),
  FOREIGN KEY (approval_id) REFERENCES restaurant_food_delivery_recovery_quotes(approval_id),
  FOREIGN KEY (order_id) REFERENCES restaurant_orders(order_id)
);
CREATE INDEX IF NOT EXISTS idx_food_delivery_recovery_refunds_status
  ON food_delivery_recovery_refunds(status, updated_at);
