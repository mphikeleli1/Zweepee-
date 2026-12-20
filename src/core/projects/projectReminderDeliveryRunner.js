import { createD1WhatsAppActorLinkStore } from '../identity/d1WhatsAppActorLinkStore.js';
import { createGreenApiProjectReminderSender } from './greenApiProjectReminderSender.js';
import { dispatchClaimedProjectReminder } from './projectReminderDelivery.js';

const validId = (value) => typeof value === 'string' && /^[A-Za-z0-9:_-]{1,128}$/.test(value);
const validTime = (value) => Number.isSafeInteger(value) && value >= 0;

function normalizeClaimedReminder(row) {
  if (!row || typeof row !== 'object') return null;
  return {
    dedupeKey: row.dedupe_key,
    projectId: row.project_id,
    workspaceId: row.workspace_id,
    workItemId: row.work_item_id,
    recipientActorId: row.recipient_actor_id,
    reminderKind: row.reminder_kind,
    dueAt: row.due_at,
    scheduledAt: row.scheduled_at
  };
}

/**
 * Bounded delivery runner. It is intentionally not registered in the Worker
 * cron until actor linking and production authority composition are reviewed.
 */
export async function runProjectReminderDeliveryPage({
  service,
  systemActorId,
  resolveVerifiedRecipient,
  sendMessage,
  now = () => Date.now(),
  maxMessages = 10
} = {}) {
  if (!service || !validId(systemActorId) ||
      typeof service.claimDueProjectReminder !== 'function' ||
      typeof service.validateProjectReminderBeforeDispatch !== 'function' ||
      typeof service.authorizeProjectReminderEscalation !== 'function' ||
      typeof service.markProjectReminderSent !== 'function' ||
      typeof service.releaseProjectReminderClaim !== 'function' ||
      typeof service.markProjectReminderUncertain !== 'function' ||
      typeof resolveVerifiedRecipient !== 'function' || typeof sendMessage !== 'function' ||
      typeof now !== 'function' || !Number.isSafeInteger(maxMessages) ||
      maxMessages < 1 || maxMessages > 25) {
    return { ok: false, code: 'PROJECT_REMINDER_DELIVERY_RUNNER_INPUT_INVALID' };
  }

  let sent = 0;
  let notSent = 0;
  let processed = 0;
  for (; processed < maxMessages; processed += 1) {
    const timestamp = now();
    if (!validTime(timestamp)) return { ok: false, code: 'PROJECT_REMINDER_DELIVERY_CLOCK_INVALID', sent, notSent };
    let claim;
    try {
      claim = await service.claimDueProjectReminder({ actorId: systemActorId });
    } catch (_) {
      return { ok: false, code: 'PROJECT_REMINDER_CLAIM_UNAVAILABLE', sent, notSent };
    }
    if (claim?.ok !== true) {
      return { ok: false, code: claim?.code || 'PROJECT_REMINDER_CLAIM_UNAVAILABLE', sent, notSent };
    }
    if (!claim.reminder) return { ok: true, sent, notSent, processed, queueEmpty: true };

    const reminder = normalizeClaimedReminder(claim.reminder);
    if (!reminder) return { ok: false, code: 'PROJECT_REMINDER_CLAIM_INVALID', sent, notSent };
    const result = await dispatchClaimedProjectReminder({
      reminder,
      now: timestamp,
      systemActorId,
      validateBeforeDispatch: ({ actorId, reminder: current }) =>
        service.validateProjectReminderBeforeDispatch({ actorId, reminder: current }),
      resolveVerifiedRecipient,
      authorizeEscalation: ({ actorId, projectId }) =>
        service.authorizeProjectReminderEscalation({ actorId, projectId }),
      formatMessage: ({ reminder: current }) => current.reminderKind === 'ESCALATION'
        ? '📌 mrAI project update: an overdue work item needs attention. Open your project workspace to review it.'
        : '📌 mrAI project reminder: a work item assigned to you is due. Open your project workspace to review it.',
      sendMessage,
      markSent: ({ actorId, dedupeKey, providerMessageId }) =>
        service.markProjectReminderSent({ actorId, dedupeKey, providerMessageId }),
      releaseClaim: ({ actorId, dedupeKey, errorCode, retryAfterMs }) =>
        service.releaseProjectReminderClaim({ actorId, dedupeKey, errorCode, retryAfterMs }),
      markUncertain: ({ actorId, dedupeKey, errorCode }) =>
        service.markProjectReminderUncertain({ actorId, dedupeKey, errorCode })
    });
    if (result?.outcome === 'SENT') {
      sent += 1;
      continue;
    }
    if (result?.outcome === 'NOT_SENT') {
      notSent += 1;
      continue;
    }
    // An ambiguous provider outcome stops this page. Never send another copy
    // or automatically retry the current item.
    return {
      ok: false,
      code: result?.code || 'PROJECT_REMINDER_DELIVERY_UNCERTAIN',
      sent, notSent, processed: processed + 1
    };
  }
  return { ok: true, sent, notSent, processed, limitReached: true };
}

/**
 * Fully composed Green-API runtime. This remains an explicit callable boundary;
 * callers must choose when to invoke it. The Worker cron does not invoke it yet.
 */
export async function runGreenApiProjectReminderDeliveryPage({
  db, env, service, systemActorId, now = () => Date.now(),
  fetchImpl, maxMessages = 10
} = {}) {
  if (!db?.prepare || !env || typeof now !== 'function') {
    return { ok: false, code: 'PROJECT_REMINDER_DELIVERY_COMPOSITION_INVALID' };
  }
  const actorLinks = createD1WhatsAppActorLinkStore(db);
  const resolveVerifiedRecipient = ({ actorId, channel }) => channel === 'WHATSAPP'
    ? actorLinks.resolveRecipient({ actorId, now: now() })
    : Promise.resolve({ ok: false, code: 'WHATSAPP_CHANNEL_UNSUPPORTED' });
  const sendMessage = createGreenApiProjectReminderSender({ env, fetchImpl });
  return runProjectReminderDeliveryPage({
    service, systemActorId, resolveVerifiedRecipient, sendMessage, now, maxMessages
  });
}
