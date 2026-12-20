-- Bind Core's interpretation identity and encrypted recovery results to the
-- Worker's existing provider-event claim. Legacy rows remain readable but
-- cannot be adopted by Core unless actor_id is known and the Worker claim token
-- is still current.
ALTER TABLE whatsapp_inbound_events ADD COLUMN actor_id TEXT;
ALTER TABLE whatsapp_inbound_events ADD COLUMN core_message_hash TEXT
  CHECK (core_message_hash IS NULL OR length(core_message_hash) = 64);
ALTER TABLE whatsapp_inbound_events ADD COLUMN core_prepared_result_json TEXT;
ALTER TABLE whatsapp_inbound_events ADD COLUMN core_result_json TEXT;
ALTER TABLE whatsapp_inbound_events ADD COLUMN core_updated_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_whatsapp_inbound_events_actor_core
  ON whatsapp_inbound_events(provider, message_id, actor_id, status);
