ALTER TABLE mrai_action_plans ADD COLUMN identity_id TEXT REFERENCES mrai_channel_identities(identity_id);
ALTER TABLE mrai_action_approvals ADD COLUMN identity_id TEXT REFERENCES mrai_channel_identities(identity_id);

CREATE INDEX IF NOT EXISTS mrai_action_plans_identity_task
  ON mrai_action_plans(identity_id,actor_id,task_id);

CREATE INDEX IF NOT EXISTS mrai_action_approvals_identity_pending
  ON mrai_action_approvals(identity_id,actor_id,task_id,status,expires_at);
