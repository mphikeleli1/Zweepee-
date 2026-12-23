import test from 'node:test';
import assert from 'node:assert/strict';
import { UserPassportDO } from '../src/agents/personalAgent.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';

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
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    assert.equal((await lockRequest(instance, '/inbound-lock/acquire', owner)).status, 200);
    const before = state.values.get('whatsapp-inbound-lock').expiresAt;
    assert.equal((await lockRequest(instance, '/inbound-lock/renew', other)).status, 409);
    now += 1;
    assert.equal((await lockRequest(instance, '/inbound-lock/renew', owner)).status, 200);
    assert.ok(state.values.get('whatsapp-inbound-lock').expiresAt > before);
  } finally {
    Date.now = realNow;
  }
});


test('session persistence refuses writes when sender lease ownership is lost', async () => {
  const kvWrites = [];
  const kvEngine = Object.create(WhatsAppSessionEngine.prototype);
  kvEngine.db = null;
  kvEngine.kvSessions = { async put(...args) { kvWrites.push(args); } };
  kvEngine.assertWriteOwnership = async () => { throw new Error('lease lost'); };
  await assert.rejects(
    kvEngine.saveSession('27820000000', { waId: '27820000000', step: 'STATE_IDLE' }),
    /lease lost/
  );
  assert.equal(kvWrites.length, 0, 'stale owner must not update the session KV');

  const d1Writes = [];
  const d1Engine = Object.create(WhatsAppSessionEngine.prototype);
  d1Engine.db = {};
  d1Engine.kvSessions = { async put(...args) { kvWrites.push(args); } };
  d1Engine.employmentJourney = {
    async saveUniversalJourneyState() { d1Writes.push('durable'); return { success: true }; }
  };
  d1Engine.selfAwareness = { async checkpoint() { d1Writes.push('self'); return { success: true }; } };
  d1Engine.assertWriteOwnership = async () => { throw new Error('fence changed'); };
  await assert.rejects(
    d1Engine.saveSession('27820000000', { waId: '27820000000', pendingOrchestration: { tasks: [] } }),
    /fence changed/
  );
  assert.deepEqual(d1Writes, [], 'stale owner must not update durable session state');
  assert.equal(kvWrites.length, 0);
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


test('sender lease is exactly 90 seconds and fencing increases after expiry', async () => {
  const state = makeState();
  const instance = new UserPassportDO(state, {});
  const firstToken = '11111111-1111-4111-8111-111111111111';
  const secondToken = '22222222-2222-4222-8222-222222222222';
  const before = Date.now();
  const firstResponse = await lockRequest(instance, '/inbound-lock/acquire', firstToken);
  const firstGrant = await firstResponse.json();
  const firstLease = state.values.get('whatsapp-inbound-lock');
  assert.equal(firstResponse.status, 200);
  assert.ok(firstLease.expiresAt >= before + 90_000);
  assert.ok(firstLease.expiresAt <= Date.now() + 90_000);

  state.values.set('whatsapp-inbound-lock', { ...firstLease, expiresAt: Date.now() - 1 });
  const secondResponse = await lockRequest(instance, '/inbound-lock/acquire', secondToken);
  const secondGrant = await secondResponse.json();
  assert.equal(secondResponse.status, 200);
  assert.ok(secondGrant.fence > firstGrant.fence, 'reclaimed lease must receive a higher fencing number');
  assert.equal((await lockRequest(instance, '/inbound-lock/release', firstToken)).status, 409);
});


async function employmentOwnerRequest(instance, action, proof) {
  return instance.fetch(new Request('https://do.example/employment-owner/' + action, {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify(proof)
  }));
}

test('employment owner handover reserves, commits and safely replays the same Core commit', async () => {
  const state = makeState();
  const instance = new UserPassportDO(state, {});
  const lockToken = '11111111-1111-4111-8111-111111111111';
  const reservationId = '22222222-2222-4222-8222-222222222222';
  const proof = {
    lockToken, lockFence:1, actorId:'actor-27820000000',
    sourceHash:'a'.repeat(64), reservationId
  };
  assert.equal((await lockRequest(instance, '/inbound-lock/acquire', lockToken)).status, 200);
  const reserved = await employmentOwnerRequest(instance, 'reserve', proof);
  assert.equal(reserved.status, 200);
  assert.equal((await reserved.json()).owner, 'TRANSFER_PENDING');
  const committed = await employmentOwnerRequest(instance, 'commit', proof);
  assert.equal(committed.status, 200);
  const committedBody = await committed.json();
  assert.equal(committedBody.owner, 'CORE');
  const replay = await employmentOwnerRequest(instance, 'commit', proof);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).replay, true);
  assert.equal(state.values.get('employment-onboarding-owner').owner, 'CORE');
});

