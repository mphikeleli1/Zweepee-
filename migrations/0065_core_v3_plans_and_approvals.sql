-- Core 3.0 plan persistence builds on the production WhatsApp inbound claim.
-- It deliberately does not create a second inbound-event/idempotency authority.
CREATE TABLE IF NOT EXISTS core_v3_plans (
  provider TEXT NOT NULL,
  message_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  plan_hash TEXT NOT NULL CHECK (length(plan_hash) = 64),
  status TEXT NOT NULL CHECK (status IN (
    'PLANNED', 'AWAITING_APPROVAL', 'READY', 'EXECUTING',
    'COMPLETED', 'FAILED_FINAL', 'RECOVERY_REQUIRED'
  )),
  plan_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (provider, message_id),
  FOREIGN KEY (provider, message_id)
    REFERENCES whatsapp_inbound_events(provider, message_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_core_v3_plans_actor_status
  ON core_v3_plans(actor_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS core_v3_plan_tasks (
  provider TEXT NOT NULL,
  message_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  task_order INTEGER NOT NULL CHECK (task_order >= 0),
  capability_id TEXT NOT NULL,
  capability_version TEXT NOT NULL,
  intent TEXT NOT NULL,
  task_hash TEXT NOT NULL CHECK (length(task_hash) = 64),
  requires_approval INTEGER NOT NULL CHECK (requires_approval IN (0,1)),
  status TEXT NOT NULL CHECK (status IN (
    'PLANNED', 'NEEDS_INPUT', 'AWAITING_APPROVAL', 'READY',
    'EXECUTING', 'COMPLETED', 'FAILED_FINAL', 'RECOVERY_REQUIRED', 'BLOCKED'
  )),
  task_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (provider, message_id, task_id),
  UNIQUE (provider, message_id, task_order),
  FOREIGN KEY (provider, message_id)
    REFERENCES core_v3_plans(provider, message_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_core_v3_plan_tasks_actor_status
  ON core_v3_plan_tasks(actor_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS core_v3_approvals (
  approval_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  message_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  task_hash TEXT NOT NULL CHECK (length(task_hash) = 64),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'CONSUMED', 'REVOKED', 'EXPIRED')),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  consumed_at INTEGER,
  PRIMARY KEY (actor_id, approval_id),
  FOREIGN KEY (provider, message_id, task_id)
    REFERENCES core_v3_plan_tasks(provider, message_id, task_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_core_v3_approvals_pending
  ON core_v3_approvals(actor_id, status, expires_at);

CREATE UNIQUE INDEX IF NOT EXISTS uq_core_v3_one_pending_approval_per_task
  ON core_v3_approvals(provider,message_id,task_id) WHERE status='PENDING';

CREATE TABLE IF NOT EXISTS core_v3_inbound_outcomes (
  provider TEXT NOT NULL,
  message_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('HELP', 'NEEDS_CLARIFICATION', 'JOURNEY_ADVANCE_PENDING')),
  outcome_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (provider, message_id),
  FOREIGN KEY (provider, message_id)
    REFERENCES whatsapp_inbound_events(provider, message_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS core_v3_operations (
  operation_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  message_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  capability_id TEXT NOT NULL,
  capability_version TEXT NOT NULL,
  task_hash TEXT NOT NULL CHECK (length(task_hash) = 64),
  operation_key TEXT NOT NULL UNIQUE,
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  approval_id TEXT,
  status TEXT NOT NULL CHECK (status IN (
    'PREPARED', 'EXECUTING', 'COMPLETED', 'FAILED_FINAL', 'RECOVERY_REQUIRED'
  )),
  request_json TEXT NOT NULL,
  result_json TEXT,
  provider_reference TEXT,
  last_error_code TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  lease_token TEXT,
  lease_expires_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER,
  PRIMARY KEY (operation_id),
  UNIQUE (provider, message_id, task_id),
  FOREIGN KEY (provider, message_id, task_id)
    REFERENCES core_v3_plan_tasks(provider, message_id, task_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_core_v3_operations_recovery
  ON core_v3_operations(status, updated_at);


-- Core 3 owns its journey state; legacy KV and Core 2 journeys are not authorities.
CREATE TABLE IF NOT EXISTS core_v3_journeys (
  actor_id TEXT NOT NULL,
  journey_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','PARKED','COMPLETED','CANCELLED')),
  version INTEGER NOT NULL CHECK (version >= 1),
  question_id TEXT,
  journey_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (actor_id, journey_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_core_v3_one_active_journey_per_actor
  ON core_v3_journeys(actor_id) WHERE status='ACTIVE';

CREATE INDEX IF NOT EXISTS idx_core_v3_journeys_actor_status
  ON core_v3_journeys(actor_id,status,updated_at DESC);

-- Bounded scheduler scans use plan ownership and task status/order.
CREATE INDEX IF NOT EXISTS idx_core_v3_plan_tasks_plan_status
  ON core_v3_plan_tasks(provider,message_id,status,task_order);
