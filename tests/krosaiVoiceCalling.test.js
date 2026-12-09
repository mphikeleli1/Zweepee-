import test from 'node:test';
import assert from 'node:assert/strict';
import { isE164PhoneNumber, startKrosAiOutboundCall } from '../src/voiceCalling/krosai.js';

const configured = {
  KROS_API_KEY: 'kros_test_example',
  KROSAI_FROM_NUMBER: '+27110000000',
  KROSAI_AGENT_ID: 'agent_test_123'
};

test('KrosAI: requires explicit approval before placing any call', async () => {
  let called = false;
  const result = await startKrosAiOutboundCall({
    env: configured,
    toNumber: '+27820000000',
    purpose: 'Restaurant reservation enquiry',
    authorized: false,
    fetchImpl: async () => { called = true; }
  });
  assert.deepEqual(result, { success: false, status: 'USER_APPROVAL_REQUIRED' });
  assert.equal(called, false);
});

test('KrosAI: validates E.164 numbers and required configuration', async () => {
  assert.equal(isE164PhoneNumber('+27820000000'), true);
  assert.equal(isE164PhoneNumber('0820000000'), false);
  assert.equal(isE164PhoneNumber('+0123'), false);

  const noConfig = await startKrosAiOutboundCall({
    env: {}, toNumber: '+27820000000', purpose: 'test', authorized: true
  });
  assert.equal(noConfig.status, 'KROSAI_NOT_CONFIGURED');

  const badNumber = await startKrosAiOutboundCall({
    env: configured, toNumber: '0820000000', purpose: 'test', authorized: true
  });
  assert.equal(badNumber.status, 'INVALID_PHONE_NUMBER');
});

test('KrosAI: sends authenticated outbound call request and returns provider call ID', async () => {
  let request;
  const result = await startKrosAiOutboundCall({
    env: configured,
    toNumber: '+27820000000',
    purpose: 'Check table availability for two people',
    authorized: true,
    metadata: { booking_ref: 'test-1', ignored: { secret: 'no' } },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 200, json: async () => ({ id: 'call_123' }) };
    }
  });

  assert.equal(result.success, true);
  assert.equal(result.callId, 'call_123');
  assert.equal(request.url, 'https://api.krosai.com/v1/calls');
  assert.equal(request.options.headers.Authorization, 'Bearer kros_test_example');
  const body = JSON.parse(request.options.body);
  assert.equal(body.from_number, '+27110000000');
  assert.equal(body.to_number, '+27820000000');
  assert.equal(body.agent_id, 'agent_test_123');
  assert.equal(body.metadata.purpose, 'Check table availability for two people');
  assert.equal(Object.hasOwn(body.metadata, 'ignored'), false);
});

test('KrosAI: never reports a rejected or unconfirmed call as successful', async () => {
  const rejected = await startKrosAiOutboundCall({
    env: configured, toNumber: '+27820000000', purpose: 'test', authorized: true,
    fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ error: 'secret' }) })
  });
  assert.equal(rejected.status, 'KROSAI_CALL_REJECTED');
  assert.equal(rejected.success, false);

  const unconfirmed = await startKrosAiOutboundCall({
    env: configured, toNumber: '+27820000000', purpose: 'test', authorized: true,
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ accepted: true }) })
  });
  assert.equal(unconfirmed.status, 'KROSAI_UNCONFIRMED_RESPONSE');
});
