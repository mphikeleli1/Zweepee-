import test from 'node:test';
import assert from 'node:assert/strict';
import { planProjectWorkReminders, validateProjectReminderPreference, validateProjectReminderBeforeDispatch } from '../src/core/projects/projectReminderPolicy.js';

const project = () => ({
  schemaVersion: 1, projectId: 'project-1', workspaceId: 'workspace-1', version: 4, status: 'ACTIVE',
  workItems: [
    { workItemId: 'task-1', title: 'Prepare report', status: 'IN_PROGRESS',
      ownerActorId: 'actor-1', dueAt: 10 * 60 * 60 * 1000 },
    { workItemId: 'task-2', title: 'Unassigned', status: 'NOT_STARTED',
      ownerActorId: null, dueAt: 10 * 60 * 60 * 1000 },
    { workItemId: 'task-3', title: 'Closed', status: 'DONE',
      ownerActorId: 'actor-1', dueAt: 10 * 60 * 60 * 1000 }
  ]
});
const preference = (overrides = {}) => ({
  projectId: 'project-1', actorId: 'actor-1', enabled: true, receiveEscalations: false, channel: 'WHATSAPP',
  timeZone: 'Africa/Johannesburg', leadTimesMs: [60 * 60 * 1000, 0],
  consentedAt: 1, ...overrides
});

test('reminder planner creates assigned-owner reminders only after explicit consent', () => {
  const result = planProjectWorkReminders(project(), {
    now: 0, preferences: [preference()]
  });
  assert.equal(result.ok, true);
  assert.equal(result.plans.length, 2);
  assert.deepEqual(result.plans.map((plan) => plan.reminderKind), ['LEAD_TIME', 'AT_DUE']);
  assert.ok(result.plans.every((plan) => plan.recipientActorId === 'actor-1'));
  assert.ok(result.plans.every((plan) => plan.workItemId === 'task-1'));
  assert.equal(new Set(result.plans.map((plan) => plan.dedupeKey)).size, 2);
});

test('disabled preferences create no reminders and no implicit recipients', () => {
  const result = planProjectWorkReminders(project(), {
    now: 0, preferences: [preference({ enabled: false, consentedAt: null })]
  });
  assert.deepEqual(result.plans, []);
});

test('reminder planner keeps a missed lead-time reminder due when the work itself is still upcoming', () => {
  const result = planProjectWorkReminders(project(), {
    now: 9.5 * 60 * 60 * 1000, preferences: [preference()]
  });
  assert.equal(result.plans.length, 2);
  assert.deepEqual(result.plans.map((plan) => plan.reminderKind), ['LEAD_TIME', 'AT_DUE']);
});

test('reminder planner fails closed on invalid consent, timezone, or cross-project preference', () => {
  assert.equal(validateProjectReminderPreference(preference({ consentedAt: null })).ok, false);
  assert.equal(validateProjectReminderPreference(preference({ timeZone: 'Mars/Nope' })).code,
    'PROJECT_REMINDER_TIME_ZONE_INVALID');
  const crossProject = planProjectWorkReminders(project(), {
    now: 0, preferences: [preference({ projectId: 'other-project' })]
  });
  assert.equal(crossProject.code, 'PROJECT_REMINDER_PREFERENCE_SCOPE_INVALID');
  const noConsent = planProjectWorkReminders(project(), {
    now: 0, preferences: [preference({ enabled: true, consentedAt: null })]
  });
  assert.equal(noConsent.code, 'PROJECT_REMINDER_PREFERENCE_INVALID');
});

test('reminder planner is deterministic and includes due date in idempotency key', () => {
  const first = planProjectWorkReminders(project(), { now: 0, preferences: [preference()] });
  const second = planProjectWorkReminders(project(), { now: 0, preferences: [preference()] });
  assert.deepEqual(first, second);
  const changed = project();
  changed.workItems[0].dueAt += 1000;
  const revised = planProjectWorkReminders(changed, { now: 0, preferences: [preference()] });
  assert.notEqual(first.plans[0].dedupeKey, revised.plans[0].dedupeKey);
});

test('escalations are separate, explicit opt-in and wait until a task is overdue by 24 hours', () => {
  const taskDue = 10 * 60 * 60 * 1000;
  const result = planProjectWorkReminders(project(), {
    now: taskDue + 25 * 60 * 60 * 1000,
    preferences: [preference({ actorId: 'project-lead', receiveEscalations: true, leadTimesMs: [] })]
  });
  assert.equal(result.ok, true);
  assert.equal(result.plans.length, 1);
  assert.equal(result.plans[0].reminderKind, 'ESCALATION');
  assert.equal(result.plans[0].recipientActorId, 'project-lead');
  assert.equal(result.plans[0].scheduledAt, taskDue + 24 * 60 * 60 * 1000);
});

test('paused or completed projects produce no reminder or escalation plans', () => {
  const paused = { ...project(), status: 'PAUSED' };
  const result = planProjectWorkReminders(paused, {
    now: 0, preferences: [preference({ receiveEscalations: true })]
  });
  assert.deepEqual(result.plans, []);
});

test('dispatch guard rejects reminders after consent revocation, reassignment, closure or deadline change', () => {
  const currentProject = project();
  const preferenceNow = preference();
  const planned = planProjectWorkReminders(currentProject, {
    now: 0, preferences: [preferenceNow]
  }).plans[0];
  const row = {
    dedupe_key: planned.dedupeKey, project_id: planned.projectId,
    workspace_id: planned.workspaceId, work_item_id: planned.workItemId,
    recipient_actor_id: planned.recipientActorId, reminder_kind: planned.reminderKind,
    due_at: planned.dueAt, scheduled_at: planned.scheduledAt
  };
  const valid = validateProjectReminderBeforeDispatch({
    project: currentProject, preference: preferenceNow, reminder: row,
    now: planned.scheduledAt
  });
  assert.equal(valid.ok, true);

  assert.equal(validateProjectReminderBeforeDispatch({
    project: currentProject, preference: { ...preferenceNow, enabled: false, consentedAt: null },
    reminder: row, now: planned.scheduledAt
  }).code, 'PROJECT_REMINDER_NO_LONGER_VALID');

  const reassigned = project();
  reassigned.workItems[0].ownerActorId = 'another-actor';
  assert.equal(validateProjectReminderBeforeDispatch({
    project: reassigned, preference: preferenceNow, reminder: row, now: planned.scheduledAt
  }).code, 'PROJECT_REMINDER_NO_LONGER_VALID');

  const closed = project();
  closed.workItems[0].status = 'DONE';
  assert.equal(validateProjectReminderBeforeDispatch({
    project: closed, preference: preferenceNow, reminder: row, now: planned.scheduledAt
  }).code, 'PROJECT_REMINDER_NO_LONGER_VALID');

  const rescheduled = project();
  rescheduled.workItems[0].dueAt += 1000;
  assert.equal(validateProjectReminderBeforeDispatch({
    project: rescheduled, preference: preferenceNow, reminder: row, now: planned.scheduledAt
  }).code, 'PROJECT_REMINDER_NO_LONGER_VALID');
});
