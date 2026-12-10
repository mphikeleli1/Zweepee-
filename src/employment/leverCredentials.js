const encoder = new TextEncoder();
const decoder = new TextDecoder();
const clean = (value) => typeof value === 'string' ? value.trim() : '';
import { consumeApiRateLimit } from '../security/apiRateLimit.js';

async function readJsonBodyLimited(request, maxBytes = 32 * 1024) {
  if (!request?.body) return { ok: false, status: 400 };
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) {
    return { ok: false, status: Number(declared) > maxBytes ? 413 : 400 };
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, status: 400 };
    return { ok: true, body };
  } catch {
    return { ok: false, status: 400 };
  }
}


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

export async function submitEmployerRegistration({ request, env }) {
  if (!env?.DB?.prepare) {
    return { status: 503, body: { success: false, status: 'EMPLOYER_REGISTRATION_NOT_CONFIGURED' } };
  }
  const parsedBody = await readJsonBodyLimited(request);
  if (!parsedBody.ok) return { status: parsedBody.status, body: {
    success: false, status: parsedBody.status === 413 ? 'REQUEST_BODY_TOO_LARGE' : 'INVALID_JSON'
  } };
  const body = parsedBody.body;
  const companyName = clean(body?.companyName);
  const contactName = clean(body?.contactName);
  const email = clean(body?.contactEmail).toLowerCase();
  const phone = clean(body?.contactPhone).replace(/[^0-9+]/g, '');
  const registrationNumber = clean(body?.registrationNumber);
  const website = clean(body?.websiteUrl);
  const description = clean(body?.companyDescription);
  if (companyName.length < 2 || companyName.length > 180 ||
      contactName.length < 2 || contactName.length > 120 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      !/^\+?[0-9]{8,15}$/.test(phone) ||
      registrationNumber.length > 80 || description.length > 1000) {
    return { status: 400, body: { success: false, status: 'INVALID_EMPLOYER_DETAILS' } };
  }
  let websiteUrl = null;
  if (website) {
    try {
      const parsed = new URL(website);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('invalid');
      websiteUrl = parsed.origin;
    } catch {
      return { status: 400, body: { success: false, status: 'INVALID_COMPANY_WEBSITE' } };
    }
  }
  // D1's atomic increment protects the IP bucket across Worker isolates;
  // the email bucket also limits repeated submissions for one contact.
  let rate;
  try {
    rate = await consumeApiRateLimit(env.DB, request, 'employer-registration', {
      limit: 5, windowMs: 60 * 60 * 1000, identity: email
    });
  } catch (error) {
    console.error('[employer-registration] durable rate limit unavailable:', error?.message || 'unknown');
    return { status: 503, body: { success: false, status: 'REGISTRATION_RATE_LIMIT_UNAVAILABLE' } };
  }
  if (!rate.allowed) return { status: 429, body: { success: false, status: 'REGISTRATION_RATE_LIMITED', retryAfterSeconds: rate.retryAfterSeconds || 3600 } };
  const duplicate = await env.DB.prepare(`
    SELECT request_id FROM employment_employer_registration_requests
    WHERE contact_email = ? AND status IN ('PENDING_REVIEW', 'APPROVED')
    ORDER BY created_at DESC LIMIT 1
  `).bind(email).first();
  if (duplicate) return { status: 409, body: { success: false, status: 'REGISTRATION_ALREADY_RECEIVED' } };
  const timestamp = Date.now();
  const requestId = 'employer_reg_' + crypto.randomUUID();
  await env.DB.prepare(`
    INSERT INTO employment_employer_registration_requests (
      request_id, company_name, registration_number, contact_name, contact_email,
      contact_phone, website_url, company_description, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_REVIEW', ?, ?)
  `).bind(
    requestId, companyName, registrationNumber || null, contactName, email,
    phone, websiteUrl, description || null, timestamp, timestamp
  ).run();
  return {
    status: 202,
    body: {
      success: true, status: 'EMPLOYER_REGISTRATION_RECEIVED',
      requestId, message: 'Your details have been received for review. This does not yet verify your company or authorise access to vacancies or applicant data.'
    }
  };
}

