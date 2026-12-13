const HELPER_SCOPES = new Set(['CAPTURE_DICTATED_INFORMATION','UPLOAD_DOCUMENTS','VIEW_DRAFT_WITH_CANDIDATE','ASSIST_PRINTING']);
const MAX_GRANT_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_PRINT_TTL_MS = 15 * 60 * 1000;

function randomId(prefix) {
  return prefix + '_' + crypto.randomUUID().replace(/-/g, '');
}
function randomSecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}
async function digest(value) {
  const bytes = new TextEncoder().encode(String(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (value) => value.toString(16).padStart(2, '0')).join('');
}
function cleanPhone(value) {
  return String(value || '').replace(/[^0-9]/g, '');
}
function validDb(db) {
  return !!db?.prepare;
}
function jsonArray(value) {
  return Array.isArray(value) ? value : [];
}

export function allowedAssistedScopes() {
  return [...HELPER_SCOPES];
}



const FORBIDDEN_PROFILE_KEYS = new Set([
  'applicationMandate','employerOutreachConsent','consentAt','consentRevokedAt',
  'cvApproval','cvApprovedAt','pendingCvApproval','pendingCvApprovedAt',
  'recoverySecret','password','pin','secret','helperPhone','phone'
]);

function safeProfilePatch(profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
  const forbidden = new Set([...FORBIDDEN_PROFILE_KEYS].map((key) => key.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const clean = (value, depth = 0) => {
    if (depth > 8) return null;
    if (value === null || ['string','number','boolean'].includes(typeof value)) return value;
    if (Array.isArray(value)) return value.slice(0, 100).map((item) => clean(item, depth + 1));
    if (!value || typeof value !== 'object') return null;
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key) ||
          forbidden.has(key.toLowerCase().replace(/[^a-z0-9]/g, ''))) continue;
      result[key] = clean(item, depth + 1);
    }
    return result;
  };
  const patch = clean(profile);
  if (!patch || Array.isArray(patch)) return null;
  let encoded;
  try { encoded = JSON.stringify(patch); } catch { return null; }
  return encoded.length <= 12000 ? patch : null;
}

