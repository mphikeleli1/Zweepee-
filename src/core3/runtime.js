import { interpretInboundMessage } from "../core/interpretation/interpreter.js";
import { createCore3D1Store } from "./d1Store.js";
import { createCore3D1JourneyStore } from "./d1JourneyStore.js";\nimport { createCore3OutboundStore } from "./outboundStore.js";
import { createCore3Orchestrator } from "./orchestrator.js";
import { createCore3Executor } from "./executor.js";
import { Core3CapabilityRegistry } from "./capabilityRegistry.js";
import { assertCore3CapabilityCoverage, validateCore3IntentManifest } from "./intentManifest.js";
import { createCore3SenderLockPort } from "./senderLockPort.js";
import { normalizeCore3InboundEvent } from "./inboundEvent.js";
import { createCore3Scheduler } from "./scheduler.js";
import { handleCore3ApprovalButton } from "./approvalButton.js";
import { prepareCore3ActorForInbound } from "./actorRecovery.js";
import { createCore3JourneyAdapterResolver } from "./journeyAdapters/employment.js";

/**
 * Single Core 3 assembly point. The Worker supplies its already-authenticated
 * provider event and the existing durable WhatsApp inbound claim token.
 * No legacy session/router is imported here.
 */
export function createCore3Runtime({ env, capabilities = [], journeyAdapters = null, senderLocks, allowPartialCapabilities = false, now = () => Date.now() } = {}) {
  if (!env?.DB?.prepare || typeof env.DB.batch !== "function") {
    throw new Error("CORE3_D1_BINDING_REQUIRED");
  }
  if (!env?.AI || typeof env.AI.run !== "function") {
    throw new Error("CORE3_AI_BINDING_REQUIRED");
  }
  const encryptionSecret = env.EXECUTION_DATA_ENCRYPTION_KEY;
  if (typeof encryptionSecret !== "string" || encryptionSecret.length < 32) {
    throw new Error("CORE3_EXECUTION_DATA_KEY_REQUIRED");
  }
  const identitySecret = env.CORE3_IDENTITY_HMAC_KEY;
  if (typeof identitySecret !== "string" || identitySecret.length < 32) {
    throw new Error("CORE3_IDENTITY_HMAC_KEY_REQUIRED");
  }

  const senderLockPort = senderLocks || createCore3SenderLockPort(env.USER_PASSPORT_DO);
  if (typeof senderLockPort?.assertOwned !== "function") {
    throw new Error("CORE3_SENDER_LOCK_VERIFIER_REQUIRED");
  }

  const registry = capabilities instanceof Core3CapabilityRegistry
    ? capabilities
    : new Core3CapabilityRegistry(capabilities);
  // Partial coverage is an explicit canary-only opt-in. The orchestrator fails closed
  // with CAPABILITY_UNAVAILABLE for every intent without a registered adapter.
  // Full canonical coverage remains mandatory by default.
  if (allowPartialCapabilities === true) validateCore3IntentManifest();
  else assertCore3CapabilityCoverage(registry);
  const store = createCore3D1Store(env.DB,{encryptionSecret,identitySecret,now});
  const journeys = createCore3D1JourneyStore(env.DB,{encryptionSecret,identitySecret,now});\n  const outbound = createCore3OutboundStore(env.DB,{encryptionSecret,identitySecret,now});
  const claims = Object.freeze({ assertOwned: event => store.assertOwned(event) });

  const resolvedJourneyAdapters = journeyAdapters || createCore3JourneyAdapterResolver();
  const orchestrator = createCore3Orchestrator({
    interpreter: (event, journey) => interpretInboundMessage(
      env,
      event.message.text,
      { activeJourney: journey ? {
        ...journey,
        question: journey.question,
        answerContract: journey.answerContract
      } : null }
    ),
    registry,
    claims,
    senderLocks: senderLockPort,
    journeys,
    journeyAdapters: resolvedJourneyAdapters,
    store,
    now
  });
  const executor = createCore3Executor({ registry,store,now });
  const scheduler = createCore3Scheduler({ store,executor,now });
  async function handleInbound(input) {
    const event=normalizeCore3InboundEvent(input);
    const recovery=await prepareCore3ActorForInbound({
      event,claims,senderLocks:senderLockPort,executor
    });
    if (!recovery.ready) return recovery;

    const approvalResult=await handleCore3ApprovalButton({
      event,claims,senderLocks:senderLockPort,store,scheduler
    });
    if (approvalResult.handled) return {...approvalResult,recovery:{reconciled:recovery.reconciled,dispatched:recovery.dispatched}};

    const plan=await orchestrator.plan(event);
    if (!["PLANNED","PLAN_ALREADY_RECORDED"].includes(plan.status)) return {plan};
    await senderLockPort.assertOwned(event);
    const scheduled=await scheduler.advance({
      limit:25,actorId:event.actorId,provider:event.provider,eventId:event.eventId,
      assertOwned:()=>senderLockPort.assertOwned(event)
    });
    return {plan,scheduled,recovery:{reconciled:recovery.reconciled,dispatched:recovery.dispatched}};
  }

  return Object.freeze({
    registry,store,journeys,outbound,claims,orchestrator,executor,scheduler,journeyAdapters:resolvedJourneyAdapters,
    normalizeInbound:normalizeCore3InboundEvent,handleInbound
  });
}
