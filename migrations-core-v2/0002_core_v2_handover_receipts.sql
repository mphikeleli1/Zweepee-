-- Durable idempotency receipt for a cross-database legacy handover.
-- Apply only to the dedicated CORE_DB after 0001_core_v2_isolated_schema.sql.
CREATE TABLE IF NOT EXISTS core_v2_legacy_handover_receipts (
  intent_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  journey_id TEXT NOT NULL,
  source_version INTEGER NOT NULL,
  source_hash TEXT NOT NULL CHECK (length(source_hash)=64),
  record_hash TEXT NOT NULL CHECK (length(record_hash)=64),
  committed_at INTEGER NOT NULL,
  UNIQUE(actor_id,journey_id)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_handover_receipts_actor
  ON core_v2_legacy_handover_receipts(actor_id,committed_at);