async function recordCandidateAccessEvent(db, { identityId, actorType, eventType, grantId = null, sessionId = null, now = Date.now(), metadata = {} } = {}) {
  if (!validDb(db) || !identityId || !actorType || !eventType) return false;
  const safeMetadata = {};
  for (const [key, value] of Object.entries(metadata || {})) {
    if (/cv|profile|secret|token|phone|email|name|answer|content/i.test(key)) continue;
    if (['string','number','boolean'].includes(typeof value)) safeMetadata[key] = value;
  }
  await db.prepare(`INSERT INTO employment_candidate_access_events
    (event_id, identity_id, actor_type, event_type, grant_id, session_id, occurred_at, metadata_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(randomId('access'), identityId, actorType, eventType, grantId, sessionId, now, JSON.stringify(safeMetadata)).run();
  return true;
}

export async function getCandidateIdentityProfile({ db, identityId } = {}) {
  if (!validDb(db) || !identityId) return { success: false, status: 'INVALID_REQUEST' };
  const row = await db.prepare(`SELECT identity_id, full_name, profile_json, status, created_at, updated_at
    FROM employment_candidate_identities WHERE identity_id=? LIMIT 1`).bind(identityId).first();
  if (!row || row.status !== 'ACTIVE') return { success: false, status: 'CANDIDATE_NOT_FOUND' };
  return { success: true, status: 'PROFILE_FOUND', identityId: row.identity_id,
    fullName: row.full_name, profile: (() => { try { const value = JSON.parse(row.profile_json || '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; } catch { return {}; } })(), createdAt: row.created_at, updatedAt: row.updated_at };
}

export async function updateCandidateIdentityProfile({ db, identityId, fullName, profilePatch, now = Date.now() } = {}) {
  if (!validDb(db) || !identityId) return { success: false, status: 'INVALID_REQUEST' };
  const patch = safeProfilePatch(profilePatch);
  if (!patch) return { success: false, status: 'INVALID_PROFILE_PATCH' };
  const current = await getCandidateIdentityProfile({ db, identityId });
  if (!current.success) return current;
  const nextName = fullName === undefined ? current.fullName : String(fullName || '').trim();
  if (!nextName || nextName.length > 160) return { success: false, status: 'INVALID_CANDIDATE_NAME' };
  const nextProfile = { ...current.profile, ...patch };
  const encoded = JSON.stringify(nextProfile);
  if (encoded.length > 48000) return { success: false, status: 'PROFILE_TOO_LARGE' };
  await db.prepare(`UPDATE employment_candidate_identities
    SET full_name=?, profile_json=?, updated_at=?
    WHERE identity_id=? AND status='ACTIVE'`).bind(nextName, encoded, now, identityId).run();
  await recordCandidateAccessEvent(db, { identityId, actorType: 'CANDIDATE', eventType: 'PROFILE_UPDATED', now });
  return { success: true, status: 'PROFILE_UPDATED', identityId, fullName: nextName, profile: nextProfile, updatedAt: now };
}

export async function createCandidateIdentity({ db, fullName, profile = {}, now = Date.now() } = {}) {
  if (!validDb(db)) return { success: false, status: 'DATABASE_UNAVAILABLE' };
  const name = String(fullName || '').trim();
  const cleanProfile = safeProfilePatch(profile);
  if (!name || name.length > 160 || !cleanProfile) {
    return { success: false, status: 'INVALID_CANDIDATE_PROFILE' };
  }
  const identityId = randomId('identity');
  await db.prepare(`INSERT INTO employment_candidate_identities
    (identity_id, legacy_candidate_id, full_name, profile_json, status, created_at, updated_at)
    VALUES (?, NULL, ?, ?, 'ACTIVE', ?, ?)`)
    .bind(identityId, name, JSON.stringify(cleanProfile), now, now).run();
  await recordCandidateAccessEvent(db, { identityId, actorType: 'CANDIDATE', eventType: 'IDENTITY_CREATED', now });
  return { success: true, status: 'CANDIDATE_IDENTITY_CREATED', identityId };
}

export async function createAssistedAccessSession({
  db, grantId, helperPhone, requiredScope = 'CAPTURE_DICTATED_INFORMATION', now = Date.now(), ttlMs = 60 * 60 * 1000
} = {}) {
  const grant = await verifyAssistedAccessGrant({ db, grantId, helperPhone, requiredScope, now });
  if (!grant.success) return grant;
  const helperHash = await digest(cleanPhone(helperPhone));
  const sessionId = randomId('session');
  const expiresAt = Math.min(now + Math.max(60_000, Number(ttlMs) || 0), now + 60 * 60 * 1000);
  await db.prepare(`UPDATE employment_assisted_sessions
    SET status='ENDED', ended_at=?
    WHERE helper_contact_hash=? AND status='ACTIVE'`).bind(now, helperHash).run();
  await db.prepare(`INSERT INTO employment_assisted_sessions
    (session_id, grant_id, identity_id, helper_contact_hash, started_at, expires_at, status)
    VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE')`)
    .bind(sessionId, grantId, grant.identityId, helperHash, now, expiresAt).run();
  await recordCandidateAccessEvent(db, { identityId: grant.identityId, actorType: 'HELPER', eventType: 'ASSISTED_SESSION_STARTED', grantId, sessionId, now });
  return { success: true, status: 'ASSISTED_SESSION_STARTED', sessionId, identityId: grant.identityId, expiresAt };
}

export async function verifyAssistedAccessSession({
  db, sessionId, helperPhone, requiredScope = 'CAPTURE_DICTATED_INFORMATION', now = Date.now()
} = {}) {
  if (!validDb(db) || !sessionId || !cleanPhone(helperPhone)) return { success: false, status: 'INVALID_ACCESS' };
  const helperHash = await digest(cleanPhone(helperPhone));
  const session = await db.prepare(`SELECT session_id, grant_id, identity_id, helper_contact_hash, expires_at, status
    FROM employment_assisted_sessions WHERE session_id=? LIMIT 1`).bind(sessionId).first();
  if (!session || session.status !== 'ACTIVE' || Number(session.expires_at) <= now ||
      session.helper_contact_hash !== helperHash) return { success: false, status: 'SESSION_NOT_ACTIVE' };
  const grant = await verifyAssistedAccessGrant({ db, grantId: session.grant_id, helperPhone, requiredScope, now });
  if (!grant.success || grant.identityId !== session.identity_id) return { success: false, status: 'ACCESS_DENIED' };
  return { success: true, status: 'SESSION_VERIFIED', identityId: session.identity_id, sessionId };
}

export async function endAssistedAccessSession({ db, sessionId, helperPhone, candidateConfirmed = false, now = Date.now() } = {}) {
  if (!validDb(db) || !sessionId || !cleanPhone(helperPhone)) return { success: false, status: 'INVALID_REQUEST' };
  const helperHash = await digest(cleanPhone(helperPhone));
  const session = await db.prepare(`SELECT session_id, identity_id, helper_contact_hash
    FROM employment_assisted_sessions WHERE session_id=? AND status='ACTIVE' LIMIT 1`).bind(sessionId).first();
  if (!session || session.helper_contact_hash !== helperHash) return { success: false, status: 'SESSION_NOT_FOUND' };
  if (candidateConfirmed !== true) return { success: false, status: 'CANDIDATE_CONFIRMATION_REQUIRED' };
  const result = await db.prepare(`UPDATE employment_assisted_sessions SET status='ENDED', ended_at=?
    WHERE session_id=? AND status='ACTIVE'`).bind(now, sessionId).run();
  if (Number(result?.meta?.changes || 0) !== 1) return { success: false, status: 'SESSION_NOT_ACTIVE' };
  await recordCandidateAccessEvent(db, { identityId: session.identity_id, actorType: 'CANDIDATE', eventType: 'ASSISTED_SESSION_ENDED', sessionId, now });
  return { success: true, status: 'SESSION_ENDED' };
}

export async function createAssistedAccessGrant({
  db, identityId, helperPhone, scopes, candidateConfirmed = false,
  consentText, now = Date.now(), ttlMs = 60 * 60 * 1000
} = {}) {
  if (!validDb(db)) return { success: false, status: 'DATABASE_UNAVAILABLE' };
  if (!identityId || !cleanPhone(helperPhone)) return { success: false, status: 'INVALID_GRANT_DETAILS' };
  if (candidateConfirmed !== true || typeof consentText !== 'string' || consentText.trim().length < 20) {
    return { success: false, status: 'CANDIDATE_CONSENT_REQUIRED' };
  }
  const requested = [...new Set(jsonArray(scopes).map((scope) => String(scope)))];
  if (!requested.length || requested.some((scope) => !HELPER_SCOPES.has(scope))) {
    return { success: false, status: 'INVALID_ASSISTED_SCOPE' };
  }
  const ttl = Math.min(Math.max(Number(ttlMs) || 0, 60_000), MAX_GRANT_TTL_MS);
  const identity = await db.prepare(
    "SELECT identity_id FROM employment_candidate_identities WHERE identity_id=? AND status='ACTIVE'"
  ).bind(identityId).first();
  if (!identity) return { success: false, status: 'CANDIDATE_NOT_FOUND' };
  const grantId = randomId('assist');
  const helperHash = await digest(cleanPhone(helperPhone));
  const expiresAt = now + ttl;
  await db.prepare(`INSERT INTO employment_assisted_access_grants
    (grant_id, identity_id, helper_contact_hash, scopes_json, consent_text, granted_at, expires_at, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`)
    .bind(grantId, identityId, helperHash, JSON.stringify(requested), consentText.trim().slice(0, 500), now, expiresAt).run();
  return { success: true, status: 'GRANT_CREATED', grantId, expiresAt };
}

export async function verifyAssistedAccessGrant({ db, grantId, helperPhone, requiredScope, now = Date.now() } = {}) {
  if (!validDb(db) || !grantId || !cleanPhone(helperPhone)) return { success: false, status: 'INVALID_ACCESS' };
  if (!HELPER_SCOPES.has(String(requiredScope || ''))) return { success: false, status: 'INVALID_ASSISTED_SCOPE' };
  const helperHash = await digest(cleanPhone(helperPhone));
  const row = await db.prepare(`SELECT grant_id, identity_id, helper_contact_hash, scopes_json, expires_at, revoked_at, status
    FROM employment_assisted_access_grants WHERE grant_id=? LIMIT 1`).bind(grantId).first();
  if (!row || row.status !== 'ACTIVE' || row.revoked_at || Number(row.expires_at) <= now ||
      row.helper_contact_hash !== helperHash) return { success: false, status: 'ACCESS_DENIED' };
  let scopes = [];
  try { scopes = JSON.parse(row.scopes_json); } catch {}
  if (!Array.isArray(scopes) || !scopes.includes(requiredScope)) return { success: false, status: 'SCOPE_NOT_GRANTED' };
  return { success: true, status: 'ACCESS_GRANTED', identityId: row.identity_id, grantId: row.grant_id };
}

export async function revokeAssistedAccessGrant({ db, grantId, identityId, candidateConfirmed = false, now = Date.now() } = {}) {
  if (!validDb(db) || !grantId || !identityId) return { success: false, status: 'INVALID_REQUEST' };
  if (candidateConfirmed !== true) return { success: false, status: 'CANDIDATE_CONFIRMATION_REQUIRED' };
  const result = await db.prepare(`UPDATE employment_assisted_access_grants
    SET status='REVOKED', revoked_at=?
    WHERE grant_id=? AND identity_id=? AND status='ACTIVE'`).bind(now, grantId, identityId).run();
  const changes = Number(result?.meta?.changes || 0);
  if (changes !== 1) return { success: false, status: 'GRANT_NOT_ACTIVE' };
  await db.prepare(`UPDATE employment_assisted_sessions SET status='ENDED', ended_at=?
    WHERE grant_id=? AND status='ACTIVE'`).bind(now, grantId).run();
  return { success: true, status: 'GRANT_REVOKED' };
}

export async function issueCandidateRecoveryCredential({ db, identityId, candidateConfirmed = false, now = Date.now() } = {}) {
  if (!validDb(db) || !identityId) return { success: false, status: 'INVALID_REQUEST' };
  if (candidateConfirmed !== true) return { success: false, status: 'CANDIDATE_CONFIRMATION_REQUIRED' };
  const identity = await db.prepare(
    "SELECT identity_id FROM employment_candidate_identities WHERE identity_id=? AND status='ACTIVE'"
  ).bind(identityId).first();
  if (!identity) return { success: false, status: 'CANDIDATE_NOT_FOUND' };
  const secret = randomSecret();
  const credentialId = randomId('recovery');
  const secretHash = await digest(secret);
  await db.prepare(`UPDATE employment_candidate_recovery_credentials SET revoked_at=?
    WHERE identity_id=? AND revoked_at IS NULL`).bind(now, identityId).run();
  await db.prepare(`INSERT INTO employment_candidate_recovery_credentials
    (credential_id, identity_id, secret_hash, issued_at, revoked_at)
    VALUES (?, ?, ?, ?, NULL)`).bind(credentialId, identityId, secretHash, now).run();
  return { success: true, status: 'RECOVERY_CREDENTIAL_ISSUED', credentialId, recoverySecret: secret };
}


export async function registerCandidateCvDraft({ db, identityId, documentObjectKey, documentVersion, now = Date.now() } = {}) {
  if (!validDb(db) || !identityId || !/^candidate-cv\/[A-Za-z0-9_./-]{1,240}$/.test(String(documentObjectKey || '')) ||
      !String(documentVersion || '').trim() || String(documentVersion).length > 120) {
    return { success: false, status: 'INVALID_CV_DRAFT' };
  }
  const identity = await db.prepare("SELECT identity_id FROM employment_candidate_identities WHERE identity_id=? AND status='ACTIVE'")
    .bind(identityId).first();
  if (!identity) return { success: false, status: 'CANDIDATE_NOT_FOUND' };
  const documentId = randomId('cvdoc');
  await db.prepare(`INSERT INTO employment_candidate_cv_documents
    (document_id, identity_id, document_object_key, document_version, status, created_at)
    VALUES (?, ?, ?, ?, 'PENDING_REVIEW', ?)`)
    .bind(documentId, identityId, documentObjectKey, String(documentVersion), now).run();
  await recordCandidateAccessEvent(db, { identityId, actorType: 'SYSTEM', eventType: 'CV_DRAFT_REGISTERED', now });
  return { success: true, status: 'CV_DRAFT_REGISTERED', documentId };
}

export async function approveCandidateCvDraft({ db, identityId, documentId, candidateConfirmed = false, now = Date.now() } = {}) {
  if (!validDb(db) || !identityId || !documentId) return { success: false, status: 'INVALID_REQUEST' };
  if (candidateConfirmed !== true) return { success: false, status: 'CANDIDATE_CONFIRMATION_REQUIRED' };
  const result = await db.prepare(`UPDATE employment_candidate_cv_documents
    SET status=CASE WHEN document_id=? THEN 'APPROVED' ELSE 'SUPERSEDED' END,
        approved_at=CASE WHEN document_id=? THEN ? ELSE approved_at END
    WHERE identity_id=? AND (document_id=? OR status='APPROVED')
      AND EXISTS (SELECT 1 FROM employment_candidate_cv_documents pending
        WHERE pending.identity_id=? AND pending.document_id=? AND pending.status='PENDING_REVIEW')`)
    .bind(documentId, documentId, now, identityId, documentId, identityId, documentId).run();
  if (Number(result?.meta?.changes || 0) < 1) return { success: false, status: 'CV_DRAFT_NOT_PENDING' };
  const approved = await db.prepare(`SELECT document_id, document_object_key, document_version
    FROM employment_candidate_cv_documents WHERE identity_id=? AND document_id=? AND status='APPROVED' LIMIT 1`)
    .bind(identityId, documentId).first();
  if (!approved) return { success: false, status: 'CV_APPROVAL_FAILED' };
  await recordCandidateAccessEvent(db, { identityId, actorType: 'CANDIDATE', eventType: 'CV_APPROVED', now });
  return { success: true, status: 'CV_APPROVED', documentId: approved.document_id,
    documentObjectKey: approved.document_object_key, documentVersion: approved.document_version };
}

export async function rejectCandidateCvDraft({ db, identityId, documentId, candidateConfirmed = false, now = Date.now() } = {}) {
  if (!validDb(db) || !identityId || !documentId) return { success: false, status: 'INVALID_REQUEST' };
  if (candidateConfirmed !== true) return { success: false, status: 'CANDIDATE_CONFIRMATION_REQUIRED' };
  const result = await db.prepare(`UPDATE employment_candidate_cv_documents SET status='REJECTED', rejected_at=?
    WHERE identity_id=? AND document_id=? AND status='PENDING_REVIEW'`)
    .bind(now, identityId, documentId).run();
  if (Number(result?.meta?.changes || 0) !== 1) return { success: false, status: 'CV_DRAFT_NOT_PENDING' };
  await recordCandidateAccessEvent(db, { identityId, actorType: 'CANDIDATE', eventType: 'CV_REJECTED', now });
  return { success: true, status: 'CV_REJECTED' };
}

export async function createCvPrintGrant({
  db, identityId, documentId, recoverySecret,
  candidateConfirmed = false, now = Date.now(), ttlMs = 10 * 60 * 1000
} = {}) {
  if (!validDb(db) || !identityId || !documentId || !recoverySecret) {
    return { success: false, status: 'INVALID_PRINT_REQUEST' };
  }
  if (candidateConfirmed !== true) return { success: false, status: 'CANDIDATE_CONFIRMATION_REQUIRED' };
  const document = await db.prepare(`SELECT document_id, document_object_key, document_version
    FROM employment_candidate_cv_documents
    WHERE identity_id=? AND document_id=? AND status='APPROVED' LIMIT 1`)
    .bind(identityId, documentId).first();
  if (!document) return { success: false, status: 'CV_NOT_APPROVED' };
  const credentialHash = await digest(recoverySecret);
  const credential = await db.prepare(`SELECT credential_id FROM employment_candidate_recovery_credentials
    WHERE identity_id=? AND secret_hash=? AND revoked_at IS NULL
    AND (expires_at IS NULL OR expires_at>?) ORDER BY issued_at DESC LIMIT 1`)
    .bind(identityId, credentialHash, now).first();
  if (!credential) return { success: false, status: 'RECOVERY_VERIFICATION_FAILED' };
  const token = randomSecret();
  const tokenHash = await digest(token);
  const grantId = randomId('print');
  const ttl = Math.min(Math.max(Number(ttlMs) || 0, 30_000), MAX_PRINT_TTL_MS);
  const expiresAt = now + ttl;
  await db.prepare(`INSERT INTO employment_cv_print_grants
    (print_grant_id, identity_id, document_id, document_object_key, document_version, token_hash,
     recovery_credential_id, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(grantId, identityId, document.document_id, document.document_object_key, document.document_version,
      tokenHash, credential.credential_id, now, expiresAt).run();
  await recordCandidateAccessEvent(db, { identityId, actorType: 'CANDIDATE', eventType: 'CV_PRINT_GRANT_CREATED', now });
  return { success: true, status: 'PRINT_GRANT_CREATED', printGrantId: grantId, retrievalToken: token, expiresAt };
}

export async function consumeCvPrintGrant({ db, retrievalToken, recoverySecret, now = Date.now() } = {}) {
  if (!validDb(db) || !retrievalToken || !recoverySecret) return { success: false, status: 'INVALID_PRINT_CREDENTIALS' };
  const tokenHash = await digest(retrievalToken);
  const recoveryHash = await digest(recoverySecret);
  const row = await db.prepare(`SELECT g.print_grant_id, g.identity_id, g.document_object_key, g.document_version,
      g.expires_at, c.secret_hash
    FROM employment_cv_print_grants g
    JOIN employment_candidate_recovery_credentials c
      ON c.credential_id=g.recovery_credential_id AND c.identity_id=g.identity_id
    JOIN employment_candidate_cv_documents d
      ON d.document_id=g.document_id AND d.identity_id=g.identity_id AND d.status='APPROVED'
    WHERE g.token_hash=? AND c.secret_hash=? AND c.revoked_at IS NULL
      AND g.consumed_at IS NULL AND g.revoked_at IS NULL AND g.expires_at>?
      AND (c.expires_at IS NULL OR c.expires_at>?) LIMIT 1`)
    .bind(tokenHash, recoveryHash, now, now).first();
  if (!row) return { success: false, status: 'PRINT_ACCESS_DENIED' };
  const updated = await db.prepare(`UPDATE employment_cv_print_grants SET consumed_at=?
    WHERE print_grant_id=? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>?`)
    .bind(now, row.print_grant_id, now).run();
  if (Number(updated?.meta?.changes || 0) !== 1) return { success: false, status: 'PRINT_GRANT_ALREADY_USED' };
  await recordCandidateAccessEvent(db, { identityId: row.identity_id, actorType: 'CANDIDATE', eventType: 'CV_PRINT_RETRIEVED', now });
  return { success: true, status: 'PRINT_ACCESS_GRANTED', identityId: row.identity_id,
    documentObjectKey: row.document_object_key, documentVersion: row.document_version };
}

/**
 * A helper may capture only ordinary profile facts inside a live, scoped session.
 * Approval, recovery, contact ownership and employer permissions are never writable here.
 */
export async function captureAssistedCandidateProfile({
  db, sessionId, helperPhone, profilePatch, fullName, now = Date.now()
} = {}) {
  const access = await verifyAssistedAccessSession({
    db, sessionId, helperPhone, requiredScope: 'CAPTURE_DICTATED_INFORMATION', now
  });
  if (!access.success) return { success: false, status: 'ACCESS_DENIED' };
  const saved = await updateCandidateIdentityProfile({
    db, identityId: access.identityId, fullName, profilePatch, now
  });
  if (!saved.success) return saved;
  await recordCandidateAccessEvent(db, {
    identityId: access.identityId, actorType: 'HELPER',
    eventType: 'ASSISTED_PROFILE_CAPTURED', sessionId, now
  });
  return { ...saved, status: 'ASSISTED_PROFILE_CAPTURED' };
}
