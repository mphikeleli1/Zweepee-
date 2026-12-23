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


test('unknown execution is reconciled as already completed without resubmission', async () => {
  let executions = 0;
  const adapter = {
    supportsIdempotencyKey: true,
    async prepare() { return { preview: { action: 'Send email' }, operation: { payload: 'email' } }; },
    async execute() { executions++; throw new Error('connection lost after provider accepted request'); },
    async lookupByIdempotencyKey(operation, context) {
      assert.equal(context.idempotencyKey, context.executionId);
      return { status: 'FOUND', submission: { providerMessageId: 'mail-123' } };
    },
    async verify(submission) {
      return { verified: submission.providerMessageId === 'mail-123', evidence: { providerMessageId: submission.providerMessageId } };
    }
  };
  const registry = new ConnectorRegistry().register({ provider: 'mail-provider', domains: ['email'], adapter });
  const service = new ExecutionService({ registry, store: new MemoryExecutionStore(), idFactory: () => 'mail-exec-1' });
  const item = await service.prepare({ userId: 'u1', provider: 'mail-provider', domain: 'email', action: 'send', input: {} });
  const uncertain = await service.approveAndExecute({ executionId: item.id, userId: 'u1', approval: true, previewVersion: item.previewVersion });
  assert.equal(uncertain.state, EXECUTION_STATES.UNKNOWN);
  const recovered = await service.recoverUnknown({ executionId: item.id, userId: 'u1' });
  assert.equal(recovered.state, EXECUTION_STATES.SUCCEEDED);
  assert.equal(executions, 1);
});

test('unknown execution is retried only after provider proves absence and deduplicates the same key', async () => {
  const keys = [];
  let lookups = 0;
  const adapter = {
    supportsIdempotencyKey: true,
    async prepare() { return { preview: { action: 'Create event' }, operation: { payload: 'event' } }; },
    async execute(operation, context) {
      keys.push(context.idempotencyKey);
      if (keys.length === 1) throw new Error('network dropped before provider acceptance');
      return { eventId: 'event-1' };
    },
    async lookupByIdempotencyKey(operation, context) {
      lookups++;
      assert.equal(context.idempotencyKey, 'event-exec-1');
      return { status: 'NOT_FOUND', definitive: true };
    },
    async verify(submission) { return { verified: submission.eventId === 'event-1' }; }
  };
  const registry = new ConnectorRegistry().register({ provider: 'calendar-provider', domains: ['calendar'], adapter });
  const service = new ExecutionService({ registry, store: new MemoryExecutionStore(), idFactory: () => 'event-exec-1' });
  const item = await service.prepare({ userId: 'u1', provider: 'calendar-provider', domain: 'calendar', action: 'create', input: {} });
  assert.equal((await service.approveAndExecute({ executionId: item.id, userId: 'u1', approval: true, previewVersion: item.previewVersion })).state, EXECUTION_STATES.UNKNOWN);
  const recovered = await service.recoverUnknown({ executionId: item.id, userId: 'u1' });
  assert.equal(recovered.state, EXECUTION_STATES.SUCCEEDED);
  assert.equal(lookups, 1);
  assert.deepEqual(keys, ['event-exec-1', 'event-exec-1']);
});

test('unknown execution remains blocked when provider cannot prove whether it acted', async () => {
  let executions = 0;
  const adapter = {
    async prepare() { return { preview: { action: 'Book' }, operation: { payload: 'booking' } }; },
    async execute() { executions++; throw new Error('timeout'); },
    async verify() { return { verified: false }; }
  };
  const registry = new ConnectorRegistry().register({ provider: 'booking-provider', domains: ['bookings'], adapter });
  const service = new ExecutionService({ registry, store: new MemoryExecutionStore(), idFactory: () => 'booking-exec-1' });
  const item = await service.prepare({ userId: 'u1', provider: 'booking-provider', domain: 'bookings', action: 'book', input: {} });
  await service.approveAndExecute({ executionId: item.id, userId: 'u1', approval: true, previewVersion: item.previewVersion });
  const recovered = await service.recoverUnknown({ executionId: item.id, userId: 'u1' });
  assert.equal(recovered.state, EXECUTION_STATES.UNKNOWN);
  assert.equal(executions, 1);
});


