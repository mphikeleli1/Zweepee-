-- Mark the exact boundary after which an inbound message may have changed
-- durable state or caused an external side effect. Operator replay is allowed
-- only when this marker is absent.
ALTER TABLE whatsapp_inbound_events ADD COLUMN side_effect_started_at INTEGER;
