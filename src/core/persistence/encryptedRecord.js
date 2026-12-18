const PREFIX = 'core:v1:';

function encode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}

function decode(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

async function deriveKey(secret) {
  if (typeof secret !== 'string' || secret.length < 32) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('mrAI:core-record:v1:' + secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Encrypt complete Core task/journey records; never fall back to plaintext. */
export async function encryptCoreRecord(record, secret) {
  const key = await deriveKey(secret);
  if (!key || !record || typeof record !== 'object' || Array.isArray(record)) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify(record))
  );
  return PREFIX + encode(new Uint8Array([...iv, ...new Uint8Array(ciphertext)]));
}

/** Core records require the current encrypted format; legacy plaintext is quarantined. */
export async function decryptCoreRecord(value, secret) {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return null;
  const key = await deriveKey(secret);
  if (!key) return null;
  try {
    const bytes = decode(value.slice(PREFIX.length));
    if (bytes.length <= 12) return null;
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(0, 12) },
      key,
      bytes.slice(12)
    );
    const record = JSON.parse(new TextDecoder().decode(plaintext));
    return record && typeof record === 'object' && !Array.isArray(record) ? record : null;
  } catch (_) {
    return null;
  }
}

export function hasCoreRecordEncryptionKey(secret) {
  return typeof secret === 'string' && secret.length >= 32;
}
