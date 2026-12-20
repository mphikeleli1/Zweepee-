/**
 * One-attempt delivery boundary for claimed project reminders.
 *
 * This module is intentionally not wired to the Worker scheduler yet. A
 * production composition must supply a provider-authenticated identity
 * resolver, a fresh D1-backed reminder validator, an escalation authority
 * check, and a provider-specific WhatsApp adapter.
 *
 * Recipient addresses exist only in this call's memory. They must never be
 * copied into reminder preferences, the outbox, logs, or error responses.
 */
const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const validTime = (value) => Number.isSafeInteger(value) && value >= 0;
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

function validClaim(reminder) {
  return reminder && typeof reminder === 'object' &&
    typeof reminder.dedupeKey === 'string' && reminder.dedupeKey.length > 0 &&
    reminder.dedupeKey.length <= 1024 &&
    [reminder.projectId, reminder.workspaceId, reminder.workItemId,
      reminder.recipientActorId].every((value) => ID.test(value || '')) &&
    ['LEAD_TIME', 'AT_DUE', 'ESCALATION'].includes(reminder.reminderKind) &&
    validTime(reminder.dueAt) && validTime(reminder.scheduledAt);
}

function validRecipient(recipient, actorId) {
  return recipient && recipient.ok === true &&
    recipient.actorId === actorId &&
    ['GREEN_API', 'META_WEBHOOK'].includes(recipient.provider) &&
    recipient.channel === 'WHATSAPP' &&
    recipient.verified === true && recipient.active === true &&
    ID.test(recipient.identityVersion || '') &&
    typeof recipient.address === 'string' &&
    recipient.address.trim().length > 0 &&
    recipient.address.length <= 256;
}

/**
 * Dispatch exactly one already-claimed reminder.
 *
 * validateBeforeDispatch must perform fresh authoritative reads of project
 * status, task status, due date, assignment, current actor consent and the
 * claimed outbox row. For ESCALATION it must also return a current preference
 * with receiveEscalations=true. The function repeats these checks immediately
 * before the provider call to narrow revocation and reassignment races.
 */
