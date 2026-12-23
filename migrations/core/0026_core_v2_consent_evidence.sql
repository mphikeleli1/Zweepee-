-- Durable, task-bound user consent evidence for Core 2.0.
-- Consent is distinct from the single-use action approval record.
CREATE TABLE IF NOT EXISTS core_v2_consents (
  consent_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  action_id TEXT NOT NULL,
  target_ref TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  purpose TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'REVOKED', 'EXPIRED')),
  version INTEGER NOT NULL CHECK (version >= 1),
  expires_at INTEGER NOT NULL,
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_core_v2_consents_actor_task
  ON core_v2_consents(actor_id, task_id, created_at DESC);
