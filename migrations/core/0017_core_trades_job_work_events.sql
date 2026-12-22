-- Job-specific delivery milestones only. Day-to-day practice operations remain in Professional Work OS.
CREATE TABLE IF NOT EXISTS core_trades_job_work_events (
  event_id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES core_trades_jobs(job_id),
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('CUSTOMER','PROVIDER','SYSTEM')),
  event_type TEXT NOT NULL CHECK (event_type IN (
    'WORK_STARTED','PROGRESS_RECORDED','EVIDENCE_ATTACHED',
    'COMPLETION_SUBMITTED','COMPLETION_ACCEPTED','COMPLETION_CHANGES_REQUESTED','JOB_DISPUTED'
  )),
  details_json TEXT NOT NULL,
  recorded_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_core_trades_job_work_events_job
  ON core_trades_job_work_events(job_id,recorded_at ASC);
CREATE INDEX IF NOT EXISTS idx_core_trades_job_work_events_actor
  ON core_trades_job_work_events(actor_id,recorded_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_core_trades_job_work_events_no_update
BEFORE UPDATE ON core_trades_job_work_events
BEGIN
  SELECT RAISE(ABORT, 'Trades job work events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_core_trades_job_work_events_no_delete
BEFORE DELETE ON core_trades_job_work_events
BEGIN
  SELECT RAISE(ABORT, 'Trades job work events are append-only');
END;
