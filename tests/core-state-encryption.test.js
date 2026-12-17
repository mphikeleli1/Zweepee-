import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptCoreRecord, decryptCoreRecord, isEncryptedCoreRecord } from '../src/core/persistence/encryptedRecord.js';

const secret = 'test-core-state-encryption-key-32chars-minimum';

test('Core state records are encrypted and decrypt only with the same owner and record identity', async () => {
  const record = { actorId: 'actor-a', journeyId: 'journey-a', private: 'sensitive learner details' };
  const ciphertext = await encryptCoreRecord(record, secret, 'core_v2_journeys', 'actor-a', 'journey-a');
  assert.equal(isEncryptedCoreRecord(ciphertext), true);
  assert.equal(ciphertext.includes('sensitive learner details'), false);
  assert.deepEqual(await decryptCoreRecord(ciphertext, secret, 'core_v2_journeys', 'actor-a', 'journey-a'), record);
  await assert.rejects(decryptCoreRecord(ciphertext, secret, 'core_v2_journeys', 'actor-b', 'journey-a'));
  await assert.rejects(decryptCoreRecord(ciphertext, secret, 'core_v2_journeys', 'actor-a', 'journey-b'));
  await assert.rejects(decryptCoreRecord(ciphertext, secret, 'core_v2_approvals', 'actor-a', 'journey-a'));
});

test('Core state encryption rejects missing or weak keys and plaintext legacy records', async () => {
  await assert.rejects(encryptCoreRecord({ ok: true }, 'too-short', 'table', 'actor', 'id'), /CORE_STATE_ENCRYPTION_KEY_REQUIRED/);
  await assert.rejects(decryptCoreRecord(JSON.stringify({ private: true }), secret, 'table', 'actor', 'id'), /CORE_STATE_RECORD_NOT_ENCRYPTED/);
  assert.equal(isEncryptedCoreRecord(JSON.stringify({ private: true })), false);
});
