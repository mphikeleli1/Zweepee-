/**
 * Typed Core 2.0 task/journey adapter for candidate-facing employment.
 * Only JOB_SEEKING and CV_REQUEST are accepted. Employer-side actions and
 * direct application submission are not exposed here.
 */
import { createWhatsAppCandidateProfileResolver } from './whatsappCandidateIdentity.js';
import { prepareCandidateCv, searchCandidateVacancies } from './employmentAdapter.js';
import {
  advanceEmploymentOnboardingJourney,
  reconcileEmploymentCandidateProfileSave,
  startEmploymentOnboardingJourney
} from './employmentOnboardingJourney.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';
import { getJourney } from '../journeys/journeyManager.js';
import { createApplicationPackJourneyAdapter } from './applicationPackJourney.js';
import { createApproval, revokeApproval } from '../policy/approvalManager.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const text = (value, max = 200) => typeof value === 'string' ? value.trim().slice(0, max) : '';

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function taskEntity(task, type, max = 160) {
  const item = Array.isArray(task?.entities) ? task.entities.find((entity) => entity?.type === type) : null;
  return text(item?.value, max);
}


const CV_CONTACT_FIELDS = Object.freeze({NAME:'fullName',EMAIL:'email',PHONE:'phone',LOCATION:'location'});

export async function applyCandidateCvCorrection({ db, profile, actorId, verifiedPhone, taskId, section, fieldName, change, now }) {
  const sectionKey = String(section || '').trim().toUpperCase();
  const contactField = CV_CONTACT_FIELDS[String(fieldName || '').trim().toUpperCase()];
  const value = text(change, 2000);
  const phone = String(verifiedPhone || actorId || '').replace(/[^0-9]/g,'');
  if (!['WORK_EXPERIENCE','EDUCATION','CONTACT_DETAILS'].includes(sectionKey) ||
      (sectionKey === 'CONTACT_DETAILS' && !contactField) ||
      (sectionKey !== 'CONTACT_DETAILS' && contactField) ||
      !value || !Number.isSafeInteger(now) || !profile?.candidateId || !profile?.identityId || !/^\d{7,15}$/.test(phone)) {
    return fail('CANDIDATE_CV_CORRECTION_INPUT_INVALID');
  }
  let candidate, identity;
  try {
    candidate = await db.prepare('SELECT candidate_id,phone_number,full_name,target_role,location,profile_json,updated_at FROM employment_candidates WHERE candidate_id=? AND status=\'ACTIVE\' LIMIT 1').bind(profile.candidateId).first();
    identity = await db.prepare('SELECT identity_id,full_name,profile_json,updated_at FROM employment_candidate_identities WHERE identity_id=? AND legacy_candidate_id=? AND status=\'ACTIVE\' LIMIT 1').bind(profile.identityId,profile.candidateId).first();
  } catch (_) { return fail('CANDIDATE_CV_CORRECTION_LOOKUP_FAILED',{retrySafe:true}); }
  if (!candidate || !identity || String(candidate.phone_number).replace(/[^0-9]/g,'') !== phone ||
      !candidate.profile_json || !identity.profile_json || Number(candidate.updated_at) !== Number(profile.profileUpdatedAt)) {
    return fail('CANDIDATE_CV_PROFILE_REVISION_CONFLICT',{retrySafe:true});
  }
  let nextProfile;
  try { nextProfile = JSON.parse(candidate.profile_json); } catch (_) { return fail('CANDIDATE_CV_PROFILE_INVALID'); }
  if (!nextProfile || typeof nextProfile !== 'object' || Array.isArray(nextProfile)) return fail('CANDIDATE_CV_PROFILE_INVALID');
  const changeHash = await sha256Hex(value);
  const correctionEvents = Array.isArray(nextProfile.mraiCvCorrectionEvents) ? nextProfile.mraiCvCorrectionEvents : [];
  const priorCorrection = correctionEvents.find(item => item?.taskId === taskId);
  if (priorCorrection) {
    if (priorCorrection.changeHash !== changeHash || Number(priorCorrection.updatedAt) !== Number(candidate.updated_at) || priorCorrection.section !== sectionKey ||
        (priorCorrection.field || null) !== (fieldName || null)) {
      return fail('CANDIDATE_CV_CORRECTION_TASK_CONFLICT');
    }
    return {ok:true,replay:true,profile:{...nextProfile,candidateId:profile.candidateId,
      identityId:profile.identityId,fullName:String(candidate.full_name),name:String(candidate.full_name),
      phone:nextProfile.phone || ('+'+phone),targetRole:String(candidate.target_role||''),location:String(candidate.location||''),
      profileUpdatedAt:Number(candidate.updated_at)}};
  }
  if (sectionKey === 'WORK_EXPERIENCE') {
    const experience = Array.isArray(nextProfile.experience) ? [...nextProfile.experience] :
      (nextProfile.experienceAndSkills ? [{title:'Candidate-provided work history',description:nextProfile.experienceAndSkills}] : []);
    experience.push({title:'Candidate-provided work history update',description:value,source:'candidate'});
    nextProfile.experience = experience;
  } else if (sectionKey === 'EDUCATION') {
    const education = Array.isArray(nextProfile.education) ? [...nextProfile.education] :
      (nextProfile.highestEducation || nextProfile.qualification ? [{qualification:nextProfile.highestEducation || nextProfile.qualification}] : []);
    education.push({qualification:value,source:'candidate'});
    nextProfile.education = education;
  } else {
    nextProfile[contactField] = value;
  }
  const fullName = text(nextProfile.fullName || nextProfile.name || candidate.full_name,160);
  const targetRole = text(nextProfile.targetRole || candidate.target_role,120);
  const location = text(nextProfile.location || candidate.location,160);
  nextProfile.mraiCvCorrectionEvents = [...correctionEvents.slice(-19),{
    taskId,section:sectionKey,field:fieldName || null,changeHash,updatedAt:now
  }];
  const nextJson = JSON.stringify(nextProfile);
  const guard = () => db.prepare("SELECT CASE WHEN changes()=1 THEN 1 ELSE json_extract('not-json', '$') END");
  try {
    const results = await db.batch([
      db.prepare("UPDATE employment_candidates SET profile_json=?,full_name=?,target_role=?,location=?,updated_at=? WHERE candidate_id=? AND phone_number=? AND updated_at=? AND profile_json=? AND status='ACTIVE'")
        .bind(nextJson,fullName,targetRole,location,now,profile.candidateId,candidate.phone_number,candidate.updated_at,candidate.profile_json),
      guard(),
      db.prepare("UPDATE employment_candidate_identities SET profile_json=?,full_name=?,updated_at=? WHERE identity_id=? AND legacy_candidate_id=? AND updated_at=? AND profile_json=? AND status='ACTIVE'")
        .bind(nextJson,fullName,now,profile.identityId,profile.candidateId,identity.updated_at,identity.profile_json),
      guard()
    ]);
    if (!Array.isArray(results) || Number(results[0]?.meta?.changes||0)!==1 || Number(results[2]?.meta?.changes||0)!==1) {
      return fail('CANDIDATE_CV_CORRECTION_CONFLICT',{retrySafe:true});
    }
  } catch (_) { return fail('CANDIDATE_CV_CORRECTION_SAVE_FAILED',{retrySafe:true}); }
  return {ok:true,profile:{...nextProfile,candidateId:profile.candidateId,identityId:profile.identityId,
    fullName,name:fullName,phone:nextProfile.phone || ('+'+phone),targetRole,location,profileUpdatedAt:now}};
}

