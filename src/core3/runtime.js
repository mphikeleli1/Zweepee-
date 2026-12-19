import { interpretInboundMessage } from "../core/interpretation/interpreter.js";
import { createCore3D1Store } from "./d1Store.js";
import { createCore3D1JourneyStore } from "./d1JourneyStore.js";
import { createCore3Orchestrator } from "./orchestrator.js";
import { createCore3Executor } from "./executor.js";
import { Core3CapabilityRegistry } from "./capabilityRegistry.js";
import { assertCore3CapabilityCoverage } from "./intentManifest.js";
import { createCore3SenderLockPort } from "./senderLockPort.js";
import { normalizeCore3InboundEvent } from "./inboundEvent.js";
import { createCore3Scheduler } from "./scheduler.js";

/**
 * Single Core 3 assembly point. The Worker supplies its already-authenticated
 * provider event and the existing durable WhatsApp inbound claim token.
 * No legacy session/router is imported here.
 */
export function createCore3Runtime({ env, capabilities = [], senderLocks, now = () => Date.now() } = {}) {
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
  assertCore3CapabilityCoverage(registry);
  const store = createCore3D1Store(env.DB,{encryptionSecret,identitySecret,now});
  const journeys = createCore3D1JourneyStore(env.DB,{encryptionSecret,identitySecret,now});
  const claims = Object.freeze({ assertOwned: event => store.assertOwned(event) });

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
    store,
    now
  });
  const executor = createCore3Executor({ registry,store,now });
  const scheduler = createCore3Scheduler({ store,executor,now });
  async function handleInbound(input) {
    const event=normalizeCore3InboundEvent(input);
    await claims.assertOwned(event);
    await senderLockPort.assertOwned(event);

    // Approval controls are a typed, exact-ID path. They never become natural
    // language or a reusable YES. The stored approval determines the original
    // task/event that may be staged after this one-time consume.
    if (event.message.kind === "BUTTON" &&
        /^mrai:approve:[0-9a-f-]{36}$/.test(event.message.button.id)) {
      const approval = await store.consumeApprovalFromButton({
        provider:event.provider,eventId:event.eventId,actorId:event.actorId,
        buttonId:event.message.button.id
      });
      await senderLockPort.assertOwned(event);
      const scheduled = await scheduler.advance({
        limit:25,actorId:event.actorId,provider:approval.provider,eventId:approval.eventId
      });
      return {approval:{status:approval.status,duplicate:approval.duplicate===true},
        scheduled};
    }

    const plan=await orchestrator.plan(event);
    if (!["PLANNED","PLAN_ALREADY_RECORDED"].includes(plan.status)) return {plan};
    await senderLockPort.assertOwned(event);
    const scheduled=await scheduler.advance({
      limit:25,actorId:event.actorId,provider:event.provider,eventId:event.eventId
    });
    return {plan,scheduled};
  }

  return Object.freeze({
    registry,store,journeys,claims,orchestrator,executor,scheduler,
    normalizeInbound:normalizeCore3InboundEvent,handleInbound
  });
}
