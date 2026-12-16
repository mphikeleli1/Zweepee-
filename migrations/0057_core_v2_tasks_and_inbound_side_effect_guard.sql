-- Isolated durable task records for mrAI Core 2.0.
CREATE TABLE IF NOT EXISTS core_v2_tasks (
  task_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  interpretation_id TEXT NOT NULL,
  inbound_event_id TEXT,
  inbound_message_hash TEXT,
  interrupted_journey_id TEXT,
  interrupted_journey_version INTEGER,
  journey_disposition TEXT NOT NULL DEFAULT 'NONE',
  capability_id TEXT NOT NULL,
  intent TEXT NOT NULL,
  task_order INTEGER NOT NULL CHECK (task_order >= 0),
  status TEXT NOT NULL CHECK (status IN (
    'PLANNED', 'NEEDS_CLARIFICATION', 'WAITING_FOR_USER_INPUT', 'PREPARED',
    'AWAITING_APPROVAL', 'EXECUTING', 'COMPLETED', 'FAILED', 'UNCERTAIN', 'CANCELLED'
  )),
  version INTEGER NOT NULL CHECK (version >= 1),
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (actor_id, task_id)
);

CREATE INDEX IF NOT EXISTS idx_core_v2_tasks_actor_interpretation_order
  ON core_v2_tasks (actor_id, interpretation_id, task_order);

CREATE INDEX IF NOT EXISTS idx_core_v2_tasks_actor_status_updated
  ON core_v2_tasks (actor_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_core_v2_tasks_actor_inbound_event_order
  ON core_v2_tasks (actor_id, inbound_event_id, task_order);

-- Mark the exact boundary after which an inbound message may have changed
-- durable state or caused an external side effect. Operator replay is allowed
-- only when this marker is absent.
ALTER TABLE whatsapp_inbound_events ADD COLUMN side_effect_started_at INTEGER;
