import test from 'node:test';
import assert from 'node:assert/strict';
import { PayShapPaymentGateway } from '../src/payments/payshap.js';

const input = {
  waId: '27820000000',
  userBank: 'Capitec',
  sessionRef: 'order_123',
  amountCents: 12500,
  description: 'Test payment'
};

test('PayShap does not claim success when Stitch rejects the request', async () => {
  const gateway = new PayShapPaymentGateway('client', 'secret', async () => ({
    ok: false,
    status: 502
  }));
  const result = await gateway.sendPayShapRequest(input);
  assert.equal(result.success, false);
  assert.equal(result.status, 'PROVIDER_REJECTED');
  assert.equal(result.authorizationUrl, undefined);
});

test('PayShap does not claim success when Stitch returns GraphQL errors', async () => {
  const gateway = new PayShapPaymentGateway('client', 'secret', async () => ({
    ok: true,
    json: async () => ({ errors: [{ message: 'Rejected' }] })
  }));
  const result = await gateway.sendPayShapRequest(input);
  assert.equal(result.success, false);
  assert.equal(result.status, 'PROVIDER_ERROR');
});

test('PayShap does not invent a payment URL when Stitch omits it', async () => {
  const gateway = new PayShapPaymentGateway('client', 'secret', async () => ({
    ok: true,
    json: async () => ({ data: { clientPaymentInitiation: {} } })
  }));
  const result = await gateway.sendPayShapRequest(input);
  assert.equal(result.success, false);
  assert.equal(result.status, 'PROVIDER_UNCONFIRMED');
  assert.equal(result.authorizationUrl, undefined);
});

test('PayShap rejects non-HTTPS provider URLs', async () => {
  const gateway = new PayShapPaymentGateway('client', 'secret', async () => ({
    ok: true,
    json: async () => ({ data: { clientPaymentInitiation: { paymentUrl: 'http://example.com/pay' } } })
  }));
  const result = await gateway.sendPayShapRequest(input);
  assert.equal(result.success, false);
  assert.equal(result.status, 'PROVIDER_UNCONFIRMED');
});

test('PayShap reports success only with a provider-issued HTTPS URL', async () => {
  const gateway = new PayShapPaymentGateway('client', 'secret', async () => ({
    ok: true,
    json: async () => ({ data: { clientPaymentInitiation: { paymentUrl: 'https://secure.example.com/pay/123' } } })
  }));
  const result = await gateway.sendPayShapRequest(input);
  assert.equal(result.success, true);
  assert.equal(result.status, 'REQUEST_CREATED');
  assert.equal(result.authorizationUrl, 'https://secure.example.com/pay/123');
});

test('unsupported banks and invalid amounts never trigger a provider request', async () => {
  let calls = 0;
  const gateway = new PayShapPaymentGateway('client', 'secret', async () => {
    calls++;
    throw new Error('must not be called');
  });
  const unsupported = await gateway.sendPayShapRequest({ ...input, userBank: 'Unknown Bank' });
  const invalid = await gateway.sendPayShapRequest({ ...input, amountCents: -1 });
  assert.equal(unsupported.status, 'BANK_NOT_SUPPORTED');
  assert.equal(invalid.status, 'INVALID_PAYMENT_REQUEST');
  assert.equal(calls, 0);
});
