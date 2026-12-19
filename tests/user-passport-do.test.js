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

function makeMemoryDb() {
  const writes = [];
  return {
    writes,
    prepare(sql) {
      return { bind(...args) { return {
        async run() { writes.push({ sql, args }); return { meta: { changes: 1 } }; }
      }; } };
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
  const db = makeMemoryDb();
  const durable = new UserPassportDO(state, { EXECUTION_DATA_ENCRYPTION_KEY: 'test-personal-vault-encryption-secret-123456789', DB: db });
  let response = await vaultRequest(durable, '/vault/status');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    setupRequired: true, setupStep: null, enabled: false, categories: {}
  });

  response = await vaultRequest(durable, '/vault/setup', 'POST', { action: 'begin' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).step, 'CONSENT');
  response = await vaultRequest(durable, '/vault/setup', 'POST', { action: 'accept_memory_consent' });
  assert.equal((await response.json()).step, 'CREATE_PIN');

  response = await vaultRequest(durable, '/vault/setup', 'POST', { action: 'create_pin', pin: '482719' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).step, 'CONFIRM_PIN');

  response = await vaultRequest(durable, '/vault/setup', 'POST', { action: 'confirm_pin', pin: '482719', ownerId: '27820000000' });
  const completed = await response.json();
  assert.equal(response.status, 200);
  assert.equal(completed.success, true);
  assert.equal(completed.enabled, true);
  assert.ok(Object.values(completed.categories).every(value => value === true));
  assert.equal(state.values.get('vault_security').pinHash.includes('482719'), false);
  assert.equal(state.values.get('vault_setup'), undefined);
  assert.ok(db.writes.some(item => item.sql.includes('INSERT INTO mrai_memory_consents')));

  response = await vaultRequest(durable, '/vault/status');
  const status = await response.json();
  assert.equal(status.setupRequired, false);
  assert.equal(status.enabled, true);
  assert.ok(Object.keys(status.categories).length >= 10);
  assert.equal(status.categories.economic_activity, true);
});

test('personal vault requires matching PIN confirmation and does not enable on mismatch', async () => {
  const state = makeVaultState();
  const durable = new UserPassportDO(state, { EXECUTION_DATA_ENCRYPTION_KEY: 'test-personal-vault-encryption-secret-123456789', DB: makeMemoryDb() });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'begin' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'accept_memory_consent' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'create_pin', pin: '482719' });
  const mismatch = await vaultRequest(durable, '/vault/setup', 'POST', { action: 'confirm_pin', pin: '482710' });
  assert.equal(mismatch.status, 400);
  assert.equal((await mismatch.json()).code, 'PIN_DOES_NOT_MATCH');
  assert.equal(state.values.get('vault_security'), undefined);
  assert.equal(state.values.get('vault_setup').step, 'CREATE_PIN');
});

test('personal vault controls require the PIN and can pause one memory area', async () => {
  const state = makeVaultState();
  const durable = new UserPassportDO(state, {
    EXECUTION_DATA_ENCRYPTION_KEY: 'test-personal-vault-encryption-secret-123456789',
    DB: makeMemoryDb()
  });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'begin' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'accept_memory_consent' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'create_pin', pin: '482719' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'confirm_pin', pin: '482719', ownerId: '27820000000' });

  let response = await vaultRequest(durable, '/vault/memory', 'POST', {
    action: 'pause', category: 'purchases_and_orders', ownerId: '27820000000', pin: '111111'
  });
  assert.equal(response.status, 401);

  response = await vaultRequest(durable, '/vault/memory', 'POST', {
    action: 'pause', category: 'purchases_and_orders', ownerId: '27820000000', pin: '482719'
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).enabled, false);
  response = await vaultRequest(durable, '/vault/status');
  assert.equal((await response.json()).categories.purchases_and_orders, false);
});

test('personal vault export and deletion require explicit confirmation', async () => {
  const state = makeVaultState();
  const durable = new UserPassportDO(state, {
    EXECUTION_DATA_ENCRYPTION_KEY: 'test-personal-vault-encryption-secret-123456789',
    DB: makeMemoryDb()
  });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'begin' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'accept_memory_consent' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'create_pin', pin: '482719' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'confirm_pin', pin: '482719', ownerId: '27820000000' });

  const response = await vaultRequest(durable, '/vault/memory', 'POST', {
    action: 'export', ownerId: '27820000000', pin: '482719', confirm: false
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'EXPLICIT_CONFIRMATION_REQUIRED');
});

test('personal vault PIN verification rate-limits repeated failures', async () => {
  const state = makeVaultState();
  const durable = new UserPassportDO(state, { EXECUTION_DATA_ENCRYPTION_KEY: 'test-personal-vault-encryption-secret-123456789', DB: makeMemoryDb() });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'begin' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'accept_memory_consent' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'create_pin', pin: '482719' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'confirm_pin', pin: '482719', ownerId: '27820000000' });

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





test('declining personal memory keeps records off while allowing PIN protection', async () => {
  const state = makeVaultState();
  const db = makeMemoryDb();
  const durable = new UserPassportDO(state, { EXECUTION_DATA_ENCRYPTION_KEY: 'test-personal-vault-encryption-secret-123456789', DB: db });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'begin' });
  const declined = await vaultRequest(durable, '/vault/setup', 'POST', { action: 'decline_memory_consent' });
  assert.equal((await declined.json()).memoryEnabled, false);
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'create_pin', pin: '482719' });
  const confirmed = await vaultRequest(durable, '/vault/setup', 'POST', { action: 'confirm_pin', pin: '482719', ownerId: '27820000000' });
  const result = await confirmed.json();
  assert.equal(result.success, true);
  assert.equal(result.enabled, false);
  assert.equal(db.writes.some(item => item.sql.includes('INSERT INTO mrai_memory_consents')), false);
  assert.ok(state.values.get('vault_security').pinHash);
});


test('personal vault requires explicit confirmation before deleting all records', async () => {
  const state = makeVaultState();
  const durable = new UserPassportDO(state, {
    EXECUTION_DATA_ENCRYPTION_KEY: 'test-personal-vault-encryption-secret-123456789',
    DB: makeMemoryDb()
  });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'begin' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'accept_memory_consent' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'create_pin', pin: '482719' });
  await vaultRequest(durable, '/vault/setup', 'POST', { action: 'confirm_pin', pin: '482719', ownerId: '27820000000' });

  const response = await vaultRequest(durable, '/vault/memory', 'POST', {
    action: 'forget_all', ownerId: '27820000000', pin: '482719', confirm: false
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'EXPLICIT_CONFIRMATION_REQUIRED');
});
