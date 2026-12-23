-- Core-owned payment and refund evidence for universal merchant orders.
-- This migration is for the isolated Core D1 only. Never apply to Worker DB.
ALTER TABLE core_v2_merchant_orders ADD COLUMN customer_email TEXT;
ALTER TABLE core_v2_merchant_orders ADD COLUMN payment_checkout_url TEXT;
ALTER TABLE core_v2_merchant_orders ADD COLUMN payment_expires_at INTEGER;
ALTER TABLE core_v2_merchant_orders ADD COLUMN payment_transaction_id TEXT;
ALTER TABLE core_v2_merchant_orders ADD COLUMN payment_paid_at INTEGER;

CREATE TABLE IF NOT EXISTS core_v2_merchant_refunds (
  refund_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES core_v2_merchant_orders(order_id),
  actor_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  payment_reference TEXT NOT NULL,
  refund_reference TEXT NOT NULL UNIQUE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL CHECK (currency = 'ZAR'),
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 10 AND 500),
  customer_note TEXT NOT NULL CHECK (length(customer_note) BETWEEN 5 AND 120),
  merchant_note TEXT NOT NULL CHECK (length(merchant_note) BETWEEN 5 AND 500),
  status TEXT NOT NULL CHECK (status IN (
    'REQUESTED','AWAITING_REVIEW','PROCESSING','UNCERTAIN',
    'PENDING','NEEDS_ATTENTION','FAILED','PROCESSED','REJECTED'
  )),
  requested_by TEXT NOT NULL,
  approved_by TEXT,
  reviewed_by TEXT,
  provider_refund_id TEXT,
  provider_updated_at INTEGER,
  error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (approved_by IS NULL OR reviewed_by IS NULL OR lower(approved_by) <> lower(reviewed_by))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_core_v2_merchant_refunds_one_active
  ON core_v2_merchant_refunds(order_id)
  WHERE status IN ('REQUESTED','AWAITING_REVIEW','PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION');
CREATE INDEX IF NOT EXISTS idx_core_v2_merchant_refunds_status
  ON core_v2_merchant_refunds(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_core_v2_merchant_refunds_payment
  ON core_v2_merchant_refunds(provider, payment_reference);

-- Refund execution requires two separately provisioned, merchant-scoped reviewers.
-- No reviewer is implicitly trusted; an empty table means refunds cannot be submitted.
CREATE TABLE IF NOT EXISTS core_v2_merchant_refund_reviewers (
  merchant_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('MERCHANT_REFUND_APPROVER','INDEPENDENT_REFUND_REVIEWER')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','REVOKED')),
  granted_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  PRIMARY KEY (merchant_id, actor_id, role)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_merchant_refund_reviewers_active
  ON core_v2_merchant_refund_reviewers(merchant_id, role, status, expires_at);
