CREATE TABLE IF NOT EXISTS core_trades_provider_consent_audit (
  event_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('PUBLIC_LISTING_WITHDRAWN')),
  recorded_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_trades_provider_consent_audit_actor
  ON core_trades_provider_consent_audit(actor_id, recorded_at DESC);
