-- Durable user-facing response outbox for Core 2.0 task outcomes.
-- Apply only to the isolated CORE_DB, after 0002_core_v2_handover_receipts.sql.
-- A stale SENDING lease is moved to UNCERTAIN, never blindly re-sent: WhatsApp
-- providers do not offer a uniform idempotency key for outbound messages.
CREATE TABLE IF NOT EXISTS core_v2_response_outbox (
  outbox_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('GREEN_API', 'META_WEBHOOK')),
  inbound_event_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  execution_id TEXT NOT NULL,
  recipient TEXT NOT NULL,
  response_text TEXT NOT NULL,
  response_hash TEXT NOT NULL CHECK (length(response_hash)=64),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'SENDING', 'SENT', 'UNCERTAIN')),
  claim_token TEXT,
  lease_expires_at INTEGER,
  provider_message_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  sent_at INTEGER,
  UNIQUE(actor_id, provider, inbound_event_id, task_id)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_response_outbox_pending
  ON core_v2_response_outbox(status, created_at);
CREATE INDEX IF NOT EXISTS idx_core_v2_response_outbox_actor
  ON core_v2_response_outbox(actor_id, created_at DESC);
