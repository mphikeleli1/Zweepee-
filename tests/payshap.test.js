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

function tokenResponse() {
  return {
    ok: true,
    status: 200,
    json: async () => ({ access_token: 'stitch-access-token', token_type: 'Bearer', expires_in: 3600, scope: 'client_paymentrequest' })
  };
}

function paymentResponse(url = 'https://secure.stitch.money/connect/payment-request/request-123') {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      data: {
        clientPaymentInitiationRequest: {
          paymentInitiationRequest: { id: 'request-123', url }
        }
      }
    })
  };
}

function gateway(fetchImpl, merchantId = 'merchant-123') {
  return new PayShapPaymentGateway('client-id', 'client-secret', fetchImpl, merchantId);
}

test('Stitch token endpoint rejection never triggers a payment request', async () => {
  const calls = [];
  const instance = gateway(async (url, options) => {
    calls.push({ url, options });
    return { ok: false, status: 401 };
  });
  const result = await instance.sendPayShapRequest(input);
  assert.equal(result.success, false);
  assert.equal(result.status, 'PROVIDER_UNAVAILABLE');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://secure.stitch.money/connect/token');
});

test('Stitch payment request uses OAuth client token and documented GraphQL mutation', async () => {
  const calls = [];
  const instance = gateway(async (url, options) => {
    calls.push({ url, options });
    return url.includes('/connect/token') ? tokenResponse() : paymentResponse();
  });
  const result = await instance.sendPayShapRequest(input);
  assert.equal(result.success, true);
  assert.equal(result.status, 'REQUEST_CREATED');
  assert.equal(result.providerRequestId, 'request-123');
  assert.equal(result.authorizationUrl, 'https://secure.stitch.money/connect/payment-request/request-123');
  assert.equal(calls.length, 2);

  const tokenCall = calls[0];
  assert.equal(tokenCall.url, 'https://secure.stitch.money/connect/token');
  assert.match(tokenCall.options.body, /grant_type=client_credentials/);
  assert.match(tokenCall.options.body, /client_id=client-id/);
  assert.match(tokenCall.options.body, /scope=client_paymentrequest/);
  assert.match(tokenCall.options.body, /client_secret=client-secret/);

  const paymentCall = calls[1];
  assert.equal(paymentCall.options.headers.Authorization, 'Bearer stitch-access-token');
  assert.match(paymentCall.options.headers['Idempotency-Key'], /^mrai-payshap-[a-f0-9]{32}$/);
  const body = JSON.parse(paymentCall.options.body);
  assert.match(body.query, /clientPaymentInitiationRequestCreate/);
  assert.equal(body.variables.input.amount.quantity, '125.00');
  assert.equal(body.variables.input.amount.currency, 'ZAR');
  assert.equal(body.variables.input.merchantId, 'merchant-123');
  assert.equal(body.variables.input.externalReference, 'order_123');
  assert.ok(body.variables.input.payerReference.length <= 12);
  assert.ok(body.variables.input.beneficiaryReference.length <= 20);
});

test('same session reference reuses the same Stitch idempotency key', async () => {
  const keys = [];
  const instance = gateway(async (url, options) => {
    if (url.includes('/connect/token')) return tokenResponse();
    keys.push(options.headers['Idempotency-Key']);
    return paymentResponse();
  });
  await instance.sendPayShapRequest(input);
  await instance.sendPayShapRequest(input);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
});

test('Stitch client token is reused until it approaches expiry', async () => {
  let tokenCalls = 0;
  const instance = gateway(async (url) => {
    if (url.includes('/connect/token')) {
      tokenCalls++;
      return tokenResponse();
    }
    return paymentResponse();
  });
  await instance.sendPayShapRequest(input);
  await instance.sendPayShapRequest({ ...input, sessionRef: 'order_124' });
  assert.equal(tokenCalls, 1);
});

test('GraphQL HTTP rejection never claims a payment request was created', async () => {
  const instance = gateway(async (url) => url.includes('/connect/token')
    ? tokenResponse()
    : ({ ok: false, status: 502 }));
  const result = await instance.sendPayShapRequest(input);
  assert.equal(result.success, false);
  assert.equal(result.status, 'PROVIDER_REJECTED');
  assert.equal(result.authorizationUrl, undefined);
});

test('GraphQL errors never claim a payment request was created', async () => {
  const instance = gateway(async (url) => url.includes('/connect/token')
    ? tokenResponse()
    : ({ ok: true, status: 200, json: async () => ({ errors: [{ message: 'Rejected' }] }) }));
  const result = await instance.sendPayShapRequest(input);
  assert.equal(result.success, false);
  assert.equal(result.status, 'PROVIDER_ERROR');
});

test('missing payment request ID or URL is not treated as success', async () => {
  const instance = gateway(async (url) => url.includes('/connect/token')
    ? tokenResponse()
    : ({ ok: true, status: 200, json: async () => ({ data: { clientPaymentInitiationRequest: { paymentInitiationRequest: { url: 'https://secure.stitch.money/pay' } } } }) }));
  const result = await instance.sendPayShapRequest(input);
  assert.equal(result.success, false);
  assert.equal(result.status, 'PROVIDER_UNCONFIRMED');
});

test('untrusted provider URLs are rejected', async () => {
  for (const url of ['http://secure.stitch.money/pay', 'https://evil.example/pay', 'https://user:pass@secure.stitch.money/pay']) {
    const instance = gateway(async (target) => target.includes('/connect/token')
      ? tokenResponse()
      : paymentResponse(url));
    const result = await instance.sendPayShapRequest(input);
    assert.equal(result.success, false);
    assert.equal(result.status, 'PROVIDER_UNCONFIRMED');
  }
});

test('missing merchant ID prevents any provider request', async () => {
  let calls = 0;
  const instance = gateway(async () => { calls++; throw new Error('must not be called'); }, '');
  const result = await instance.sendPayShapRequest(input);
  assert.equal(result.success, false);
  assert.equal(result.status, 'STITCH_MERCHANT_NOT_CONFIGURED');
  assert.equal(calls, 0);
});

test('invalid amounts and references never trigger a provider request', async () => {
  let calls = 0;
  const instance = gateway(async () => { calls++; throw new Error('must not be called'); });
  const invalidAmount = await instance.sendPayShapRequest({ ...input, amountCents: -1 });
  const invalidReference = await instance.sendPayShapRequest({ ...input, sessionRef: 'bad ref' });
  assert.equal(invalidAmount.status, 'INVALID_PAYMENT_REQUEST');
  assert.equal(invalidReference.status, 'INVALID_PAYMENT_REQUEST');
  assert.equal(calls, 0);
});