export async function dispatchClaimedProjectReminder({
  reminder,
  now,
  systemActorId,
  validateBeforeDispatch,
  resolveVerifiedRecipient,
  authorizeEscalation,
  formatMessage,
  sendMessage,
  markSent,
  releaseClaim,
  markUncertain
} = {}) {
  if (!validClaim(reminder) || !validTime(now) || !ID.test(systemActorId || '') ||
      typeof validateBeforeDispatch !== 'function' ||
      typeof resolveVerifiedRecipient !== 'function' ||
      typeof formatMessage !== 'function' || typeof sendMessage !== 'function' ||
      typeof markSent !== 'function' || typeof releaseClaim !== 'function' || typeof markUncertain !== 'function' ||
      (reminder.reminderKind === 'ESCALATION' && typeof authorizeEscalation !== 'function')) {
    return fail('PROJECT_REMINDER_DELIVERY_INPUT_INVALID');
  }
  if (reminder.scheduledAt > now) return fail('PROJECT_REMINDER_NOT_DUE');

  const markAmbiguous = async (code) => {
    try {
      await markUncertain({ actorId: systemActorId, dedupeKey: reminder.dedupeKey, errorCode: code });
    } catch (_) {}
    return fail(code, { retrySafe: false, outcome: 'UNCERTAIN' });
  };
  // Before the provider is called, failures are known NOT to have sent a
  // message. Release the lease with a bounded delay; reconciliation will
  // cancel stale work or retry once identity/authority becomes available.
  const releaseNotSent = async (code) => {
    try {
      const released = await releaseClaim({
        actorId: systemActorId,
        dedupeKey: reminder.dedupeKey,
        errorCode: code,
        retryAfterMs: 5 * 60 * 1000
      });
      if (released?.ok === true) return fail(code, { retrySafe: true, outcome: 'NOT_SENT' });
    } catch (_) {}
    return markAmbiguous('PROJECT_REMINDER_NOT_SENT_RELEASE_UNCONFIRMED');
  };

  let firstCheck;
  try {
    firstCheck = await validateBeforeDispatch({ actorId: systemActorId, reminder, now });
  } catch (_) {
    return releaseNotSent('PROJECT_REMINDER_PREFLIGHT_UNAVAILABLE');
  }
  if (firstCheck?.ok !== true) {
    return releaseNotSent(firstCheck?.code || 'PROJECT_REMINDER_PREFLIGHT_REJECTED');
  }
  if (firstCheck.preference?.enabled !== true) {
    return releaseNotSent('PROJECT_REMINDER_CONSENT_REQUIRED');
  }
  if (reminder.reminderKind === 'ESCALATION') {
    if (firstCheck.preference?.receiveEscalations !== true) {
      return releaseNotSent('PROJECT_REMINDER_ESCALATION_CONSENT_REQUIRED');
    }
    let access;
    try {
      access = await authorizeEscalation({
        actorId: reminder.recipientActorId,
        projectId: reminder.projectId,
        workItemId: reminder.workItemId,
        now
      });
    } catch (_) {
      return releaseNotSent('PROJECT_REMINDER_ESCALATION_AUTHORITY_UNAVAILABLE');
    }
    if (access?.ok !== true || access.allowed !== true) {
      return releaseNotSent('PROJECT_REMINDER_ESCALATION_NOT_AUTHORIZED');
    }
  }

  let recipient;
  try {
    recipient = await resolveVerifiedRecipient({
      actorId: reminder.recipientActorId,
      channel: 'WHATSAPP'
    });
  } catch (_) {
    return releaseNotSent('PROJECT_REMINDER_RECIPIENT_RESOLUTION_UNAVAILABLE');
  }
  if (!validRecipient(recipient, reminder.recipientActorId)) {
    return releaseNotSent('PROJECT_REMINDER_RECIPIENT_IDENTITY_UNVERIFIED');
  }

  let message;
  try {
    message = await formatMessage({ reminder, validation: firstCheck });
  } catch (_) {
    return releaseNotSent('PROJECT_REMINDER_MESSAGE_PREPARATION_FAILED');
  }
  if (typeof message !== 'string' || !message.trim() || message.length > 2000) {
    return releaseNotSent('PROJECT_REMINDER_MESSAGE_INVALID');
  }

  // Re-read consent, assignment, task and project immediately before send.
  let finalCheck;
  let finalRecipient;
  try {
    finalCheck = await validateBeforeDispatch({ actorId: systemActorId, reminder, now });
    finalRecipient = await resolveVerifiedRecipient({
      actorId: reminder.recipientActorId,
      channel: 'WHATSAPP'
    });
  } catch (_) {
    return releaseNotSent('PROJECT_REMINDER_FINAL_CHECK_UNAVAILABLE');
  }
  if (finalCheck?.ok !== true) {
    return releaseNotSent(finalCheck?.code || 'PROJECT_REMINDER_FINAL_CHECK_REJECTED');
  }
  if (finalCheck.preference?.enabled !== true) {
    return releaseNotSent('PROJECT_REMINDER_CONSENT_REVOKED');
  }
  if (reminder.reminderKind === 'ESCALATION' &&
      finalCheck.preference?.receiveEscalations !== true) {
    return releaseNotSent('PROJECT_REMINDER_ESCALATION_CONSENT_REVOKED');
  }
  if (!validRecipient(finalRecipient, reminder.recipientActorId) ||
      finalRecipient.provider !== recipient.provider ||
      finalRecipient.identityVersion !== recipient.identityVersion ||
      finalRecipient.address !== recipient.address) {
    return releaseNotSent('PROJECT_REMINDER_RECIPIENT_IDENTITY_CHANGED');
  }

  if (reminder.reminderKind === 'ESCALATION') {
    let finalAccess;
    try {
      finalAccess = await authorizeEscalation({
        actorId: reminder.recipientActorId,
        projectId: reminder.projectId,
        workItemId: reminder.workItemId,
        now
      });
    } catch (_) {
      return releaseNotSent('PROJECT_REMINDER_FINAL_ESCALATION_AUTHORITY_UNAVAILABLE');
    }
    if (finalAccess?.ok !== true || finalAccess.allowed !== true) {
      return releaseNotSent('PROJECT_REMINDER_FINAL_ESCALATION_AUTHORITY_REVOKED');
    }
  }

  let sent;
  try {
    sent = await sendMessage({
      provider: finalRecipient.provider,
      recipientAddress: finalRecipient.address,
      message,
      idempotencyKey: reminder.dedupeKey
    });
  } catch (_) {
    return markAmbiguous('WHATSAPP_DELIVERY_OUTCOME_UNKNOWN');
  }
  const providerMessageId = sent?.messageId || sent?.idMessage || sent?.id || null;
  if (sent?.success !== true || typeof providerMessageId !== 'string' ||
      !providerMessageId.trim() || providerMessageId.length > 200) {
    return markAmbiguous('WHATSAPP_DELIVERY_RECEIPT_UNCONFIRMED');
  }

  try {
    const recorded = await markSent({
      actorId: systemActorId,
      dedupeKey: reminder.dedupeKey,
      providerMessageId
    });
    if (recorded?.ok === true) return { ok: true, outcome: 'SENT' };
  } catch (_) {}
  // The provider may have delivered. Never retry automatically if the durable
  // receipt could not be recorded; leave the item quarantined for reconciliation.
  return markAmbiguous('PROJECT_REMINDER_RECEIPT_PERSISTENCE_UNCERTAIN');
}
