-- Durable, encrypted tombstones for account erasure.
-- This table deliberately survives personal-account cleanup so the job can
-- finish its notification/reconciliation lifecycle after user-owned records
-- and Core inbound/execution records have been removed.
CREATE TABLE IF NOT EXISTS privacy_account_erasure_jobs (
  job_id TEXT PRIMARY KEY,
  actor_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'PENDING', 'PROCESSING', 'NOTIFICATION_PENDING', 'REVIEW_REQUIRED'
  )),
  version INTEGER NOT NULL CHECK (version >= 1),
  lease_expires_at INTEGER,
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (length(job_id) BETWEEN 1 AND 128),
  CHECK (length(actor_hash) = 64)
);

CREATE INDEX IF NOT EXISTS idx_privacy_erasure_jobs_pending
  ON privacy_account_erasure_jobs(status, lease_expires_at, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_privacy_erasure_jobs_one_active_actor
  ON privacy_account_erasure_jobs(actor_hash)
  WHERE status IN ('PENDING', 'PROCESSING', 'NOTIFICATION_PENDING', 'REVIEW_REQUIRED');
