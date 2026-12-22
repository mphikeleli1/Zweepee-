-- Durable provider quotes for the Trades lifecycle.
-- Provider selection and the append-only lifecycle event ledger are created by
-- 0015_core_trades_provider_selection.sql immediately before this file.
CREATE TABLE IF NOT EXISTS core_trades_job_quotes (
  quote_id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES core_trades_jobs(job_id),
  provider_actor_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SUBMITTED','ACCEPTED','DECLINED')),
  quote_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_core_trades_job_quotes_one_pending
  ON core_trades_job_quotes(job_id) WHERE status='SUBMITTED';

CREATE INDEX IF NOT EXISTS idx_core_trades_job_quotes_provider
  ON core_trades_job_quotes(provider_actor_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_core_trades_job_quotes_job
  ON core_trades_job_quotes(job_id, status);
