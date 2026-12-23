/**
 * Candidate-facing employment onboarding on the Core 2.0 durable journey.
 *
 * The existing interview engine is reused as a deterministic transition engine,
 * but its transient KV state is held inside the Core 2.0 journey record instead.
 * This prevents a second, competing onboarding state from being created.
 */
import {
  CoreJobSeekerOnboardingCoordinator,
  getJobSeekerCurrentQuestion,
  getJobSeekerAnswerContract,
  getWorkHistoryInterviewQuestion
} from '../../core/adapters/jobSeekerOnboardingCoordinator.js';
import { EmploymentCandidateJourneyCoordinator } from './employmentCandidateJourneyCoordinator.js';
import { createWhatsAppCandidateProfileResolver } from './whatsappCandidateIdentity.js';
import {
  advanceJourney,
  createJourney,
  getJourney,
  updateJourneyData
} from '../journeys/journeyManager.js';

const ADAPTER = 'employment.job_seeker_onboarding';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function currentStep(state) {
  return typeof state?.step === 'string' && state.step ? state.step : 'AWAITING_INTENT';
}

export function getMissingCandidateProfileStep(profile = {}) {
  if (!String(profile.name || profile.fullName || '').trim()) return 'CORE_AWAITING_NAME';
  if (!String(profile.targetRole || profile.intent || '').trim()) return 'AWAITING_INTENT';
  if (!String(profile.locationAndTransport || '').split(';')[0].trim()) return 'CONSTRAINT_LOCATION';
  return null;
}

function questionText(state, fallback = '') {
  const step = currentStep(state);
  if (step === 'CORE_AWAITING_NAME') return 'What name should appear on your CV?';
  if (step === 'WORK_HISTORY_INTERVIEW') return getWorkHistoryInterviewQuestion(state) || fallback;
  return getJobSeekerCurrentQuestion(step) || fallback;
}

function questionId(state) {
  const step = currentStep(state);
  const interview = state?.data?.workHistoryInterview;
  if (step === 'WORK_HISTORY_INTERVIEW') {
    const item = interview?.questions?.[interview?.index || 0];
    return 'employment:' + step + ':' + String(interview?.index || 0) + ':' + String(item?.field || 'question');
  }
  return 'employment:' + step;
}

function answerContract(state) {
  const step = currentStep(state);
  if (step === 'CORE_AWAITING_NAME') return { type: 'free_text', maxLength: 160 };
  if (step === 'AWAITING_CV_UPLOAD') return { type: 'choice', values: ['skip'] };
  return getJobSeekerAnswerContract(step);
}

export function resolveEmploymentOnboardingAnswerSchema(journey) {
  if (!journey || journey.capability !== 'employment.candidate' ||
      journey.data?.adapter !== ADAPTER || !isRecord(journey.data.onboardingState)) return null;
  const state = journey.data.onboardingState;
  const step = currentStep(state);
  const contract = answerContract(state);
  return Object.freeze({
    contract,
    validate(value) {
      if (typeof value !== 'string') return false;
      const answer = value.trim();
      if (!answer || answer.length > 1000) return false;
      if (step === 'CORE_AWAITING_NAME') return answer.length <= 160;
      if (step === 'EMAIL') return /^(skip|none|prefer not to disclose)$/i.test(answer) ||
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answer);
      if (contract?.type === 'choice') {
        return Array.isArray(contract.values) && contract.values.includes(answer.toLowerCase());
      }
      return contract?.type === 'free_text';
    }
  });
}