test('employment owner reservation cannot be committed by another actor or source snapshot', async () => {
  const state = makeState();
  const instance = new UserPassportDO(state, {});
  const lockToken = '11111111-1111-4111-8111-111111111111';
  const proof = {
    lockToken, lockFence:1, actorId:'actor-27820000000',
    sourceHash:'a'.repeat(64), reservationId:'22222222-2222-4222-8222-222222222222'
  };
  assert.equal((await lockRequest(instance, '/inbound-lock/acquire', lockToken)).status, 200);
  assert.equal((await employmentOwnerRequest(instance, 'reserve', proof)).status, 200);
  const mismatch = await employmentOwnerRequest(instance, 'commit', {
    ...proof, sourceHash:'b'.repeat(64)
  });
  assert.equal(mismatch.status, 409);
  assert.equal(state.values.get('employment-onboarding-owner').owner, 'TRANSFER_PENDING');
});


test('employment owner can abort only its exact pending reservation and restore legacy ownership', async () => {
  const state = makeState();
  const instance = new UserPassportDO(state, {});
  const lockToken = '11111111-1111-4111-8111-111111111111';
  const proof = {
    lockToken, lockFence:1, actorId:'actor-27820000000',
    sourceHash:'c'.repeat(64), reservationId:'33333333-3333-4333-8333-333333333333'
  };
  assert.equal((await lockRequest(instance, '/inbound-lock/acquire', lockToken)).status, 200);
  assert.equal((await employmentOwnerRequest(instance, 'reserve', proof)).status, 200);
  const aborted = await employmentOwnerRequest(instance, 'abort', proof);
  assert.equal(aborted.status, 200);
  const body = await aborted.json();
  assert.equal(body.owner, 'LEGACY');
  assert.equal(state.values.get('employment-onboarding-owner').owner, 'LEGACY');
});


test('clean employment activation moves only a LEGACY owner to Core and is replay-safe', async () => {
  const state = makeState();
  const instance = new UserPassportDO(state, {});
  const lockToken = '11111111-1111-4111-8111-111111111111';
  const proof = {
    lockToken, lockFence:1, actorId:'actor-27820000000',
    sourceHash:'d'.repeat(64), reservationId:'44444444-4444-4444-8444-444444444444'
  };
  assert.equal((await lockRequest(instance, '/inbound-lock/acquire', lockToken)).status, 200);
  const activated = await employmentOwnerRequest(instance, 'activate-core', proof);
  assert.equal(activated.status, 200);
  assert.equal((await activated.json()).owner, 'CORE');
  const replay = await employmentOwnerRequest(instance, 'activate-core', proof);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).replay, true);
  assert.equal(state.values.get('employment-onboarding-owner').activation, 'CLEAN_EMPLOYMENT_STATE');
});

test('clean employment activation cannot override a pending legacy handover', async () => {
  const state = makeState();
  const instance = new UserPassportDO(state, {});
  const lockToken = '11111111-1111-4111-8111-111111111111';
  const proof = {
    lockToken, lockFence:1, actorId:'actor-27820000000',
    sourceHash:'e'.repeat(64), reservationId:'55555555-5555-4555-8555-555555555555'
  };
  assert.equal((await lockRequest(instance, '/inbound-lock/acquire', lockToken)).status, 200);
  assert.equal((await employmentOwnerRequest(instance, 'reserve', proof)).status, 200);
  const activation = await employmentOwnerRequest(instance, 'activate-core', proof);
  assert.equal(activation.status, 409);
  assert.equal(state.values.get('employment-onboarding-owner').owner, 'TRANSFER_PENDING');
});


test('employment owner cannot abort a committed Core handover', async () => {
  const state = makeState();
  const instance = new UserPassportDO(state, {});
  const lockToken = '11111111-1111-4111-8111-111111111111';
  const proof = {
    lockToken, lockFence:1, actorId:'actor-27820000000',
    sourceHash:'f'.repeat(64), reservationId:'66666666-6666-4666-8666-666666666666'
  };
  assert.equal((await lockRequest(instance, '/inbound-lock/acquire', lockToken)).status, 200);
  assert.equal((await employmentOwnerRequest(instance, 'reserve', proof)).status, 200);
  assert.equal((await employmentOwnerRequest(instance, 'commit', proof)).status, 200);
  assert.equal((await employmentOwnerRequest(instance, 'abort', proof)).status, 409);
  assert.equal(state.values.get('employment-onboarding-owner').owner, 'CORE');
});
