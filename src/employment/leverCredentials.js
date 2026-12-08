const encoder = new TextEncoder();
const decoder = new TextDecoder();
const clean = (value) => typeof value === 'string' ? value.trim() : '';

async function cryptoKey(secret) {
  if (!secret || secret.length < 32) throw new Error('Encryption secret is too short');
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptLeverCredential(apiKey, secret) {
  const key = await cryptoKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(apiKey));
  const bytes = new Uint8Array(12 + ciphertext.byteLength);
  bytes.set(iv);
  bytes.set(new Uint8Array(ciphertext), 12);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function decryptLeverCredential(encoded, secret) {
  const key = await cryptoKey(secret);
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  if (bytes.length < 29) throw new Error('Invalid encrypted credential');
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return decoder.decode(plaintext);
}

function constantTimeEqual(a, b) {
  if (!a || !b) return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export async function provisionLeverEmployerCredential({ request, env, fetchImpl = globalThis.fetch }) {
  const adminToken = clean(env?.EMPLOYER_INTEGRATION_ADMIN_TOKEN);
  if (!adminToken) return { status: 503, body: { success: false, status: 'EMPLOYER_CREDENTIAL_ADMIN_NOT_CONFIGURED' } };
  const supplied = clean(request.headers.get('authorization')).replace(/^Bearer\s+/i, '');
  if (!constantTimeEqual(supplied, adminToken)) return { status: 401, body: { success: false, status: 'UNAUTHORISED' } };
  const encryptionSecret = clean(env?.LEVER_CREDENTIAL_ENCRYPTION_KEY);
  if (encryptionSecret.length < 32 || !env?.USERS_KV?.put || !env?.DB?.prepare) {
    return { status: 503, body: { success: false, status: 'EMPLOYER_CREDENTIAL_STORAGE_NOT_CONFIGURED' } };
  }
  let body;
  try { body = await request.json(); } catch {
    return { status: 400, body: { success: false, status: 'INVALID_JSON' } };
  }
  const employerId = clean(body?.employerId);
  const apiKey = clean(body?.apiKey);
  if (!/^[a-zA-Z0-9_-]{3,120}$/.test(employerId) || apiKey.length < 16 || apiKey.length > 500) {
    return { status: 400, body: { success: false, status: 'INVALID_EMPLOYER_CREDENTIAL_INPUT' } };
  }
  const employer = await env.DB.prepare(
    'SELECT employer_id FROM employment_employers WHERE employer_id = ? AND active = 1 AND verified_at IS NOT NULL'
  ).bind(employerId).first();
  if (!employer) return { status: 409, body: { success: false, status: 'EMPLOYER_NOT_VERIFIED_OR_INACTIVE' } };
  // Validate the supplied key with Lever before storing it. A successful
  // response proves the key is live and has at least postings-read access.
  let validation;
  try {
    validation = await fetchImpl('https://api.lever.co/v1/postings?limit=1', {
      method: 'GET',
      headers: { Authorization: 'Basic ' + btoa(apiKey + ':'), Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(10000)
    });
  } catch {
    return { status: 502, body: { success: false, status: 'LEVER_CREDENTIAL_VALIDATION_UNAVAILABLE' } };
  }
  if (validation.status === 401) return { status: 422, body: { success: false, status: 'LEVER_CREDENTIAL_INVALID' } };
  if (validation.status === 403) return { status: 422, body: { success: false, status: 'LEVER_CREDENTIAL_MISSING_POSTINGS_READ_PERMISSION' } };
  if (!validation.ok) return { status: 502, body: { success: false, status: 'LEVER_CREDENTIAL_VALIDATION_FAILED', httpStatus: validation.status } };
  try {
    const encrypted = await encryptLeverCredential(apiKey, encryptionSecret);
    await env.USERS_KV.put('employment/lever-credentials/' + employerId, encrypted);
    return { status: 200, body: { success: true, status: 'LEVER_CREDENTIAL_CONNECTED', employerId } };
  } catch {
    return { status: 500, body: { success: false, status: 'CREDENTIAL_ENCRYPTION_FAILED' } };
  }
}
