/**
 * Durable Core 2.0 application-pack preparation journey.
 *
 * Keeps vacancy-specific CV/cover-letter data, employer screening answers,
 * answer corrections and candidate review inside the versioned D1 journey.
 * This adapter prepares only; it never submits or contacts an employer.
 */
import {
  buildApplicationPack,
  recordApplicationPackAnswer,
  correctApplicationPackAnswer,
  resolveApplicationPackQuestion
} from '../../employment/professionalCareer.js';
import { createWhatsAppCandidateProfileResolver } from './whatsappCandidateIdentity.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';
import { createJourney, getJourney, advanceJourney } from '../journeys/journeyManager.js';

const ADAPTER = 'employment.application_pack';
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
      text: 'Have you inspected the tailored CV, cover letter and every employer answer for this specific vacancy? Reply YES only when you have checked them, or NO if you need more time.',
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

async function setTaskWaiting(taskStore, actorId, taskId, pendingQuestion, now) {
  const found = await getTask(taskStore, actorId, taskId);
  if (!found.ok) return found;
  if (found.task.status === 'WAITING_FOR_USER_INPUT' &&
      found.task.pendingQuestion?.questionId === pendingQuestion.questionId) {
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

export function resolveApplicationPackAnswerSchema(journey) {
  if (!journey || journey.capability !== 'employment.candidate' ||
      journey.data?.adapter !== ADAPTER || !isRecord(journey.data.pack)) return null;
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
      return contract?.type === 'free_text' && answer.length <= 2000;
    }
  });
}

export function createApplicationPackJourneyAdapter({ db, journeyStore, taskStore, resolveCandidateProfile } = {}) {
  if (!db?.prepare || !journeyStore || !taskStore) {
    throw new TypeError('D1, journey store and task store are required');
  }
  const resolveProfile = typeof resolveCandidateProfile === 'function'
    ? resolveCandidateProfile
    : createWhatsAppCandidateProfileResolver({ db });

  return Object.freeze({
    async start({ actorId, task, now = Date.now() } = {}) {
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
      const pack = buildApplicationPack(profile, vacancy, {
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
          profile,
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

    async advance({ actorId, journey, answer, inboundEventId = null, now = Date.now() } = {}) {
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
          const exactAnswers = Object.fromEntries((pack.screeningAnswers || [])
            .filter((item) => item?.question && item?.answer)
            .map((item) => [item.question, item.answer]));
          const refreshed = buildApplicationPack({
            ...refreshedProfile,
            leverAnswers: { ...(refreshedProfile.leverAnswers || {}), ...exactAnswers }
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
          data.profile = refreshedProfile;
          data.pack = refreshed;
          pack = refreshed;
          const missing = Array.isArray(pack.missingCandidateInput) ? pack.missingCandidateInput : [];
          if (pack.readyForSubmission !== true || missing.length) {
            return fail('APPLICATION_PACK_INCOMPLETE', { missing });
          }
          data.reviewedAt = now;
          data.stage = 'REVIEWED_NOT_SUBMITTED';
          nextQuestion = {
            questionId: 'application:reviewed',
            text: 'Your application pack is reviewed and complete. Nothing has been submitted. Submission requires a separate, explicit approval for this vacancy.',
            answerContract: { type: 'choice', values: ['understood'] }
          };
          outcome = 'APPLICATION_PACK_REVIEWED_NOT_SUBMITTED';
        }
      } else if (stage === 'REVIEWED_NOT_SUBMITTED') {
        if (clean(answer, 30).toLowerCase() !== 'understood') return fail('APPLICATION_REVIEW_ACKNOWLEDGEMENT_REQUIRED');
        // The journey ends at a safe preparation boundary. Submission is not
        // wired here and cannot be inferred from a review acknowledgement.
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
      if (advanced.replay) return { ok: true, replay: true, outcome: 'APPLICATION_ANSWER_ALREADY_RECORDED', journey: advanced.journey };
      const task = await getTask(taskStore, actorId, journey.taskId);
      if (!task.ok) return fail('APPLICATION_TASK_STATE_SYNC_PENDING', { reason: task.code, retrySafe: true });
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
