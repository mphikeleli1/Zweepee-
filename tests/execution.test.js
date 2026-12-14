import test from 'node:test';
import assert from 'node:assert/strict';
import { ConnectorRegistry, ExecutionService, MemoryExecutionStore, EXECUTION_STATES } from '../src/execution/index.js';

function setup(overrides = {}) {
  const calls = { execute: 0, verify: 0 };
  const adapter = {
    async prepare(input) { return { preview: { summary: 'Review before submission' }, operation: { payload: input } }; },
    async execute(operation, context) {
      calls.execute++;
      assert.equal(context.idempotencyKey, context.executionId);
      return { providerOperationId: 'provider-123' };
    },
    async verify() { calls.verify++; return { verified: true, evidence: { receipt: 'receipt-123' } }; },
    ...overrides
  };
  const registry = new ConnectorRegistry().register({
    provider: 'test-provider',
    domains: ['email', 'calendar', 'documents', 'bookings', 'applications', 'forms'],
    adapter
  });
  let id = 0;
  return {
    calls,
    service: new ExecutionService({
      registry, store: new MemoryExecutionStore(), idFactory: () => 'exec-' + (++id)
    })
  };
}

test('prepare has no side effects; explicit approval executes and verifies', async () => {
  const { service, calls } = setup();
  const item = await service.prepare({
    userId: 'u1', provider: 'test-provider', domain: 'applications',
    action: 'submit', input: { vacancyId: 'job-1' }
  });
  assert.equal(item.state, EXECUTION_STATES.PREPARED);
  assert.equal(calls.execute, 0);
  await assert.rejects(service.approveAndExecute({
    executionId: item.id, userId: 'u1', approval: false, previewVersion: item.previewVersion
  }), /EXPLICIT_APPROVAL_REQUIRED/);
  const result = await service.approveAndExecute({
    executionId: item.id, userId: 'u1', approval: true, previewVersion: item.previewVersion
  });
  assert.equal(result.state, EXECUTION_STATES.SUCCEEDED);
  assert.equal(calls.execute, 1);
  assert.equal(calls.verify, 1);
  assert.deepEqual(result.evidence, { receipt: 'receipt-123' });
});

test('repeated approval does not repeat a completed provider action', async () => {
  const { service, calls } = setup();
  const item = await service.prepare({
    userId: 'u1', provider: 'test-provider', domain: 'email',
    action: 'send', input: { to: 'a@example.com' }
  });
  await service.approveAndExecute({ executionId: item.id, userId: 'u1', approval: true, previewVersion: item.previewVersion });
  const repeated = await service.approveAndExecute({ executionId: item.id, userId: 'u1', approval: true, previewVersion: item.previewVersion });
  assert.equal(repeated.state, EXECUTION_STATES.SUCCEEDED);
  assert.equal(calls.execute, 1);
});

test('unverified action is UNKNOWN, never SUCCESS, and retains provider evidence', async () => {
  const { service } = setup({ async verify() { return { verified: false, evidence: { fileId: 'drive-file-1', mimeType: 'application/vnd.google-apps.folder' } }; } });
  const item = await service.prepare({
    userId: 'u1', provider: 'test-provider', domain: 'bookings',
    action: 'book', input: { slot: 'slot-1' }
  });
  const result = await service.approveAndExecute({ executionId: item.id, userId: 'u1', approval: true, previewVersion: item.previewVersion });
  assert.equal(result.state, EXECUTION_STATES.UNKNOWN);
  assert.deepEqual(result.evidence, { fileId: 'drive-file-1', mimeType: 'application/vnd.google-apps.folder' });
  assert.deepEqual(result.verificationResult, { verified: false });
});

test('users cannot inspect another user execution', async () => {
  const { service } = setup();
  const item = await service.prepare({
    userId: 'u1', provider: 'test-provider', domain: 'documents',
    action: 'create', input: { title: 'CV' }
  });
  await assert.rejects(service.get({ executionId: item.id, userId: 'u2' }), /EXECUTION_NOT_FOUND/);
});

test('verification exceptions retain submission and a safe provider error code', async () => {
  const { service } = setup({
    async verify() {
      const error = new Error('sensitive provider response must not be stored');
      error.code = 'GOOGLE_API_FILE_NOT_FOUND';
      throw error;
    }
  });
  const item = await service.prepare({
    userId: 'u1', provider: 'test-provider', domain: 'documents',
    action: 'create', input: { title: 'Client contracts' }
  });
  const result = await service.approveAndExecute({
    executionId: item.id, userId: 'u1', approval: true, previewVersion: item.previewVersion
  });
  assert.equal(result.state, EXECUTION_STATES.UNKNOWN);
  assert.equal(result.errorCode, 'GOOGLE_API_FILE_NOT_FOUND');
  assert.deepEqual(result.evidence, {
    submission: { providerOperationId: 'provider-123' },
    verificationFailed: true
  });
  assert.equal(JSON.stringify(result).includes('sensitive provider response'), false);
});

test('declining a prepared action atomically revokes it and blocks a later YES', async () => {
  const { service, calls } = setup();
  const item = await service.prepare({
    userId: 'u1', provider: 'test-provider', domain: 'email',
    action: 'send', input: { to: 'private@example.com' }
  });
  const cancelled = await service.cancelPrepared({
    executionId: item.id, userId: 'u1', previewVersion: item.previewVersion
  });
  assert.equal(cancelled.state, EXECUTION_STATES.FAILED);
  assert.equal(cancelled.errorCode, 'USER_CANCELLED_BEFORE_SUBMISSION');
  const replay = await service.approveAndExecute({
    executionId: item.id, userId: 'u1', approval: true, previewVersion: item.previewVersion
  });
  assert.equal(replay.state, EXECUTION_STATES.FAILED);
  assert.equal(calls.execute, 0);
});

test('a different WhatsApp user cannot cancel another users prepared action', async () => {
  const { service } = setup();
  const item = await service.prepare({
    userId: 'u1', provider: 'test-provider', domain: 'email',
    action: 'send', input: { to: 'private@example.com' }
  });
  await assert.rejects(service.cancelPrepared({
    executionId: item.id, userId: 'u2', previewVersion: item.previewVersion
  }), /EXECUTION_NOT_FOUND/);
});
