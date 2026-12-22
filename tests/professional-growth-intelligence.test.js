import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProfessionalDailyBriefing,
  buildProfessionalOpportunitySignals
} from '../src/core/profession/professionalGrowthIntelligence.js';
import { buildProfessionalOperatingDashboard } from '../src/core/profession/professionalWorkOperations.js';

const base = {
  kind: 'UNIVERSAL_PROFESSIONAL_WORK_RECORD',
  workSystem: { profession: 'Geologist', workPackages: [
    { id: 'wp-blocked', status: 'BLOCKED', instruction: 'Obtain field access', blocker: 'Permit not received' },
    { id: 'wp-evidence', status: 'IN_PROGRESS', instruction: 'Analyse samples', evidenceRequired: true, evidence: [] }
  ] },
  actions: [
    { actionId: 'a-overdue', description: 'Send draft to client', status: 'OPEN', dueAt: 1000 },
    { actionId: 'a-today', description: 'Review maps', status: 'OPEN', dueAt: 200000 }
  ],
  decisions: [{ decisionId: 'd-1', question: 'Choose sampling method', status: 'PENDING' }],
  changeRequests: [],
  workProducts: [{ productId: 'p-1', title: 'Field report', status: 'DRAFT' }],
  clientInteractions: [{
    interactionId: 'i-1', clientReference: 'client-1',
    nextFollowUp: 'Confirm site meeting', followUpDate: '2026-12-25'
  }],
  engagementRecords: [{
    recordId: 'm-1', engagementId: 'e-1', clientReference: 'client-1',
    engagementType: 'MILESTONE', title: 'Submit survey', dueDate: '2026-12-27', status: 'OPEN'
  }]
};

test('daily briefing prioritises recorded overdue work, blockers and evidence gaps', () => {
  const now = Date.parse('2026-12-24T08:00:00Z');
  const fixture = { ...base, actions: base.actions.map((item) => item.actionId === 'a-today'
    ? { ...item, dueAt: now + 2 * 60 * 60 * 1000 } : item) };
  const brief = buildProfessionalDailyBriefing(fixture, { now });
  assert.equal(brief.ok, true);
  assert.equal(brief.priorities[0].type, 'OVERDUE_COMMITMENT');
  assert.ok(brief.priorities.some((item) => item.type === 'DUE_WITHIN_24_HOURS'));
  assert.ok(brief.priorities.some((item) => item.type === 'WORK_BLOCKED'));
  assert.ok(brief.priorities.some((item) => item.type === 'EVIDENCE_MISSING'));
  assert.ok(brief.priorities.some((item) => item.type === 'DECISION_WAITING'));
  assert.ok(brief.priorities.some((item) => item.type === 'WORK_PRODUCT_DRAFT_REVIEW'));
});

test('growth signals cite recorded client follow-ups and milestones only', () => {
  const result = buildProfessionalOpportunitySignals(base, { now: Date.parse('2026-12-24T08:00:00Z') });
  assert.equal(result.ok, true);
  assert.deepEqual(result.signals.map((item) => item.type), [
    'RECORDED_CLIENT_FOLLOW_UP', 'UPCOMING_CLIENT_OR_PROJECT_MILESTONE'
  ]);
  assert.ok(result.signals.every((item) => item.evidenceRef && item.basis));
  assert.match(result.limitations[0], /not predictions/);
});

test('briefing and opportunity engine reject another record shape', () => {
  assert.equal(buildProfessionalDailyBriefing({}).code, 'PROFESSIONAL_WORK_RECORD_INVALID');
  assert.equal(buildProfessionalOpportunitySignals({}).code, 'PROFESSIONAL_WORK_RECORD_INVALID');
});

test('professional operating dashboard exposes the daily briefing and opportunity signals', () => {
  const dashboard = buildProfessionalOperatingDashboard(base);
  assert.equal(dashboard.ok, true);
  assert.equal(dashboard.dailyBriefing.ok, true);
  assert.equal(dashboard.growthOpportunities.ok, true);
  assert.equal(dashboard.growthOpportunities.totalSignals, 2);
});

test('growth intelligence surfaces unbilled billable time and unissued invoice drafts without claiming revenue', () => {
  const record = {
    ...base,
    serviceActivities: [
      { activityId: 'time-1', activityType: 'TIME_ENTRY', title: 'Site inspection',
        clientReference: 'client-2', engagementId: 'engagement-2',
        durationMinutes: 120, billingStatus: 'BILLABLE', hourlyRate: 500,
        currency: 'ZAR', invoiceCreated: false }
    ],
    billingRecords: [
      { recordId: 'invoice-1', billingType: 'INVOICE_DRAFT', title: 'Survey invoice',
        clientReference: 'client-1', engagementId: 'e-1', amount: 1200,
        currency: 'ZAR', status: 'DRAFT_NOT_ISSUED' }
    ]
  };
  const result = buildProfessionalOpportunitySignals(record, { now: Date.parse('2026-12-24T08:00:00Z') });
  assert.ok(result.signals.some((item) => item.type === 'RECORDED_BILLABLE_TIME_NOT_LINKED_TO_INVOICE'));
  assert.ok(result.signals.some((item) => item.type === 'DRAFT_INVOICE_REQUIRES_REVIEW'));
  const unbilled = result.signals.find((item) => item.type === 'RECORDED_BILLABLE_TIME_NOT_LINKED_TO_INVOICE');
  assert.equal(unbilled.estimatedValue, 1000);
  assert.equal(unbilled.currency, 'ZAR');
  const dashboard = buildProfessionalOperatingDashboard(record);
  assert.equal(dashboard.commercialHealth.invoiceDraftsAwaitingReview, 1);
  assert.equal(dashboard.commercialHealth.profitabilityStatus,
    'NOT_ASSESSED_INCOMPLETE_VERIFIED_COST_AND_REVENUE_DATA');
});
