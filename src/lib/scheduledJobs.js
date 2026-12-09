/**
 * Execute one scheduled unit with a durable single-run claim.
 * The unique run key prevents duplicate cron deliveries from repeating side
 * effects. Failed work is recorded; the next cron invocation gets a new key.
 */
export async function runScheduledTask({ db, runId, taskName, scheduledAt, work }) {
  const runKey = `${runId}:${taskName}`;
  const startedAt = Date.now();
  if (db) {
    const claim = await db.prepare(`INSERT OR IGNORE INTO scheduled_job_runs
      (run_key, task_name, scheduled_at, status, started_at)
      VALUES (?, ?, ?, 'RUNNING', ?)`)
      .bind(runKey, taskName, scheduledAt, startedAt).run();
    if (Number(claim?.meta?.changes) !== 1) {
      return { success: true, skipped: true, reason: 'ALREADY_CLAIMED' };
    }
  }
  try {
    const result = await work();
    if (db) {
      await db.prepare(`UPDATE scheduled_job_runs
        SET status='SUCCEEDED', finished_at=?, error_code=NULL, error_message=NULL
        WHERE run_key=? AND status='RUNNING'`).bind(Date.now(), runKey).run();
    }
    return { success: true, result };
  } catch (error) {
    const message = String(error?.message || 'Unknown scheduled task failure').slice(0, 1000);
    if (db) {
      await db.prepare(`UPDATE scheduled_job_runs
        SET status='FAILED', finished_at=?, error_code=?, error_message=?
        WHERE run_key=? AND status='RUNNING'`).bind(Date.now(), String(error?.code || 'TASK_FAILED').slice(0, 100), message, runKey).run();
    }
    console.error(`[scheduled:${taskName}] failed:`, message);
    return { success: false, error: message };
  }
}
