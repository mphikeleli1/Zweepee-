import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptCoreRecord, decryptCoreRecord, hasCoreRecordEncryptionKey } from '../src/core/persistence/encryptedRecord.js';

const KEY = 'test-only-core-record-encryption-key-123456';
const record = { actorId: 'wa:1', confirmedAnswers: [{ questionId: 'id', value: 'private answer' }] };
const context = { table: 'core_v2_journeys', actorId: 'wa:1', recordId: 'j-1', version: 1, status: 'ACTIVE' };

test('Core record encryption never serialises sensitive values as plaintext', async () => {
  const encrypted = await encryptCoreRecord(record, KEY, context);
  assert.match(encrypted, /^core:v1:/);
  assert.equal(encrypted.includes('private answer'), false);
  assert.deepEqual(await decryptCoreRecord(encrypted, KEY, context), record);
});

test('Core record decryption fails closed for wrong keys, tampering and legacy plaintext', async () => {
  const encrypted = await encryptCoreRecord(record, KEY, context);
  assert.equal(await decryptCoreRecord(encrypted, 'wrong-key-that-is-long-enough-123', context), null);
  const tamperIndex = 'core:v2:'.length + 2;
  const tampered = encrypted.slice(0, tamperIndex) + (encrypted[tamperIndex] === 'A' ? 'B' : 'A') + encrypted.slice(tamperIndex + 1);
  assert.equal(await decryptCoreRecord(tampered, KEY, context), null);
  assert.equal(await decryptCoreRecord(JSON.stringify(record), KEY, context), null);
});

test('Core record encryption requires a sufficiently strong configured secret', async () => {
  assert.equal(hasCoreRecordEncryptionKey('short'), false);
  assert.equal(await encryptCoreRecord(record, 'short', context), null);
  assert.equal(await decryptCoreRecord('core:v2:invalid', 'short', context), null);
});
