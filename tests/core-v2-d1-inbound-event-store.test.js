import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1InboundEventStore } from '../src/core/orchestration/d1InboundEventStore.js';
import { decryptCoreRecord, isEncryptedCoreRecord } from '../src/core/persistence/encryptedRecord.js';
const KEY = 'test-core-state-encryption-key-32chars-minimum';

function fakeDb() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() {
              if (sql.includes('INSERT OR IGNORE')) {
                const [provider, eventId, actorId, messageHash, message, eventTimestamp, payloadJson, token, leaseExpiresAt, createdAt, updatedAt] = values;
                const key = provider + ':' + eventId;
                if (rows.has(key)) return { meta: { changes: 0 } };
                rows.set(key, {
                  provider, event_id: eventId, actor_id: actorId, message_hash: messageHash,
                  message_text: message, event_timestamp: eventTimestamp, payload_json: payloadJson,
                  status: 'PROCESSING', claim_token: token, lease_expires_at: leaseExpiresAt, result_json: null,
                  created_at: createdAt, updated_at: updatedAt
                });
                return { meta: { changes: 1 } };
              }
              if (sql.includes('UPDATE core_v2_inbound_events')) {
                if (sql.includes('SET result_json = ?')) {
                  const [resultJson, updatedAt, provider, eventId, actorId, messageHash, token] = values;
                  const row = rows.get(provider + ':' + eventId);
                  if (!row || row.actor_id !== actorId || row.message_hash !== messageHash ||
                      row.status !== 'PROCESSING' || row.claim_token !== token) {
                    return { meta: { changes: 0 } };
                  }
                  row.result_json = resultJson;
                  row.updated_at = updatedAt;
                  return { meta: { changes: 1 } };
                }
                if (sql.includes("SET status = 'PROCESSING'")) {
                  const [token, leaseExpiresAt, updatedAt, provider, eventId, actorId, messageHash] = values;
                  const row = rows.get(provider + ':' + eventId);
                  if (!row || row.actor_id !== actorId || row.message_hash !== messageHash ||
                      row.status !== 'RECOVERY_REQUIRED') return { meta: { changes: 0 } };
                  row.status = 'PROCESSING';
                  row.claim_token = token;
                  row.lease_expires_at = leaseExpiresAt;
                  row.updated_at = updatedAt;
                  return { meta: { changes: 1 } };
                }
                if (sql.includes('SET claim_token = ?')) {
                  const [token, leaseExpiresAt, updatedAt, provider, eventId, actorId, messageHash, now] = values;
                  const row = rows.get(provider + ':' + eventId);
                  if (!row || row.actor_id !== actorId || row.message_hash !== messageHash ||
                      row.status !== 'PROCESSING' || row.lease_expires_at > now) {
                    return { meta: { changes: 0 } };
                  }
                  row.claim_token = token;
                  row.lease_expires_at = leaseExpiresAt;
                  row.updated_at = updatedAt;
                  return { meta: { changes: 1 } };
                }
                const [resultJson, updatedAt, provider, eventId, actorId, messageHash, token] = values;
                const row = rows.get(provider + ':' + eventId);
                if (!row || row.actor_id !== actorId || row.message_hash !== messageHash ||
                    row.status !== 'PROCESSING' || row.claim_token !== token) {
                  return { meta: { changes: 0 } };
                }
                row.status = sql.includes("status = 'COMPLETED'") ? 'COMPLETED' : 'RECOVERY_REQUIRED';
                if (sql.includes('message_text = NULL')) { row.message_text = null; row.payload_json = null; }
                row.result_json = resultJson;
                row.claim_token = null;
                row.lease_expires_at = null;
                row.updated_at = updatedAt;
                return { meta: { changes: 1 } };
              }
              throw new Error('Unexpected SQL');
            },
            async first() {
              const [provider, eventId] = values;
              return rows.get(provider + ':' + eventId) || null;
            }
          };
        }
      };
    }
  };
}

const identity = {
  provider: 'GREEN_API',
  eventId: 'message-1',
  actorId: '27820000000@c.us',
  messageHash: 'a'.repeat(64),
  message: 'My original answer',
  eventTimestamp: 1000
};

