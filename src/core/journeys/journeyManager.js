/**
 * Core 2.0 durable journey state machine.
 * The store is an injected persistence adapter; state is never mutated in place.
 */

const ACTIVE = 'ACTIVE';
const PARKED = 'PARKED';
const COMPLETED = 'COMPLETED';
const CANCELLED = 'CANCELLED';

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (code) => ({ ok: false, code });

function validQuestion(question) {
  return isRecord(question) &&
    typeof question.questionId === 'string' && question.questionId.trim() &&
    typeof question.text === 'string' && question.text.trim() &&
    isRecord(question.answerContract);
}

function validJourneyInput(input) {
  return isRecord(input) &&
    typeof input.actorId === 'string' && input.actorId.trim() &&
    typeof input.journeyId === 'string' && input.journeyId.trim() &&
    typeof input.taskId === 'string' && input.taskId.trim() &&
    typeof input.capability === 'string' && input.capability.trim() &&
    validQuestion(input.currentQuestion) &&
    (input.data === undefined || isRecord(input.data));
}

async function persistTransition(store, current, next) {
  const saved = await store.compareAndSwap(
    current.actorId,
    current.journeyId,
    current.version,
    next
  );
  return saved ? { ok: true, journey: next } : fail('JOURNEY_VERSION_CONFLICT');
}

export async function createJourney(store, input, now = Date.now()) {
  if (!store || typeof store.insert !== 'function') return fail('JOURNEY_STORE_UNAVAILABLE');
  if (!validJourneyInput(input)) return fail('INVALID_JOURNEY_INPUT');

  const record = {
    schemaVersion: 1,
    journeyId: input.journeyId,
    actorId: input.actorId,
    taskId: input.taskId,
    capability: input.capability,
    status: ACTIVE,
    version: 1,
    currentQuestion: structuredClone(input.currentQuestion),
    questionIssuedAt: now,
    data: input.data === undefined ? {} : structuredClone(input.data),
    confirmedAnswers: [],
    pendingAction: input.pendingAction ? structuredClone(input.pendingAction) : null,
    interruptedByTaskId: null,
    createdAt: now,
    updatedAt: now
  };

  try {
    const inserted = await store.insert(record);
    return inserted ? { ok: true, journey: record } : fail('JOURNEY_ALREADY_EXISTS');
  } catch (_) {
    return fail('JOURNEY_PERSISTENCE_FAILED');
  }
}

export async function getJourney(store, actorId, journeyId) {
  if (!store || typeof store.get !== 'function') return fail('JOURNEY_STORE_UNAVAILABLE');
  try {
    const journey = await store.get(actorId, journeyId);
    return journey ? { ok: true, journey } : fail('JOURNEY_NOT_FOUND');
  } catch (_) {
    return fail('JOURNEY_PERSISTENCE_FAILED');
  }
}

export async function interruptJourney(store, { actorId, journeyId, interruptingTaskId, expectedVersion = null }, now = Date.now()) {
  const found = await getJourney(store, actorId, journeyId);
  if (!found.ok) return found;
  const current = found.journey;
  if (expectedVersion !== null && current.version !== expectedVersion) return fail('JOURNEY_VERSION_CONFLICT');
  if (current.status !== ACTIVE) return fail('JOURNEY_NOT_ACTIVE');
  if (typeof interruptingTaskId !== 'string' || !interruptingTaskId.trim() || interruptingTaskId === current.taskId) {
    return fail('INVALID_INTERRUPT_OWNER');
  }

  const next = {
    ...current,
    status: PARKED,
    interruptedByTaskId: interruptingTaskId,
    version: current.version + 1,
    updatedAt: now
  };
  try {
    return await persistTransition(store, current, next);
  } catch (_) {
    return fail('JOURNEY_PERSISTENCE_FAILED');
  }
}

export async function resumeJourney(store, { actorId, journeyId, resumingTaskId, actorInitiated = false }, now = Date.now()) {
  const found = await getJourney(store, actorId, journeyId);
  if (!found.ok) return found;
  const current = found.journey;
  if (current.status !== PARKED) return fail('JOURNEY_NOT_PARKED');
  if (current.interruptedByTaskId && resumingTaskId !== current.interruptedByTaskId && actorInitiated !== true) {
    return fail('JOURNEY_RESUME_OWNER_MISMATCH');
  }
  if (typeof resumingTaskId !== 'string' || !resumingTaskId.trim()) return fail('INVALID_RESUME_TASK');

  const next = {
    ...current,
    status: ACTIVE,
    interruptedByTaskId: null,
    lastResumedByTaskId: resumingTaskId,
    version: current.version + 1,
    updatedAt: now
  };
  try {
    return await persistTransition(store, current, next);
  } catch (_) {
    return fail('JOURNEY_PERSISTENCE_FAILED');
  }
}

