import { encryptInboundPayload } from '../whatsapp/inboundPayloadCrypto.js';

const PROVIDERS = new Set(['GREEN_API', 'META_WEBHOOK']);
const HASH = /^[a-f0-9]{64}$/;
const PHASES = new Set(['SAFE_PREPARATION', 'SESSION_MUTATION', 'SIDE_EFFECT']);
const fail = code => ({ ok: false, code });

function validIdentity(identity) {
  return identity && PROVIDERS.has(identity.provider) &&
    typeof identity.eventId === 'string' && identity.eventId.length > 0 && identity.eventId.length <= 256 &&
    typeof identity.actorId === 'string' && identity.actorId.length > 0 && identity.actorId.length <= 256 &&
    typeof identity.messageHash === 'string' && HASH.test(identity.messageHash) &&
    typeof identity.token === 'string' && identity.token.length > 0;
}

async function encryptedResult(result, secret) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return null;
  const encoded = await encryptInboundPayload(result, secret);
  return typeof encoded === 'string' ? encoded : null;
}

/**
 * Durable callbacks that bind Core's provider-neutral identity to the Worker's
 * existing whatsapp_inbound_events row. The Worker's processing token remains
 * the only claim/fencing authority; Core never creates a second event claim.
 */
export function createCore3WhatsAppClaimCallbacks(db, encryptionSecret) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('D1 binding required');
  if (typeof encryptionSecret !== 'string' || encryptionSecret.length < 32) {
    throw new TypeError('EXECUTION_DATA_ENCRYPTION_KEY is required for Core inbound result encryption');
  }

  async function assertClaimOwnership(identity) {
    if (!validIdentity(identity)) return false;
    const row = await db.prepare(`
      SELECT actor_id,core_message_hash,status,processing_token
      FROM whatsapp_inbound_events
      WHERE provider=? AND message_id=? LIMIT 1
    `).bind(identity.provider,identity.eventId).first();
    return row?.actor_id === identity.actorId &&
      row?.core_message_hash === identity.messageHash &&
      row?.status === 'PROCESSING' &&
      row?.processing_token === identity.token;
  }

  return Object.freeze({
    async bindCoreMessageHash(identity) {
      if (!validIdentity(identity)) return fail('CORE3_PRECLAIM_IDENTITY_INVALID');
      const result = await db.prepare(`
        UPDATE whatsapp_inbound_events
        SET actor_id=?,core_message_hash=?,core_updated_at=?
        WHERE provider=? AND message_id=? AND status='PROCESSING'
          AND processing_token=?
          AND (actor_id IS NULL OR actor_id=?)
          AND (core_message_hash IS NULL OR core_message_hash=?)
      `).bind(identity.actorId,identity.messageHash,Date.now(),
        identity.provider,identity.eventId,identity.token,
        identity.actorId,identity.messageHash).run();
      return Number(result?.meta?.changes || 0) === 1
        ? { ok: true } : fail('CORE3_PRECLAIM_BIND_CONFLICT');
    },

    assertClaimOwnership,

    async markPhase({ identity, phase, now = Date.now() }) {
      if (!validIdentity(identity) || !PHASES.has(phase)) return fail('CORE3_PHASE_INPUT_INVALID');
      const result = await db.prepare(`
        UPDATE whatsapp_inbound_events
        SET processing_phase=CASE WHEN processing_phase='SIDE_EFFECT' THEN 'SIDE_EFFECT' ELSE ? END,
            core_updated_at=?,updated_at=?
        WHERE provider=? AND message_id=? AND actor_id=? AND core_message_hash=?
          AND status='PROCESSING' AND processing_token=?
      `).bind(phase,now,now,identity.provider,identity.eventId,identity.actorId,
        identity.messageHash,identity.token).run();
      return Number(result?.meta?.changes || 0) === 1
        ? { ok: true } : fail('CORE3_PHASE_NOT_RECORDED');
    },

    async recordPreparedResult({ identity, result, now = Date.now() }) {
      if (!validIdentity(identity)) return fail('CORE3_PREPARED_RESULT_IDENTITY_INVALID');
      const encoded = await encryptedResult(result,encryptionSecret);
      if (!encoded) return fail('CORE3_PREPARED_RESULT_ENCRYPTION_FAILED');
      const saved = await db.prepare(`
        UPDATE whatsapp_inbound_events
        SET core_prepared_result_json=?,core_updated_at=?,updated_at=?
        WHERE provider=? AND message_id=? AND actor_id=? AND core_message_hash=?
          AND status='PROCESSING' AND processing_token=?
      `).bind(encoded,now,now,identity.provider,identity.eventId,identity.actorId,
        identity.messageHash,identity.token).run();
      return Number(saved?.meta?.changes || 0) === 1
        ? { ok: true } : fail('CORE3_PREPARED_RESULT_NOT_RECORDED');
    },

    async complete({ identity, result, now = Date.now() }) {
      if (!validIdentity(identity)) return fail('CORE3_COMPLETION_IDENTITY_INVALID');
      const encoded = await encryptedResult(result,encryptionSecret);
      if (!encoded) return fail('CORE3_RESULT_ENCRYPTION_FAILED');
      const saved = await db.prepare(`
        UPDATE whatsapp_inbound_events
        SET status='COMPLETED',core_result_json=?,core_updated_at=?,
            processing_token=NULL,completed_at=?,updated_at=?
        WHERE provider=? AND message_id=? AND actor_id=? AND core_message_hash=?
          AND status='PROCESSING' AND processing_token=?
      `).bind(encoded,now,now,now,identity.provider,identity.eventId,identity.actorId,
        identity.messageHash,identity.token).run();
      return Number(saved?.meta?.changes || 0) === 1
        ? { ok: true } : fail('CORE3_COMPLETION_NOT_RECORDED');
    },

    async markRecoveryRequired({ identity, result, now = Date.now() }) {
      if (!validIdentity(identity)) return fail('CORE3_RECOVERY_IDENTITY_INVALID');
      const encoded = await encryptedResult(result,encryptionSecret);
      if (!encoded) return fail('CORE3_RECOVERY_RESULT_ENCRYPTION_FAILED');
      const saved = await db.prepare(`
        UPDATE whatsapp_inbound_events
        SET status=CASE WHEN processing_phase='SAFE_PREPARATION' THEN 'RETRYABLE' ELSE 'UNCERTAIN' END,
            core_result_json=?,core_updated_at=?,processing_token=NULL,updated_at=?,last_error=?
        WHERE provider=? AND message_id=? AND actor_id=? AND core_message_hash=?
          AND status='PROCESSING' AND processing_token=?
      `).bind(encoded,now,now,String(result?.code || 'CORE3_RECOVERY_REQUIRED').slice(0,180),
        identity.provider,identity.eventId,identity.actorId,identity.messageHash,identity.token).run();
      return Number(saved?.meta?.changes || 0) === 1
        ? { ok: true } : fail('CORE3_RECOVERY_NOT_RECORDED');
    }
  });
}
