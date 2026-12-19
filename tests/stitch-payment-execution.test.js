import test from 'node:test';
import assert from 'node:assert/strict';
import { StitchPaymentExecutionAdapter } from '../src/payments/stitchPaymentExecutionAdapter.js';
import { ConnectorRegistry, ExecutionService, MemoryExecutionStore, EXECUTION_STATES } from '../src/execution/index.js';
import { createUniversalExecutionRuntime } from '../src/execution/runtime.js';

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