test('claims a new inbound event once and blocks concurrent duplicate processing', async () => {
  const store = createD1InboundEventStore(fakeDb(), KEY);
  const first = await store.claim(identity);
  assert.equal(first.ok, true);
  assert.equal(first.claimed, true);
  const duplicate = await store.claim(identity);
  assert.deepEqual(duplicate, { ok: false, code: 'INBOUND_EVENT_ALREADY_PROCESSING' });
});

test('completed inbound events replay the recorded result without reprocessing', async () => {
  const storeDb = fakeDb();
  const store = createD1InboundEventStore(storeDb, KEY);
  const claim = await store.claim(identity);
  const result = { ok: true, outcome: 'EMPLOYMENT_ONBOARDING_STARTED', journeyId: 'journey-1' };
  assert.equal((await store.complete({ ...identity, token: claim.token, result })).ok, true);
  assert.equal([...storeDb.rows.values()][0].message_text, null);
  assert.equal(isEncryptedCoreRecord([...storeDb.rows.values()][0].result_json), true);
  const replay = await store.claim(identity);
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.result, result);
});

test('event identity cannot be transferred to another actor or changed content', async () => {
  const store = createD1InboundEventStore(fakeDb(), KEY);
  const claim = await store.claim(identity);
  await store.complete({ ...identity, token: claim.token, result: { ok: true } });
  assert.equal((await store.claim({ ...identity, actorId: '27829999999@c.us' })).code, 'INBOUND_EVENT_IDENTITY_CONFLICT');
  assert.equal((await store.claim({ ...identity, messageHash: 'b'.repeat(64) })).code, 'INBOUND_EVENT_IDENTITY_CONFLICT');
});

test('recovery-required events replay the recovery result and never re-enter interpretation', async () => {
  const storeDb = fakeDb();
  const store = createD1InboundEventStore(storeDb, KEY);
  const claim = await store.claim(identity);
  const result = { ok: false, code: 'TASKS_PERSISTED_JOURNEY_PARK_PENDING', retrySafe: true };
  await store.markRecoveryRequired({ ...identity, token: claim.token, result });
  assert.equal(isEncryptedCoreRecord([...storeDb.rows.values()][0].result_json), true);
  const replay = await store.claim(identity);
  assert.equal(replay.replay, true);
  assert.equal(replay.recoveryRequired, true);
  assert.deepEqual(replay.result, result);
});

test('a stale or forged claim token cannot complete an inbound event', async () => {
  const store = createD1InboundEventStore(fakeDb(), KEY);
  await store.claim(identity);
  const result = await store.complete({ ...identity, token: 'wrong-token', result: { ok: true } });
  assert.deepEqual(result, { ok: false, code: 'INBOUND_EVENT_COMPLETION_NOT_RECORDED' });
});


test('reclaims a recovery-required event without rerunning interpretation', async () => {
  const store = createD1InboundEventStore(fakeDb(), KEY);
  const claim = await store.claim(identity);
  const previousResult = { ok: false, code: 'TASKS_PERSISTED_JOURNEY_PARK_PENDING', retrySafe: true };
  await store.markRecoveryRequired({ ...identity, token: claim.token, result: previousResult });
  const reclaimed = await store.reclaimRecovery({ ...identity, previousResult });
  assert.equal(reclaimed.ok, true);
  assert.equal(reclaimed.claimed, true);
  assert.deepEqual(reclaimed.previousResult, previousResult);
  const recoveredResult = { ok: true, outcome: 'INBOUND_EVENT_RECOVERED' };
  assert.equal((await store.complete({ ...identity, token: reclaimed.token, result: recoveredResult })).ok, true);
  const replay = await store.claim(identity);
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.result, recoveredResult);
});


