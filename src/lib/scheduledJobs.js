const SUMMARY_KEYS = new Set([
  'success', 'status', 'provider', 'feeds', 'sites', 'boards',
  'fetched', 'parsed', 'staged', 'stored', 'skipped', 'promoted',
  'rejected', 'duplicates', 'expired', 'documents', 'annexures',
  'vacancies', 'attempted', 'processed', 'total'
]);

function safeScheduledResultSummary(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 2) return null;
  const summary = {};
  for (const [key, item] of Object.entries(value)) {
    if (SUMMARY_KEYS.has(key) && (typeof item === 'number' || typeof item === 'boolean' || typeof item === 'string')) {
      summary[key] = typeof item === 'string' ? item.slice(0, 100) : item;
    } else if (key === 'errors' && Array.isArray(item)) {
      summary.errorCount = item.length;
    } else if (depth < 2 && item && typeof item === 'object' && !Array.isArray(item)) {
      const nested = safeScheduledResultSummary(item, depth + 1);
      if (nested) summary[key] = nested;
    }
  }
  return Object.keys(summary).length ? summary : null;
}

/**
 * Execute one scheduled unit with a durable single-run claim.
 * The unique run key prevents duplicate cron deliveries from repeating side
 * effects. If D1 cannot establish the claim, the task fails closed.
 */
export async function runScheduledTask({ db, runId, taskName, scheduledAt, work }) {
  const runKey = `${runId}:${taskName}`;
  const startedAt = Date.now();
  if (!db?.prepare) {
    console.error(`[scheduled:${taskName}] D1 unavailable; task not run.`);
    return { success: false, error: 'DURABLE_CLAIM_UNAVAILABLE' };
  }
  {
    try {
      const claim = await db.prepare(`INSERT OR IGNORE INTO scheduled_job_runs
        (run_key, task_name, scheduled_at, status, started_at)
        VALUES (?, ?, ?, 'RUNNING', ?)`)
        .bind(runKey, taskName, scheduledAt, startedAt).run();
      if (Number(claim?.meta?.changes) !== 1) {
        return { success: true, skipped: true, reason: 'ALREADY_CLAIMED' };
      }
    } catch (error) {
      console.error(`[scheduled:${taskName}] durable claim unavailable; task not run:`, error?.message || 'unknown');
      return { success: false, error: 'DURABLE_CLAIM_UNAVAILABLE' };
    }
  }
  try {
    const result = await work();
    if (db) {
      try {
        const summary = safeScheduledResultSummary(result);
        await db.prepare(`UPDATE scheduled_job_runs
          SET status='SUCCEEDED', finished_at=?, error_code=NULL, error_message=NULL, result_summary_json=?
          WHERE run_key=? AND status='RUNNING'`).bind(Date.now(), summary ? JSON.stringify(summary) : null, runKey).run();
      } catch (error) {
        console.error(`[scheduled:${taskName}] success status could not be persisted:`, error?.message || 'unknown');
      }
    }
    return { success: true, result };
  } catch (error) {
    const message = String(error?.message || 'Unknown scheduled task failure').slice(0, 1000);
    if (db) {
      try {
        const summary = safeScheduledResultSummary(error?.resultSummary);
        await db.prepare(`UPDATE scheduled_job_runs
          SET status='FAILED', finished_at=?, error_code=?, error_message=?, result_summary_json=?
          WHERE run_key=? AND status='RUNNING'`).bind(Date.now(), String(error?.code || 'TASK_FAILED').slice(0, 100), message, summary ? JSON.stringify(summary) : null, runKey).run();
      } catch (persistError) {
        console.error(`[scheduled:${taskName}] failure status could not be persisted:`, persistError?.message || 'unknown');
      }
    }
    console.error(`[scheduled:${taskName}] failed:`, message);
    return { success: false, error: message };
  }
}
