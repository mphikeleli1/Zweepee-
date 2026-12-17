/**
 * Durable idempotency ledger for every inbound provider event.
 * A duplicate event is never reinterpreted against a newer journey state.
 */
const TABLE = 'core_v2_inbound_events';
const PROCESSING_LEASE_MS = 120000;
const PROVIDERS = new Set(['GREEN_API', 'META_WEBHOOK']);
const fail = (code) => ({ ok: false, code });

function validIdentity({ provider, eventId, actorId, messageHash }) {
  return PROVIDERS.has(provider) &&
    typeof eventId === 'string' && eventId.trim().length > 0 && eventId.length <= 256 &&
    typeof actorId === 'string' && actorId.trim().length > 0 && actorId.length <= 256 &&
    typeof messageHash === 'string' && /^[a-f0-9]{64}$/.test(messageHash);
}

function parseResult(value) {
  if (typeof value !== 'string') return null;
  try {
    const result = JSON.parse(value);
    return result && typeof result === 'object' && !Array.isArray(result) ? result : null;
  } catch (_) {
    return null;
  }
}

export function createD1InboundEventStore(db) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('Cloudflare D1 binding is required');
  }

  return Object.freeze({
    async claim({ provider, eventId, actorId, messageHash, message, payload = null, eventTimestamp, now = Date.now() } = {}) {
      if (!validIdentity({ provider, eventId, actorId, messageHash }) ||
          typeof message !== 'string' || message.length > 20000 ||
          !Number.isSafeInteger(eventTimestamp) || eventTimestamp < 0) return fail('INVALID_INBOUND_EVENT_IDENTITY');
      let payloadJson = null;
      if (payload !== null) {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return fail('INVALID_INBOUND_EVENT_PAYLOAD');
        try { payloadJson = JSON.stringify(payload); } catch (_) { return fail('INBOUND_EVENT_PAYLOAD_NOT_SERIALIZABLE'); }
        if (!payloadJson || payloadJson.length > 256000) return fail('INBOUND_EVENT_PAYLOAD_TOO_LARGE');
      }
      const token = crypto.randomUUID();
      const leaseExpiresAt = now + PROCESSING_LEASE_MS;
      const inserted = await db.prepare(`
        INSERT OR IGNORE INTO ${TABLE}
          (provider, event_id, actor_id, message_hash, message_text, event_timestamp, payload_json, status, claim_token, lease_expires_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'PROCESSING', ?, ?, ?, ?)
      `).bind(provider, eventId, actorId, messageHash, message, eventTimestamp, payloadJson, token, leaseExpiresAt, now, now).run();
      if (Number(inserted?.meta?.changes || 0) === 1) {
        return { ok: true, claimed: true, token };
      }

      const row = await db.prepare(`
        SELECT actor_id, message_hash, message_text, event_timestamp, payload_json, status, result_json, lease_expires_at
        FROM ${TABLE} WHERE provider = ? AND event_id = ? LIMIT 1
      `).bind(provider, eventId).first();
      if (!row || row.actor_id !== actorId || row.message_hash !== messageHash ||
          (payloadJson !== null && row.payload_json !== payloadJson)) {
        return fail('INBOUND_EVENT_IDENTITY_CONFLICT');
      }
      if (row.status === 'COMPLETED' || row.status === 'RECOVERY_REQUIRED') {
        const result = parseResult(row.result_json);
        if (!result) return fail('INBOUND_EVENT_RESULT_CORRUPT');
        return { ok: true, replay: true, result, recoveryRequired: row.status === 'RECOVERY_REQUIRED' };
      }
      if (row.status === 'PROCESSING' && Number(row.lease_expires_at || 0) <= now) {
        const previousResult = row.result_json == null ? null : parseResult(row.result_json);
        if (row.result_json != null && !previousResult) return fail('INBOUND_EVENT_RESULT_CORRUPT');
        const recoveryToken = crypto.randomUUID();
        const reclaimed = await db.prepare(`
          UPDATE ${TABLE}
          SET claim_token = ?, lease_expires_at = ?, updated_at = ?
          WHERE provider = ? AND event_id = ? AND actor_id = ? AND message_hash = ?
            AND status = 'PROCESSING' AND lease_expires_at <= ?
        `).bind(
          recoveryToken, leaseExpiresAt, now, provider, eventId, actorId, messageHash, now
        ).run();
        if (Number(reclaimed?.meta?.changes || 0) !== 1) return fail('INBOUND_EVENT_ALREADY_PROCESSING');
        return {
          ok: true, claimed: true, recovery: true, staleInitial: previousResult === null,
          token: recoveryToken, previousResult,
          message: row.message_text,
          payload: row.payload_json == null ? null : parseResult(row.payload_json),
          eventTimestamp: Number(row.event_timestamp)
        };
      }
      return fail('INBOUND_EVENT_ALREADY_PROCESSING');
    },

    async reclaimRecovery({ provider, eventId, actorId, messageHash, previousResult, now = Date.now() } = {}) {
      if (!validIdentity({ provider, eventId, actorId, messageHash }) ||
          !previousResult || typeof previousResult !== 'object' || Array.isArray(previousResult)) {
        return fail('INVALID_INBOUND_EVENT_IDENTITY');
      }
      const token = crypto.randomUUID();
      const updated = await db.prepare(`
        UPDATE ${TABLE}
        SET status = 'PROCESSING', claim_token = ?, lease_expires_at = ?, updated_at = ?
        WHERE provider = ? AND event_id = ? AND actor_id = ? AND message_hash = ?
          AND status = 'RECOVERY_REQUIRED'
      `).bind(token, now + PROCESSING_LEASE_MS, now, provider, eventId, actorId, messageHash).run();
      if (Number(updated?.meta?.changes || 0) !== 1) return fail('INBOUND_EVENT_RECOVERY_NOT_CLAIMED');
      return { ok: true, claimed: true, token, previousResult };
    },

    async recordPreparedResult({ provider, eventId, actorId, messageHash, token, result, now = Date.now() } = {}) {
      if (!validIdentity({ provider, eventId, actorId, messageHash }) ||
          typeof token !== 'string' || !token || !result || typeof result !== 'object' || Array.isArray(result)) {
        return fail('INVALID_INBOUND_EVENT_PREPARED_RESULT');
      }
      let encoded;
      try { encoded = JSON.stringify(result); } catch (_) { return fail('INBOUND_EVENT_RESULT_NOT_SERIALIZABLE'); }
      if (!encoded || encoded.length > 120000) return fail('INBOUND_EVENT_RESULT_TOO_LARGE');
      const updated = await db.prepare(`
        UPDATE ${TABLE}
        SET result_json = ?, updated_at = ?
        WHERE provider = ? AND event_id = ? AND actor_id = ? AND message_hash = ?
          AND status = 'PROCESSING' AND claim_token = ?
      `).bind(encoded, now, provider, eventId, actorId, messageHash, token).run();
      return Number(updated?.meta?.changes || 0) === 1
        ? { ok: true }
        : fail('INBOUND_EVENT_PREPARED_RESULT_NOT_RECORDED');
    },

    async complete({ provider, eventId, actorId, messageHash, token, result, now = Date.now() } = {}) {
      if (!validIdentity({ provider, eventId, actorId, messageHash }) ||
          typeof token !== 'string' || !token || !result || typeof result !== 'object' || Array.isArray(result)) {
        return fail('INVALID_INBOUND_EVENT_COMPLETION');
      }
      let encoded;
      try { encoded = JSON.stringify(result); } catch (_) { return fail('INBOUND_EVENT_RESULT_NOT_SERIALIZABLE'); }
      if (!encoded || encoded.length > 120000) return fail('INBOUND_EVENT_RESULT_TOO_LARGE');
      const updated = await db.prepare(`
        UPDATE ${TABLE}
        SET status = 'COMPLETED', result_json = ?, message_text = NULL, payload_json = NULL, claim_token = NULL, lease_expires_at = NULL, updated_at = ?
        WHERE provider = ? AND event_id = ? AND actor_id = ? AND message_hash = ?
          AND status = 'PROCESSING' AND claim_token = ?
      `).bind(encoded, now, provider, eventId, actorId, messageHash, token).run();
      return Number(updated?.meta?.changes || 0) === 1
        ? { ok: true }
        : fail('INBOUND_EVENT_COMPLETION_NOT_RECORDED');
    },

    async markRecoveryRequired({ provider, eventId, actorId, messageHash, token, result, now = Date.now() } = {}) {
      if (!validIdentity({ provider, eventId, actorId, messageHash }) ||
          typeof token !== 'string' || !token || !result || typeof result !== 'object' || Array.isArray(result)) {
        return fail('INVALID_INBOUND_EVENT_RECOVERY');
      }
      let encoded;
      try { encoded = JSON.stringify(result); } catch (_) { return fail('INBOUND_EVENT_RESULT_NOT_SERIALIZABLE'); }
      if (!encoded || encoded.length > 120000) return fail('INBOUND_EVENT_RESULT_TOO_LARGE');
      const updated = await db.prepare(`
        UPDATE ${TABLE}
        SET status = 'RECOVERY_REQUIRED', result_json = ?, claim_token = NULL, lease_expires_at = NULL, updated_at = ?
        WHERE provider = ? AND event_id = ? AND actor_id = ? AND message_hash = ?
          AND status = 'PROCESSING' AND claim_token = ?
      `).bind(encoded, now, provider, eventId, actorId, messageHash, token).run();
      return Number(updated?.meta?.changes || 0) === 1
        ? { ok: true }
        : fail('INBOUND_EVENT_RECOVERY_NOT_RECORDED');
    }
  });
}
