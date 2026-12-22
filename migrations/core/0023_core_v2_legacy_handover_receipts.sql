-- Core D1: durable proof that a cross-database legacy journey handover
-- committed the exact actor-owned Core journey record.
-- The Worker-owned handover intent and legacy source remain in Worker D1.
CREATE TABLE IF NOT EXISTS core_v2_legacy_handover_receipts (
  intent_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  journey_id TEXT NOT NULL,
  source_version INTEGER NOT NULL CHECK (source_version >= 0),
  source_hash TEXT NOT NULL CHECK (length(source_hash) = 64),
  record_hash TEXT NOT NULL CHECK (length(record_hash) = 64),
  committed_at INTEGER NOT NULL,
  FOREIGN KEY (actor_id, journey_id)
    REFERENCES core_v2_journeys(actor_id, journey_id)
);

CREATE INDEX IF NOT EXISTS idx_core_v2_legacy_handover_receipts_actor
  ON core_v2_legacy_handover_receipts(actor_id, committed_at DESC);
