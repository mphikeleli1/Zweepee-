PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS mrai_actors (actor_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mrai_tasks (
 task_id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id),
 capability TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('NEEDS_INPUT','READY_FOR_VALIDATION','AWAITING_APPROVAL','EXECUTING','RECONCILING','COMPLETED','CANCELLED','FAILED')),
 state_version INTEGER NOT NULL CHECK(state_version > 0), pending_question TEXT, interpretation_json TEXT,
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mrai_tasks_actor_updated ON mrai_tasks(actor_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS mrai_inbound_events (
 actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id), source TEXT NOT NULL, source_event_id TEXT NOT NULL,
 received_at INTEGER NOT NULL, task_id TEXT REFERENCES mrai_tasks(task_id), outcome TEXT NOT NULL,
 PRIMARY KEY(actor_id,source,source_event_id)
);
CREATE TABLE IF NOT EXISTS mrai_audit_events (
 event_id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id),
 task_id TEXT NOT NULL REFERENCES mrai_tasks(task_id), event_type TEXT NOT NULL,
 from_version INTEGER, to_version INTEGER NOT NULL, evidence_json TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mrai_audit_task_time ON mrai_audit_events(task_id,created_at);
CREATE TABLE IF NOT EXISTS mrai_consent_evidence (
 consent_id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id),
 task_id TEXT NOT NULL REFERENCES mrai_tasks(task_id), action TEXT NOT NULL, target TEXT NOT NULL,
 payload_hash TEXT NOT NULL, purpose TEXT NOT NULL, confirmation_source TEXT NOT NULL,
 granted_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS mrai_consent_lookup ON mrai_consent_evidence(actor_id,task_id,action,target,payload_hash,expires_at);
CREATE TABLE IF NOT EXISTS mrai_action_approvals (
 approval_id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id),
 task_id TEXT NOT NULL REFERENCES mrai_tasks(task_id), action TEXT NOT NULL, target TEXT NOT NULL,
 payload_hash TEXT NOT NULL, state_version INTEGER NOT NULL, expires_at INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('PENDING','CONSUMED','EXPIRED','REVOKED')),
 created_at INTEGER NOT NULL, consumed_at INTEGER
);
CREATE INDEX IF NOT EXISTS mrai_approval_pending ON mrai_action_approvals(actor_id,task_id,status,expires_at);
