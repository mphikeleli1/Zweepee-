/**
 * Read-only calendar projection for project work-item due dates.
 *
 * These are delivery commitments, not booked meetings or calendar invitations.
 * The caller supplies a display timezone; persisted dueAt remains an absolute
 * epoch-millisecond timestamp.
 */
const OPEN = new Set(['NOT_STARTED', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW']);
const PRIORITY_RANK = Object.freeze({ URGENT: 0, HIGH: 1, NORMAL: 2, LOW: 3 });

function validTime(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function localDateKey(timestamp, formatter) {
  const parts = formatter.formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + '-' + values.month + '-' + values.day;
}

export function buildProjectScheduleCalendar(project, {
  now,
  timeZone = 'UTC',
  windowStartAt = 0,
  windowEndAt = Number.MAX_SAFE_INTEGER
} = {}) {
  if (!project || project.schemaVersion !== 1 || !Array.isArray(project.workItems) ||
      !validTime(now) || !validTime(windowStartAt) || !validTime(windowEndAt) ||
      windowEndAt < windowStartAt || typeof timeZone !== 'string' || timeZone.length > 100) {
    return { ok: false, code: 'PROJECT_SCHEDULE_CALENDAR_INPUT_INVALID' };
  }

  let formatter;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
    });
  } catch (_) {
    return { ok: false, code: 'PROJECT_SCHEDULE_TIME_ZONE_INVALID' };
  }

  const entries = project.workItems
    .filter((item) => OPEN.has(item.status) && validTime(item.dueAt) &&
      item.dueAt >= windowStartAt && item.dueAt <= windowEndAt)
    .map((item) => ({
      entryId: 'work-due:' + item.workItemId,
      workItemId: item.workItemId,
      title: item.title,
      kind: 'WORK_ITEM_DUE',
      dateKey: localDateKey(item.dueAt, formatter),
      dueAt: item.dueAt,
      status: item.status,
      priority: item.priority || 'NORMAL',
      ownerActorId: item.ownerActorId || null,
      overdue: item.dueAt < now
    }))
    .sort((a, b) => a.dueAt - b.dueAt ||
      (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2) ||
      a.title.localeCompare(b.title));

  return {
    ok: true,
    projectId: project.projectId,
    projectVersion: project.version,
    generatedAt: now,
    timeZone,
    summary: {
      scheduledDueDates: entries.length,
      overdue: entries.filter((entry) => entry.overdue).length,
      unscheduledOpenWork: project.workItems.filter((item) =>
        OPEN.has(item.status) && !validTime(item.dueAt)).length
    },
    entries
  };
}
