-- Durable customer-owned Trades job requests.
-- This records the request only; it does not contact a provider or create a booking.
CREATE TABLE IF NOT EXISTS core_trades_jobs (
  job_id TEXT PRIMARY KEY,
  customer_actor_id TEXT NOT NULL,
  provider_actor_id TEXT,
  status TEXT NOT NULL CHECK (status IN (
    'REQUESTED','PROVIDER_ACCEPTED','QUOTE_SUBMITTED','QUOTE_ACCEPTED',
    'BOOKED','IN_PROGRESS','COMPLETION_SUBMITTED','COMPLETED','CANCELLED','DISPUTED'
  )),
  request_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_core_trades_jobs_customer
  ON core_trades_jobs(customer_actor_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_core_trades_jobs_provider
  ON core_trades_jobs(provider_actor_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS core_trades_job_events (
  event_id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES core_trades_jobs(job_id),
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('CUSTOMER','PROVIDER','SYSTEM')),
  event_type TEXT NOT NULL CHECK (event_type IN ('REQUEST_PREPARED')),
  from_status TEXT,
  to_status TEXT NOT NULL,
  details_json TEXT NOT NULL,
  recorded_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_core_trades_job_events_job
  ON core_trades_job_events(job_id, recorded_at ASC);

CREATE TRIGGER IF NOT EXISTS trg_core_trades_job_events_no_update
BEFORE UPDATE ON core_trades_job_events
BEGIN
  SELECT RAISE(ABORT, 'Trades job events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_core_trades_job_events_no_delete
BEFORE DELETE ON core_trades_job_events
BEGIN
  SELECT RAISE(ABORT, 'Trades job events are append-only');
END;
