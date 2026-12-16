-- Isolated single-use, action-specific approval ledger for mrAI Core 2.0.
CREATE TABLE IF NOT EXISTS core_v2_approvals (
  approval_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  action_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'CONSUMED', 'REVOKED', 'EXPIRED')),
  version INTEGER NOT NULL CHECK (version >= 1),
  expires_at INTEGER NOT NULL,
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  consumed_at INTEGER,
  PRIMARY KEY (actor_id, approval_id)
);

CREATE INDEX IF NOT EXISTS idx_core_v2_approvals_actor_status_expiry
  ON core_v2_approvals (actor_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_core_v2_approvals_task_action
  ON core_v2_approvals (actor_id, task_id, action_id);

-- Enforce one active Core 2.0 journey per actor at the database boundary.
-- If pre-existing data violates this invariant, the index creation fails safely;
-- reconcile duplicate active records before applying this migration.
CREATE UNIQUE INDEX IF NOT EXISTS uq_core_v2_one_active_journey_per_actor
  ON core_v2_journeys (actor_id)
  WHERE status = 'ACTIVE';
