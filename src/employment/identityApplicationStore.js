/**
 * Identity-owned application preparation and approval ledger.
 *
 * This module never sends an application. It prepares and stores an application
 * against a permanent candidate identity, then records an exact, single-use
 * candidate approval challenge. The caller may issue that challenge only after
 * independently authenticating the candidate (never via a helper's assertion).
 */
const identityPattern = /^identity_[A-Za-z0-9_-]{8,100}$/;
const makeId = (prefix) => `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
const jsonObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
const stable = (value) => {
  if (Array.isArray(value)) return value.map(stable);
  if (!jsonObject(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
};
const sha256 = async (value) => {
  const bytes = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};
const parse = (value, fallback = {}) => {
  try { return JSON.parse(value); } catch { return fallback; }
};

async function activeIdentity(db, identityId) {
  if (!identityPattern.test(String(identityId || ''))) return false;
  return Boolean(await db.prepare(
    "SELECT identity_id FROM employment_candidate_identities WHERE identity_id=? AND status='ACTIVE' LIMIT 1"
  ).bind(identityId).first());
}

export async function prepareIdentityApplication({ db, identityId, vacancyId, applicationPack, now = Date.now() } = {}) {
  if (!db) return { success: false, status: 'DECLARED_GAP' };
  if (!identityPattern.test(String(identityId || '')) || !String(vacancyId || '').trim() ||
      !jsonObject(applicationPack)) return { success: false, status: 'INVALID_APPLICATION' };
  if (!await activeIdentity(db, identityId)) return { success: false, status: 'CANDIDATE_NOT_FOUND' };
  const vacancy = await db.prepare(`
    SELECT vacancy_id, status, source_verified, expires_at
    FROM employment_vacancies WHERE vacancy_id=? LIMIT 1
  `).bind(vacancyId).first();
  if (!vacancy || vacancy.status !== 'ACTIVE' || Number(vacancy.source_verified) !== 1 ||
      (vacancy.expires_at && Number(vacancy.expires_at) <= now)) {
    return { success: false, status: 'VACANCY_NOT_CURRENT_AND_VERIFIED' };
  }
  const existing = await db.prepare(`
    SELECT application_id, application_ref, status, approval_status
    FROM employment_identity_applications WHERE identity_id=? AND vacancy_id=? LIMIT 1
  `).bind(identityId, vacancyId).first();
  if (existing) return { success: false, status: 'APPLICATION_ALREADY_EXISTS', application: existing };
  const packJson = JSON.stringify(stable(applicationPack));
  if (new TextEncoder().encode(packJson).byteLength > 128 * 1024) {
    return { success: false, status: 'APPLICATION_PACK_TOO_LARGE' };
  }
  const payloadSha256 = await sha256(packJson);
  const applicationId = makeId('identity_app');
  const applicationRef = `IA-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  await db.prepare(`
    INSERT INTO employment_identity_applications
      (application_id, identity_id, vacancy_id, application_ref, status, approval_status,
       application_pack_json, payload_sha256, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'AWAITING_APPROVAL', 'PENDING', ?, ?, ?, ?)
  `).bind(applicationId, identityId, vacancyId, applicationRef, packJson, payloadSha256, now, now).run();
  await db.prepare(`
    INSERT INTO employment_identity_application_events
      (event_id, application_id, identity_id, event_type, event_detail, occurred_at)
    VALUES (?, ?, ?, 'APPLICATION_PREPARED', 'Application pack prepared; no employer submission has occurred.', ?)
  `).bind(makeId('event'), applicationId, identityId, now).run();
  return { success: true, status: 'AWAITING_APPROVAL', applicationId, applicationRef, payloadSha256 };
}

