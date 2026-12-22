-- Durable, append-only record of independent trades-provider verification decisions.
CREATE TABLE IF NOT EXISTS core_trades_provider_verification_audit (
  decision_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  profile_version INTEGER NOT NULL,
  reviewer_actor_id TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('VERIFIED','REJECTED','MORE_EVIDENCE_REQUIRED')),
  verification_provider TEXT NOT NULL,
  attestation_id TEXT NOT NULL,
  evidence_references_json TEXT NOT NULL,
  reason TEXT,
  decided_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_trades_provider_verification_audit_actor
  ON core_trades_provider_verification_audit(actor_id, decided_at DESC);
