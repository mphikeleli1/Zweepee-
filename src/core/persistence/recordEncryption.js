/**
 * Shared authenticated encryption for Core private record payloads.
 *
 * Ciphertext is bound to its table purpose, actor, record identity and schema
 * version. This module deliberately does not decide which fields may remain
 * queryable; stores must keep only reviewed, non-sensitive index envelopes.
 */
const PREFIX = 'mrai-core-record:v2:';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const base64urlEncode = (bytes) => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};
const base64urlDecode = (value) => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('CORE_RECORD_CIPHERTEXT_INVALID');
  }
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
};

function validateContext(context) {
  if (!context || typeof context !== 'object' ||
      typeof context.table !== 'string' || !/^[a-z][a-z0-9_]{1,63}$/.test(context.table) ||
      typeof context.actorId !== 'string' || !context.actorId.trim() || context.actorId.length > 160 ||
      typeof context.recordId !== 'string' || !context.recordId.trim() || context.recordId.length > 180 ||
      !Number.isSafeInteger(context.schemaVersion) || context.schemaVersion < 1) {
    throw new TypeError('CORE_RECORD_ENCRYPTION_CONTEXT_INVALID');
  }
  return Object.freeze({
    table: context.table,
    actorId: context.actorId,
    recordId: context.recordId,
    schemaVersion: context.schemaVersion
  });
}

function validateKeyRing(keyRing) {
  if (!keyRing || typeof keyRing !== 'object' ||
      typeof keyRing.activeKeyVersion !== 'string' ||
      !/^[A-Za-z0-9_-]{1,32}$/.test(keyRing.activeKeyVersion) ||
      !keyRing.keys || typeof keyRing.keys !== 'object') {
    throw new TypeError('CORE_RECORD_ENCRYPTION_KEY_RING_INVALID');
  }
  const activeSecret = keyRing.keys[keyRing.activeKeyVersion];
  if (typeof activeSecret !== 'string' || activeSecret.length < 32) {
    throw new TypeError('CORE_RECORD_ENCRYPTION_ACTIVE_KEY_MISSING');
  }
  return keyRing;
}

async function importKey(secret) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('CORE_RECORD_ENCRYPTION_KEY_UNAVAILABLE');
  }
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

function additionalData(context) {
  return encoder.encode(JSON.stringify([
    PREFIX, context.table, context.actorId, context.recordId, context.schemaVersion
  ]));
}

export async function encryptCoreRecord(record, contextInput, keyRingInput) {
  const context = validateContext(contextInput);
  const keyRing = validateKeyRing(keyRingInput);
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new TypeError('CORE_RECORD_PAYLOAD_INVALID');
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const keyVersion = keyRing.activeKeyVersion;
  const key = await importKey(keyRing.keys[keyVersion]);
  const ciphertext = await crypto.subtle.encrypt({
    name: 'AES-GCM', iv, additionalData: additionalData(context), tagLength: 128
  }, key, encoder.encode(JSON.stringify(record)));
  return `${PREFIX}${keyVersion}:${base64urlEncode(new Uint8Array([...iv, ...new Uint8Array(ciphertext)]))}`;
}

export async function decryptCoreRecord(value, contextInput, keyRingInput) {
  const context = validateContext(contextInput);
  const keyRing = validateKeyRing(keyRingInput);
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) {
    throw new Error('CORE_RECORD_CIPHERTEXT_INVALID');
  }
  const remainder = value.slice(PREFIX.length);
  const separator = remainder.indexOf(':');
  if (separator < 1) throw new Error('CORE_RECORD_CIPHERTEXT_INVALID');
  const keyVersion = remainder.slice(0, separator);
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(keyVersion)) throw new Error('CORE_RECORD_KEY_VERSION_INVALID');
  const secret = keyRing.keys[keyVersion];
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('CORE_RECORD_DECRYPTION_KEY_UNAVAILABLE');
  }
  const packed = base64urlDecode(remainder.slice(separator + 1));
  if (packed.length < 29) throw new Error('CORE_RECORD_CIPHERTEXT_INVALID');
  const key = await importKey(secret);
  let plaintext;
  try {
    plaintext = await crypto.subtle.decrypt({
      name: 'AES-GCM',
      iv: packed.slice(0, 12),
      additionalData: additionalData(context),
      tagLength: 128
    }, key, packed.slice(12));
  } catch (_) {
    throw new Error('CORE_RECORD_AUTHENTICATION_FAILED');
  }
  let record;
  try { record = JSON.parse(decoder.decode(plaintext)); }
  catch (_) { throw new Error('CORE_RECORD_PAYLOAD_INVALID'); }
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error('CORE_RECORD_PAYLOAD_INVALID');
  }
  return Object.freeze({ record, keyVersion });
}

/**
 * Create a key-ring from explicit server-side versioned secrets. Secrets must
 * come from Worker secrets, never D1, source control, WhatsApp or task payloads.
 */
export function createCoreRecordKeyRing({ activeKeyVersion, keys } = {}) {
  const ring = validateKeyRing({ activeKeyVersion, keys });
  return Object.freeze({
    activeKeyVersion: ring.activeKeyVersion,
    keys: Object.freeze({ ...ring.keys })
  });
}

/** Sensitive domain records must never fall back to plaintext Core D1 storage. */
export function requiresCoreRecordEncryption(record) {
  const capability = record?.capabilityId || record?.capability;
  return capability === 'employment.worklife' || capability === 'procurement.public_tenders';
}