async function setTaskWaiting(taskStore, actorId, taskId, question) {
  const found = await getTask(taskStore, actorId, taskId);
  if (!found.ok) return found;
  const task = found.task;
  if (task.status === 'WAITING_FOR_USER_INPUT' &&
      task.pendingQuestion?.questionId === question.questionId &&
      task.pendingQuestion?.text === question.text) {
    return { ok: true, task, replay: true };
  }
  if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(task.status)) {
    return fail('EMPLOYMENT_TASK_NOT_WAITING');
  }
  return transitionTask(taskStore, {
    actorId,
    taskId,
    expectedVersion: task.version,
    nextStatus: 'WAITING_FOR_USER_INPUT',
    patch: { pendingQuestion: question }
  });
}

async function setTaskPrepared(taskStore, actorId, taskId, preparedActionRef) {
  const found = await getTask(taskStore, actorId, taskId);
  if (!found.ok) return found;
  const task = found.task;
  if (task.status === 'PREPARED') return { ok: true, task, replay: true };
  if (task.status !== 'PLANNED') return fail('EMPLOYMENT_TASK_NOT_PREPARABLE');
  return transitionTask(taskStore, {
    actorId,
    taskId,
    expectedVersion: task.version,
    nextStatus: 'PREPARED',
    patch: { preparedActionRef }
  });
}

