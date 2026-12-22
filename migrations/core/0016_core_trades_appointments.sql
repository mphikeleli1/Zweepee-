-- Mutual appointment confirmation for a quote-accepted Trades job.
-- This records an internal booking only; it does not contact either party or a calendar provider.

CREATE TABLE IF NOT EXISTS core_trades_job_appointments (
  appointment_id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES core_trades_jobs(job_id),
  provider_actor_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PROPOSED','CONFIRMED','DECLINED')),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  starts_at_ms INTEGER NOT NULL,
  ends_at_ms INTEGER NOT NULL,
  location TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (ends_at_ms > starts_at_ms)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_core_trades_appointments_one_proposal
  ON core_trades_job_appointments(job_id) WHERE status='PROPOSED';

CREATE TRIGGER IF NOT EXISTS trg_core_trades_appointments_no_provider_overlap
BEFORE INSERT ON core_trades_job_appointments
WHEN NEW.status IN ('PROPOSED','CONFIRMED')
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM core_trades_job_appointments existing
    WHERE existing.provider_actor_id=NEW.provider_actor_id
      AND existing.status IN ('PROPOSED','CONFIRMED')
      AND existing.starts_at_ms < NEW.ends_at_ms
      AND existing.ends_at_ms > NEW.starts_at_ms
  ) THEN RAISE(ABORT, 'Trades provider appointment time overlap') END;
END;

CREATE INDEX IF NOT EXISTS idx_core_trades_appointments_provider_time
  ON core_trades_job_appointments(provider_actor_id,status,starts_at_ms,ends_at_ms);

CREATE INDEX IF NOT EXISTS idx_core_trades_appointments_job
  ON core_trades_job_appointments(job_id,created_at DESC);

CREATE TABLE IF NOT EXISTS core_trades_job_appointment_events (
  event_id TEXT PRIMARY KEY,
  appointment_id TEXT NOT NULL REFERENCES core_trades_job_appointments(appointment_id),
  job_id TEXT NOT NULL REFERENCES core_trades_jobs(job_id),
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('CUSTOMER','PROVIDER','SYSTEM')),
  event_type TEXT NOT NULL CHECK (event_type IN (
    'APPOINTMENT_PROPOSED','APPOINTMENT_CONFIRMED','APPOINTMENT_DECLINED'
  )),
  details_json TEXT NOT NULL,
  recorded_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_core_trades_appointment_events_job
  ON core_trades_job_appointment_events(job_id,recorded_at ASC);

CREATE TRIGGER IF NOT EXISTS trg_core_trades_appointment_events_no_update
BEFORE UPDATE ON core_trades_job_appointment_events
BEGIN
  SELECT RAISE(ABORT, 'Trades appointment events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_core_trades_appointment_events_no_delete
BEFORE DELETE ON core_trades_job_appointment_events
BEGIN
  SELECT RAISE(ABORT, 'Trades appointment events are append-only');
END;
