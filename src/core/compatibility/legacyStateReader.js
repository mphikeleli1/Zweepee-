import { decodeLegacyState } from '../../privacy/legacyStateCrypto.js';

/**
 * Read-only bridge to the existing durable WhatsApp journey checkpoint.
 *
 * This is intentionally not a migration and never writes either legacy or
 * Core tables. The legacy checkpoint remains authoritative until an explicit,
 * separately tested ownership cutover is approved.
 */
const TABLE = 'mrai_journey_state';

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function normalisePhone(value) {
  const phone = String(value || '').replace(/[^0-9]/g, '');
  return /^\d{8,15}$/.test(phone) ? phone : null;
}

export function createLegacyStateReader(db, { stateEncryptionSecret = null, stateEncryptionRequired = false } = {}) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('A D1-compatible database binding is required');
  }

  return Object.freeze({
    async readSnapshot(actorPhone) {
      const phoneNumber = normalisePhone(actorPhone);
      if (!phoneNumber) return { ok: false, code: 'LEGACY_STATE_ACTOR_INVALID' };

      const row = await db.prepare(
        `SELECT state_json, updated_at FROM ${TABLE} WHERE phone_number = ? LIMIT 1`
      ).bind(phoneNumber).first();

      if (!row) {
        return {
          ok: true,
          outcome: 'LEGACY_STATE_EMPTY',
          source: TABLE,
          actorId: phoneNumber,
          sourceVersion: null,
          state: Object.freeze({})
        };
      }

      if (typeof row.state_json !== 'string') {
        return { ok: false, code: 'LEGACY_STATE_PAYLOAD_INVALID', retrySafe: false };
      }

      let state;
      try {
        const decoded = await decodeLegacyState(row.state_json, {
          secret: stateEncryptionSecret,
          purpose: 'employment-journey-d1',
          actorId: phoneNumber,
          recordId: 'mrai_journey_state',
          required: stateEncryptionRequired
        });
        state = decoded.value;
      } catch (error) {
        const code = String(error?.message || '').includes('PLAINTEXT_BLOCKED')
          ? 'LEGACY_STATE_PLAINTEXT_BLOCKED'
          : String(error?.message || '').includes('DECRYPTION_FAILED')
            ? 'LEGACY_STATE_DECRYPTION_FAILED'
            : String(error?.message || '').includes('LEGACY_SHAPE_INVALID')
            ? 'LEGACY_STATE_SHAPE_INVALID'
            : 'LEGACY_STATE_JSON_CORRUPT';
        return { ok: false, code, retrySafe: false };
      }
      if (!state || typeof state !== 'object' || Array.isArray(state)) {
        return { ok: false, code: 'LEGACY_STATE_SHAPE_INVALID', retrySafe: false };
      }

      const updatedAt = Number(row.updated_at);
      if (!Number.isSafeInteger(updatedAt) || updatedAt < 0) {
        return { ok: false, code: 'LEGACY_STATE_VERSION_INVALID', retrySafe: false };
      }

      return {
        ok: true,
        outcome: 'LEGACY_STATE_READ',
        source: TABLE,
        actorId: phoneNumber,
        sourceVersion: updatedAt,
        // Preserve the exact serialized checkpoint for deterministic import,
        // hashing and conflict detection. Never pass it to the AI interpreter.
        sourcePayload: row.state_json,
        state: deepFreeze(state)
      };
    }
  });
}
