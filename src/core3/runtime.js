import { createCoreV2Runtime } from '../core/runtime.js';
import { createCoreInboundEnvelope } from '../core/transport/inboundEnvelope.js';
import { createOwnershipGuardedD1 } from '../core/transport/ownershipGuardedDatabase.js';
import { createPreclaimedWhatsAppInboundEventStore } from './preclaimedWhatsAppInboundEventStore.js';
import { createCore3WhatsAppClaimCallbacks } from './whatsappClaimCallbacks.js';

const PROVIDERS = new Set(['GREEN_API', 'META_WEBHOOK']);
const CONTENT_TYPES = new Set(['TEXT', 'BUTTON', 'LOCATION', 'AUDIO', 'DOCUMENT', 'IMAGE']);
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

function validateEnvelope(envelope) {
  if (!envelope || envelope.schemaVersion !== '2.0') {
    return fail('CORE3_INBOUND_ENVELOPE_INVALID');
  }
  const checked = createCoreInboundEnvelope({
    provider: envelope.provider,
    eventId: envelope.eventId,
    actorId: envelope.actorId,
    receivedAt: envelope.receivedAt,
    correlationId: envelope.correlationId ?? null,
    content: envelope.content
  });
  if (!checked.ok) return fail('CORE3_' + checked.code);
  return { ok: true, value: checked.value };
}

/**
 * Core 3.0 production ingress composition.
 *
 * It deliberately reuses Core 2's strict interpreter, validated planner,
 * journey/task state machines, approval store and typed modality coordinator.
 * It does not create a second event ledger: the Worker preclaim is bound to
 * whatsapp_inbound_events and all writes remain fenced by the sender lease.
 *
 * This is the only public inbound method. There is no legacy natural-language
 * fallback if Core returns an unsupported, ambiguous or retryable result.
 */
export function createCore3Runtime({
  env,
  identity,
  assertWriteOwnership,
  deliverApplicationPack,
  executionService = null,
  capabilityAdapters = {},
  modalityAdapters = {},
  interpretInbound = null
} = {}) {
  if (typeof assertWriteOwnership !== 'function') {
    throw new TypeError('Core 3.0 production ingress requires the live sender-ownership fence');
  }
  if (!identity || !PROVIDERS.has(identity.provider) ||
      typeof identity.eventId !== 'string' || !identity.eventId.trim() ||
      typeof identity.actorId !== 'string' || !identity.actorId.trim() ||
      typeof identity.token !== 'string' || !identity.token.trim()) {
    throw new TypeError('Core 3.0 requires the exact Worker provider-event claim identity');
  }

  const guardedDb = createOwnershipGuardedD1(env?.DB, assertWriteOwnership);
  const callbacks = createCore3WhatsAppClaimCallbacks(
    guardedDb, env?.EXECUTION_DATA_ENCRYPTION_KEY
  );
  const inboundEventStore = createPreclaimedWhatsAppInboundEventStore({
    identity,
    ...callbacks
  });
  const core = createCoreV2Runtime({
    env, deliverApplicationPack, executionService, capabilityAdapters,
    modalityAdapters, interpretInbound, assertWriteOwnership, inboundEventStore
  });

  async function handleInboundEnvelope(envelope, {
    now, validatedInterpretation = null, legacyJourneyContextPresent = null
  } = {}) {
    const valid = validateEnvelope(envelope);
    if (!valid.ok) return valid;
    envelope = valid.value;
    if (typeof legacyJourneyContextPresent !== 'boolean') {
      return fail('CORE3_LEGACY_JOURNEY_CONTEXT_REQUIRED');
    }
    if (envelope.provider !== identity.provider ||
        envelope.eventId !== identity.eventId ||
        envelope.actorId !== identity.actorId) {
      return fail('CORE3_WORKER_CLAIM_ENVELOPE_MISMATCH');
    }
    try {
      await assertWriteOwnership();
    } catch (_) {
      return fail('CORE3_SENDER_OWNERSHIP_LOST', { retrySafe: true });
    }
    let result;
    try {
      result = await core.coordinateInboundEnvelope({
        envelope, validatedInterpretation, legacyJourneyContextPresent, now
      });
    } catch (_) {
      return fail('CORE3_COORDINATION_FAILED', { retrySafe: true });
    }
    if (result?.retrySafe === true) {
      return { ...result, coreVersion: '3.0', productionFallback: false };
    }
    return { ...(result || fail('CORE3_COORDINATOR_RETURNED_NO_RESULT')),
      coreVersion: '3.0', productionFallback: false };
  }

  return Object.freeze({
    handleInboundEnvelope,
    cancelTask: core.cancelTask,
    prepareAction: core.prepareAction,
    executeAction: core.executeAction,
    inspectLegacyState: core.inspectLegacyState,
    inspectLegacyFoodState: core.inspectLegacyFoodState,
    executionRegistry: core.executionRegistry,
    googleOAuth: core.googleOAuth
  });
}
