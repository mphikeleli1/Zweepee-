-- Persist bounded approval expiry for universal external executions.
-- Existing PREPARED rows receive a ten-minute window from creation.
ALTER TABLE mrai_executions ADD COLUMN expires_at TEXT;

UPDATE mrai_executions
SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+10 minutes')
WHERE expires_at IS NULL
  AND state = 'PREPARED';

-- Non-pending historical rows do not need an approval window.
CREATE INDEX IF NOT EXISTS idx_mrai_executions_expiry
  ON mrai_executions(state, expires_at);
