-- Core 3 outbound replies are durable and idempotent per inbound event.
-- Recipient and rendered message payload are encrypted; actor identity is HMACed.
CREATE TABLE IF NOT EXISTS core_v3_outbound_messages (
  provider TEXT NOT NULL,
  message_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','SENDING','SENT','UNCERTAIN')),
  lease_token TEXT,
  lease_expires_at INTEGER,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  provider_message_id TEXT,
  last_error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  sent_at INTEGER,
  PRIMARY KEY (provider, message_id),
  FOREIGN KEY (provider, message_id)
    REFERENCES whatsapp_inbound_events(provider, message_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_core_v3_outbound_pending
  ON core_v3_outbound_messages(status, created_at);
