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

export async function listPendingEmployerIntegrations({ request, env, limit = 50 }) {
  const adminToken = clean(env?.EMPLOYER_INTEGRATION_ADMIN_TOKEN);
  if (!adminToken) return { status: 503, body: { success: false, status: 'EMPLOYER_CREDENTIAL_ADMIN_NOT_CONFIGURED' } };
  const supplied = clean(request.headers.get('authorization')).replace(/^Bearer\s+/i, '');
  if (!constantTimeEqual(supplied, adminToken)) return { status: 401, body: { success: false, status: 'UNAUTHORISED' } };
  if (!env?.DB?.prepare) return { status: 503, body: { success: false, status: 'EMPLOYER_DATABASE_NOT_CONFIGURED' } };
  const rows = await env.DB.prepare(`
    SELECT employer_id, company_name, contact_name, contact_email, contact_phone,
      website_url, source_name, source_reference, verified_at,
      integration_verified_at, integration_verification_method,
      created_at, updated_at
    FROM employment_employers
    WHERE active = 1 AND integration_verified_at IS NULL
    ORDER BY created_at DESC LIMIT ?
  `).bind(Math.max(1, Math.min(100, Number(limit) || 50))).all();
  return {
    status: 200,
    body: { success: true, status: 'PENDING_EMPLOYER_INTEGRATIONS', employers: rows.results || [] }
  };
}

export async function reviewLeverEmployerVerification({ request, env }) {
  const adminToken = clean(env?.EMPLOYER_INTEGRATION_ADMIN_TOKEN);
  if (!adminToken) return { status: 503, body: { success: false, status: 'EMPLOYER_CREDENTIAL_ADMIN_NOT_CONFIGURED' } };
  const supplied = clean(request.headers.get('authorization')).replace(/^Bearer\s+/i, '');
  if (!constantTimeEqual(supplied, adminToken)) return { status: 401, body: { success: false, status: 'UNAUTHORISED' } };
  if (!env?.DB?.prepare) return { status: 503, body: { success: false, status: 'EMPLOYER_DATABASE_NOT_CONFIGURED' } };

  let body;
  try { body = await request.json(); } catch {
    return { status: 400, body: { success: false, status: 'INVALID_JSON' } };
  }
  const employerId = clean(body?.employerId);
  const action = clean(body?.action).toLowerCase();
  if (!/^[a-zA-Z0-9_-]{3,120}$/.test(employerId) || !['verify', 'revoke'].includes(action)) {
    return { status: 400, body: { success: false, status: 'INVALID_REVIEW_REQUEST' } };
  }
  const employer = await env.DB.prepare(
    'SELECT employer_id, active FROM employment_employers WHERE employer_id = ?'
  ).bind(employerId).first();
  if (!employer) return { status: 404, body: { success: false, status: 'EMPLOYER_NOT_FOUND' } };
  if (Number(employer.active) !== 1) return { status: 409, body: { success: false, status: 'EMPLOYER_INACTIVE' } };

  const timestamp = Date.now();
  const reviewer = clean(env.EMPLOYER_INTEGRATION_ADMIN_ID) || 'authorised-operator';
  if (action === 'verify') {
    const method = clean(body?.verificationMethod).toLowerCase();
    const evidence = clean(body?.evidenceReference);
    const allowedMethods = ['company_registry', 'domain_control', 'direct_confirmation'];
    if (!allowedMethods.includes(method) || evidence.length < 8 || evidence.length > 500) {
      return { status: 400, body: { success: false, status: 'VERIFICATION_EVIDENCE_REQUIRED', allowedMethods } };
    }
    await env.DB.prepare(`
      UPDATE employment_employers SET integration_verified_at = ?,
        integration_verification_method = ?, integration_verification_reference = ?,
        integration_verified_by = ?, updated_at = ? WHERE employer_id = ?
    `).bind(timestamp, method, evidence, reviewer, timestamp, employerId).run();
  } else {
    await env.DB.prepare(`
      UPDATE employment_employers SET integration_verified_at = NULL,
        integration_verification_method = NULL, integration_verification_reference = NULL,
        integration_verified_by = ?, updated_at = ? WHERE employer_id = ?
    `).bind(reviewer, timestamp, employerId).run();
    await env.USERS_KV?.delete?.('employment/lever-credentials/' + employerId);
  }
  await env.DB.prepare(`
    INSERT INTO employment_employer_verification_audit
      (audit_id, employer_id, action, verification_method, evidence_reference, reviewer, occurred_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    'employer_verify_' + timestamp + '_' + crypto.randomUUID(),
    employerId, action, clean(body?.verificationMethod) || null,
    clean(body?.evidenceReference) || null, reviewer, timestamp
  ).run();
  return { status: 200, body: { success: true, status: action === 'verify' ? 'EMPLOYER_INTEGRATION_VERIFIED' : 'EMPLOYER_INTEGRATION_VERIFICATION_REVOKED', employerId } };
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
    'SELECT employer_id FROM employment_employers WHERE employer_id = ? AND active = 1 AND integration_verified_at IS NOT NULL'
  ).bind(employerId).first();
  if (!employer) return { status: 409, body: { success: false, status: 'EMPLOYER_INTEGRATION_NOT_VERIFIED_OR_INACTIVE' } };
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
