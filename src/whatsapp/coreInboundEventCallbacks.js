import { encryptInboundPayload } from './inboundPayloadCrypto.js';

const PROVIDERS = new Set(['GREEN_API', 'META_WEBHOOK']);
const HASH = /^[a-f0-9]{64}$/;
const fail = (code) => ({ ok: false, code });

function validIdentity(identity) {
  return identity && PROVIDERS.has(identity.provider) &&
    typeof identity.eventId === 'string' && identity.eventId.trim() &&
    typeof identity.actorId === 'string' && identity.actorId.trim() &&
    typeof identity.messageHash === 'string' && HASH.test(identity.messageHash) &&
    typeof identity.token === 'string' && identity.token.trim();
}

function encodeTime(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : Date.now();
}

/**
 * Durable callbacks for createPreclaimedWhatsAppInboundEventStore.
 * The Worker claim token remains the only processing authority.
 */
export function createWhatsAppCoreInboundEventCallbacks({ db, encryptionSecret } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('D1 database is required');
  if (typeof encryptionSecret !== 'string' || encryptionSecret.length < 32) {
    throw new TypeError('A valid inbound result encryption secret is required');
  }

  async function bindCoreMessageHash(identity) {
    if (!validIdentity(identity)) return fail('INVALID_CORE_INBOUND_IDENTITY');
    const updated = await db.prepare(`
      UPDATE whatsapp_inbound_events
      SET core_message_hash = ?, core_updated_at = ?
      WHERE provider = ? AND message_id = ? AND actor_id = ?
        AND status = 'PROCESSING' AND processing_token = ?
        AND (core_message_hash IS NULL OR core_message_hash = ?)
    `).bind(
      identity.messageHash, Date.now(), identity.provider, identity.eventId,
      identity.actorId, identity.token, identity.messageHash
    ).run();
    if (Number(updated?.meta?.changes || 0) === 1) return { ok: true };
    const row = await db.prepare(`
      SELECT actor_id, core_message_hash, status, processing_token
      FROM whatsapp_inbound_events WHERE provider = ? AND message_id = ? LIMIT 1
    `).bind(identity.provider, identity.eventId).first();
    return row?.actor_id === identity.actorId &&
      row?.core_message_hash === identity.messageHash &&
      row?.status === 'PROCESSING' && row?.processing_token === identity.token
      ? { ok: true }
      : fail('CORE_INBOUND_IDENTITY_BINDING_CONFLICT');
  }

  async function assertClaimOwnership(identity) {
    if (!validIdentity(identity)) return false;
    const row = await db.prepare(`
      SELECT actor_id, core_message_hash, status, processing_token
      FROM whatsapp_inbound_events WHERE provider = ? AND message_id = ? LIMIT 1
    `).bind(identity.provider, identity.eventId).first();
    return row?.actor_id === identity.actorId &&
      row?.core_message_hash === identity.messageHash &&
      row?.status === 'PROCESSING' &&
      row?.processing_token === identity.token;
  }

  // Diagnostic only: the completion SQL below is the atomic safety fence.
  async function hasUnresolvedActions(identity) {
    const row = await db.prepare(`
      SELECT COUNT(*) AS total FROM whatsapp_inbound_actions
      WHERE provider = ? AND message_id = ? AND status IN ('PROCESSING', 'UNCERTAIN')
    `).bind(identity.provider, identity.eventId).first();
    return Number(row?.total) > 0;
  }

  async function encryptedResult(result) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      return fail('CORE_INBOUND_RESULT_INVALID');
    }
    const encrypted = await encryptInboundPayload(result, encryptionSecret);
    return typeof encrypted === 'string' && encrypted.startsWith('enc:v1:')
      ? { ok: true, value: encrypted }
      : fail('CORE_INBOUND_RESULT_ENCRYPTION_FAILED');
  }

  async function markPhase({ identity, phase, now } = {}) {
    if (!validIdentity(identity)) return fail('INVALID_CORE_INBOUND_IDENTITY');
    if (!['SAFE_PREPARATION', 'SESSION_MUTATION', 'SIDE_EFFECT'].includes(phase)) {
      return fail('CORE_INBOUND_PHASE_INVALID');
    }
    const timestamp = encodeTime(now);
    const updated = await db.prepare(`
      UPDATE whatsapp_inbound_events
      SET processing_phase = CASE
            WHEN processing_phase = 'SIDE_EFFECT' THEN 'SIDE_EFFECT'
            WHEN processing_phase = 'SESSION_MUTATION' AND ? = 'SAFE_PREPARATION' THEN 'SESSION_MUTATION'
            WHEN processing_phase = 'SAFE_PREPARATION' AND ? = 'SAFE_PREPARATION' THEN 'SAFE_PREPARATION'
            ELSE ?
          END,
          side_effect_started_at = CASE
            WHEN ? = 'SIDE_EFFECT' THEN COALESCE(side_effect_started_at, ?)
            ELSE side_effect_started_at
          END,
          updated_at = ?, core_updated_at = ?
      WHERE provider = ? AND message_id = ? AND actor_id = ? AND core_message_hash = ?
        AND status = 'PROCESSING' AND processing_token = ?
    `).bind(
      phase, phase, phase, phase, timestamp, timestamp, timestamp,
      identity.provider, identity.eventId, identity.actorId,
      identity.messageHash, identity.token
    ).run();
    return Number(updated?.meta?.changes || 0) === 1
      ? { ok: true, phase }
      : fail('CORE_INBOUND_PHASE_NOT_RECORDED');
  }

  async function recordPreparedResult({ identity, result, now } = {}) {
    if (!validIdentity(identity)) return fail('INVALID_CORE_INBOUND_IDENTITY');
    const encoded = await encryptedResult(result);
    if (!encoded.ok) return encoded;
    const updated = await db.prepare(`
      UPDATE whatsapp_inbound_events
      SET core_prepared_result_json = ?, core_updated_at = ?
      WHERE provider = ? AND message_id = ? AND actor_id = ? AND core_message_hash = ?
        AND status = 'PROCESSING' AND processing_token = ?
    `).bind(
      encoded.value, encodeTime(now), identity.provider, identity.eventId,
      identity.actorId, identity.messageHash, identity.token
    ).run();
    return Number(updated?.meta?.changes || 0) === 1
      ? { ok: true }
      : fail('CORE_INBOUND_PREPARED_RESULT_NOT_RECORDED');
  }

  async function complete({ identity, result, now } = {}) {
    if (!validIdentity(identity)) return fail('INVALID_CORE_INBOUND_IDENTITY');
    const encoded = await encryptedResult(result);
    if (!encoded.ok) return encoded;
    const timestamp = encodeTime(now);
    const updated = await db.prepare(`
      UPDATE whatsapp_inbound_events
      SET status = 'COMPLETED', core_result_json = ?, core_prepared_result_json = NULL,
          processing_token = NULL, completed_at = ?, updated_at = ?, core_updated_at = ?
      WHERE provider = ? AND message_id = ? AND actor_id = ? AND core_message_hash = ?
        AND status = 'PROCESSING' AND processing_token = ?
        AND NOT EXISTS (
          SELECT 1 FROM whatsapp_inbound_actions
          WHERE provider = ? AND message_id = ? AND status IN ('PROCESSING', 'UNCERTAIN')
        )
    `).bind(
      encoded.value, timestamp, timestamp, timestamp, identity.provider,
      identity.eventId, identity.actorId, identity.messageHash, identity.token,
      identity.provider, identity.eventId
    ).run();
    if (Number(updated?.meta?.changes || 0) === 1) return { ok: true };
    if (await hasUnresolvedActions(identity)) return fail('CORE_INBOUND_ACTION_RECONCILIATION_REQUIRED');
    return fail('CORE_INBOUND_COMPLETION_NOT_RECORDED');
  }

  async function markRecoveryRequired({ identity, result, now } = {}) {
    if (!validIdentity(identity)) return fail('INVALID_CORE_INBOUND_IDENTITY');
    const encoded = await encryptedResult(result);
    if (!encoded.ok) return encoded;
    // Until Core writes its own durable phase marker around every state
    // mutation, a Core interruption is never proven safe for automatic replay.
    // Preserve the prepared result and quarantine for reconciliation.
    const status = 'UNCERTAIN';
    const timestamp = encodeTime(now);
    const updated = await db.prepare(`
      UPDATE whatsapp_inbound_events
      SET status = ?, core_result_json = ?, processing_token = NULL,
          updated_at = ?, core_updated_at = ?,
          last_error = ?
      WHERE provider = ? AND message_id = ? AND actor_id = ? AND core_message_hash = ?
        AND status = 'PROCESSING' AND processing_token = ?
    `).bind(
      status, encoded.value, timestamp, timestamp,
      'CORE_OUTCOME_REQUIRES_RECONCILIATION',
      identity.provider, identity.eventId, identity.actorId,
      identity.messageHash, identity.token
    ).run();
    return Number(updated?.meta?.changes || 0) === 1
      ? { ok: true, status, retrySafe: false }
      : fail('CORE_INBOUND_RECOVERY_NOT_RECORDED');
  }

  return Object.freeze({
    bindCoreMessageHash,
    markPhase,
    assertClaimOwnership,
    recordPreparedResult,
    complete,
    markRecoveryRequired
  });
}
