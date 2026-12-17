const PREFIX = 'enc:v1:';

function encode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}
function decode(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0));
}
async function deriveKey(secret) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('LEGACY_STATE_ENCRYPTION_KEY_MISSING_OR_WEAK');
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
function aad(purpose, actorId, recordId) {
  return new TextEncoder().encode(['mrAI', 'legacy-state', purpose, actorId, recordId].join(':'));
}

/**
 * Versioned AES-GCM envelope for legacy session and employment journey state.
 * When the rollout key is not configured, existing compatibility mode is
 * retained. Set LEGACY_STATE_ENCRYPTION_REQUIRED=true only after historical
 * records have been migrated and verified.
 */
export async function encodeLegacyState(value, {
  secret, purpose, actorId, recordId, required = false
} = {}) {
  if (!secret) {
    if (required) throw new Error('LEGACY_STATE_ENCRYPTION_KEY_REQUIRED');
    return JSON.stringify(value);
  }
  const key = await deriveKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(value));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(purpose, actorId, recordId) },
    key,
    plaintext
  );
  return PREFIX + encode(new Uint8Array([...iv, ...new Uint8Array(ciphertext)]));
}

/**
 * Reads legacy JSON only during the migration window. Once required=true,
 * plaintext is rejected so a missed migration cannot silently downgrade.
 */
export async function decodeLegacyState(serialized, {
  secret, purpose, actorId, recordId, required = false
} = {}) {
  if (typeof serialized !== 'string') throw new Error('LEGACY_STATE_RECORD_INVALID');
  if (!serialized.startsWith(PREFIX)) {
    if (required) throw new Error('LEGACY_STATE_PLAINTEXT_BLOCKED');
    let legacy;
    try { legacy = JSON.parse(serialized); } catch { throw new Error('LEGACY_STATE_LEGACY_JSON_CORRUPT'); }
    if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) {
      throw new Error('LEGACY_STATE_LEGACY_SHAPE_INVALID');
    }
    return { value: legacy, legacy: true };
  }
  const key = await deriveKey(secret);
  try {
    const bytes = decode(serialized.slice(PREFIX.length));
    const iv = bytes.slice(0, 12);
    const ciphertext = bytes.slice(12);
    if (iv.length !== 12 || !ciphertext.length) throw new Error('INVALID_ENVELOPE');
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: aad(purpose, actorId, recordId) },
      key,
      ciphertext
    );
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_RECORD');
    return { value, legacy: false };
  } catch {
    throw new Error('LEGACY_STATE_DECRYPTION_FAILED');
  }
}

export const LEGACY_STATE_ENVELOPE_PREFIX = PREFIX;
