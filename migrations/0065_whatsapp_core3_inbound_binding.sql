-- Bind Core 3.0 to the existing WhatsApp event/action ledger.
-- Do not create a second provider-event deduplication table.
-- Existing rows remain intact; legacy rows without actor/hash cannot be adopted.
ALTER TABLE whatsapp_inbound_events ADD COLUMN actor_id TEXT;
ALTER TABLE whatsapp_inbound_events ADD COLUMN core_message_hash TEXT
  CHECK (core_message_hash IS NULL OR length(core_message_hash) = 64);
ALTER TABLE whatsapp_inbound_events ADD COLUMN core_prepared_result_json TEXT;
ALTER TABLE whatsapp_inbound_events ADD COLUMN core_result_json TEXT;
ALTER TABLE whatsapp_inbound_events ADD COLUMN core_updated_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_whatsapp_inbound_events_actor_core
  ON whatsapp_inbound_events(provider, message_id, actor_id, status);
