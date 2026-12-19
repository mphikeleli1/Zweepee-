import { isValidatedInterpretation } from "../core/interpretation/validator.js";
import { sealPlan, sha256Hex, validateTaskGraph } from "./plan.js";

const PROVIDERS = new Set(["GREEN_API", "META_WEBHOOK"]);
const MESSAGE_KINDS = new Set(["TEXT", "VOICE_TRANSCRIPT", "IMAGE_TEXT", "DOCUMENT_TEXT", "BUTTON", "LOCATION"]);
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const safeId = value => typeof value === "string" && value.length > 0 && value.length <= 256;

function interpretationMatchesSource(envelope, sourceText) {
  const spanMatches = span => span && Number.isInteger(span.start) &&
    Number.isInteger(span.end) && span.start >= 0 && span.end > span.start &&
    span.end <= sourceText.length && span.text === sourceText.slice(span.start, span.end);
  if (!Array.isArray(envelope?.tasks)) return false;
  for (const task of envelope.tasks) {
    if (!Array.isArray(task.evidence) || !task.evidence.length || !task.evidence.every(spanMatches)) return false;
    if (!Array.isArray(task.entities) || !task.entities.every(entity => spanMatches(entity.evidence) && entity.value === entity.evidence.text)) return false;
  }
  const answerEvidence = envelope.journey?.answer?.evidence;
  if (answerEvidence && (!spanMatches(answerEvidence) || answerEvidence.start !== 0 || answerEvidence.end !== sourceText.length)) return false;
  return true;
}

function validateEvent(event) {
  if (!isRecord(event) || !PROVIDERS.has(event.provider) || !safeId(event.eventId) ||
      !safeId(event.actorId) || !safeId(event.claimToken) ||
      !isRecord(event.senderLock) || !safeId(event.senderLock.token) ||
      !Number.isSafeInteger(event.senderLock.fence) || event.senderLock.fence < 1) {
    throw new Error("INVALID_CORE3_INBOUND_IDENTITY_OR_SENDER_FENCE");
  }
  if (!isRecord(event.message) || !MESSAGE_KINDS.has(event.message.kind)) throw new Error("INVALID_CORE3_MESSAGE_ENVELOPE");
  const kind = event.message.kind;
  if (["TEXT", "VOICE_TRANSCRIPT", "IMAGE_TEXT", "DOCUMENT_TEXT"].includes(kind)) {
    if (typeof event.message.text !== "string" || !event.message.text.trim() || event.message.text.length > 12000) {
      throw new Error("INVALID_CORE3_MESSAGE_TEXT");
    }
  } else if (kind === "BUTTON") {
    if (!isRecord(event.message.button) || !safeId(event.message.button.id) ||
        typeof event.message.button.title !== "string" || !event.message.button.title.trim()) {
      throw new Error("INVALID_CORE3_BUTTON_ENVELOPE");
    }
  } else if (kind === "LOCATION") {
    const point = event.message.location;
    if (!isRecord(point) || !Number.isFinite(point.latitude) || !Number.isFinite(point.longitude) ||
        point.latitude < -90 || point.latitude > 90 || point.longitude < -180 || point.longitude > 180) {
      throw new Error("INVALID_CORE3_LOCATION_ENVELOPE");
    }
  }
}

/**
 * Core 3.0 owns interpretation-to-plan authority.
 * This stage has no side-effect executor: it only validates, prepares and
 * durably records the complete plan. Execution is a separate guarded phase.
 *
 * Required ports:
 * - interpreter(event, journeyContext): returns the Core validated envelope
 * - claims.assertOwned(event): verifies the existing production inbound claim
 * - journeys.load(actorId): returns authoritative durable journey context
 * - store.savePlan(event, plan): atomically persists plan and all task rows
 * - store.recordClarification(event, result): persists a no-execution outcome
 */
