import test from 'node:test';
import assert from 'node:assert/strict';
import { UserPassportDO } from '../src/agents/personalAgent.js';

function makeState() {
  const values = new Map();
  let tail = Promise.resolve();
  return {
    values,
    storage: {
      async get(key) { return values.get(key); },
      async put(key, value) { values.set(key, value); },
      async delete(key) { values.delete(key); },
      transaction(callback) {
        const run = tail.then(() => callback({
          get: async (key) => values.get(key),
          put: async (key, value) => values.set(key, value),
          delete: async (key) => values.delete(key)
        }));
        tail = run.catch(() => {});
        return run;
      }
    }
  };
}

async function lockRequest(doInstance, path, token) {
  return doInstance.fetch(new Request('https://do.example' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token })
  }));
}

test('sender lock atomically admits only one concurrent inbound message', async () => {
  const instance = new UserPassportDO(makeState(), {});
  const [first, second] = await Promise.all([
    lockRequest(instance, '/inbound-lock/acquire', '11111111-1111-4111-8111-111111111111'),
    lockRequest(instance, '/inbound-lock/acquire', '22222222-2222-4222-8222-222222222222')
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);
});

test('only the lock owner can release a sender lock', async () => {
  const instance = new UserPassportDO(makeState(), {});
  const owner = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  assert.equal((await lockRequest(instance, '/inbound-lock/acquire', owner)).status, 200);
  assert.equal((await lockRequest(instance, '/inbound-lock/release', other)).status, 409);
  assert.equal((await lockRequest(instance, '/inbound-lock/acquire', other)).status, 409);
  assert.equal((await lockRequest(instance, '/inbound-lock/release', owner)).status, 200);
  assert.equal((await lockRequest(instance, '/inbound-lock/acquire', other)).status, 200);
});

test('expired sender lock can be reclaimed after an interrupted Worker request', async () => {
  const state = makeState();
  const instance = new UserPassportDO(state, {});
  const expiredToken = '11111111-1111-4111-8111-111111111111';
  const nextToken = '22222222-2222-4222-8222-222222222222';
  state.values.set('whatsapp-inbound-lock', { token: expiredToken, expiresAt: Date.now() - 1 });
  assert.equal((await lockRequest(instance, '/inbound-lock/acquire', nextToken)).status, 200);
});

test('active sender lock can be renewed only by its current owner', async () => {
  const state = makeState();
  const instance = new UserPassportDO(state, {});
  const owner = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  assert.equal((await lockRequest(instance, '/inbound-lock/acquire', owner)).status, 200);
  const before = state.values.get('whatsapp-inbound-lock').expiresAt;
  assert.equal((await lockRequest(instance, '/inbound-lock/renew', other)).status, 409);
  assert.equal((await lockRequest(instance, '/inbound-lock/renew', owner)).status, 200);
  assert.ok(state.values.get('whatsapp-inbound-lock').expiresAt > before);
});

test('an expired owner cannot renew or release a reclaimed sender lock', async () => {
  const state = makeState();
  const instance = new UserPassportDO(state, {});
  const expiredOwner = '11111111-1111-4111-8111-111111111111';
  const newOwner = '22222222-2222-4222-8222-222222222222';
  state.values.set('whatsapp-inbound-lock', { token: expiredOwner, expiresAt: Date.now() - 1 });
  assert.equal((await lockRequest(instance, '/inbound-lock/acquire', newOwner)).status, 200);
  assert.equal((await lockRequest(instance, '/inbound-lock/renew', expiredOwner)).status, 409);
  assert.equal((await lockRequest(instance, '/inbound-lock/release', expiredOwner)).status, 409);
  assert.equal((await lockRequest(instance, '/inbound-lock/acquire', expiredOwner)).status, 409);
});
