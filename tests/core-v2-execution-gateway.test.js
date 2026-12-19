import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareCoreAction, executeCoreAction } from '../src/core/execution/executionGateway.js';
import { isVerifiedCompletionEvidence } from '../src/core/execution/completionEvidence.js';

function memoryApprovalStore() {
  const records = new Map();
  return {
    async insert(record) {
      const key = record.actorId + ':' + record.approvalId;
      if (records.has(key)) return false;
      records.set(key, structuredClone(record));
      return true;
    },
    async get(actorId, approvalId) {
      const item = records.get(actorId + ':' + approvalId);
      return item ? structuredClone(item) : null;
    },
    async compareAndSwap(actorId, approvalId, version, next) {
      const key = actorId + ':' + approvalId;
      const current = records.get(key);
      if (!current || current.version !== version || current.status !== 'PENDING') return false;
      records.set(key, structuredClone(next));
      return true;
    }
  };
}

function executionService(overrides = {}) {
  const items = new Map();
  let executes = 0;
  const service = {
    items,
    get executes() { return executes; },
    store: {
      async get(id) { return items.has(id) ? structuredClone(items.get(id)) : null; }
    },
    async prepare(input) {
      const item = {
        id: input.executionId || 'execution-1',
        userId: input.userId,
        provider: input.provider,
        domain: input.domain,
        action: input.action,
        accountId: input.accountId || 'account-1',
        state: 'PREPARED',
        previewVersion: 1,
        preview: { to: 'client@example.com', subject: 'Quote', body: 'Approved quote' },
        operation: { recipient: 'client@example.com', documentId: 'doc-1', send: true, payload: input.input || {} }
      };
      const existing = items.get(item.id);
      if (existing) {
        if (JSON.stringify(existing.operation) !== JSON.stringify(item.operation)) {
          const error = new Error('EXECUTION_IDEMPOTENCY_CONFLICT');
          error.code = 'EXECUTION_IDEMPOTENCY_CONFLICT';
          throw error;
        }
        return { id: existing.id, state: existing.state, previewVersion: existing.previewVersion, preview: existing.preview };
      }
      items.set(item.id, structuredClone(item));
      return { id: item.id, state: item.state, previewVersion: item.previewVersion, preview: item.preview };
    },
    async approveAndExecute({ executionId, userId, approval, previewVersion }) {
      executes += 1;
      if (overrides.throwOnExecute) throw new Error('provider timeout');
      const item = items.get(executionId);
      assert.equal(item.userId, userId);
      assert.equal(approval, true);
      assert.equal(previewVersion, item.previewVersion);
      const result = { ...item, state: overrides.state || 'SUCCEEDED', evidence: overrides.evidence || null };
      items.set(executionId, structuredClone(result));
      return result;
    }
  };
  return service;
}

test('prepares an action without executing and creates an approval bound to exact preview and payload', async () => {
  const service = executionService();
  const approvalStore = memoryApprovalStore();
  const result = await prepareCoreAction({
    executionService: service,
    approvalStore,
    actorId: 'wa:1',
    taskId: 'task-1',
    approvalId: 'approval-1',
    expiresAt: 500,
    provider: 'google-workspace',
    domain: 'email',
    action: 'send',
    input: { email: 'client@example.com' },
    now: 100
  });
  assert.equal(result.ok, true);
  assert.equal(result.execution.state, 'PREPARED');
  assert.equal(service.executes, 0);
  assert.equal(result.approval.actionId, 'google-workspace:email:send');
  assert.equal(result.approval.payloadHash.length, 64);
  assert.equal(result.approval.previewHash.length, 64);
});

test('executes only after consuming the exact task/action/target/payload approval', async () => {
  const service = executionService();
  const approvalStore = memoryApprovalStore();
  const prepared = await prepareCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-1',
    approvalId: 'approval-1', expiresAt: 500, provider: 'google-workspace',
    domain: 'email', action: 'send', input: {}, now: 100
  });
  const wrongTask = await executeCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-2',
    executionId: 'execution-1', approvalId: 'approval-1', now: 200
  });
  assert.equal(wrongTask.code, 'APPROVAL_BINDING_MISMATCH');
  assert.equal(service.executes, 0);

  const sent = await executeCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-1',
    executionId: 'execution-1', approvalId: 'approval-1', now: 200
  });
  assert.equal(sent.ok, true);
  assert.equal(sent.outcome, 'VERIFIED_SUCCESS');
  assert.equal(service.executes, 1);
});

