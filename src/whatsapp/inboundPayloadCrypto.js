const encode = bytes => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '');
};
const decode = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

async function deriveKey(secret) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('INBOUND_DATA_ENCRYPTION_KEY must be at least 32 characters.');
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptInboundPayload(value, secret) {
  if (value == null) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(secret);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value))
  );
  return 'enc:v1:' + encode(new Uint8Array([...iv, ...new Uint8Array(ciphertext)]));
}

export async function decryptInboundPayload(value, secret) {
  if (value == null) return null;
  if (!String(value).startsWith('enc:v1:')) {
    // Compatibility for test fixtures and rows awaiting the one-time purge migration.
    // Production writes are always encrypted; migration 0064 clears legacy plaintext.
    try { return JSON.parse(String(value)); } catch { return null; }
  }
  const bytes = decode(String(value).slice(7));
  if (bytes.length < 29) throw new Error('INVALID_ENCRYPTED_INBOUND_PAYLOAD');
  const key = await deriveKey(secret);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12)
  );
  return JSON.parse(new TextDecoder().decode(plaintext));
}
