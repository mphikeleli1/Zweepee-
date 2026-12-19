import test from 'node:test';
import assert from 'node:assert/strict';
import { StitchPaymentExecutionAdapter } from '../src/payments/stitchPaymentExecutionAdapter.js';
import { ConnectorRegistry, ExecutionService, MemoryExecutionStore, EXECUTION_STATES } from '../src/execution/index.js';
import { createUniversalExecutionRuntime } from '../src/execution/runtime.js';
import { prepareCoreAction, executeCoreAction } from '../src/core/execution/executionGateway.js';

function configuredGateway(overrides = {}) {
  const calls = [];
  return {
    calls,
    async sendPayShapRequest(input) {
      calls.push(input);
      return {
        success: true,
        status: 'REQUEST_CREATED',
        providerRequestId: 'stitch-request-1',
        reference: input.sessionRef,
        amountCents: input.amountCents,
        authorizationUrl: 'https://secure.stitch.money/connect/payment-request/request-1',
        ...overrides
      };
    }
  };
}

test('Stitch connector prepares an exact ZAR hosted-payment-request preview without contacting provider', async () => {
  const gateway = configuredGateway();
  const adapter = new StitchPaymentExecutionAdapter({ gateway });
  const prepared = await adapter.prepare({
    amountCents: 12500,
    reference: 'invoice-2026-001',
    description: 'Invoice 001'
  }, { userId: '27820000000', action: 'payment.request' });
  assert.equal(gateway.calls.length, 0);
  assert.equal(prepared.preview.amountCents, 12500);
  assert.equal(prepared.preview.currency, 'ZAR');
  assert.match(prepared.preview.notice, /does not confirm that money has been paid/);
  assert.equal(prepared.operation.kind, 'stitch.payment_request');
});

test('Stitch idempotency reference is stable per payer and invoice without storing bank details', async () => {
  const adapter = new StitchPaymentExecutionAdapter({ gateway:configuredGateway() });
  const input = { amountCents:5000, reference:'invoice-2026-010', description:'Invoice 010' };
  const first = await adapter.prepare(input, { userId:'27820000000', action:'payment.request' });
  const replay = await adapter.prepare(input, { userId:'27820000000', action:'payment.request' });
  const otherPayer = await adapter.prepare(input, { userId:'27820000001', action:'payment.request' });
  const changedAmount = await adapter.prepare({ ...input, amountCents:7500 }, {
    userId:'27820000000', action:'payment.request'
  });
  assert.equal(first.operation.sessionRef, replay.operation.sessionRef);
  assert.notEqual(first.operation.sessionRef, otherPayer.operation.sessionRef);
  assert.notEqual(first.operation.sessionRef, changedAmount.operation.sessionRef,
    'a changed amount must never reuse the original provider idempotency key');
  assert.equal(Object.hasOwn(first.operation, 'userBank'), false);
});

test('Stitch connector rejects unsupported actions, invalid amounts and unsafe references before provider calls', async () => {
  const gateway = configuredGateway();
  const adapter = new StitchPaymentExecutionAdapter({ gateway });
  await assert.rejects(adapter.prepare({amountCents:100,reference:'invoice-001'}, {
    userId:'27820000000', action:'payment.transfer'
  }), /NOT_SUPPORTED/);
  await assert.rejects(adapter.prepare({amountCents:0,reference:'invoice-001'}, {
    userId:'27820000000', action:'payment.request'
  }), /positive amount/);
  await assert.rejects(adapter.prepare({amountCents:100,reference:'bad reference'}, {
    userId:'27820000000', action:'payment.request'
  }), /Invalid payment reference/);
  assert.equal(gateway.calls.length, 0);
});

test('Stitch request uses the universal durable execution and verification lifecycle', async () => {
  const gateway = configuredGateway();
  const adapter = new StitchPaymentExecutionAdapter({ gateway });
  const registry = new ConnectorRegistry().register({
    provider:'stitch-payshap', domains:['commerce'], adapter
  });
  const service = new ExecutionService({
    registry, store:new MemoryExecutionStore(), idFactory:()=>'execution-stitch-1'
  });
  const prepared = await service.prepare({
    userId:'27820000000', provider:'stitch-payshap', domain:'commerce',
    action:'payment.request',
    input:{amountCents:12500,reference:'invoice-2026-001',description:'Invoice 001'}
  });
  assert.equal(prepared.state, EXECUTION_STATES.PREPARED);
  assert.equal(gateway.calls.length, 0);
  const result = await service.approveAndExecute({
    executionId:prepared.id, userId:'27820000000', approval:true,
    previewVersion:prepared.previewVersion
  });
  assert.equal(result.state, EXECUTION_STATES.SUCCEEDED);
  assert.equal(gateway.calls.length, 1);
  assert.equal(result.evidence.status, 'REQUEST_CREATED');
  assert.equal(result.evidence.paymentCompleted, false);
  assert.equal(result.evidence.amountCents, 12500);
  assert.equal(typeof result.evidence.requestId, 'string');
  const repeated = await service.approveAndExecute({
    executionId:prepared.id, userId:'27820000000', approval:true,
    previewVersion:prepared.previewVersion
  });
  assert.equal(repeated.state, EXECUTION_STATES.SUCCEEDED);
  assert.equal(gateway.calls.length, 1);
  assert.equal(adapter.supportsIdempotencyKey, undefined,
    'no automatic recovery/replay is advertised without a provider lookup contract');
});