export async function advanceJourney(store, {
  actorId,
  journeyId,
  expectedVersion,
  questionId,
  answer,
  answerEvidence = null,
  inboundEventId = null,
  validateAnswer,
  nextQuestion = null,
  nextData = undefined
}, now = Date.now()) {
  const found = await getJourney(store, actorId, journeyId);
  if (!found.ok) return found;
  const current = found.journey;
  if (typeof inboundEventId === 'string' && inboundEventId.trim() &&
      Array.isArray(current.confirmedAnswers) &&
      current.confirmedAnswers.some((item) => item?.inboundEventId === inboundEventId)) {
    return { ok: true, replay: true, journey: current };
  }
  if (current.status !== ACTIVE) return fail('JOURNEY_NOT_ACTIVE');
  if (current.version !== expectedVersion || current.currentQuestion?.questionId !== questionId) {
    return fail('JOURNEY_QUESTION_VERSION_MISMATCH');
  }
  if (typeof validateAnswer !== 'function') return fail('ANSWER_VALIDATOR_REQUIRED');
  let valid = false;
  try { valid = validateAnswer(answer, current.currentQuestion.answerContract) === true; } catch (_) {}
  if (!valid) return fail('ANSWER_SCHEMA_REJECTED');
  if (nextQuestion !== null && !validQuestion(nextQuestion)) return fail('INVALID_NEXT_QUESTION');
  if (nextData !== undefined && !isRecord(nextData)) return fail('INVALID_JOURNEY_DATA');

  const next = {
    ...current,
    status: nextQuestion ? ACTIVE : COMPLETED,
    currentQuestion: nextQuestion ? structuredClone(nextQuestion) : null,
    questionIssuedAt: nextQuestion ? now : null,
    data: nextData === undefined ? current.data : structuredClone(nextData),
    confirmedAnswers: [
      ...current.confirmedAnswers,
      {
        questionId,
        value: structuredClone(answer),
        ...(isRecord(answerEvidence) ? { evidence: structuredClone(answerEvidence) } : {}),
        ...(typeof inboundEventId === 'string' && inboundEventId.trim() ? { inboundEventId } : {}),
        confirmedAt: now,
        journeyVersion: current.version
      }
    ],
    version: current.version + 1,
    updatedAt: now
  };
  try {
    return await persistTransition(store, current, next);
  } catch (_) {
    return fail('JOURNEY_PERSISTENCE_FAILED');
  }
}


export async function updateJourneyData(store, {
  actorId,
  journeyId,
  expectedVersion,
  data,
  currentQuestion = undefined
}, now = Date.now()) {
  const found = await getJourney(store, actorId, journeyId);
  if (!found.ok) return found;
  const current = found.journey;
  if (current.version !== expectedVersion) return fail('JOURNEY_VERSION_CONFLICT');
  if (!isRecord(data)) return fail('INVALID_JOURNEY_DATA');
  if (currentQuestion !== undefined && !validQuestion(currentQuestion)) return fail('INVALID_CURRENT_QUESTION');
  const next = {
    ...current,
    ...(currentQuestion !== undefined ? {
      currentQuestion: structuredClone(currentQuestion),
      questionIssuedAt: now
    } : {}),
    data: structuredClone(data),
    version: current.version + 1,
    updatedAt: now
  };
  try {
    return await persistTransition(store, current, next);
  } catch (_) {
    return fail('JOURNEY_PERSISTENCE_FAILED');
  }
}

export async function cancelJourney(store, { actorId, journeyId, expectedVersion }, now = Date.now()) {
  const found = await getJourney(store, actorId, journeyId);
  if (!found.ok) return found;
  const current = found.journey;
  if (![ACTIVE, PARKED].includes(current.status)) return fail('JOURNEY_NOT_CANCELLABLE');
  if (current.version !== expectedVersion) return fail('JOURNEY_VERSION_CONFLICT');

  const next = {
    ...current,
    status: CANCELLED,
    version: current.version + 1,
    updatedAt: now
  };
  try {
    return await persistTransition(store, current, next);
  } catch (_) {
    return fail('JOURNEY_PERSISTENCE_FAILED');
  }
}

export const JOURNEY_STATUSES = Object.freeze({ ACTIVE, PARKED, COMPLETED, CANCELLED });
