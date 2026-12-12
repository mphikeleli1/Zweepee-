import test from 'node:test';
import assert from 'node:assert/strict';
import { ConnectorRegistry, ExecutionService, MemoryExecutionStore, EXECUTION_STATES } from '../src/execution/index.js';
import { D1ExecutionStore } from '../src/execution/d1Store.js';

function setup(overrides = {}, clock = () => new Date().toISOString()) {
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
      registry, store: new MemoryExecutionStore(), idFactory: () => 'exec-' + (++id), clock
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


test('prepared external action approval expires and cannot execute later', async () => {
  let now = '2026-12-12T00:00:00.000Z';
  const { service, calls } = setup({}, () => now);
  const item = await service.prepare({
    userId: 'u1', provider: 'test-provider', domain: 'applications',
    action: 'submit', input: { vacancyId: 'job-expiring' }
  });
  assert.equal(item.expiresAt, '2026-12-12T00:10:00.000Z');
  now = '2026-12-12T00:10:00.000Z';
  const result = await service.approveAndExecute({
    executionId: item.id, userId: 'u1', approval: true, previewVersion: item.previewVersion
  });
  assert.equal(result.state, EXECUTION_STATES.FAILED);
  assert.equal(result.errorCode, 'APPROVAL_EXPIRED');
  assert.equal(calls.execute, 0);
});


test('D1 execution store persists expiry and enforces it in the atomic approval claim', async () => {
  const statements = [];
  const row = {
    id: 'exec-d1', user_id: '27820000001', provider: 'test-provider', domain: 'email',
    action: 'send', account_id: null, state: 'PREPARED', preview_version: 1,
    preview_json: null, operation_json: null, submission_json: null, evidence_json: null,
    error_code: null, created_at: '2027-01-01T00:00:00.000Z',
    updated_at: '2027-01-01T00:00:00.000Z',
    expires_at: '2027-01-01T00:10:00.000Z'
  };
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          const statement = {
            sql, args,
            async run() { return { meta: { changes: 1 } }; },
            async first() { return row; }
          };
          statements.push(statement);
          return statement;
        }
      };
    },
    async batch(batchStatements) {
      statements.push(...batchStatements);
      return batchStatements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const store = new D1ExecutionStore(db, 'x'.repeat(32));
  await store.create({
    id: 'exec-d1', userId: '27820000001', provider: 'test-provider', domain: 'email',
    action: 'send', accountId: null, state: 'PREPARED', previewVersion: 1,
    preview: null, operation: null, submission: null, evidence: null,
    errorCode: null, createdAt: row.created_at, updatedAt: row.updated_at,
    expiresAt: row.expires_at
  });
  const executionInsert = statements.find((entry) => entry.sql.includes('INSERT INTO mrai_executions'));
  assert.ok(executionInsert, 'execution row must be inserted after its approval reservation');
  assert.match(executionInsert.sql, /created_at,updated_at,expires_at/);
  assert.equal(executionInsert.args[15], row.expires_at);

  const loaded = await store.get('exec-d1');
  assert.equal(loaded.expiresAt, row.expires_at);

  assert.equal(await store.compareAndSet('exec-d1', 'PREPARED', {
    state: 'APPROVED', approvedAt: '2027-01-01T00:09:59.999Z',
    updatedAt: '2027-01-01T00:09:59.999Z'
  }), true);
  const atomicApprovalUpdate = statements.find((entry) =>
    entry.sql.includes('UPDATE mrai_executions') && entry.sql.includes('mrai_action_approval_locks'));
  const consumedLock = statements.find((entry) => entry.sql.includes('DELETE FROM mrai_action_approval_locks') && entry.sql.includes('approval_id = ?') && entry.sql.includes('action = ?'));
  assert.match(atomicApprovalUpdate.sql, /expires_at IS NOT NULL AND expires_at > \\?/);
  assert.match(atomicApprovalUpdate.sql, /action = \\?/);
  assert.match(consumedLock.sql, /action = \\?/);
  assert.match(consumedLock.sql, /state = 'APPROVED'/);
  assert.equal(atomicApprovalUpdate.args[19], Date.parse('2027-01-01T00:09:59.999Z'));
  assert.match(atomicApprovalUpdate.sql, /preview_json IS \?/);
  assert.match(atomicApprovalUpdate.sql, /operation_json IS \?/);
  assert.match(atomicApprovalUpdate.sql, /preview_version = \?/);
  assert.equal(atomicApprovalUpdate.args[12], row.preview_json);
  assert.equal(atomicApprovalUpdate.args[13], row.operation_json);
  assert.ok(consumedLock);
});
