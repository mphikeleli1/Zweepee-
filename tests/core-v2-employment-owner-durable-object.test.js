import test from 'node:test';
import assert from 'node:assert/strict';
import { UserPassportDO } from '../src/agents/personalAgent.js';

function makeDurableObject() {
  const values = new Map();
  let tail = Promise.resolve();
  const state = { storage: { transaction(callback) {
    const next = tail.then(() => callback({
      get: async key => values.get(key),
      put: async (key, value) => values.set(key, value),
      delete: async key => values.delete(key)
    }));
    tail = next.catch(() => {});
    return next;
  } } };
  return new UserPassportDO(state, {});
}

async function post(instance, path, body) {
  const response = await instance.fetch(new Request('https://user-passport-do' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }));
  return { status: response.status, body: await response.json() };
}

const token = '11111111-1111-4111-8111-111111111111';
const reservationId = '22222222-2222-4222-8222-222222222222';
const actorId = 'actor_whatsapp_123';
const sourceHash = 'a'.repeat(64);

async function acquire(instance) {
  const grant = await post(instance, '/inbound-lock/acquire', { token });
  assert.equal(grant.status, 200);
  return grant.body.fence;
}

test('employment ownership reservation is fenced by the active sender lock and commits atomically', async () => {
  const instance = makeDurableObject();
  const lockFence = await acquire(instance);
  const proof = { lockToken: token, lockFence, actorId, sourceHash, reservationId };

  const reserved = await post(instance, '/employment-owner/reserve', proof);
  assert.equal(reserved.body.ok, true);
  assert.equal(reserved.body.owner, 'TRANSFER_PENDING');

  const competing = await post(instance, '/employment-owner/reserve', {
    ...proof, reservationId: '33333333-3333-4333-8333-333333333333'
  });
  assert.equal(competing.body.error, 'EMPLOYMENT_TRANSFER_RECOVERY_REQUIRED');

  const committed = await post(instance, '/employment-owner/commit', proof);
  assert.equal(committed.body.ok, true);
  assert.equal(committed.body.owner, 'CORE');

  const status = await post(instance, '/employment-owner/status', proof);
  assert.equal(status.body.owner, 'CORE');
  assert.equal(status.body.sourceHash, sourceHash);
});

test('employment ownership cannot be reserved or committed without current sender-lock proof', async () => {
  const instance = makeDurableObject();
  const proof = { lockToken: token, lockFence: 1, actorId, sourceHash, reservationId };
  const reserved = await post(instance, '/employment-owner/reserve', proof);
  assert.equal(reserved.status, 409);
  assert.equal(reserved.body.error, 'SENDER_LOCK_NOT_OWNER');
});

test('an interrupted transfer remains pending until explicitly aborted under a valid sender lock', async () => {
  const instance = makeDurableObject();
  const lockFence = await acquire(instance);
  const proof = { lockToken: token, lockFence, actorId, sourceHash, reservationId };
  assert.equal((await post(instance, '/employment-owner/reserve', proof)).body.owner, 'TRANSFER_PENDING');
  const aborted = await post(instance, '/employment-owner/abort', proof);
  assert.equal(aborted.body.owner, 'LEGACY');
  const status = await post(instance, '/employment-owner/status', proof);
  assert.equal(status.body.owner, 'LEGACY');
});
