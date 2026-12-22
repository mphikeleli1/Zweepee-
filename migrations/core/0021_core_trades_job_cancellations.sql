-- Explicit cancellation before work starts. A job in progress or completed
-- cannot be silently cancelled; those cases require the existing review/dispute path.
CREATE TABLE IF NOT EXISTS core_trades_job_cancellations (
  event_id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL UNIQUE REFERENCES core_trades_jobs(job_id),
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('CUSTOMER','PROVIDER')),
  from_status TEXT NOT NULL CHECK (from_status IN (
    'REQUESTED','PROVIDER_ACCEPTED','QUOTE_SUBMITTED','QUOTE_ACCEPTED','BOOKED'
  )),
  reason TEXT,
  appointment_id TEXT,
  recorded_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_core_trades_job_cancellations_actor
  ON core_trades_job_cancellations(actor_id,recorded_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_core_trades_job_cancellations_no_update
BEFORE UPDATE ON core_trades_job_cancellations
BEGIN
  SELECT RAISE(ABORT, 'Trades job cancellations are append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_core_trades_job_cancellations_no_delete
BEFORE DELETE ON core_trades_job_cancellations
BEGIN
  SELECT RAISE(ABORT, 'Trades job cancellations are append-only');
END;
