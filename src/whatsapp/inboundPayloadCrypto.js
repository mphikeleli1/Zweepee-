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
  if (typeof secret !== 'string' || secret.length < 32) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/**
 * Encrypts the minimal inbound recovery payload. If the key is unavailable,
 * return null: webhook processing may continue, but plaintext is never stored.
 */
export async function encryptInboundPayload(payload, secret) {
  const key = await deriveKey(secret);
  if (!key || payload == null) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(payload))
  );
  return PREFIX + encode(new Uint8Array([...iv, ...new Uint8Array(ciphertext)]));
}

/** Legacy plaintext rows are deliberately not decoded; they are quarantined for resend. */
export async function decryptInboundPayload(value, secret) {
  if (typeof value !== 'string') return null;
  // Temporary compatibility for rows written before encryption was introduced.
  // New writes are always encrypted; legacy values are accepted only for recovery
  // during the migration window and must be removed by normal event retention.
  if (!value.startsWith(PREFIX)) {
    try {
      const legacy = JSON.parse(value);
      if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) return null;
      return {
        sender: typeof legacy.sender === 'string' ? legacy.sender.slice(0, 128) : '',
        messageText: typeof legacy.messageText === 'string' ? legacy.messageText.slice(0, 12000) : '',
        buttonPayload: typeof legacy.buttonPayload === 'string' ? legacy.buttonPayload.slice(0, 500) : null,
        location: legacy.location && typeof legacy.location === 'object' ? legacy.location : null,
        receivedAt: Number(legacy.receivedAt) || null,
        replayableText: legacy.replayableText === true
      };
    } catch (_) { return null; }
  }
  const key = await deriveKey(secret);
  if (!key) return null;
  try {
    const bytes = decode(value.slice(PREFIX.length));
    const iv = bytes.slice(0, 12);
    const ciphertext = bytes.slice(12);
    if (iv.length !== 12 || !ciphertext.length) return null;
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    const parsed = JSON.parse(new TextDecoder().decode(plaintext));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (_) {
    return null;
  }
}
