import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1LegacyJourneyHandoverStore } from '../src/core/compatibility/d1LegacyJourneyHandoverStore.js';

const payload = '{"pendingDestinationClarification":{"city":"x"}}';
const actorId = 'actor:123';
const now = 1700000000000;

function input() {
  return {
    legacyPhoneNumber: '27821234567',
    sourceVersion: 1234,
    sourcePayload: payload,
    identity: {
      actorId, verified: true, provider: 'GREEN_API',
      channel: 'WHATSAPP', identityVersion: '1699999999999', address: '27821234567@c.us'
    },
    inboundClaim: {
      ok: true, authority: 'SHARED_INBOUND_EVENT_STORE',
      actorId, status: 'PROCESSING',
      eventId: 'GREEN_API:message-1',
      messageId: 'message-1',
      provider: 'GREEN_API',
      fencingToken: 'processing_fence_token_123456'
    },
    coreJourney: {
      schemaVersion: 1, journeyId: 'journey-1', actorId, taskId: 'task-1',
      status: 'ACTIVE', version: 1, createdAt: now, updatedAt: now,
      state: { pendingDestinationClarification: { city: 'x' } }
    },
    messageHash: 'b'.repeat(64),
    now
  };
}

function fakeDb({ changes = [1, 1, 1], failBatch = false } = {}) {
  const statements = [];
  return {
    statements,
    prepare(sql) {
      return {
        bind(...values) {
          statements.push({ sql, values });
          return { sql, values };
        }
      };
    },
    async batch(items) {
      assert.equal(items.length, 6);
      if (failBatch) throw new Error('D1 batch rolled back after a failed guard');
      return [
        { meta: { changes: changes[0] } }, { meta: { changes: 0 } },
        { meta: { changes: changes[1] } }, { meta: { changes: 0 } },
        { meta: { changes: changes[2] } }, { meta: { changes: 0 } }
      ];
    }
  };
}

test('atomic handover batches Core insert, legacy owner fence and Worker event binding', async () => {
  const db = fakeDb();
  const result = await createD1LegacyJourneyHandoverStore(db).transfer(input());
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'LEGACY_OWNERSHIP_TRANSFERRED');
  assert.equal(result.writesPerformed, true);
  assert.match(db.statements[0].sql, /^INSERT INTO core_v2_journeys/);
  assert.match(db.statements[1].sql, /^UPDATE mrai_journey_state/);
  assert.match(db.statements[2].sql, /^SELECT CASE WHEN changes\(\)=1/);
  assert.match(db.statements[3].sql, /^UPDATE mrai_journey_state/);
  assert.match(db.statements[4].sql, /^SELECT CASE WHEN changes\(\)=1/);
  assert.match(db.statements[5].sql, /^UPDATE whatsapp_inbound_events/);
  assert.match(db.statements[6].sql, /^SELECT CASE WHEN changes\(\)=1/);
  assert.match(db.statements[0].sql, /e\.processing_token=\?/);
  assert.match(db.statements[1].sql, /s\.state_json=\?/);
  assert.match(db.statements[2].sql, /e\.identity_verified=1/);
});

test('a failed conditional guard aborts the D1 batch instead of leaving partial ownership', async () => {
  const db = fakeDb({ failBatch: true });
  const result = await createD1LegacyJourneyHandoverStore(db).transfer(input());
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LEGACY_HANDOVER_TRANSACTION_FAILED');
  assert.equal(result.writesPerformed, false);
});

test('unverified identity, mismatched actor, or manual-review plan cannot write', async () => {
  const db = fakeDb();
  const unverified = input();
  unverified.identity.verified = false;
  assert.equal((await createD1LegacyJourneyHandoverStore(db).transfer(unverified)).code,
    'LEGACY_HANDOVER_TRANSFER_INPUT_INVALID');

  const mismatched = input();
  mismatched.identity.address = '27829999999@c.us';
  assert.equal((await createD1LegacyJourneyHandoverStore(db).transfer(mismatched)).code,
    'LEGACY_HANDOVER_TRANSFER_INPUT_INVALID');
  assert.equal(db.statements.length, 0);
});

test('a changed source payload cannot transfer the legacy checkpoint', async () => {
  const db = fakeDb();
  const changed = input();
  changed.sourcePayload = '{"unknownFutureField":true}';
  const result = await createD1LegacyJourneyHandoverStore(db).transfer(changed);
  assert.equal(result.code, 'LEGACY_HANDOVER_UNKNOWN_FIELDS');
  assert.equal(db.statements.length, 0);
});