export async function reviewEmployerRegistration({ request, env }) {
  const adminToken = clean(env?.EMPLOYER_INTEGRATION_ADMIN_TOKEN);
  if (!adminToken) return { status: 503, body: { success: false, status: 'EMPLOYER_CREDENTIAL_ADMIN_NOT_CONFIGURED' } };
  const supplied = clean(request.headers.get('authorization')).replace(/^Bearer\\s+/i, '');
  if (!constantTimeEqual(supplied, adminToken)) return { status: 401, body: { success: false, status: 'UNAUTHORISED' } };
  if (!env?.DB?.prepare || !env?.DB?.batch) return { status: 503, body: { success: false, status: 'EMPLOYER_DATABASE_NOT_CONFIGURED' } };

  const parsedBody = await readJsonBodyLimited(request);
  if (!parsedBody.ok) return { status: parsedBody.status, body: {
    success: false, status: parsedBody.status === 413 ? 'REQUEST_BODY_TOO_LARGE' : 'INVALID_JSON'
  } };
  const body = parsedBody.body;
  const requestId = clean(body?.requestId);
  const action = clean(body?.action).toLowerCase();
  if (!/^employer_reg_[a-zA-Z0-9-]{20,60}$/.test(requestId) || !['approve', 'reject'].includes(action)) {
    return { status: 400, body: { success: false, status: 'INVALID_REGISTRATION_REVIEW' } };
  }
  const registration = await env.DB.prepare(
    "SELECT request_id FROM employment_employer_registration_requests WHERE request_id = ? AND status = 'PENDING_REVIEW'"
  ).bind(requestId).first();
  if (!registration) return { status: 404, body: { success: false, status: 'PENDING_REGISTRATION_NOT_FOUND' } };

  const timestamp = Date.now();
  const reviewer = clean(env.EMPLOYER_INTEGRATION_ADMIN_ID) || 'authorised-operator';
  const reviewToken = 'review_' + crypto.randomUUID();
  const auditId = 'employer_reg_audit_' + crypto.randomUUID();

  if (action === 'reject') {
    const results = await env.DB.batch([
      env.DB.prepare(`
        UPDATE employment_employer_registration_requests
        SET status = 'REJECTED', review_notes = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ?, review_token = ?
        WHERE request_id = ? AND status = 'PENDING_REVIEW'
      `).bind(clean(body?.reviewNotes).slice(0, 1000) || null, reviewer, timestamp, timestamp, reviewToken, requestId),
      env.DB.prepare(`
        INSERT INTO employment_employer_registration_audit
          (audit_id, request_id, employer_id, action, reviewer, occurred_at)
        SELECT ?, ?, NULL, 'REJECTED', ?, ?
        WHERE EXISTS (SELECT 1 FROM employment_employer_registration_requests
          WHERE request_id = ? AND status = 'REJECTED' AND review_token = ?)
      `).bind(auditId, requestId, reviewer, timestamp, requestId, reviewToken)
    ]);
    if (Number(results?.[0]?.meta?.changes || 0) !== 1) {
      return { status: 409, body: { success: false, status: 'EMPLOYER_REGISTRATION_REVIEWED_CONCURRENTLY' } };
    }
    return { status: 200, body: { success: true, status: 'EMPLOYER_REGISTRATION_REJECTED', requestId } };
  }

  const companyMethod = clean(body?.companyVerificationMethod).toLowerCase();
  const companyEvidence = clean(body?.companyEvidenceReference);
  const representativeMethod = clean(body?.representativeVerificationMethod).toLowerCase();
  const representativeEvidence = clean(body?.representativeEvidenceReference);
  if (!['company_registry', 'domain_control', 'direct_confirmation'].includes(companyMethod) ||
      !['domain_control', 'direct_confirmation'].includes(representativeMethod) ||
      companyEvidence.length < 8 || companyEvidence.length > 500 ||
      representativeEvidence.length < 8 || representativeEvidence.length > 500) {
    return { status: 400, body: { success: false, status: 'COMPANY_AND_REPRESENTATIVE_EVIDENCE_REQUIRED' } };
  }

  const employerId = 'registered_' + requestId.slice('employer_reg_'.length).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const results = await env.DB.batch([
    env.DB.prepare(`
      UPDATE employment_employer_registration_requests
      SET status = 'APPROVED', reviewed_by = ?, reviewed_at = ?, updated_at = ?, review_token = ?
      WHERE request_id = ? AND status = 'PENDING_REVIEW'
    `).bind(reviewer, timestamp, timestamp, reviewToken, requestId),
    env.DB.prepare(`
      INSERT INTO employment_employers (
        employer_id, company_name, registration_number, contact_name, contact_email, contact_phone,
        website_url, source_name, source_reference, verified_at, roles_json, locations_json,
        active, created_at, updated_at, company_verified_at, company_verification_method,
        company_verification_reference, representative_verified_at, representative_verification_method,
        representative_verification_reference
      )
      SELECT ?, company_name, registration_number, contact_name, contact_email, contact_phone,
        website_url, 'mrAI employer registration review', request_id, NULL, '[]', '[]',
        1, ?, ?, ?, ?, ?, ?, ?, ?
      FROM employment_employer_registration_requests
      WHERE request_id = ? AND status = 'APPROVED' AND review_token = ?
    `).bind(
      employerId, timestamp, timestamp, timestamp, companyMethod, companyEvidence,
      timestamp, representativeMethod, representativeEvidence, requestId, reviewToken
    ),
    env.DB.prepare(`
      INSERT INTO employment_employer_registration_audit (
        audit_id, request_id, employer_id, action, company_verification_method,
        company_evidence_reference, representative_verification_method,
        representative_evidence_reference, reviewer, occurred_at
      )
      SELECT ?, ?, ?, 'APPROVED', ?, ?, ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM employment_employer_registration_requests
        WHERE request_id = ? AND status = 'APPROVED' AND review_token = ?)
    `).bind(
      auditId, requestId, employerId, companyMethod, companyEvidence,
      representativeMethod, representativeEvidence, reviewer, timestamp, requestId, reviewToken
    )
  ]);
  if (Number(results?.[0]?.meta?.changes || 0) !== 1) {
    return { status: 409, body: { success: false, status: 'EMPLOYER_REGISTRATION_REVIEWED_CONCURRENTLY' } };
  }
  return {
    status: 200,
    body: {
      success: true, status: 'EMPLOYER_REGISTERED_AND_IDENTITY_VERIFIED',
      requestId, employerId,
      integrationStatus: 'NOT_CONNECTED',
      nextStep: 'Employer-specific ATS authorisation must be completed separately.'
    }
  };
}

