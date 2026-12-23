/**
 * Durable Core 2.0 application-pack preparation journey.
 *
 * Keeps vacancy-specific CV/cover-letter data, employer screening answers,
 * answer corrections, candidate review and per-application approval inside D1.
 * Approval queues the existing guarded submission pipeline; this adapter never
 * reports a provider submission without the provider's confirmed receipt.
 */
import {
  buildApplicationPack,
  recordApplicationPackAnswer,
  correctApplicationPackAnswer,
  resolveApplicationPackQuestion
} from '../../employment/professionalCareer.js';
import { createWhatsAppCandidateProfileResolver } from './whatsappCandidateIdentity.js';
import { renderCvPdf } from '../../employment/cvPdf.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';
import { createJourney, getJourney, advanceJourney, updateJourneyData } from '../journeys/journeyManager.js';

const ADAPTER = 'employment.application_pack';
const CORRECTION_ADAPTER = 'employment.application_pack_correction';
const clean = (value, max = 500) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function taskEntity(task, type) {
  const entity = Array.isArray(task?.entities) ? task.entities.find((item) => item?.type === type) : null;
  return clean(entity?.value, 180);
}

function questionFor(pack, stage) {
  if (stage === 'SCREENING') {
    const index = pack.screeningAnswers.findIndex((item) => !item.answer);
    if (index >= 0) return {
      stage,
      index: index + 1,
      question: {
        questionId: 'application:screening:' + index,
        text: pack.screeningAnswers[index].question,
        answerContract: { type: 'free_text', maxLength: 2000 }
      }
    };
  }
  return {
    stage: 'CANDIDATE_REVIEW',
    index: null,
    question: {
      questionId: 'application:review',
      text: 'I have prepared an application pack for this vacancy. May I send the private draft to you on WhatsApp so you can review it? Reply YES to receive it or NO to wait. This does not approve the CV or application, and nothing is sent to the employer.',
      answerContract: { type: 'choice', values: ['yes', 'no'] }
    }
  };
}

async function lookupVacancy(db, vacancyReference, now) {
  let row;
  try {
    row = await db.prepare(`
      SELECT vacancy_id, title, company_name, location, description, requirements,
        application_url, application_method, source_name, source_reference,
        source_verified, posted_at, expires_at, raw_json
      FROM employment_vacancies
      WHERE vacancy_id = ? AND status = 'ACTIVE'
        AND source_verified = 1
        AND (expires_at IS NULL OR expires_at > ?)
      LIMIT 1
    `).bind(vacancyReference, now).first();
  } catch (_) {
    return fail('APPLICATION_VACANCY_LOOKUP_FAILED', { retrySafe: true });
  }
  if (!row) return fail('APPLICATION_VACANCY_NOT_CURRENT_AND_VERIFIED');
  let raw = {};
  try { raw = row.raw_json ? JSON.parse(row.raw_json) : {}; } catch (_) {}
  const vacancy = {
    vacancy_id: row.vacancy_id,
    title: row.title,
    company_name: row.company_name,
    location: row.location,
    description: row.description,
    requirements: row.requirements,
    application_url: row.application_url,
    application_method: row.application_method,
    source_name: row.source_name,
    source_reference: row.source_reference,
    source_verified: row.source_verified,
    posted_at: row.posted_at,
    expires_at: row.expires_at,
    raw_json: row.raw_json,
    applicationQuestions: Array.isArray(raw.applicationQuestions) ? raw.applicationQuestions : undefined,
    requiredDocuments: Array.isArray(raw.requiredDocuments) ? raw.requiredDocuments : undefined
  };
  return { ok: true, vacancy };
}

async function applicationIdentity(actorId, taskId) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(actorId) + ':' + String(taskId)));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
  const root = 'employment/application-packs/' + hex;
  return {
    applicationId: 'core2_application_' + hex,
    applicationRef: 'MR-' + hex.slice(0, 12),
    cvObjectKey: root + '/candidate-cv.pdf',
    coverLetterObjectKey: root + '/cover-letter.pdf'
  };
}

function profileWithGeneratedDocuments(profile, identity) {
  const documents = [
    ...(Array.isArray(profile?.documents) ? profile.documents : []),
    ...(Array.isArray(profile?.pendingDocuments) ? profile.pendingDocuments : [])
  ].filter((item) => item && item.objectKey !== identity.cvObjectKey &&
    item.objectKey !== identity.coverLetterObjectKey);
  documents.push(
    {
      objectKey: identity.cvObjectKey, fileName: 'application-cv.pdf',
      contentType: 'application/pdf', classification: 'CV',
      classificationConfirmed: true, source: 'MRAI_GENERATED'
    },
    {
      objectKey: identity.coverLetterObjectKey, fileName: 'application-cover-letter.pdf',
      contentType: 'application/pdf', classification: 'COVER_LETTER',
      classificationConfirmed: true, source: 'MRAI_GENERATED'
    }
  );
  return {
    ...profile,
    documents,
    resumeObjectKey: identity.cvObjectKey,
    resumeFileName: 'application-cv.pdf',
    resumeContentType: 'application/pdf'
  };
}

