const ID = /^[A-Za-z0-9:_-]{1,180}$/;
const HASH = /^[a-f0-9]{64}$/;
const validTime = (value) => Number.isSafeInteger(value) && value >= 0;

async function digest(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Short-lived browser access for one already-consented WhatsApp team member.
 * The invitation is exchanged by POST (not GET) so link-preview crawlers do
 * not consume it. Only token digests are persisted. Session resolution checks
 * the live WhatsApp membership row on every request, so member revocation
 * immediately invalidates browser access too.
 */
export function createProfessionalClientRoomAccessStore({ db, now = () => Date.now() } = {}) {
  if (!db?.prepare) throw new TypeError('PROFESSIONAL_CLIENT_ROOM_D1_REQUIRED');

  return Object.freeze({
    async issue({ actorId, workTaskId, clientRef, engagementId, memberId, ttlMs = 24 * 60 * 60 * 1000 } = {}) {
      if (![actorId,workTaskId,clientRef,engagementId].every(value => typeof value === 'string' && ID.test(value)) ||
          !HASH.test(memberId || '') || !Number.isSafeInteger(ttlMs) ||
          ttlMs < 60_000 || ttlMs > 7 * 24 * 60 * 60 * 1000) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_GRANT_INPUT_INVALID' };
      }
      const createdAt = now();
      if (!validTime(createdAt)) return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_CLOCK_INVALID' };
      try {
        const member = await db.prepare(`SELECT 1 AS ok
          FROM mrai_professional_client_whatsapp_links
          WHERE actor_id=? AND work_task_id=? AND client_ref=? AND engagement_id=?
            AND phone_hash=? AND status='ACTIVE' AND revoked_at IS NULL LIMIT 1`)
          .bind(actorId,workTaskId,clientRef,engagementId,memberId).first();
        if (!member) return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_MEMBER_NOT_ACTIVE' };
        const token = newToken();
        const grantHash = await digest(token);
        await db.prepare(`INSERT INTO mrai_professional_client_room_access
          (grant_hash,actor_id,work_task_id,client_ref,engagement_id,member_phone_hash,
           created_at,expires_at,consumed_at,session_hash,session_expires_at,revoked_at)
          VALUES (?,?,?,?,?,?,?, ?,NULL,NULL,NULL,NULL)`)
          .bind(grantHash,actorId,workTaskId,clientRef,engagementId,memberId,createdAt,createdAt+ttlMs).run();
        return { ok:true,token,expiresAt:createdAt+ttlMs,deliveryStatus:'NOT_SENT',
          clientRef,engagementId,access:'READ_ONLY_SHARED_ROOM' };
      } catch (_) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_GRANT_UNAVAILABLE',retrySafe:true };
      }
    },

    async exchange({ token, sessionTtlMs = 30 * 60 * 1000 } = {}) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,50}$/.test(token) ||
          !Number.isSafeInteger(sessionTtlMs) || sessionTtlMs < 60_000 || sessionTtlMs > 4 * 60 * 60 * 1000) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_EXCHANGE_INVALID' };
      }
      const at = now();
      if (!validTime(at)) return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_CLOCK_INVALID' };
      try {
        const grantHash = await digest(token);
        const sessionToken = newToken();
        const sessionHash = await digest(sessionToken);
        const updated = await db.prepare(`UPDATE mrai_professional_client_room_access
          SET consumed_at=?,session_hash=?,session_expires_at=?
          WHERE grant_hash=? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>?
            AND EXISTS (
              SELECT 1 FROM mrai_professional_client_whatsapp_links l
              WHERE l.actor_id=mrai_professional_client_room_access.actor_id
                AND l.work_task_id=mrai_professional_client_room_access.work_task_id
                AND l.client_ref=mrai_professional_client_room_access.client_ref
                AND l.engagement_id=mrai_professional_client_room_access.engagement_id
                AND l.phone_hash=mrai_professional_client_room_access.member_phone_hash
                AND l.status='ACTIVE' AND l.revoked_at IS NULL
            )`)
          .bind(at,sessionHash,at+sessionTtlMs,grantHash,at).run();
        if (Number(updated?.meta?.changes || 0) !== 1) {
          return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_GRANT_INVALID_EXPIRED_USED_OR_REVOKED' };
        }
        return { ok:true,sessionToken,expiresAt:at+sessionTtlMs,access:'READ_ONLY_SHARED_ROOM' };
      } catch (_) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_EXCHANGE_UNAVAILABLE',retrySafe:true };
      }
    },

    async revokeGrant({ actorId,workTaskId,clientRef,engagementId,memberId,token,now:at=now() } = {}) {
      if (![actorId,workTaskId,clientRef,engagementId].every(value => typeof value === 'string' && ID.test(value)) ||
          !HASH.test(memberId || '') || typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,50}$/.test(token) || !validTime(at)) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_GRANT_REVOKE_INVALID' };
      }
      try {
        const grantHash = await digest(token);
        const result = await db.prepare(`UPDATE mrai_professional_client_room_access SET revoked_at=?
          WHERE grant_hash=? AND actor_id=? AND work_task_id=? AND client_ref=? AND engagement_id=?
            AND member_phone_hash=? AND consumed_at IS NULL AND revoked_at IS NULL`)
          .bind(at,grantHash,actorId,workTaskId,clientRef,engagementId,memberId).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok:true,revoked:true }
          : { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_GRANT_NOT_FOUND' };
      } catch (_) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_GRANT_REVOKE_UNAVAILABLE',retrySafe:true };
      }
    },

    async resolveSession({ sessionToken } = {}) {
      if (typeof sessionToken !== 'string' || !/^[A-Za-z0-9_-]{40,50}$/.test(sessionToken)) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_SESSION_INVALID' };
      }
      const at = now();
      if (!validTime(at)) return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_CLOCK_INVALID' };
      try {
        const sessionHash = await digest(sessionToken);
        const row = await db.prepare(`SELECT a.actor_id,a.work_task_id,a.client_ref,a.engagement_id,
              a.member_phone_hash
          FROM mrai_professional_client_room_access a
          JOIN mrai_professional_client_whatsapp_links l
            ON l.actor_id=a.actor_id AND l.work_task_id=a.work_task_id
              AND l.client_ref=a.client_ref AND l.engagement_id=a.engagement_id
              AND l.phone_hash=a.member_phone_hash
          WHERE a.session_hash=? AND a.session_expires_at>? AND a.revoked_at IS NULL
            AND l.status='ACTIVE' AND l.revoked_at IS NULL LIMIT 1`)
          .bind(sessionHash,at).first();
        return row ? { ok:true,actorId:row.actor_id,workTaskId:row.work_task_id,
          clientRef:row.client_ref,engagementId:row.engagement_id,
          access:'READ_ONLY_SHARED_ROOM' }
          : { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_SESSION_EXPIRED_OR_REVOKED' };
      } catch (_) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_SESSION_LOOKUP_UNAVAILABLE',retrySafe:true };
      }
    },

    async revokeMember({ actorId,workTaskId,clientRef,engagementId,memberId,now:at=now() } = {}) {
      if (![actorId,workTaskId,clientRef,engagementId].every(value => typeof value === 'string' && ID.test(value)) ||
          !HASH.test(memberId || '') || !validTime(at)) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_REVOKE_INPUT_INVALID' };
      }
      try {
        await db.prepare(`UPDATE mrai_professional_client_room_access SET revoked_at=?,session_hash=NULL
          WHERE actor_id=? AND work_task_id=? AND client_ref=? AND engagement_id=? AND member_phone_hash=? AND revoked_at IS NULL`)
          .bind(at,actorId,workTaskId,clientRef,engagementId,memberId).run();
        return { ok:true,revoked:true };
      } catch (_) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_REVOKE_UNAVAILABLE',retrySafe:true };
      }
    }
  });
}
