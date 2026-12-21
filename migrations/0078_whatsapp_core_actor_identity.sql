-- Keep the provider-verified sender identity in actor_id untouched.
-- Core's opaque actor identity is a separate binding with its own fence.
ALTER TABLE whatsapp_inbound_events ADD COLUMN core_actor_id TEXT;
CREATE INDEX IF NOT EXISTS idx_whatsapp_inbound_events_core_actor
  ON whatsapp_inbound_events(provider, message_id, core_actor_id, status);
