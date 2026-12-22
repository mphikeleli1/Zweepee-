-- Explicit customer provider selection and provider acceptance for Trades jobs.
-- A selected provider is not contacted by this migration; the application records
-- the selection only after customer confirmation and the provider responds later.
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
  provider_actor_id TEXT NOT NULL,
  details_json TEXT NOT NULL,
  recorded_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_core_trades_job_lifecycle_events_job
  ON core_trades_job_lifecycle_events(job_id, recorded_at ASC);

CREATE INDEX IF NOT EXISTS idx_core_trades_jobs_provider_inbox
  ON core_trades_jobs(provider_actor_id, provider_response_status, updated_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_core_trades_job_lifecycle_events_no_update
BEFORE UPDATE ON core_trades_job_lifecycle_events
BEGIN
  SELECT RAISE(ABORT, 'Trades job lifecycle events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_core_trades_job_lifecycle_events_no_delete
BEFORE DELETE ON core_trades_job_lifecycle_events
BEGIN
  SELECT RAISE(ABORT, 'Trades job lifecycle events are append-only');
END;
