-- Legacy WhatsApp checkpoints remain writable until an explicit, atomic
-- ownership transfer changes journey_owner to CORE. Legacy upserts and
-- blocked-operation CAS updates must then stop changing the row.
ALTER TABLE mrai_journey_state
  ADD COLUMN journey_owner TEXT NOT NULL DEFAULT 'LEGACY'
  CHECK (journey_owner IN ('LEGACY', 'CORE'));

CREATE INDEX IF NOT EXISTS idx_mrai_journey_state_owner
  ON mrai_journey_state(journey_owner, updated_at);
