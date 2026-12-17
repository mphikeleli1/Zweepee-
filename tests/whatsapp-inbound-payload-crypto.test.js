import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptInboundPayload, decryptInboundPayload } from '../src/whatsapp/inboundPayloadCrypto.js';

const KEY = 'test-inbound-encryption-key-32-characters';

test('inbound recovery payload is encrypted and round-trips only with its key', async () => {
  const payload = { sender: '+27123456789', messageText: 'My child needs Grade 8 placement', location: { latitude: -26.2, longitude: 28.0 } };
  const ciphertext = await encryptInboundPayload(payload, KEY);
  assert.match(ciphertext, /^enc:v1:/);
  assert.equal(ciphertext.includes(payload.messageText), false);
  assert.equal(ciphertext.includes(payload.sender), false);
  assert.deepEqual(await decryptInboundPayload(ciphertext, KEY), payload);
  await assert.rejects(() => decryptInboundPayload(ciphertext, 'a-different-key-that-is-at-least-32-characters'), /OperationError|decrypt/i);
});

test('inbound recovery encryption refuses a missing or weak key', async () => {
  await assert.rejects(() => encryptInboundPayload({ messageText: 'private' }, 'short'), /INBOUND_DATA_ENCRYPTION_KEY/);
});

test('legacy plaintext recovery payloads are readable only for migration compatibility', async () => {
  assert.deepEqual(await decryptInboundPayload(JSON.stringify({ sender: 'test', messageText: 'legacy' }), KEY), {
    sender: 'test', messageText: 'legacy'
  });
});
