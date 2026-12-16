import test from 'node:test';
import assert from 'node:assert/strict';
import { createLegacyStateReader } from '../src/core/compatibility/legacyStateReader.js';

function makeDb(row) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      calls.push(sql);
      return {
        bind(...args) {
          calls.push(args);
          return { async first() { return row; } };
        }
      };
    }
  };
}

test('legacy state bridge reads the durable checkpoint without writing or mutating it', async () => {
  const payload = JSON.stringify({
    cart: [{ sku: 'meal-1', quantity: 2 }],
    deliveryQuote: { quoteId: 'quote-1', expiresAt: 123456 },
    parkedFlow: { step: 'AWAITING_ADDRESS' },
    pendingUniversalExecution: { actionId: 'action-1' }
  });
  const db = makeDb({ state_json: payload, updated_at: 1234 });
  const reader = createLegacyStateReader(db);
  const result = await reader.readSnapshot('+27 82 123 4567');

  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'LEGACY_STATE_READ');
  assert.equal(result.source, 'mrai_journey_state');
  assert.equal(result.actorId, '27821234567');
  assert.equal(result.sourceVersion, 1234);
  assert.equal(result.sourcePayload, payload);
  assert.deepEqual(result.state, JSON.parse(payload));
  assert.equal(db.calls.filter((call) => typeof call === 'string').length, 1);
  assert.match(db.calls[0], /^SELECT state_json, updated_at FROM mrai_journey_state/);
  assert.equal(Object.isFrozen(result.state), true);
  assert.equal(Object.isFrozen(result.state.cart), true);
  assert.equal(Object.isFrozen(result.state.cart[0]), true);
});

test('legacy state bridge returns an explicit empty snapshot when no checkpoint exists', async () => {
  const result = await createLegacyStateReader(makeDb(null)).readSnapshot('27821234567');
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'LEGACY_STATE_EMPTY');
  assert.deepEqual(result.state, {});
  assert.equal(result.sourceVersion, null);
});

test('legacy state bridge rejects invalid actors and corrupt or malformed checkpoints', async () => {
  assert.deepEqual(
    await createLegacyStateReader(makeDb(null)).readSnapshot('not-a-phone'),
    { ok: false, code: 'LEGACY_STATE_ACTOR_INVALID' }
  );
  assert.equal((await createLegacyStateReader(makeDb({ state_json: '{', updated_at: 1 })).readSnapshot('27821234567')).code,
    'LEGACY_STATE_JSON_CORRUPT');
  assert.equal((await createLegacyStateReader(makeDb({ state_json: '[]', updated_at: 1 })).readSnapshot('27821234567')).code,
    'LEGACY_STATE_SHAPE_INVALID');
  assert.equal((await createLegacyStateReader(makeDb({ state_json: '{}', updated_at: 'bad' })).readSnapshot('27821234567')).code,
    'LEGACY_STATE_VERSION_INVALID');
});

test('legacy state bridge never accepts a missing or non-D1 database', () => {
  assert.throws(() => createLegacyStateReader(null), /D1-compatible/);
});
