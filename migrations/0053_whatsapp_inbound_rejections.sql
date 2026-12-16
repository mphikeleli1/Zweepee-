-- Quarantine malformed inbound WhatsApp messages that cannot be safely deduplicated.
-- Persist only a one-way fingerprint and fixed diagnostic codes, never message content.
CREATE TABLE IF NOT EXISTS whatsapp_inbound_rejections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL CHECK (provider IN ('GREEN_API','META_WEBHOOK')),
  fingerprint TEXT NOT NULL CHECK (length(fingerprint) = 64),
  reason TEXT NOT NULL CHECK (reason IN ('MISSING_PROVIDER_MESSAGE_ID','INVALID_PROVIDER_MESSAGE_ID','MISSING_SENDER_ID','INVALID_SENDER_ID')),
  event_type TEXT NOT NULL CHECK (event_type IN ('incomingMessageReceived','META_MESSAGE')),
  created_at INTEGER NOT NULL,
  UNIQUE (provider, fingerprint)
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_inbound_rejections_created
  ON whatsapp_inbound_rejections(created_at);