export async function startEmploymentOnboardingJourney({
  journeyStore,
  actorId,
  taskId,
  candidateName = '',
  initialRole = '',
  candidateProfile = null,
  now = Date.now()
} = {}) {
  if (typeof actorId !== 'string' || !actorId.trim() ||
      typeof taskId !== 'string' || !taskId.trim()) return fail('INVALID_EMPLOYMENT_JOURNEY_OWNER');
  if (!journeyStore || typeof journeyStore.insert !== 'function') return fail('JOURNEY_STORE_UNAVAILABLE');

  const role = typeof initialRole === 'string' ? initialRole.trim().slice(0, 120) : '';
  const seed = isRecord(candidateProfile) ? structuredClone(candidateProfile) : {};
  const name = (typeof candidateName === 'string' ? candidateName.trim() : '') ||
    String(seed.fullName || seed.name || '').trim();
  const data = { ...seed };
  if (name) data.name = name.slice(0, 160);
  if (role) {
    data.intent = role;
    data.targetRole = role;
  }
  const hasRole = Boolean(String(data.targetRole || data.intent || '').trim());
  const state = {
    step: !name ? 'CORE_AWAITING_NAME' : hasRole ? 'AWAITING_CV' : 'AWAITING_INTENT',
    data
  };
  const id = 'employment-' + taskId;
  const question = {
    questionId: questionId(state),
    text: questionText(state),
    answerContract: answerContract(state)
  };
  const input = {
    actorId,
    journeyId: id,
    taskId,
    capability: 'employment.candidate',
    currentQuestion: question,
    data: { adapter: ADAPTER, onboardingState: state }
  };

  const created = await createJourney(journeyStore, input, now);
  if (created.ok) return created;
  if (created.code !== 'JOURNEY_ALREADY_EXISTS') return created;

  const existing = await getJourney(journeyStore, actorId, id);
  if (!existing.ok) return existing;
  if (existing.journey.taskId !== taskId ||
      existing.journey.capability !== 'employment.candidate' ||
      existing.journey.data?.adapter !== ADAPTER) {
    return fail('EMPLOYMENT_JOURNEY_IDENTITY_CONFLICT');
  }
  return { ok: true, journey: existing.journey, replay: true };
}

/**
 * Apply one already-interpreted answer to the existing onboarding state machine.
 * State is held in memory only for this call; the returned nextData is committed
 * with the journey's version-CAS update by advanceEmploymentOnboardingJourney.
 */
export async function prepareEmploymentOnboardingAnswer({
  journey,
  actorId,
  answer,
  db
} = {}) {
  if (!journey || journey.capability !== 'employment.candidate' ||
      journey.data?.adapter !== ADAPTER || !isRecord(journey.data.onboardingState)) {
    return fail('EMPLOYMENT_JOURNEY_NOT_OWNED_BY_ADAPTER');
  }
  if (typeof actorId !== 'string' || actorId !== journey.actorId) return fail('EMPLOYMENT_ACTOR_MISMATCH');

  const schema = resolveEmploymentOnboardingAnswerSchema(journey);
  if (!schema || !schema.validate(answer)) return fail('EMPLOYMENT_ANSWER_REJECTED');

  const state = structuredClone(journey.data.onboardingState);
  if (currentStep(state) === 'CORE_AWAITING_NAME') {
    state.data ||= {};
    state.data.name = answer.trim();
    state.step = String(state.data.targetRole || state.data.intent || '').trim() ? 'AWAITING_CV' : 'AWAITING_INTENT';
    const nextQuestion = {
      questionId: questionId(state),
      text: questionText(state),
      answerContract: answerContract(state)
    };
    return {
      ok: true,
      completed: false,
      nextQuestion,
      nextData: { adapter: ADAPTER, onboardingState: state }
    };
  }

  const engine = new CoreJobSeekerOnboardingCoordinator(null);
  const key = 'job_onboard:' + actorId;
  engine.inMemoryStates.set(key, state);
  let response;
  try {
    response = await engine.handleJobSeekerMessage(actorId, answer);
  } catch (_) {
    return fail('EMPLOYMENT_ONBOARDING_TRANSITION_FAILED');
  }
  const nextState = await engine.getOnboardingState(actorId);

  if (response?.completed === true || response?.profileUpdateCompleted === true) {
    const candidateProfile = nextState.data || {};
    // Match the persistence contract before committing COMPLETED. A profile
    // that cannot pass upsertCandidate must remain an active, answerable journey.
    const requiredStep = getMissingCandidateProfileStep(candidateProfile);
    if (requiredStep) {
      nextState.step = requiredStep;
      const nextQuestion = {
        questionId: questionId(nextState),
        text: questionText(nextState),
        answerContract: answerContract(nextState)
      };
      return {
        ok: true,
        completed: false,
        accepted: true,
        nextQuestion,
        nextData: { adapter: ADAPTER, onboardingState: nextState },
        message: 'I still need one required detail before I can save your candidate profile.'
      };
    }
    return {
      ok: true,
      completed: true,
      candidateProfile,
      nextQuestion: null,
      nextData: {
        adapter: ADAPTER,
        onboardingState: nextState,
        candidateProfile,
        candidateProfileSaved: false
      },
      message: response.text || 'Your candidate profile is ready to be saved.'
    };
  }

  const text = String(response?.text || questionText(nextState));
  const nextQuestion = {
    questionId: questionId(nextState),
    text,
    answerContract: answerContract(nextState)
  };
  // The legacy engine also handles greetings, pause commands and invalid
  // answers by returning the same pending question. Those are not accepted
  // answers in Core 2.0: do not record evidence or advance the durable journey.
  if (nextQuestion.questionId === journey.currentQuestion?.questionId) {
    return { ok: true, accepted: false, completed: false, nextQuestion };
  }
  return {
    ok: true,
    accepted: true,
    completed: false,
    nextQuestion,
    nextData: { adapter: ADAPTER, onboardingState: nextState }
  };
}

