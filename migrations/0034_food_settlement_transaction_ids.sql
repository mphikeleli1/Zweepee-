-- Store Paystack's unsigned 64-bit transaction ID without JavaScript number precision loss.
-- This is the correlation key for later matching against per-account settlement transactions.
ALTER TABLE restaurant_orders ADD COLUMN paystack_transaction_id TEXT;
ALTER TABLE restaurant_orders ADD COLUMN settlement_reconciliation_state TEXT NOT NULL DEFAULT 'NOT_CHECKED'
  CHECK (settlement_reconciliation_state IN ('NOT_CHECKED','PENDING','PARTIALLY_SETTLED','SETTLED','FAILED','UNKNOWN'));
