-- Deduplicate inbound WhatsApp provider deliveries across Worker isolates.
-- Keep message IDs for 30 days so provider retries cannot repeat user actions.
CREATE TABLE IF NOT EXISTS whatsapp_inbound_events (
  provider TEXT NOT NULL CHECK (provider IN ('GREEN_API','META_WEBHOOK')),
  message_id TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  PRIMARY KEY (provider, message_id)
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_inbound_events_received
  ON whatsapp_inbound_events(received_at);
