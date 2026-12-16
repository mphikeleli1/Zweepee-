-- Preserve provider-native event shape alongside the text used by the intent gate.
-- This allows deterministic media/button/location normalization and safe replay.
ALTER TABLE core_v2_inbound_events ADD COLUMN payload_json TEXT;
