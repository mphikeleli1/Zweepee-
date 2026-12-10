-- Preserve the normalized inbound event needed for post-crash reconciliation.
-- Do not store provider secrets, media bytes, or full webhook envelopes.
ALTER TABLE whatsapp_inbound_events ADD COLUMN payload_json TEXT;
