import test from 'node:test';
import assert from 'node:assert/strict';
import { createWhatsAppCoreInboundEventCallbacks } from '../src/whatsapp/coreInboundEventCallbacks.js';

const identity = {
  provider: 'GREEN_API',
  eventId: 'core-event-1',
  actorId: '27820000000',
  messageHash: 'a'.repeat(64),
  token: 'worker-token-1'
};

function statefulD1({ actionCount = 0 } = {}) {
  const row = {
    provider: identity.provider,
    message_id: identity.eventId,
    actor_id: identity.actorId,
    status: 'PROCESSING',
    processing_token: identity.token,
    core_message_hash: null,
    core_prepared_result_json: null,
    core_result_json: null,
    processing_phase: 'SAFE_PREPARATION', side_effect_started_at: null
  };
  return {
    row,
    prepare(sql) {
      return { bind(...args) {
        return {
          async run() {
            if (sql.includes('SET core_message_hash = ?')) {
              const [hash, , provider, eventId, actorId, token, sameHash] = args;
              if (row.provider !== provider || row.message_id !== eventId ||
                  row.actor_id !== actorId || row.status !== 'PROCESSING' ||
                  row.processing_token !== token ||
                  (row.core_message_hash !== null && row.core_message_hash !== sameHash)) {
                return { meta: { changes: 0 } };
              }
              row.core_message_hash = hash;
              return { meta: { changes: 1 } };
            }
            if (sql.includes('SET processing_phase = CASE')) {
              const [phase, phaseAgain, requested, sidePhase, startedAt, updatedAt, coreUpdatedAt,
                provider, eventId, actorId, hash, token] = args;
              if (row.provider !== provider || row.message_id !== eventId ||
                  row.actor_id !== actorId || row.core_message_hash !== hash ||
                  row.status !== 'PROCESSING' || row.processing_token !== token) {
                return { meta: { changes: 0 } };
              }
              const rank = { SAFE_PREPARATION: 0, SESSION_MUTATION: 1, SIDE_EFFECT: 2 };
              if (rank[requested] > rank[row.processing_phase]) row.processing_phase = requested;
              if (sidePhase === 'SIDE_EFFECT' && row.side_effect_started_at == null) {
                row.side_effect_started_at = startedAt;
              }
              return { meta: { changes: 1 } };
            }
            if (sql.includes('SET core_prepared_result_json = ?')) {
              const [value, , provider, eventId, actorId, hash, token] = args;
              if (row.provider !== provider || row.message_id !== eventId ||
                  row.actor_id !== actorId || row.core_message_hash !== hash ||
                  row.status !== 'PROCESSING' || row.processing_token !== token) {
                return { meta: { changes: 0 } };
              }
              row.core_prepared_result_json = value;
              return { meta: { changes: 1 } };
            }
            if (sql.includes("SET status = 'COMPLETED'")) {
              if (sql.includes('NOT EXISTS') && actionCount > 0) return { meta: { changes: 0 } };
              const [value, , , , provider, eventId, actorId, hash, token] = args;
              if (row.provider !== provider || row.message_id !== eventId ||
                  row.actor_id !== actorId || row.core_message_hash !== hash ||
                  row.status !== 'PROCESSING' || row.processing_token !== token) {
                return { meta: { changes: 0 } };
              }
              row.status = 'COMPLETED';
              row.core_result_json = value;
              row.core_prepared_result_json = null;
              row.processing_token = null;
              return { meta: { changes: 1 } };
            }
            if (sql.includes('SET status = ?')) {
              const [status, value, , , , provider, eventId, actorId, hash, token] = args;
              if (row.provider !== provider || row.message_id !== eventId ||
                  row.actor_id !== actorId || row.core_message_hash !== hash ||
                  row.status !== 'PROCESSING' || row.processing_token !== token) {
                return { meta: { changes: 0 } };
              }
              row.status = status;
              row.core_result_json = value;
              row.processing_token = null;
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          },
          async first() {
            if (sql.includes('SELECT COUNT(*) AS total FROM whatsapp_inbound_actions')) {
              return { total: actionCount };
            }
            if (sql.includes('SELECT actor_id, core_message_hash, status, processing_token')) {
              return { ...row };
            }
            return null;
          }
        };
      }};
    }
  };
}

const callbacksFor = (db) => createWhatsAppCoreInboundEventCallbacks({
  db, encryptionSecret: 'a sufficiently long test-only encryption secret'
});

test('Core hash binds once to the exact Worker actor and processing token', async () => {
  const db = statefulD1();
  const callbacks = callbacksFor(db);
  assert.deepEqual(await callbacks.bindCoreMessageHash(identity), { ok: true });
  assert.equal(await callbacks.assertClaimOwnership(identity), true);
  assert.equal(await callbacks.assertClaimOwnership({ ...identity, actorId: '27829999999' }), false);
  assert.equal(await callbacks.assertClaimOwnership({ ...identity, token: 'stale-token' }), false);
  assert.deepEqual(await callbacks.bindCoreMessageHash({ ...identity, messageHash: 'b'.repeat(64) }), {
    ok: false, code: 'CORE_INBOUND_IDENTITY_BINDING_CONFLICT'
  });
});

test('phase markers are claim-token-bound and never downgrade SIDE_EFFECT', async () => {
  const db = statefulD1();
  const callbacks = callbacksFor(db);
  await callbacks.bindCoreMessageHash(identity);
  assert.deepEqual(await callbacks.markPhase({ identity, phase: 'SESSION_MUTATION' }), { ok: true, phase: 'SESSION_MUTATION' });
  assert.deepEqual(await callbacks.markPhase({ identity, phase: 'SIDE_EFFECT' }), { ok: true, phase: 'SIDE_EFFECT' });
  assert.deepEqual(await callbacks.markPhase({ identity, phase: 'SAFE_PREPARATION' }), { ok: true, phase: 'SAFE_PREPARATION' });
  assert.equal(db.row.processing_phase, 'SIDE_EFFECT');
  assert.deepEqual(await callbacks.markPhase({ identity: { ...identity, token: 'stale-token' }, phase: 'SESSION_MUTATION' }), {
    ok: false, code: 'CORE_INBOUND_PHASE_NOT_RECORDED'
  });
});

test('prepared Core results are encrypted and token-bound in the Worker event row', async () => {
  const db = statefulD1();
  const callbacks = callbacksFor(db);
  await callbacks.bindCoreMessageHash(identity);
  const result = await callbacks.recordPreparedResult({
    identity, result: { code: 'VALIDATED', answer: 'private answer' }, now: 1760000000000
  });
  assert.deepEqual(result, { ok: true });
  assert.match(db.row.core_prepared_result_json, /^enc:v1:/);
  assert.equal(db.row.core_prepared_result_json.includes('private answer'), false);
});

test('completion refuses unresolved outbound actions and only completes the owned Worker event', async () => {
  const db = statefulD1({ actionCount: 1 });
  const callbacks = callbacksFor(db);
  await callbacks.bindCoreMessageHash(identity);
  const blocked = await callbacks.complete({ identity, result: { outcome: 'done' } });
  assert.deepEqual(blocked, { ok: false, code: 'CORE_INBOUND_ACTION_RECONCILIATION_REQUIRED' });
  assert.equal(db.row.status, 'PROCESSING');

  // Verify a separate clean event can complete after its action ledger is clear.
  const fresh = statefulD1({ actionCount: 0 });
  const freshCallbacks = callbacksFor(fresh);
  await freshCallbacks.bindCoreMessageHash(identity);
  const completed = await freshCallbacks.complete({
    identity, result: { outcome: 'completed' }, now: 1760000000000
  });
  assert.deepEqual(completed, { ok: true });
  assert.equal(fresh.row.status, 'COMPLETED');
  assert.match(fresh.row.core_result_json, /^enc:v1:/);
  assert.equal(fresh.row.processing_token, null);
});

test('Core recovery is quarantined as UNCERTAIN until phase-aware replay is proven safe', async () => {
  const db = statefulD1();
  const callbacks = callbacksFor(db);
  await callbacks.bindCoreMessageHash(identity);
  const result = await callbacks.markRecoveryRequired({
    identity, result: { code: 'RETRY_PENDING' }, now: 1760000000000
  });
  assert.deepEqual(result, { ok: true, status: 'UNCERTAIN', retrySafe: false });
  assert.equal(db.row.status, 'UNCERTAIN');
  assert.match(db.row.core_result_json, /^enc:v1:/);
  assert.equal(db.row.processing_token, null);
});