function bytesToBase64(value) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function sha256Hex(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function persistApplicationPackArtifacts({ resumesStore, profile, pack, identity, reviewedAt }) {
  if (!resumesStore || typeof resumesStore.put !== 'function') {
    return fail('APPLICATION_DOCUMENT_STORAGE_UNAVAILABLE');
  }
  if (typeof pack?.cv?.text !== 'string' || !pack.cv.text.trim() ||
      typeof pack?.coverLetter !== 'string' || !pack.coverLetter.trim()) {
    return fail('APPLICATION_PACK_DOCUMENTS_INCOMPLETE');
  }
  let cvBytes;
  let coverLetterBytes;
  try {
    const cvText = pack.cv.text.replace(/^CURRICULUM VITAE\r?\n/i, '');
    const coverLetterText = [
      profile.fullName || profile.name || 'Candidate',
      'Cover Letter — ' + (pack.vacancySnapshot?.title || 'Application'),
      '',
      pack.coverLetter
    ].join('\n');
    cvBytes = renderCvPdf(cvText);
    coverLetterBytes = renderCvPdf(coverLetterText);
  } catch (_) {
    return fail('APPLICATION_DOCUMENT_RENDER_FAILED');
  }
  const cvSha = await sha256Hex(cvBytes);
  const coverLetterSha = await sha256Hex(coverLetterBytes);
  const generatedArtifacts = [
    {
      objectKey: identity.cvObjectKey, fileName: 'application-cv.pdf',
      contentType: 'application/pdf', classification: 'CV',
      classificationConfirmed: true, sha256: cvSha, sizeBytes: cvBytes.length
    },
    {
      objectKey: identity.coverLetterObjectKey, fileName: 'application-cover-letter.pdf',
      contentType: 'application/pdf', classification: 'COVER_LETTER',
      classificationConfirmed: true, sha256: coverLetterSha, sizeBytes: coverLetterBytes.length
    }
  ];
  try {
    await resumesStore.put(identity.cvObjectKey, bytesToBase64(cvBytes), { expirationTtl: 15552000 });
    await resumesStore.put(identity.coverLetterObjectKey, bytesToBase64(coverLetterBytes), { expirationTtl: 15552000 });
  } catch (_) {
    return fail('APPLICATION_DOCUMENT_STORAGE_PENDING', { retrySafe: true });
  }
  const answers = Object.fromEntries((pack.screeningAnswers || [])
    .filter((item) => item?.question && item?.answer)
    .map((item) => [item.question, item.answer]));
  const profileSnapshot = {
    candidateId: profile.candidateId,
    identityId: profile.identityId || null,
    profileUpdatedAt: Number.isSafeInteger(profile.profileUpdatedAt) ? profile.profileUpdatedAt : null,
    fullName: profile.fullName || profile.name || null,
    name: profile.name || profile.fullName || null,
    email: profile.email || null,
    phone: profile.phone || null,
    currentCompany: profile.currentCompany || null,
    additionalInformation: profile.additionalInformation || pack.coverLetter,
    applicationPackCoverLetter: pack.coverLetter,
    leverPersonalInformation: profile.leverPersonalInformation || {},
    applicationPersonalInformation: profile.applicationPersonalInformation || {},
    leverUrls: profile.leverUrls || {},
    applicationUrls: profile.applicationUrls || {},
    leverAnswers: { ...(profile.leverAnswers || {}), ...answers },
    applicationAnswers: { ...(profile.applicationAnswers || {}), ...answers },
    leverFiles: profile.leverFiles || {},
    documents: (profile.documents || []).filter((item) =>
      item?.objectKey !== identity.cvObjectKey && item?.objectKey !== identity.coverLetterObjectKey),
    pendingDocuments: generatedArtifacts.concat((profile.pendingDocuments || []).filter((item) =>
      item?.objectKey !== identity.cvObjectKey && item?.objectKey !== identity.coverLetterObjectKey)),
    resumeObjectKey: identity.cvObjectKey,
    resumeFileName: 'application-cv.pdf',
    resumeContentType: 'application/pdf'
  };
  return {
    ok: true,
    profileSnapshot,
    generatedArtifacts,
    snapshot: {
      schemaVersion: 1,
      packVersion: 'core2-application-pack-v1',
      candidateId: profile.candidateId,
      vacancyId: pack.vacancyId,
      reviewedAt,
      pack,
      profileSnapshot,
      generatedArtifacts
    }
  };
}

async function ensurePendingApplication({
  db, candidateId, vacancyId, identity, snapshot, now
}) {
  const snapshotJson = JSON.stringify(snapshot);
  const snapshotSha = await sha256Hex(snapshotJson);
  let existing;
  try {
    existing = await db.prepare(`
      SELECT application_id, application_ref, candidate_id, vacancy_id,
             status, approval_status
      FROM employment_applications WHERE application_id = ? LIMIT 1
    `).bind(identity.applicationId).first();
  } catch (_) {
    return fail('APPLICATION_RECORD_LOOKUP_FAILED', { retrySafe: true });
  }
  if (!existing) {
    try {
      await db.prepare(`
        INSERT OR IGNORE INTO employment_applications
          (application_id, application_ref, candidate_id, vacancy_id, status, approval_status,
           created_at, updated_at, application_pack_json, application_pack_version,
           application_pack_reviewed_at, application_pack_sha256)
        SELECT ?, ?, c.candidate_id, v.vacancy_id, 'AWAITING_APPROVAL', 'PENDING',
          ?, ?, ?, ?, ?, ?
        FROM employment_candidates c
        JOIN employment_vacancies v ON v.vacancy_id = ?
        WHERE c.candidate_id = ? AND c.status = 'ACTIVE' AND c.application_mandate = 1
          AND v.status = 'ACTIVE' AND v.source_verified = 1
          AND (v.expires_at IS NULL OR v.expires_at > ?)
      `).bind(
        identity.applicationId, identity.applicationRef, now, now,
        snapshotJson, snapshot.packVersion, snapshot.reviewedAt,
        snapshotSha, vacancyId, candidateId, now
      ).run();
      existing = await db.prepare(`
        SELECT application_id, application_ref, candidate_id, vacancy_id,
               status, approval_status
        FROM employment_applications WHERE application_id = ? LIMIT 1
      `).bind(identity.applicationId).first();
    } catch (_) {
      return fail('APPLICATION_RECORD_CREATE_FAILED', { retrySafe: true });
    }
  }
  if (!existing) {
    let candidate;
    try {
      candidate = await db.prepare(
        'SELECT application_mandate FROM employment_candidates WHERE candidate_id = ? AND status = \'ACTIVE\' LIMIT 1'
      ).bind(candidateId).first();
    } catch (_) {
      return fail('APPLICATION_MANDATE_LOOKUP_FAILED', { retrySafe: true });
    }
    return candidate?.application_mandate === 1
      ? fail('APPLICATION_VACANCY_NOT_CURRENT_AND_VERIFIED')
      : fail('APPLICATION_MANDATE_REQUIRED');
  }
  if (existing.candidate_id !== candidateId || existing.vacancy_id !== vacancyId) {
    return fail('APPLICATION_RECORD_OWNER_CONFLICT');
  }
  if (existing.status !== 'AWAITING_APPROVAL' || existing.approval_status !== 'PENDING') {
    return fail('APPLICATION_RECORD_NOT_PENDING');
  }
  try {
    const updated = await db.prepare(`
      UPDATE employment_applications
      SET application_pack_json = ?, application_pack_version = ?,
          application_pack_reviewed_at = ?, application_pack_sha256 = ?, updated_at = ?
      WHERE application_id = ? AND status = 'AWAITING_APPROVAL' AND approval_status = 'PENDING'
    `).bind(
      snapshotJson, snapshot.packVersion, snapshot.reviewedAt, snapshotSha,
      now, identity.applicationId
    ).run();
    if (Number(updated?.meta?.changes || 0) !== 1) {
      return fail('APPLICATION_PACK_SNAPSHOT_UPDATE_PENDING', { retrySafe: true });
    }
  } catch (_) {
    return fail('APPLICATION_PACK_SNAPSHOT_UPDATE_PENDING', { retrySafe: true });
  }
  return {
    ok: true, applicationId: existing.application_id, applicationRef: existing.application_ref,
    status: existing.status, approvalStatus: existing.approval_status, snapshotSha
  };
}

async function verifyStoredApplicationCvArtifact(resumesStore, artifact) {
  if (!resumesStore || typeof resumesStore.get !== 'function' ||
      !artifact?.objectKey || !/^[a-f0-9]{64}$/.test(artifact.sha256 || '') ||
      !Number.isSafeInteger(artifact.sizeBytes) || artifact.sizeBytes <= 0) {
    return fail('APPLICATION_CV_ARTIFACT_METADATA_INVALID');
  }
  let encoded;
  try { encoded = await resumesStore.get(artifact.objectKey); } catch (_) {
    return fail('APPLICATION_CV_ARTIFACT_LOOKUP_PENDING',{retrySafe:true});
  }
  if (typeof encoded !== 'string' || !encoded) return fail('APPLICATION_CV_ARTIFACT_NOT_FOUND');
  let bytes;
  try {
    const binary = atob(encoded);
    bytes = new Uint8Array(binary.length);
    for (let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
  } catch (_) { return fail('APPLICATION_CV_ARTIFACT_ENCODING_INVALID'); }
  if (bytes.length !== artifact.sizeBytes) return fail('APPLICATION_CV_ARTIFACT_SIZE_MISMATCH');
  const digest = await sha256Hex(bytes);
  return digest === artifact.sha256
    ? {ok:true}
    : fail('APPLICATION_CV_ARTIFACT_HASH_MISMATCH');
}

async function approveApplicationPackCv({ db, resumesStore, applicationId, candidateId, vacancyId, applicationRef, cvObjectKey, approvedAt }) {
  let row;
  try {
    row = await db.prepare(`
      SELECT application_pack_json, application_pack_version, application_pack_sha256,
             candidate_id, vacancy_id, status, approval_status
      FROM employment_applications WHERE application_id = ? LIMIT 1
    `).bind(applicationId).first();
  } catch (_) { return fail('APPLICATION_CV_APPROVAL_RECORD_LOOKUP_FAILED',{retrySafe:true}); }
  if (!row || row.candidate_id !== candidateId || row.vacancy_id !== vacancyId ||
      row.status !== 'AWAITING_APPROVAL' || row.approval_status !== 'PENDING' ||
      typeof row.application_pack_json !== 'string' || !row.application_pack_json ||
      !row.application_pack_sha256) return fail('APPLICATION_CV_APPROVAL_RECORD_INVALID');
  if (await sha256Hex(row.application_pack_json) !== row.application_pack_sha256) {
    return fail('APPLICATION_CV_APPROVAL_SNAPSHOT_INTEGRITY_FAILED');
  }
  let snapshot;
  try { snapshot = JSON.parse(row.application_pack_json); } catch (_) { snapshot = null; }
  if (!snapshot || snapshot.candidateId !== candidateId || snapshot.vacancyId !== vacancyId ||
      snapshot.packVersion !== row.application_pack_version) return fail('APPLICATION_CV_APPROVAL_SNAPSHOT_OWNER_MISMATCH');
  const cvArtifact = (snapshot.generatedArtifacts || []).find(item =>
    item?.objectKey === cvObjectKey && String(item.classification || '').toUpperCase() === 'CV'
  );
  if (!cvArtifact || !snapshot.profileSnapshot || snapshot.profileSnapshot.candidateId !== candidateId) {
    return fail('APPLICATION_CV_APPROVAL_EXACT_ARTIFACT_MISSING');
  }
  const verifiedFile = await verifyStoredApplicationCvArtifact(resumesStore,cvArtifact);
  if (!verifiedFile.ok) return verifiedFile;
  const approvedDocument = {
    objectKey:cvArtifact.objectKey,fileName:cvArtifact.fileName || 'application-cv.pdf',
    contentType:cvArtifact.contentType || 'application/pdf',classification:'CV',
    approved:true,approvedAt,sha256:cvArtifact.sha256,version:snapshot.packVersion
  };
  snapshot.applicationRef = applicationRef;
  snapshot.cvApproval = {applicationRef,approved:true,approvedAt,objectKey:cvArtifact.objectKey,sha256:cvArtifact.sha256};
  snapshot.profileSnapshot.applicationCvDocuments = {
    ...(snapshot.profileSnapshot.applicationCvDocuments || {}),[applicationRef]:approvedDocument
  };
  const snapshotJson = JSON.stringify(snapshot);
  const snapshotSha = await sha256Hex(snapshotJson);
  try {
    const updated = await db.prepare(`
      UPDATE employment_applications
      SET application_pack_json = ?, application_pack_sha256 = ?, updated_at = ?
      WHERE application_id = ? AND candidate_id = ? AND vacancy_id = ?
        AND status = 'AWAITING_APPROVAL' AND approval_status = 'PENDING'
        AND application_pack_sha256 = ?
    `).bind(snapshotJson,snapshotSha,approvedAt,applicationId,candidateId,vacancyId,row.application_pack_sha256).run();
    if (Number(updated?.meta?.changes || 0) !== 1) return fail('APPLICATION_CV_APPROVAL_CONCURRENT_UPDATE',{retrySafe:true});
  } catch (_) { return fail('APPLICATION_CV_APPROVAL_PERSIST_PENDING',{retrySafe:true}); }
  return {ok:true,cvObjectKey:cvArtifact.objectKey,cvSha256:cvArtifact.sha256,approvedAt,snapshotSha};
}

async function markApplicationPackReviewed({ db, applicationId, candidateId, vacancyId, reviewedAt }) {
  let row;
  try {
    row = await db.prepare(`
      SELECT application_pack_json, application_pack_version, application_pack_sha256,
             candidate_id, vacancy_id, status, approval_status
      FROM employment_applications WHERE application_id = ? LIMIT 1
    `).bind(applicationId).first();
  } catch (_) {
    return fail('APPLICATION_PACK_REVIEW_RECORD_LOOKUP_FAILED', { retrySafe: true });
  }
  if (!row || row.candidate_id !== candidateId || row.vacancy_id !== vacancyId ||
      row.status !== 'AWAITING_APPROVAL' || row.approval_status !== 'PENDING' ||
      typeof row.application_pack_json !== 'string' || !row.application_pack_json) {
    return fail('APPLICATION_PACK_REVIEW_RECORD_INVALID');
  }
  if (!row.application_pack_sha256 ||
      await sha256Hex(row.application_pack_json) !== row.application_pack_sha256) {
    return fail('APPLICATION_PACK_REVIEW_SNAPSHOT_INTEGRITY_FAILED');
  }
  let snapshot;
  try { snapshot = JSON.parse(row.application_pack_json); } catch (_) {
    return fail('APPLICATION_PACK_REVIEW_SNAPSHOT_INVALID');
  }
  if (snapshot?.candidateId !== candidateId || snapshot?.vacancyId !== vacancyId ||
      snapshot?.packVersion !== row.application_pack_version) {
    return fail('APPLICATION_PACK_REVIEW_SNAPSHOT_OWNER_MISMATCH');
  }
  if (snapshot?.cvApproval?.approved !== true ||
      snapshot.cvApproval.applicationRef !== snapshot.applicationRef ||
      !/^[a-f0-9]{64}$/.test(snapshot.cvApproval.sha256 || '') ||
      snapshot.profileSnapshot?.applicationCvDocuments?.[snapshot.applicationRef]?.approved !== true ||
      snapshot.profileSnapshot?.applicationCvDocuments?.[snapshot.applicationRef]?.sha256 !== snapshot.cvApproval.sha256 ||
      snapshot.profileSnapshot?.applicationCvDocuments?.[snapshot.applicationRef]?.objectKey !== snapshot.cvApproval.objectKey) {
    return fail('APPLICATION_CV_APPROVAL_REQUIRED');
  }
  snapshot.reviewedAt = reviewedAt;
  const snapshotJson = JSON.stringify(snapshot);
  const snapshotSha = await sha256Hex(snapshotJson);
  try {
    const updated = await db.prepare(`
      UPDATE employment_applications
      SET application_pack_json = ?, application_pack_reviewed_at = ?,
          application_pack_sha256 = ?, updated_at = ?
      WHERE application_id = ? AND candidate_id = ? AND vacancy_id = ?
        AND status = 'AWAITING_APPROVAL' AND approval_status = 'PENDING'
        AND application_pack_sha256 = ?
    `).bind(snapshotJson, reviewedAt, snapshotSha, reviewedAt,
      applicationId, candidateId, vacancyId, row.application_pack_sha256).run();
    if (Number(updated?.meta?.changes || 0) !== 1) {
      return fail('APPLICATION_PACK_REVIEW_CONCURRENT_UPDATE', { retrySafe: true });
    }
  } catch (_) {
    return fail('APPLICATION_PACK_REVIEW_PERSIST_PENDING', { retrySafe: true });
  }
  return { ok: true, snapshot, snapshotSha };
}


async function persistCoreApplicationDecision({ db, data, decision, approvedSnapshot = null, now }) {
  const applicationId = data.applicationId;
  const candidateId = data.profile?.candidateId;
  const vacancyId = data.vacancyReference;
  if (!applicationId || !candidateId || !vacancyId || !Number.isSafeInteger(now)) return fail('APPLICATION_DECISION_IDENTITY_INVALID');
  if (decision === 'approve' && (!approvedSnapshot || approvedSnapshot.candidateId !== candidateId ||
      approvedSnapshot.applicationRef !== data.applicationRef || approvedSnapshot.vacancySnapshot?.id !== vacancyId ||
      approvedSnapshot.profileRevisionRequired !== true || approvedSnapshot.candidateProfile?.candidateId !== candidateId ||
      !/^[a-f0-9]{64}$/.test(approvedSnapshot.cvSha256 || '') ||
      approvedSnapshot.candidateProfile?.applicationCvDocuments?.[data.applicationRef]?.approved !== true ||
      approvedSnapshot.candidateProfile?.applicationCvDocuments?.[data.applicationRef]?.sha256 !== approvedSnapshot.cvSha256)) {
    return fail('APPROVED_SNAPSHOT_REQUIRED');
  }
  const snapshotJson = decision === 'approve' ? JSON.stringify(approvedSnapshot) : null;
  const snapshotHash = snapshotJson ? await sha256Hex(snapshotJson) : null;
  const eventId = 'application_event_' + crypto.randomUUID();
  const eventType = decision === 'approve' ? 'APPROVED_BY_CANDIDATE' : 'DECLINED_BY_CANDIDATE';
  const eventDetail = decision === 'approve'
    ? 'Candidate explicitly approved this individual application in WhatsApp.'
    : 'Candidate declined this individual application.';
  try {
    const transition = db.prepare(decision === 'approve' ? `
      UPDATE employment_applications
      SET status='QUEUED', approval_status='APPROVED', approved_snapshot_json=?,
          approved_snapshot_hash=?, approved_at=?, updated_at=?
      WHERE application_id=? AND candidate_id=? AND vacancy_id=?
        AND status='AWAITING_APPROVAL' AND approval_status='PENDING'
        AND EXISTS (SELECT 1 FROM employment_candidates c
          WHERE c.candidate_id=employment_applications.candidate_id
            AND c.application_mandate=1 AND c.consent_revoked_at IS NULL
            AND c.updated_at=?)
        AND EXISTS (SELECT 1 FROM employment_vacancies v
          WHERE v.vacancy_id=employment_applications.vacancy_id
            AND v.status='ACTIVE' AND v.source_verified=1
            AND (v.expires_at IS NULL OR v.expires_at>?)
            AND ((v.source_name NOT LIKE 'Lever public job board — %'
              AND v.source_name NOT LIKE 'Greenhouse public job board — %')
              OR v.updated_at>?))
    ` : `
      UPDATE employment_applications
      SET status='DECLINED', approval_status='DECLINED', updated_at=?
      WHERE application_id=? AND candidate_id=? AND vacancy_id=?
        AND status='AWAITING_APPROVAL' AND approval_status='PENDING'
    `).bind(...(decision === 'approve'
      ? [snapshotJson,snapshotHash,now,now,applicationId,candidateId,vacancyId,data.profile.profileUpdatedAt,now,now-48*60*60*1000]
      : [now,applicationId,candidateId,vacancyId]));
    const audit = db.prepare(`INSERT INTO employment_application_events
      (event_id,application_id,event_type,event_detail,evidence_reference,occurred_at)
      SELECT ?,application_id,?,?,?,? FROM employment_applications
      WHERE application_id=? AND candidate_id=? AND vacancy_id=?
        AND updated_at=? AND status=? AND approval_status=?`).bind(
      eventId,eventType,eventDetail,data.applicationRef,now,applicationId,candidateId,vacancyId,now,
      decision === 'approve' ? 'QUEUED' : 'DECLINED',
      decision === 'approve' ? 'APPROVED' : 'DECLINED'
    );
    const results = await db.batch([transition,audit]);
    if (!Array.isArray(results) || Number(results[0]?.meta?.changes || 0) !== 1 ||
        Number(results[1]?.meta?.changes || 0) !== 1) {
      return fail('APPLICATION_DECISION_NOT_ACCEPTED',{reason:'APPLICATION_STATE_CHANGED',retrySafe:true});
    }
  } catch (_) {
    return fail('APPLICATION_DECISION_AUDIT_PENDING',{retrySafe:true});
  }
  return {ok:true,decision,outcome:decision==='approve'?'APPLICATION_APPROVED_AND_QUEUED':'APPLICATION_DECLINED',applicationRef:data.applicationRef};
}

async function reconcileApplicationDecision({ db, resumesStore, resolveProfile, actorId, data, answer, now }) {
  const match = clean(answer, 100).match(/^(approve|decline)\s+(MR-[A-Z0-9-]+)$/i);
  if (!match || match[2].toUpperCase() !== data.applicationRef) {
    return fail('EXACT_APPLICATION_APPROVAL_REQUIRED', { applicationReference: data.applicationRef });
  }
  const decision = match[1].toLowerCase();
  let result;
  try {
    if (decision === 'approve') {
      let row;
      try {
        row = await db.prepare(`
          SELECT application_pack_json, application_pack_version, application_pack_sha256,
                 application_pack_reviewed_at, candidate_id, vacancy_id, status, approval_status
          FROM employment_applications WHERE application_id = ? LIMIT 1
        `).bind(data.applicationId).first();
      } catch (_) { return fail('APPLICATION_APPROVAL_SNAPSHOT_LOOKUP_PENDING',{retrySafe:true}); }
      if (!row || row.candidate_id !== data.profile?.candidateId || row.vacancy_id !== data.vacancyReference ||
          row.status !== 'AWAITING_APPROVAL' || row.approval_status !== 'PENDING' ||
          !row.application_pack_reviewed_at || !row.application_pack_json || !row.application_pack_sha256) {
        return fail('APPLICATION_APPROVAL_REVIEW_EVIDENCE_REQUIRED');
      }
      if (await sha256Hex(row.application_pack_json) !== row.application_pack_sha256) {
        return fail('APPLICATION_APPROVAL_SNAPSHOT_INTEGRITY_FAILED');
      }
      let snapshot;
      try { snapshot = JSON.parse(row.application_pack_json); } catch (_) { snapshot = null; }
      const cvApproval = snapshot?.cvApproval;
      const cvArtifact = (snapshot?.generatedArtifacts || []).find(item =>
        item?.objectKey === cvApproval?.objectKey && String(item.classification || '').toUpperCase() === 'CV'
      );
      if (!snapshot || snapshot.candidateId !== row.candidate_id || snapshot.vacancyId !== row.vacancy_id ||
          snapshot.packVersion !== row.application_pack_version || snapshot.reviewedAt !== row.application_pack_reviewed_at ||
          cvApproval?.approved !== true || cvApproval.applicationRef !== data.applicationRef ||
          !cvArtifact || cvArtifact.sha256 !== cvApproval.sha256 ||
          snapshot.profileSnapshot?.applicationCvDocuments?.[data.applicationRef]?.sha256 !== cvApproval.sha256 ||
          snapshot.profileSnapshot?.applicationCvDocuments?.[data.applicationRef]?.objectKey !== cvApproval.objectKey) {
        return fail('APPLICATION_APPROVAL_CV_BINDING_INVALID');
      }
      let latestProfile;
      try { latestProfile = await resolveProfile(actorId); } catch (_) {
        return fail('APPLICATION_APPROVAL_PROFILE_LOOKUP_PENDING',{retrySafe:true});
      }
      if (!latestProfile || latestProfile.candidateId !== snapshot.candidateId ||
          latestProfile.identityId !== snapshot.profileSnapshot?.identityId ||
          !Number.isSafeInteger(snapshot.profileSnapshot?.profileUpdatedAt) ||
          latestProfile.profileUpdatedAt !== snapshot.profileSnapshot.profileUpdatedAt) {
        return fail('APPLICATION_APPROVAL_PROFILE_SUPERSEDED');
      }
      const verifiedFile = await verifyStoredApplicationCvArtifact(resumesStore,cvArtifact);
      if (!verifiedFile.ok) return verifiedFile;
      const candidateProfile = {
        ...snapshot.profileSnapshot,
        applicationCvDocuments: {
          ...(snapshot.profileSnapshot.applicationCvDocuments || {}),
          [data.applicationRef]: {
            ...snapshot.profileSnapshot.applicationCvDocuments[data.applicationRef],
            approved:true,approvedAt:cvApproval.approvedAt,objectKey:cvApproval.objectKey,
            sha256:cvApproval.sha256,version:snapshot.packVersion
          }
        }
      };
      const approvedSnapshot = {
        candidateId:snapshot.candidateId,applicationRef:data.applicationRef,packVersion:snapshot.packVersion,
        profileRevisionRequired:true,candidateProfile,
        vacancySnapshot:{
          id:data.vacancyReference,title:data.vacancy?.title || '',company:data.vacancy?.company_name || '',
          location:data.vacancy?.location || '',applicationUrl:data.vacancy?.application_url || null,
          source:data.vacancy?.source_name || null,sourceReference:data.vacancy?.source_reference || null
        },
        vacancyRawJson:data.vacancy?.raw_json || '{}',cvObjectKey:cvApproval.objectKey,cvSha256:cvApproval.sha256,
        coverLetter:snapshot.pack?.coverLetter || '',screeningAnswers:snapshot.pack?.screeningAnswers || [],approvedAt:now
      };
      result = await persistCoreApplicationDecision({db,data,decision:'approve',approvedSnapshot,now});
    } else {
      result = await persistCoreApplicationDecision({db,data,decision:'decline',now});
    }
  } catch (_) {
    return fail('APPLICATION_DECISION_PENDING', { retrySafe: true });
  }
  if (!result?.success) {
    if (['APPROVAL_AUDIT_PENDING', 'APPLICATION_APPROVAL_TRANSACTION_FAILED', 'DECLINE_AUDIT_PENDING', 'APPLICATION_DECLINE_TRANSACTION_FAILED'].includes(result?.status)) {
      return fail('APPLICATION_DECISION_AUDIT_PENDING', { retrySafe: true });
    }
    return fail('APPLICATION_DECISION_NOT_ACCEPTED', {
      reason: result?.status || 'UNKNOWN',
      retrySafe: result?.status === 'DECLARED_GAP'
    });
  }
  return {
    ok: true,
    decision,
    outcome: decision === 'approve' ? 'APPLICATION_APPROVED_AND_QUEUED' : 'APPLICATION_DECLINED',
    applicationRef: data.applicationRef
  };
}

async function finalizeApplicationTask(taskStore, actorId, taskId, data, now) {
  const found = await getTask(taskStore, actorId, taskId);
  if (!found.ok) return fail('APPLICATION_TASK_STATE_SYNC_PENDING', { reason: found.code, retrySafe: true });
  const declined = data.stage === 'DECLINED';
  const targetStatus = declined ? 'CANCELLED' : 'PREPARED';
  if (found.task.status === targetStatus) return { ok: true, task: found.task, replay: true };
  if (found.task.status !== 'WAITING_FOR_USER_INPUT') {
    return fail('APPLICATION_TASK_FINALIZATION_CONFLICT', { status: found.task.status });
  }
  const updated = await transitionTask(taskStore, {
    actorId, taskId, expectedVersion: found.task.version,
    nextStatus: targetStatus,
    patch: {
      pendingQuestion: null,
      preparedActionRef: {
        kind: declined ? 'APPLICATION_DECLINED' : 'APPLICATION_APPROVED_FOR_SUBMISSION',
        applicationRef: data.applicationRef,
        applicationId: data.applicationId,
        submissionStatus: declined ? 'NOT_SUBMITTED' : 'QUEUED',
        approvedAt: declined ? null : data.approvedAt
      }
    }
  }, now);
  return updated.ok ? { ok: true, task: updated.task } :
    fail('APPLICATION_TASK_STATE_SYNC_PENDING', { reason: updated.code, retrySafe: true });
}

async function setTaskWaiting(taskStore, actorId, taskId, pendingQuestion, now) {
  const found = await getTask(taskStore, actorId, taskId);
  if (!found.ok) return found;
  if (found.task.status === 'WAITING_FOR_USER_INPUT' &&
      JSON.stringify(found.task.pendingQuestion) === JSON.stringify(pendingQuestion)) {
    return { ok: true, task: found.task, replay: true };
  }
  if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) {
    return fail('APPLICATION_TASK_NOT_WAITING');
  }
  return transitionTask(taskStore, {
    actorId, taskId, expectedVersion: found.task.version,
    nextStatus: 'WAITING_FOR_USER_INPUT',
    patch: { pendingQuestion }
  }, now);
}

async function finalizeCorrectionTask(taskStore, actorId, taskId, journey, now) {
  const found = await getTask(taskStore, actorId, taskId);
  if (!found.ok) return fail('APPLICATION_CORRECTION_TASK_SYNC_PENDING', { retrySafe: true });
  if (found.task.status === 'PREPARED') return { ok: true, task: found.task, replay: true };
  if (found.task.status !== 'WAITING_FOR_USER_INPUT') {
    return fail('APPLICATION_CORRECTION_TASK_STATE_CONFLICT', { status: found.task.status });
  }
  const updated = await transitionTask(taskStore, {
    actorId, taskId, expectedVersion: found.task.version,
    nextStatus: 'PREPARED',
    patch: { pendingQuestion: null, preparedActionRef: {
      kind: 'APPLICATION_ANSWER_CORRECTED',
      vacancyReference: journey.data.vacancyReference,
      applicationReference: journey.data.applicationReference || null,
      submissionStatus: 'NOT_SUBMITTED'
    } }
  }, now);
  return updated.ok ? { ok: true, task: updated.task } :
    fail('APPLICATION_CORRECTION_TASK_SYNC_PENDING', { reason: updated.code, retrySafe: true });
}

async function syncWaitingTaskQuestion(taskStore, actorId, taskId, journey, now) {
  const found = await getTask(taskStore, actorId, taskId);
  if (!found.ok) return fail('APPLICATION_TASK_STATE_SYNC_PENDING', { reason: found.code, retrySafe: true });
  if (journey.status !== 'ACTIVE' || found.task.status !== 'WAITING_FOR_USER_INPUT') {
    return fail('APPLICATION_TASK_STATE_SYNC_CONFLICT', {
      journeyStatus: journey.status, taskStatus: found.task.status
    });
  }
  if (JSON.stringify(found.task.pendingQuestion) === JSON.stringify(journey.currentQuestion)) {
    return { ok: true, task: found.task };
  }
  const updated = await transitionTask(taskStore, {
    actorId, taskId, expectedVersion: found.task.version,
    nextStatus: 'WAITING_FOR_USER_INPUT',
    patch: { pendingQuestion: journey.currentQuestion }
  }, now);
  return updated.ok ? { ok: true, task: updated.task } :
    fail('APPLICATION_TASK_STATE_SYNC_PENDING', { reason: updated.code, retrySafe: true });
}

export function resolveApplicationPackAnswerSchema(journey) {
  if (!journey || journey.capability !== 'employment.candidate' ||
      ![ADAPTER, CORRECTION_ADAPTER].includes(journey.data?.adapter)) return null;
  if (journey.data.adapter === ADAPTER && !isRecord(journey.data.pack)) return null;
  const question = journey.currentQuestion;
  const contract = question?.answerContract;
  return Object.freeze({
    contract,
    validate(value) {
      if (typeof value !== 'string') return false;
      const answer = value.trim();
      if (!answer || answer.length > 2000) return false;
      if (contract?.type === 'choice') {
        return Array.isArray(contract.values) && contract.values.includes(answer.toLowerCase());
      }
      return contract?.type === 'free_text' && answer.length <= (Number(contract.maxLength) || 2000);
    }
  });
}

export function createApplicationPackJourneyAdapter({ db, journeyStore, taskStore, resolveCandidateProfile, resumesStore, deliverApplicationPack } = {}) {
  if (!db?.prepare || !journeyStore || !taskStore) {
    throw new TypeError('D1, journey store and task store are required');
  }
  const resolveProfile = typeof resolveCandidateProfile === 'function'
    ? resolveCandidateProfile
    : createWhatsAppCandidateProfileResolver({ db });

  return Object.freeze({
    async start({ actorId, task, now = Date.now() } = {}) {
      if (task?.intent === 'APPLICATION_ANSWER_CORRECTION') {
        const vacancyReference = taskEntity(task, 'vacancy_reference') || taskEntity(task, 'application_reference');
        if (!task || task.actorId !== actorId || task.capabilityId !== 'employment.candidate' || !vacancyReference) {
          return fail('APPLICATION_CORRECTION_REFERENCE_REQUIRED');
        }
        const records = await journeyStore.listByActor(actorId);
        const targets = records.filter((item) =>
          item.data?.adapter === ADAPTER &&
          (item.data?.vacancyReference === vacancyReference || item.data?.applicationRef === vacancyReference) &&
          item.status === 'PARKED' &&
          task.interruptedJourneyId === item.journeyId
        );
        if (targets.length !== 1) return fail(
          targets.length ? 'APPLICATION_CORRECTION_TARGET_AMBIGUOUS' : 'APPLICATION_CORRECTION_TARGET_NOT_OWNED',
          { retrySafe: false }
        );
        const targetJourney = targets[0];
        if (targetJourney.interruptedByTaskId !== task.taskId) {
          const interruptOwner = await getTask(taskStore, actorId, targetJourney.interruptedByTaskId);
          const sameInboundBatch = interruptOwner.ok &&
            Boolean(task.inboundEventId) &&
            task.inboundEventId === interruptOwner.task.inboundEventId &&
            task.interruptedJourneyId === targetJourney.journeyId &&
            interruptOwner.task.interruptedJourneyId === targetJourney.journeyId;
          if (!sameInboundBatch) return fail('APPLICATION_CORRECTION_TARGET_NOT_OWNED');
        }
        const questionTarget = taskEntity(task, 'question_number') || taskEntity(task, 'question_target');
        const resolved = questionTarget
          ? resolveApplicationPackQuestion(targetJourney.data.pack, questionTarget)
          : null;
        if (resolved && !resolved.success) return fail(resolved.reason, { choices: resolved.choices || [] });
        const selected = resolved?.success ? resolved : null;
        const correctionQuestion = selected
          ? {
              questionId: 'application-correction:answer',
              text: 'Please send the replacement answer for employer question ' + selected.questionNumber + ': ' + selected.question,
              answerContract: { type: 'free_text', maxLength: 2000 }
            }
          : {
              questionId: 'application-correction:target',
              text: 'Which employer screening question number do you want to correct? Reply with its number.',
              answerContract: { type: 'free_text', maxLength: 12 }
            };
        const correctionJourneyId = 'application-correction-' + task.taskId;
        const created = await createJourney(journeyStore, {
          actorId,
          journeyId: correctionJourneyId,
          taskId: task.taskId,
          capability: 'employment.candidate',
          currentQuestion: correctionQuestion,
          data: {
            adapter: CORRECTION_ADAPTER,
            stage: selected ? 'REPLACEMENT' : 'SELECT_QUESTION',
            targetJourneyId: targetJourney.journeyId,
            targetJourneyVersion: targetJourney.version,
            vacancyReference: targetJourney.data.vacancyReference,
            applicationReference: targetJourney.data.applicationRef || null,
            questionNumber: selected?.questionNumber || null,
            questionText: selected?.question || null
          }
        }, now);
        if (!created.ok) {
          const raced = await getJourney(journeyStore, actorId, correctionJourneyId);
          if (!raced.ok || raced.journey.taskId !== task.taskId ||
              raced.journey.data?.adapter !== CORRECTION_ADAPTER) {
            return fail('APPLICATION_CORRECTION_CREATE_PENDING', { retrySafe: true });
          }
          const linked = await setTaskWaiting(taskStore, actorId, task.taskId, raced.journey.currentQuestion, now);
          return linked.ok ? { ok: true, outcome: 'APPLICATION_CORRECTION_RESUMED', journey: raced.journey, task: linked.task, replay: true } : linked;
        }
        const linked = await setTaskWaiting(taskStore, actorId, task.taskId, created.journey.currentQuestion, now);
        if (!linked.ok) return fail('APPLICATION_CORRECTION_TASK_LINK_PENDING', { reason: linked.code, retrySafe: true });
        return {
          ok: true,
          outcome: selected ? 'APPLICATION_CORRECTION_ANSWER_REQUESTED' : 'APPLICATION_CORRECTION_QUESTION_SELECTION_REQUIRED',
          journey: created.journey,
          task: linked.task,
          choices: targetJourney.data.pack.screeningAnswers.map((item, index) => ({
            questionNumber: index + 1, question: item.question
          }))
        };
      }
      const vacancyReference = taskEntity(task, 'vacancy_reference');
      if (!task || task.actorId !== actorId || task.intent !== 'JOB_SEEKING' ||
          task.capabilityId !== 'employment.candidate' || !vacancyReference) {
        return fail('EXACT_VERIFIED_VACANCY_REFERENCE_REQUIRED');
      }
      const existingTask = await getTask(taskStore, actorId, task.taskId);
      if (!existingTask.ok) return existingTask;
      const journeyId = 'application-pack-' + task.taskId;
      const existing = await getJourney(journeyStore, actorId, journeyId);
      if (existing.ok) {
        if (existing.journey.taskId !== task.taskId ||
            existing.journey.data?.adapter !== ADAPTER) {
          return fail('APPLICATION_JOURNEY_OWNER_CONFLICT');
        }
        const linked = await setTaskWaiting(taskStore, actorId, task.taskId,
          existing.journey.currentQuestion, now);
        return linked.ok ? { ok: true, outcome: 'APPLICATION_PACK_JOURNEY_RESUMED',
          journey: existing.journey, task: linked.task, replay: true } : linked;
      }
      if (existing.code !== 'JOURNEY_NOT_FOUND') return fail('APPLICATION_JOURNEY_LOOKUP_PENDING', { retrySafe: true });

      let profile;
      try { profile = await resolveProfile(actorId); } catch (_) {
        return fail('CANDIDATE_PROFILE_LOOKUP_FAILED', { retrySafe: true });
      }
      if (!profile) return fail('CANDIDATE_PROFILE_NOT_FOUND');
      const vacancyResult = await lookupVacancy(db, vacancyReference, now);
      if (!vacancyResult.ok) return vacancyResult;
      const vacancy = vacancyResult.vacancy;
      const identity = await applicationIdentity(actorId, task.taskId);
      const applicationProfile = profileWithGeneratedDocuments(profile, identity);
      const pack = buildApplicationPack(applicationProfile, vacancy, {
        candidateId: clean(profile.candidateId, 128),
        vacancyId: clean(vacancy.vacancy_id, 160),
        version: '1'
      });
      if (!pack.readyForCandidateReview) {
        return fail('APPLICATION_PACK_PROFILE_INCOMPLETE', {
          missing: pack.missingCandidateInput,
          retrySafe: false
        });
      }
      const next = questionFor(pack, 'SCREENING');
      const created = await createJourney(journeyStore, {
        actorId,
        journeyId,
        taskId: task.taskId,
        capability: 'employment.candidate',
        currentQuestion: next.question,
        data: {
          adapter: ADAPTER,
          stage: next.stage,
          screeningQuestionNumber: next.index,
          vacancyReference: clean(vacancy.vacancy_id, 160),
          profile: applicationProfile,
          applicationIdentity: identity,
          vacancy,
          pack,
          reviewedAt: null,
          submissionStatus: 'NOT_SUBMITTED'
        }
      }, now);
      if (!created.ok) {
        const raced = await getJourney(journeyStore, actorId, journeyId);
        if (!raced.ok || raced.journey.taskId !== task.taskId || raced.journey.data?.adapter !== ADAPTER) {
          return fail('APPLICATION_JOURNEY_CREATE_PENDING', { reason: created.code, retrySafe: true });
        }
        const linked = await setTaskWaiting(taskStore, actorId, task.taskId, raced.journey.currentQuestion, now);
        return linked.ok ? { ok: true, outcome: 'APPLICATION_PACK_JOURNEY_RESUMED',
          journey: raced.journey, task: linked.task, replay: true } : linked;
      }
      const linked = await setTaskWaiting(taskStore, actorId, task.taskId, created.journey.currentQuestion, now);
      if (!linked.ok) return fail('APPLICATION_JOURNEY_TASK_LINK_PENDING', {
        journeyId, reason: linked.code, retrySafe: true
      });
      return {
        ok: true,
        outcome: next.stage === 'SCREENING' ? 'APPLICATION_PACK_SCREENING_STARTED' : 'APPLICATION_PACK_READY_FOR_REVIEW',
        journey: created.journey,
        task: linked.task,
        pack,
        submitted: false,
        employerContacted: false
      };
    },

    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      if (!actorId || !journeyId) return fail('APPLICATION_RECONCILIATION_IDENTITY_REQUIRED');
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (journey.capability !== 'employment.candidate' ||
          ![ADAPTER, CORRECTION_ADAPTER].includes(journey.data?.adapter)) {
        return fail('APPLICATION_RECONCILIATION_JOURNEY_NOT_OWNED');
      }
      if (journey.data.adapter === CORRECTION_ADAPTER) {
        if (journey.data.stage === 'CORRECTION_COMPLETED' || journey.status === 'COMPLETED') {
          const finalized = await finalizeCorrectionTask(taskStore, actorId, journey.taskId, journey, now);
          return finalized.ok
            ? { ok: true, outcome: 'APPLICATION_CORRECTION_TASK_RECONCILED', task: finalized.task, replay: true }
            : finalized;
        }
        if (journey.status !== 'ACTIVE') return fail('APPLICATION_CORRECTION_RECONCILIATION_STATE_UNSUPPORTED');
        const waiting = await setTaskWaiting(taskStore, actorId, journey.taskId, journey.currentQuestion, now);
        return waiting.ok
          ? { ok: true, outcome: 'APPLICATION_CORRECTION_TASK_RECONCILED', task: waiting.task, replay: true }
          : fail('APPLICATION_CORRECTION_TASK_SYNC_PENDING', { reason: waiting.code, retrySafe: true });
      }
      if (['APPROVED_QUEUED', 'DECLINED'].includes(journey.data.stage)) {
        const finalized = await finalizeApplicationTask(taskStore, actorId, journey.taskId, journey.data, now);
        return finalized.ok
          ? { ok: true, outcome: 'APPLICATION_TASK_FINALIZED_FROM_JOURNEY', task: finalized.task, replay: true }
          : finalized;
      }
      if (journey.data.stage === 'PREPARED_NOT_SUBMITTED') {
        const task = await getTask(taskStore, actorId, journey.taskId);
        if (!task.ok) return fail('APPLICATION_TASK_STATE_SYNC_PENDING', { reason: task.code, retrySafe: true });
        if (task.task.status === 'PREPARED') {
          return { ok: true, outcome: 'APPLICATION_TASK_ALREADY_PREPARED', task: task.task, replay: true };
        }
        if (task.task.status !== 'WAITING_FOR_USER_INPUT') {
          return fail('APPLICATION_TASK_FINALIZATION_CONFLICT', { retrySafe: false });
        }
        const prepared = await transitionTask(taskStore, {
          actorId, taskId: journey.taskId, expectedVersion: task.task.version,
          nextStatus: 'PREPARED',
          patch: { pendingQuestion: null, preparedActionRef: {
            kind: 'APPLICATION_PACK_PREPARED', vacancyReference: journey.data.vacancyReference,
            submissionStatus: 'NOT_SUBMITTED', reviewedAt: journey.data.reviewedAt
          } }
        }, now);
        return prepared.ok
          ? { ok: true, outcome: 'APPLICATION_TASK_PREPARED_RECONCILED', task: prepared.task }
          : fail('APPLICATION_TASK_STATE_SYNC_PENDING', { reason: prepared.code, retrySafe: true });
      }
      if (journey.status !== 'ACTIVE') return fail('APPLICATION_RECONCILIATION_STATE_UNSUPPORTED');
      const waiting = await setTaskWaiting(taskStore, actorId, journey.taskId, journey.currentQuestion, now);
      return waiting.ok
        ? { ok: true, outcome: 'APPLICATION_TASK_QUESTION_RECONCILED', task: waiting.task, replay: true }
        : fail('APPLICATION_TASK_STATE_SYNC_PENDING', { reason: waiting.code, retrySafe: true });
    },

    async advance({ actorId, journey, answer, inboundEventId = null, now = Date.now() } = {}) {
      if (journey?.data?.adapter === ADAPTER &&
          ['APPROVED_QUEUED', 'DECLINED'].includes(journey.data.stage)) {
        const finalized = await finalizeApplicationTask(taskStore, actorId, journey.taskId, journey.data, now);
        if (!finalized.ok) return finalized;
        return {
          ok: true, replay: true,
          outcome: journey.data.stage === 'DECLINED' ? 'APPLICATION_DECLINED' : 'APPLICATION_APPROVED_AND_QUEUED',
          journey, task: finalized.task, submitted: false,
          queued: journey.data.stage === 'APPROVED_QUEUED'
        };
      }
      if (journey?.data?.adapter === CORRECTION_ADAPTER) {
        const data = structuredClone(journey.data);
        if (data.stage === 'CORRECTION_COMPLETED') {
          const finalized = await finalizeCorrectionTask(taskStore, actorId, journey.taskId, journey, now);
          return finalized.ok ? { ok: true, replay: true,
            outcome: 'APPLICATION_ANSWER_CORRECTION_ALREADY_SAVED', journey, task: finalized.task } : finalized;
        }
        if (inboundEventId && Array.isArray(journey.confirmedAnswers) &&
            journey.confirmedAnswers.some((item) => item?.inboundEventId === inboundEventId)) {
          const latest = await getJourney(journeyStore, actorId, journey.journeyId);
          if (!latest.ok) return fail('APPLICATION_CORRECTION_REPLAY_LOOKUP_PENDING', { retrySafe: true });
          if (latest.journey.data?.stage === 'CORRECTION_COMPLETED') {
            const finalized = await finalizeCorrectionTask(taskStore, actorId, journey.taskId, latest.journey, now);
            return finalized.ok ? { ok: true, replay: true,
              outcome: 'APPLICATION_ANSWER_CORRECTION_ALREADY_SAVED', journey: latest.journey, task: finalized.task } : finalized;
          }
          const synced = await syncWaitingTaskQuestion(taskStore, actorId, journey.taskId, latest.journey, now);
          return synced.ok ? { ok: true, replay: true,
            outcome: 'APPLICATION_CORRECTION_STEP_ALREADY_RECORDED', journey: latest.journey, task: synced.task } : synced;
        }
        let targetJourney = await getJourney(journeyStore, actorId, data.targetJourneyId);
        if (!targetJourney.ok || targetJourney.journey.status !== 'PARKED' ||
            targetJourney.journey.interruptedByTaskId !== journey.taskId ||
            targetJourney.journey.data?.adapter !== ADAPTER ||
            targetJourney.journey.data?.vacancyReference !== data.vacancyReference) {
          return fail('APPLICATION_CORRECTION_TARGET_STATE_CHANGED');
        }
        let nextQuestion = null;
        let outcome;
        if (data.stage === 'SELECT_QUESTION') {
          const resolved = resolveApplicationPackQuestion(targetJourney.journey.data.pack, answer);
          if (!resolved.success) return fail(resolved.reason, { choices: resolved.choices || [] });
          data.stage = 'REPLACEMENT';
          data.questionNumber = resolved.questionNumber;
          data.questionText = resolved.question;
          nextQuestion = {
            questionId: 'application-correction:answer',
            text: 'Please send the replacement answer for employer question ' + resolved.questionNumber + ': ' + resolved.question,
            answerContract: { type: 'free_text', maxLength: 2000 }
          };
          outcome = 'APPLICATION_CORRECTION_TARGET_SELECTED';
        } else if (data.stage === 'REPLACEMENT') {
          const correctionEventId = inboundEventId || ('task:' + journey.taskId);
          const targetData = structuredClone(targetJourney.journey.data);
          const alreadyApplied = (targetData.appliedCorrectionEvents || []).includes(correctionEventId);
          if (!alreadyApplied && targetJourney.journey.version !== data.targetJourneyVersion) {
            return fail('APPLICATION_CORRECTION_TARGET_VERSION_CONFLICT');
          }
          let refreshedQuestion = targetJourney.journey.currentQuestion;
          if (!alreadyApplied) {
            const corrected = correctApplicationPackAnswer(
              targetData.pack, data.questionNumber, answer
            );
            if (!corrected.success) return fail('APPLICATION_CORRECTION_ANSWER_REJECTED', { reason: corrected.reason });
            targetData.pack = corrected.pack;
            targetData.reviewedAt = null;
            if (['REVIEWED_NOT_SUBMITTED', 'AWAITING_APPLICATION_APPROVAL'].includes(targetData.stage)) {
              targetData.stage = 'CANDIDATE_REVIEW';
              refreshedQuestion = questionFor(targetData.pack, 'CANDIDATE_REVIEW').question;
            }
            targetData.appliedCorrectionEvents = [
              ...(targetData.appliedCorrectionEvents || []), correctionEventId
            ].slice(-100);
            const updatedTarget = await updateJourneyData(journeyStore, {
              actorId,
              journeyId: targetJourney.journey.journeyId,
              expectedVersion: targetJourney.journey.version,
              data: targetData,
              ...(refreshedQuestion !== targetJourney.journey.currentQuestion
                ? { currentQuestion: refreshedQuestion } : {})
            }, now);
            if (!updatedTarget.ok) return fail('APPLICATION_CORRECTION_TARGET_UPDATE_PENDING', {
              reason: updatedTarget.code, retrySafe: true
            });
          }
          const latestTarget = await getJourney(journeyStore, actorId, data.targetJourneyId);
          if (!latestTarget.ok) return fail('APPLICATION_CORRECTION_TARGET_LOOKUP_PENDING', { retrySafe: true });
          const originalTask = await getTask(taskStore, actorId, latestTarget.journey.taskId);
          if (!originalTask.ok) return fail('APPLICATION_CORRECTION_ORIGINAL_TASK_LOOKUP_PENDING', { retrySafe: true });
          if (originalTask.task.status === 'WAITING_FOR_USER_INPUT' &&
              originalTask.task.pendingQuestion?.questionId !== latestTarget.journey.currentQuestion?.questionId) {
            const synced = await transitionTask(taskStore, {
              actorId, taskId: originalTask.task.taskId,
              expectedVersion: originalTask.task.version,
              nextStatus: 'WAITING_FOR_USER_INPUT',
              patch: { pendingQuestion: latestTarget.journey.currentQuestion }
            }, now);
            if (!synced.ok) return fail('APPLICATION_CORRECTION_ORIGINAL_TASK_SYNC_PENDING', {
              reason: synced.code, retrySafe: true
            });
          }
          data.stage = 'CORRECTION_COMPLETED';
          outcome = 'APPLICATION_ANSWER_CORRECTION_SAVED';
        } else {
          return fail('APPLICATION_CORRECTION_STAGE_INVALID');
        }
        const advanced = await advanceJourney(journeyStore, {
          actorId,
          journeyId: journey.journeyId,
          expectedVersion: journey.version,
          questionId: journey.currentQuestion.questionId,
          answer,
          inboundEventId,
          validateAnswer: (value, contract) => typeof value === 'string' &&
            value.trim().length > 0 && value.length <= (Number(contract?.maxLength) || 2000),
          nextQuestion,
          nextData: data
        }, now);
        if (!advanced.ok) return advanced;
        if (advanced.replay) {
          const latest = await getJourney(journeyStore, actorId, journey.journeyId);
          if (!latest.ok) return fail('APPLICATION_CORRECTION_REPLAY_LOOKUP_PENDING', { retrySafe: true });
          if (latest.journey.data?.stage === 'CORRECTION_COMPLETED') {
            const finalized = await finalizeCorrectionTask(taskStore, actorId, journey.taskId, latest.journey, now);
            return finalized.ok ? { ok: true, replay: true,
              outcome: 'APPLICATION_ANSWER_CORRECTION_ALREADY_SAVED', journey: latest.journey, task: finalized.task } : finalized;
          }
          const synced = await syncWaitingTaskQuestion(taskStore, actorId, journey.taskId, latest.journey, now);
          return synced.ok ? { ok: true, replay: true,
            outcome: 'APPLICATION_CORRECTION_STEP_ALREADY_RECORDED', journey: latest.journey, task: synced.task } : synced;
        }
        if (data.stage === 'CORRECTION_COMPLETED') {
          const correctionTask = await getTask(taskStore, actorId, journey.taskId);
          if (!correctionTask.ok) return fail('APPLICATION_CORRECTION_TASK_SYNC_PENDING', { retrySafe: true });
          const prepared = await transitionTask(taskStore, {
            actorId, taskId: journey.taskId, expectedVersion: correctionTask.task.version,
            nextStatus: 'PREPARED',
            patch: { pendingQuestion: null, preparedActionRef: {
              kind: 'APPLICATION_ANSWER_CORRECTED',
              vacancyReference: data.vacancyReference,
              submissionStatus: 'NOT_SUBMITTED'
            } }
          }, now);
          if (!prepared.ok) return fail('APPLICATION_CORRECTION_TASK_SYNC_PENDING', { reason: prepared.code, retrySafe: true });
          return { ok: true, outcome, journey: advanced.journey, task: prepared.task, submitted: false };
        }
        const correctionTask = await getTask(taskStore, actorId, journey.taskId);
        if (!correctionTask.ok) return fail('APPLICATION_CORRECTION_TASK_SYNC_PENDING', { retrySafe: true });
        const waiting = await transitionTask(taskStore, {
          actorId, taskId: journey.taskId, expectedVersion: correctionTask.task.version,
          nextStatus: 'WAITING_FOR_USER_INPUT',
          patch: { pendingQuestion: nextQuestion }
        }, now);
        if (!waiting.ok) return fail('APPLICATION_CORRECTION_TASK_SYNC_PENDING', { reason: waiting.code, retrySafe: true });
        return { ok: true, outcome, journey: advanced.journey, task: waiting.task };
      }
      if (inboundEventId && Array.isArray(journey?.confirmedAnswers) &&
          journey.confirmedAnswers.some((item) => item?.inboundEventId === inboundEventId)) {
        const latest = await getJourney(journeyStore, actorId, journey.journeyId);
        if (!latest.ok) return fail('APPLICATION_REPLAY_LOOKUP_PENDING', { retrySafe: true });
        if (['APPROVED_QUEUED', 'DECLINED'].includes(latest.journey.data?.stage)) {
          const finalized = await finalizeApplicationTask(taskStore, actorId, journey.taskId, latest.journey.data, now);
          return finalized.ok ? { ok: true, replay: true,
            outcome: latest.journey.data.stage === 'DECLINED' ? 'APPLICATION_DECLINED' : 'APPLICATION_APPROVED_AND_QUEUED',
            journey: latest.journey, task: finalized.task, submitted: false,
            queued: latest.journey.data.stage === 'APPROVED_QUEUED' } : finalized;
        }
        const synced = await syncWaitingTaskQuestion(taskStore, actorId, journey.taskId, latest.journey, now);
        return synced.ok ? { ok: true, replay: true,
          outcome: 'APPLICATION_ANSWER_ALREADY_RECORDED', journey: latest.journey,
          task: synced.task, submitted: false } : synced;
      }
      if (!journey || journey.capability !== 'employment.candidate' ||
          journey.data?.adapter !== ADAPTER || !isRecord(journey.data.pack)) {
        return fail('APPLICATION_JOURNEY_NOT_OWNED_BY_ADAPTER');
      }
      const data = structuredClone(journey.data);
      let pack = data.pack;
      const stage = data.stage;
      let nextQuestion;
      let outcome;
      if (stage === 'SCREENING') {
        const saved = recordApplicationPackAnswer(pack, data.screeningQuestionNumber, answer);
        if (!saved.success) return fail('APPLICATION_ANSWER_REJECTED', { reason: saved.reason });
        data.pack = saved.pack;
        const next = questionFor(data.pack, 'SCREENING');
        data.stage = next.stage;
        data.screeningQuestionNumber = next.index;
        nextQuestion = next.question;
        outcome = next.stage === 'SCREENING' ? 'APPLICATION_SCREENING_ANSWER_SAVED' : 'APPLICATION_PACK_READY_FOR_REVIEW';
      } else if (stage === 'CANDIDATE_REVIEW') {
        const choice = clean(answer, 20).toLowerCase();
        if (!['yes', 'no'].includes(choice)) return fail('APPLICATION_REVIEW_CHOICE_REQUIRED');
        if (choice === 'no') {
          nextQuestion = journey.currentQuestion;
          outcome = 'APPLICATION_REVIEW_NOT_CONFIRMED';
        } else {
          // Refresh candidate-owned facts/documents at review time. A file or
          // profile update made after pack creation must be reflected before
          // completeness is decided; only exact employer-wording answers carry forward.
          let refreshedProfile;
          try { refreshedProfile = await resolveProfile(actorId); } catch (_) {
            return fail('APPLICATION_PROFILE_REFRESH_PENDING', { retrySafe: true });
          }
          if (!refreshedProfile || refreshedProfile.candidateId !== data.profile?.candidateId ||
              refreshedProfile.identityId !== data.profile?.identityId) {
            return fail('APPLICATION_PROFILE_OWNER_CHANGED');
          }
          const refreshedApplicationProfile = profileWithGeneratedDocuments(
            refreshedProfile, data.applicationIdentity
          );
          const exactAnswers = Object.fromEntries((pack.screeningAnswers || [])
            .filter((item) => item?.question && item?.answer)
            .map((item) => [item.question, item.answer]));
          const refreshed = buildApplicationPack({
            ...refreshedApplicationProfile,
            leverAnswers: { ...(refreshedApplicationProfile.leverAnswers || {}), ...exactAnswers }
          }, data.vacancy, {
            candidateId: clean(refreshedProfile.candidateId, 128),
            vacancyId: clean(data.vacancyReference, 160),
            version: pack.packVersion || '1'
          });
          const histories = new Map((pack.screeningAnswers || []).map((item) => [item.question, item.answerHistory || []]));
          refreshed.screeningAnswers = refreshed.screeningAnswers.map((item) => ({
            ...item,
            answerHistory: histories.get(item.question) || []
          }));
          data.pack = refreshed;
          pack = refreshed;
          const missing = Array.isArray(pack.missingCandidateInput) ? pack.missingCandidateInput : [];
          if (pack.readyForSubmission !== true || missing.length) {
            return fail('APPLICATION_PACK_INCOMPLETE', { missing });
          }
          const artifacts = await persistApplicationPackArtifacts({
            resumesStore,
            profile: refreshedApplicationProfile,
            pack,
            identity: data.applicationIdentity,
            reviewedAt: null
          });
          if (!artifacts.ok) return artifacts;
          if (typeof deliverApplicationPack !== 'function') {
            return fail('APPLICATION_PACK_DELIVERY_UNAVAILABLE', { retrySafe: true });
          }
          let delivery;
          try {
            delivery = await deliverApplicationPack({
              actorId,
              idempotencyKey: 'application-pack-review:' + data.applicationIdentity.applicationId,
              applicationRef: data.applicationIdentity.applicationRef,
              vacancy: data.vacancy,
              pack,
              profileSnapshot: artifacts.profileSnapshot,
              generatedArtifacts: artifacts.snapshot.generatedArtifacts,
              resumesStore
            });
          } catch (_) {
            return fail('APPLICATION_PACK_DELIVERY_PENDING', { retrySafe: true });
          }
          if (!delivery?.success || typeof delivery.receiptId !== 'string' || !delivery.receiptId.trim()) {
            return fail('APPLICATION_PACK_DELIVERY_PENDING', {
              retrySafe: delivery?.retrySafe === true,
              reason: delivery?.status || 'DELIVERY_RECEIPT_REQUIRED'
            });
          }
          data.deliveryReceiptId = delivery.receiptId;
          data.deliveryAcceptedAt = now;
          data.profile = artifacts.profileSnapshot;
          const pending = await ensurePendingApplication({
            db,
            candidateId: refreshedProfile.candidateId,
            vacancyId: data.vacancyReference,
            identity: data.applicationIdentity,
            snapshot: artifacts.snapshot,
            now
          });
          if (!pending.ok) return pending;
          data.applicationId = pending.applicationId;
          data.applicationRef = pending.applicationRef;
          data.stage = 'AWAITING_CANDIDATE_CV_APPROVAL';
          nextQuestion = {
            questionId: 'application:cv-approval:' + pending.applicationRef,
            text: 'Your vacancy-specific CV has been delivered for ' + data.vacancy.title + ' at ' + data.vacancy.company_name + '. Inspect that exact CV. If it is accurate and you authorise this CV to be used for this application only, reply CV APPROVED ' + pending.applicationRef + '. If anything is inaccurate, do not approve it; tell mrAI what needs attention before continuing. To stop this application, reply DECLINE CV ' + pending.applicationRef + '. This does not submit the application.',
            answerContract: { type: 'free_text', maxLength: 100 }
          };
          outcome = 'APPLICATION_PACK_DELIVERED_AWAITING_CANDIDATE_CV_APPROVAL';
        }
      } else if (stage === 'AWAITING_CANDIDATE_CV_APPROVAL') {
        const declineMatch = clean(answer,100).match(/^DECLINE CV (MR-[A-Z0-9-]+)$/i);
        if (declineMatch && declineMatch[1].toUpperCase() === data.applicationRef) {
          const decision = await reconcileApplicationDecision({
            db,resumesStore,resolveProfile,actorId,data,
            answer:'DECLINE '+data.applicationRef,now
          });
          if (!decision.ok) return decision;
          data.stage = 'DECLINED';
          nextQuestion = null;
          outcome = 'APPLICATION_DECLINED';
        } else {
          const match = clean(answer,100).match(/^CV APPROVED (MR-[A-Z0-9-]+)$/i);
          if (!match || match[1].toUpperCase() !== data.applicationRef) {
            return fail('EXACT_APPLICATION_CV_APPROVAL_REQUIRED',{applicationReference:data.applicationRef});
          }
          let latestProfile;
          try { latestProfile = await resolveProfile(actorId); } catch (_) {
            return fail('APPLICATION_CV_APPROVAL_PROFILE_LOOKUP_PENDING',{retrySafe:true});
          }
          if (!latestProfile || latestProfile.candidateId !== data.profile?.candidateId ||
              latestProfile.identityId !== data.profile?.identityId ||
              !Number.isSafeInteger(data.profile?.profileUpdatedAt) ||
              latestProfile.profileUpdatedAt !== data.profile.profileUpdatedAt) {
            return fail('APPLICATION_CV_APPROVAL_PROFILE_SUPERSEDED');
          }
          const approved = await approveApplicationPackCv({
            db,resumesStore,applicationId:data.applicationId,candidateId:data.profile?.candidateId,
            vacancyId:data.vacancyReference,applicationRef:data.applicationRef,
            cvObjectKey:data.applicationIdentity?.cvObjectKey,approvedAt:now
          });
          if (!approved.ok) return approved;
          data.cvApprovedAt = approved.approvedAt;
          data.cvApprovedSha256 = approved.cvSha256;
          data.cvObjectKey = approved.cvObjectKey;
          data.stage = 'AWAITING_CANDIDATE_PACK_REVIEW';
          nextQuestion = {
            questionId: 'application:pack-review:' + data.applicationRef,
            text: 'Your exact tailored CV is approved for this application only. Now inspect the cover letter and every employer answer in the application pack. If all are accurate, reply PACK REVIEWED ' + data.applicationRef + '. This does not approve or submit the application.',
            answerContract: { type: 'free_text', maxLength: 100 }
          };
          outcome = 'APPLICATION_CV_APPROVED_AWAITING_PACK_REVIEW';
        }
      } else if (stage === 'AWAITING_CANDIDATE_PACK_REVIEW') {
        const match = clean(answer, 100).match(/^PACK REVIEWED (MR-[A-Z0-9-]+)$/i);
        if (!match || match[1].toUpperCase() !== data.applicationRef) {
          return fail('APPLICATION_PACK_REVIEW_CONFIRMATION_REQUIRED', {
            applicationReference: data.applicationRef
          });
        }
        let latestProfile;
        try { latestProfile = await resolveProfile(actorId); } catch (_) {
          return fail('APPLICATION_PACK_REVIEW_PROFILE_LOOKUP_PENDING',{retrySafe:true});
        }
        if (!latestProfile || latestProfile.candidateId !== data.profile?.candidateId ||
            latestProfile.identityId !== data.profile?.identityId ||
            !Number.isSafeInteger(data.profile?.profileUpdatedAt) ||
            latestProfile.profileUpdatedAt !== data.profile.profileUpdatedAt) {
          return fail('APPLICATION_PACK_REVIEW_PROFILE_SUPERSEDED');
        }
        const reviewed = await markApplicationPackReviewed({
          db, applicationId: data.applicationId, candidateId: data.profile?.candidateId,
          vacancyId: data.vacancyReference, reviewedAt: now
        });
        if (!reviewed.ok) return reviewed;
        data.reviewedAt = now;
        data.stage = 'AWAITING_APPLICATION_APPROVAL';
        nextQuestion = {
          questionId: 'application:approval:' + data.applicationRef,
          text: 'You confirmed that you reviewed the application pack. To authorise only this application, reply APPROVE ' +
            data.applicationRef + '. To decline only this application, reply DECLINE ' +
            data.applicationRef + '. A plain YES is not approval. Nothing is submitted until the exact approval is confirmed.',
          answerContract: { type: 'free_text', maxLength: 100 }
        };
        outcome = 'APPLICATION_PACK_REVIEW_CONFIRMED_AWAITING_EXPLICIT_APPROVAL';
      } else if (stage === 'AWAITING_APPLICATION_APPROVAL') {
        const decision = await reconcileApplicationDecision({
          db,resumesStore,resolveProfile,actorId, data, answer, now
        });
        if (!decision.ok) return decision;
        data.stage = decision.decision === 'approve' ? 'APPROVED_QUEUED' : 'DECLINED';
        data.approvedAt = decision.decision === 'approve' ? now : null;
        nextQuestion = null;
        outcome = decision.outcome;
      } else if (stage === 'REVIEWED_NOT_SUBMITTED') {
        // Backward compatibility for an older isolated Core 2.0 draft journey.
        if (clean(answer, 30).toLowerCase() !== 'understood') return fail('APPLICATION_REVIEW_ACKNOWLEDGEMENT_REQUIRED');
        nextQuestion = null;
        data.stage = 'PREPARED_NOT_SUBMITTED';
        outcome = 'APPLICATION_PACK_PREPARED_NOT_SUBMITTED';
      } else {
        return fail('APPLICATION_JOURNEY_STAGE_INVALID');
      }

      const advanced = await advanceJourney(journeyStore, {
        actorId,
        journeyId: journey.journeyId,
        expectedVersion: journey.version,
        questionId: journey.currentQuestion.questionId,
        answer,
        inboundEventId,
        validateAnswer: (value, contract) => {
          if (typeof value !== 'string' || !value.trim() || value.length > 2000) return false;
          if (contract?.type === 'choice') return contract.values.includes(value.trim().toLowerCase());
          return contract?.type === 'free_text';
        },
        nextQuestion,
        nextData: data
      }, now);
      if (!advanced.ok) return advanced;
      if (advanced.replay) {
        const latest = await getJourney(journeyStore, actorId, journey.journeyId);
        if (!latest.ok) return fail('APPLICATION_REPLAY_LOOKUP_PENDING', { retrySafe: true });
        if (['APPROVED_QUEUED', 'DECLINED'].includes(latest.journey.data?.stage)) {
          const finalized = await finalizeApplicationTask(taskStore, actorId, journey.taskId, latest.journey.data, now);
          if (!finalized.ok) return finalized;
          return { ok: true, replay: true, outcome: latest.journey.data.stage === 'DECLINED'
            ? 'APPLICATION_DECLINED' : 'APPLICATION_APPROVED_AND_QUEUED',
            journey: latest.journey, task: finalized.task, submitted: false,
            queued: latest.journey.data.stage === 'APPROVED_QUEUED' };
        }
        const synced = await syncWaitingTaskQuestion(taskStore, actorId, journey.taskId, latest.journey, now);
        if (!synced.ok) return synced;
        return { ok: true, replay: true, outcome: 'APPLICATION_ANSWER_ALREADY_RECORDED',
          journey: latest.journey, task: synced.task, submitted: false };
      }
      const task = await getTask(taskStore, actorId, journey.taskId);
      if (!task.ok) return fail('APPLICATION_TASK_STATE_SYNC_PENDING', { reason: task.code, retrySafe: true });
      if (['APPROVED_QUEUED', 'DECLINED'].includes(data.stage)) {
        const finalized = await finalizeApplicationTask(taskStore, actorId, journey.taskId, data, now);
        if (!finalized.ok) return finalized;
        return {
          ok: true, outcome, journey: advanced.journey, task: finalized.task,
          submitted: false, queued: data.stage === 'APPROVED_QUEUED'
        };
      }
      const isPrepared = data.stage === 'PREPARED_NOT_SUBMITTED';
      if (isPrepared && task.task.status === 'WAITING_FOR_USER_INPUT') {
        const updated = await transitionTask(taskStore, {
          actorId, taskId: journey.taskId, expectedVersion: task.task.version,
          nextStatus: 'PREPARED',
          patch: {
            pendingQuestion: null,
            preparedActionRef: {
              kind: 'APPLICATION_PACK_PREPARED',
              vacancyReference: data.vacancyReference,
              submissionStatus: 'NOT_SUBMITTED',
              reviewedAt: data.reviewedAt
            }
          }
        }, now);
        if (!updated.ok) return fail('APPLICATION_TASK_STATE_SYNC_PENDING', { reason: updated.code, retrySafe: true });
        return { ok: true, outcome, journey: advanced.journey, task: updated.task, submitted: false };
      }
      if (!isPrepared && task.task.status === 'WAITING_FOR_USER_INPUT' &&
          task.task.pendingQuestion?.questionId !== advanced.journey.currentQuestion?.questionId) {
        const updated = await transitionTask(taskStore, {
          actorId, taskId: journey.taskId, expectedVersion: task.task.version,
          nextStatus: 'WAITING_FOR_USER_INPUT',
          patch: { pendingQuestion: advanced.journey.currentQuestion }
        }, now);
        if (!updated.ok) return fail('APPLICATION_TASK_STATE_SYNC_PENDING', { reason: updated.code, retrySafe: true });
      }
      return { ok: true, outcome, journey: advanced.journey, submitted: false };
    },

    resolveCorrection({ pack, target, replacementAnswer } = {}) {
      const resolved = resolveApplicationPackQuestion(pack, target);
      if (!resolved.success) return fail(resolved.reason, { choices: resolved.choices || [] });
      if (replacementAnswer === undefined) return { ok: true, outcome: 'APPLICATION_CORRECTION_TARGET_RESOLVED', ...resolved };
      const corrected = correctApplicationPackAnswer(pack, resolved.questionNumber, replacementAnswer);
      return corrected.success ? { ok: true, outcome: 'APPLICATION_ANSWER_CORRECTED', pack: corrected.pack } :
        fail(corrected.reason);
    }
  });
}
