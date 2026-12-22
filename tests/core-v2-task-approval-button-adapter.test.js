import test from 'node:test';
import assert from 'node:assert/strict';
import { createTaskApprovalButtonAdapter } from '../src/core/transport/taskApprovalButtonAdapter.js';

const approval = {
  schemaVersion: 1, approvalId: 'approval_reference_123456',
  actorId: 'actor-1', taskId: 'task-1',
  actionId: 'google:drive:create', status: 'PENDING'
};
const task = {
  schemaVersion: 1, taskId: 'task-1', actorId: 'actor-1',
  status: 'AWAITING_APPROVAL', approvalId: approval.approvalId,
  executionId: 'execution-1', preparedActionRef: approval.actionId
};
const envelope = (buttonId) => ({
  schemaVersion: '2.0', provider: 'META_WEBHOOK', eventId: 'wamid-1',
  actorId: 'actor-1', receivedAt: 100,
  authenticatedRecipientPhone: '27821234567',
  content: { type: 'BUTTON', buttonId }
});
const makeAdapter = ({ storedApproval = approval, storedTask = task, execute, recover, owner } = {}) =>
  createTaskApprovalButtonAdapter({
    approvalStore: { async get(actorId, id) { return actorId === storedApproval.actorId && id === storedApproval.approvalId ? storedApproval : null; } },
    taskStore: { async get(actorId, id) { return actorId === storedTask.actorId && id === storedTask.taskId ? storedTask : null; } },
    executeTaskAction: execute || (async (input) => ({ ok: true, outcome: 'EXECUTED', input })),
    recoverTaskAction: recover || (async (input) => ({ ok: true, outcome: 'RECOVERED', input })),
    assertWriteOwnership: owner
  });

test('structured approval button resolves actor-owned approval and uses stored task binding', async () => {
  let invoked;
  const adapter = makeAdapter({ execute: async (input) => { invoked = input; return { ok: true, outcome: 'EXECUTED' }; } });
  const result = await adapter.handle({ envelope: envelope('core:v1:approve:approval_reference_123456'), actorId: 'actor-1', now: 200 });
  assert.equal(result.outcome, 'EXECUTED');
  assert.deepEqual(invoked, { actorId: 'actor-1', taskId: 'task-1', approvalId: approval.approvalId, now: 200, deliveryContext: { provider: 'META_WEBHOOK', inboundEventId: 'wamid-1', recipient: '27821234567' } });
});

test('approval button refuses execution when authenticated recipient context is absent', async () => {
  let calls = 0;
  const adapter = makeAdapter({ execute: async () => { calls += 1; return { ok: true }; } });
  const untrustedEnvelope = { ...envelope('core:v1:approve:approval_reference_123456') };
  delete untrustedEnvelope.authenticatedRecipientPhone;
  const result = await adapter.handle({ envelope: untrustedEnvelope, actorId: 'actor-1' });
  assert.equal(result.code, 'AUTHENTICATED_RESPONSE_DELIVERY_CONTEXT_REQUIRED');
  assert.equal(calls, 0);
});

test('approval button cannot select another actor approval or inject a task ID', async () => {
  let calls = 0;
  const adapter = makeAdapter({ execute: async () => { calls += 1; return { ok: true }; } });
  const wrongActor = await adapter.handle({ envelope: envelope('core:v1:approve:approval_reference_123456'), actorId: 'actor-2' });
  const injected = await adapter.handle({ envelope: envelope('core:v1:approve:approval_reference_123456:task-evil'), actorId: 'actor-1' });
  assert.equal(wrongActor.code, 'APPROVAL_NOT_FOUND');
  assert.equal(injected.code, 'APPROVAL_BUTTON_REFERENCE_INVALID');
  assert.equal(calls, 0);
});

test('approval button fails closed when task and approval bindings differ', async () => {
  let calls = 0;
  const mismatched = { ...task, executionId: '' };
  const adapter = makeAdapter({ storedTask: mismatched, execute: async () => { calls += 1; return { ok: true }; } });
  const result = await adapter.handle({ envelope: envelope('core:v1:approve:approval_reference_123456'), actorId: 'actor-1' });
  assert.equal(result.code, 'TASK_APPROVAL_BINDING_MISMATCH');
  assert.equal(calls, 0);
});

test('approval button recovery resumes an exact consumed approval without a second approval path', async () => {
  let executed = 0;
  const adapter = makeAdapter({
    storedApproval: { ...approval, status: 'CONSUMED' },
    execute: async () => { executed += 1; return { ok: true }; }
  });
  const result = await adapter.handle({ envelope: envelope('core:v1:approve:approval_reference_123456'), actorId: 'actor-1' });
  assert.equal(result.ok, true);
  assert.equal(executed, 1);
});

test('approval button rechecks sender ownership before reading approval records', async () => {
  let reads = 0;
  const adapter = createTaskApprovalButtonAdapter({
    approvalStore: { async get() { reads += 1; return approval; } },
    taskStore: { async get() { return task; } },
    executeTaskAction: async () => ({ ok: true }),
    recoverTaskAction: async () => ({ ok: true }),
    assertWriteOwnership: async () => { throw new Error('lost'); }
  });
  const result = await adapter.handle({ envelope: envelope('core:v1:approve:approval_reference_123456'), actorId: 'actor-1' });
  assert.equal(result.code, 'WHATSAPP_SENDER_OWNERSHIP_LOST');
  assert.equal(reads, 0);
});
