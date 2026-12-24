CREATE TABLE IF NOT EXISTS mrai_action_approval_challenges (
 token_hash TEXT PRIMARY KEY,
 actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id),
 identity_id TEXT NOT NULL REFERENCES mrai_channel_identities(identity_id),
 task_id TEXT NOT NULL REFERENCES mrai_tasks(task_id),
 plan_id TEXT NOT NULL REFERENCES mrai_action_plans(plan_id),
 action TEXT NOT NULL,
 target TEXT NOT NULL,
 payload_hash TEXT NOT NULL,
 state_version INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL,
 consumed_at INTEGER
);
CREATE INDEX IF NOT EXISTS mrai_action_approval_challenge_expiry
 ON mrai_action_approval_challenges(expires_at,consumed_at);
