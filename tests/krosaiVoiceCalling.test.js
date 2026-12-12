import test from 'node:test';
import assert from 'node:assert/strict';
import { isE164PhoneNumber, startKrosAiOutboundCall } from '../src/voiceCalling/krosai.js';

const actionId = '11111111-1111-4111-8111-111111111111';
const testDb = { prepare(sql) { return { bind(...args) { return {
  first: async () => sql.includes('INSERT INTO outbound_call_actions') ? { action_id: args[0] } :
    sql.includes('SELECT status, provider_call_id') ? null : { calls_count: 1 },
  run: async () => ({ meta: { changes: 1 } })
}; } }; } };
const configured = {
  KROS_API_KEY: 'kros_test_example',
  KROSAI_FROM_NUMBER: '+27110000000',
  KROSAI_AGENT_ID: 'agent_test_123',
  DB: testDb
};

test('KrosAI: requires explicit approval before placing any call', async () => {
  let called = false;
  const result = await startKrosAiOutboundCall({
    env: configured,
    userId: '27820000000',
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
    env: configured, userId: '27820000000', toNumber: '0820000000', purpose: 'test', authorized: true
  });
  assert.equal(badNumber.status, 'INVALID_PHONE_NUMBER');
});

test('KrosAI: sends authenticated outbound call request and returns provider call ID', async () => {
  let request;
  const result = await startKrosAiOutboundCall({
    env: configured,
    userId: '27820000000',
    toNumber: '+27820000000',
    purpose: 'Check table availability for two people',
    actionId,
    authorized: true,
    metadata: { booking_ref: 'test-1', purpose: 'forged metadata purpose', source: 'forged', ignored: { secret: 'no' } },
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
  assert.equal(body.metadata.source, 'mrai');
  assert.equal(Object.hasOwn(body.metadata, 'ignored'), false);
});


test('KrosAI: refuses reuse of an action ID for a different approved recipient or purpose', async () => {
  const digest = async value => {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  };
  const existing = {
    status: 'ACCEPTED',
    provider_call_id: 'call_original',
    user_key: await digest('27820000000'),
    destination_hash: await digest('+27820000000'),
    purpose_hash: await digest('Original approved purpose')
  };
  const db = { prepare(sql) { return { bind() { return {
    first: async () => sql.includes('INSERT INTO outbound_call_actions') ? null : existing,
    run: async () => ({ meta: { changes: 1 } })
  }; } }; } };
  let called = false;
  const result = await startKrosAiOutboundCall({
    env: { ...configured, DB: db }, userId: '27820000000',
    toNumber: '+27820000000', purpose: 'Different purpose',
    actionId, authorized: true,
    fetchImpl: async () => { called = true; return { ok: true, json: async () => ({ id: 'call_wrong' }) }; }
  });
  assert.equal(result.status, 'ACTION_IDENTITY_MISMATCH');
  assert.equal(called, false);
});

test('KrosAI: never reports a rejected or unconfirmed call as successful', async () => {
  const rejected = await startKrosAiOutboundCall({
    env: configured, userId: '27820000000', toNumber: '+27820000000', purpose: 'test', actionId, authorized: true,
    fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ error: 'secret' }) })
  });
  assert.equal(rejected.status, 'KROSAI_CALL_REJECTED');
  assert.equal(rejected.success, false);

  const unconfirmed = await startKrosAiOutboundCall({
    env: configured, userId: '27820000000', toNumber: '+27820000000', purpose: 'test', actionId, authorized: true,
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ accepted: true }) })
  });
  assert.equal(unconfirmed.status, 'KROSAI_OUTCOME_UNCERTAIN');
});

test('KrosAI: blocks international and premium-rate destinations', async () => {
  const international = await startKrosAiOutboundCall({
    env: configured, userId: '27820000000', toNumber: '+447700900123',
    purpose: 'test', actionId, authorized: true, fetchImpl: async () => ({ ok:true, json:async()=>({id:'should-not-call'}) })
  });
  assert.equal(international.status, 'DESTINATION_NOT_ALLOWED');
  const premium = await startKrosAiOutboundCall({
    env: configured, userId: '27820000000', toNumber: '+27900123456',
    purpose: 'test', actionId, authorized: true, fetchImpl: async () => ({ ok:true, json:async()=>({id:'should-not-call'}) })
  });
  assert.equal(premium.status, 'DESTINATION_NOT_ALLOWED');
});


test('KrosAI: refuses to submit without a durable action identity', async () => {
  let called = false;
  const result = await startKrosAiOutboundCall({
    env: configured, userId: '27820000000', toNumber: '+27820000000',
    purpose: 'test', authorized: true,
    fetchImpl: async () => { called = true; }
  });
  assert.equal(result.status, 'ACTION_LEDGER_UNAVAILABLE');
  assert.equal(called, false);
});

test('KrosAI: uncertain network outcome is durably locked and never reported as safe to retry', async () => {
  const updates = [];
  const db = { prepare(sql) { return { bind(...args) { return {
    first: async () => sql.includes('INSERT INTO outbound_call_actions') ? { action_id: args[0] } : { calls_count: 1 },
    run: async () => { updates.push({ sql, args }); return { meta: { changes: 1 } }; }
  }; } }; } };
  const result = await startKrosAiOutboundCall({
    env: { ...configured, DB: db }, userId: '27820000000',
    toNumber: '+27820000000', purpose: 'test', actionId, authorized: true,
    fetchImpl: async () => { throw new Error('socket closed after write'); }
  });
  assert.equal(result.status, 'KROSAI_OUTCOME_UNCERTAIN');
  assert.ok(updates.some(x => x.sql.includes("status='UNCERTAIN'")));
});
