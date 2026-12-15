-- Durable inbound event claims prevent duplicate webhook delivery from
-- reinterpreting an old message against a newer journey question.
CREATE TABLE IF NOT EXISTS core_v2_inbound_events (
  provider TEXT NOT NULL CHECK (provider IN ('GREEN_API', 'META_WEBHOOK')),
  event_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  message_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PROCESSING', 'COMPLETED', 'RECOVERY_REQUIRED')),
  claim_token TEXT,
  lease_expires_at INTEGER,
  result_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (provider, event_id)
);

CREATE INDEX IF NOT EXISTS idx_core_v2_inbound_events_actor_updated
  ON core_v2_inbound_events(actor_id, updated_at DESC);