test('expired recovery lease can be reclaimed using its stored recovery result', async () => {
  const storeDb = fakeDb();
  const store = createD1InboundEventStore(storeDb, KEY);
  const claim = await store.claim({ ...identity, now: 100 });
  const previousResult = { ok: false, code: 'TASK_ADAPTER_START_PENDING', retrySafe: true };
  await store.markRecoveryRequired({ ...identity, token: claim.token, result: previousResult, now: 101 });
  const recovery = await store.reclaimRecovery({ ...identity, previousResult, now: 200 });
  assert.equal(recovery.ok, true);
  assert.equal(isEncryptedCoreRecord([...storeDb.rows.values()][0].result_json), true);
  const afterCrash = await store.claim({ ...identity, now: 120201 });
  assert.equal(afterCrash.ok, true);
  assert.equal(afterCrash.recovery, true);
  assert.deepEqual(afterCrash.previousResult, previousResult);
  assert.notEqual(afterCrash.token, recovery.token);
});

test('expired initial processing returns the original message payload for universal-gate recovery', async () => {
  const store = createD1InboundEventStore(fakeDb(), KEY);
  await store.claim({ ...identity, now: 100 });
  const stale = await store.claim({ ...identity, now: 120101 });
  assert.equal(stale.ok, true);
  assert.equal(stale.recovery, true);
  assert.equal(stale.staleInitial, true);
  assert.equal(stale.previousResult, null);
  assert.equal(stale.message, identity.message);
  assert.equal(stale.eventTimestamp, identity.eventTimestamp);
});


test('write-ahead validated answers survive an isolate crash and are returned for exact replay', async () => {
  const db = fakeDb();
  const store = createD1InboundEventStore(db, KEY);
  const claim = await store.claim({ ...identity, now: 100 });
  const preparedAnswer = {
    code: 'VALIDATED_JOURNEY_ANSWER',
    journeyId: 'journey-1',
    questionId: 'question-7',
    expectedJourneyVersion: 7,
    answer: 'Thabo Example',
    evidence: { start: 0, end: 12, text: 'Thabo Example' },
    inboundEventId: 'GREEN_API:message-1'
  };
  assert.equal((await store.recordPreparedResult({
    ...identity, token: claim.token, result: preparedAnswer, now: 101
  })).ok, true);

  const reclaimed = await store.claim({ ...identity, now: 120101 });
  assert.equal(reclaimed.ok, true);
  assert.equal(reclaimed.recovery, true);
  assert.deepEqual(reclaimed.previousResult, preparedAnswer);
  assert.equal(reclaimed.message, identity.message);
  assert.equal(reclaimed.eventTimestamp, identity.eventTimestamp);
});

test('typed provider payload is preserved across lease expiry and cleared after completion', async () => {
  const db = fakeDb();
  const store = createD1InboundEventStore(db, KEY);
  const payload = {
    type: 'location',
    location: { latitude: -26.1076, longitude: 28.0567 },
    providerMetadata: { messageId: 'message-1' }
  };
  const first = await store.claim({ ...identity, payload, now: 100 });
  assert.equal(first.ok, true);
  const stored = [...db.rows.values()][0];
  assert.equal(isEncryptedCoreRecord(stored.payload_json), true);
  assert.equal(isEncryptedCoreRecord(stored.message_text), true);
  assert.deepEqual((await decryptCoreRecord(stored.payload_json, KEY, 'core_v2_inbound_events', identity.actorId, identity.eventId + ':payload')).value, payload);
  const recovered = await store.claim({ ...identity, payload, now: 120101 });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.recovery, true);
  assert.deepEqual(recovered.payload, payload);
  assert.equal((await store.complete({ ...identity, token: recovered.token, result: { ok: true }, now: 120102 })).ok, true);
  assert.equal(stored.payload_json, null);
});

test('rejects invalid or oversized typed provider payloads before claiming event', async () => {
  const store = createD1InboundEventStore(fakeDb(), KEY);
  assert.equal((await store.claim({ ...identity, payload: [] })).code, 'INVALID_INBOUND_EVENT_PAYLOAD');
  assert.equal((await store.claim({ ...identity, payload: { blob: 'x'.repeat(260000) } })).code, 'INBOUND_EVENT_PAYLOAD_TOO_LARGE');
});