export async function listPendingEmployerRegistrations({ request, env, limit = 50 }) {
  const adminToken = clean(env?.EMPLOYER_INTEGRATION_ADMIN_TOKEN);
  if (!adminToken) return { status: 503, body: { success: false, status: 'EMPLOYER_CREDENTIAL_ADMIN_NOT_CONFIGURED' } };
  const supplied = clean(request.headers.get('authorization')).replace(/^Bearer\s+/i, '');
  if (!constantTimeEqual(supplied, adminToken)) return { status: 401, body: { success: false, status: 'UNAUTHORISED' } };
  if (!env?.DB?.prepare) return { status: 503, body: { success: false, status: 'EMPLOYER_DATABASE_NOT_CONFIGURED' } };
  const rows = await env.DB.prepare(`
    SELECT request_id, company_name, registration_number, contact_name, contact_email,
      contact_phone, website_url, company_description, status, created_at
    FROM employment_employer_registration_requests
    WHERE status = 'PENDING_REVIEW'
    ORDER BY created_at ASC LIMIT ?
  `).bind(Math.max(1, Math.min(100, Number(limit) || 50))).all();
  return { status: 200, body: { success: true, status: 'PENDING_EMPLOYER_REGISTRATIONS', registrations: rows.results || [] } };
}

export async function linkEmployerVacancySource({ request, env }) {
  const adminToken = clean(env?.EMPLOYER_INTEGRATION_ADMIN_TOKEN);
  if (!adminToken) return { status: 503, body: { success: false, status: 'EMPLOYER_CREDENTIAL_ADMIN_NOT_CONFIGURED' } };
  const supplied = clean(request.headers.get('authorization')).replace(/^Bearer\s+/i, '');
  if (!constantTimeEqual(supplied, adminToken)) return { status: 401, body: { success: false, status: 'UNAUTHORISED' } };
  if (!env?.DB?.prepare || !env?.DB?.batch) return { status: 503, body: { success: false, status: 'EMPLOYER_DATABASE_NOT_CONFIGURED' } };
  const parsedBody = await readJsonBodyLimited(request);
  if (!parsedBody.ok) return { status: parsedBody.status, body: {
    success: false, status: parsedBody.status === 413 ? 'REQUEST_BODY_TOO_LARGE' : 'INVALID_JSON'
  } };
  const body = parsedBody.body;
  const action = clean(body?.action).toLowerCase();
  const provider = clean(body?.provider).toUpperCase();
  const sourceAccountId = clean(body?.sourceAccountId).toLowerCase();
  const employerId = clean(body?.employerId);
  const method = clean(body?.verificationMethod).toLowerCase();
  const evidence = clean(body?.evidenceReference);
  if (provider !== 'LEVER' || !/^[a-z0-9-]{2,80}$/.test(sourceAccountId) ||
      !['link', 'revoke'].includes(action)) {
    return { status: 400, body: { success: false, status: 'INVALID_VACANCY_SOURCE_LINK' } };
  }
  const existing = await env.DB.prepare(`
    SELECT source_link_id, employer_id FROM employment_employer_source_links
    WHERE provider = ? AND source_account_id = ?
  `).bind(provider, sourceAccountId).first();
  const timestamp = Date.now();
  const reviewer = clean(env.EMPLOYER_INTEGRATION_ADMIN_ID) || 'authorised-operator';
  if (action === 'revoke') {
    if (!existing) return { status: 404, body: { success: false, status: 'SOURCE_LINK_NOT_FOUND' } };
    await env.DB.batch([
      env.DB.prepare(`UPDATE employment_employer_source_links SET active = 0 WHERE source_link_id = ?`).bind(existing.source_link_id),
      env.DB.prepare(`
        INSERT INTO employment_employer_source_link_audit
          (audit_id, source_link_id, employer_id, action, evidence_reference, reviewer, occurred_at)
        VALUES (?, ?, ?, 'REVOKED', ?, ?, ?)
      `).bind('employer_source_audit_' + crypto.randomUUID(), existing.source_link_id, existing.employer_id, clean(body?.reviewNotes).slice(0, 500) || null, reviewer, timestamp)
    ]);
    return { status: 200, body: { success: true, status: 'VACANCY_SOURCE_LINK_REVOKED', provider, sourceAccountId } };
  }
  if (!employerId || !['lever_admin_confirmation', 'domain_control', 'direct_confirmation'].includes(method) ||
      evidence.length < 8 || evidence.length > 500) {
    return { status: 400, body: { success: false, status: 'EMPLOYER_AND_SOURCE_OWNERSHIP_EVIDENCE_REQUIRED' } };
  }
  const employer = await env.DB.prepare(`
    SELECT employer_id, company_name FROM employment_employers
    WHERE employer_id = ? AND active = 1
      AND company_verified_at IS NOT NULL AND representative_verified_at IS NOT NULL
  `).bind(employerId).first();
  if (!employer) return { status: 409, body: { success: false, status: 'EMPLOYER_IDENTITY_NOT_VERIFIED' } };
  const sourceLinkId = existing?.source_link_id || 'employer_source_' + crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO employment_employer_source_links (
        source_link_id, provider, source_account_id, employer_id, verification_method,
        evidence_reference, verified_by, verified_at, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(provider, source_account_id) DO UPDATE SET
        employer_id=excluded.employer_id, verification_method=excluded.verification_method,
        evidence_reference=excluded.evidence_reference, verified_by=excluded.verified_by,
        verified_at=excluded.verified_at, active=1
    `).bind(sourceLinkId, provider, sourceAccountId, employerId, method, evidence, reviewer, timestamp),
    env.DB.prepare(`
      INSERT INTO employment_employer_source_link_audit
        (audit_id, source_link_id, employer_id, action, evidence_reference, reviewer, occurred_at)
      VALUES (?, ?, ?, 'LINKED', ?, ?, ?)
    `).bind('employer_source_audit_' + crypto.randomUUID(), sourceLinkId, employerId, evidence, reviewer, timestamp)
  ]);
  return {
    status: 200,
    body: { success: true, status: 'VACANCY_SOURCE_LINKED', sourceLinkId, provider, sourceAccountId, employerId, companyName: employer.company_name }
  };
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

  const parsedBody = await readJsonBodyLimited(request);
  if (!parsedBody.ok) return { status: parsedBody.status, body: {
    success: false, status: parsedBody.status === 413 ? 'REQUEST_BODY_TOO_LARGE' : 'INVALID_JSON'
  } };
  const body = parsedBody.body;
  const employerId = clean(body?.employerId);
  const action = clean(body?.action).toLowerCase();
  if (!/^[a-zA-Z0-9_-]{3,120}$/.test(employerId) || !['verify', 'revoke'].includes(action)) {
    return { status: 400, body: { success: false, status: 'INVALID_REVIEW_REQUEST' } };
  }
  const employer = await env.DB.prepare(
    'SELECT employer_id, active, company_verified_at, representative_verified_at FROM employment_employers WHERE employer_id = ?'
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
    if (employer.company_verified_at == null || employer.representative_verified_at == null) {
      return { status: 409, body: { success: false, status: 'COMPANY_AND_REPRESENTATIVE_VERIFICATION_REQUIRED' } };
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
  const parsedBody = await readJsonBodyLimited(request);
  if (!parsedBody.ok) return { status: parsedBody.status, body: {
    success: false, status: parsedBody.status === 413 ? 'REQUEST_BODY_TOO_LARGE' : 'INVALID_JSON'
  } };
  const body = parsedBody.body;
  const employerId = clean(body?.employerId);
  const apiKey = clean(body?.apiKey);
  if (!/^[a-zA-Z0-9_-]{3,120}$/.test(employerId) || apiKey.length < 16 || apiKey.length > 500) {
    return { status: 400, body: { success: false, status: 'INVALID_EMPLOYER_CREDENTIAL_INPUT' } };
  }
  const employer = await env.DB.prepare(
    'SELECT employer_id FROM employment_employers WHERE employer_id = ? AND active = 1 AND company_verified_at IS NOT NULL AND representative_verified_at IS NOT NULL AND integration_verified_at IS NOT NULL'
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
