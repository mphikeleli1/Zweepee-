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
import { planValidatedTasks } from '../planning/planner.js';
import { createTaskBatch } from '../tasks/taskManager.js';
import { interruptJourney } from '../journeys/journeyManager.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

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

export async function coordinateInboundMessage({
  env,
  message,
  actorId,
  provider,
  eventId,
  eventTimestamp,
  journeyStore,
  taskStore,
  capabilityRegistry,
  resolveAnswerSchema = null,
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
    return fail('JOURNEY_PERSISTENCE_FAILED');
  }
  const active = journeys.filter((item) => item.status === 'ACTIVE');
  if (active.length > 1) return fail('MULTIPLE_ACTIVE_JOURNEYS_REQUIRE_RECONCILIATION');
  const currentJourney = active[0] || null;

  let answerSchema = null;
  if (currentJourney) {
    if (typeof resolveAnswerSchema !== 'function') return fail('ACTIVE_ANSWER_SCHEMA_RESOLVER_REQUIRED');
    try {
      answerSchema = resolveAnswerSchema(currentJourney);
    } catch (_) {
      return fail('ACTIVE_ANSWER_SCHEMA_UNAVAILABLE');
    }
    if (!answerSchema || typeof answerSchema.validate !== 'function') {
      return fail('ACTIVE_ANSWER_SCHEMA_UNAVAILABLE');
    }
    if (!currentJourney.currentQuestion?.questionId ||
        !currentJourney.currentQuestion?.text ||
        !currentJourney.currentQuestion?.answerContract) {
      return fail('ACTIVE_JOURNEY_QUESTION_INVALID');
    }
  }

  const interpretation = await interpretInboundMessage(env, message, {
    activeJourney: activeJourneyContext(currentJourney, answerSchema)
  });
  if (!interpretation.ok) return fail(interpretation.code, { attempts: interpretation.attempts || [] });

  const envelope = interpretation.value;
  const disposition = envelope.journey.disposition;
  if (disposition === 'UNCLEAR') {
    return {
      ok: true,
      outcome: 'CLARIFICATION_REQUIRED',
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
  const stableInterpretationId = 'event-' + eventFingerprint.slice(0, 48);
  const plan = planValidatedTasks(envelope, capabilityRegistry, {
    taskIdFactory: (index) => 'task-' + eventFingerprint.slice(0, 40) + '-' + index
  });
  if (!plan.ok) return fail(plan.code, { taskId: plan.taskId || null, intent: plan.intent || null });

  const persisted = await createTaskBatch(
    taskStore,
    plan,
    actorId,
    eventTimestamp,
    { inboundEventId: eventId, interpretationId: stableInterpretationId }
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
          reason: parked.code
        });
      }
    }
  }

  return {
    ok: true,
    outcome: currentJourney ? 'TASKS_CREATED_JOURNEY_PARKED' : 'TASKS_CREATED',
    interpretationId: stableInterpretationId,
    tasks: persisted.tasks,
    interruptedJourneyId: currentJourney?.journeyId || null
  };
}
