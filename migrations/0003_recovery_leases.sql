ALTER TABLE mrai_execution_attempts ADD COLUMN recovery_lease_token TEXT;
ALTER TABLE mrai_execution_attempts ADD COLUMN recovery_lease_expires_at INTEGER;
ALTER TABLE mrai_execution_attempts ADD COLUMN recovery_attempt_count INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS mrai_execution_recovery_lease
 ON mrai_execution_attempts(status,recovery_lease_expires_at,updated_at);
