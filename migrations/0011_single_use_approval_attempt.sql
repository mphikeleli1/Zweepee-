ALTER TABLE mrai_action_approvals ADD COLUMN consumed_attempt_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS mrai_approval_consumed_attempt
 ON mrai_action_approvals(consumed_attempt_id) WHERE consumed_attempt_id IS NOT NULL;
