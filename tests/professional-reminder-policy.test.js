import test from 'node:test';
import assert from 'node:assert/strict';
import { setProfessionalReminderPreference, planProfessionalWorkReminders } from '../src/core/profession/professionalReminderPolicy.js';

const record = () => ({
  kind: 'UNIVERSAL_PROFESSIONAL_WORK_RECORD', taskId: 'task-1', actorId: 'actor-1',
  actions: [
    { actionId: 'a-1', description: 'Review the report', status: 'OPEN', ownerActorId: 'actor-1', dueAt: 200000 },
    { actionId: 'a-2', description: 'Other person's task', status: 'OPEN', ownerActorId: 'actor-2', dueAt: 200000 },
    { actionId: 'a-3', description: 'Completed task', status: 'DONE', ownerActorId: 'actor-1', dueAt: 200000 }
  ],
  engagementRecords: [{ recordId: 'm-1', engagementType: 'MILESTONE', title: 'Submit deliverable', status: 'OPEN', dueDate: 300000 }]
});

test('reminders cannot be enabled without explicit consent', () => {
  const work = record();
  const result = setProfessionalReminderPreference(work, { actorId: 'actor-1', enabled: true, now: 100000 });
  assert.equal(result.code, 'PROFESSIONAL_REMINDER_EXPLICIT_CONSENT_REQUIRED');
  assert.equal(work.reminderPreference, undefined);
});

test('consented reminders plan only open actor-owned work and deduplicate each lead time', () => {
  const work = record();
  assert.equal(setProfessionalReminderPreference(work, {
    actorId: 'actor-1', enabled: true, consentConfirmed: true,
    leadTimesMs: [0], now: 100000
  }).ok, true);
  const planned = planProfessionalWorkReminders(work, { actorId: 'actor-1', now: 100000 });
  assert.equal(planned.ok, true);
  assert.deepEqual(planned.plans.map((item) => item.itemId), ['a-1', 'm-1']);
  assert.ok(planned.plans.every((item) => item.actorId === 'actor-1' && item.channel === 'WHATSAPP'));
});

test('revoking reminder consent immediately disables future planning', () => {
  const work = record();
  setProfessionalReminderPreference(work, {
    actorId: 'actor-1', enabled: true, consentConfirmed: true, now: 100000
  });
  setProfessionalReminderPreference(work, { actorId: 'actor-1', enabled: false, now: 110000 });
  const planned = planProfessionalWorkReminders(work, { actorId: 'actor-1', now: 100000 });
  assert.equal(planned.enabled, false);
  assert.equal(planned.plans.length, 0);
});

test('reminder planning rejects cross-actor access', () => {
  assert.equal(planProfessionalWorkReminders(record(), { actorId: 'actor-2', now: 100000 }).code,
    'PROFESSIONAL_REMINDER_PLAN_INPUT_INVALID');
});
