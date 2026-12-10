-- Durable WhatsApp inbox lifecycle.
-- RETRYABLE is only assigned when the handler proves it failed before any
-- state mutation or external side effect. Ambiguous attempts become UNCERTAIN.
ALTER TABLE whatsapp_inbound_events ADD COLUMN status TEXT NOT NULL DEFAULT 'COMPLETED'
  CHECK (status IN ('PROCESSING','RETRYABLE','COMPLETED','UNCERTAIN'));
ALTER TABLE whatsapp_inbound_events ADD COLUMN processing_token TEXT;
ALTER TABLE whatsapp_inbound_events ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE whatsapp_inbound_events ADD COLUMN completed_at INTEGER;
ALTER TABLE whatsapp_inbound_events ADD COLUMN last_error TEXT;
UPDATE whatsapp_inbound_events SET updated_at=received_at WHERE updated_at=0;
CREATE INDEX IF NOT EXISTS idx_whatsapp_inbound_events_status_updated
  ON whatsapp_inbound_events(status, updated_at);
