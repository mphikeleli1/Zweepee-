-- Per-side-effect ledger for actions initiated while handling a WhatsApp inbound event.
-- An ambiguous provider result is quarantined; it is never automatically resent.
CREATE TABLE IF NOT EXISTS whatsapp_inbound_actions (
  provider TEXT NOT NULL CHECK (provider IN ('GREEN_API','META_WEBHOOK')),
  message_id TEXT NOT NULL,
  action_key TEXT NOT NULL,
  action_type TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PROCESSING','COMPLETED','REJECTED','UNCERTAIN')),
  processing_token TEXT,
  provider_reference TEXT,
  error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER,
  PRIMARY KEY (provider, message_id, action_key),
  FOREIGN KEY (provider, message_id) REFERENCES whatsapp_inbound_events(provider, message_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_inbound_actions_status
  ON whatsapp_inbound_actions(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_whatsapp_inbound_actions_event
  ON whatsapp_inbound_actions(provider, message_id, created_at);
