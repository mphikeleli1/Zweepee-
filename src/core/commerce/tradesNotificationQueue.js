/**
 * Queues cross-party Trades event notifications in the existing durable
 * WhatsApp response outbox. Recipient delivery is allowed only for a currently
 * linked actor with recent verified Green-API identity evidence.
 */
const fail = (code) => ({ ok: false, code });
const NOTIFIABLE = new Set([
  'TRADES_JOB_SELECT_PROVIDER',
  'TRADES_PROVIDER_RESPOND_TO_JOB',
  'TRADES_JOB_CANCEL',
  'TRADES_QUOTE',
  'TRADES_JOB_APPROVE_QUOTE',
  'TRADES_PROVIDER_PROPOSE_APPOINTMENT',
  'TRADES_JOB_CONFIRM_APPOINTMENT',
  'TRADES_JOB_SUBMIT_COMPLETION',
  'TRADES_JOB_REVIEW_COMPLETION',
  'TRADES_JOB_PROPOSE_VARIATION',
  'TRADES_JOB_REVIEW_VARIATION',
  'TRADES_JOB_RECORD_PROGRESS',
  'TRADES_JOB_ATTACH_EVIDENCE'
]);

function notificationText(intent, result, jobId) {
  const decision = result?.result?.decision || result?.result?.outcome || '';
  const status = result?.result?.job?.status || '';
  switch (intent) {
    case 'TRADES_JOB_SELECT_PROVIDER':
      return 'A customer selected your Trades profile for job ' + jobId +
        '. Please review your Trades inbox and respond there. No booking has been made.';
    case 'TRADES_JOB_CANCEL':
      return (result?.result?.cancellation?.actorRole || result?.cancellation?.actorRole) === 'PROVIDER'
        ? 'The tradesperson cancelled their assignment on job ' + jobId +
          ' before work started. Please review the job record and next steps in mrAI. No payment or refund was processed.'
        : 'The customer cancelled job ' + jobId +
          ' before work started. Please review the job record. No payment or refund was processed.';
    case 'TRADES_PROVIDER_RESPOND_TO_JOB':
      return 'The tradesperson has responded to your request for job ' + jobId +
        '. Open mrAI to review the response and next steps.';
    case 'TRADES_QUOTE':
      return 'A tradesperson submitted a quote for job ' + jobId +
        '. Please review the exact quote in mrAI. Accepting a quote and booking the job are separate steps.';
    case 'TRADES_JOB_APPROVE_QUOTE':
      return 'The customer has updated the quote decision for job ' + jobId +
        '. Please review the job in mrAI. Appointment booking is a separate step.';
    case 'TRADES_PROVIDER_PROPOSE_APPOINTMENT':
      return 'A tradesperson proposed an appointment for job ' + jobId +
        '. Please review the proposed date and time in mrAI.';
    case 'TRADES_JOB_CONFIRM_APPOINTMENT':
      return 'The customer has updated the appointment for job ' + jobId +
        '. Please check the current appointment status in mrAI.';
    case 'TRADES_JOB_SUBMIT_COMPLETION':
      return 'The tradesperson submitted completion for job ' + jobId +
        '. Please review the evidence and explicitly accept, request changes or raise a dispute in mrAI.';
    case 'TRADES_JOB_REVIEW_COMPLETION':
      return 'The customer reviewed completion for job ' + jobId +
        '. Please check the decision and any requested next steps in mrAI.';
    case 'TRADES_JOB_PROPOSE_VARIATION':
      return 'A change to the agreed scope was proposed for job ' + jobId +
        '. Please review and explicitly accept or decline it in mrAI.';
    case 'TRADES_JOB_REVIEW_VARIATION':
      return 'The customer responded to the proposed change for job ' + jobId +
        '. Please review the updated scope in mrAI.';
    case 'TRADES_JOB_RECORD_PROGRESS':
      return 'Work progress was recorded for job ' + jobId +
        '. Open mrAI to review the latest job record.';
    case 'TRADES_JOB_ATTACH_EVIDENCE':
      return 'New evidence details were added to job ' + jobId +
        '. Open mrAI to review the job record. The evidence has not been independently verified.';
    default:
      return 'There is an update to Trades job ' + jobId + ' in mrAI.';
  }
}

export function createTradesNotificationQueue({ actorLinkStore, responseOutbox } = {}) {
  if (!actorLinkStore || typeof actorLinkStore.resolveRecipient !== 'function' ||
      !responseOutbox || typeof responseOutbox.enqueue !== 'function') {
    throw new TypeError('Trades notification queue dependencies are required');
  }
  return Object.freeze({
    async queueForTaskResult({ actorId, task, result, now = Date.now() } = {}) {
      if (typeof actorId !== 'string' || !actorId.trim() ||
          !task || typeof task.taskId !== 'string' || !task.taskId ||
          !Number.isSafeInteger(now) || now < 0) return fail('TRADES_NOTIFICATION_CONTEXT_INVALID');
      if (!NOTIFIABLE.has(task.intent)) return { ok: true, queued: false, reason: 'EVENT_NOT_NOTIFIABLE' };
      const job = result?.result?.job || result?.job || null;
      if (task.intent === 'TRADES_JOB_CANCEL' && actorId === job?.customerActorId &&
          job?.providerResponseStatus === 'DECLINED') {
        return { ok: true, queued: false, reason: 'ASSIGNED_PROVIDER_ALREADY_DECLINED' };
      }
      const jobId = job?.jobId || result?.result?.jobId || result?.jobId;
      if (!job || typeof job.customerActorId !== 'string' ||
          typeof job.providerActorId !== 'string' || !jobId) {
        return { ok: true, queued: false, reason: 'JOB_PARTY_CONTEXT_UNAVAILABLE' };
      }
      const recipientActorId = actorId === job.customerActorId ? job.providerActorId
        : actorId === job.providerActorId ? job.customerActorId : null;
      if (!recipientActorId || recipientActorId === actorId) {
        return { ok: true, queued: false, reason: 'OTHER_PARTY_NOT_IDENTIFIED' };
      }
      const identity = await actorLinkStore.resolveRecipient({ actorId: recipientActorId, now });
      if (!identity?.ok || identity.provider !== 'GREEN_API' ||
          identity.verified !== true || identity.active !== true ||
          typeof identity.address !== 'string' ||
          !/^\d{7,15}@c\.us$/.test(identity.address)) {
        return { ok: false, code: 'TRADES_NOTIFICATION_RECIPIENT_NOT_VERIFIED' };
      }
      const eventVersion = Number.isSafeInteger(job.version) ? job.version : 0;
      const eventKey = ['trades', jobId, task.intent, eventVersion, actorId, recipientActorId].join(':');
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(eventKey));
      const suffix = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 40);
      const queued = await responseOutbox.enqueue({
        actorId: recipientActorId,
        provider: 'GREEN_API',
        inboundEventId: 'trades-event-' + suffix,
        taskId: 'trades-notify-' + suffix,
        executionId: typeof task.executionId === 'string' && task.executionId
          ? task.executionId : 'trades-notify-exec-' + suffix,
        recipient: identity.address.replace('@c.us', ''),
        responseText: notificationText(task.intent, result, jobId)
      }, now);
      if (!queued?.ok) return queued;
      return {
        ok: true, queued: true, recipientActorId,
        outboxId: queued.outboxId, status: queued.status || 'PENDING',
        delivery: 'QUEUED_NOT_SENT'
      };
    }
  });
}
