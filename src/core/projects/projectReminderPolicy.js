/**
 * Pure planner for consented project work-item reminders.
 *
 * The planner creates no messages and performs no delivery. Only an explicitly
 * enabled actor preference receives ordinary reminders only for their own assigned
 * work; separate escalation consent permits overdue summaries for other work. All times are absolute epoch milliseconds.
 */
const OPEN = new Set(['NOT_STARTED', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW']);
const MAX_LEAD_TIMES = 5;
const ESCALATION_DELAY_MS = 24 * 60 * 60 * 1000;
const MAX_LEAD_TIME_MS = 30 * 24 * 60 * 60 * 1000;

const validTime = (value) => Number.isSafeInteger(value) && value >= 0;
const validId = (value) => typeof value === 'string' && /^[A-Za-z0-9:_-]{1,128}$/.test(value);

export function validateProjectReminderPreference(preference = {}) {
  if (!preference || typeof preference !== 'object' || Array.isArray(preference) ||
      typeof preference.enabled !== 'boolean' ||
      (preference.receiveEscalations !== undefined && typeof preference.receiveEscalations !== 'boolean') ||
      preference.channel !== 'WHATSAPP' ||
      typeof preference.timeZone !== 'string' || preference.timeZone.length > 100 ||
      !Array.isArray(preference.leadTimesMs) || preference.leadTimesMs.length > MAX_LEAD_TIMES ||
      preference.leadTimesMs.some((value) => !Number.isSafeInteger(value) ||
        value < 0 || value > MAX_LEAD_TIME_MS) ||
      new Set(preference.leadTimesMs).size !== preference.leadTimesMs.length ||
      (preference.enabled && !validTime(preference.consentedAt))) {
    return { ok: false, code: 'PROJECT_REMINDER_PREFERENCE_INVALID' };
  }
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: preference.timeZone });
  } catch (_) {
    return { ok: false, code: 'PROJECT_REMINDER_TIME_ZONE_INVALID' };
  }
  return { ok: true };
}

export function planProjectWorkReminders(project, {
  preferences = [],
  now
} = {}) {
  if (!project || project.schemaVersion !== 1 || !Array.isArray(project.workItems) ||
      !Array.isArray(preferences) || !validTime(now)) {
    return { ok: false, code: 'PROJECT_REMINDER_PLAN_INPUT_INVALID' };
  }

  const plans = [];
  if (project.status !== 'ACTIVE') {
    return { ok: true, projectId: project.projectId, projectVersion: project.version, plans };
  }
  for (const preference of preferences) {
    const valid = validateProjectReminderPreference(preference);
    if (!valid.ok) return valid;
    if (!preference.enabled) continue;
    if (!validId(preference.actorId) || !validId(preference.projectId) ||
        preference.projectId !== project.projectId) {
      return { ok: false, code: 'PROJECT_REMINDER_PREFERENCE_SCOPE_INVALID' };
    }

    for (const item of project.workItems) {
      if (!OPEN.has(item.status) || !validId(item.workItemId) || !validTime(item.dueAt)) continue;

      if (item.ownerActorId === preference.actorId && item.dueAt >= now) {
        for (const leadTimeMs of preference.leadTimesMs) {
          const scheduledAt = item.dueAt - leadTimeMs;
          const reminderKind = leadTimeMs === 0 ? 'AT_DUE' : 'LEAD_TIME';
          const dedupeKey = [project.projectId, item.workItemId, preference.actorId,
            item.dueAt, leadTimeMs].join('|');
          plans.push({
            dedupeKey, projectId: project.projectId, workspaceId: project.workspaceId,
            workItemId: item.workItemId, recipientActorId: preference.actorId,
            reminderKind, dueAt: item.dueAt, scheduledAt, timeZone: preference.timeZone
          });
        }
      }

      // Escalations go only to actors who separately opted in and have an
      // explicit project.read grant at configuration time. Never infer recipients
      // from job titles, organisation roles or reporting lines.
      if (preference.receiveEscalations === true && item.ownerActorId &&
          item.ownerActorId !== preference.actorId) {
        const scheduledAt = item.dueAt + ESCALATION_DELAY_MS;
        if (scheduledAt <= now) {
          plans.push({
            dedupeKey: [project.projectId, item.workItemId, preference.actorId,
              item.dueAt, 'ESCALATION', ESCALATION_DELAY_MS].join('|'),
            projectId: project.projectId, workspaceId: project.workspaceId,
            workItemId: item.workItemId, recipientActorId: preference.actorId,
            reminderKind: 'ESCALATION', dueAt: item.dueAt,
            scheduledAt, timeZone: preference.timeZone
          });
        }
      }
    }
  }

  plans.sort((a, b) => a.scheduledAt - b.scheduledAt ||
    a.dedupeKey.localeCompare(b.dedupeKey));
  return { ok: true, projectId: project.projectId, projectVersion: project.version, plans };
}


/**
 * Last-moment deterministic check before a delivery adapter sends anything.
 * The caller must separately re-check current project.read authority for an
 * escalation recipient. No message is sent by this function.
 */
export function validateProjectReminderBeforeDispatch({
  project, preference, reminder, now
} = {}) {
  if (!reminder || typeof reminder.dedupe_key !== 'string' ||
      !validTime(now) || !validTime(reminder.scheduled_at)) {
    return { ok: false, code: 'PROJECT_REMINDER_DISPATCH_INPUT_INVALID' };
  }
  const plan = planProjectWorkReminders(project, { preferences: [preference], now });
  if (!plan.ok) return plan;
  const current = plan.plans.find((entry) => entry.dedupeKey === reminder.dedupe_key);
  if (!current || current.projectId !== reminder.project_id ||
      current.workspaceId !== reminder.workspace_id ||
      current.workItemId !== reminder.work_item_id ||
      current.recipientActorId !== reminder.recipient_actor_id ||
      current.reminderKind !== reminder.reminder_kind ||
      current.dueAt !== reminder.due_at ||
      current.scheduledAt !== reminder.scheduled_at) {
    return { ok: false, code: 'PROJECT_REMINDER_NO_LONGER_VALID' };
  }
  if (current.scheduledAt > now) {
    return { ok: false, code: 'PROJECT_REMINDER_NOT_DUE' };
  }
  return { ok: true, plan: current };
}