export function createCore3Orchestrator({ interpreter, registry, claims, senderLocks, journeys, journeyAdapters = null, store, now = () => Date.now() }) {
  for (const [name, fn] of Object.entries({ interpreter, claims: claims?.assertOwned,
    senderLock: senderLocks?.assertOwned, journeys: journeys?.load, findJourneyAdvance: journeys?.findAdvance, loadPlan: store?.loadPlan,
    savePlan: store?.savePlan, recordClarification: store?.recordClarification })) {
    if (typeof fn !== "function") throw new TypeError("CORE3_PORT_REQUIRED:" + name);
  }
  if (!registry || typeof registry.getById !== "function" || typeof registry.listEnabled !== "function") throw new TypeError("CORE3_REGISTRY_REQUIRED");

  return Object.freeze({
    async plan(event) {
      validateEvent(event);
      await claims.assertOwned(event);
      await senderLocks.assertOwned(event);
      const replayedJourneyAdvance = await journeys.findAdvance(event.actorId,event.eventId);
      if (replayedJourneyAdvance) return replayedJourneyAdvance;
      const existingPlan = await store.loadPlan(event);
      if (existingPlan) {
        return { status: "PLAN_ALREADY_RECORDED", planHash: existingPlan.planHash, taskCount: existingPlan.taskCount };
      }
      if (["BUTTON", "LOCATION"].includes(event.message.kind)) {
        await store.recordClarification(event, { code: "TYPED_MODALITY_ADAPTER_NOT_REGISTERED" });
        return { status: "NEEDS_CLARIFICATION", code: "TYPED_MODALITY_ADAPTER_NOT_REGISTERED" };
      }
      if (event.message.kind === "VOICE_TRANSCRIPT" || event.message.kind === "IMAGE_TEXT" || event.message.kind === "DOCUMENT_TEXT") {
        const expectedSource = event.message.kind === "VOICE_TRANSCRIPT" ? "WHATSAPP_AUDIO"
          : event.message.kind === "IMAGE_TEXT" ? "WHATSAPP_IMAGE" : "WHATSAPP_DOCUMENT";
        const provenance = event.message.provenance;
        if (!isRecord(provenance) || provenance.sourceType !== expectedSource ||
            !safeId(provenance.sourceId) || !safeId(provenance.method) ||
            typeof provenance.confidence !== "number" || !Number.isFinite(provenance.confidence) ||
            provenance.confidence < 0 || provenance.confidence > 1 || provenance.confidence < 0.65) {
          await store.recordClarification(event, { code: "MEDIA_PROVENANCE_OR_CONFIDENCE_INVALID" });
          return { status: "NEEDS_CLARIFICATION", code: "MEDIA_PROVENANCE_OR_CONFIDENCE_INVALID" };
        }
      }
      const journey = await journeys.load(event.actorId);
      const interpreted = await interpreter(event, journey);
      if (!interpreted?.ok || !isValidatedInterpretation(interpreted.value)) {
        await store.recordClarification(event, { code: interpreted?.code || "INTERPRETATION_UNTRUSTED" });
        return { status: "NEEDS_CLARIFICATION", code: interpreted?.code || "INTERPRETATION_UNTRUSTED" };
      }

      const envelope = interpreted.value;
      if (!interpretationMatchesSource(envelope, event.message.text)) {
        await store.recordClarification(event, { code: "INTERPRETATION_SOURCE_MISMATCH" });
        return { status: "NEEDS_CLARIFICATION", code: "INTERPRETATION_SOURCE_MISMATCH" };
      }
      const disposition = envelope.journey.disposition;
      if (["HELP", "UNCLEAR"].includes(disposition)) {
        await store.recordClarification(event, { code: disposition });
        return { status: disposition === "HELP" ? "HELP" : "NEEDS_CLARIFICATION" };
      }
      if (disposition === "ANSWER") {
        if (envelope.tasks.length !== 0 || !journey ||
            envelope.journey.journeyId !== journey.journeyId ||
            envelope.journey.questionId !== journey.questionId ||
            envelope.journey.stateVersion !== journey.stateVersion) {
          await store.recordClarification(event, { code: "ACTIVE_JOURNEY_STALE_OR_MIXED" });
          return { status: "NEEDS_CLARIFICATION", code: "ACTIVE_JOURNEY_STALE_OR_MIXED" };
        }
        if (!journeys.get || typeof journeyAdapters?.resolve !== "function") {
          await store.recordClarification(event, { code: "JOURNEY_ADAPTER_NOT_REGISTERED" });
          return { status: "NEEDS_CLARIFICATION", code: "JOURNEY_ADAPTER_NOT_REGISTERED" };
        }
        const current = await journeys.get(event.actorId, journey.journeyId);
        if (!current || current.status !== "ACTIVE" || current.version !== journey.stateVersion ||
            current.question?.id !== journey.questionId) {
          await store.recordClarification(event, { code: "ACTIVE_JOURNEY_STALE_OR_MIXED" });
          return { status: "NEEDS_CLARIFICATION", code: "ACTIVE_JOURNEY_STALE_OR_MIXED" };
        }
        const adapter = await journeyAdapters.resolve(current);
        if (!adapter || typeof adapter.prepareAnswer !== "function") {
          await store.recordClarification(event, { code: "JOURNEY_ADAPTER_NOT_REGISTERED" });
          return { status: "NEEDS_CLARIFICATION", code: "JOURNEY_ADAPTER_NOT_REGISTERED" };
        }
        const transition = await adapter.prepareAnswer(Object.freeze({
          actorId: event.actorId, journey: current, answer: envelope.journey.answer.value,
          evidence: envelope.journey.answer.evidence, inboundEventId: event.eventId
        }));
        if (!isRecord(transition) || transition.ok !== true) {
          const code = transition?.code || "JOURNEY_ANSWER_REJECTED";
          await store.recordClarification(event, { code });
          return { status: "NEEDS_CLARIFICATION", code };
        }
        if (transition.accepted === false) {
          await store.recordClarification(event, { code: transition.code || "JOURNEY_ANSWER_NOT_ACCEPTED" });
          return { status: "JOURNEY_UNCHANGED", code: transition.code || "JOURNEY_ANSWER_NOT_ACCEPTED",
            response: transition.response || current.question.prompt };
        }
        const complete = transition.complete === true;
        if (!complete && (!isRecord(transition.nextQuestion) ||
            !safeId(transition.nextQuestion.id) || typeof transition.nextQuestion.prompt !== "string" ||
            !transition.nextQuestion.prompt.trim() || !isRecord(transition.nextQuestion.answerSchema))) {
          throw new Error("CORE3_JOURNEY_ADAPTER_NEXT_QUESTION_INVALID");
        }
        await claims.assertOwned(event);
        await senderLocks.assertOwned(event);
        const advanced = await journeys.advance({
          actorId: event.actorId, journeyId: current.journeyId, questionId: current.question.id,
          expectedVersion: current.version, answer: envelope.journey.answer.value,
          nextQuestion: complete ? null : transition.nextQuestion,
          nextData: transition.nextData, complete, inboundEventId: event.eventId,
          response: transition.response || transition.nextQuestion?.prompt || null
        });
        return {
          status: complete ? "JOURNEY_COMPLETED" : "JOURNEY_ADVANCED",
          journeyId: current.journeyId, version: advanced.version,
          questionId: advanced.questionId, replay: advanced.replay === true,
          response: transition.response || transition.nextQuestion?.prompt || null
        };
      }
      if (!["NONE", "NEW_REQUEST", "MIXED"].includes(disposition)) {
        await store.recordClarification(event, { code: "UNSUPPORTED_DISPOSITION" });
        return { status: "NEEDS_CLARIFICATION", code: "UNSUPPORTED_DISPOSITION" };
      }
      if (!envelope.tasks.length) {
        await store.recordClarification(event, { code: "NO_ACTIONABLE_TASKS" });
        return { status: "NEEDS_CLARIFICATION", code: "NO_ACTIONABLE_TASKS" };
      }

      const prepared = [];
      const internalTaskIds = new Map();
      for (let index = 0; index < envelope.tasks.length; index++) {
        const task = envelope.tasks[index];
        const internalIdHash = await sha256Hex({
          provider: event.provider, eventId: event.eventId, index,
          capabilityId: task.capabilityId, evidence: task.evidence
        });
        internalTaskIds.set(task.taskId, "task_" + internalIdHash.slice(0, 32));
      }
      for (let index = 0; index < envelope.tasks.length; index++) {
        const task = envelope.tasks[index];
        const capability = registry.getById(task.capabilityId);
        if (!capability) {
          await store.recordClarification(event, { code: "CAPABILITY_ADAPTER_UNAVAILABLE", taskIndex: index, capabilityId: task.capabilityId });
          return { status: "NEEDS_CLARIFICATION", code: "CAPABILITY_ADAPTER_UNAVAILABLE", taskIndex: index };
        }
        const capabilityContext = Object.freeze({
          actorId: event.actorId,
          task: Object.freeze({ ...task }),
          message: Object.freeze({ ...event.message }),
          journey
        });
        const health = await capability.health();
        if (!isRecord(health) || health.ready !== true) {
          await store.recordClarification(event, { code: health?.code || "CAPABILITY_ADAPTER_UNAVAILABLE", taskIndex: index });
          return { status: "NEEDS_CLARIFICATION", code: health?.code || "CAPABILITY_UNAVAILABLE", taskIndex: index };
        }
        const authorized = await capability.authorize(capabilityContext);
        if (authorized !== true) {
          await store.recordClarification(event, { code: "ACTOR_NOT_AUTHORIZED", taskIndex: index });
          return { status: "NEEDS_CLARIFICATION", code: "ACTOR_NOT_AUTHORIZED", taskIndex: index };
        }
        const policyDecision = await capability.policy(capabilityContext);
        if (!isRecord(policyDecision) || policyDecision.allowed !== true) {
          await store.recordClarification(event, { code: policyDecision?.code || "POLICY_BLOCKED", taskIndex: index });
          return { status: "NEEDS_CLARIFICATION", code: policyDecision?.code || "POLICY_BLOCKED", taskIndex: index };
        }
        const preparedResult = await capability.prepare(capabilityContext);
        if (!isRecord(preparedResult) || preparedResult.ok !== true || !isRecord(preparedResult.payload)) {
          await store.recordClarification(event, { code: preparedResult?.code || "TASK_PREPARATION_REJECTED", taskIndex: index });
          return { status: "NEEDS_CLARIFICATION", code: preparedResult?.code || "TASK_PREPARATION_REJECTED", taskIndex: index };
        }
        const sourceDependencies = capability.buildDependencies
          ? await capability.buildDependencies({ task, index, allTasks: envelope.tasks, prepared: preparedResult.payload })
          : [];
        if (!Array.isArray(sourceDependencies)) throw new Error("CAPABILITY_DEPENDENCY_CONTRACT_INVALID");
        const dependsOn = sourceDependencies.map(sourceId => internalTaskIds.get(sourceId) || sourceId);
        prepared.push({
          taskId: internalTaskIds.get(task.taskId),
          capabilityId: task.capabilityId,
          evidence: task.evidence,
          entities: task.entities,
          confidence: task.confidence,
          capability: { id: capability.id, version: capability.version },
          risk: capability.risk,
          requiresApproval: capability.requiresApproval || capability.risk === "HIGH" || capability.risk === "CRITICAL",
          dependsOn,
          prepared: preparedResult.payload,
          status: "PLANNED"
        });
      }

      validateTaskGraph(prepared);
      const plan = {
        schemaVersion: "3.0",
        provider: event.provider,
        eventId: event.eventId,
        actorId: event.actorId,
        createdAt: now(),
        interpretationId: envelope.interpretationId,
        journeyDisposition: disposition,
        journeyVersion: journey?.stateVersion ?? null,
        tasks: prepared
      };
      const sealed = await sealPlan(plan);
      await claims.assertOwned(event);
      await senderLocks.assertOwned(event);
      await store.savePlan(event, { ...plan, planHash: sealed.hash, canonical: sealed.canonical });
      return { status: "PLANNED", planHash: sealed.hash, taskCount: prepared.length };
    }
  });
}
