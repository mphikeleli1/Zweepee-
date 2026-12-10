-- Durable audit trail for each scheduled task. A failed task is visible and does not
-- prevent independent tasks in the same cron invocation from running.
CREATE TABLE IF NOT EXISTS scheduled_job_runs (
  run_key TEXT PRIMARY KEY,
  task_name TEXT NOT NULL,
  scheduled_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('RUNNING', 'SUCCEEDED', 'FAILED')),
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  error_code TEXT,
  error_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_scheduled_job_runs_task_time
  ON scheduled_job_runs(task_name, scheduled_at DESC);
