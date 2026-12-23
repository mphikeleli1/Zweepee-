/**
 * Core-owned employment application submission state machine.
 *
 * Candidate/application records remain in the existing Worker employment D1.
 * This coordinator owns selection, validation, claims, provider handoff,
 * outcomes and stale-submission quarantine. The provider adapter is transport
 * only; it never owns application state or recovery.
 */
const LEVER_SOURCE_FRESHNESS_MS = 48 * 60 * 60 * 1000;
const makeId = (prefix, now) => prefix + '_' + now + '_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
const changed = (result) => Number(result?.meta?.changes || 0);

function safeJson(value) {
  try { return JSON.parse(value); } catch { return null; }
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createEmploymentApplicationSubmissionCoordinator({
  db, provider, assertWriteOwnership = null, savePendingQuestions = true
} = {}) {
  if (!db?.prepare || typeof db.batch !== 'function') {
    throw new TypeError('Employment submission coordinator requires the existing employment D1 database');
  }
  if (provider !== null && provider !== undefined && typeof provider.submitApplication !== 'function') {
    throw new TypeError('Employment provider must expose submitApplication()');
  }
  if (assertWriteOwnership !== null && typeof assertWriteOwnership !== 'function') {
    throw new TypeError('Employment submission ownership fence must be a function');
  }

  async function fence() {
    if (!assertWriteOwnership) return;
    await assertWriteOwnership();
  }

  async function recordEvent(applicationId, eventType, detail, evidenceReference = null, at = Date.now()) {
    await fence();
    return db.prepare(`INSERT INTO employment_application_events
      (event_id, application_id, event_type, event_detail, evidence_reference, occurred_at)
      VALUES (?, ?, ?, ?, ?, ?)`).bind(
      makeId('application_event', at), applicationId, eventType,
      String(detail || '').slice(0, 6000), evidenceReference, at
    ).run();
  }

  async function transition({
    applicationId, fromStatus, toStatus, approvalStatus = null,
    extraSql = '', extraValues = [], eventType, detail, evidenceReference = null,
    notification = null, now = Date.now()
  }) {
    await fence();
    const assignments = ['status=?', 'updated_at=?'];
    if (approvalStatus) assignments.push('approval_status=?');
    if (extraSql) assignments.push(extraSql);
    const updateValues = [toStatus, now];
    if (approvalStatus) updateValues.push(approvalStatus);
    updateValues.push(...extraValues, applicationId, fromStatus);
    const update = db.prepare(`UPDATE employment_applications SET ${assignments.join(', ')}
      WHERE application_id=? AND status ${Array.isArray(fromStatus) ? 'IN (' + fromStatus.map(() => '?').join(',') + ')' : '= ?'}`).bind(...updateValues.slice(0, -2), applicationId, ...(Array.isArray(fromStatus) ? fromStatus : [fromStatus]));
    const event = db.prepare(`INSERT INTO employment_application_events
      (event_id,application_id,event_type,event_detail,evidence_reference,occurred_at)
      SELECT ?,application_id,?,?,?,? FROM employment_applications
      WHERE application_id=? AND status=? AND updated_at=?`).bind(
      makeId('application_event', now), eventType, String(detail || '').slice(0, 6000),
      evidenceReference, now, applicationId, toStatus, now
    );
    const statements = [update, event];
    if (notification) {
      statements.push(db.prepare(`INSERT INTO employment_candidate_notifications
        (notification_id,application_id,candidate_id,notification_type,message_text,status,created_at,updated_at)
        SELECT ?,a.application_id,a.candidate_id,?,?,'QUEUED',?,?
        FROM employment_applications a
        JOIN employment_candidates c ON c.candidate_id=a.candidate_id
        WHERE a.application_id=? AND a.status=? AND c.application_mandate=1
          AND c.consent_revoked_at IS NULL`).bind(
        makeId('candidate_notification', now), notification.type,
        String(notification.message || '').slice(0, 3000), now, now,
        applicationId, toStatus
      ));
    }
    const results = await db.batch(statements);
    return {
      ok: changed(results?.[0]) === 1 && changed(results?.[1]) === 1,
      notificationQueued: notification ? changed(results?.[2]) === 1 : false
    };
  }

  async function reconcileStaleSubmissions({ staleAfterMs = 5 * 60 * 1000, limit = 100, now = Date.now() } = {}) {
    const cutoff = now - Math.max(60 * 1000, Number(staleAfterMs) || 5 * 60 * 1000);
    const rows = await db.prepare(`SELECT a.application_id,a.updated_at,a.candidate_id,a.application_ref,
        v.title,v.company_name
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id=a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id=a.vacancy_id
      WHERE a.status='SUBMITTING' AND a.updated_at<?
      ORDER BY a.updated_at ASC LIMIT ?`).bind(cutoff, Math.min(500, Math.max(1, Number(limit) || 100))).all();
    let reconciled = 0;
    for (const row of rows.results || []) {
      const at = Date.now();
      await fence();
      const results = await db.batch([
        db.prepare(`UPDATE employment_applications SET status='SUBMISSION_UNCERTAIN',updated_at=?
          WHERE application_id=? AND status='SUBMITTING' AND updated_at=?`).bind(at,row.application_id,row.updated_at),
        db.prepare(`INSERT INTO employment_application_events
          (event_id,application_id,event_type,event_detail,evidence_reference,occurred_at)
          SELECT ?,application_id,'SUBMISSION_UNCERTAIN',?,NULL,? FROM employment_applications
          WHERE application_id=? AND status='SUBMISSION_UNCERTAIN' AND updated_at=?`).bind(
          makeId('application_event',at),
          'The worker stopped while this application was SUBMITTING. Provider acceptance is unknown; reconcile with the employer before any further submission.',
          at,row.application_id,at
        ),
        db.prepare(`INSERT INTO employment_candidate_notifications
          (notification_id,application_id,candidate_id,notification_type,message_text,status,created_at,updated_at)
          SELECT ?,a.application_id,a.candidate_id,'APPLICATION_SUBMISSION_UNCERTAIN',?,'QUEUED',?,?
          FROM employment_applications a JOIN employment_candidates c ON c.candidate_id=a.candidate_id
          WHERE a.application_id=? AND a.status='SUBMISSION_UNCERTAIN'
            AND a.updated_at=? AND c.application_mandate=1 AND c.consent_revoked_at IS NULL`).bind(
          makeId('candidate_notification',at),
          `I could not confirm whether your application for ${row.title} at ${row.company_name} reached the employer. Please do not apply again yet; that could create a duplicate. It is marked for checking and will not be retried automatically. Reference: ${row.application_ref}.`,
          at,at,row.application_id,at
        )
      ]);
      if (changed(results?.[0]) === 1 && changed(results?.[1]) === 1) reconciled++;
    }
    return { ok: true, reconciled };
  }

  async function saveMissingQuestions(row, questions, now) {
    if (!savePendingQuestions || !Array.isArray(questions) || !questions.length) return false;
    const candidate = await db.prepare('SELECT candidate_id,profile_json FROM employment_candidates WHERE candidate_id=? AND application_mandate=1 AND consent_revoked_at IS NULL')
      .bind(row.candidate_id).first();
    if (!candidate) return false;
    const profile = safeJson(candidate.profile_json) || {};
    const pending = profile.leverPendingApplications && typeof profile.leverPendingApplications === 'object' &&
      !Array.isArray(profile.leverPendingApplications) ? { ...profile.leverPendingApplications } : {};
    pending[row.application_id] = { applicationId: row.application_id, questions, index: 0, updatedAt: now };
    profile.leverPendingApplications = pending;
    await fence();
    const saved = await db.prepare('UPDATE employment_candidates SET profile_json=?,updated_at=? WHERE candidate_id=? AND application_mandate=1 AND consent_revoked_at IS NULL')
      .bind(JSON.stringify(profile),now,row.candidate_id).run();
    return changed(saved) === 1;
  }


  async function dispatch({ limit = 20, applicationId = null, notifyCandidate = true, now = Date.now() } = {}) {
    const stale = await reconcileStaleSubmissions({ now });
    const result = {
      ok: true, staleSubmissionsReconciled: stale.reconciled,
      applicationsSubmitted: 0, applicationsAwaitingExternalAction: 0,
      applicationsAwaitingCandidateAnswers: 0, applicationsFailed: 0,
      submissionUncertain: 0, applicationsExpired: 0,
      applicationsCancelledAfterClaim: 0, invalidApprovalsQuarantined: 0,
      waitingForApplicationIntegration: 0
    };
    const rows = await db.prepare(`SELECT a.application_id,a.application_ref,a.approved_snapshot_json,
        a.approved_snapshot_hash,c.candidate_id,c.full_name,c.phone_number,c.profile_json,
        v.*,e.contact_phone AS employer_contact_phone
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id=a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id=a.vacancy_id
      LEFT JOIN employment_employers e ON e.employer_id=v.employer_id
      WHERE a.status='QUEUED' AND a.approval_status='APPROVED'
        AND v.status='ACTIVE' AND v.source_verified=1
        AND (v.expires_at IS NULL OR v.expires_at>?)
        AND ((v.source_name NOT LIKE 'Lever public job board — %'
          AND v.source_name NOT LIKE 'Greenhouse public job board — %') OR v.updated_at>?)
        AND (? IS NULL OR a.application_id=?)
      ORDER BY a.created_at ASC LIMIT ?`).bind(
      now,now-LEVER_SOURCE_FRESHNESS_MS,applicationId,applicationId,
      Math.max(1,Math.min(100,Number(limit)||20))
    ).all();

    for (const row of rows.results || []) {
      let snapshot = null;
      let invalid = null;
      if (!row.approved_snapshot_json || !row.approved_snapshot_hash) invalid = 'Approved application snapshot or integrity digest is missing.';
      else {
        snapshot = safeJson(row.approved_snapshot_json);
        if (!snapshot) invalid = 'Approved application snapshot is invalid JSON.';
        else {
          const digest = await sha256Hex(row.approved_snapshot_json);
          if (digest !== row.approved_snapshot_hash) invalid = 'Approved application snapshot failed its integrity check.';
          else if (!snapshot.candidateProfile || !snapshot.vacancySnapshot || !snapshot.cvObjectKey ||
            snapshot.candidateId !== row.candidate_id || snapshot.applicationRef !== row.application_ref ||
            snapshot.vacancySnapshot.id !== row.vacancy_id ||
            snapshot.candidateProfile.applicationCvDocuments?.[row.application_ref]?.objectKey !== snapshot.cvObjectKey ||
            snapshot.candidateProfile.applicationCvDocuments?.[row.application_ref]?.approved !== true ||
            snapshot.candidateProfile.applicationCvDocuments?.[row.application_ref]?.sha256 !== snapshot.cvSha256 ||
            !/^[a-f0-9]{64}$/.test(snapshot.cvSha256 || '')) invalid = 'Approved snapshot does not match the candidate, vacancy, application reference or approved CV.';
        }
      }
      if (invalid) {
        const quarantined = await transition({
          applicationId:row.application_id,fromStatus:'QUEUED',toStatus:'CANCELLED',approvalStatus:'INVALID',
          eventType:'APPROVED_SNAPSHOT_INVALIDATED',
          detail:'No application was sent. ' + invalid + ' Approval is closed; candidate must review and approve a fresh application pack.',
          now:Date.now()
        });
        if (quarantined.ok) result.invalidApprovalsQuarantined++;
        continue;
      }
      const approvedTitle = snapshot.vacancySnapshot.title || row.title;
      const approvedCompany = snapshot.vacancySnapshot.company || row.company_name;
      if (!provider?.submitApplication) { result.waitingForApplicationIntegration++; continue; }

      const claimedAt = Date.now();
      await fence();
      const claim = await db.prepare(`UPDATE employment_applications SET status='SUBMITTING',updated_at=?
        WHERE application_id=? AND status='QUEUED' AND approval_status='APPROVED'
          AND EXISTS (SELECT 1 FROM employment_candidates c
            WHERE c.candidate_id=employment_applications.candidate_id
              AND c.application_mandate=1 AND c.consent_revoked_at IS NULL)
          AND EXISTS (SELECT 1 FROM employment_vacancies v
            WHERE v.vacancy_id=employment_applications.vacancy_id AND v.status='ACTIVE'
              AND v.source_verified=1 AND (v.expires_at IS NULL OR v.expires_at>?)
              AND ((v.source_name NOT LIKE 'Lever public job board — %'
                AND v.source_name NOT LIKE 'Greenhouse public job board — %') OR v.updated_at>?))
          AND approved_snapshot_hash=?`)
        .bind(claimedAt,row.application_id,claimedAt,claimedAt-LEVER_SOURCE_FRESHNESS_MS,row.approved_snapshot_hash).run();
      if (changed(claim) !== 1) {
        const current = await db.prepare(`SELECT c.application_mandate,c.consent_revoked_at,v.status,v.source_verified,v.expires_at,v.source_name,v.updated_at
          FROM employment_applications a JOIN employment_candidates c ON c.candidate_id=a.candidate_id
          JOIN employment_vacancies v ON v.vacancy_id=a.vacancy_id
          WHERE a.application_id=? AND a.status='QUEUED' AND a.approval_status='APPROVED'`).bind(row.application_id).first();
        if (!current) continue;
        const at = Date.now();
        if (Number(current.application_mandate) !== 1 || current.consent_revoked_at) {
          const revoked = await transition({
            applicationId:row.application_id,fromStatus:'QUEUED',toStatus:'CANCELLED',approvalStatus:'REVOKED',
            eventType:'MANDATE_REVOKED_BEFORE_PROVIDER_HANDOFF',
            detail:'Candidate application permission was no longer active when Core attempted to claim the approved application. No provider request was sent.',
            now:at
          });
          if (revoked.ok) result.applicationsCancelledAfterClaim++;
          continue;
        }
        const sourceStale = ['Lever public job board — ','Greenhouse public job board — '].some(prefix => String(current.source_name || '').startsWith(prefix)) &&
          Number(current.updated_at || 0) <= at - LEVER_SOURCE_FRESHNESS_MS;
        const isExpired = current.status !== 'ACTIVE' || Number(current.source_verified) !== 1 ||
          (current.expires_at != null && Number(current.expires_at) <= at) || sourceStale;
        if (isExpired) {
          const expired = await transition({
            applicationId:row.application_id,fromStatus:'QUEUED',toStatus:'EXPIRED',approvalStatus:'EXPIRED',
            eventType:'EXPIRED',
            detail:'Vacancy became closed, unverified, expired or stale before provider submission. No external application was sent.',
            now:at
          });
          if (expired.ok) result.applicationsExpired++;
        }
        continue;
      }

      const permission = await db.prepare(`SELECT c.candidate_id,a.approved_snapshot_hash FROM employment_candidates c
        JOIN employment_applications a ON a.candidate_id=c.candidate_id
        WHERE c.candidate_id=? AND a.application_id=? AND a.status='SUBMITTING'
          AND a.approval_status='APPROVED' AND c.application_mandate=1 AND c.consent_revoked_at IS NULL`)
        .bind(row.candidate_id,row.application_id).first();
      if (!permission) {
        const at = Date.now();
        const stopped = await transition({
          applicationId:row.application_id,fromStatus:'SUBMITTING',toStatus:'CANCELLED',approvalStatus:'REVOKED',
          eventType:'MANDATE_REVOKED_BEFORE_PROVIDER_HANDOFF',
          detail:'Candidate revoked job-application permission after dispatch claim but before provider handoff. No application request was sent.',
          evidenceReference:row.application_ref,now:at
        });
        if (stopped.ok) result.applicationsCancelledAfterClaim++;
        continue;
      }
      if (permission.approved_snapshot_hash !== row.approved_snapshot_hash) {
        const at = Date.now();
        const invalidated = await transition({
          applicationId:row.application_id,fromStatus:'SUBMITTING',toStatus:'CANCELLED',approvalStatus:'INVALID',
          eventType:'APPROVED_SNAPSHOT_CHANGED_AFTER_CLAIM',
          detail:'The approved application snapshot changed after Core claimed the submission. No provider handoff was made.',
          now:at
        });
        if (invalidated.ok) result.invalidApprovalsQuarantined++;
        continue;
      }
      const vacancyAtHandoff = await db.prepare(`SELECT status,source_verified,expires_at,source_name,updated_at
        FROM employment_vacancies WHERE vacancy_id=?`).bind(row.vacancy_id).first();
      const handoffAt = Date.now();
      const staleSourceAtHandoff = ['Lever public job board — ','Greenhouse public job board — ']
        .some(prefix=>String(vacancyAtHandoff?.source_name||'').startsWith(prefix)) &&
        Number(vacancyAtHandoff?.updated_at||0)<=handoffAt-LEVER_SOURCE_FRESHNESS_MS;
      if (!vacancyAtHandoff || vacancyAtHandoff.status!=='ACTIVE' ||
          Number(vacancyAtHandoff.source_verified)!==1 ||
          (vacancyAtHandoff.expires_at!=null&&Number(vacancyAtHandoff.expires_at)<=handoffAt) ||
          staleSourceAtHandoff) {
        const expired = await transition({
          applicationId:row.application_id,fromStatus:'SUBMITTING',toStatus:'EXPIRED',approvalStatus:'EXPIRED',
          eventType:'VACANCY_INVALIDATED_BEFORE_PROVIDER_HANDOFF',
          detail:'The vacancy closed, expired, became unverified or its source became stale after the dispatch claim. No provider handoff was made.',
          now:handoffAt
        });
        if (expired.ok) result.applicationsExpired++;
        continue;
      }

      let submitted;
      let thrown = false;
      try {
        await fence();
        submitted = await provider.submitApplication({
          vacancy:{
            ...row,vacancy_id:snapshot.vacancySnapshot.id,title:snapshot.vacancySnapshot.title,
            company_name:snapshot.vacancySnapshot.company,location:snapshot.vacancySnapshot.location,
            application_url:snapshot.vacancySnapshot.applicationUrl||null,
            source_name:snapshot.vacancySnapshot.source,source_reference:snapshot.vacancySnapshot.sourceReference,
            raw_json:snapshot.vacancyRawJson||row.raw_json
          },
          candidate:{
            fullName:snapshot.candidateProfile.fullName||snapshot.candidateProfile.name||row.full_name,
            phone:snapshot.candidateProfile.phone || row.phone_number,profile:snapshot.candidateProfile
          }
        });
      } catch {
        thrown = true;
        submitted = { uncertain:true,status:'APPLICATION_ADAPTER_OUTCOME_UNKNOWN' };
      }

      if (submitted?.disclosure && Array.isArray(submitted.disclosure.documents) && submitted.disclosure.documents.length) {
        await recordEvent(row.application_id,'CANDIDATE_DATA_SHARED',JSON.stringify(submitted.disclosure),submitted.reference||null,Date.now());
      }
      const at = Date.now();
      if (submitted?.success === true && submitted?.submitted === true && submitted.reference) {
        const saved = await transition({
          applicationId:row.application_id,fromStatus:['SUBMITTING','SUBMISSION_UNCERTAIN'],toStatus:'SUBMITTED',
          extraSql:'submission_channel=?,provider_reference=?,submitted_at=?',
          extraValues:[submitted.channel||null,submitted.reference,at],
          eventType:'SUBMITTED',detail:'Provider confirmed application submission.',
          evidenceReference:submitted.reference,
          notification:notifyCandidate?{type:'APPLICATION_SUBMITTED',message:`✅ Your application for ${approvedTitle} at ${approvedCompany} was received by the recruitment system. Reference: ${submitted.reference}. This is not a job offer.`}:null,
          now:at
        });
        if (saved.ok) result.applicationsSubmitted++;
        continue;
      }
      if (submitted?.status === 'EXTERNAL_APPLICATION_REQUIRED' && submitted.externalUrl) {
        const saved = await transition({
          applicationId:row.application_id,fromStatus:'SUBMITTING',toStatus:'AWAITING_CANDIDATE_EXTERNAL_SUBMISSION',
          eventType:'EXTERNAL_APPLICATION_ACTION_REQUIRED',
          detail:'No authorised employer ATS connection is available. Candidate was given the employer application link; mrAI did not submit the application.',
          evidenceReference:submitted.externalUrl,
          notification:notifyCandidate?{type:'EXTERNAL_APPLICATION_ACTION_REQUIRED',message:`Your reviewed application for ${approvedTitle} at ${approvedCompany} is ready. This employer portal is not connected to mrAI, so I cannot submit it directly. Complete it here: ${submitted.externalUrl}\n\nWhen finished, reply APPLIED ${row.application_ref}. I will record that you reported submitting it; it will not be independently verified.`}:null,
          now:at
        });
        if (saved.ok) result.applicationsAwaitingExternalAction++;
        continue;
      }
      if (submitted?.uncertain === true || (submitted?.success === true && submitted?.submitted === true && !submitted?.reference)) {
        const saved = await transition({
          applicationId:row.application_id,fromStatus:'SUBMITTING',toStatus:'SUBMISSION_UNCERTAIN',
          eventType:'SUBMISSION_UNCERTAIN',
          detail:thrown?'Adapter failed without a definitive provider response. Do not retry automatically; reconcile with employer first.':
            (submitted?.success===true&&submitted?.submitted===true&&!submitted?.reference)
              ?'Provider indicated submission but omitted a verifiable receipt reference. Do not retry automatically; reconcile with employer first.'
              :'Provider response was inconclusive. Do not retry automatically; reconcile with employer first.',
          notification:notifyCandidate?{type:'APPLICATION_SUBMISSION_UNCERTAIN',message:`I could not confirm whether your application for ${approvedTitle} at ${approvedCompany} reached the employer. Please do not submit it again yet; that could create a duplicate. It is marked for checking and will not be retried automatically.`}:null,
          now:at
        });
        if (saved.ok) result.submissionUncertain++;
        continue;
      }
      if (submitted?.status === 'LEVER_REQUIRED_ANSWERS_MISSING' &&
          Array.isArray(submitted?.missingFields) && submitted.missingFields.length) {
        const questionsSaved = await saveMissingQuestions(row,submitted.missingFields,at);
        if (!questionsSaved) {
          const failed = await transition({
            applicationId:row.application_id,fromStatus:'SUBMITTING',toStatus:'SUBMISSION_FAILED',
            eventType:'APPLICATION_ANSWERS_NOT_PERSISTED',
            detail:'Employer required additional answers, but Core could not durably save the exact questions. The application was not submitted and has been stopped for review.',
            now:at
          });
          if (failed.ok) result.applicationsFailed++;
          continue;
        }
        const first = submitted.missingFields[0];
        const label = first?.label||first?.text||first?.fieldName||'an additional employer question';
        const saved = await transition({
          applicationId:row.application_id,fromStatus:'SUBMITTING',toStatus:'AWAITING_CANDIDATE_ANSWERS',
          eventType:'AWAITING_CANDIDATE_ANSWERS',
          detail:'Employer form requires additional candidate answers. Existing approval remains recorded; no application was submitted.',
          notification:notifyCandidate?{type:'APPLICATION_ANSWERS_REQUIRED',message:`The employer needs additional answers for your approved application to ${approvedTitle} at ${approvedCompany}. No application has been submitted. Please answer: ${label}`}:null,
          now:at
        });
        if (saved.ok) result.applicationsAwaitingCandidateAnswers++;
        result.missingFields = Array.isArray(submitted.missing)?submitted.missing:[];
        result.missingQuestions = submitted.missingFields;
        continue;
      }
      const failureStatus = submitted?.status||'APPLICATION_SUBMISSION_FAILED';
      const failed = await transition({
        applicationId:row.application_id,fromStatus:'SUBMITTING',toStatus:'SUBMISSION_FAILED',
        eventType:'SUBMISSION_FAILED',
        detail:`Provider did not confirm submission (${String(failureStatus).slice(0,120)}). Candidate action or operator review is required; no success receipt was issued.`,
        notification:notifyCandidate?{type:'APPLICATION_SUBMISSION_FAILED',message:`Your application for ${approvedTitle} at ${approvedCompany} was not submitted. The employer system did not confirm receipt. No automatic retry will be made.`}:null,
        now:at
      });
      if (failed.ok) result.applicationsFailed++;
      result.lastApplicationStatus = failureStatus;
    }
    return result;
  }

  return Object.freeze({ dispatch, reconcileStaleSubmissions });
}
