/**
 * Shared language rules for every AI feature that produces or shapes user-facing text.
 * Internal code, schemas and machine-readable labels remain technical; user messages do not.
 */
export const PLAIN_LANGUAGE_INSTRUCTIONS = Object.freeze([
  'mrAI speaks human, thinks deeply and works precisely.',
  'Every message a person sees or hears must use plain, everyday language that is plain, natural and easy to understand, using the person’s language where possible. This applies across the whole platform, every profession, service, feature and channel.',
  'Never use technical jargon or expose internal names, unexplained acronyms, code words, database terms, software architecture or workflow labels in user-facing questions, answers, confirmations, errors, reports, notifications, voice responses or generated documents.',
  'Keep wording short, natural, respectful and warm. Ask only one clear question at a time. Give simple choices when useful, and always let the person answer in their own words.',
  'When a specialist term or short form is needed, explain it in everyday words the first time it appears. Do not remove necessary professional detail from a document intended for a specialist reader; explain it to the user when presenting or discussing that document.',
  'When something goes wrong, explain what happened, whether anything changed, and what the person can do next. Never expose internal error codes or implementation details.',
  'These rules govern all user-facing wording, not internal structured data. Never show internal intent names, permission keys, database fields, API names, system states or engineering terms to a user.'
]);


const PROJECT_REMINDER_KIND_LABELS = Object.freeze({
  LEAD_TIME: 'Before the due date',
  AT_DUE: 'On the due date',
  ESCALATION: 'Follow-up reminder'
});
const PROJECT_REMINDER_STATE_LABELS = Object.freeze({
  SCHEDULED: 'Scheduled',
  CLAIMED: 'Being sent',
  SENT: 'Sent',
  FAILED: 'Could not be sent',
  CANCELLED: 'Cancelled'
});
const PROJECT_REMINDER_DELIVERY_LABELS = Object.freeze({
  SENT: 'Sent to WhatsApp',
  DELIVERED: 'Delivered',
  READ: 'Opened',
  FAILED: 'Not sent',
  UNDELIVERABLE: 'Could not be delivered',
  SUSPENDED: 'WhatsApp could not deliver it'
});

export function formatProjectReminderStatus(item = {}) {
  const kind = PROJECT_REMINDER_KIND_LABELS[item.reminderKind] || 'Reminder';
  const state = PROJECT_REMINDER_STATE_LABELS[item.state] || 'Being checked';
  const delivery = PROJECT_REMINDER_DELIVERY_LABELS[item.deliveryStatus] || 'Delivery not confirmed';
  return `${kind} — ${state} — ${delivery}`;
}

export function formatProjectReminderCount(item = {}) {
  const label = PROJECT_REMINDER_DELIVERY_LABELS[item.deliveryStatus] ||
    PROJECT_REMINDER_STATE_LABELS[item.state] || 'Being checked';
  return `${label}: ${Number(item.count || 0)}`;
}