test('recovery lease prevents concurrent workers', async () => {
  let lookups = 0, unblock;
  const gate = new Promise(resolve => { unblock = resolve; });
  const adapter = {
    supportsIdempotencyKey: true,
    async prepare() { return { preview: { action: 'Create event' }, operation: { eventId: 'event-1' } }; },
    async execute() { throw new Error('lost response'); },
    async lookupByIdempotencyKey() { lookups++; await gate; return { status: 'FOUND', submission: { eventId: 'event-1' } }; },
    async verify() { return { verified: true }; }
  };
  const store = new MemoryExecutionStore();
  const registry = new ConnectorRegistry().register({ provider: 'calendar', domains: ['calendar'], adapter });
  const service = new ExecutionService({ registry, store, idFactory: (() => { let n = 0; return () => 'token-' + (++n); })() });
  const item = await service.prepare({ userId: 'u1', provider: 'calendar', domain: 'calendar', action: 'create', input: {} });
  await service.approveAndExecute({ executionId: item.id, userId: 'u1', approval: true, previewVersion: item.previewVersion });
  const first = service.recoverUnknown({ executionId: item.id, userId: 'u1' });
  await new Promise(resolve => setImmediate(resolve));
  const second = await service.recoverUnknown({ executionId: item.id, userId: 'u1' });
  assert.equal(second.state, EXECUTION_STATES.UNKNOWN);
  assert.equal(lookups, 1);
  unblock();
  assert.equal((await first).state, EXECUTION_STATES.SUCCEEDED);
  assert.equal(lookups, 1);
});

test('expired recovery lease can be reclaimed after a crashed worker', async () => {
  let now = '2026-12-16T10:00:00.000Z', lookups = 0;
  const adapter = {
    supportsIdempotencyKey: true,
    async prepare() { return { preview: { action: 'Create event' }, operation: { eventId: 'event-2' } }; },
    async execute() { throw new Error('lost response'); },
    async lookupByIdempotencyKey() { lookups++; return { status: 'FOUND', submission: { eventId: 'event-2' } }; },
    async verify() { return { verified: true }; }
  };
  const store = new MemoryExecutionStore();
  const registry = new ConnectorRegistry().register({ provider: 'calendar', domains: ['calendar'], adapter });
  const service = new ExecutionService({ registry, store, clock: () => now, idFactory: () => 'new-worker-token' });
  const item = await service.prepare({ userId: 'u1', provider: 'calendar', domain: 'calendar', action: 'create', input: {} });
  await service.approveAndExecute({ executionId: item.id, userId: 'u1', approval: true, previewVersion: item.previewVersion });
  assert.equal(await store.claimRecovery(item.id, EXECUTION_STATES.UNKNOWN, 'crashed-worker-token', now, '2026-12-16T10:05:00.000Z'), true);
  assert.equal((await service.recoverUnknown({ executionId: item.id, userId: 'u1' })).state, EXECUTION_STATES.UNKNOWN);
  assert.equal(lookups, 0);
  now = '2026-12-16T10:05:01.000Z';
  assert.equal((await service.recoverUnknown({ executionId: item.id, userId: 'u1' })).state, EXECUTION_STATES.SUCCEEDED);
  assert.equal(lookups, 1);
});


test('APPROVED execution interrupted before provider call is recovered by provider lookup', async () => {
  let executeCalls = 0, lookups = 0, verifies = 0;
  const adapter = {
    supportsIdempotencyKey: true,
    async prepare() { return { preview: { action: 'Send' }, operation: { body: 'hello' } }; },
    async execute() { executeCalls++; return { id: 'new-submission' }; },
    async lookupByIdempotencyKey() { lookups++; return { status: 'FOUND', submission: { id: 'original-submission' } }; },
    async verify(submission) { verifies++; return { verified: submission.id === 'original-submission', evidence: { id: submission.id } }; }
  };
  const store = new MemoryExecutionStore();
  const registry = new ConnectorRegistry().register({ provider: 'mail', domains: ['email'], adapter });
  const service = new ExecutionService({ registry, store, idFactory: () => 'approved-recovery-token' });
  const item = await service.prepare({ userId: 'u1', provider: 'mail', domain: 'email', action: 'send', input: {} });
  await store.compareAndSet(item.id, EXECUTION_STATES.PREPARED, { state: EXECUTION_STATES.APPROVED });
  const recovered = await service.recoverUnknown({ executionId: item.id, userId: 'u1' });
  assert.equal(recovered.state, EXECUTION_STATES.SUCCEEDED);
  assert.equal(lookups, 1);
  assert.equal(executeCalls, 0);
  assert.equal(verifies, 1);
});

