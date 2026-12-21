import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1LegacyJourneyHandoverStore } from '../src/core/compatibility/d1LegacyJourneyHandoverStore.js';

const payload = '{"step":"x"}';
const actorId = 'actor:123';
const now = 1700000000000;

function input() {
  return {
    plan: {
      ok: true,
      automaticTransferAllowed: true,
      source: 'mrai_journey_state',
      actorId,
      sourceVersion: 1234,
      sourceHash: '034138f4542eadf491e7fb6c8cbbecdb6b5c9b48b1faf8461f1e58f298350f30'
    },
    legacyPhoneNumber: '27821234567',
    sourcePayload: payload,
    identity: {
      actorId, verified: true, provider: 'GREEN_API',
      channel: 'WHATSAPP', identityVersion: '1699999999999'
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
      state: { step: 'x' }
    },
    messageHash: 'b'.repeat(64),
    now
  };
}

function fakeDb(changes = [1, 1, 1]) {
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
      assert.equal(items.length, 3);
      return changes.map((count) => ({ meta: { changes: count } }));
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
  assert.match(db.statements[2].sql, /^UPDATE whatsapp_inbound_events/);
  assert.match(db.statements[0].sql, /e\.processing_token=\?/);
  assert.match(db.statements[1].sql, /s\.state_json=\?/);
  assert.match(db.statements[2].sql, /e\.identity_verified=1/);
});

test('a failed conditional statement is reported as a conflict, never success', async () => {
  const db = fakeDb([1, 0, 0]);
  const result = await createD1LegacyJourneyHandoverStore(db).transfer(input());
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LEGACY_HANDOVER_CONFLICT');
  assert.equal(result.writesPerformed, false);
});

test('unverified identity, mismatched actor, or manual-review plan cannot write', async () => {
  const db = fakeDb();
  const unverified = input();
  unverified.identity.verified = false;
  assert.equal((await createD1LegacyJourneyHandoverStore(db).transfer(unverified)).code,
    'LEGACY_HANDOVER_TRANSFER_INPUT_INVALID');

  const mismatched = input();
  mismatched.plan.actorId = 'another-actor';
  assert.equal((await createD1LegacyJourneyHandoverStore(db).transfer(mismatched)).code,
    'LEGACY_HANDOVER_TRANSFER_INPUT_INVALID');

  const manual = input();
  manual.plan.automaticTransferAllowed = false;
  assert.equal((await createD1LegacyJourneyHandoverStore(db).transfer(manual)).code,
    'LEGACY_HANDOVER_TRANSFER_INPUT_INVALID');
  assert.equal(db.statements.length, 0);
});

test('a changed source payload cannot transfer the legacy checkpoint', async () => {
  const db = fakeDb();
  const changed = input();
  changed.sourcePayload = '{"step":"changed"}';
  const result = await createD1LegacyJourneyHandoverStore(db).transfer(changed);
  assert.equal(result.code, 'LEGACY_HANDOVER_SOURCE_HASH_MISMATCH');
  assert.equal(db.statements.length, 0);
});
