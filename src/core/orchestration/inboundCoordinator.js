/**
 * Core 2.0 inbound coordinator.
 *
 * This is the first composition boundary for the new core. It does not call
 * legacy phrase routers or execute provider actions. It interprets, validates,
 * plans, persists idempotent tasks, and parks an interrupted journey.
 *
 * Cross-table task/journey changes are deliberately retryable rather than
 * falsely described as one D1 transaction. Stable event-derived task IDs and
 * exact-batch persistence make a retry safe after a partial orchestration step.
 */
import { interpretInboundMessage } from '../interpretation/interpreter.js';
import { isValidatedInterpretation } from '../interpretation/validator.js';
import { planValidatedTasks } from '../planning/planner.js';
import { createTaskBatch, getTask } from '../tasks/taskManager.js';
import { interruptJourney, resumeJourney } from '../journeys/journeyManager.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

async function markCoreEventPhase(eventStore, identity, phase, now) {
  if (typeof eventStore?.markPhase !== 'function') return { ok: true, skipped: true };
  try { return await eventStore.markPhase({ ...identity, phase, now: now() }); }
  catch (_) { return fail('INBOUND_EVENT_PHASE_NOT_RECORDED', { retrySafe: true }); }
}

/**
 * Start queued actor tasks in FIFO order. A task that asks the user a question
 * owns the conversation until it completes; immediately prepared tasks may be
 * followed by the next planned task. The task store remains the source of truth.
 */
