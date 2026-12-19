import { createCoreV2Runtime } from '../runtime.js';
import { createPreclaimedWhatsAppInboundEventStore } from './preclaimedWhatsAppInboundEventStore.js';
import { renderWhatsAppCoreOutcome } from './whatsappCoreResponse.js';

const fail = (code) => ({ handled: true, ok: false, code, text: "I couldn't safely process that request. Nothing has been actioned." });

function encodeResult(result) {
  let encoded;
  try { encoded = JSON.stringify(result); } catch { return null; }
  return encoded && encoded.length <= 120000 ? encoded : null;
}

/**
 * Production WhatsApp -> Core 2.0 handoff.
 *
 * The Worker remains the owner of provider authentication, sender locking,
 * inbound deduplication and outbound delivery. Core adopts that exact claim;
 * it never creates a second provider-event claim. Unsupported capabilities or
 * legacy-owned active journeys are explicitly handed back to the Worker.
 */
export async function coordinateCoreWhatsAppInbound({
  env, message, validatedEnvelope, actorId, provider, eventId,
  eventClaim, eventTimestamp = Date.now(), legacyJourneyContextPresent = false,
  assertWriteOwnership
} = {}) {
  if (!env?.DB?.prepare || !env?.DB?.batch ||
      typeof env?.EXECUTION_DATA_ENCRYPTION_KEY !== 'string' ||
      env.EXECUTION_DATA_ENCRYPTION_KEY.length < 32 ||
      !env?.AI?.run || typeof assertWriteOwnership !== 'function' ||
      !eventClaim?.token || typeof message !== 'string' ||
      typeof actorId !== 'string' || !actorId.trim() ||
      typeof eventId !== 'string' || !eventId.trim() ||
      !validatedEnvelope || typeof validatedEnvelope !== 'object') {
    return { handled: false, handoffToWorker: true, reason: 'CORE_V2_PRODUCTION_HANDOFF_PREREQUISITES_MISSING' };
  }

  // Do not activate the new execution path until its D1 schema is present.
  // The current Worker claim remains the safe fallback while migrations are pending.
  try {
    await env.DB.prepare(`
      SELECT core_message_hash, core_prepared_result_json, core_result_json, core_updated_at
      FROM whatsapp_inbound_events LIMIT 0
    `).all();
    await env.DB.prepare('SELECT task_id FROM core_v2_tasks LIMIT 0').all();
    await env.DB.prepare('SELECT journey_id FROM core_v2_journeys LIMIT 0').all();
  } catch (_) {
    return { handled: false, handoffToWorker: true, reason: 'CORE_V2_SCHEMA_NOT_READY' };
  }

  const identity = { provider, eventId, actorId, token: eventClaim.token };
  // These existing high-volume flows have real production behaviour beyond
  // the current Core adapter's parity. Core has already validated their intent;
  // keep execution with the preserved deterministic Worker flow until parity
  // and user-facing result rendering are complete.
  const legacyParityIntents = new Set([
    'JOB_SEEKING', 'CV_REQUEST', 'APPLICATION_ANSWER_CORRECTION',
    'APPLICATION_PACK_ANSWER', 'FOOD_GROCERY_ORDER', 'RETAIL_SHOPPING',
    'BUSINESS_HELP', 'PROFILE_MANAGEMENT'
  ]);
  const requestedIntents = Array.isArray(validatedEnvelope.tasks)
    ? validatedEnvelope.tasks.map((task) => task?.intent).filter((intent) => typeof intent === 'string')
    : [];
  if (requestedIntents.some((intent) => legacyParityIntents.has(intent))) {
    return { handled: false, handoffToWorker: true, reason: 'CORE_ADAPTER_PARITY_PENDING' };
  }
  const assertClaimOwnership = async (expected) => {
    await assertWriteOwnership();
    const row = await env.DB.prepare(`
      SELECT actor_id, core_message_hash, status, processing_token
      FROM whatsapp_inbound_events
      WHERE provider=? AND message_id=? LIMIT 1
    `).bind(provider, eventId).first();
    return !!row && row.status === 'PROCESSING' &&
      row.processing_token === eventClaim.token &&
      row.actor_id === actorId &&
      row.core_message_hash === expected.messageHash;
  };

  const updateCoreResult = async ({ identity: bound, result, column }) => {
    const encoded = encodeResult(result);
    if (!encoded || !['core_prepared_result_json', 'core_result_json'].includes(column)) {
      return { ok: false, code: 'CORE_RESULT_INVALID_OR_TOO_LARGE' };
    }
    const updated = await env.DB.prepare(`
      UPDATE whatsapp_inbound_events
      SET ${column}=?, core_updated_at=?, updated_at=?
      WHERE provider=? AND message_id=? AND actor_id=? AND core_message_hash=?
        AND status='PROCESSING' AND processing_token=?
    `).bind(encoded, Date.now(), Date.now(), provider, eventId, actorId,
      bound.messageHash, eventClaim.token).run();
    return Number(updated?.meta?.changes || 0) === 1
      ? { ok: true } : { ok: false, code: 'CORE_RESULT_OWNERSHIP_LOST' };
  };

  const eventStore = createPreclaimedWhatsAppInboundEventStore({
    identity,
    async bindCoreMessageHash(bound) {
      await assertWriteOwnership();
      const updated = await env.DB.prepare(`
        UPDATE whatsapp_inbound_events
        SET core_message_hash=?, core_updated_at=?
        WHERE provider=? AND message_id=? AND actor_id=?
          AND status='PROCESSING' AND processing_token=?
          AND (core_message_hash IS NULL OR core_message_hash=?)
      `).bind(bound.messageHash, Date.now(), provider, eventId, actorId,
        eventClaim.token, bound.messageHash).run();
      if (Number(updated?.meta?.changes || 0) === 1) return { ok: true };
      const row = await env.DB.prepare(`
        SELECT core_message_hash, actor_id, status, processing_token
        FROM whatsapp_inbound_events WHERE provider=? AND message_id=? LIMIT 1
      `).bind(provider, eventId).first();
      return row?.actor_id === actorId && row?.status === 'PROCESSING' &&
        row?.processing_token === eventClaim.token && row?.core_message_hash === bound.messageHash
        ? { ok: true } : { ok: false, code: 'CORE_MESSAGE_HASH_BIND_FAILED' };
    },
    assertClaimOwnership,
    async markPhase({ identity: bound, phase }) {
      if (!['SAFE_PREPARATION', 'SESSION_MUTATION', 'SIDE_EFFECT'].includes(phase)) {
        return { ok: false, code: 'CORE_PHASE_INVALID' };
      }
      await assertWriteOwnership();
      const updated = await env.DB.prepare(`
        UPDATE whatsapp_inbound_events
        SET processing_phase=CASE WHEN processing_phase='SIDE_EFFECT' THEN 'SIDE_EFFECT' ELSE ? END,
            updated_at=?
        WHERE provider=? AND message_id=? AND actor_id=? AND core_message_hash=?
          AND status='PROCESSING' AND processing_token=?
      `).bind(phase, Date.now(), provider, eventId, actorId,
        bound.messageHash, eventClaim.token).run();
      return Number(updated?.meta?.changes || 0) === 1
        ? { ok: true } : { ok: false, code: 'CORE_PHASE_OWNERSHIP_LOST' };
    },
    async recordPreparedResult(input) {
      return updateCoreResult({ ...input, column: 'core_prepared_result_json' });
    },
    async complete(input) {
      return updateCoreResult({ ...input, column: 'core_result_json' });
    },
    async markRecoveryRequired(input) {
      const encoded = encodeResult(input.result);
      if (!encoded) return { ok: false, code: 'CORE_RECOVERY_RESULT_INVALID' };
      await assertWriteOwnership();
      const updated = await env.DB.prepare(`
        UPDATE whatsapp_inbound_events
        SET status='UNCERTAIN', processing_token=NULL, core_result_json=?,
            core_updated_at=?, updated_at=?, last_error='CORE_V2_RECOVERY_REQUIRED'
        WHERE provider=? AND message_id=? AND actor_id=? AND core_message_hash=?
          AND status='PROCESSING' AND processing_token=?
      `).bind(encoded, Date.now(), Date.now(), provider, eventId, actorId,
        input.identity.messageHash, eventClaim.token).run();
      return Number(updated?.meta?.changes || 0) === 1
        ? { ok: true } : { ok: false, code: 'CORE_RECOVERY_OWNERSHIP_LOST' };
    }
  });

  let runtime;
  try {
    runtime = createCoreV2Runtime({
      env,
      inboundEventStore: eventStore,
      assertWriteOwnership
    });
  } catch (error) {
    return { handled: false, handoffToWorker: true, reason: 'CORE_V2_RUNTIME_UNAVAILABLE' };
  }

  let result;
  try {
    result = await runtime.coordinateInbound({
      message,
      actorId,
      provider,
      eventId,
      eventTimestamp,
      validatedEnvelope,
      legacyJourneyContextPresent
    });
  } catch (error) {
    return fail('CORE_V2_COORDINATION_FAILED');
  }

  if (result?.handoffToWorker === true) {
    return { handled: false, handoffToWorker: true, result };
  }
  if (result?.retrySafe === true) {
    return {
      handled: true, ok: false, retrySafe: true,
      code: result.code || 'CORE_V2_RECOVERY_REQUIRED',
      text: renderWhatsAppCoreOutcome(result).text,
      result
    };
  }
  const rendered = renderWhatsAppCoreOutcome(result);
  return {
    handled: true,
    ok: result?.ok === true,
    retrySafe: false,
    text: rendered.text,
    outcome: rendered.outcome,
    result
  };
}
