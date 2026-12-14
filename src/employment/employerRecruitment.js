import { consumeApiRateLimit } from '../security/apiRateLimit.js';
const clean = (value) => typeof value === 'string' ? value.trim() : '';
const json = (value) => { try { return JSON.parse(value || '{}'); } catch { return {}; } };
const now = () => Date.now();
const EMPLOYER_JSON_MAX_BYTES = 32 * 1024;

async function readEmployerJsonLimited(request) {
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > EMPLOYER_JSON_MAX_BYTES)) {
    return { ok: false, status: Number(declared) > EMPLOYER_JSON_MAX_BYTES ? 413 : 400 };
  }
  if (!request.body) return { ok: false, status: 400 };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > EMPLOYER_JSON_MAX_BYTES) {
        await reader.cancel('Employer request body too large');
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, status: 400 };
    return { ok: true, value: parsed };
  } catch {
    try { await reader.cancel('Invalid employer JSON'); } catch {}
    return { ok: false, status: 400 };
  }
}

function employerBodyError(status) {
  return { status, body: { success: false, status: status === 413 ? 'REQUEST_BODY_TOO_LARGE' : 'INVALID_JSON' } };
}
const id = (prefix) => prefix + '_' + crypto.randomUUID();
const b64url = (bytes) => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};
async function digest(value) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return b64url(new Uint8Array(hash));
}
function constantTimeEqual(a, b) {
  if (!a || !b) return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
function admin(request, env) {
  const expected = clean(env?.EMPLOYER_INTEGRATION_ADMIN_TOKEN);
  const supplied = clean(request.headers.get('authorization')).replace(/^Bearer\s+/i, '');
  return expected.length >= 24 && constantTimeEqual(expected, supplied);
}

export async function issueEmployerRecruitmentToken({ request, env }) {
  if (!env?.DB?.prepare) return { status: 503, body: { success: false, status: 'DATABASE_NOT_CONFIGURED' } };
  const rate = await consumeApiRateLimit(env.DB, request, 'employer-admin-issue', { limit: 8, windowMs: 5 * 60 * 1000, identity: clean(request.headers.get('authorization')) });
  if (!rate.allowed) return { status: 429, body: { success: false, status: 'RATE_LIMITED', retryAfterSeconds: rate.retryAfterSeconds } };
  if (!admin(request, env)) return { status: 401, body: { success: false, status: 'UNAUTHORISED' } };
  const parsedBody = await readEmployerJsonLimited(request);
  if (!parsedBody.ok) return employerBodyError(parsedBody.status);
  const body = parsedBody.value;
  const employerId = clean(body?.employerId);
  const label = clean(body?.label) || 'Recruitment access';
  if (!/^[a-zA-Z0-9_-]{3,120}$/.test(employerId) || label.length > 80) {
    return { status: 400, body: { success: false, status: 'INVALID_TOKEN_REQUEST' } };
  }
  const employer = await env.DB.prepare(`
    SELECT employer_id FROM employment_employers
    WHERE employer_id = ? AND active = 1
      AND company_verified_at IS NOT NULL AND representative_verified_at IS NOT NULL
  `).bind(employerId).first();
  if (!employer) return { status: 409, body: { success: false, status: 'EMPLOYER_IDENTITY_NOT_VERIFIED' } };
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = 'mrai_emp_' + b64url(bytes);
  const timestamp = now();
  const ttlDays = Math.min(90, Math.max(1, Number(body?.ttlDays) || 30));
  const expiresAt = timestamp + ttlDays * 86400000;
  await env.DB.prepare(`
    INSERT INTO employment_employer_access_tokens
      (token_id, employer_id, token_hash, token_label, created_by, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(id('employer_token'), employerId, await digest(token), label,
    clean(env.EMPLOYER_INTEGRATION_ADMIN_ID) || 'authorised-operator', timestamp, expiresAt).run();
  return { status: 201, body: {
    success: true, status: 'EMPLOYER_RECRUITMENT_ACCESS_ISSUED',
    employerId, token, expiresAt,
    warning: 'Copy this token now. It cannot be retrieved again. Store it as a secret.'
  } };
}

async function authenticateEmployer(request, env) {
  const token = clean(request.headers.get('authorization')).replace(/^Bearer\s+/i, '');
  const ipRate = await consumeApiRateLimit(env?.DB, request, 'employer-recruitment-ip', { limit: 120, windowMs: 60 * 1000 });
  if (!ipRate.allowed) return null;
  const tokenRate = await consumeApiRateLimit(env?.DB, request, 'employer-recruitment-token', { limit: 120, windowMs: 60 * 1000, identity: token });
  if (!tokenRate.allowed) return null;
  if (!token.startsWith('mrai_emp_') || token.length > 160) return null;
  const tokenHash = await digest(token);
  const row = await env.DB.prepare(`
    SELECT t.token_id, t.employer_id, e.company_name
    FROM employment_employer_access_tokens t
    JOIN employment_employers e ON e.employer_id = t.employer_id
    WHERE t.token_hash = ? AND t.revoked_at IS NULL AND t.expires_at > ?
      AND e.active = 1 AND e.company_verified_at IS NOT NULL
      AND e.representative_verified_at IS NOT NULL
  `).bind(tokenHash, now()).first();
  if (!row) return null;
  await env.DB.prepare('UPDATE employment_employer_access_tokens SET last_used_at = ? WHERE token_id = ?')
    .bind(now(), row.token_id).run();
  return row;
}

export async function revokeEmployerRecruitmentToken({ request, env }) {
  if (!env?.DB?.prepare) return { status: 503, body: { success: false, status: 'DATABASE_NOT_CONFIGURED' } };
  const rate = await consumeApiRateLimit(env.DB, request, 'employer-admin-revoke', { limit: 8, windowMs: 5 * 60 * 1000, identity: clean(request.headers.get('authorization')) });
  if (!rate.allowed) return { status: 429, body: { success: false, status: 'RATE_LIMITED', retryAfterSeconds: rate.retryAfterSeconds } };
  if (!admin(request, env)) return { status: 401, body: { success: false, status: 'UNAUTHORISED' } };
  const parsedBody = await readEmployerJsonLimited(request);
  if (!parsedBody.ok) return employerBodyError(parsedBody.status);
  const body = parsedBody.value;
  const tokenId = clean(body?.tokenId);
  if (!tokenId) return { status: 400, body: { success: false, status: 'TOKEN_ID_REQUIRED' } };
  const result = await env.DB.prepare(`
    UPDATE employment_employer_access_tokens SET revoked_at = ?
    WHERE token_id = ? AND revoked_at IS NULL
  `).bind(now(), tokenId).run();
  return { status: Number(result.meta?.changes || 0) ? 200 : 404, body: {
    success: Number(result.meta?.changes || 0) > 0,
    status: Number(result.meta?.changes || 0) ? 'EMPLOYER_ACCESS_REVOKED' : 'ACTIVE_TOKEN_NOT_FOUND'
  } };
}

export async function listEmployerApplicants({ request, env, limit = 50 }) {
  if (!env?.DB?.prepare) return { status: 503, body: { success: false, status: 'DATABASE_NOT_CONFIGURED' } };
  const employer = await authenticateEmployer(request, env);
  if (!employer) return { status: 401, body: { success: false, status: 'EMPLOYER_ACCESS_INVALID_OR_EXPIRED' } };
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const rows = await env.DB.prepare(`
    SELECT a.application_id, a.application_ref, a.status, a.submitted_at,
      a.updated_at, v.vacancy_id, v.title AS vacancy_title,
      c.full_name AS candidate_name, c.phone_number AS candidate_phone,
      c.profile_json
    FROM employment_applications a
    JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
    JOIN employment_candidates c ON c.candidate_id = a.candidate_id
    WHERE v.employer_id = ? AND a.submitted_at IS NOT NULL
      AND a.approval_status = 'APPROVED'
    ORDER BY a.submitted_at DESC LIMIT ?
  `).bind(employer.employer_id, safeLimit).all();
  const applicants = (rows.results || []).map((row) => {
    const profile = json(row.profile_json);
    return {
      applicationId: row.application_id, applicationRef: row.application_ref,
      status: row.status, submittedAt: row.submitted_at, updatedAt: row.updated_at,
      vacancyId: row.vacancy_id, vacancyTitle: row.vacancy_title,
      candidate: {
        name: row.candidate_name, phone: row.candidate_phone,
        email: clean(profile.email || profile.emailAddress) || null
      }
    };
  });
  return { status: 200, body: { success: true, employerId: employer.employer_id,
    companyName: employer.company_name, count: applicants.length, applicants } };
}

const transitions = {
  SUBMITTED: ['REVIEWING', 'INTERVIEW_INVITED', 'REJECTED'],
  REVIEWING: ['INTERVIEW_INVITED', 'REJECTED'],
  INTERVIEW_INVITED: ['INTERVIEW_COMPLETED', 'REJECTED'],
  INTERVIEW_COMPLETED: ['OFFERED', 'REJECTED'],
  OFFERED: ['HIRED', 'REJECTED']
};
export async function updateEmployerApplicationStatus({ request, env }) {
  if (!env?.DB?.prepare) return { status: 503, body: { success: false, status: 'DATABASE_NOT_CONFIGURED' } };
  const employer = await authenticateEmployer(request, env);
  if (!employer) return { status: 401, body: { success: false, status: 'EMPLOYER_ACCESS_INVALID_OR_EXPIRED' } };
  const parsedBody = await readEmployerJsonLimited(request);
  if (!parsedBody.ok) return employerBodyError(parsedBody.status);
  const body = parsedBody.value;
  const applicationId = clean(body?.applicationId);
  const nextStatus = clean(body?.status).toUpperCase();
  const detail = clean(body?.detail).slice(0, 1000);
  if (!applicationId || !Object.hasOwn(transitions, 'SUBMITTED') ||
      !Object.values(transitions).some((allowed) => allowed.includes(nextStatus))) {
    return { status: 400, body: { success: false, status: 'INVALID_RECRUITMENT_UPDATE' } };
  }
  const application = await env.DB.prepare(`
    SELECT a.application_id, a.status, v.employer_id
    FROM employment_applications a
    JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
    WHERE a.application_id = ? AND v.employer_id = ?
      AND a.submitted_at IS NOT NULL AND a.approval_status = 'APPROVED'
  `).bind(applicationId, employer.employer_id).first();
  if (!application) return { status: 404, body: { success: false, status: 'APPLICATION_NOT_FOUND_FOR_EMPLOYER' } };
  const previous = String(application.status || '').toUpperCase();
  if (!(transitions[previous] || []).includes(nextStatus)) {
    return { status: 409, body: { success: false, status: 'INVALID_STATUS_TRANSITION', currentStatus: previous, allowedNext: transitions[previous] || [] } };
  }
  const timestamp = now();
  const auditId = id('recruitment_audit');
  const changeToken = id('status_change');
  const batchResults = await env.DB.batch([
    env.DB.prepare(`UPDATE employment_applications SET status = ?, last_checked_at = ?, updated_at = ?, status_change_token = ? WHERE application_id = ? AND status = ?`)
      .bind(nextStatus, timestamp, timestamp, changeToken, applicationId, previous),
    // Only write audit/outbox rows if this exact compare-and-swap update won.
    // A unique token prevents same-millisecond concurrent updates from
    // borrowing another request's successful timestamp.
    env.DB.prepare(`INSERT INTO employment_application_events
      (event_id, application_id, event_type, event_detail, evidence_reference, occurred_at)
      SELECT ?, ?, ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM employment_applications WHERE application_id = ? AND status = ? AND status_change_token = ?)`)
      .bind(id('application_event'), applicationId, nextStatus, detail || null, null, timestamp, applicationId, nextStatus, changeToken),
    env.DB.prepare(`INSERT INTO employment_recruitment_audit
      (audit_id, employer_id, application_id, action, previous_status, new_status, actor, occurred_at)
      SELECT ?, ?, ?, 'STATUS_CHANGED', ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM employment_applications WHERE application_id = ? AND status = ? AND status_change_token = ?)`)
      .bind(auditId, employer.employer_id, applicationId, previous, nextStatus, employer.token_id, timestamp, applicationId, nextStatus, changeToken),
    env.DB.prepare(`INSERT INTO employment_candidate_notifications
      (notification_id, application_id, candidate_id, notification_type, message_text, status, created_at, updated_at)
      SELECT ?, a.application_id, a.candidate_id, 'APPLICATION_STATUS', ?, 'QUEUED', ?, ?
      FROM employment_applications a
      WHERE a.application_id = ? AND a.status = ? AND a.status_change_token = ?
        AND EXISTS (
          SELECT 1 FROM employment_candidates c
          WHERE c.candidate_id = a.candidate_id
            AND c.application_mandate = 1 AND c.consent_revoked_at IS NULL
        )`)
      .bind(id('candidate_notification'), `Your application ${application.application_id} has an update: ${nextStatus.replace(/_/g, ' ')}.`, timestamp, timestamp, applicationId, nextStatus, changeToken)
  ]);
  if (Number(batchResults?.[0]?.meta?.changes || 0) !== 1) {
    return { status: 409, body: { success: false, status: 'APPLICATION_STATUS_CHANGED_CONCURRENTLY' } };
  }
  return { status: 200, body: { success: true, status: 'APPLICATION_STATUS_UPDATED',
    applicationId, previousStatus: previous, newStatus: nextStatus } };
}


/**
 * Deliver candidate application updates from the durable outbox.
 * A send may be retried after a provider/network ambiguity; message text is
 * intentionally concise and contains no employer notes or private application data.
 */
export async function dispatchCandidateEmploymentNotifications({ db, env, limit = 20, fetchImpl = globalThis.fetch } = {}) {
  if (!db?.prepare) return { sent: 0, failed: 0, skipped: 0 };
  const rows = await db.prepare(`
    SELECT n.notification_id, n.application_id, n.candidate_id, n.message_text,
      n.attempts, c.phone_number
    FROM employment_candidate_notifications n
    JOIN employment_candidates c ON c.candidate_id = n.candidate_id
    WHERE n.status = 'QUEUED' AND n.attempts < 5
      AND c.application_mandate = 1 AND c.consent_revoked_at IS NULL
    ORDER BY n.created_at ASC LIMIT ?
  `).bind(Math.min(100, Math.max(1, Number(limit) || 20))).all();
  const result = { sent: 0, failed: 0, skipped: 0 };
  // A stale SENDING row means the provider outcome is unknown. Never resend it
  // automatically: the provider may already have accepted the first message.
  await db.prepare(`
    UPDATE employment_candidate_notifications
    SET status = 'UNCERTAIN', last_error_code = 'SEND_OUTCOME_UNKNOWN', updated_at = ?
    WHERE status = 'SENDING' AND updated_at < ?
  `).bind(Date.now(), Date.now() - 15 * 60 * 1000).run();
  for (const row of rows.results || []) {
    const claim = await db.prepare(`
      UPDATE employment_candidate_notifications
      SET status = 'SENDING', attempts = attempts + 1, updated_at = ?
      WHERE notification_id = ? AND attempts < 5 AND status = 'QUEUED'
        AND EXISTS (
          SELECT 1 FROM employment_candidates c
          WHERE c.candidate_id = employment_candidate_notifications.candidate_id
            AND c.application_mandate = 1 AND c.consent_revoked_at IS NULL
        )
    `).bind(Date.now(), row.notification_id).run();
    if (!Number(claim.meta?.changes || 0)) { result.skipped++; continue; }
    try {
      // Consent may have been revoked after the queue was read or claimed.
      // Recheck immediately before the external WhatsApp send.
      const candidatePermission = await db.prepare(`
        SELECT candidate_id FROM employment_candidates
        WHERE candidate_id = ? AND application_mandate = 1
          AND consent_revoked_at IS NULL
      `).bind(row.candidate_id).first();
      if (!candidatePermission) {
        await db.prepare(`
          UPDATE employment_candidate_notifications
          SET status = 'CANCELLED', updated_at = ?, last_error_code = 'CANDIDATE_PERMISSION_REVOKED'
          WHERE notification_id = ? AND status = 'SENDING'
        `).bind(Date.now(), row.notification_id).run();
        result.skipped++;
        continue;
      }
      const { WhatsAppTransportAdapter } = await import('../whatsapp/transport.js');
      const whatsapp = new WhatsAppTransportAdapter('GREEN_API', env, fetchImpl);
      await whatsapp.sendMessage(row.phone_number, row.message_text);
      await db.prepare(`
        UPDATE employment_candidate_notifications
        SET status = 'SENT', sent_at = ?, updated_at = ?, last_error_code = NULL
        WHERE notification_id = ? AND status = 'SENDING'
      `).bind(Date.now(), Date.now(), row.notification_id).run();
      result.sent++;
    } catch (error) {
      const code = String(error?.message || 'WHATSAPP_SEND_FAILED').slice(0, 120);
      await db.prepare(`
        UPDATE employment_candidate_notifications
        SET status = 'UNCERTAIN', last_error_code = ?, updated_at = ?
        WHERE notification_id = ? AND status = 'SENDING'
      `).bind(code, Date.now(), row.notification_id).run();
      result.failed++;
    }
  }
  return result;
}
