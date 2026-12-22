-- Preserve original inbound content and provider timestamp for safe recovery.
ALTER TABLE core_v2_inbound_events ADD COLUMN message_text TEXT;
ALTER TABLE core_v2_inbound_events ADD COLUMN event_timestamp INTEGER;
