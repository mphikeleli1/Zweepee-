/**
 * Verified WhatsApp contact resolution for project notifications.
 *
 * A provider-authenticated, completed inbound message proves control of the
 * sender address. Project actor IDs are canonical phone digits; the resolver
 * binds only an exact digit match to the Green-API direct-chat address. It
 * never searches contacts, guesses country codes, or uses candidate records.
 */
const PHONE = /^\d{7,15}$/;
const GREEN_CHAT = /^\d{7,15}@c\.us$/;
const MAX_PROOF_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export async function markWhatsAppInboundIdentityVerified(
  db, provider, messageId, token, now = Date.now()
) {
  if (!db?.prepare || !['GREEN_API', 'META_WEBHOOK'].includes(provider) ||
      typeof messageId !== 'string' || !messageId.trim() || messageId.length > 256 ||
      typeof token !== 'string' || !token.trim() ||
      !Number.isSafeInteger(now) || now < 0) {
    return { ok: false, code: 'WHATSAPP_IDENTITY_PROOF_INPUT_INVALID' };
  }
  try {
    const result = await db.prepare(`UPDATE whatsapp_inbound_events
      SET identity_verified=1, updated_at=?
      WHERE provider=? AND message_id=? AND status='PROCESSING'
        AND processing_token=? AND actor_id IS NOT NULL
        AND (
          (provider='GREEN_API' AND length(actor_id) BETWEEN 7 AND 20 AND actor_id NOT LIKE '%@g.us')
          OR provider='META_WEBHOOK'
        )`)
      .bind(now, provider, messageId, token).run();
    return Number(result?.meta?.changes || 0) === 1
      ? { ok: true }
      : { ok: false, code: 'WHATSAPP_IDENTITY_PROOF_NOT_RECORDED' };
  } catch (_) {
    return { ok: false, code: 'WHATSAPP_IDENTITY_PROOF_UNAVAILABLE', retrySafe: true };
  }
}

export function createD1VerifiedWhatsAppRecipientResolver({
  db, now = () => Date.now(), maxProofAgeMs = MAX_PROOF_AGE_MS
} = {}) {
  if (!db?.prepare || typeof now !== 'function' ||
      !Number.isSafeInteger(maxProofAgeMs) || maxProofAgeMs < 60_000 ||
      maxProofAgeMs > 365 * 24 * 60 * 60 * 1000) {
    throw new TypeError('A D1 database and bounded identity-proof clock are required');
  }

  return async function resolveVerifiedRecipient({ actorId, channel } = {}) {
    if (channel !== 'WHATSAPP' || typeof actorId !== 'string' || !PHONE.test(actorId)) {
      return { ok: false, code: 'WHATSAPP_ACTOR_ID_NOT_RESOLVABLE' };
    }
    const timestamp = now();
    if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
      return { ok: false, code: 'WHATSAPP_IDENTITY_CLOCK_INVALID' };
    }
    try {
      const row = await db.prepare(`SELECT actor_id, provider, updated_at
        FROM whatsapp_inbound_events
        WHERE provider='GREEN_API' AND status='COMPLETED' AND identity_verified=1
          AND updated_at >= ?
          AND (actor_id=? OR actor_id=?)
        ORDER BY updated_at DESC LIMIT 1`)
        .bind(Math.max(0, timestamp - maxProofAgeMs), actorId, actorId + '@c.us').first();
      if (!row || row.provider !== 'GREEN_API' ||
          ![actorId, actorId + '@c.us'].includes(row.actor_id) ||
          !Number.isSafeInteger(row.updated_at) || timestamp - row.updated_at > maxProofAgeMs) {
        return { ok: false, code: 'WHATSAPP_RECIPIENT_IDENTITY_UNVERIFIED' };
      }
      const address = GREEN_CHAT.test(row.actor_id) ? row.actor_id
        : PHONE.test(row.actor_id) ? row.actor_id + '@c.us' : null;
      if (!address) return { ok: false, code: 'WHATSAPP_RECIPIENT_IDENTITY_INVALID' };
      return {
        ok: true,
        actorId,
        provider: 'GREEN_API',
        channel: 'WHATSAPP',
        verified: true,
        active: true,
        identityVersion: String(row.updated_at),
        address
      };
    } catch (_) {
      return { ok: false, code: 'WHATSAPP_RECIPIENT_RESOLUTION_UNAVAILABLE', retrySafe: true };
    }
  };
}
