import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCoreRecordKeyRing, encryptCoreRecord, decryptCoreRecord, requiresCoreRecordEncryption
} from '../src/core/persistence/recordEncryption.js';

const ring = createCoreRecordKeyRing({
  activeKeyVersion: 'k2',
  keys: { k1: 'old-test-secret-that-is-long-enough-0001', k2: 'new-test-secret-that-is-long-enough-0002' }
});
const context = Object.freeze({
  table: 'core_v2_tasks', actorId: 'wa:actor-1', recordId: 'task-1', schemaVersion: 1
});

test('Core record encryption round-trips and emits a versioned ciphertext envelope', async () => {
  const record = { taskId: 'task-1', privateNarrative: 'Sensitive grievance text' };
  const encrypted = await encryptCoreRecord(record, context, ring);
  assert.match(encrypted, /^mrai-core-record:v2:k2:/);
  assert.notEqual(encrypted.includes('Sensitive grievance text'), true);
  const result = await decryptCoreRecord(encrypted, context, ring);
  assert.deepEqual(result.record, record);
  assert.equal(result.keyVersion, 'k2');
});

test('Core record ciphertext is authenticated to actor, record, table and schema', async () => {
  const encrypted = await encryptCoreRecord({ privateValue: 'secret' }, context, ring);
  for (const changed of [
    { ...context, actorId: 'wa:actor-2' },
    { ...context, recordId: 'task-2' },
    { ...context, table: 'core_v2_journeys' },
    { ...context, schemaVersion: 2 }
  ]) {
    await assert.rejects(decryptCoreRecord(encrypted, changed, ring), /AUTHENTICATION_FAILED/);
  }
});

test('Core record decryption supports an explicitly retained prior key version', async () => {
  const oldRing = createCoreRecordKeyRing({
    activeKeyVersion: 'k1',
    keys: { k1: ring.keys.k1 }
  });
  const encrypted = await encryptCoreRecord({ status: 'PARKED' }, context, oldRing);
  const rotatedRing = createCoreRecordKeyRing({
    activeKeyVersion: 'k2',
    keys: { k1: ring.keys.k1, k2: ring.keys.k2 }
  });
  const result = await decryptCoreRecord(encrypted, context, rotatedRing);
  assert.equal(result.record.status, 'PARKED');
  assert.equal(result.keyVersion, 'k1');
});

test('Core record decryption fails closed for unavailable keys and tampered ciphertext', async () => {
  const encrypted = await encryptCoreRecord({ privateValue: 'secret' }, context, ring);
  const missingOldKey = createCoreRecordKeyRing({
    activeKeyVersion: 'k2', keys: { k2: ring.keys.k2 }
  });
  await assert.rejects(decryptCoreRecord(encrypted, context, missingOldKey), /KEY_UNAVAILABLE/);
  const tampered = encrypted.slice(0, -1) + (encrypted.endsWith('A') ? 'B' : 'A');
  await assert.rejects(decryptCoreRecord(tampered, context, ring));
});

test('Core record encryption rejects weak or malformed key configuration', () => {
  assert.throws(() => createCoreRecordKeyRing({
    activeKeyVersion: 'k1', keys: { k1: 'short' }
  }), /ACTIVE_KEY_MISSING/);
  assert.throws(() => createCoreRecordKeyRing({
    activeKeyVersion: 'bad version', keys: { 'bad version': 'x'.repeat(40) }
  }), /KEY_RING_INVALID/);
});

test('sensitive Core capability records share the same mandatory encryption policy', () => {
  assert.equal(requiresCoreRecordEncryption({ capabilityId: 'employment.worklife' }), true);
  assert.equal(requiresCoreRecordEncryption({ capability: 'employment.worklife' }), true);
  assert.equal(requiresCoreRecordEncryption({ capabilityId: 'procurement.public_tenders' }), true);
  assert.equal(requiresCoreRecordEncryption({ capability: 'procurement.public_tenders' }), true);
  assert.equal(requiresCoreRecordEncryption({ capabilityId: 'commerce.food' }), false);
});
