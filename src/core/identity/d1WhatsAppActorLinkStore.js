/**
 * D1 store for explicit actor-to-WhatsApp account linking.
 *
 * An inviter authorizes an existing project actor. The invitee redeems a
 * high-entropy one-time code from a provider-authenticated inbound WhatsApp
 * event. Phone numbers remain in the inbound transport ledger, not this table.
 */
const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const CODE = /^[A-F0-9]{24}$/;
const PHONE = /^\d{7,15}$/;
const MAX_INVITE_MS = 24 * 60 * 60 * 1000;
const MAX_PROOF_AGE_MS = 90 * 24 * 60 * 60 * 1000;

const validTime = (value) => Number.isSafeInteger(value) && value >= 0;

async function sha256Hex(value) {
  const digest = new Uint8Array(await crypto.subtle.digest(
    'SHA-256', new TextEncoder().encode(value)
  ));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function newCode() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function createD1WhatsAppActorLinkStore(db) {
  if (!db?.prepare || typeof db.batch !== 'function') {
    throw new TypeError('A D1 database with prepare() and batch() is required');
  }

  return Object.freeze({
    async issueInvitation({
      invitationId, projectId, workspaceId, actorId, createdByActorId,
      now, expiresInMs = 15 * 60 * 1000
    } = {}) {
      if (![invitationId, projectId, workspaceId, actorId, createdByActorId].every((v) => ID.test(v || '')) ||
          !validTime(now) || !Number.isSafeInteger(expiresInMs) ||
          expiresInMs < 60 * 1000 || expiresInMs > MAX_INVITE_MS) {
        return { ok: false, code: 'WHATSAPP_LINK_INVITATION_INPUT_INVALID' };
      }
      let code;
      let codeHash;
      try {
        code = newCode();
        codeHash = await sha256Hex(code);
        const results = await db.batch([
          db.prepare(`UPDATE core_v2_whatsapp_actor_link_invitations
            SET status='REVOKED'
            WHERE actor_id=? AND status='OPEN'`).bind(actorId),
          db.prepare(`INSERT INTO core_v2_whatsapp_actor_link_invitations
            (invitation_id, project_id, workspace_id, actor_id, code_hash, status,
             expires_at, attempts, created_by_actor_id, created_at,
             redeemed_provider, redeemed_message_id, redeemed_at)
            SELECT ?, ?, ?, ?, ?, 'OPEN', ?, 0, ?, ?, NULL, NULL, NULL
            WHERE NOT EXISTS (
              SELECT 1 FROM core_v2_whatsapp_actor_links
              WHERE actor_id=? AND status='ACTIVE'
            )`)
            .bind(invitationId, projectId, workspaceId, actorId, codeHash,
              now + expiresInMs, createdByActorId, now, actorId)
        ]);
        if (Number(results?.[1]?.meta?.changes || 0) !== 1) {
          return { ok: false, code: 'WHATSAPP_ACTOR_ALREADY_LINKED' };
        }
        return {
          ok: true, invitationId, actorId, code,
          expiresAt: now + expiresInMs,
          delivery: 'INVITER_MUST_SHARE_CODE_PRIVATELY'
        };
      } catch (_) {
        return { ok: false, code: 'WHATSAPP_LINK_INVITATION_UNAVAILABLE', retrySafe: true };
      }
    },

    async redeemInvitation({ code, provider, messageId, processingToken, now } = {}) {
      if (typeof code !== 'string' || !CODE.test(code.trim().toUpperCase()) ||
          provider !== 'GREEN_API' || typeof messageId !== 'string' ||
          !messageId.trim() || messageId.length > 256 ||
          typeof processingToken !== 'string' || !processingToken.trim() ||
          !validTime(now)) {
        return { ok: false, code: 'WHATSAPP_LINK_REDEMPTION_INPUT_INVALID' };
      }
      let codeHash;
      try { codeHash = await sha256Hex(code.trim().toUpperCase()); }
      catch (_) { return { ok: false, code: 'WHATSAPP_LINK_CODE_HASH_UNAVAILABLE', retrySafe: true }; }

      try {
        const results = await db.batch([
          db.prepare(`UPDATE core_v2_whatsapp_actor_link_invitations
            SET status='REDEEMED', redeemed_provider=?, redeemed_message_id=?, redeemed_at=?
            WHERE code_hash=? AND status='OPEN' AND expires_at>? AND attempts<5
              AND NOT EXISTS (
                SELECT 1 FROM core_v2_whatsapp_actor_links l
                WHERE l.actor_id=core_v2_whatsapp_actor_link_invitations.actor_id
                  AND l.status='ACTIVE'
              )
              AND EXISTS (
                SELECT 1 FROM whatsapp_inbound_events e
                WHERE e.provider=? AND e.message_id=? AND e.status='PROCESSING'
                  AND e.processing_token=? AND e.identity_verified=1
                  AND e.actor_id GLOB '[0-9]*'
                  AND length(e.actor_id) BETWEEN 7 AND 15
                  AND e.actor_id NOT GLOB '*[^0-9]*'
              )`)
            .bind(provider, messageId, now, codeHash, now, provider, messageId, processingToken),
          db.prepare(`INSERT INTO core_v2_whatsapp_actor_links
            (actor_id, provider, inbound_message_id, verified_at, status, created_at, revoked_at, revoked_by_actor_id)
            SELECT i.actor_id, ?, ?, ?, 'ACTIVE', ?, NULL, NULL
            FROM core_v2_whatsapp_actor_link_invitations i
            WHERE i.code_hash=? AND i.status='REDEEMED'
              AND i.redeemed_provider=? AND i.redeemed_message_id=? AND i.redeemed_at=?
              AND EXISTS (
                SELECT 1 FROM whatsapp_inbound_events e
                WHERE e.provider=? AND e.message_id=? AND e.status='PROCESSING'
                  AND e.processing_token=? AND e.identity_verified=1
              )
            ON CONFLICT(actor_id) DO NOTHING`)
            .bind(provider, messageId, now, now, codeHash,
              provider, messageId, now, provider, messageId, processingToken)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1) {
          const invitation = await db.prepare(`SELECT status, expires_at FROM core_v2_whatsapp_actor_link_invitations
            WHERE code_hash=? LIMIT 1`).bind(codeHash).first();
          if (!invitation) return { ok: false, code: 'WHATSAPP_LINK_CODE_INVALID' };
          if (invitation.status !== 'OPEN') return { ok: false, code: 'WHATSAPP_LINK_INVITATION_NOT_OPEN' };
          if (invitation.expires_at <= now) return { ok: false, code: 'WHATSAPP_LINK_INVITATION_EXPIRED' };
          return { ok: false, code: 'WHATSAPP_LINK_REDEMPTION_NOT_AUTHENTICATED' };
        }
        if (Number(results?.[1]?.meta?.changes || 0) !== 1) {
          return { ok: false, code: 'WHATSAPP_ACTOR_LINK_CONFLICT' };
        }
        const row = await db.prepare(`SELECT actor_id FROM core_v2_whatsapp_actor_links
          WHERE provider=? AND inbound_message_id=? AND status='ACTIVE' LIMIT 1`)
          .bind(provider, messageId).first();
        return row?.actor_id
          ? { ok: true, actorId: row.actor_id, provider, verifiedAt: now }
          : { ok: false, code: 'WHATSAPP_ACTOR_LINK_NOT_CONFIRMED', retrySafe: true };
      } catch (_) {
        return { ok: false, code: 'WHATSAPP_LINK_REDEMPTION_UNAVAILABLE', retrySafe: true };
      }
    },

    async resolveActorForInbound({ provider, messageId, processingToken, senderAddress, now } = {}) {
      const supportedProvider = provider === 'GREEN_API' || provider === 'META_WEBHOOK';
      const senderMatch = typeof senderAddress === 'string'
        ? senderAddress.match(/^(\d{7,15})(?:@c\.us|@s\.whatsapp\.net)?$/)
        : null;
      if (!supportedProvider || typeof messageId !== 'string' || !messageId.trim() ||
          typeof processingToken !== 'string' || !processingToken.trim() ||
          !senderMatch || !validTime(now)) {
        return { ok: false, code: 'WHATSAPP_INBOUND_ACTOR_LOOKUP_INVALID' };
      }
      const digits = senderMatch[1];
      const acceptedSenderIds = [digits, digits + '@c.us', digits + '@s.whatsapp.net'];
      try {
        const event = await db.prepare(`SELECT actor_id, identity_verified, received_at
          FROM whatsapp_inbound_events
          WHERE provider=? AND message_id=? AND processing_token=?
            AND status='PROCESSING' LIMIT 1`)
          .bind(provider, messageId, processingToken).first();
        if (!event || event.identity_verified !== 1 || !acceptedSenderIds.includes(event.actor_id)) {
          return { ok: false, code: 'WHATSAPP_INBOUND_IDENTITY_NOT_VERIFIED' };
        }
        // Explicit actor links are Green-API-only by schema. A signed Meta
        // webhook can use the canonical phone actor but never inherits that link.
        const linked = provider === 'GREEN_API'
          ? await db.prepare(`SELECT l.actor_id
              FROM core_v2_whatsapp_actor_links l
              JOIN whatsapp_inbound_events e
                ON e.provider=l.provider AND e.message_id=l.inbound_message_id
              WHERE l.provider='GREEN_API' AND l.status='ACTIVE'
                AND e.status='COMPLETED' AND e.identity_verified=1
                AND e.updated_at>=? AND e.actor_id IN (?, ?, ?)
              LIMIT 1`)
            .bind(Math.max(0, now - MAX_PROOF_AGE_MS), ...acceptedSenderIds).first()
          : null;
        if (!Number.isSafeInteger(event.received_at) || event.received_at < 0) {
          return { ok: false, code: 'WHATSAPP_INBOUND_IDENTITY_TIMESTAMP_INVALID' };
        }
        return {
          ok: true,
          actorId: linked?.actor_id || digits,
          linked: !!linked?.actor_id,
          canonicalPhoneActor: !linked?.actor_id,
          provider,
          channel: 'WHATSAPP',
          verified: true,
          identityVersion: String(event.received_at),
          receivedAt: event.received_at,
          address: digits + '@c.us'
        };
      } catch (_) {
        return { ok: false, code: 'WHATSAPP_INBOUND_ACTOR_LOOKUP_UNAVAILABLE', retrySafe: true };
      }
    },

    async resolveActorForVerifiedSender({ provider, senderAddress, now } = {}) {
      if (provider !== 'GREEN_API' || typeof senderAddress !== 'string' ||
          !/^\d{7,15}(?:@c\.us)?$/.test(senderAddress) || !validTime(now)) {
        return { ok: false, code: 'WHATSAPP_SENDER_LOOKUP_INVALID' };
      }
      const digits = senderAddress.replace(/@c\.us$/, '');
      try {
        const row = await db.prepare(`SELECT l.actor_id
          FROM core_v2_whatsapp_actor_links l
          JOIN whatsapp_inbound_events e
            ON e.provider=l.provider AND e.message_id=l.inbound_message_id
          WHERE l.provider='GREEN_API' AND l.status='ACTIVE'
            AND e.status='COMPLETED' AND e.identity_verified=1
            AND e.updated_at>=? AND e.actor_id IN (?, ?)
          LIMIT 1`)
          .bind(Math.max(0, now - MAX_PROOF_AGE_MS), digits, digits + '@c.us').first();
        if (row?.actor_id) return { ok: true, actorId: row.actor_id, linked: true };
        return { ok: false, code: 'WHATSAPP_SENDER_NOT_LINKED' };
      } catch (_) {
        return { ok: false, code: 'WHATSAPP_SENDER_LOOKUP_UNAVAILABLE', retrySafe: true };
      }
    },

    async resolveRecipient({ actorId, now, maxProofAgeMs = MAX_PROOF_AGE_MS } = {}) {
      if (!ID.test(actorId || '') || !validTime(now) ||
          !Number.isSafeInteger(maxProofAgeMs) || maxProofAgeMs < 60_000 ||
          maxProofAgeMs > 365 * 24 * 60 * 60 * 1000) {
        return { ok: false, code: 'WHATSAPP_ACTOR_LINK_LOOKUP_INVALID' };
      }
      try {
        const cutoff = Math.max(0, now - maxProofAgeMs);
        const linked = await db.prepare(`SELECT l.actor_id, l.provider, l.inbound_message_id,
            e.actor_id AS verified_sender, e.updated_at AS proof_updated_at
          FROM core_v2_whatsapp_actor_links l
          JOIN whatsapp_inbound_events e
            ON e.provider=l.provider AND e.message_id=l.inbound_message_id
          WHERE l.actor_id=? AND l.status='ACTIVE' AND l.provider='GREEN_API'
            AND e.status='COMPLETED' AND e.identity_verified=1
            AND e.updated_at>=?
          LIMIT 1`)
          .bind(actorId, cutoff).first();

        if (linked && PHONE.test(linked.verified_sender || '') &&
            Number.isSafeInteger(linked.proof_updated_at) &&
            now - linked.proof_updated_at <= maxProofAgeMs) {
          return {
            ok: true, actorId, provider: 'GREEN_API', channel: 'WHATSAPP',
            verified: true, active: true,
            identityVersion: String(linked.proof_updated_at),
            address: linked.verified_sender + '@c.us'
          };
        }

        // Canonical phone actors may receive reminders on the same verified
        // Green-API number even when they have not linked a separate project actor.
        if (PHONE.test(actorId)) {
          const green = await db.prepare(`SELECT actor_id AS verified_sender,
              updated_at AS proof_updated_at
            FROM whatsapp_inbound_events
            WHERE provider='GREEN_API' AND status='COMPLETED'
              AND identity_verified=1 AND actor_id=? AND updated_at>=?
            ORDER BY updated_at DESC LIMIT 1`)
            .bind(actorId, cutoff).first();
          if (green && green.verified_sender === actorId &&
              Number.isSafeInteger(green.proof_updated_at) &&
              now - green.proof_updated_at <= maxProofAgeMs) {
            return {
              ok:true,actorId,provider:'GREEN_API',channel:'WHATSAPP',
              verified:true,active:true,identityVersion:String(green.proof_updated_at),
              address:green.verified_sender + '@c.us'
            };
          }
        }

        // Meta identities are not actor-linked by invitation. A canonical
        // phone actor may inspect its legacy checkpoint only when a completed,
        // signed Meta event has already been fenced to that exact Core actor.
        if (PHONE.test(actorId)) {
          const meta = await db.prepare(`SELECT actor_id AS verified_sender,
              updated_at AS proof_updated_at
            FROM whatsapp_inbound_events
            WHERE provider='META_WEBHOOK' AND status='COMPLETED'
              AND identity_verified=1 AND core_actor_id=? AND actor_id=?
              AND updated_at>=?
            ORDER BY updated_at DESC LIMIT 1`)
            .bind(actorId, actorId, cutoff).first();
          if (meta && meta.verified_sender === actorId &&
              Number.isSafeInteger(meta.proof_updated_at) &&
              now - meta.proof_updated_at <= maxProofAgeMs) {
            return {
              ok: true, actorId, provider: 'META_WEBHOOK', channel: 'WHATSAPP',
              verified: true, active: true,
              identityVersion: String(meta.proof_updated_at),
              address: meta.verified_sender + '@c.us'
            };
          }
        }
        return { ok: false, code: 'WHATSAPP_ACTOR_LINK_UNVERIFIED' };
      } catch (_) {
        return { ok: false, code: 'WHATSAPP_ACTOR_LINK_LOOKUP_UNAVAILABLE', retrySafe: true };
      }
    },

    async revokeLink({ actorId, revokedByActorId, now } = {}) {
      if (!ID.test(actorId || '') || !ID.test(revokedByActorId || '') || !validTime(now)) {
        return { ok: false, code: 'WHATSAPP_ACTOR_LINK_REVOCATION_INVALID' };
      }
      try {
        const results = await db.batch([
          db.prepare(`UPDATE core_v2_whatsapp_actor_links
            SET status='REVOKED', revoked_at=?, revoked_by_actor_id=?
            WHERE actor_id=? AND status='ACTIVE'`)
            .bind(now, revokedByActorId, actorId),
          db.prepare(`UPDATE core_v2_whatsapp_actor_link_invitations
            SET status='REVOKED'
            WHERE actor_id=? AND status='OPEN'`).bind(actorId)
        ]);
        return Number(results?.[0]?.meta?.changes || 0) === 1
          ? { ok: true, actorId, revoked: true }
          : { ok: false, code: 'WHATSAPP_ACTOR_LINK_NOT_ACTIVE' };
      } catch (_) {
        return { ok: false, code: 'WHATSAPP_ACTOR_LINK_REVOCATION_UNAVAILABLE', retrySafe: true };
      }
    }
  });
}
