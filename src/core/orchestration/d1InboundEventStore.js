/**
 * Durable idempotency ledger for every inbound provider event.
 * A duplicate event is never reinterpreted against a newer journey state.
 */
const TABLE = 'core_v2_inbound_events';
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
    async claim({ provider, eventId, actorId, messageHash, now = Date.now() } = {}) {
      if (!validIdentity({ provider, eventId, actorId, messageHash })) return fail('INVALID_INBOUND_EVENT_IDENTITY');
      const token = crypto.randomUUID();
      const inserted = await db.prepare(`
        INSERT OR IGNORE INTO ${TABLE}
          (provider, event_id, actor_id, message_hash, status, claim_token, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'PROCESSING', ?, ?, ?)
      `).bind(provider, eventId, actorId, messageHash, token, now, now).run();
      if (Number(inserted?.meta?.changes || 0) === 1) {
        return { ok: true, claimed: true, token };
      }

      const row = await db.prepare(`
        SELECT actor_id, message_hash, status, result_json
        FROM ${TABLE} WHERE provider = ? AND event_id = ? LIMIT 1
      `).bind(provider, eventId).first();
      if (!row || row.actor_id !== actorId || row.message_hash !== messageHash) {
        return fail('INBOUND_EVENT_IDENTITY_CONFLICT');
      }
      if (row.status === 'COMPLETED' || row.status === 'RECOVERY_REQUIRED') {
        const result = parseResult(row.result_json);
        if (!result) return fail('INBOUND_EVENT_RESULT_CORRUPT');
        return { ok: true, replay: true, result, recoveryRequired: row.status === 'RECOVERY_REQUIRED' };
      }
      return fail('INBOUND_EVENT_ALREADY_PROCESSING');
    },

    async reclaimRecovery({ provider, eventId, actorId, messageHash, now = Date.now() } = {}) {
      if (!validIdentity({ provider, eventId, actorId, messageHash })) return fail('INVALID_INBOUND_EVENT_IDENTITY');
      const token = crypto.randomUUID();
      const updated = await db.prepare(`
        UPDATE ${TABLE}
        SET status = 'PROCESSING', claim_token = ?, updated_at = ?
        WHERE provider = ? AND event_id = ? AND actor_id = ? AND message_hash = ?
          AND status = 'RECOVERY_REQUIRED'
      `).bind(token, now, provider, eventId, actorId, messageHash).run();
      if (Number(updated?.meta?.changes || 0) !== 1) return fail('INBOUND_EVENT_RECOVERY_NOT_CLAIMED');
      const row = await db.prepare(`
        SELECT result_json FROM ${TABLE}
        WHERE provider = ? AND event_id = ? AND actor_id = ? AND message_hash = ? LIMIT 1
      `).bind(provider, eventId, actorId, messageHash).first();
      const previousResult = parseResult(row?.result_json);
      if (!previousResult) return fail('INBOUND_EVENT_RESULT_CORRUPT');
      return { ok: true, claimed: true, token, previousResult };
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
        SET status = 'COMPLETED', result_json = ?, claim_token = NULL, updated_at = ?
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
        SET status = 'RECOVERY_REQUIRED', result_json = ?, claim_token = NULL, updated_at = ?
        WHERE provider = ? AND event_id = ? AND actor_id = ? AND message_hash = ?
          AND status = 'PROCESSING' AND claim_token = ?
      `).bind(encoded, now, provider, eventId, actorId, messageHash, token).run();
      return Number(updated?.meta?.changes || 0) === 1
        ? { ok: true }
        : fail('INBOUND_EVENT_RECOVERY_NOT_RECORDED');
    }
  });
}
