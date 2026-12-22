/**
 * Evidence-led daily briefing and growth signals for an individual practice.
 *
 * This module only surfaces opportunities already evidenced in actor-owned
 * records. It does not predict demand, infer client intent or contact anyone.
 */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const asText = (value, limit = 500) => typeof value === 'string' && value.trim()
  ? value.trim().slice(0, limit) : null;
const records = (value) => Array.isArray(value) ? value.filter(isRecord) : [];
const timestamp = (value) => {
  if (Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

export function buildProfessionalDailyBriefing(record = {}, options = {}) {
  if (!isRecord(record) || record.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD') {
    return { ok: false, code: 'PROFESSIONAL_WORK_RECORD_INVALID' };
  }
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const within24Hours = now + 24 * 60 * 60 * 1000;
  const sevenDays = now + 7 * 24 * 60 * 60 * 1000;
  const items = [];
  const add = (priority, type, id, description, dueAt = null, evidenceRef = null) => {
    if (!description) return;
    items.push({ priority, type, id: id || null, description, dueAt, evidenceRef });
  };

  for (const action of records(record.actions)) {
    if (['DONE', 'CANCELLED'].includes(String(action.status || '').toUpperCase())) continue;
    const dueAt = timestamp(action.dueAt ?? action.dueDate);
    if (dueAt !== null && dueAt < now) {
      add(1, 'OVERDUE_COMMITMENT', action.actionId, action.description || action.title, dueAt, action.actionId);
    } else if (dueAt !== null && dueAt <= within24Hours) {
      add(2, 'DUE_WITHIN_24_HOURS', action.actionId, action.description || action.title, dueAt, action.actionId);
    } else if (dueAt !== null && dueAt <= sevenDays) {
      add(4, 'DUE_THIS_WEEK', action.actionId, action.description || action.title, dueAt, action.actionId);
    }
  }

  const work = record.workSystem || {};
  for (const part of records(work.workPackages)) {
    if (part.status === 'BLOCKED' || part.blocked === true) {
      add(1, 'WORK_BLOCKED', part.id, part.blocker || part.instruction, null, part.id);
    }
    if (part.status !== 'COMPLETED' && part.status !== 'APPROVED' &&
        part.status !== 'NOT_APPLICABLE' && part.evidenceRequired === true &&
        !records(part.evidence).length) {
      add(3, 'EVIDENCE_MISSING', part.id, part.instruction || 'Required evidence is missing', null, part.id);
    }
  }

  for (const interaction of records(record.clientInteractions)) {
    const dueAt = timestamp(interaction.followUpDate);
    if (dueAt === null || dueAt > sevenDays || !asText(interaction.nextFollowUp)) continue;
    add(dueAt < now ? 1 : dueAt <= within24Hours ? 2 : 4,
      dueAt < now ? 'CLIENT_FOLLOW_UP_OVERDUE' : 'CLIENT_FOLLOW_UP_UPCOMING',
      interaction.interactionId, interaction.nextFollowUp, dueAt, interaction.interactionId);
  }

  for (const decision of records(record.decisions)) {
    if (!['DECIDED', 'WITHDRAWN'].includes(String(decision.status || '').toUpperCase())) {
      add(2, 'DECISION_WAITING', decision.decisionId, decision.question || decision.description, null, decision.decisionId);
    }
  }
  for (const change of records(record.changeRequests)) {
    if (change.status === 'AWAITING_EXPLICIT_CONFIRMATION') {
      add(2, 'CHANGE_CONFIRMATION', change.changeId, change.description, null, change.changeId);
    }
  }
  for (const engagement of records(record.engagementRecords)) {
    if (!['MILESTONE', 'OBLIGATION', 'DELIVERABLE'].includes(String(engagement.engagementType || '').toUpperCase())) continue;
    if (['COMPLETED', 'CANCELLED', 'DISCHARGED', 'ACCEPTED'].includes(String(engagement.status || '').toUpperCase())) continue;
    const dueAt = timestamp(engagement.dueDate);
    if (dueAt !== null && dueAt < now) {
      add(1, 'ENGAGEMENT_DEADLINE_OVERDUE', engagement.recordId, engagement.title || engagement.deliverable || engagement.milestone || engagement.obligation, dueAt, engagement.recordId);
    } else if (dueAt !== null && dueAt <= sevenDays) {
      add(dueAt <= within24Hours ? 2 : 4, 'ENGAGEMENT_DEADLINE_UPCOMING',
        engagement.recordId, engagement.title || engagement.deliverable || engagement.milestone || engagement.obligation,
        dueAt, engagement.recordId);
    }
  }
  for (const product of records(record.workProducts)) {
    if (String(product.status || '').toUpperCase() === 'DRAFT') {
      add(3, 'WORK_PRODUCT_DRAFT_REVIEW', product.productId,
        'Review draft: ' + (asText(product.title, 180) || 'Untitled work product'),
        null, product.productId);
    }
  }

  const rank = { 1: 0, 2: 1, 3: 2, 4: 3 };
  items.sort((a, b) => rank[a.priority] - rank[b.priority] ||
    (a.dueAt || Number.MAX_SAFE_INTEGER) - (b.dueAt || Number.MAX_SAFE_INTEGER));
  const unique = [];
  const seen = new Set();
  for (const item of items) {
    const key = [item.type, item.id || item.description].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  return {
    ok: true,
    generatedAt: now,
    heading: unique.length ? 'Here is what needs your attention.' : 'No recorded urgent work is waiting.',
    priorities: unique.slice(0, 15),
    totalItems: unique.length,
    counts: {
      overdue: unique.filter((item) => item.type.includes('OVERDUE')).length,
      dueWithin24Hours: unique.filter((item) => item.type === 'DUE_WITHIN_24_HOURS' ||
        item.type === 'ENGAGEMENT_DEADLINE_UPCOMING' && item.dueAt <= within24Hours ||
        item.type === 'CLIENT_FOLLOW_UP_UPCOMING' && item.dueAt <= within24Hours).length,
      blocked: unique.filter((item) => item.type === 'WORK_BLOCKED').length,
      decisions: unique.filter((item) => item.type === 'DECISION_WAITING').length,
      evidenceGaps: unique.filter((item) => item.type === 'EVIDENCE_MISSING').length,
      draftsForReview: unique.filter((item) => item.type === 'WORK_PRODUCT_DRAFT_REVIEW').length
    },
    limitations: [
      'Only actor-owned records and explicitly recorded dates are used.',
      'An item appearing here does not prove a client has been contacted or a deadline externally confirmed.',
      'No reminders are scheduled and no external messages are sent by this briefing.'
    ]
  };
}

export function buildProfessionalOpportunitySignals(record = {}, options = {}) {
  if (!isRecord(record) || record.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD') {
    return { ok: false, code: 'PROFESSIONAL_WORK_RECORD_INVALID' };
  }
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const horizon = now + (Number.isFinite(options.horizonDays) ? Math.max(1, Math.min(30, options.horizonDays)) : 14) * 86400000;
  const signals = [];
  for (const interaction of records(record.clientInteractions)) {
    const dueAt = timestamp(interaction.followUpDate);
    if (dueAt === null || dueAt > horizon || !asText(interaction.nextFollowUp)) continue;
    signals.push({
      signalId: 'CLIENT_FOLLOW_UP:' + (interaction.interactionId || 'UNSPECIFIED'),
      type: 'RECORDED_CLIENT_FOLLOW_UP',
      clientReference: interaction.clientReference || null,
      engagementId: interaction.engagementId || null,
      description: interaction.nextFollowUp,
      dueAt,
      evidenceRef: interaction.interactionId || null,
      basis: 'A follow-up action and date were explicitly recorded.',
      confidence: 'RECORDED_USER_INPUT',
      suggestedNextStep: 'Review the client record and decide whether to prepare a follow-up.'
    });
  }
  for (const engagement of records(record.engagementRecords)) {
    if (String(engagement.engagementType || '').toUpperCase() !== 'MILESTONE') continue;
    const dueAt = timestamp(engagement.dueDate);
    if (dueAt === null || dueAt < now || dueAt > horizon ||
        ['COMPLETED', 'CANCELLED', 'ACCEPTED'].includes(String(engagement.status || '').toUpperCase())) continue;
    signals.push({
      signalId: 'UPCOMING_MILESTONE:' + (engagement.recordId || 'UNSPECIFIED'),
      type: 'UPCOMING_CLIENT_OR_PROJECT_MILESTONE',
      clientReference: engagement.clientReference || null,
      engagementId: engagement.engagementId || null,
      description: asText(engagement.title || engagement.milestone || engagement.deliverable),
      dueAt,
      evidenceRef: engagement.recordId || null,
      basis: 'A dated, unresolved milestone is recorded in the engagement register.',
      confidence: 'RECORDED_USER_INPUT',
      suggestedNextStep: 'Check readiness, dependencies and the agreed deliverable.'
    });
  }
  const invoices = records(record.billingRecords);
  for (const invoice of invoices) {
    if (invoice.billingType === 'INVOICE_DRAFT' && invoice.status === 'DRAFT_NOT_ISSUED') {
      signals.push({
        signalId: 'DRAFT_INVOICE:' + (invoice.recordId || 'UNSPECIFIED'),
        type: 'DRAFT_INVOICE_REQUIRES_REVIEW',
        clientReference: invoice.clientReference || null,
        engagementId: invoice.engagementId || null,
        description: asText(invoice.title) || 'Invoice draft awaiting review',
        dueAt: timestamp(invoice.dueDate),
        evidenceRef: invoice.recordId || null,
        basis: 'An invoice draft is explicitly recorded but remains unissued.',
        confidence: 'RECORDED_USER_INPUT',
        suggestedNextStep: 'Review the amount, scope, tax treatment and client details before any authorised issue.'
      });
    }
    if (invoice.billingType === 'PAYMENT_RECEIPT' && invoice.status === 'USER_REPORTED_NOT_RECONCILED') {
      signals.push({
        signalId: 'PAYMENT_RECONCILIATION:' + (invoice.recordId || 'UNSPECIFIED'),
        type: 'REPORTED_PAYMENT_REQUIRES_RECONCILIATION',
        clientReference: invoice.clientReference || null,
        engagementId: invoice.engagementId || null,
        description: asText(invoice.title) || 'User-reported payment needs reconciliation',
        dueAt: null,
        evidenceRef: invoice.recordId || null,
        basis: 'A payment receipt was recorded by the professional but is not reconciled against a trusted account.',
        confidence: 'USER_REPORTED_NOT_VERIFIED',
        suggestedNextStep: 'Check the actual bank or accounting record and reconcile through an authorised system.'
      });
    }
  }
  for (const activity of records(record.serviceActivities)) {
    if (activity.activityType !== 'TIME_ENTRY' || activity.billingStatus !== 'BILLABLE' ||
        activity.invoiceCreated === true) continue;
    const linkedDraft = invoices.some((invoice) =>
      invoice.billingType === 'INVOICE_DRAFT' &&
      invoice.clientReference === activity.clientReference &&
      invoice.engagementId === activity.engagementId);
    if (linkedDraft) continue;
    const minutes = Number(activity.durationMinutes);
    const rate = Number(activity.hourlyRate);
    const estimate = Number.isFinite(minutes) && minutes > 0 &&
      Number.isFinite(rate) && rate >= 0 && typeof activity.currency === 'string'
      ? Number((minutes / 60 * rate).toFixed(2)) : null;
    signals.push({
      signalId: 'UNBILLED_TIME:' + (activity.activityId || 'UNSPECIFIED'),
      type: 'RECORDED_BILLABLE_TIME_NOT_LINKED_TO_INVOICE',
      clientReference: activity.clientReference || null,
      engagementId: activity.engagementId || null,
      description: asText(activity.title) || 'Recorded billable time has no linked invoice draft',
      dueAt: null,
      evidenceRef: activity.activityId || null,
      estimatedValue: estimate,
      currency: estimate === null ? null : activity.currency,
      basis: 'A billable time entry is recorded and no invoice draft is linked to the same client and engagement.',
      confidence: 'USER_RECORDED_NOT_VERIFIED',
      suggestedNextStep: 'Check the engagement terms and time entry, then decide whether to prepare an invoice draft.'
    });
  }
  signals.sort((a, b) => a.dueAt - b.dueAt);
  return {
    ok: true,
    generatedAt: now,
    horizonDays: Math.round((horizon - now) / 86400000),
    signals: signals.slice(0, 30),
    totalSignals: signals.length,
    limitations: [
      'These are evidence-backed follow-through signals, not predictions of market demand or guaranteed revenue.',
      'No new client need is inferred from silence or from a profession label.',
      'No client is contacted, no proposal is created and no commitment is made.'
    ]
  };
}