export function createEmploymentTaskAdapter({ db, journeyStore, taskStore, env, approvalStore, assertWriteOwnership = null, verifiedWhatsAppPhone = null, deliverApplicationPack, deliverCandidateCv, deliverCandidateCvReviewButton } = {}) {
  if (!db?.prepare || !journeyStore || !taskStore) {
    throw new TypeError('D1, journey store and task store are required');
  }
  const verifiedPhone = verifiedWhatsAppPhone == null ? null : String(verifiedWhatsAppPhone).replace(/[^0-9]/g,'');
  if (verifiedWhatsAppPhone != null && !/^\\d{7,15}$/.test(verifiedPhone || '')) {
    throw new TypeError('A verified WhatsApp phone is required for candidate employment ownership');
  }
  const resolveCandidateProfile = createWhatsAppCandidateProfileResolver({ db });
  const resolveCandidateProfileForActor = actorId => resolveCandidateProfile(verifiedPhone || actorId);
  const applicationPacks = createApplicationPackJourneyAdapter({ db, journeyStore, taskStore, resolveCandidateProfile:resolveCandidateProfileForActor,
    resumesStore: env?.RESUMES_KV || env?.USERS_KV, deliverApplicationPack });

  return Object.freeze({
    capabilityId: 'employment.candidate',
    supportedIntents: Object.freeze(['JOB_SEEKING', 'CV_REQUEST', 'APPLICATION_ANSWER_CORRECTION']),

    async start({ actorId, task, now = Date.now() } = {}) {
      if (task?.intent === 'APPLICATION_ANSWER_CORRECTION') {
        return applicationPacks.start({ actorId, task, now });
      }
      if (task?.intent === 'JOB_SEEKING' && Array.isArray(task.entities) &&
          task.entities.some((entity) => entity?.type === 'vacancy_reference')) {
        return applicationPacks.start({ actorId, task, now });
      }
      const expectedCapability = task?.intent === 'CV_REQUEST' ? 'employment.cv' : 'employment.candidate';
      if (typeof actorId !== 'string' || !actorId.trim() ||
          !task || task.actorId !== actorId || !task.taskId ||
          !['JOB_SEEKING', 'CV_REQUEST'].includes(task.intent) ||
          task.capabilityId !== expectedCapability) {
        return fail('INVALID_EMPLOYMENT_TASK');
      }

      const existingTask = await getTask(taskStore, actorId, task.taskId);
      if (!existingTask.ok) return existingTask;
      if (existingTask.task.status === 'PREPARED') {
        const preparedRef = existingTask.task.preparedActionRef;
        if (preparedRef?.kind === 'CANDIDATE_CV_DRAFT' &&
            preparedRef.approvalStatus === 'PENDING_CANDIDATE_REVIEW' &&
            Number.isSafeInteger(preparedRef.approvalExpiresAt) && preparedRef.approvalExpiresAt <= now) {
          return fail('CANDIDATE_CV_REVIEW_EXPIRED',{retrySafe:false});
        }
        if (preparedRef?.kind === 'CANDIDATE_CV_DRAFT' &&
            preparedRef.approvalStatus === 'PENDING_CANDIDATE_REVIEW' &&
            typeof deliverCandidateCvReviewButton === 'function') {
          let reviewDelivery;
          try {
            reviewDelivery = await deliverCandidateCvReviewButton({
              actorId,taskId:task.taskId,cvSha256:preparedRef.cvSha256,
              approvalButtonId:'core:v1:candidate-cv-approve:'+preparedRef.approvalId
            });
          } catch (_) {
            return fail('CANDIDATE_CV_REVIEW_BUTTON_PENDING',{retrySafe:true});
          }
          if (!reviewDelivery?.ok) return fail('CANDIDATE_CV_REVIEW_BUTTON_PENDING',{
            retrySafe:reviewDelivery?.retrySafe===true,reason:reviewDelivery?.code || 'REVIEW_BUTTON_DELIVERY_UNCONFIRMED'
          });
          return {ok:true,outcome:'CV_DRAFT_AWAITING_CANDIDATE_REVIEW',task:existingTask.task,replay:true};
        }
        return { ok: true, outcome: 'EMPLOYMENT_TASK_ALREADY_PREPARED', task: existingTask.task, replay: true };
      }
      if (existingTask.task.status === 'WAITING_FOR_USER_INPUT') {
        const active = await getJourney(journeyStore, actorId, 'employment-' + task.taskId);
        if (active.ok && active.journey.status === 'ACTIVE') {
          return {
            ok: true, outcome: 'EMPLOYMENT_ONBOARDING_ALREADY_ACTIVE',
            journey: active.journey, task: existingTask.task, replay: true
          };
        }
        return fail('EMPLOYMENT_JOURNEY_STATE_REQUIRES_RECONCILIATION', { retrySafe: true });
      }
      if (existingTask.task.status !== 'PLANNED') return fail('EMPLOYMENT_TASK_NOT_STARTABLE');

      // A previous isolate may have created the deterministic journey but died
      // before linking the task. Reuse that exact actor/task-owned journey.
      const deterministicJourneyId = 'employment-' + task.taskId;
      const existingJourney = await getJourney(journeyStore, actorId, deterministicJourneyId);
      if (existingJourney.ok && existingJourney.journey.status === 'ACTIVE' &&
          existingJourney.journey.taskId === task.taskId) {
        const waiting = await setTaskWaiting(taskStore, actorId, task.taskId, existingJourney.journey.currentQuestion);
        if (!waiting.ok) return fail('EMPLOYMENT_JOURNEY_TASK_LINK_PENDING', {
          journeyId: deterministicJourneyId, reason: waiting.code, retrySafe: true
        });
        return { ok: true, outcome: 'EMPLOYMENT_ONBOARDING_ALREADY_ACTIVE',
          journey: existingJourney.journey, task: waiting.task, replay: true };
      }
      if (existingJourney.ok) return fail('EMPLOYMENT_JOURNEY_STATE_REQUIRES_RECONCILIATION', { retrySafe: true });
      if (existingJourney.code !== 'JOURNEY_NOT_FOUND') {
        return fail('EMPLOYMENT_JOURNEY_LOOKUP_PENDING', { reason: existingJourney.code, retrySafe: true });
      }

      let profile = null;
      try { profile = await resolveCandidateProfileForActor(actorId); }
      catch (_) {
        return fail('CANDIDATE_IDENTITY_LOOKUP_FAILED', { retrySafe: true });
      }

      const role = taskEntity(task, 'role') || text(profile?.targetRole, 120);
      const location = taskEntity(task, 'location') || text(profile?.location, 120);

      if (profile && task.intent === 'CV_REQUEST') {
        const operation = taskEntity(task,'operation').toUpperCase();
        if (operation === 'UPDATE_SECTION') {
          if (Array.isArray(task.missing) && task.missing.length) {
            return fail('CANDIDATE_CV_CORRECTION_DETAILS_REQUIRED',{missing:task.missing});
          }
          if (!assertWriteOwnership) return fail('CANDIDATE_CV_CORRECTION_OWNERSHIP_REQUIRED');
          try { await assertWriteOwnership(); } catch (_) {
            return fail('WHATSAPP_SENDER_OWNERSHIP_LOST',{retrySafe:true});
          }
          const corrected = await applyCandidateCvCorrection({
            db,profile,actorId,verifiedPhone:verifiedPhone || actorId,taskId:task.taskId,section:taskEntity(task,'section'),
            fieldName:taskEntity(task,'field'),change:taskEntity(task,'change',2000),now
          });
          if (!corrected.ok) return corrected;
          profile = corrected.profile;
          if (typeof taskStore.listByActor === 'function') {
            let priorTasks;
            try { priorTasks = await taskStore.listByActor(actorId); }
            catch (_) { return fail('CANDIDATE_CV_OLDER_REVIEW_LOOKUP_PENDING',{retrySafe:true}); }
            for (const prior of priorTasks || []) {
              if (prior.taskId === task.taskId || prior.status !== 'PREPARED' ||
                  prior.preparedActionRef?.kind !== 'CANDIDATE_CV_DRAFT' ||
                  prior.preparedActionRef?.approvalStatus !== 'PENDING_CANDIDATE_REVIEW') continue;
              if (prior.preparedActionRef.approvalId) {
                try { await revokeApproval(approvalStore,{actorId,approvalId:prior.preparedActionRef.approvalId},now); } catch (_) {}
              }
              const cancelled = await transitionTask(taskStore,{actorId,taskId:prior.taskId,
                expectedVersion:prior.version,nextStatus:'CANCELLED',patch:{}},now);
              if (!cancelled.ok) {
                const latest = await getTask(taskStore,actorId,prior.taskId);
                if (!latest.ok || latest.task.status !== 'CANCELLED') {
                  return fail('CANDIDATE_CV_OLDER_REVIEW_INVALIDATION_PENDING',{retrySafe:true});
                }
              }
            }
          }
        } else if (!['CREATE_DRAFT','REGENERATE_DRAFT'].includes(operation)) {
          return fail('CANDIDATE_CV_OPERATION_UNSUPPORTED');
        }
        const prepared = prepareCandidateCv({ profile, version: 'master' });
        if (!prepared.ok) return prepared;
        const cvSha256 = await sha256Hex(prepared.cv.text);
        if (typeof deliverCandidateCv !== 'function') {
          return fail('CANDIDATE_CV_DELIVERY_UNAVAILABLE', { retrySafe:true });
        }
        let delivery;
        try {
          delivery = await deliverCandidateCv({
            actorId,taskId:task.taskId,profile,cv:prepared.cv,cvSha256,quality:prepared.quality
          });
        } catch (_) {
          return fail('CANDIDATE_CV_DELIVERY_PENDING', { retrySafe:true });
        }
        if (!delivery?.ok || typeof delivery.receiptId !== 'string' || !delivery.receiptId ||
            delivery.cvSha256 !== cvSha256) {
          return fail('CANDIDATE_CV_DELIVERY_PENDING', {
            retrySafe:delivery?.retrySafe === true,reason:delivery?.code || 'DELIVERY_RECEIPT_REQUIRED'
          });
        }
        if (!approvalStore || typeof deliverCandidateCvReviewButton !== 'function' ||
            typeof delivery.objectKey !== 'string' || !delivery.objectKey) {
          return fail('CANDIDATE_CV_REVIEW_APPROVAL_UNAVAILABLE',{retrySafe:false});
        }
        const approvalId = 'cv-' + crypto.randomUUID();
        const approvalExpiresAt = now + 7 * 24 * 60 * 60 * 1000;
        const approval = await createApproval(approvalStore,{
          approvalId,actorId,taskId:task.taskId,actionId:'candidate.cv.approve',
          targetRef:delivery.objectKey,payloadHash:cvSha256,previewHash:cvSha256,
          stateVersion:1,expiresAt:approvalExpiresAt
        },now);
        if (!approval.ok) return fail('CANDIDATE_CV_REVIEW_APPROVAL_SAVE_FAILED',{retrySafe:true,reason:approval.code});
        const saved = await setTaskPrepared(taskStore, actorId, task.taskId, {
          kind: 'CANDIDATE_CV_DRAFT',
          candidateId: profile.candidateId,
          identityId: profile.identityId,
          quality: prepared.quality,
          cvObjectKey:delivery.objectKey,
          cvSha256,
          candidateProfileUpdatedAt:profile.profileUpdatedAt,
          deliveryReceiptId:delivery.receiptId,
          approvalId,
          approvalStateVersion:1,
          approvalExpiresAt,
          approvalStatus:'PENDING_CANDIDATE_REVIEW'
        });
        if (!saved.ok) {
          await revokeApproval(approvalStore,{actorId,approvalId},now);
          return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
        }
        let reviewDelivery;
        try {
          reviewDelivery = await deliverCandidateCvReviewButton({
            actorId,taskId:task.taskId,cvSha256,
            approvalButtonId:'core:v1:candidate-cv-approve:'+approvalId
          });
        } catch (_) {
          return fail('CANDIDATE_CV_REVIEW_BUTTON_PENDING',{retrySafe:true,task:saved.task});
        }
        if (!reviewDelivery?.ok) return fail('CANDIDATE_CV_REVIEW_BUTTON_PENDING',{
          retrySafe:reviewDelivery?.retrySafe===true,reason:reviewDelivery?.code || 'REVIEW_BUTTON_DELIVERY_UNCONFIRMED',
          task:saved.task
        });
        return {
          ok: true, outcome: 'CV_DRAFT_AWAITING_CANDIDATE_REVIEW', task: saved.task,
          result: { ...prepared, deliveryReceiptId:delivery.receiptId, candidateApprovalRequired:true,
            approvalExpiresAt, approvalButtonDelivered:true }
        };
      }

      if (profile && task.intent === 'JOB_SEEKING' && role) {
        const search = await searchCandidateVacancies({ db, profile, role, location });
        if (!search.ok) return search;
        const saved = await setTaskPrepared(taskStore, actorId, task.taskId, {
          kind: 'CANDIDATE_VACANCY_SEARCH',
          candidateId: profile.candidateId,
          requestedRole: role,
          vacancyIds: search.matches.map((match) => match.vacancy.vacancyId),
          count: search.count
        });
        if (!saved.ok) return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
        return { ok: true, outcome: 'VACANCIES_PREPARED', task: saved.task, result: search };
      }

      const started = await startEmploymentOnboardingJourney({
        journeyStore,
        actorId,
        taskId: task.taskId,
        candidateName: profile?.fullName || profile?.name || '',
        initialRole: role,
        candidateProfile: profile
      });
      if (!started.ok) {
        // A concurrent duplicate dispatcher may have won the unique journey
        // insert. Re-read by the deterministic ID and adopt only the exact task.
        const raced = await getJourney(journeyStore, actorId, deterministicJourneyId);
        if (!raced.ok && raced.code !== 'JOURNEY_NOT_FOUND') {
          return fail('EMPLOYMENT_JOURNEY_LOOKUP_PENDING', { reason: raced.code, retrySafe: true });
        }
        if (raced.ok && raced.journey.status === 'ACTIVE' && raced.journey.taskId === task.taskId) {
          const waiting = await setTaskWaiting(taskStore, actorId, task.taskId, raced.journey.currentQuestion);
          if (!waiting.ok) return fail('EMPLOYMENT_JOURNEY_TASK_LINK_PENDING', {
            journeyId: deterministicJourneyId, reason: waiting.code, retrySafe: true
          });
          return { ok: true, outcome: 'EMPLOYMENT_ONBOARDING_ALREADY_ACTIVE',
            journey: raced.journey, task: waiting.task, replay: true };
        }
        return started;
      }
      const waiting = await setTaskWaiting(taskStore, actorId, task.taskId, started.journey.currentQuestion);
      if (!waiting.ok) {
        return fail('EMPLOYMENT_JOURNEY_TASK_LINK_PENDING', {
          journeyId: started.journey.journeyId,
          reason: waiting.code,
          retrySafe: true
        });
      }
      return {
        ok: true,
        outcome: 'EMPLOYMENT_ONBOARDING_STARTED',
        journey: started.journey,
        task: waiting.task,
        replay: started.replay === true
      };
    },

    async advance({ actorId, journey, answer, evidence = null, inboundEventId = null, now = Date.now() } = {}) {
      if (['employment.application_pack', 'employment.application_pack_correction'].includes(journey?.data?.adapter)) {
        return applicationPacks.advance({ actorId, journey, answer, inboundEventId, now });
      }
      if (!journey || journey.capability !== 'employment.candidate' ||
          journey.data?.adapter !== 'employment.job_seeker_onboarding') {
        return fail('EMPLOYMENT_JOURNEY_NOT_OWNED_BY_ADAPTER');
      }
      const advanced = await advanceEmploymentOnboardingJourney({
        journeyStore,
        journey,
        actorId,
        answer,
        evidence,
        inboundEventId,
        db,
        verifiedPhone:verifiedPhone || actorId,
        now
      });
      if (!advanced.ok) return advanced;

      const task = await getTask(taskStore, actorId, journey.taskId);
      if (!task.ok) return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', { reason: task.code, retrySafe: true });
      if (advanced.outcome === 'EMPLOYMENT_ANSWER_NOT_ACCEPTED') {
        return { ...advanced, task: task.task };
      }

      const completed = advanced.outcome === 'CANDIDATE_PROFILE_SAVED';
      if (completed && task.task.status === 'PREPARED') {
        return { ...advanced, task: task.task, replay: true };
      }
      if (!completed && task.task.status === 'WAITING_FOR_USER_INPUT' &&
          task.task.pendingQuestion?.questionId === advanced.journey.currentQuestion?.questionId) {
        return { ...advanced, task: task.task, replay: true };
      }
      const nextStatus = completed ? 'PREPARED' : 'WAITING_FOR_USER_INPUT';
      const patch = completed
        ? { pendingQuestion: null, preparedActionRef: { kind: 'CANDIDATE_PROFILE_SAVED', candidateId: advanced.candidateId } }
        : { pendingQuestion: advanced.journey.currentQuestion };
      const updated = await transitionTask(taskStore, {
        actorId,
        taskId: journey.taskId,
        expectedVersion: task.task.version,
        nextStatus,
        patch
      }, now);
      if (!updated.ok) {
        return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', {
          journey: advanced.journey,
          reason: updated.code,
          retrySafe: true
        });
      }
      return { ...advanced, task: updated.task };
    },

    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      if (!actorId || !journeyId) return fail('EMPLOYMENT_RECONCILIATION_IDENTITY_REQUIRED');
      const current = await getJourney(journeyStore, actorId, journeyId);
      if (current.ok && ['employment.application_pack', 'employment.application_pack_correction'].includes(current.journey.data?.adapter)) {
        return applicationPacks.reconcile({ actorId, journeyId, now });
      }
      if (!current.ok) return current;
      if (current.journey.capability !== 'employment.candidate' ||
          current.journey.data?.adapter !== 'employment.job_seeker_onboarding') {
        return fail('EMPLOYMENT_RECONCILIATION_JOURNEY_NOT_OWNED');
      }
      if (current.journey.status === 'ACTIVE') {
        const task = await getTask(taskStore, actorId, current.journey.taskId);
        if (!task.ok) return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', { reason: task.code, retrySafe: true });
        const question = current.journey.currentQuestion;
        if (!question) return fail('EMPLOYMENT_ACTIVE_JOURNEY_QUESTION_MISSING', { retrySafe: true });
        if (task.task.status === 'WAITING_FOR_USER_INPUT' &&
            JSON.stringify(task.task.pendingQuestion) === JSON.stringify(question)) {
          return { ok: true, outcome: 'EMPLOYMENT_TASK_STATE_ALREADY_SYNCED', task: task.task, replay: true };
        }
        if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(task.task.status)) {
          return fail('EMPLOYMENT_TASK_STATE_SYNC_CONFLICT', { retrySafe: false });
        }
        const updated = await transitionTask(taskStore, {
          actorId, taskId: current.journey.taskId, expectedVersion: task.task.version,
          nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
        }, now);
        return updated.ok
          ? { ok: true, outcome: 'EMPLOYMENT_TASK_STATE_RECONCILED', task: updated.task }
          : fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', { reason: updated.code, retrySafe: true });
      }
      if (current.journey.status !== 'COMPLETED') {
        return fail('EMPLOYMENT_RECONCILIATION_STATUS_UNSUPPORTED', { retrySafe: false });
      }
      const reconciled = await reconcileEmploymentCandidateProfileSave({
        journeyStore, actorId, journeyId, db, verifiedPhone:verifiedPhone || actorId, now
      });
      if (!reconciled.ok) return reconciled;
      const task = await getTask(taskStore, actorId, reconciled.journey.taskId);
      if (!task.ok) return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', { reason: task.code, retrySafe: true });
      if (task.task.status === 'PREPARED') return { ...reconciled, task: task.task, replay: true };
      const updated = await transitionTask(taskStore, {
        actorId,
        taskId: reconciled.journey.taskId,
        expectedVersion: task.task.version,
        nextStatus: 'PREPARED',
        patch: {
          pendingQuestion: null,
          preparedActionRef: { kind: 'CANDIDATE_PROFILE_SAVED', candidateId: reconciled.candidateId }
        }
      }, now);
      if (!updated.ok) return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', {
        reason: updated.code, retrySafe: true
      });
      return { ...reconciled, task: updated.task };
    }
  });
}
) END");
  try {
    const results = await db.batch([
      db.prepare("UPDATE employment_candidates SET profile_json=?,full_name=?,target_role=?,location=?,updated_at=? WHERE candidate_id=? AND phone_number=? AND updated_at=? AND profile_json=? AND status='ACTIVE'")
        .bind(nextJson,fullName,targetRole,location,now,profile.candidateId,candidate.phone_number,candidate.updated_at,candidate.profile_json),
      guard,
      db.prepare("UPDATE employment_candidate_identities SET profile_json=?,full_name=?,updated_at=? WHERE identity_id=? AND legacy_candidate_id=? AND updated_at=? AND profile_json=? AND status='ACTIVE'")
        .bind(nextJson,fullName,now,profile.identityId,profile.candidateId,identity.updated_at,identity.profile_json),
      guard
    ]);
    if (!Array.isArray(results) || Number(results[0]?.meta?.changes||0)!==1 || Number(results[2]?.meta?.changes||0)!==1) {
      return fail('CANDIDATE_CV_CORRECTION_CONFLICT',{retrySafe:true});
    }
  } catch (_) { return fail('CANDIDATE_CV_CORRECTION_SAVE_FAILED',{retrySafe:true}); }
  return {ok:true,profile:{...nextProfile,candidateId:profile.candidateId,identityId:profile.identityId,
    fullName,name:fullName,phone:'+'+phone,targetRole,location,profileUpdatedAt:now}};
}

