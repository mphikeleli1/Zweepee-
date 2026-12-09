/**
 * Run one cron task with durable status recording.
 * The caller deliberately supplies idempotent task work; failures are recorded
 * and isolated so unrelated tasks continue. No automatic replay of side effects.
 */
export async function runScheduledTask({ db, runId, taskName, scheduledAt, work }) {
  const runKey = `${runId}:${taskName}`;
  const startedAt = Date.now();
  if (db) {
    await db.prepare(`INSERT INTO scheduled_job_runs
      (run_key, task_name, scheduled_at, status, started_at)
      VALUES (?, ?, ?, 'RUNNING', ?)
      ON CONFLICT(run_key) DO UPDATE SET
        status='RUNNING', started_at=excluded.started_at,
        finished_at=NULL, error_code=NULL, error_message=NULL`)
      .bind(runKey, taskName, scheduledAt, startedAt).run();
  }
  try {
    const result = await work();
    if (db) {
      await db.prepare(`UPDATE scheduled_job_runs
        SET status='SUCCEEDED', finished_at=?, error_code=NULL, error_message=NULL
        WHERE run_key=?`).bind(Date.now(), runKey).run();
    }
    return { success: true, result };
  } catch (error) {
    const message = String(error?.message || 'Unknown scheduled task failure').slice(0, 1000);
    if (db) {
      await db.prepare(`UPDATE scheduled_job_runs
        SET status='FAILED', finished_at=?, error_code=?, error_message=?
        WHERE run_key=?`).bind(Date.now(), String(error?.code || 'TASK_FAILED').slice(0, 100), message, runKey).run();
    }
    console.error(`[scheduled:${taskName}] failed:`, message);
    return { success: false, error: message };
  }
}
