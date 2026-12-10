-- Preserve verified provider charges that cannot be matched to an internal order.
-- Store only the identifiers and amount needed for controlled reconciliation.
CREATE TABLE IF NOT EXISTS payment_reconciliation_events (
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  payment_reference TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('NEEDS_RECONCILIATION', 'RECONCILED', 'REJECTED')),
  received_at INTEGER NOT NULL,
  resolved_at INTEGER,
  resolution_note TEXT,
  PRIMARY KEY (provider, provider_event_id)
);
CREATE INDEX IF NOT EXISTS idx_payment_reconciliation_status
  ON payment_reconciliation_events(status, received_at);