export async function dispatchPlannedTasks({ actorId, taskStore, taskAdapters, journeyStore = null, adapterContext = {}, eventStore = null, eventIdentity = null, now = () => Date.now() } = {}) {
  if (!taskAdapters) return { ok: true, startedTasks: [], waitingForUser: false, queuedTaskIds: [] };
  if (typeof actorId !== 'string' || !actorId.trim()) {
    return fail('TASK_DISPATCH_ACTOR_INVALID');
  }
  if (!taskStore || typeof taskStore.listByActor !== 'function' ||
      typeof taskStore.get !== 'function') {
    return fail('TASK_DISPATCH_STORE_UNAVAILABLE', { retrySafe: true });
  }
  let records;
  try { records = await taskStore.listByActor(actorId); }
  catch (_) { return fail('TASK_DISPATCH_LIST_FAILED', { retrySafe: true }); }
  const planned = records.filter((task) => task.status === 'PLANNED')
    .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0) || Number(a.order || 0) - Number(b.order || 0));
  const started = [];
  for (const listedTask of planned) {
    if (!listedTask || listedTask.actorId !== actorId ||
        typeof listedTask.taskId !== 'string' || !listedTask.taskId.trim()) {
      return fail('TASK_DISPATCH_RECORD_IDENTITY_INVALID', {
        retrySafe: false, startedTasks: started
      });
    }
    // listByActor is a scheduling index, not execution authority. Re-read the
    // exact actor-owned durable task and reject stale or altered list snapshots.
    const durable = await getTask(taskStore, actorId, listedTask.taskId);
    if (!durable.ok) return fail('TASK_DISPATCH_DURABLE_LOOKUP_PENDING', {
      retrySafe: true, taskId: listedTask.taskId, startedTasks: started
    });
    const task = durable.task;
    if (task.actorId !== actorId || task.taskId !== listedTask.taskId ||
        task.capabilityId !== listedTask.capabilityId ||
        task.intent !== listedTask.intent || task.status !== 'PLANNED' ||
        task.version !== listedTask.version) {
      return fail('TASK_DISPATCH_RECORD_MISMATCH', {
        retrySafe: true, taskId: listedTask.taskId, startedTasks: started
      });
    }
    const adapter = taskAdapters && taskAdapters[task.capabilityId];
    if (!adapter || typeof adapter.start !== 'function') {
      return fail('CAPABILITY_ADAPTER_UNAVAILABLE', {
        capabilityId: task.capabilityId, intent: task.intent, taskId: task.taskId,
        startedTasks: started
      });
    }
    if (!Array.isArray(adapter.supportedIntents) || !adapter.supportedIntents.includes(task.intent)) {
      return fail('CAPABILITY_INTENT_UNSUPPORTED', {
        capabilityId: task.capabilityId, intent: task.intent, taskId: task.taskId,
        startedTasks: started
      });
    }
    const phase = await markCoreEventPhase(eventStore, eventIdentity, 'SIDE_EFFECT', now);
    if (!phase.ok) return fail('TASK_ADAPTER_PHASE_NOT_RECORDED', {
      retrySafe: true, taskId: task.taskId, startedTasks: started, reason: phase.code
    });
    let result;
    try { result = await adapter.start({ ...adapterContext, actorId, task, now: now() }); }
    catch (_) {
      return fail('TASK_ADAPTER_START_PENDING', { retrySafe: true, taskId: task.taskId, startedTasks: started });
    }
    if (!result?.ok) return fail('TASK_ADAPTER_START_PENDING', {
      retrySafe: result?.retrySafe === true, taskId: task.taskId,
      reason: result?.code || 'ADAPTER_REJECTED', startedTasks: started
    });
    let latest;
    try { latest = await taskStore.listByActor(actorId); }
    catch (_) { return fail('TASK_DISPATCH_STATE_LOOKUP_PENDING', { retrySafe: true, taskId: task.taskId, startedTasks: started }); }
    const saved = latest.find((item) => item.taskId === task.taskId);
    if (!saved || saved.status === 'PLANNED') {
      return fail('TASK_ADAPTER_DID_NOT_ADVANCE', { retrySafe: true, taskId: task.taskId, startedTasks: started });
    }
    started.push({ taskId: task.taskId, outcome: result.outcome || null, status: saved.status, result });
    if (saved.status === 'WAITING_FOR_USER_INPUT') {
      return { ok: true, startedTasks: started, waitingForUser: true, queuedTaskIds: latest.filter((item) => item.status === 'PLANNED').map((item) => item.taskId) };
    }
  }
  let latest;
  try { latest = await taskStore.listByActor(actorId); }
  catch (_) { return fail('TASK_DISPATCH_STATE_LOOKUP_PENDING', { retrySafe: true, startedTasks: started }); }
  let resumedJourney = null;
  if (journeyStore && typeof journeyStore.listByActor === 'function') {
    let journeys;
    try { journeys = await journeyStore.listByActor(actorId); }
    catch (_) { return fail('TASK_DISPATCH_JOURNEY_LOOKUP_PENDING', { retrySafe: true, startedTasks: started }); }
    const activeJourney = journeys.find((journey) => journey.status === 'ACTIVE');
    if (!activeJourney) {
      const interruptedIds = [...new Set(latest.map((task) => task.interruptedJourneyId).filter(Boolean))];
      for (const interruptedJourneyId of interruptedIds) {
        const batch = latest.filter((task) => task.interruptedJourneyId === interruptedJourneyId)
          .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0) || Number(a.order || 0) - Number(b.order || 0));
        if (!batch.length || batch.some((task) => !['PREPARED','COMPLETED','FAILED','CANCELLED'].includes(task.status))) continue;
        const parked = journeys.find((journey) => journey.journeyId === interruptedJourneyId && journey.status === 'PARKED');
        if (!parked || parked.interruptedByTaskId !== batch[0].taskId) continue;
        const resumed = await resumeJourney(journeyStore, {
          actorId, journeyId: parked.journeyId, resumingTaskId: batch[0].taskId
        }, now());
        if (!resumed.ok) return fail('INTERRUPTED_JOURNEY_RESUME_PENDING', {
          retrySafe: true, journeyId: parked.journeyId, reason: resumed.code, startedTasks: started
        });
        resumedJourney = resumed.journey;
        break;
      }
    }
  }
  return { ok: true, startedTasks: started, waitingForUser: false,
    queuedTaskIds: latest.filter((item) => item.status === 'PLANNED').map((item) => item.taskId),
    resumedJourney };
}

