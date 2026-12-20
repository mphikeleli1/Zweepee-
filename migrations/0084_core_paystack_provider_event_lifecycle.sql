-- Dedicated first-class provider-event ledger for payment webhooks.
-- This is deliberately separate from Core's WhatsApp inbound-event store.
CREATE TABLE IF NOT EXISTS core_payment_provider_events (
  provider TEXT NOT NULL CHECK (provider = 'PAYSTACK'),
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  provider_transaction_id TEXT,
  payment_reference TEXT,
  amount_cents INTEGER,
  currency TEXT,
  status TEXT NOT NULL CHECK (status IN ('PROCESSING', 'COMPLETED', 'RECOVERY_REQUIRED')),
  lease_token TEXT,
  lease_expires_at INTEGER,
  attempt_count INTEGER NOT NULL DEFAULT 1,
  result_json TEXT,
  last_error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (provider, provider_event_id)
);

CREATE INDEX IF NOT EXISTS idx_core_payment_provider_events_recovery
  ON core_payment_provider_events(provider, status, lease_expires_at, updated_at);
