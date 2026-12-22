-- Customer cancellation of an already-confirmed Trades appointment.
-- The original appointment remains auditable; cancelled slots no longer block provider availability.

ALTER TABLE core_trades_job_appointments ADD COLUMN cancelled_at INTEGER;
ALTER TABLE core_trades_job_appointments ADD COLUMN cancelled_by TEXT;
ALTER TABLE core_trades_job_appointments ADD COLUMN cancellation_reason TEXT;

-- Replace the original overlap trigger so cancelled confirmed slots can be reused.
DROP TRIGGER IF EXISTS trg_core_trades_appointments_no_provider_overlap;

CREATE TRIGGER IF NOT EXISTS trg_core_trades_appointments_no_provider_overlap
BEFORE INSERT ON core_trades_job_appointments
WHEN NEW.status IN ('PROPOSED','CONFIRMED')
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM core_trades_job_appointments existing
    WHERE existing.provider_actor_id=NEW.provider_actor_id
      AND existing.status IN ('PROPOSED','CONFIRMED')
      AND existing.cancelled_at IS NULL
      AND existing.starts_at_ms < NEW.ends_at_ms
      AND existing.ends_at_ms > NEW.starts_at_ms
  ) THEN RAISE(ABORT, 'Trades provider appointment time overlap') END;
END;

CREATE INDEX IF NOT EXISTS idx_core_trades_appointments_active_provider_time
  ON core_trades_job_appointments(provider_actor_id,status,cancelled_at,starts_at_ms,ends_at_ms);

CREATE TABLE IF NOT EXISTS core_trades_job_appointment_cancellations (
  event_id TEXT PRIMARY KEY,
  appointment_id TEXT NOT NULL UNIQUE REFERENCES core_trades_job_appointments(appointment_id),
  job_id TEXT NOT NULL REFERENCES core_trades_jobs(job_id),
  actor_id TEXT NOT NULL,
  reason TEXT,
  recorded_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_core_trades_appointment_cancellations_job
  ON core_trades_job_appointment_cancellations(job_id,recorded_at ASC);

CREATE TRIGGER IF NOT EXISTS trg_core_trades_appointment_cancellations_no_update
BEFORE UPDATE ON core_trades_job_appointment_cancellations
BEGIN
  SELECT RAISE(ABORT, 'Trades appointment cancellation events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_core_trades_appointment_cancellations_no_delete
BEFORE DELETE ON core_trades_job_appointment_cancellations
BEGIN
  SELECT RAISE(ABORT, 'Trades appointment cancellation events are append-only');
END;
