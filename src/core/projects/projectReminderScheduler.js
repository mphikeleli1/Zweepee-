/**
 * Bounded, resumable scheduled reconciliation of active project reminders.
 * This only writes reminder intents to D1; it never sends messages.
 */
const validTime = (value) => Number.isSafeInteger(value) && value >= 0;
const validId = (value) => typeof value === 'string' && /^[A-Za-z0-9:_-]{1,128}$/.test(value);

export async function runProjectReminderReconciliationPage({
  db, service, systemActorId, now, pageSize = 50
} = {}) {
  if (!db?.prepare || typeof db.batch !== 'function' ||
      !service || typeof service.reconcileProjectReminders !== 'function' ||
      !validId(systemActorId) || !validTime(now) ||
      !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return { ok: false, code: 'PROJECT_REMINDER_SCHEDULER_INPUT_INVALID' };
  }

  let cursor;
  let page;
  try {
    cursor = await db.prepare(`SELECT last_project_id
      FROM core_v2_project_reminder_reconcile_cursor
      WHERE cursor_name=? LIMIT 1`).bind('ACTIVE_PROJECTS').first();
    if (!cursor) return { ok: false, code: 'PROJECT_REMINDER_CURSOR_NOT_INITIALISED' };
    page = await db.prepare(`SELECT project_id
      FROM core_v2_projects
      WHERE status='ACTIVE' AND (? IS NULL OR project_id > ?)
      ORDER BY project_id ASC LIMIT ?`)
      .bind(cursor.last_project_id ?? null, cursor.last_project_id ?? null, pageSize).all();
  } catch (_) {
    return { ok: false, code: 'PROJECT_REMINDER_SCHEDULER_READ_UNAVAILABLE', retrySafe: true };
  }

  const ids = (Array.isArray(page?.results) ? page.results : [])
    .map((row) => row?.project_id).filter((id) => validId(id));
  if (ids.length === 0) {
    try {
      const reset = await db.prepare(`UPDATE core_v2_project_reminder_reconcile_cursor
        SET last_project_id=NULL, updated_at=?
        WHERE cursor_name='ACTIVE_PROJECTS' AND last_project_id IS ?`)
        .bind(now, cursor.last_project_id ?? null).run();
      return Number(reset?.meta?.changes || 0) === 1
        ? { ok: true, processed: 0, planned: 0, cycleComplete: true }
        : { ok: false, code: 'PROJECT_REMINDER_CURSOR_CONFLICT', retrySafe: true };
    } catch (_) {
      return { ok: false, code: 'PROJECT_REMINDER_CURSOR_UPDATE_UNAVAILABLE', retrySafe: true };
    }
  }

  let planned = 0;
  let processed = 0;
  for (const projectId of ids) {
    let result;
    try {
      result = await service.reconcileProjectReminders({
        actorId: systemActorId, projectId
      });
    } catch (_) {
      return { ok: false, code: 'PROJECT_REMINDER_RECONCILIATION_FAILED',
        processed, failedProjectId: projectId, retrySafe: true };
    }
    if (result?.ok !== true) {
      return { ok: false, code: result?.code || 'PROJECT_REMINDER_RECONCILIATION_FAILED',
        processed, failedProjectId: projectId, retrySafe: true };
    }
    planned += Number.isSafeInteger(result.planned) ? result.planned : 0;
    processed += 1;
  }

  const lastProjectId = ids[ids.length - 1];
  try {
    const advanced = await db.prepare(`UPDATE core_v2_project_reminder_reconcile_cursor
      SET last_project_id=?, updated_at=?
      WHERE cursor_name='ACTIVE_PROJECTS' AND last_project_id IS ?`)
      .bind(lastProjectId, now, cursor.last_project_id ?? null).run();
    if (Number(advanced?.meta?.changes || 0) !== 1) {
      return { ok: false, code: 'PROJECT_REMINDER_CURSOR_CONFLICT',
        processed: ids.length, planned, retrySafe: true };
    }
    return {
      ok: true, processed: ids.length, planned,
      cycleComplete: ids.length < pageSize,
      lastProjectId
    };
  } catch (_) {
    return { ok: false, code: 'PROJECT_REMINDER_CURSOR_UPDATE_UNAVAILABLE',
      processed: ids.length, planned, retrySafe: true };
  }
}
