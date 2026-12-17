const PREFIX = 'enc:v1:';
function encode(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function decode(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(normalized), char => char.charCodeAt(0));
}
async function keyFor(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('CORE_STATE_ENCRYPTION_KEY_REQUIRED');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
function aad(table, actorId, recordId) {
  return new TextEncoder().encode('mrai-core-state:v1:' + table + ':' + actorId + ':' + recordId);
}
export async function encryptCoreRecord(record, secret, table, actorId, recordId) {
  const key = await keyFor(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(table, actorId, recordId) },
    key, new TextEncoder().encode(JSON.stringify(record))
  );
  return PREFIX + encode(new Uint8Array([...iv, ...new Uint8Array(ciphertext)]));
}
export async function decryptCoreRecord(value, secret, table, actorId, recordId) {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) throw new Error('CORE_STATE_RECORD_NOT_ENCRYPTED');
  const bytes = decode(value.slice(PREFIX.length));
  if (bytes.length < 29) throw new Error('CORE_STATE_CIPHERTEXT_INVALID');
  const key = await keyFor(secret);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: aad(table, actorId, recordId) },
    key, bytes.slice(12)
  );
  const record = JSON.parse(new TextDecoder().decode(plaintext));
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('CORE_STATE_RECORD_INVALID');
  return record;
}
export function isEncryptedCoreRecord(value) {
  return typeof value === 'string' && value.startsWith(PREFIX);
}