async function setTaskWaiting(taskStore, actorId, taskId, question) {
  const found = await getTask(taskStore, actorId, taskId);
  if (!found.ok) return found;
  const task = found.task;
  if (task.status === 'WAITING_FOR_USER_INPUT' &&
      task.pendingQuestion?.questionId === question.questionId &&
      task.pendingQuestion?.text === question.text) {
    return { ok: true, task, replay: true };
  }
  if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(task.status)) {
    return fail('EMPLOYMENT_TASK_NOT_WAITING');
  }
  return transitionTask(taskStore, {
    actorId,
    taskId,
    expectedVersion: task.version,
    nextStatus: 'WAITING_FOR_USER_INPUT',
    patch: { pendingQuestion: question }
  });
}

async function setTaskPrepared(taskStore, actorId, taskId, preparedActionRef) {
  const found = await getTask(taskStore, actorId, taskId);
  if (!found.ok) return found;
  const task = found.task;
  if (task.status === 'PREPARED') return { ok: true, task, replay: true };
  if (task.status !== 'PLANNED') return fail('EMPLOYMENT_TASK_NOT_PREPARABLE');
  return transitionTask(taskStore, {
    actorId,
    taskId,
    expectedVersion: task.version,
    nextStatus: 'PREPARED',
    patch: { preparedActionRef }
  });
}