export async function listIdentityApplications({ db, identityId, limit = 20 } = {}) {
  if (!db) return { success: false, status: 'DECLARED_GAP', applications: [] };
  if (!identityPattern.test(String(identityId || ''))) return { success: false, status: 'INVALID_IDENTITY', applications: [] };
  if (!await activeIdentity(db, identityId)) return { success: false, status: 'CANDIDATE_NOT_FOUND', applications: [] };
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 20));
  const result = await db.prepare(`
    SELECT a.application_id, a.application_ref, a.vacancy_id, a.status, a.approval_status,
           a.provider_reference, a.submitted_at, a.last_checked_at, a.outcome,
           a.created_at, a.updated_at, v.title, v.company_name, v.location
    FROM employment_identity_applications a
    JOIN employment_vacancies v ON v.vacancy_id=a.vacancy_id
    WHERE a.identity_id=?
    ORDER BY a.updated_at DESC LIMIT ?
  `).bind(identityId, safeLimit).all();
  return { success: true, status: 'APPLICATIONS_LOADED', applications: result.results || [] };
}

/**
 * Persist a challenge only after the calling authentication layer has verified
 * a candidate-controlled confirmation. The raw token is never stored.
 * This function intentionally has no candidateConfirmed/helperConfirmed flag.
 */
export async function issueIdentityApplicationApprovalChallenge({
  db, identityId, applicationId, challengeToken, candidateAuthAssertion,
  verifyCandidateAuthentication, now = Date.now(), ttlMs = 5 * 60 * 1000
} = {}) {
  if (!db) return { success: false, status: 'DECLARED_GAP' };
  if (!identityPattern.test(String(identityId || '')) || !String(applicationId || '').trim() ||
      typeof challengeToken !== 'string' || challengeToken.length < 24 ||
      typeof verifyCandidateAuthentication !== 'function' || !candidateAuthAssertion) {
    return { success: false, status: 'INVALID_CANDIDATE_AUTHENTICATION' };
  }
  // Authentication is verified by the trusted channel/session layer, not by
  // caller-supplied booleans, timestamps, helper claims or WhatsApp possession.
  if (!await activeIdentity(db, identityId)) return { success: false, status: 'CANDIDATE_NOT_FOUND' };
  const application = await db.prepare(`
    SELECT a.application_id, a.identity_id, a.vacancy_id, a.status, a.approval_status, a.payload_sha256,
           v.status AS vacancy_status, v.source_verified, v.expires_at
    FROM employment_identity_applications a
    JOIN employment_vacancies v ON v.vacancy_id=a.vacancy_id
    WHERE a.application_id=? AND a.identity_id=? LIMIT 1
  `).bind(applicationId, identityId).first();
  if (!application) return { success: false, status: 'APPLICATION_NOT_FOUND' };
  // The trusted verifier must attest to this exact action and immutable payload,
  // not merely that the candidate recently authenticated.
  let authentication;
  try {
    authentication = await verifyCandidateAuthentication({
      identityId,
      assertion: candidateAuthAssertion,
      action: 'SUBMIT_APPLICATION',
      applicationId,
      vacancyId: application.vacancy_id,
      payloadSha256: application.payload_sha256,
      now
    });
  } catch {
    return { success: false, status: 'INVALID_CANDIDATE_AUTHENTICATION' };
  }
  const authenticatedAt = Number(authentication?.authenticatedAt);
  if (authentication?.verified !== true || authentication?.action !== 'SUBMIT_APPLICATION' ||
      authentication?.applicationId !== applicationId ||
      authentication?.payloadSha256 !== application.payload_sha256 ||
      !Number.isFinite(authenticatedAt) || authenticatedAt > now || now - authenticatedAt > 2 * 60 * 1000) {
    return { success: false, status: 'INVALID_CANDIDATE_AUTHENTICATION' };
  }
  if (application.status !== 'AWAITING_APPROVAL' || application.approval_status !== 'PENDING') {
    return { success: false, status: 'APPLICATION_NOT_AWAITING_APPROVAL' };
  }
  if (application.vacancy_status !== 'ACTIVE' || Number(application.source_verified) !== 1 ||
      (application.expires_at && Number(application.expires_at) <= now)) {
    return { success: false, status: 'VACANCY_NOT_CURRENT_AND_VERIFIED' };
  }
  const approvalId = makeId('approval');
  const expiresAt = now + Math.max(30_000, Math.min(5 * 60 * 1000, Number(ttlMs) || 5 * 60 * 1000));
  await db.prepare(`
    INSERT INTO employment_identity_application_approvals
      (approval_id, identity_id, application_id, vacancy_id, action, payload_sha256,
       challenge_token_sha256, issued_at, expires_at)
    VALUES (?, ?, ?, ?, 'SUBMIT_APPLICATION', ?, ?, ?, ?)
  `).bind(approvalId, identityId, applicationId, application.vacancy_id,
    application.payload_sha256, await sha256(challengeToken), now, expiresAt).run();
  return { success: true, status: 'CHALLENGE_ISSUED', approvalId, expiresAt, action: 'SUBMIT_APPLICATION' };
}

