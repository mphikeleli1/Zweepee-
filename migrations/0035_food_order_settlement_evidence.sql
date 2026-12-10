-- Durable, per-account evidence from Paystack's settlement transaction records.
ALTER TABLE restaurant_orders ADD COLUMN settlement_reconciliation_checked_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN settlement_reconciliation_error TEXT;

CREATE TABLE IF NOT EXISTS food_order_settlement_checks (
  order_id TEXT NOT NULL,
  account_role TEXT NOT NULL CHECK (account_role IN ('restaurant','courier','platform')),
  account_code TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('SETTLED','PENDING','FAILED','UNKNOWN')),
  scan_complete INTEGER NOT NULL CHECK (scan_complete IN (0,1)),
  match_count INTEGER NOT NULL DEFAULT 0 CHECK (match_count >= 0),
  checked_at INTEGER NOT NULL,
  reason TEXT,
  PRIMARY KEY (order_id, account_role),
  FOREIGN KEY (order_id) REFERENCES restaurant_orders(order_id)
);

CREATE TABLE IF NOT EXISTS food_order_settlement_evidence (
  order_id TEXT NOT NULL,
  account_role TEXT NOT NULL CHECK (account_role IN ('restaurant','courier','platform')),
  settlement_id TEXT NOT NULL,
  settlement_status TEXT NOT NULL CHECK (settlement_status IN ('success','pending','processing','failed')),
  transaction_status TEXT NOT NULL CHECK (transaction_status IN ('success','failed','reversed')),
  transaction_id TEXT NOT NULL,
  transaction_reference TEXT NOT NULL,
  settlement_date TEXT,
  currency TEXT NOT NULL CHECK (currency = 'ZAR'),
  checked_at INTEGER NOT NULL,
  PRIMARY KEY (order_id, account_role, settlement_id),
  FOREIGN KEY (order_id) REFERENCES restaurant_orders(order_id)
);

CREATE INDEX IF NOT EXISTS idx_food_settlement_evidence_transaction
  ON food_order_settlement_evidence(transaction_id, account_role);
