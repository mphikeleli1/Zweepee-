-- Isolated durable journey storage for mrAI Core 2.0.
-- Does not alter or migrate existing production journey/session records.
CREATE TABLE IF NOT EXISTS core_v2_journeys (
  journey_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'PARKED', 'COMPLETED', 'CANCELLED')),
  version INTEGER NOT NULL CHECK (version >= 1),
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (actor_id, journey_id)
);

CREATE INDEX IF NOT EXISTS idx_core_v2_journeys_actor_status_updated
  ON core_v2_journeys (actor_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_core_v2_journeys_task
  ON core_v2_journeys (actor_id, task_id);
