import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkerInboundEventBinding } from '../src/core/orchestration/workerInboundEventBinding.js';

function fakeDb() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (!sql.includes('SELECT core_prepared_result_json')) return null;
              const [provider, messageId, token, actorId, hash] = args;
              const row = db.rows.get(provider + ':' + messageId);
              if (!row || row.status !== 'PROCESSING' || row.processing_token !== token ||
                  row.core_actor_id !== actorId || row.core_message_hash !== hash) return null;
              return { core_prepared_result_json: row.core_prepared_result_json ?? null };
            },
            async run() {
              const key = sql.includes('SET core_actor_id =') ? args[3] + ':' + args[4] : args[2] + ':' + args[3];
              const row = rows.get(key);
              if (!row) return { meta: { changes: 0 } };
              if (sql.includes('SET core_actor_id =')) {
                const [actorId, hash, updatedAt, provider, messageId, token, allowedActor, allowedHash] = args;
                if (row.status !== 'PROCESSING' || row.processing_token !== token ||
                    (row.core_actor_id !== null && row.core_actor_id !== allowedActor) ||
                    (row.core_message_hash !== null && row.core_message_hash !== allowedHash)) {
                  return { meta: { changes: 0 } };
                }
                row.core_actor_id = actorId;
                row.core_message_hash = hash;
                row.core_updated_at = updatedAt;
                return { meta: { changes: 1 } };
              }
              const [value, updatedAt, provider, messageId, token, actorId, hash] = args;
              if (row.status !== 'PROCESSING' || row.processing_token !== token ||
                  row.core_actor_id !== actorId || row.core_message_hash !== hash) {
                return { meta: { changes: 0 } };
              }
              if (sql.includes('core_prepared_result_json')) row.core_prepared_result_json = value;
              else if (sql.includes('core_result_json')) row.core_result_json = value;
              row.core_updated_at = updatedAt;
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
}

const identity = {
  provider: 'GREEN_API', messageId: 'message-1', eventId: 'message-1', actorId: 'actor:1',
  messageHash: 'a'.repeat(64), workerClaimToken: 'worker_claim_token_123456'
};

test('Core binds to the existing Worker processing claim without creating another claim', async () => {
  const db = fakeDb();
  db.rows.set('GREEN_API:message-1', {
    status: 'PROCESSING', processing_token: identity.workerClaimToken,
    actor_id: '27820000000', identity_verified: 1,
    core_actor_id: null, core_message_hash: null
  });
  const binding = createWorkerInboundEventBinding(db);
  assert.deepEqual(await binding.bindCoreIdentity({ ...identity, now: 10 }), { ok: true, bound: true });
  const row = db.rows.get('GREEN_API:message-1');
  assert.equal(row.actor_id, '27820000000');
  assert.equal(row.identity_verified, 1);
  assert.equal(row.core_actor_id, identity.actorId);
  assert.equal(row.core_message_hash, identity.messageHash);
  assert.equal(row.status, 'PROCESSING');
  assert.equal(row.processing_token, identity.workerClaimToken);
});

test('a stale Worker claim cannot bind or write Core state', async () => {
  const db = fakeDb();
  db.rows.set('GREEN_API:message-1', {
    status: 'PROCESSING', processing_token: 'newer_worker_claim_token',
    core_actor_id: null, core_message_hash: null
  });
  const binding = createWorkerInboundEventBinding(db);
  assert.equal((await binding.bindCoreIdentity(identity)).code, 'WORKER_CORE_EVENT_BINDING_REJECTED');
  assert.equal((await binding.recordPreparedResult({ ...identity, result: { code: 'SAFE' } })).code,
    'WORKER_CORE_PREPARED_RESULT_NOT_RECORDED');
});

test('actor or message hash cannot be rebound to a different identity', async () => {
  const db = fakeDb();
  db.rows.set('GREEN_API:message-1', {
    status: 'PROCESSING', processing_token: identity.workerClaimToken,
    core_actor_id: 'actor:other', core_message_hash: identity.messageHash
  });
  const binding = createWorkerInboundEventBinding(db);
  assert.equal((await binding.bindCoreIdentity(identity)).code, 'WORKER_CORE_EVENT_BINDING_REJECTED');
});

