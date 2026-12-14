function validDb(db) {
  return !!db?.prepare;
}

function randomId(prefix) {
  return prefix + '_' + crypto.randomUUID().replace(/-/g, '');
}

async function recordCandidateAccessEvent(db, { identityId, actorType, eventType, now = Date.now() } = {}) {
  if (!validDb(db) || !identityId || !actorType || !eventType) return false;
  await db.prepare(`INSERT INTO employment_candidate_access_events
    (event_id, identity_id, actor_type, event_type, grant_id, session_id, occurred_at, metadata_json)
    VALUES (?, ?, ?, ?, NULL, NULL, ?, '{}')`)
    .bind(randomId('access'), identityId, actorType, eventType, now).run();
  return true;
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
