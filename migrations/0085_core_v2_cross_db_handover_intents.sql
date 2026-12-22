-- Durable coordinator record for a recoverable two-database Core handover.
-- Apply only to the Worker-owned D1 database. No production application is implied.
CREATE TABLE IF NOT EXISTS core_v2_legacy_handover_intents (
  intent_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('GREEN_API','META_WEBHOOK')),
  message_id TEXT NOT NULL,
  processing_token TEXT NOT NULL,
  source_version INTEGER NOT NULL,
  source_hash TEXT NOT NULL CHECK (length(source_hash)=64),
  source_payload TEXT NOT NULL,
  core_journey_id TEXT NOT NULL,
  core_task_id TEXT NOT NULL,
  core_record_json TEXT NOT NULL,
  core_created_at INTEGER NOT NULL,
  core_updated_at INTEGER NOT NULL,
  message_hash TEXT NOT NULL CHECK (length(message_hash)=64),
  status TEXT NOT NULL CHECK (status IN ('PREPARED','CORE_COMMITTED','COMPLETED','RECOVERY_REQUIRED')),
  receipt_hash TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(provider,message_id),
  CHECK ((status IN ('CORE_COMMITTED','COMPLETED') AND receipt_hash IS NOT NULL) OR
         (status IN ('PREPARED','RECOVERY_REQUIRED') AND receipt_hash IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_core_v2_handover_actor_status
  ON core_v2_legacy_handover_intents(actor_id,status,updated_at);