test('prepared and final Core results require the same Worker token and actor/hash binding', async () => {
  const db = fakeDb();
  db.rows.set('GREEN_API:message-1', {
    status: 'PROCESSING', processing_token: identity.workerClaimToken,
    core_actor_id: identity.actorId, core_message_hash: identity.messageHash
  });
  const binding = createWorkerInboundEventBinding(db);
  assert.equal((await binding.recordPreparedResult({
    ...identity, result: { code: 'VALIDATED_ANSWER' }, now: 20
  })).ok, true);
  assert.deepEqual(JSON.parse(db.rows.get('GREEN_API:message-1').core_prepared_result_json),
    { code: 'VALIDATED_ANSWER' });
  assert.equal((await binding.recordCoreResult({
    ...identity, result: { outcome: 'CLARIFICATION_REQUIRED' }, now: 21
  })).ok, true);
  assert.deepEqual(JSON.parse(db.rows.get('GREEN_API:message-1').core_result_json),
    { outcome: 'CLARIFICATION_REQUIRED' });
});

test('completed or uncertain Worker events reject Core writes', async () => {
  const db = fakeDb();
  db.rows.set('GREEN_API:message-1', {
    status: 'COMPLETED', processing_token: null,
    core_actor_id: identity.actorId, core_message_hash: identity.messageHash
  });
  const binding = createWorkerInboundEventBinding(db);
  assert.equal((await binding.recordCoreResult({
    ...identity, result: { ok: true }
  })).code, 'WORKER_CORE_RESULT_NOT_RECORDED');
});

test('invalid identities and oversized results fail closed', async () => {
  const db = fakeDb();
  db.rows.set('GREEN_API:message-1', {
    status: 'PROCESSING', processing_token: identity.workerClaimToken,
    core_actor_id: identity.actorId, core_message_hash: identity.messageHash
  });
  const binding = createWorkerInboundEventBinding(db);
  assert.equal((await binding.bindCoreIdentity({ ...identity, messageHash: 'bad' })).code,
    'INVALID_WORKER_CORE_EVENT_BINDING');
  assert.equal((await binding.recordPreparedResult({
    ...identity, result: { payload: 'x'.repeat(121000) }
  })).code, 'WORKER_CORE_PREPARED_RESULT_INVALID_OR_TOO_LARGE');
});


test('claim returns the exact prepared answer for recovery under the same Worker token', async () => {
  const db = fakeDb();
  const prepared = {
    code: 'VALIDATED_JOURNEY_ANSWER',
    journeyId: 'journey-1',
    questionId: 'question-2',
    expectedJourneyVersion: 7,
    answer: 'Sandton',
    evidence: { start: 0, end: 7, text: 'Sandton' },
    inboundEventId: 'GREEN_API:message-1'
  };
  db.rows.set('GREEN_API:message-1', {
    status: 'PROCESSING', processing_token: identity.workerClaimToken,
    core_actor_id: identity.actorId, core_message_hash: identity.messageHash,
    core_prepared_result_json: JSON.stringify(prepared)
  });
  const binding = createWorkerInboundEventBinding(db);
  const claimed = await binding.claim({
    ...identity, message: 'Sandton', payload: null, eventTimestamp: 1000, now: 30
  });
  assert.equal(claimed.ok, true);
  assert.equal(claimed.claimed, true);
  assert.equal(claimed.token, identity.workerClaimToken);
  assert.deepEqual(claimed.preparedResult, prepared);
});

test('claim fails closed when the persisted prepared answer is corrupt', async () => {
  const db = fakeDb();
  db.rows.set('GREEN_API:message-1', {
    status: 'PROCESSING', processing_token: identity.workerClaimToken,
    core_actor_id: identity.actorId, core_message_hash: identity.messageHash,
    core_prepared_result_json: '{not-json'
  });
  const binding = createWorkerInboundEventBinding(db);
  const claimed = await binding.claim({
    ...identity, message: 'Sandton', payload: null, eventTimestamp: 1000, now: 30
  });
  assert.equal(claimed.ok, false);
  assert.equal(claimed.code, 'WORKER_CORE_EVENT_PREPARED_RESULT_CORRUPT');
});
