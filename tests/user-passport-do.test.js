import test from 'node:test';
import assert from 'node:assert/strict';
import { UserPassportDO } from '../src/agents/personalAgent.js';

function makeState(initial = null) {
  let saved = initial;
  return {
    storage: {
      async get() { return saved; },
      async put(_key, value) { saved = value; }
    },
    read() { return saved; }
  };
}

test('passport Durable Object rejects oversized streamed writes without storing them', async () => {
  const state = makeState({ name: 'Existing' });
  const durable = new UserPassportDO(state, {});
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"bio":"' + 'x'.repeat(9000) + '","padding":"'));
      controller.enqueue(new TextEncoder().encode('y'.repeat(9000) + '"}'));
    }
  });
  const response = await durable.fetch(new Request('https://mrai.test/passport', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: stream, duplex: 'half'
  }));
  assert.equal(response.status, 413);
  assert.deepEqual(state.read(), { name: 'Existing' });
});

test('passport Durable Object rejects unsupported methods', async () => {
  const durable = new UserPassportDO(makeState(), {});
  const response = await durable.fetch(new Request('https://mrai.test/passport', { method: 'DELETE' }));
  assert.equal(response.status, 405);
});


function makeVaultState() {
  const values = new Map();
  return {
    values,
    storage: {
      async get(key) { return values.get(key); },
      async put(key, value) { values.set(key, structuredClone(value)); },
      async delete(key) { values.delete(key); }
    }
  };
}

async function vaultRequest(instance, path, method = 'GET', body = undefined) {
  return instance.fetch(new Request('https://mrai.test' + path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  }));
}

test('personal vault starts requiring PIN setup and enables all memory areas after confirmation', async () => {
  const state = makeVaultState();
  const durable = new UserPassportDO(state, { EXECUTION_DATA_ENCRYPTION_KEY: 'test-personal-vault-encryption-secret-123456789' });
  let response = await vaultRequest(durable, '/vault/status');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    setupRequired: true, setupStep: null, enabled: false, categories: {}
  });

  response = await vaultRequest(durable, '/vault/setup', 'POST', { action: 'begin' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).step, 'CREATE_PIN');

  response = await vaultRequest(durable, '/vault/setup', 'POST', { action: 'create_pin', pin: '482719' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).step, 'CONFIRM_PIN');

  response = await vaultRequest(durable, '/vault/setup', 'POST', { action: 'confirm_pin', pin: '482719' });
  const completed = await response.json();
  assert.equal(response.status, 200);
  assert.equal(completed.success, true);
  assert.equal(completed.enabled, true);
  assert.ok(Object.values(completed.categories).every(value => value === true));
  assert.equal(state.values.get('vault_security').pinHash.includes('482719'), false);
  assert.equal(state.values.get('vault_setup'), undefined);

  response = await vaultRequest(durable, '/vault/status');
  const status = await response.json();
  assert.equal(status.setupRequired, false);
  assert.equal(status.enabled, true);
  assert.ok(Object.keys(status.categories).length >= 10);
});

test('personal vault requires matching PIN confirmation and does not enable on mismatch', async () => {
  const state = makeVaultState();
  const durable = new UserPassportDO(state, { EXECUTION_DATA_ENCRYPTION_KEY: 'test-personal-vault-encryption-secret-123456789' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'begin' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'create_pin', pin: '482719' });
  const mismatch = await vaultRequest(durable, '/vault/setup', 'POST', { action: 'confirm_pin', pin: '482710' });
  assert.equal(mismatch.status, 400);
  assert.equal((await mismatch.json()).code, 'PIN_DOES_NOT_MATCH');
  assert.equal(state.values.get('vault_security'), undefined);
  assert.equal(state.values.get('vault_setup').step, 'CREATE_PIN');
});

test('personal vault PIN verification rate-limits repeated failures', async () => {
  const state = makeVaultState();
  const durable = new UserPassportDO(state, { EXECUTION_DATA_ENCRYPTION_KEY: 'test-personal-vault-encryption-secret-123456789' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'begin' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'create_pin', pin: '482719' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'confirm_pin', pin: '482719' });

  let response = await vaultRequest(durable, '/vault/unlock', 'POST', { pin: '111111' });
  assert.equal(response.status, 401);
  response = await vaultRequest(durable, '/vault/unlock', 'POST', { pin: '482719' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).unlocked, true);

  for (let attempt = 0; attempt < 5; attempt++) {
    response = await vaultRequest(durable, '/vault/unlock', 'POST', { pin: '000000' });
  }
  assert.equal(response.status, 429);
  assert.equal((await response.json()).code, 'PIN_TEMPORARILY_LOCKED');
});


test('personal vault encrypts confirmed life records, deduplicates them and protects reads with the PIN', async () => {
  const state = makeVaultState();
  const secret = 'test-personal-vault-encryption-secret-123456789';
  const durable = new UserPassportDO(state, { EXECUTION_DATA_ENCRYPTION_KEY: secret });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'begin' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'create_pin', pin: '482719' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'confirm_pin', pin: '482719' });

  const payload = {
    category: 'purchases_and_orders',
    source: 'PAID_FOOD_ORDER',
    sourceId: 'order-123',
    summary: 'Paid food order from McDonald’s',
    details: { merchant: 'McDonald’s', items: ['Big Mac'], amountCents: 12900, currency: 'ZAR' },
    confidence: 'confirmed',
    userConfirmed: false
  };
  let response = await vaultRequest(durable, '/vault/record', 'POST', payload);
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.success, true);
  const encrypted = state.values.get('vault_record:' + saved.recordId);
  assert.equal(typeof encrypted, 'string');
  assert.equal(encrypted.includes('McDonald'), false);
  assert.equal(encrypted.includes('Big Mac'), false);

  response = await vaultRequest(durable, '/vault/record', 'POST', payload);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).duplicate, true);

  response = await vaultRequest(durable, '/vault/records');
  assert.equal(response.status, 200);
  const listed = await response.json();
  assert.equal(listed.records.length, 1);
  assert.equal(listed.records[0].details.merchant, 'McDonald’s');

  const lockedState = makeVaultState();
  const locked = new UserPassportDO(lockedState, { EXECUTION_DATA_ENCRYPTION_KEY: secret });
  await lockedState.storage.put('vault_settings', { enabled: true, categories: { purchases_and_orders: true } });
  response = await vaultRequest(locked, '/vault/records');
  assert.equal(response.status, 401);
  assert.equal((await response.json()).code, 'VAULT_UNLOCK_REQUIRED');
});

test('personal vault refuses to store records without the encryption secret', async () => {
  const state = makeVaultState();
  const durable = new UserPassportDO(state, {});
  await state.storage.put('vault_settings', { enabled: true, categories: { life_events: true } });
  const response = await vaultRequest(durable, '/vault/record', 'POST', {
    category: 'life_events', source: 'USER_DECLARED_EVENT', sourceId: 'event-1',
    summary: 'Moved into a new apartment', details: {}, confidence: 'confirmed'
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, 'VAULT_ENCRYPTION_UNAVAILABLE');
  assert.equal(state.values.has('vault_record_ids'), false);
});
