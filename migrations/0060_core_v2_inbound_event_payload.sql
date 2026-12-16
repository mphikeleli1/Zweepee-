-- Preserve the original inbound content and provider timestamp so a hard
-- Worker termination can safely re-enter the universal interpretation gate.
ALTER TABLE core_v2_inbound_events ADD COLUMN message_text TEXT;
ALTER TABLE core_v2_inbound_events ADD COLUMN event_timestamp INTEGER;