test('changed provider payload after preview invalidates the approval', async () => {
  const service = executionService();
  const approvalStore = memoryApprovalStore();
  await prepareCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-1',
    approvalId: 'approval-1', expiresAt: 500, provider: 'google-workspace',
    domain: 'email', action: 'send', input: {}, now: 100
  });
  const item = service.items.get('execution-1');
  item.operation.recipient = 'attacker@example.com';
  service.items.set('execution-1', item);
  const result = await executeCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-1',
    executionId: 'execution-1', approvalId: 'approval-1', now: 200
  });
  assert.equal(result.code, 'APPROVAL_BINDING_MISMATCH');
  assert.equal(service.executes, 0);
});

test('uncertain execution is not retried after the approval is consumed', async () => {
  const service = executionService({ throwOnExecute: true });
  const approvalStore = memoryApprovalStore();
  await prepareCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-1',
    approvalId: 'approval-1', expiresAt: 500, provider: 'google-workspace',
    domain: 'email', action: 'send', input: {}, now: 100
  });
  const result = await executeCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-1',
    executionId: 'execution-1', approvalId: 'approval-1', now: 200
  });
  assert.equal(result.code, 'EXECUTION_OUTCOME_UNCERTAIN');
  assert.equal(result.retryAllowed, false);
  const replay = await executeCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-1',
    executionId: 'execution-1', approvalId: 'approval-1', now: 201
  });
  assert.equal(replay.code, 'APPROVAL_NOT_PENDING');
  assert.equal(service.executes, 1);
});

test('never executes if preparation or approval persistence is unavailable', async () => {
  const service = executionService();
  const result = await prepareCoreAction({
    executionService: service, approvalStore: null, actorId: 'wa:1', taskId: 'task-1',
    approvalId: 'approval-1', expiresAt: 500, provider: 'google-workspace',
    domain: 'email', action: 'send', input: {}, now: 100
  });
  assert.equal(result.ok, false);
  assert.equal(service.executes, 0);
});


test('issues task-bound completion proof only from provider-verified receipt evidence', async () => {
  const service = executionService({ evidence: { reference: 'provider-receipt-77' } });
  const approvalStore = memoryApprovalStore();
  await prepareCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-verified',
    approvalId: 'approval-verified', expiresAt: 500, provider: 'google-workspace',
    domain: 'email', action: 'send', input: {}, now: 100
  });
  const result = await executeCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-verified',
    executionId: 'execution-1', approvalId: 'approval-verified', now: 200
  });
  assert.equal(result.outcome, 'VERIFIED_SUCCESS');
  assert.equal(isVerifiedCompletionEvidence(result.completionEvidence, 'task-verified'), true);
  assert.equal(isVerifiedCompletionEvidence(result.completionEvidence, 'another-task'), false);
});

test('does not issue completion proof when provider verification has no receipt reference', async () => {
  const service = executionService({ evidence: { verified: true } });
  const approvalStore = memoryApprovalStore();
  await prepareCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-no-receipt',
    approvalId: 'approval-no-receipt', expiresAt: 500, provider: 'google-workspace',
    domain: 'email', action: 'send', input: {}, now: 100
  });
  const result = await executeCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-no-receipt',
    executionId: 'execution-1', approvalId: 'approval-no-receipt', now: 200
  });
  assert.equal(result.outcome, 'VERIFIED_SUCCESS');
  assert.equal(result.completionEvidence, null);
});


