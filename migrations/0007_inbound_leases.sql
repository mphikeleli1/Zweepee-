ALTER TABLE mrai_inbound_events ADD COLUMN processed_at INTEGER;
ALTER TABLE mrai_inbound_events ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE mrai_inbound_events ADD COLUMN lease_token TEXT;
ALTER TABLE mrai_inbound_events ADD COLUMN lease_expires_at INTEGER;
ALTER TABLE mrai_inbound_events ADD COLUMN last_error_code TEXT;
CREATE INDEX IF NOT EXISTS mrai_inbound_recovery ON mrai_inbound_events(outcome,lease_expires_at,received_at);
