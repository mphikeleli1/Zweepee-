-- Dedicated, hashed bearer-token records for professional client intake.
-- Apply to the Worker-owned D1 database; the public intake route is served by the Worker.
-- Tokens are never stored in plaintext; payloads and uploaded documents do not belong here.
CREATE TABLE IF NOT EXISTS mrai_professional_client_intake_tokens (
  token_hash TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  work_task_id TEXT NOT NULL,
  client_ref TEXT NOT NULL,
  engagement_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  max_submissions INTEGER NOT NULL DEFAULT 1 CHECK (max_submissions BETWEEN 1 AND 10),
  submission_count INTEGER NOT NULL DEFAULT 0 CHECK (submission_count BETWEEN 0 AND 10),
  revoked_at INTEGER,
  created_at INTEGER NOT NULL,
  CHECK (length(actor_id) BETWEEN 1 AND 160),
  CHECK (length(work_task_id) BETWEEN 1 AND 180),
  CHECK (length(client_ref) BETWEEN 1 AND 180),
  CHECK (length(engagement_id) BETWEEN 1 AND 180)
);
CREATE INDEX IF NOT EXISTS idx_mrai_professional_intake_token_expiry
  ON mrai_professional_client_intake_tokens(expires_at);
CREATE INDEX IF NOT EXISTS idx_mrai_professional_intake_owner
  ON mrai_professional_client_intake_tokens(actor_id, work_task_id, created_at);