test('sender ownership loss blocks external preparation and provider execution', async () => {
  const service = executionService();
  const approvalStore = memoryApprovalStore();
  let ownsSender = true;
  const assertWriteOwnership = async () => {
    if (!ownsSender) throw new Error('SENDER_LOCK_LOST');
  };
  const prepared = await prepareCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-fenced',
    approvalId: 'approval-fenced', expiresAt: 500, provider: 'google-workspace',
    domain: 'email', action: 'send', input: {}, assertWriteOwnership, now: 100
  });
  assert.equal(prepared.ok, true);
  ownsSender = false;
  const stalePreparation = await prepareCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-stale',
    approvalId: 'approval-stale', expiresAt: 500, provider: 'google-workspace',
    domain: 'email', action: 'send', input: {}, assertWriteOwnership, now: 101
  });
  assert.equal(stalePreparation.code, 'SENDER_OWNERSHIP_LOST');
  assert.equal(service.items.size, 1);
  const executed = await executeCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-fenced',
    executionId: 'execution-1', approvalId: 'approval-fenced', assertWriteOwnership, now: 200
  });
  assert.equal(executed.code, 'SENDER_OWNERSHIP_LOST');
  assert.equal(service.executes, 0);
});


test('sender lease loss after one-shot approval consumption blocks provider side effect', async () => {
  const service = executionService();
  const approvalStore = memoryApprovalStore();
  let ownershipChecks = 0;
  const assertWriteOwnership = async () => {
    ownershipChecks += 1;
    if (ownershipChecks > 1) throw new Error('SENDER_LOCK_LOST');
  };
  const prepared = await prepareCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-race',
    approvalId: 'approval-race', expiresAt: 500, provider: 'google-workspace',
    domain: 'email', action: 'send', input: {}, assertWriteOwnership, now: 100
  });
  assert.equal(prepared.ok, true);
  // The first execute check occurs before approval consumption; the second
  // occurs after consumption and immediately before provider execution.
  const executed = await executeCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-race',
    executionId: 'execution-1', approvalId: 'approval-race',
    assertWriteOwnership: async () => {
      ownershipChecks += 1;
      if (ownershipChecks > 2) throw new Error('SENDER_LOCK_LOST');
    },
    now: 200
  });
  assert.equal(executed.code, 'SENDER_OWNERSHIP_LOST');
  assert.equal(service.executes, 0);
  const replay = await executeCoreAction({
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-race',
    executionId: 'execution-1', approvalId: 'approval-race', now: 201
  });
  assert.equal(replay.code, 'APPROVAL_NOT_PENDING');
  assert.equal(service.executes, 0);
});


test('replaying Core action preparation reuses the exact execution and pending approval', async () => {
  const service = executionService();
  const approvalStore = memoryApprovalStore();
  const input = {
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-project-1',
    approvalId: 'approval-project-1', executionId: 'execution-project-1',
    expiresAt: 500, provider: 'core-projects', domain: 'other',
    action: 'project.command.apply', input: { projectId: 'project-1', command: { type: 'WORK_ITEM_CREATE' } }, now: 100
  };
  const first = await prepareCoreAction(input);
  const replay = await prepareCoreAction(input);
  assert.equal(first.ok, true);
  assert.equal(replay.ok, true);
  assert.equal(replay.execution.id, first.execution.id);
  assert.equal(approvalStore.records.size, 1);
  assert.equal(service.items.size, 1);
});

test('replaying a Core execution ID with a changed payload is rejected', async () => {
  const service = executionService();
  const approvalStore = memoryApprovalStore();
  const base = {
    executionService: service, approvalStore, actorId: 'wa:1', taskId: 'task-project-2',
    approvalId: 'approval-project-2', executionId: 'execution-project-2',
    expiresAt: 500, provider: 'core-projects', domain: 'other',
    action: 'project.command.apply', input: { projectId: 'project-1', command: { title: 'Original' } }, now: 100
  };
  assert.equal((await prepareCoreAction(base)).ok, true);
  const changed = await prepareCoreAction({ ...base, input: { projectId: 'project-1', command: { title: 'Changed' } } });
  assert.equal(changed.ok, false);
  assert.equal(changed.code, 'EXECUTION_IDEMPOTENCY_CONFLICT');
});
