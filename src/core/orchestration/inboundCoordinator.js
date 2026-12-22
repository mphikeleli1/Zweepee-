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
import { isValidatedInterpretationForMessage } from '../interpretation/validator.js';
import { planValidatedTasks } from '../planning/planner.js';
import { createTaskBatch } from '../tasks/taskManager.js';
import { interruptJourney, resumeJourney } from '../journeys/journeyManager.js';
import { buildProfessionalOperatingDashboard } from '../profession/professionalWorkOperations.js';
import { buildAssistantOperatingDashboard } from './assistantOperatingDashboard.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

/**
 * Start queued actor tasks in FIFO order. A task that asks the user a question
 * owns the conversation until it completes; immediately prepared tasks may be
 * followed by the next planned task. The task store remains the source of truth.
 */
export async function dispatchPlannedTasks({ actorId, taskStore, taskAdapters, journeyStore = null, adapterContext = {}, now = () => Date.now() } = {}) {
  if (!taskAdapters) return { ok: true, startedTasks: [], waitingForUser: false, queuedTaskIds: [] };
  if (!taskStore || typeof taskStore.listByActor !== 'function') {
    return fail('TASK_DISPATCH_STORE_UNAVAILABLE', { retrySafe: true });
  }
  let records;
  try { records = await taskStore.listByActor(actorId); }
  catch (_) { return fail('TASK_DISPATCH_LIST_FAILED', { retrySafe: true }); }
  const planned = records.filter((task) => task.status === 'PLANNED')
    .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0) || Number(a.order || 0) - Number(b.order || 0));
  const started = [];
  for (const task of planned) {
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
    let result;
    try { result = await adapter.start({ ...adapterContext, actorId, task, now: now() }); }
    catch (_) {
      return fail('TASK_ADAPTER_START_PENDING', { retrySafe: true, taskId: task.taskId, startedTasks: started });
    }
    if (!result?.ok) return fail('TASK_ADAPTER_START_PENDING', {
      retrySafe: result?.retrySafe === true, taskId: task.taskId,
      reason: result?.code || 'ADAPTER_REJECTED',
      clarificationRequired: result?.clarificationRequired === true,
      question: typeof result?.question === 'string' ? result.question : null,
      startedTasks: started
    });
    let latest;
    try { latest = await taskStore.listByActor(actorId); }
    catch (_) { return fail('TASK_DISPATCH_STATE_LOOKUP_PENDING', { retrySafe: true, taskId: task.taskId, startedTasks: started }); }
    const saved = latest.find((item) => item.taskId === task.taskId);
    if (!saved || saved.status === 'PLANNED') {
      return fail('TASK_ADAPTER_DID_NOT_ADVANCE', { retrySafe: true, taskId: task.taskId, startedTasks: started });
    }
    let notification = null;
    if (task.capabilityId === 'commerce.trades' &&
        typeof adapterContext.queueTradesNotification === 'function') {
      try {
        notification = await adapterContext.queueTradesNotification({
          actorId, task, result, now: now()
        });
      } catch (_) {
        notification = { ok: false, code: 'TRADES_NOTIFICATION_QUEUE_FAILED' };
      }
    }
    started.push({ taskId: task.taskId, outcome: result.outcome || null,
      status: saved.status, result, ...(notification ? { notification } : {}) });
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
  resolveProfessionalWorkContext = null,
  resolveProfessionalToolContext = null,
  resolveAnswerSchema = null,
  interpretInbound = interpretInboundMessage,
  validatedInterpretation = null,
  eventStore = null,
  eventClaimToken = null,
  messageHash = null,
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

  let professionalWorkContext = null;
  if (typeof resolveProfessionalWorkContext === 'function') {
    try {
      professionalWorkContext = await resolveProfessionalWorkContext({
        actorId, message,
        inputModality: adapterContext?.inboundPayload?.inputModality === 'VOICE_TRANSCRIPT'
          ? 'VOICE_TRANSCRIPT' : 'TEXT'
      });
      if (professionalWorkContext != null &&
          (typeof professionalWorkContext !== 'object' || Array.isArray(professionalWorkContext))) {
        return fail('PROFESSIONAL_WORK_CONTEXT_INVALID');
      }
    } catch (_) {
      return fail('PROFESSIONAL_WORK_CONTEXT_UNAVAILABLE', { retrySafe: true });
    }
  }

  let professionalToolContext = { status: 'NOT_AVAILABLE', tools: [], connections: [] };
  if (typeof resolveProfessionalToolContext === 'function') {
    try {
      const discovery = await resolveProfessionalToolContext({ actorId });
      if (discovery?.ok === true && Array.isArray(discovery.tools)) {
        professionalToolContext = {
          status: 'AVAILABLE',
          tools: discovery.tools.slice(0, 20).map((tool) => ({
            providerId: tool.providerId, toolId: tool.toolId, name: tool.name,
            description: typeof tool.description === 'string' ? tool.description.slice(0, 240) : '', readOnly: tool.readOnly === true,
            requiresApproval: tool.requiresApproval === true,
            availability: tool.availability || null
          })),
          connections: (Array.isArray(discovery.connections) ? discovery.connections : [])
            .slice(0, 20).map((item) => ({
              providerId: item.providerId, status: item.status
            }))
        };
      } else {
        professionalToolContext = { status: 'UNAVAILABLE', tools: [], connections: [] };
      }
    } catch (_) {
      professionalToolContext = { status: 'UNAVAILABLE', tools: [], connections: [] };
    }
  }

  // Actor-owned work continuity is available even before a profession profile
  // resolver is configured. Never load another actor's task records.
  if (typeof taskStore.listByActor === 'function') {
    try {
      const storedTasks = await taskStore.listByActor(actorId);
      if (!Array.isArray(storedTasks)) return fail('PROFESSIONAL_WORK_CONTINUITY_UNAVAILABLE', { retrySafe: true });
      const activeProfessionalWork = storedTasks
        .filter((item) => item.actorId === actorId &&
          item.capabilityId === 'productivity.work_assistant' &&
          item.intent === 'WORK_ASSISTANT' &&
          item.preparedActionRef?.kind === 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' &&
          !['COMPLETED', 'FAILED', 'CANCELLED'].includes(item.status))
        .slice(-10)
        .map((item) => ({
          taskId: item.taskId,
          status: item.status,
          version: item.version,
          profession: item.preparedActionRef.workSystem?.profession || null,
          specialisation: item.preparedActionRef.workSystem?.specialisation || null,
          task: item.preparedActionRef.workSystem?.task?.summary || null,
          state: item.preparedActionRef.state || null,
          deliverables: (item.preparedActionRef.workSystem?.expectedDeliverables || []).slice(0, 12),
          workPackages: (item.preparedActionRef.workSystem?.workPackages || []).slice(0, 10).map((part) => ({
            id: part.id, instruction: part.instruction, output: part.output,
            status: part.status, acceptanceChecks: (part.acceptanceChecks || []).slice(0, 8),
            evidenceRequired: part.evidenceRequired === true
          })),
          sourceEvidence: (item.preparedActionRef.sourceEvidence || []).slice(0, 8).map((evidence) => ({
            text: String(evidence.text || '').slice(0, 600)
          })),
          risks: (item.preparedActionRef.workSystem?.riskRegister || []).slice(0, 10),
          nextWorkPackage: item.preparedActionRef.workSystem?.workPackages?.find((part) =>
            !['APPROVED', 'COMPLETED'].includes(part.status)
          )?.instruction || null,
          operatingBrief: item.preparedActionRef.operatingBrief || null,
          operatingDashboard: buildProfessionalOperatingDashboard(item.preparedActionRef),
          workProducts: (item.preparedActionRef.workProducts || []).slice(-3).map((product) => ({
            productId: product.productId, version: product.version,
            title: product.title, type: product.type, status: product.status,
            content: String(product.content || '').slice(0, 5000),
            evidence: (product.evidence || []).slice(0, 10)
          }))
        }));
      const assistantOperatingDashboard = buildAssistantOperatingDashboard({
        tasks: storedTasks.filter((item) => item.actorId === actorId),
        journeys,
        now: now()
      });
      if (!assistantOperatingDashboard.ok) return fail('ASSISTANT_OPERATING_DASHBOARD_UNAVAILABLE');
      const assistantCapabilities = capabilityRegistry.list().map(item => ({
        capabilityId:item.capabilityId,
        intents:item.intents,
        supportedIntents:item.supportedIntents,
        availability:item.availability,
        requiresApproval:item.requiresApproval
      }));
      const base = professionalWorkContext?.ok === true && professionalWorkContext.context
        ? { ...professionalWorkContext.context }
        : { ...(professionalWorkContext || {}) };
      professionalWorkContext = professionalWorkContext?.ok === true && professionalWorkContext.context
        ? { ...professionalWorkContext, context: { ...base, activeProfessionalWork, assistantOperatingDashboard, assistantCapabilities } }
        : { ...base, activeProfessionalWork, assistantOperatingDashboard, assistantCapabilities };
      const toolBase = professionalWorkContext?.ok === true && professionalWorkContext.context
        ? { ...professionalWorkContext.context, connectedProfessionalTools: professionalToolContext.tools,
            professionalToolDiscoveryStatus: professionalToolContext.status,
            professionalToolConnections: professionalToolContext.connections }
        : { ...(professionalWorkContext || {}), connectedProfessionalTools: professionalToolContext.tools,
            professionalToolDiscoveryStatus: professionalToolContext.status,
            professionalToolConnections: professionalToolContext.connections };
      professionalWorkContext = professionalWorkContext?.ok === true && professionalWorkContext.context
        ? { ...professionalWorkContext, context: toolBase } : toolBase;
    if (professionalWorkContext && typeof professionalWorkContext === 'object') {
      const target = professionalWorkContext.context && typeof professionalWorkContext.context === 'object'
        ? professionalWorkContext.context : professionalWorkContext;
      target.inputModality = adapterContext?.inboundPayload?.inputModality === 'VOICE_TRANSCRIPT'
        ? 'VOICE_TRANSCRIPT' : 'TEXT';
    }
    } catch (_) {
      return fail('PROFESSIONAL_WORK_CONTINUITY_UNAVAILABLE', { retrySafe: true });
    }
  }

  const professionalAdapterContext = professionalWorkContext
    ? { ...adapterContext, professionalWorkContext }
    : adapterContext;

  let envelope;
  if (validatedInterpretation !== null) {
    // Only accept an object branded by the Core validator in this isolate.
    // A legacy-shaped object or caller-supplied JSON can never skip validation.
    if (!isValidatedInterpretationForMessage(validatedInterpretation, message)) {
      return fail('UNVALIDATED_OR_MESSAGE_MISMATCHED_INTERPRETATION_HANDOFF');
    }
    envelope = validatedInterpretation;
    const disposition = envelope.journey?.disposition;
    const referencesJourney = disposition === 'ANSWER' || disposition === 'HELP';
    if (referencesJourney && !currentJourney) {
      return fail('CORE_JOURNEY_CONTEXT_NOT_OWNED');
    }
    if (referencesJourney && (
      envelope.journey.journeyId !== currentJourney.journeyId ||
      envelope.journey.questionId !== currentJourney.currentQuestion?.questionId ||
      envelope.journey.stateVersion !== currentJourney.version
    )) {
      return fail('CORE_JOURNEY_CONTEXT_MISMATCH');
    }
  } else {
    if (typeof interpretInbound !== 'function') return fail('CORE_INTERPRETER_UNAVAILABLE');
    const interpretation = await interpretInbound(env, message, {
      activeJourney: activeJourneyContext(currentJourney, answerSchema),
      professionalWorkContext
    });
    if (!interpretation.ok) return fail(interpretation.code, {
      attempts: interpretation.attempts || [],
      // Keep the original inbound payload in RECOVERY_REQUIRED when model
      // interpretation fails; a transient AI failure must not consume the answer.
      retrySafe: true
    });
    envelope = interpretation.value;
  }
  const disposition = envelope.journey.disposition;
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
      interpretationId: envelope.interpretationId,
      // A prevalidated Worker handoff intentionally skips a second model call.
      // Preserve an empty diagnostics list when no local interpreter ran.
      attempts: []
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
      let tradesNotification = null;
      if (currentJourney.capability === 'commerce.trades' &&
          typeof adapterContext.queueTradesNotification === 'function' &&
          typeof taskStore.listByActor === 'function') {
        try {
          const actorTasks = await taskStore.listByActor(actorId);
          const tradesTask = Array.isArray(actorTasks)
            ? actorTasks.find((item) => item.taskId === currentJourney.taskId &&
                item.capabilityId === 'commerce.trades') : null;
          if (tradesTask?.status === 'PREPARED') {
            tradesNotification = await adapterContext.queueTradesNotification({
              actorId, task: tradesTask, result: handled, now: now()
            });
          }
        } catch (_) {
          tradesNotification = { ok: false, code: 'TRADES_NOTIFICATION_QUEUE_FAILED' };
        }
      }
      if (handled?.outcome === 'CANDIDATE_PROFILE_SAVED' || handled?.journey?.status === 'COMPLETED') {
        const followOn = await dispatchPlannedTasks({ actorId, taskStore, taskAdapters, journeyStore, adapterContext: professionalAdapterContext, now });
        if (!followOn.ok) return fail('FOLLOW_ON_TASK_DISPATCH_PENDING', {
          retrySafe: true, reason: followOn.code, completedJourneyId: currentJourney.journeyId
        });
        return { ...handled, ok: true, ...(tradesNotification ? { tradesNotification } : {}), followOnDispatch: followOn };
      }
      return { ...handled, ok: true, ...(tradesNotification ? { tradesNotification } : {}) };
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
  if (!plan.ok) return fail(plan.code, { taskId: plan.taskId || null, intent: plan.intent || null });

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

  const dispatch = await dispatchPlannedTasks({ actorId, taskStore, taskAdapters, adapterContext: professionalAdapterContext, now });
  if (!dispatch.ok) return fail(dispatch.code, {
    retrySafe: dispatch.retrySafe === true,
    taskId: dispatch.taskId || null,
    taskIds: persisted.tasks.map((task) => task.taskId),
    reason: dispatch.reason || null,
    clarificationRequired: dispatch.clarificationRequired === true,
    question: dispatch.question || null,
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
    validatedInterpretation = null,
    workerClaimToken = null,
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
    workerClaimToken,
    now: now()
  });
  if (!claimed?.ok) return claimed || fail('INBOUND_EVENT_CLAIM_FAILED');
  if (claimed.recovery === true) {
    if (typeof input.recoverInboundEvent !== 'function') {
      return fail('INBOUND_EVENT_RECOVERY_HANDLER_REQUIRED', { retrySafe: true });
    }
    let recovered;
    // Prefer the exact answer intent durably prepared before any journey
    // mutation. This survives an isolate interruption and avoids a second
    // AI interpretation of the same inbound free-text message.
    const recoveryPayload = claimed.previousResult?.recoveryPayload ??
      claimed.previousResult ?? claimed.preparedResult ?? null;
    try {
      recovered = await input.recoverInboundEvent({
        actorId, provider, eventId, messageHash,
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
            messageHash,
            validatedInterpretation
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
            actorId, provider, eventId, messageHash,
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
      validatedInterpretation
    });
  } catch (_) {
    result = fail('INBOUND_EVENT_PROCESSING_FAILED', { retrySafe: true });
  }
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
