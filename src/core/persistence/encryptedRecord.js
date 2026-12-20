const PREFIX = 'core:v2:';

function encode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}

function decode(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

function contextBytes(context) {
  if (!context || typeof context !== 'object' ||
      !['core_v2_tasks', 'core_v2_journeys', 'core_v2_business_state', 'core_v2_business_ledger_state', 'core_v2_projects', 'privacy_account_erasure_jobs'].includes(context.table) ||
      typeof context.actorId !== 'string' || !context.actorId ||
      typeof context.recordId !== 'string' || !context.recordId ||
      !Number.isSafeInteger(context.version) || context.version < 1 ||
      typeof context.status !== 'string' || !context.status) return null;
  return new TextEncoder().encode(JSON.stringify([
    'mrAI:core-record:v2', context.table, context.actorId,
    context.recordId, context.version, context.status
  ]));
}

async function deriveKey(secret) {
  if (typeof secret !== 'string' || secret.length < 32) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('mrAI:core-record:v2:' + secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Encrypt complete Core records and authenticate their D1 row identity as AAD. */
export async function encryptCoreRecord(record, secret, context) {
  const key = await deriveKey(secret);
  const additionalData = contextBytes(context);
  if (!key || !additionalData || !record || typeof record !== 'object' || Array.isArray(record)) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData },
    key,
    new TextEncoder().encode(JSON.stringify(record))
  );
  return PREFIX + encode(new Uint8Array([...iv, ...new Uint8Array(ciphertext)]));
}

/** Wrong keys, altered ciphertext, altered row identity and legacy plaintext fail closed. */
export async function decryptCoreRecord(value, secret, context) {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return null;
  const key = await deriveKey(secret);
  const additionalData = contextBytes(context);
  if (!key || !additionalData) return null;
  try {
    const bytes = decode(value.slice(PREFIX.length));
    if (bytes.length <= 12) return null;
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData },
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