test('SUBMITTED execution interrupted before verification verifies its durable submission without resubmitting', async () => {
  let executeCalls = 0, lookups = 0, verifies = 0;
  const adapter = {
    supportsIdempotencyKey: true,
    async prepare() { return { preview: { action: 'Create event' }, operation: { event: 'meeting' } }; },
    async execute() { executeCalls++; return { id: 'unexpected' }; },
    async lookupByIdempotencyKey() { lookups++; return { status: 'NOT_FOUND', definitive: true }; },
    async verify(submission) { verifies++; return { verified: submission.id === 'persisted-submission', evidence: { id: submission.id } }; }
  };
  const store = new MemoryExecutionStore();
  const registry = new ConnectorRegistry().register({ provider: 'calendar', domains: ['calendar'], adapter });
  const service = new ExecutionService({ registry, store, idFactory: () => 'submitted-recovery-token' });
  const item = await service.prepare({ userId: 'u1', provider: 'calendar', domain: 'calendar', action: 'create', input: {} });
  await store.compareAndSet(item.id, EXECUTION_STATES.PREPARED, { state: EXECUTION_STATES.APPROVED });
  await store.compareAndSet(item.id, EXECUTION_STATES.APPROVED, {
    state: EXECUTION_STATES.SUBMITTED, submission: { id: 'persisted-submission' }
  });
  const recovered = await service.recoverUnknown({ executionId: item.id, userId: 'u1' });
  assert.equal(recovered.state, EXECUTION_STATES.SUCCEEDED);
  assert.equal(lookups, 0);
  assert.equal(executeCalls, 0);
  assert.equal(verifies, 1);
});

test('APPROVED execution is resubmitted only after definitive absence using the same key', async () => {
  const keys = [];
  let lookups = 0, executionId = null;
  const adapter = {
    supportsIdempotencyKey: true,
    async prepare() { return { preview: { action: 'Send' }, operation: { body: 'hello' } }; },
    async execute(operation, context) { keys.push(context.idempotencyKey); return { id: 'resubmitted' }; },
    async lookupByIdempotencyKey(operation, context) {
      lookups++;
      assert.equal(context.idempotencyKey, executionId);
      return { status: 'NOT_FOUND', definitive: true };
    },
    async verify(submission) { return { verified: submission.id === 'resubmitted' }; }
  };
  const store = new MemoryExecutionStore();
  const registry = new ConnectorRegistry().register({ provider: 'mail', domains: ['email'], adapter });
  const service = new ExecutionService({ registry, store, idFactory: () => 'recovery-token' });
  const item = await service.prepare({ userId: 'u1', provider: 'mail', domain: 'email', action: 'send', input: {} });
  executionId = item.id;
  await store.compareAndSet(item.id, EXECUTION_STATES.PREPARED, { state: EXECUTION_STATES.APPROVED });
  const recovered = await service.recoverUnknown({ executionId: item.id, userId: 'u1' });
  assert.equal(recovered.state, EXECUTION_STATES.SUCCEEDED);
  assert.equal(lookups, 1);
  assert.deepEqual(keys, [item.id]);
});


test('connector registry exposes one authoritative provider/domain capability check', () => {
  const { service } = setup();
  const registry = service.registry;
  assert.equal(registry.has('test-provider', 'applications'), true);
  assert.equal(registry.has('test-provider', 'email'), true);
  assert.equal(registry.has('test-provider', 'payments'), false);
  assert.equal(registry.has('missing-provider', 'applications'), false);
  assert.equal(registry.has('', 'applications'), false);
});


test('connector registry rejects duplicate provider identities instead of silently replacing adapters', () => {
  const first = {
    async prepare() { return { preview: {}, operation: {} }; },
    async execute() { return {}; },
    async verify() { return { verified: true }; }
  };
  const registry = new ConnectorRegistry().register({
    provider: 'single-provider', domains: ['email'], adapter: first
  });
  const replacement = {
    async prepare() { return { preview: {}, operation: {} }; },
    async execute() { return {}; },
    async verify() { return { verified: true }; }
  };
  assert.throws(() => registry.register({
    provider: 'single-provider', domains: ['calendar'], adapter: replacement
  }), /CONNECTOR_PROVIDER_ALREADY_REGISTERED/);
  assert.equal(registry.has('single-provider', 'email'), true);
  assert.equal(registry.has('single-provider', 'calendar'), false);
});

test('connector registry enforces the shared adapter contract and safe provider identity', () => {
  const registry = new ConnectorRegistry();
  assert.throws(() => registry.register({
    provider: 'bad provider', domains: ['email'],
    adapter: { async prepare() {}, async execute() {}, async verify() {} }
  }), /Valid connector provider identity/);
  assert.throws(() => registry.register({
    provider: 'missing-verify', domains: ['email'],
    adapter: { async prepare() {}, async execute() {} }
  }), /shared prepare\/execute\/verify provider contract/);
});