async function digest(value) {
  const bytes = new TextEncoder().encode(String(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function activeJourneyContext(journey, answerSchema) {
  if (!journey) return null;
  return {
    journeyId: journey.journeyId,
    questionId: journey.currentQuestion?.questionId,
    stateVersion: journey.version,
    capability: journey.capability,
    question: journey.currentQuestion?.text,
    answerContract: journey.currentQuestion?.answerContract,
    answerSchema
  };
}

async function coordinateClaimedInboundMessage({
  env,
  message,
  actorId,
  provider,
  eventId,
  eventTimestamp,
  journeyStore,
  taskStore,
  capabilityRegistry,
  taskAdapters = null,
  journeyAdapters = null,
  adapterContext = {},
  resolveAnswerSchema = null,
  interpretInbound = interpretInboundMessage,
  eventStore = null,
  eventClaimToken = null,
  messageHash = null,
  validatedEnvelope = null,
  legacyJourneyContextPresent = false,
  now = () => Date.now()
}) {
  if (typeof actorId !== 'string' || !actorId.trim() ||
      !['GREEN_API', 'META_WEBHOOK'].includes(provider) ||
      typeof eventId !== 'string' || !eventId.trim() || eventId.length > 256 ||
      !Number.isSafeInteger(eventTimestamp) || eventTimestamp < 0) {
    return fail('INVALID_INBOUND_EVENT_IDENTITY');
  }
  if (!journeyStore || typeof journeyStore.listByActor !== 'function' ||
      !taskStore || typeof taskStore.createBatch !== 'function' ||
      !capabilityRegistry) {
    return fail('CORE_V2_DEPENDENCY_UNAVAILABLE');
  }

  let journeys;
  try {
    journeys = await journeyStore.listByActor(actorId);
  } catch (_) {
    return fail('JOURNEY_PERSISTENCE_FAILED', { retrySafe: true });
  }
  const active = journeys.filter((item) => item.status === 'ACTIVE');
  if (active.length && typeof resolveAnswerSchema !== 'function') {
    return fail('ACTIVE_ANSWER_SCHEMA_RESOLVER_REQUIRED');
  }

  const activeCandidates = [];
  for (const journey of active) {
    let answerSchema;
    try { answerSchema = resolveAnswerSchema(journey); }
    catch (_) { return fail('ACTIVE_ANSWER_SCHEMA_UNAVAILABLE'); }
    if (!answerSchema || typeof answerSchema.validate !== 'function') {
      return fail('ACTIVE_ANSWER_SCHEMA_UNAVAILABLE');
    }
    if (!journey.currentQuestion?.questionId ||
        !journey.currentQuestion?.text ||
        !journey.currentQuestion?.answerContract) {
      return fail('ACTIVE_JOURNEY_QUESTION_INVALID');
    }
    activeCandidates.push(activeJourneyContext(journey, answerSchema));
  }

  let interpretation;
  if (validatedEnvelope !== null) {
    // The Worker may hand over the exact envelope already validated by Core's
    // WhatsApp bridge. Reuse it only when it was validated in this same isolate,
    // against a context with no legacy or Core active journey. Legacy journey
    // identifiers are not Core journey authority, so they must never be silently
    // treated as absent during a prevalidated handoff.
    // against its exact durable question/version instead.
    if (!isValidatedInterpretation(validatedEnvelope)) {
      return fail('PREVALIDATED_ENVELOPE_NOT_CORE_VALIDATED');
    }
    if (active.length > 0) {
      return fail('PREVALIDATED_ENVELOPE_JOURNEY_CONTEXT_UNSUPPORTED', { retrySafe: true });
    }
    if (legacyJourneyContextPresent === true) {
      // The Worker still owns this legacy conversation. Hand the same claimed
      // event back before Core persists, quarantines or completes anything.
      return fail('PREVALIDATED_ENVELOPE_JOURNEY_CONTEXT_UNSUPPORTED', {
        handoffToWorker: true
      });
    }
    if (validatedEnvelope.journey?.disposition !== 'NONE') {
      return fail('PREVALIDATED_ENVELOPE_JOURNEY_CONTEXT_UNSUPPORTED', { retrySafe: true });
    }
    interpretation = { ok: true, value: validatedEnvelope, attempts: [] };
  } else {
    if (typeof interpretInbound !== 'function') return fail('CORE_INTERPRETER_UNAVAILABLE');
    interpretation = await interpretInbound(env, message, activeCandidates.length > 1
      ? { activeJourneys: activeCandidates }
      : { activeJourney: activeCandidates[0] || null });
    if (!interpretation.ok) return fail(interpretation.code, {
      attempts: interpretation.attempts || [],
      // Keep the original inbound payload in RECOVERY_REQUIRED when model
      // interpretation fails; a transient AI failure must not consume the answer.
      retrySafe: true
    });
  }

  const envelope = interpretation.value;
  const disposition = envelope.journey.disposition;
  // A multi-journey answer/help must identify one exact actor-owned question.
  // A new request is independent of all active journeys; do not arbitrarily
  // park one journey or bind the new task to whichever happens to sort first.
  let currentJourney = active.length === 1 ? active[0] : null;
  if (['ANSWER', 'HELP', 'MIXED'].includes(disposition) && active.length > 1) {
    currentJourney = active.find((journey) =>
      journey.journeyId === envelope.journey.journeyId &&
      journey.currentQuestion?.questionId === envelope.journey.questionId &&
      journey.version === envelope.journey.stateVersion) || null;
    if (!currentJourney) return fail('ACTIVE_JOURNEY_SELECTION_NOT_FOUND');
  }
  if (active.length > 1 && disposition === 'NEW_REQUEST') currentJourney = null;
  // WhatsApp providers commonly send Unix seconds; internal journey clocks
  // use milliseconds. Normalize once before persistence and stale-answer checks.
  const eventTimeMs = eventTimestamp < 1e12 ? eventTimestamp * 1000 : eventTimestamp;
  const questionIssuedAt = Number.isFinite(currentJourney?.questionIssuedAt)
    ? currentJourney.questionIssuedAt
    : currentJourney?.updatedAt;
  if (disposition === 'ANSWER' && currentJourney &&
      Number.isFinite(questionIssuedAt) && eventTimeMs < questionIssuedAt) {
    return {
      ok: true,
      outcome: 'STALE_MESSAGE_CLARIFICATION_REQUIRED',
      journeyId: currentJourney.journeyId,
      question: currentJourney.currentQuestion,
      message: 'That message may belong to an earlier question. Please answer the current question: ' + currentJourney.currentQuestion.text
    };
  }
  if (disposition === 'UNCLEAR') {
    return {
      ok: true,
      outcome: 'CLARIFICATION_REQUIRED',
      message: 'I may have misunderstood. What would you like me to do? Please describe it in your own words. You can change topics at any time.',
      interpretationId: envelope.interpretationId,
      attempts: interpretation.attempts
    };
  }
  if (disposition === 'HELP') {
    return {
      ok: true,
      outcome: 'EXPLAIN_PENDING_QUESTION',
      journeyId: currentJourney.journeyId,
      question: currentJourney.currentQuestion,
      journeyVersion: currentJourney.version
    };
  }
  if (disposition === 'ANSWER') {
    const adapter = journeyAdapters && journeyAdapters[currentJourney.capability];
    if (adapter && typeof adapter.advance === 'function') {
      if (!eventStore || typeof eventStore.recordPreparedResult !== 'function' ||
          typeof eventClaimToken !== 'string' || !eventClaimToken || !messageHash) {
        return fail('INBOUND_EVENT_ANSWER_INTENT_NOT_RECORDED', { retrySafe: true });
      }
      const preparedAnswer = {
        code: 'VALIDATED_JOURNEY_ANSWER',
        journeyId: currentJourney.journeyId,
        questionId: currentJourney.currentQuestion.questionId,
        expectedJourneyVersion: currentJourney.version,
        answer: envelope.journey.answer.value,
        evidence: envelope.journey.answer.evidence,
        inboundEventId: provider + ':' + eventId
      };
      const prepared = await eventStore.recordPreparedResult({
        provider, eventId, actorId, messageHash, token: eventClaimToken,
        result: preparedAnswer, now: now()
      });
      if (!prepared?.ok) {
        return fail('INBOUND_EVENT_ANSWER_INTENT_NOT_RECORDED', {
          retrySafe: true, reason: prepared?.code || 'PREPARED_RESULT_WRITE_FAILED'
        });
      }
      const phase = await markCoreEventPhase(eventStore, {
        provider, eventId, actorId, messageHash, token: eventClaimToken
      }, 'SESSION_MUTATION', now);
      if (!phase.ok) return fail('JOURNEY_ANSWER_PHASE_NOT_RECORDED', {
        retrySafe: true, reason: phase.code
      });
      let handled;
      try {
        handled = await adapter.advance({
          ...adapterContext,
          actorId,
          journey: currentJourney,
          answer: envelope.journey.answer.value,
          evidence: envelope.journey.answer.evidence,
          expectedVersion: currentJourney.version,
          inboundEventId: provider + ':' + eventId,
          now: now()
        });
      } catch (_) {
        return fail('JOURNEY_ANSWER_APPLY_PENDING', {
          retrySafe: true,
          journeyId: currentJourney.journeyId,
          expectedJourneyVersion: currentJourney.version,
          questionId: currentJourney.currentQuestion.questionId,
          answer: envelope.journey.answer.value,
          evidence: envelope.journey.answer.evidence,
          inboundEventId: provider + ':' + eventId
        });
      }
      if (!handled?.ok) {
        if (['JOURNEY_QUESTION_VERSION_MISMATCH', 'JOURNEY_VERSION_CONFLICT', 'JOURNEY_NOT_ACTIVE'].includes(handled?.code)) {
          let latest = null;
          try {
            latest = typeof journeyStore.get === 'function'
              ? await journeyStore.get(actorId, currentJourney.journeyId)
              : null;
          } catch (_) {}
          if (!latest) return fail('JOURNEY_ANSWER_CONFLICT_LOOKUP_PENDING', { retrySafe: true });
          return {
            ok: true,
            outcome: 'ANSWER_ARRIVED_AFTER_QUESTION_CHANGED',
            journeyId: latest.journeyId,
            currentQuestion: latest.currentQuestion || null,
            message: latest.currentQuestion?.text
              ? 'I received that answer, but the question has moved on. Please answer this current question: ' + latest.currentQuestion.text
              : 'I received that answer, but this journey has already moved on. Please tell me what you would like to do next.'
          };
        }
        const retryable = handled?.retrySafe === true ||
          ['JOURNEY_PERSISTENCE_FAILED', 'TASK_PERSISTENCE_FAILED'].includes(handled?.code);
        return fail('JOURNEY_ANSWER_APPLY_PENDING', {
          retrySafe: retryable,
          cause: handled?.code || 'JOURNEY_ADAPTER_FAILED',
          journeyId: currentJourney.journeyId,
          expectedJourneyVersion: currentJourney.version,
          questionId: currentJourney.currentQuestion.questionId,
          answer: envelope.journey.answer.value,
          evidence: envelope.journey.answer.evidence,
          inboundEventId: provider + ':' + eventId,
          details: handled
        });
      }
      if (handled?.outcome === 'CANDIDATE_PROFILE_SAVED' || handled?.journey?.status === 'COMPLETED') {
        const followOn = await dispatchPlannedTasks({ actorId, taskStore, taskAdapters, journeyStore, adapterContext, eventStore, eventIdentity: { provider, eventId, actorId, messageHash, token: eventClaimToken }, now });
        if (!followOn.ok) return fail('FOLLOW_ON_TASK_DISPATCH_PENDING', {
          retrySafe: true, reason: followOn.code, completedJourneyId: currentJourney.journeyId
        });
        return { ...handled, ok: true, followOnDispatch: followOn };
      }
      return { ...handled, ok: true };
    }
    return {
      ok: true,
      outcome: 'VALIDATED_JOURNEY_ANSWER',
      journeyId: currentJourney.journeyId,
      questionId: currentJourney.currentQuestion.questionId,
      expectedJourneyVersion: currentJourney.version,
      answer: envelope.journey.answer.value,
      evidence: envelope.journey.answer.evidence
    };
  }

  if (envelope.tasks.length === 0) {
    return {
      ok: true,
      outcome: 'NO_TASKS',
      interpretationId: envelope.interpretationId
    };
  }

  const eventFingerprint = await digest(JSON.stringify({
    actorId, provider, eventId
  }));
  const inboundMessageHash = messageHash || await digest(message);
  const stableInterpretationId = 'event-' + eventFingerprint.slice(0, 48);
  const plan = planValidatedTasks(envelope, capabilityRegistry, {
    taskIdFactory: (index) => 'task-' + eventFingerprint.slice(0, 40) + '-' + index
  });
  if (!plan.ok) return fail(plan.code, {
    taskId: plan.taskId || null,
    intent: plan.intent || null,
    // Core has not taken ownership of this request. Return control to the
    // existing Worker service route without completing or quarantining its claim.
    handoffToWorker: plan.code === 'CAPABILITY_UNAVAILABLE'
  });

  if (taskAdapters) {
    const unsupported = plan.tasks.find((task) => {
      const adapter = taskAdapters[task.capabilityId];
      return typeof adapter?.start !== 'function' ||
        !Array.isArray(adapter.supportedIntents) ||
        !adapter.supportedIntents.includes(task.intent);
    });
    if (unsupported) {
      return fail(
        typeof taskAdapters[unsupported.capabilityId]?.start === 'function'
          ? 'CAPABILITY_INTENT_UNSUPPORTED'
          : 'CAPABILITY_ADAPTER_UNAVAILABLE',
        {
          capabilityId: unsupported.capabilityId,
          intent: unsupported.intent,
          taskId: unsupported.taskId
        }
      );
    }
  }

  const taskPhase = await markCoreEventPhase(eventStore, {
    provider, eventId, actorId, messageHash: inboundMessageHash, token: eventClaimToken
  }, 'SESSION_MUTATION', now);
  if (!taskPhase.ok) return fail('TASK_BATCH_PHASE_NOT_RECORDED', {
    retrySafe: true, reason: taskPhase.code
  });

  const persisted = await createTaskBatch(
    taskStore,
    plan,
    actorId,
    now(),
    { inboundEventId: provider + ':' + eventId, inboundMessageHash, interpretationId: stableInterpretationId, interruptedJourneyId: currentJourney?.journeyId || null, interruptedJourneyVersion: currentJourney?.version ?? null, journeyDisposition: disposition }
  );
  if (!persisted.ok) {
    return fail(persisted.code, {
      outcome: 'TASK_PERSISTENCE_NOT_CONFIRMED',
      retrySafe: true
    });
  }

  if (currentJourney) {
    const interruptingTaskId = persisted.tasks[0].taskId;
    const alreadyParked = journeys.find((item) =>
      item.journeyId === currentJourney.journeyId &&
      item.status === 'PARKED' &&
      item.interruptedByTaskId === interruptingTaskId
    );
    if (!alreadyParked) {
      const parked = await interruptJourney(journeyStore, {
        actorId,
        journeyId: currentJourney.journeyId,
        interruptingTaskId,
        expectedVersion: currentJourney.version
      }, now());
      if (!parked.ok) {
        return fail('TASKS_PERSISTED_JOURNEY_PARK_PENDING', {
          outcome: 'RECOVERY_REQUIRED',
          retrySafe: true,
          taskIds: persisted.tasks.map((task) => task.taskId),
          journeyId: currentJourney.journeyId,
          expectedJourneyVersion: currentJourney.version,
          reason: parked.code
        });
      }
    }
  }

  const dispatch = await dispatchPlannedTasks({ actorId, taskStore, taskAdapters, adapterContext, eventStore, eventIdentity: { provider, eventId, actorId, messageHash: inboundMessageHash, token: eventClaimToken }, now });
  if (!dispatch.ok) return fail(dispatch.code, {
    retrySafe: dispatch.retrySafe === true,
    taskId: dispatch.taskId || null,
    taskIds: persisted.tasks.map((task) => task.taskId),
    reason: dispatch.reason || null,
    interruptedJourneyId: currentJourney?.journeyId || null
  });
  const firstStarted = dispatch.startedTasks[0] || null;
  const startedTask = firstStarted?.result || null;
  return {
    ok: true,
    outcome: startedTask?.outcome || (currentJourney ? 'TASKS_CREATED_JOURNEY_PARKED' : 'TASKS_CREATED'),
    interpretationId: stableInterpretationId,
    tasks: persisted.tasks,
    startedTask,
    startedTasks: dispatch.startedTasks,
    queuedTaskIds: dispatch.queuedTaskIds,
    interruptedJourneyId: currentJourney?.journeyId || null
  };
}


/**
 * Claim every provider event before reading or changing journey state. Replays
 * return the recorded result and are never interpreted against a newer question.
 */
export async function coordinateInboundMessage(input = {}) {
  const {
    eventStore,
    actorId,
    provider,
    eventId,
    message,
    payload = null,
    eventTimestamp,
    now = () => Date.now()
  } = input;
  if (typeof actorId !== 'string' || !actorId.trim() ||
      !['GREEN_API', 'META_WEBHOOK'].includes(provider) ||
      typeof eventId !== 'string' || !eventId.trim() || eventId.length > 256 ||
      !Number.isSafeInteger(eventTimestamp) || eventTimestamp < 0 ||
      typeof message !== 'string') {
    return fail('INVALID_INBOUND_EVENT_IDENTITY');
  }
  if (!eventStore || typeof eventStore.claim !== 'function' ||
      typeof eventStore.complete !== 'function' ||
      typeof eventStore.markRecoveryRequired !== 'function') {
    return fail('INBOUND_EVENT_STORE_REQUIRED');
  }

  const messageHash = await digest(payload === null ? message : JSON.stringify({ message, payload }));
  const claimed = await eventStore.claim({
    provider, eventId, actorId, messageHash, message, payload,
    eventTimestamp,
    now: now()
  });
  if (!claimed?.ok) return claimed || fail('INBOUND_EVENT_CLAIM_FAILED');
  if (claimed.recovery === true) {
    if (typeof input.recoverInboundEvent !== 'function') {
      return fail('INBOUND_EVENT_RECOVERY_HANDLER_REQUIRED', { retrySafe: true });
    }
    let recovered;
    const recoveryPayload = claimed.previousResult?.recoveryPayload ?? claimed.previousResult;
    try {
      recovered = await input.recoverInboundEvent({
        actorId, provider, eventId, messageHash, eventClaimToken: claimed.token,
        previousResult: recoveryPayload,
        now: now()
      });
      // A hard isolate termination before any durable effect leaves no result
      // to replay. Re-run the original message through the same universal gate.
      if ((recoveryPayload == null ||
           recoveryPayload?.code === 'INBOUND_EVENT_ANSWER_INTENT_NOT_RECORDED') &&
          recovered?.outcome === 'INBOUND_EVENT_NO_DURABLE_EFFECT') {
        if (typeof claimed.message !== 'string' ||
            !Number.isSafeInteger(claimed.eventTimestamp)) {
          recovered = fail('INBOUND_EVENT_PAYLOAD_UNAVAILABLE', { retrySafe: true });
        } else {
          recovered = await coordinateClaimedInboundMessage({
            ...input,
            message: claimed.message,
            payload: claimed.payload,
            eventTimestamp: claimed.eventTimestamp,
            eventClaimToken: claimed.token,
            messageHash
          });
        }
      }
    } catch (_) {
      recovered = fail('INBOUND_EVENT_RECOVERY_FAILED', { retrySafe: true });
    }
    const stillPending = recovered?.retrySafe === true;
    if (stillPending) recovered = { ...recovered, recoveryPayload };
    const recorded = stillPending
      ? await eventStore.markRecoveryRequired({
          provider, eventId, actorId, messageHash, token: claimed.token,
          result: recovered, now: now()
        })
      : await eventStore.complete({
          provider, eventId, actorId, messageHash, token: claimed.token,
          result: recovered, now: now()
        });
    if (!recorded?.ok) return fail('INBOUND_EVENT_RECOVERY_RESULT_PENDING', {
      retrySafe: true, result: recovered
    });
    return { ...recovered, recovered: true };
  }

  if (claimed.replay) {
    if (claimed.recoveryRequired === true &&
        typeof input.recoverInboundEvent === 'function' &&
        typeof eventStore.reclaimRecovery === 'function') {
      const reclaimed = await eventStore.reclaimRecovery({
        provider, eventId, actorId, messageHash,
        previousResult: claimed.result,
        now: now()
      });
      if (reclaimed?.ok && reclaimed.claimed === true) {
        let recovered;
        try {
          const recoveryPayload = reclaimed.previousResult?.recoveryPayload ?? reclaimed.previousResult;
          recovered = await input.recoverInboundEvent({
            actorId, provider, eventId, messageHash, eventClaimToken: reclaimed.token,
            previousResult: recoveryPayload,
            now: now()
          });
        } catch (_) {
          recovered = fail('INBOUND_EVENT_RECOVERY_FAILED', { retrySafe: true });
        }
        const stillPending = recovered?.retrySafe === true;
        if (stillPending) {
          const recoveryPayload = reclaimed.previousResult?.recoveryPayload ?? reclaimed.previousResult;
          recovered = { ...recovered, recoveryPayload };
        }
        const recorded = stillPending
          ? await eventStore.markRecoveryRequired({
              provider, eventId, actorId, messageHash, token: reclaimed.token,
              result: recovered, now: now()
            })
          : await eventStore.complete({
              provider, eventId, actorId, messageHash, token: reclaimed.token,
              result: recovered, now: now()
            });
        if (!recorded?.ok) return fail('INBOUND_EVENT_RECOVERY_RESULT_PENDING', {
          retrySafe: true, result: recovered
        });
        return { ...recovered, recovered: true };
      }
    }
    return { ...claimed.result, replayed: true, recoveryRequired: claimed.recoveryRequired === true };
  }
  if (claimed.claimed !== true || typeof claimed.token !== 'string') {
    return fail('INBOUND_EVENT_CLAIM_INVALID');
  }

  let result;
  try {
    result = await coordinateClaimedInboundMessage({
      ...input,
      adapterContext: { ...(input.adapterContext || {}), inboundPayload: payload },
      eventClaimToken: claimed.token,
      messageHash,
      validatedEnvelope: input.validatedEnvelope ?? null
    });
  } catch (_) {
    result = fail('INBOUND_EVENT_PROCESSING_FAILED', { retrySafe: true });
  }
  // An unavailable capability is a deliberate hand-back, not a failed
  // Core execution. Leave the original Worker claim PROCESSING so its legacy
  // route can handle this same message and perform the one final completion.
  if (result?.handoffToWorker === true) return result;

  const recoveryRequired = result?.retrySafe === true;
  const recorded = recoveryRequired
    ? await eventStore.markRecoveryRequired({
        provider, eventId, actorId, messageHash, token: claimed.token, result, now: now()
      })
    : await eventStore.complete({
        provider, eventId, actorId, messageHash, token: claimed.token, result, now: now()
      });
  if (!recorded?.ok) {
    return fail('INBOUND_EVENT_RESULT_PERSISTENCE_PENDING', {
      retrySafe: true,
      result
    });
  }
  return result;
}
