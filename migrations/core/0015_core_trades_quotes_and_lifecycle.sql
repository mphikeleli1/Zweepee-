-- Complete the durable Trades provider response lifecycle and quote approval.
-- This migration is source-only until separately authorised and applied.

ALTER TABLE core_trades_jobs
  ADD COLUMN provider_response_status TEXT NOT NULL DEFAULT 'NOT_SENT'
  CHECK (provider_response_status IN ('NOT_SENT','AWAITING_RESPONSE','ACCEPTED','DECLINED'));

CREATE TABLE IF NOT EXISTS core_trades_job_lifecycle_events (
  event_id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES core_trades_jobs(job_id),
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('CUSTOMER','PROVIDER','SYSTEM')),
  event_type TEXT NOT NULL CHECK (event_type IN (
    'PROVIDER_SELECTED','PROVIDER_ACCEPTED','PROVIDER_DECLINED',
    'QUOTE_SUBMITTED','QUOTE_ACCEPTED','QUOTE_DECLINED'
  )),
  provider_actor_id TEXT,
  details_json TEXT NOT NULL,
  recorded_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_core_trades_lifecycle_events_job
  ON core_trades_job_lifecycle_events(job_id, recorded_at ASC);

CREATE TRIGGER IF NOT EXISTS trg_core_trades_lifecycle_events_no_update
BEFORE UPDATE ON core_trades_job_lifecycle_events
BEGIN
  SELECT RAISE(ABORT, 'Trades lifecycle events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_core_trades_lifecycle_events_no_delete
BEFORE DELETE ON core_trades_job_lifecycle_events
BEGIN
  SELECT RAISE(ABORT, 'Trades lifecycle events are append-only');
END;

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
