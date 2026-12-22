/**
 * Binds Core interpretation/recovery data to the Worker's existing inbound
 * event claim. This is deliberately not a second event-claim implementation.
 *
 * Migration 0065 supplies the core_* columns. The Worker remains responsible
 * for claiming and completing whatsapp_inbound_events with processing_token.
 */
const PROVIDERS = new Set(['GREEN_API', 'META_WEBHOOK']);
const HASH = /^[a-f0-9]{64}$/;
const fail = (code) => ({ ok: false, code });

function validIdentity({ provider, messageId, actorId, messageHash, workerClaimToken }) {
  return PROVIDERS.has(provider) &&
    typeof messageId === 'string' && messageId.trim().length > 0 && messageId.length <= 256 &&
    typeof actorId === 'string' && actorId.trim().length > 0 && actorId.length <= 256 &&
    HASH.test(messageHash || '') &&
    typeof workerClaimToken === 'string' && workerClaimToken.length >= 16 &&
    workerClaimToken.length <= 256;
}

function encode(value, maxLength = 120000) {
  try {
    const result = JSON.stringify(value);
    return result && result.length <= maxLength ? result : null;
  } catch (_) {
    return null;
  }
}

export function createWorkerInboundEventBinding(db) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('Worker D1 binding is required');
  }

  return Object.freeze({
    async claim({
      provider, eventId, actorId, messageHash, workerClaimToken,
      message, payload = null, eventTimestamp, now = Date.now()
    } = {}) {
      if (typeof eventId !== 'string' || eventId.length > 256 ||
          typeof message !== 'string' || message.length > 20000 ||
          !Number.isSafeInteger(eventTimestamp) || eventTimestamp < 0) {
        return fail('INVALID_WORKER_CORE_EVENT_CLAIM');
      }
      const bound = await this.bindCoreIdentity({
        provider, messageId: eventId, actorId, messageHash, workerClaimToken, now
      });
      if (!bound.ok) return fail(bound.code || 'WORKER_CORE_EVENT_BINDING_REJECTED');

      // A prepared answer is written before its journey adapter can mutate
      // Core state. Read it back under the same Worker claim so recovery can
      // resume that exact validated answer instead of asking AI again.
      const row = await db.prepare(`
        SELECT core_prepared_result_json, core_result_json
        FROM whatsapp_inbound_events
        WHERE provider = ? AND message_id = ? AND status = 'PROCESSING'
          AND processing_token = ? AND core_actor_id = ? AND core_message_hash = ?
        LIMIT 1
      `).bind(provider, eventId, workerClaimToken, actorId, messageHash).first();
      if (!row) return fail('WORKER_CORE_EVENT_PREPARED_RESULT_LOOKUP_REJECTED');
      let preparedResult = null;
      if (row.core_prepared_result_json != null) {
        try {
          const parsed = JSON.parse(row.core_prepared_result_json);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return fail('WORKER_CORE_EVENT_PREPARED_RESULT_CORRUPT');
          }
          preparedResult = parsed;
        } catch (_) {
          return fail('WORKER_CORE_EVENT_PREPARED_RESULT_CORRUPT');
        }
      }
      let previousResult = null;
      if (row.core_result_json != null) {
        try {
          previousResult = JSON.parse(row.core_result_json);
          if (!previousResult || typeof previousResult !== 'object' || Array.isArray(previousResult)) {
            return fail('WORKER_CORE_EVENT_RESULT_CORRUPT');
          }
        } catch (_) {
          return fail('WORKER_CORE_EVENT_RESULT_CORRUPT');
        }
        if (previousResult.recoveryRequired === true) {
          if (!previousResult.result || typeof previousResult.result !== 'object' || Array.isArray(previousResult.result)) {
            return fail('WORKER_CORE_EVENT_RECOVERY_RESULT_CORRUPT');
          }
          return {
            ok: true, claimed: true, recovery: true, token: workerClaimToken,
            previousResult: previousResult.result, preparedResult
          };
        }
        return { ok: true, replay: true, result: previousResult, preparedResult };
      }
      return { ok: true, claimed: true, token: workerClaimToken, preparedResult };
    },

    async recordPreparedResult({
      provider, eventId, actorId, messageHash, token, result, now = Date.now()
    } = {}) {
      return this.recordPreparedResultForWorker({
        provider, messageId: eventId, actorId, messageHash,
        workerClaimToken: token, result, now
      });
    },

    async complete({
      provider, eventId, actorId, messageHash, token, result, now = Date.now()
    } = {}) {
      return this.recordCoreResult({
        provider, messageId: eventId, actorId, messageHash,
        workerClaimToken: token, result, now
      });
    },

    async markRecoveryRequired({
      provider, eventId, actorId, messageHash, token, result, now = Date.now()
    } = {}) {
      return this.recordCoreResult({
        provider, messageId: eventId, actorId, messageHash,
        workerClaimToken: token, result: { recoveryRequired: true, result }, now
      });
    },
    async bindCoreIdentity({
      provider, messageId, actorId, messageHash, workerClaimToken, now = Date.now()
    } = {}) {
      if (!validIdentity({ provider, messageId, actorId, messageHash, workerClaimToken }) ||
          !Number.isSafeInteger(now) || now < 0) return fail('INVALID_WORKER_CORE_EVENT_BINDING');

      const updated = await db.prepare(`
        UPDATE whatsapp_inbound_events
        SET core_actor_id = ?, core_message_hash = ?, core_updated_at = ?
        WHERE provider = ? AND message_id = ? AND status = 'PROCESSING'
          AND processing_token = ?
          AND (core_actor_id IS NULL OR core_actor_id = ?)
          AND (core_message_hash IS NULL OR core_message_hash = ?)
      `).bind(
        actorId, messageHash, now, provider, messageId, workerClaimToken,
        actorId, messageHash
      ).run();

      return Number(updated?.meta?.changes || 0) === 1
        ? { ok: true, bound: true }
        : fail('WORKER_CORE_EVENT_BINDING_REJECTED');
    },

    async recordPreparedResultForWorker({
      provider, messageId, actorId, messageHash, workerClaimToken, result, now = Date.now()
    } = {}) {
      if (!validIdentity({ provider, messageId, actorId, messageHash, workerClaimToken }) ||
          !result || typeof result !== 'object' || Array.isArray(result) ||
          !Number.isSafeInteger(now) || now < 0) return fail('INVALID_WORKER_CORE_PREPARED_RESULT');
      const encoded = encode(result);
      if (!encoded) return fail('WORKER_CORE_PREPARED_RESULT_INVALID_OR_TOO_LARGE');

      const updated = await db.prepare(`
        UPDATE whatsapp_inbound_events
        SET core_prepared_result_json = ?, core_updated_at = ?
        WHERE provider = ? AND message_id = ? AND status = 'PROCESSING'
          AND processing_token = ? AND core_actor_id = ? AND core_message_hash = ?
      `).bind(
        encoded, now, provider, messageId, workerClaimToken, actorId, messageHash
      ).run();

      return Number(updated?.meta?.changes || 0) === 1
        ? { ok: true }
        : fail('WORKER_CORE_PREPARED_RESULT_NOT_RECORDED');
    },

    async recordCoreResult({
      provider, messageId, actorId, messageHash, workerClaimToken, result, now = Date.now()
    } = {}) {
      if (!validIdentity({ provider, messageId, actorId, messageHash, workerClaimToken }) ||
          !result || typeof result !== 'object' || Array.isArray(result) ||
          !Number.isSafeInteger(now) || now < 0) return fail('INVALID_WORKER_CORE_RESULT');
      const encoded = encode(result);
      if (!encoded) return fail('WORKER_CORE_RESULT_INVALID_OR_TOO_LARGE');

      const updated = await db.prepare(`
        UPDATE whatsapp_inbound_events
        SET core_result_json = ?, core_updated_at = ?
        WHERE provider = ? AND message_id = ? AND status = 'PROCESSING'
          AND processing_token = ? AND core_actor_id = ? AND core_message_hash = ?
      `).bind(
        encoded, now, provider, messageId, workerClaimToken, actorId, messageHash
      ).run();

      return Number(updated?.meta?.changes || 0) === 1
        ? { ok: true }
        : fail('WORKER_CORE_RESULT_NOT_RECORDED');
    }
  });
}
