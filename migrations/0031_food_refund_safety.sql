-- One durable refund attempt per paid food order. Ambiguous submissions are never replayed.
CREATE TABLE IF NOT EXISTS food_refunds (
  order_id TEXT PRIMARY KEY,
  payment_reference TEXT NOT NULL UNIQUE,
  refund_reference TEXT NOT NULL UNIQUE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL CHECK (currency = 'ZAR'),
  status TEXT NOT NULL CHECK (status IN ('PROCESSING','UNCERTAIN','PENDING','PROCESSING_PROVIDER','NEEDS_ATTENTION','FAILED','PROCESSED')),
  approved_by TEXT NOT NULL,
  reviewed_by TEXT NOT NULL,
  approval_reason TEXT NOT NULL,
  split_recovery_reference TEXT NOT NULL,
  paystack_refund_id INTEGER,
  paystack_refund_reference TEXT,
  provider_updated_at INTEGER,
  error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (lower(approved_by) <> lower(reviewed_by))
);
CREATE INDEX IF NOT EXISTS idx_food_refunds_status_updated
  ON food_refunds(status, updated_at);