export async function advanceEmploymentOnboardingJourney({
  journeyStore,
  journey,
  actorId,
  answer,
  evidence = null,
  inboundEventId = null,
  db,
  verifiedPhone = null,
  now = Date.now()
} = {}) {
  if (typeof inboundEventId === 'string' && inboundEventId.trim() &&
      Array.isArray(journey?.confirmedAnswers) &&
      journey.confirmedAnswers.some((item) => item?.inboundEventId === inboundEventId)) {
    if (journey.status === 'COMPLETED' && journey.data?.candidateProfileSaved === true) {
      return {
        ok: true, outcome: 'CANDIDATE_PROFILE_SAVED', journey,
        candidateId: journey.data.candidateId || null, replay: true
      };
    }
    if (journey.status === 'COMPLETED') {
      return fail('CANDIDATE_PROFILE_SAVE_PENDING', { journey, retrySafe: true, replay: true });
    }
    return {
      ok: true, outcome: 'EMPLOYMENT_QUESTION_ALREADY_APPLIED',
      journey, replay: true
    };
  }
  const prepared = await prepareEmploymentOnboardingAnswer({ journey, actorId, answer, db });
  if (!prepared.ok) return prepared;
  if (prepared.accepted === false) {
    return {
      ok: true,
      outcome: 'EMPLOYMENT_ANSWER_NOT_ACCEPTED',
      journey,
      nextQuestion: prepared.nextQuestion,
      message: prepared.nextQuestion?.text || journey.currentQuestion?.text
    };
  }
  const schema = resolveEmploymentOnboardingAnswerSchema(journey);
  const advanced = await advanceJourney(journeyStore, {
    actorId,
    journeyId: journey.journeyId,
    expectedVersion: journey.version,
    questionId: journey.currentQuestion?.questionId,
    answer,
    answerEvidence: evidence,
    inboundEventId,
    validateAnswer: (value) => schema?.validate(value) === true,
    nextQuestion: prepared.nextQuestion,
    nextData: prepared.nextData
  }, now);
  if (!advanced.ok) return advanced;

  if (prepared.completed) {
    if (!db || typeof db.prepare !== 'function') {
      return fail('CANDIDATE_PROFILE_SAVE_PENDING', {
        journey: advanced.journey, retrySafe: true
      });
    }
    const candidatePhone = journey.data?.legacySource?.verifiedPhone || verifiedPhone || actorId;
    let saved;
    try {
      saved = await new EmploymentCandidateJourneyCoordinator(db).upsertCandidate({
        phone: candidatePhone,
        name: prepared.candidateProfile?.name || prepared.candidateProfile?.fullName,
        profile: prepared.candidateProfile || {}
      });
    } catch (_) {
      return fail('CANDIDATE_PROFILE_SAVE_PENDING', {
        journey: advanced.journey, retrySafe: true
      });
    }
    if (!saved?.success) {
      return fail('CANDIDATE_PROFILE_SAVE_PENDING', {
        journey: advanced.journey,
        reason: saved?.status || 'UNKNOWN',
        missing: saved?.missing || [],
        retrySafe: true
      });
    }
    let identityProfile;
    try {
      identityProfile = await createWhatsAppCandidateProfileResolver({ db })(candidatePhone);
    } catch (_) {
      return fail('CANDIDATE_IDENTITY_LINK_PENDING', {
        journey: advanced.journey, candidateId: saved.candidateId, retrySafe: true
      });
    }
    if (!identityProfile) {
      return fail('CANDIDATE_IDENTITY_LINK_PENDING', {
        journey: advanced.journey, candidateId: saved.candidateId, retrySafe: true
      });
    }
    const recorded = await updateJourneyData(journeyStore, {
      actorId,
      journeyId: advanced.journey.journeyId,
      expectedVersion: advanced.journey.version,
      data: {
        ...advanced.journey.data,
        candidateId: saved.candidateId,
        identityId: identityProfile.identityId,
        candidateProfileSaved: true
      }
    }, now);
    if (!recorded.ok) {
      return fail('CANDIDATE_PROFILE_SAVE_RECORD_PENDING', {
        journey: advanced.journey,
        candidateId: saved.candidateId,
        retrySafe: true
      });
    }
    return {
      ok: true,
      outcome: 'CANDIDATE_PROFILE_SAVED',
      journey: recorded.journey,
      candidateId: saved.candidateId,
      message: prepared.message || 'Your candidate profile has been saved.',
      answerEvidence: evidence
    };
  }

  return {
    ok: true,
    outcome: 'EMPLOYMENT_QUESTION_ADVANCED',
    journey: advanced.journey,
    candidateId: null,
    message: null,
    answerEvidence: evidence
  };
}