export function createEmploymentTaskAdapter({ db, journeyStore, taskStore, env, approvalStore, deliverApplicationPack, deliverCandidateCv, deliverCandidateCvReviewButton } = {}) {
  if (!db?.prepare || !journeyStore || !taskStore) {
    throw new TypeError('D1, journey store and task store are required');
  }
  const resolveCandidateProfile = createWhatsAppCandidateProfileResolver({ db });
  const applicationPacks = createApplicationPackJourneyAdapter({ db, journeyStore, taskStore, resolveCandidateProfile,
    resumesStore: env?.RESUMES_KV || env?.USERS_KV, deliverApplicationPack });

  return Object.freeze({
    capabilityId: 'employment.candidate',
    supportedIntents: Object.freeze(['JOB_SEEKING', 'CV_REQUEST', 'APPLICATION_ANSWER_CORRECTION']),

    async start({ actorId, task, now = Date.now() } = {}) {
      if (task?.intent === 'APPLICATION_ANSWER_CORRECTION') {
        return applicationPacks.start({ actorId, task, now });
      }
      if (task?.intent === 'JOB_SEEKING' && Array.isArray(task.entities) &&
          task.entities.some((entity) => entity?.type === 'vacancy_reference')) {
        return applicationPacks.start({ actorId, task, now });
      }
      const expectedCapability = task?.intent === 'CV_REQUEST' ? 'employment.cv' : 'employment.candidate';
      if (typeof actorId !== 'string' || !actorId.trim() ||
          !task || task.actorId !== actorId || !task.taskId ||
          !['JOB_SEEKING', 'CV_REQUEST'].includes(task.intent) ||
          task.capabilityId !== expectedCapability) {
        return fail('INVALID_EMPLOYMENT_TASK');
      }

      const existingTask = await getTask(taskStore, actorId, task.taskId);
      if (!existingTask.ok) return existingTask;
      if (existingTask.task.status === 'PREPARED') {
        const preparedRef = existingTask.task.preparedActionRef;
        if (preparedRef?.kind === 'CANDIDATE_CV_DRAFT' &&
            preparedRef.approvalStatus === 'PENDING_CANDIDATE_REVIEW' &&
            Number.isSafeInteger(preparedRef.approvalExpiresAt) && preparedRef.approvalExpiresAt <= now) {
          return fail('CANDIDATE_CV_REVIEW_EXPIRED',{retrySafe:false});
        }
        if (preparedRef?.kind === 'CANDIDATE_CV_DRAFT' &&
            preparedRef.approvalStatus === 'PENDING_CANDIDATE_REVIEW' &&
            typeof deliverCandidateCvReviewButton === 'function') {
          let reviewDelivery;
          try {
            reviewDelivery = await deliverCandidateCvReviewButton({
              actorId,taskId:task.taskId,cvSha256:preparedRef.cvSha256,
              approvalButtonId:'core:v1:candidate-cv-approve:'+preparedRef.approvalId
            });
          } catch (_) {
            return fail('CANDIDATE_CV_REVIEW_BUTTON_PENDING',{retrySafe:true});
          }
          if (!reviewDelivery?.ok) return fail('CANDIDATE_CV_REVIEW_BUTTON_PENDING',{
            retrySafe:reviewDelivery?.retrySafe===true,reason:reviewDelivery?.code || 'REVIEW_BUTTON_DELIVERY_UNCONFIRMED'
          });
          return {ok:true,outcome:'CV_DRAFT_AWAITING_CANDIDATE_REVIEW',task:existingTask.task,replay:true};
        }
        return { ok: true, outcome: 'EMPLOYMENT_TASK_ALREADY_PREPARED', task: existingTask.task, replay: true };
      }
      if (existingTask.task.status === 'WAITING_FOR_USER_INPUT') {
        const active = await getJourney(journeyStore, actorId, 'employment-' + task.taskId);
        if (active.ok && active.journey.status === 'ACTIVE') {
          return {
            ok: true, outcome: 'EMPLOYMENT_ONBOARDING_ALREADY_ACTIVE',
            journey: active.journey, task: existingTask.task, replay: true
          };
        }
        return fail('EMPLOYMENT_JOURNEY_STATE_REQUIRES_RECONCILIATION', { retrySafe: true });
      }
      if (existingTask.task.status !== 'PLANNED') return fail('EMPLOYMENT_TASK_NOT_STARTABLE');

      // A previous isolate may have created the deterministic journey but died
      // before linking the task. Reuse that exact actor/task-owned journey.
      const deterministicJourneyId = 'employment-' + task.taskId;
      const existingJourney = await getJourney(journeyStore, actorId, deterministicJourneyId);
      if (existingJourney.ok && existingJourney.journey.status === 'ACTIVE' &&
          existingJourney.journey.taskId === task.taskId) {
        const waiting = await setTaskWaiting(taskStore, actorId, task.taskId, existingJourney.journey.currentQuestion);
        if (!waiting.ok) return fail('EMPLOYMENT_JOURNEY_TASK_LINK_PENDING', {
          journeyId: deterministicJourneyId, reason: waiting.code, retrySafe: true
        });
        return { ok: true, outcome: 'EMPLOYMENT_ONBOARDING_ALREADY_ACTIVE',
          journey: existingJourney.journey, task: waiting.task, replay: true };
      }
      if (existingJourney.ok) return fail('EMPLOYMENT_JOURNEY_STATE_REQUIRES_RECONCILIATION', { retrySafe: true });
      if (existingJourney.code !== 'JOURNEY_NOT_FOUND') {
        return fail('EMPLOYMENT_JOURNEY_LOOKUP_PENDING', { reason: existingJourney.code, retrySafe: true });
      }

      let profile = null;
      try { profile = await resolveCandidateProfile(actorId); }
      catch (_) {
        return fail('CANDIDATE_IDENTITY_LOOKUP_FAILED', { retrySafe: true });
      }

      const role = taskEntity(task, 'role') || text(profile?.targetRole, 120);
      const location = taskEntity(task, 'location') || text(profile?.location, 120);

      if (profile && task.intent === 'CV_REQUEST') {
        const operation = taskEntity(task,'operation').toUpperCase();
        if (operation === 'UPDATE_SECTION') {
          if (Array.isArray(task.missing) && task.missing.length) {
            return fail('CANDIDATE_CV_CORRECTION_DETAILS_REQUIRED',{missing:task.missing});
          }
          if (!assertWriteOwnership) return fail('CANDIDATE_CV_CORRECTION_OWNERSHIP_REQUIRED');
          try { await assertWriteOwnership(); } catch (_) {
            return fail('WHATSAPP_SENDER_OWNERSHIP_LOST',{retrySafe:true});
          }
          const corrected = await applyCandidateCvCorrection({
            db,profile,actorId,taskId:task.taskId,section:taskEntity(task,'section'),
            fieldName:taskEntity(task,'field'),change:taskEntity(task,'change',2000),now
          });
          if (!corrected.ok) return corrected;
          profile = corrected.profile;
          if (typeof taskStore.listByActor === 'function') {
            const priorTasks = await taskStore.listByActor(actorId);
            for (const prior of priorTasks || []) {
              if (prior.taskId === task.taskId || prior.status !== 'PREPARED' ||
                  prior.preparedActionRef?.kind !== 'CANDIDATE_CV_DRAFT' ||
                  prior.preparedActionRef?.approvalStatus !== 'PENDING_CANDIDATE_REVIEW') continue;
              if (prior.preparedActionRef.approvalId) {
                await revokeApproval(approvalStore,{actorId,approvalId:prior.preparedActionRef.approvalId},now);
              }
              const cancelled = await transitionTask(taskStore,{actorId,taskId:prior.taskId,
                expectedVersion:prior.version,nextStatus:'CANCELLED',patch:{}},now);
              if (!cancelled.ok && cancelled.code !== 'TASK_VERSION_CONFLICT') {
                return fail('CANDIDATE_CV_OLDER_REVIEW_INVALIDATION_PENDING',{retrySafe:true});
              }
            }
          }
        } else if (!['CREATE_DRAFT','REGENERATE_DRAFT'].includes(operation)) {
          return fail('CANDIDATE_CV_OPERATION_UNSUPPORTED');
        }
        const prepared = prepareCandidateCv({ profile, version: 'master' });
        if (!prepared.ok) return prepared;
        const cvSha256 = await sha256Hex(prepared.cv.text);
        if (typeof deliverCandidateCv !== 'function') {
          return fail('CANDIDATE_CV_DELIVERY_UNAVAILABLE', { retrySafe:true });
        }
        let delivery;
        try {
          delivery = await deliverCandidateCv({
            actorId,taskId:task.taskId,profile,cv:prepared.cv,cvSha256,quality:prepared.quality
          });
        } catch (_) {
          return fail('CANDIDATE_CV_DELIVERY_PENDING', { retrySafe:true });
        }
        if (!delivery?.ok || typeof delivery.receiptId !== 'string' || !delivery.receiptId ||
            delivery.cvSha256 !== cvSha256) {
          return fail('CANDIDATE_CV_DELIVERY_PENDING', {
            retrySafe:delivery?.retrySafe === true,reason:delivery?.code || 'DELIVERY_RECEIPT_REQUIRED'
          });
        }
        if (!approvalStore || typeof deliverCandidateCvReviewButton !== 'function' ||
            typeof delivery.objectKey !== 'string' || !delivery.objectKey) {
          return fail('CANDIDATE_CV_REVIEW_APPROVAL_UNAVAILABLE',{retrySafe:false});
        }
        const approvalId = 'cv-' + crypto.randomUUID();
        const approvalExpiresAt = now + 7 * 24 * 60 * 60 * 1000;
        const approval = await createApproval(approvalStore,{
          approvalId,actorId,taskId:task.taskId,actionId:'candidate.cv.approve',
          targetRef:delivery.objectKey,payloadHash:cvSha256,previewHash:cvSha256,
          stateVersion:1,expiresAt:approvalExpiresAt
        },now);
        if (!approval.ok) return fail('CANDIDATE_CV_REVIEW_APPROVAL_SAVE_FAILED',{retrySafe:true,reason:approval.code});
        const saved = await setTaskPrepared(taskStore, actorId, task.taskId, {
          kind: 'CANDIDATE_CV_DRAFT',
          candidateId: profile.candidateId,
          identityId: profile.identityId,
          quality: prepared.quality,
          cvObjectKey:delivery.objectKey,
          cvSha256,
          candidateProfileUpdatedAt:profile.profileUpdatedAt,
          deliveryReceiptId:delivery.receiptId,
          approvalId,
          approvalStateVersion:1,
          approvalExpiresAt,
          approvalStatus:'PENDING_CANDIDATE_REVIEW'
        });
        if (!saved.ok) {
          await revokeApproval(approvalStore,{actorId,approvalId},now);
          return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
        }
        let reviewDelivery;
        try {
          reviewDelivery = await deliverCandidateCvReviewButton({
            actorId,taskId:task.taskId,cvSha256,
            approvalButtonId:'core:v1:candidate-cv-approve:'+approvalId
          });
        } catch (_) {
          return fail('CANDIDATE_CV_REVIEW_BUTTON_PENDING',{retrySafe:true,task:saved.task});
        }
        if (!reviewDelivery?.ok) return fail('CANDIDATE_CV_REVIEW_BUTTON_PENDING',{
          retrySafe:reviewDelivery?.retrySafe===true,reason:reviewDelivery?.code || 'REVIEW_BUTTON_DELIVERY_UNCONFIRMED',
          task:saved.task
        });
        return {
          ok: true, outcome: 'CV_DRAFT_AWAITING_CANDIDATE_REVIEW', task: saved.task,
          result: { ...prepared, deliveryReceiptId:delivery.receiptId, candidateApprovalRequired:true,
            approvalExpiresAt, approvalButtonDelivered:true }
        };
      }

      if (profile && task.intent === 'JOB_SEEKING' && role) {
        const search = await searchCandidateVacancies({ db, profile, role, location });
        if (!search.ok) return search;
        const saved = await setTaskPrepared(taskStore, actorId, task.taskId, {
          kind: 'CANDIDATE_VACANCY_SEARCH',
          candidateId: profile.candidateId,
          requestedRole: role,
          vacancyIds: search.matches.map((match) => match.vacancy.vacancyId),
          count: search.count
        });
        if (!saved.ok) return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
        return { ok: true, outcome: 'VACANCIES_PREPARED', task: saved.task, result: search };
      }

      const started = await startEmploymentOnboardingJourney({
        journeyStore,
        actorId,
        taskId: task.taskId,
        candidateName: profile?.fullName || profile?.name || '',
        initialRole: role,
        candidateProfile: profile
      });
      if (!started.ok) {
        // A concurrent duplicate dispatcher may have won the unique journey
        // insert. Re-read by the deterministic ID and adopt only the exact task.
        const raced = await getJourney(journeyStore, actorId, deterministicJourneyId);
        if (!raced.ok && raced.code !== 'JOURNEY_NOT_FOUND') {
          return fail('EMPLOYMENT_JOURNEY_LOOKUP_PENDING', { reason: raced.code, retrySafe: true });
        }
        if (raced.ok && raced.journey.status === 'ACTIVE' && raced.journey.taskId === task.taskId) {
          const waiting = await setTaskWaiting(taskStore, actorId, task.taskId, raced.journey.currentQuestion);
          if (!waiting.ok) return fail('EMPLOYMENT_JOURNEY_TASK_LINK_PENDING', {
            journeyId: deterministicJourneyId, reason: waiting.code, retrySafe: true
          });
          return { ok: true, outcome: 'EMPLOYMENT_ONBOARDING_ALREADY_ACTIVE',
            journey: raced.journey, task: waiting.task, replay: true };
        }
        return started;
      }
      const waiting = await setTaskWaiting(taskStore, actorId, task.taskId, started.journey.currentQuestion);
      if (!waiting.ok) {
        return fail('EMPLOYMENT_JOURNEY_TASK_LINK_PENDING', {
          journeyId: started.journey.journeyId,
          reason: waiting.code,
          retrySafe: true
        });
      }
      return {
        ok: true,
        outcome: 'EMPLOYMENT_ONBOARDING_STARTED',
        journey: started.journey,
        task: waiting.task,
        replay: started.replay === true
      };
    },

    async advance({ actorId, journey, answer, evidence = null, inboundEventId = null, now = Date.now() } = {}) {
      if (['employment.application_pack', 'employment.application_pack_correction'].includes(journey?.data?.adapter)) {
        return applicationPacks.advance({ actorId, journey, answer, inboundEventId, now });
      }
      if (!journey || journey.capability !== 'employment.candidate' ||
          journey.data?.adapter !== 'employment.job_seeker_onboarding') {
        return fail('EMPLOYMENT_JOURNEY_NOT_OWNED_BY_ADAPTER');
      }
      const advanced = await advanceEmploymentOnboardingJourney({
        journeyStore,
        journey,
        actorId,
        answer,
        evidence,
        inboundEventId,
        db,
        now
      });
      if (!advanced.ok) return advanced;

      const task = await getTask(taskStore, actorId, journey.taskId);
      if (!task.ok) return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', { reason: task.code, retrySafe: true });
      if (advanced.outcome === 'EMPLOYMENT_ANSWER_NOT_ACCEPTED') {
        return { ...advanced, task: task.task };
      }

      const completed = advanced.outcome === 'CANDIDATE_PROFILE_SAVED';
      if (completed && task.task.status === 'PREPARED') {
        return { ...advanced, task: task.task, replay: true };
      }
      if (!completed && task.task.status === 'WAITING_FOR_USER_INPUT' &&
          task.task.pendingQuestion?.questionId === advanced.journey.currentQuestion?.questionId) {
        return { ...advanced, task: task.task, replay: true };
      }
      const nextStatus = completed ? 'PREPARED' : 'WAITING_FOR_USER_INPUT';
      const patch = completed
        ? { pendingQuestion: null, preparedActionRef: { kind: 'CANDIDATE_PROFILE_SAVED', candidateId: advanced.candidateId } }
        : { pendingQuestion: advanced.journey.currentQuestion };
      const updated = await transitionTask(taskStore, {
        actorId,
        taskId: journey.taskId,
        expectedVersion: task.task.version,
        nextStatus,
        patch
      }, now);
      if (!updated.ok) {
        return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', {
          journey: advanced.journey,
          reason: updated.code,
          retrySafe: true
        });
      }
      return { ...advanced, task: updated.task };
    },

    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      if (!actorId || !journeyId) return fail('EMPLOYMENT_RECONCILIATION_IDENTITY_REQUIRED');
      const current = await getJourney(journeyStore, actorId, journeyId);
      if (current.ok && ['employment.application_pack', 'employment.application_pack_correction'].includes(current.journey.data?.adapter)) {
        return applicationPacks.reconcile({ actorId, journeyId, now });
      }
      if (!current.ok) return current;
      if (current.journey.capability !== 'employment.candidate' ||
          current.journey.data?.adapter !== 'employment.job_seeker_onboarding') {
        return fail('EMPLOYMENT_RECONCILIATION_JOURNEY_NOT_OWNED');
      }
      if (current.journey.status === 'ACTIVE') {
        const task = await getTask(taskStore, actorId, current.journey.taskId);
        if (!task.ok) return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', { reason: task.code, retrySafe: true });
        const question = current.journey.currentQuestion;
        if (!question) return fail('EMPLOYMENT_ACTIVE_JOURNEY_QUESTION_MISSING', { retrySafe: true });
        if (task.task.status === 'WAITING_FOR_USER_INPUT' &&
            JSON.stringify(task.task.pendingQuestion) === JSON.stringify(question)) {
          return { ok: true, outcome: 'EMPLOYMENT_TASK_STATE_ALREADY_SYNCED', task: task.task, replay: true };
        }
        if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(task.task.status)) {
          return fail('EMPLOYMENT_TASK_STATE_SYNC_CONFLICT', { retrySafe: false });
        }
        const updated = await transitionTask(taskStore, {
          actorId, taskId: current.journey.taskId, expectedVersion: task.task.version,
          nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
        }, now);
        return updated.ok
          ? { ok: true, outcome: 'EMPLOYMENT_TASK_STATE_RECONCILED', task: updated.task }
          : fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', { reason: updated.code, retrySafe: true });
      }
      if (current.journey.status !== 'COMPLETED') {
        return fail('EMPLOYMENT_RECONCILIATION_STATUS_UNSUPPORTED', { retrySafe: false });
      }
      const reconciled = await reconcileEmploymentCandidateProfileSave({
        journeyStore, actorId, journeyId, db, now
      });
      if (!reconciled.ok) return reconciled;
      const task = await getTask(taskStore, actorId, reconciled.journey.taskId);
      if (!task.ok) return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', { reason: task.code, retrySafe: true });
      if (task.task.status === 'PREPARED') return { ...reconciled, task: task.task, replay: true };
      const updated = await transitionTask(taskStore, {
        actorId,
        taskId: reconciled.journey.taskId,
        expectedVersion: task.task.version,
        nextStatus: 'PREPARED',
        patch: {
          pendingQuestion: null,
          preparedActionRef: { kind: 'CANDIDATE_PROFILE_SAVED', candidateId: reconciled.candidateId }
        }
      }, now);
      if (!updated.ok) return fail('EMPLOYMENT_TASK_STATE_SYNC_PENDING', {
        reason: updated.code, retrySafe: true
      });
      return { ...reconciled, task: updated.task };
    }
  });
}
