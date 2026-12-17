-- Expiring, token-owned leases for crash-safe universal execution reconciliation.
ALTER TABLE mrai_executions ADD COLUMN recovery_token TEXT;
ALTER TABLE mrai_executions ADD COLUMN recovery_lease_until TEXT;
CREATE INDEX IF NOT EXISTS idx_mrai_executions_recovery_lease
  ON mrai_executions(state, recovery_lease_until);