test('Stitch verification rejects untrusted payment URLs and never reports paid status', async () => {
  const adapter = new StitchPaymentExecutionAdapter({ gateway:configuredGateway() });
  const bad = await adapter.verify({
    provider:'stitch-payment-request', requestId:'request-1',
    reference:'invoice-2026-001', amountCents:12500, currency:'ZAR',
    authorizationUrl:'https://evil.example/pay', status:'REQUEST_CREATED'
  });
  assert.equal(bad.verified, false);
  assert.equal(bad.evidence.paymentCompleted, false);
});

test('universal execution runtime registers Stitch only when all merchant credentials are configured', () => {
  const db = { prepare() {}, batch() {} };
  const disabled = createUniversalExecutionRuntime({
    DB:db, EXECUTION_DATA_ENCRYPTION_KEY:'e'.repeat(40)
  });
  assert.deepEqual(disabled.registry.list(), []);
  const enabled = createUniversalExecutionRuntime({
    DB:db,
    EXECUTION_DATA_ENCRYPTION_KEY:'e'.repeat(40),
    STITCH_CLIENT_ID:'stitch-client',
    STITCH_CLIENT_SECRET:'stitch-secret',
    STITCH_MERCHANT_ID:'stitch-merchant'
  });
  assert.deepEqual(enabled.registry.list(), [{
    provider:'stitch-payshap', domains:['commerce']
  }]);
  assert.ok(enabled.stitchPayments);
});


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
      const record = records.get(actorId + ':' + approvalId);
      return record ? structuredClone(record) : null;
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

test('Core approval gateway binds Stitch request to exact actor, task, merchant action and preview', async () => {
  const gateway = configuredGateway();
  const adapter = new StitchPaymentExecutionAdapter({ gateway });
  const registry = new ConnectorRegistry().register({
    provider:'stitch-payshap', domains:['commerce'], adapter
  });
  const service = new ExecutionService({
    registry, store:new MemoryExecutionStore(), idFactory:(()=>'execution-stitch-approved')
  });
  const approvalStore = memoryApprovalStore();
  const prepared = await prepareCoreAction({
    executionService:service, approvalStore,
    actorId:'27820000000', taskId:'payment-task-1', approvalId:'payment-approval-1',
    expiresAt:5000, provider:'stitch-payshap', domain:'commerce',
    action:'payment.request',
    input:{amountCents:12500,reference:'invoice-2026-002',description:'Invoice 002'},
    now:1000
  });
  assert.equal(prepared.ok, true);
  assert.equal(prepared.approval.actionId, 'stitch-payshap:commerce:payment.request');
  assert.equal(gateway.calls.length, 0);
  const wrongTask = await executeCoreAction({
    executionService:service, approvalStore, actorId:'27820000000',
    taskId:'different-task', executionId:'execution-stitch-approved',
    approvalId:'payment-approval-1', now:1100
  });
  assert.equal(wrongTask.code, 'APPROVAL_BINDING_MISMATCH');
  assert.equal(gateway.calls.length, 0);
  const executed = await executeCoreAction({
    executionService:service, approvalStore, actorId:'27820000000',
    taskId:'payment-task-1', executionId:'execution-stitch-approved',
    approvalId:'payment-approval-1', now:1200
  });
  assert.equal(executed.ok, true);
  assert.equal(executed.outcome, 'PAYMENT_REQUEST_CREATED');
  assert.equal(executed.completionEvidence, null,
    'payment-request creation must not issue proof that money was paid');
  assert.equal(gateway.calls.length, 1);
  const replay = await executeCoreAction({
    executionService:service, approvalStore, actorId:'27820000000',
    taskId:'payment-task-1', executionId:'execution-stitch-approved',
    approvalId:'payment-approval-1', now:1300
  });
  assert.equal(replay.code, 'APPROVAL_NOT_PENDING');
  assert.equal(gateway.calls.length, 1);
});