export async function reconcileEmploymentCandidateProfileSave({
  journeyStore,
  actorId,
  journeyId,
  db,
  verifiedPhone = null,
  now = Date.now()
} = {}) {
  const found = await getJourney(journeyStore, actorId, journeyId);
  if (!found.ok) return found;
  const journey = found.journey;
  if (journey.status !== 'COMPLETED' || journey.data?.adapter !== ADAPTER ||
      journey.data?.candidateProfileSaved === true || !isRecord(journey.data?.candidateProfile)) {
    return fail('CANDIDATE_PROFILE_SAVE_NOT_PENDING');
  }
  if (!db || typeof db.prepare !== 'function') return fail('CANDIDATE_PROFILE_STORE_UNAVAILABLE');
  const candidatePhone = journey.data?.legacySource?.verifiedPhone || verifiedPhone || actorId;
  let saved;
  try {
    saved = await new EmploymentCandidateJourneyCoordinator(db).upsertCandidate({
      phone: candidatePhone,
      name: journey.data.candidateProfile.name || journey.data.candidateProfile.fullName,
      profile: journey.data.candidateProfile
    });
  } catch (_) {
    return fail('CANDIDATE_PROFILE_SAVE_PENDING', { retrySafe: true });
  }
  if (!saved?.success) {
    return fail('CANDIDATE_PROFILE_SAVE_PENDING', {
      reason: saved?.status || 'UNKNOWN',
      missing: saved?.missing || [],
      retrySafe: true
    });
  }
  let identityProfile;
  try {
    identityProfile = await createWhatsAppCandidateProfileResolver({ db })(candidatePhone);
  } catch (_) {
    return fail('CANDIDATE_IDENTITY_LINK_PENDING', { candidateId: saved.candidateId, retrySafe: true });
  }
  if (!identityProfile) {
    return fail('CANDIDATE_IDENTITY_LINK_PENDING', { candidateId: saved.candidateId, retrySafe: true });
  }
  const recorded = await updateJourneyData(journeyStore, {
    actorId,
    journeyId,
    expectedVersion: journey.version,
    data: {
      ...journey.data,
      candidateId: saved.candidateId,
      identityId: identityProfile.identityId,
      candidateProfileSaved: true
    }
  }, now);
  if (!recorded.ok) return fail('CANDIDATE_PROFILE_SAVE_RECORD_PENDING', {
    candidateId: saved.candidateId, retrySafe: true
  });
  return { ok: true, outcome: 'CANDIDATE_PROFILE_SAVED', journey: recorded.journey, candidateId: saved.candidateId };
}
