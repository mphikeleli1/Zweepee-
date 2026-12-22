/**
 * Consent-gated reminder planning for an individual professional's work record.
 * This module plans candidate notifications only; it never schedules or sends them.
 */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const validTime = (value) => Number.isSafeInteger(value) && value >= 0;
const validLeadTimes = (values) => Array.isArray(values) && values.length <= 5 &&
  values.every((value) => Number.isSafeInteger(value) && value >= 0 && value <= 30 * 86400000) &&
  new Set(values).size === values.length;
const timestamp = (value) => {
  if (validTime(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

export function setProfessionalReminderPreference(record, {
  actorId, enabled, consentConfirmed = false, leadTimesMs = [86400000, 3600000, 0],
  timeZone = 'Africa/Johannesburg', now = Date.now()
} = {}) {
  if (!isRecord(record) || record.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
      typeof actorId !== 'string' || actorId !== record.actorId ||
      typeof enabled !== 'boolean' || !validTime(now)) {
    return { ok: false, code: 'PROFESSIONAL_REMINDER_PREFERENCE_INPUT_INVALID' };
  }
  if (enabled && consentConfirmed !== true) {
    return { ok: false, code: 'PROFESSIONAL_REMINDER_EXPLICIT_CONSENT_REQUIRED' };
  }
  if (!validLeadTimes(leadTimesMs) || typeof timeZone !== 'string' || timeZone.length > 100) {
    return { ok: false, code: 'PROFESSIONAL_REMINDER_PREFERENCE_INVALID' };
  }
  try { new Intl.DateTimeFormat('en-CA', { timeZone }); }
  catch (_) { return { ok: false, code: 'PROFESSIONAL_REMINDER_TIME_ZONE_INVALID' }; }

  record.reminderPreference = enabled
    ? { enabled: true, channel: 'WHATSAPP', leadTimesMs: [...leadTimesMs],
        timeZone, consentedAt: now, revokedAt: null, updatedAt: now, updatedBy: actorId }
    : { enabled: false, channel: 'WHATSAPP', leadTimesMs: [],
        timeZone, consentedAt: record.reminderPreference?.consentedAt ?? null,
        revokedAt: now, updatedAt: now, updatedBy: actorId };
  return { ok: true, preference: { ...record.reminderPreference } };
}

export function planProfessionalWorkReminders(record, { actorId, now = Date.now() } = {}) {
  if (!isRecord(record) || record.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
      typeof actorId !== 'string' || actorId !== record.actorId || !validTime(now)) {
    return { ok: false, code: 'PROFESSIONAL_REMINDER_PLAN_INPUT_INVALID' };
  }
  const preference = record.reminderPreference;
  if (!preference?.enabled) {
    return { ok: true, enabled: false, plans: [], reason: 'REMINDERS_NOT_ENABLED' };
  }
  if (preference.updatedBy !== actorId || !validTime(preference.consentedAt) ||
      preference.revokedAt != null || preference.channel !== 'WHATSAPP' ||
      !validLeadTimes(preference.leadTimesMs)) {
    return { ok: false, code: 'PROFESSIONAL_REMINDER_CONSENT_INVALID' };
  }
  const plans = [];
  const add = (kind, id, title, dueAt) => {
    if (!id || !title || dueAt === null || dueAt < now) return;
    for (const leadTimeMs of preference.leadTimesMs) {
      const scheduledAt = dueAt - leadTimeMs;
      if (scheduledAt < now) continue;
      plans.push({
        dedupeKey: [record.taskId || 'work', actorId, kind, id, dueAt, leadTimeMs].join('|'),
        actorId, taskId: record.taskId || null, itemId: id, kind, title,
        dueAt, scheduledAt, leadTimeMs, timeZone: preference.timeZone,
        channel: 'WHATSAPP', consentedAt: preference.consentedAt
      });
    }
  };
  for (const action of Array.isArray(record.actions) ? record.actions : []) {
    if (!isRecord(action) || ['DONE', 'COMPLETED', 'CANCELLED'].includes(String(action.status || '').toUpperCase())) continue;
    if (action.ownerActorId && action.ownerActorId !== actorId) continue;
    add('ACTION', action.actionId, action.description || action.title, timestamp(action.dueAt ?? action.dueDate));
  }
  for (const engagement of Array.isArray(record.engagementRecords) ? record.engagementRecords : []) {
    if (!isRecord(engagement) || !['MILESTONE', 'OBLIGATION', 'DELIVERABLE'].includes(String(engagement.engagementType || '').toUpperCase()) ||
        ['COMPLETED', 'CANCELLED', 'DISCHARGED', 'ACCEPTED'].includes(String(engagement.status || '').toUpperCase())) continue;
    add('ENGAGEMENT', engagement.recordId,
      engagement.title || engagement.deliverable || engagement.milestone || engagement.obligation,
      timestamp(engagement.dueDate));
  }
  plans.sort((a, b) => a.scheduledAt - b.scheduledAt || a.dedupeKey.localeCompare(b.dedupeKey));
  return {
    ok: true, enabled: true, plans,
    limitations: [
      'These are consented reminder candidates, not confirmed scheduled deliveries.',
      'No message is sent by this planner; a trusted scheduler and WhatsApp delivery receipt are required.',
      'Only explicitly recorded dates and actor-owned work are included.'
    ]
  };
}
