CREATE TABLE IF NOT EXISTS mrai_action_plans (
 plan_id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id),
 task_id TEXT NOT NULL REFERENCES mrai_tasks(task_id), action TEXT NOT NULL, target TEXT NOT NULL,
 payload_json TEXT NOT NULL, payload_hash TEXT NOT NULL, state_version INTEGER NOT NULL,
 provider_key TEXT NOT NULL, created_at INTEGER NOT NULL,
 UNIQUE(actor_id,task_id,action,target,payload_hash,state_version)
);
CREATE TABLE IF NOT EXISTS mrai_execution_attempts (
 attempt_id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id),
 task_id TEXT NOT NULL REFERENCES mrai_tasks(task_id), plan_id TEXT NOT NULL REFERENCES mrai_action_plans(plan_id),
 idempotency_key TEXT NOT NULL UNIQUE, provider_key TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('STARTED','UNCERTAIN','RECONCILING','SUCCEEDED','FAILED')),
 started_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, provider_reference TEXT, failure_code TEXT
);
CREATE INDEX IF NOT EXISTS mrai_execution_recovery ON mrai_execution_attempts(status,updated_at);
CREATE TABLE IF NOT EXISTS mrai_execution_receipts (
 receipt_id TEXT PRIMARY KEY, attempt_id TEXT NOT NULL UNIQUE REFERENCES mrai_execution_attempts(attempt_id),
 actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id), task_id TEXT NOT NULL REFERENCES mrai_tasks(task_id),
 provider_key TEXT NOT NULL, provider_reference TEXT NOT NULL, receipt_json TEXT NOT NULL,
 verified_at INTEGER NOT NULL
);