/** Consume the exact approval once. This records authorisation; it does not submit. */
export async function consumeIdentityApplicationApproval({
  db, identityId, applicationId, challengeToken, now = Date.now()
} = {}) {
  if (!db) return { success: false, status: 'DECLARED_GAP' };
  if (!identityPattern.test(String(identityId || '')) || !String(applicationId || '').trim() ||
      typeof challengeToken !== 'string' || challengeToken.length < 24) {
    return { success: false, status: 'INVALID_APPROVAL' };
  }
  if (!await activeIdentity(db, identityId)) return { success: false, status: 'CANDIDATE_NOT_FOUND' };
  const tokenHash = await sha256(challengeToken);
  const approval = await db.prepare(`
    SELECT approval_id, vacancy_id, payload_sha256
    FROM employment_identity_application_approvals
    WHERE identity_id=? AND application_id=? AND action='SUBMIT_APPLICATION'
      AND challenge_token_sha256=? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>?
    ORDER BY issued_at DESC LIMIT 1
  `).bind(identityId, applicationId, tokenHash, now).first();
  if (!approval) return { success: false, status: 'APPROVAL_NOT_FOUND_OR_EXPIRED' };
  const app = await db.prepare(`
    SELECT payload_sha256, status, approval_status FROM employment_identity_applications
    WHERE application_id=? AND identity_id=? AND vacancy_id=? LIMIT 1
  `).bind(applicationId, identityId, approval.vacancy_id).first();
  if (!app || app.status !== 'AWAITING_APPROVAL' || app.approval_status !== 'PENDING' ||
      app.payload_sha256 !== approval.payload_sha256) {
    return { success: false, status: 'APPLICATION_CHANGED_OR_NOT_PENDING' };
  }
  const vacancy = await db.prepare(`
    SELECT status, source_verified, expires_at FROM employment_vacancies WHERE vacancy_id=? LIMIT 1
  `).bind(approval.vacancy_id).first();
  if (!vacancy || vacancy.status !== 'ACTIVE' || Number(vacancy.source_verified) !== 1 ||
      (vacancy.expires_at && Number(vacancy.expires_at) <= now)) {
    return { success: false, status: 'VACANCY_NOT_CURRENT_AND_VERIFIED' };
  }
  // D1 batch is transactional. Both conditional updates must succeed; otherwise
  // the approval remains unusable and no application is marked authorised.
  const results = await db.batch([
    db.prepare(`
      UPDATE employment_identity_application_approvals SET consumed_at=?
      WHERE approval_id=? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>?
    `).bind(now, approval.approval_id, now),
    db.prepare(`
      UPDATE employment_identity_applications SET status='APPROVED', approval_status='APPROVED', updated_at=?
      WHERE application_id=? AND identity_id=? AND status='AWAITING_APPROVAL'
        AND approval_status='PENDING' AND payload_sha256=?
    `).bind(now, applicationId, identityId, approval.payload_sha256)
  ]);
  if (Number(results?.[0]?.meta?.changes || 0) !== 1 || Number(results?.[1]?.meta?.changes || 0) !== 1) {
    return { success: false, status: 'APPROVAL_RACE_REJECTED' };
  }
  await db.prepare(`
    INSERT INTO employment_identity_application_events
      (event_id, application_id, identity_id, event_type, event_detail, occurred_at)
    VALUES (?, ?, ?, 'CANDIDATE_APPROVED_SUBMISSION', 'Candidate approved this exact application pack. Submission has not yet occurred.', ?)
  `).bind(makeId('event'), applicationId, identityId, now).run();
  return { success: true, status: 'APPROVED_NOT_SUBMITTED', applicationId };
}
