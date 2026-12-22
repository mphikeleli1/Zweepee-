-- Extend the ownership fence with an explicit in-flight state.
-- TRANSFER_PENDING blocks every legacy writer while a cross-database Core
-- handover is being committed and recovered. Existing rows remain unchanged.
CREATE TABLE mrai_journey_state_rebuild (
  phone_number TEXT PRIMARY KEY,
  state_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL,
  journey_owner TEXT NOT NULL DEFAULT 'LEGACY'
    CHECK (journey_owner IN ('LEGACY','TRANSFER_PENDING','CORE'))
);

INSERT INTO mrai_journey_state_rebuild
  (phone_number,state_json,updated_at,journey_owner)
SELECT phone_number,state_json,updated_at,journey_owner
FROM mrai_journey_state;

DROP TABLE mrai_journey_state;
ALTER TABLE mrai_journey_state_rebuild RENAME TO mrai_journey_state;

CREATE INDEX IF NOT EXISTS idx_mrai_journey_state_updated
  ON mrai_journey_state(updated_at);
CREATE INDEX IF NOT EXISTS idx_mrai_journey_state_owner
  ON mrai_journey_state(journey_owner,updated_at);
