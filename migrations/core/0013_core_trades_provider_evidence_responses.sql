-- Provider replies to a specific independent-review evidence request.
-- This stores a text response and an optional user-supplied reference only;
-- it does not upload, validate, or certify evidence files.
CREATE TABLE IF NOT EXISTS core_trades_provider_evidence_responses (
  response_id TEXT PRIMARY KEY,
  review_decision_id TEXT NOT NULL UNIQUE,
  actor_id TEXT NOT NULL,
  profile_version INTEGER NOT NULL CHECK (profile_version > 0),
  response_text TEXT NOT NULL CHECK (length(trim(response_text)) BETWEEN 1 AND 2000),
  evidence_reference TEXT CHECK (evidence_reference IS NULL OR length(evidence_reference) <= 500),
  submitted_at INTEGER NOT NULL,
  FOREIGN KEY (review_decision_id) REFERENCES core_trades_provider_verification_audit(decision_id),
  FOREIGN KEY (actor_id) REFERENCES core_trades_providers(actor_id)
);
CREATE INDEX IF NOT EXISTS idx_core_trades_provider_evidence_responses_actor
  ON core_trades_provider_evidence_responses(actor_id, submitted_at DESC);
