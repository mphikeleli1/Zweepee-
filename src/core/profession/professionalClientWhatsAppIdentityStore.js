const ID = /^[A-Za-z0-9:_-]{1,180}$/;
const PHONE = /^\d{7,15}$/;
const HASH = /^[a-f0-9]{64}$/;
const PROVIDERS = new Set(['GREEN_API','META_WEBHOOK']);
const MEMBER_ROLES = new Set(['CLIENT_LEAD','CONTRIBUTOR','VIEWER','CLIENT_DECISION_MAKER']);
const MAX_INVITATION_MS = 7 * 24 * 60 * 60 * 1000;

const validTime = (value) => Number.isSafeInteger(value) && value >= 0;
const rolePermissions = (role) => ({
  CLIENT_LEAD: ['VIEW_SHARED','SUBMIT_INFORMATION','UPLOAD_DOCUMENTS','MESSAGE_PROFESSIONAL','COORDINATE_APPOINTMENTS'],
  CONTRIBUTOR: ['VIEW_SHARED','SUBMIT_INFORMATION','UPLOAD_DOCUMENTS','MESSAGE_PROFESSIONAL','COORDINATE_APPOINTMENTS'],
  VIEWER: ['VIEW_SHARED'],
  CLIENT_DECISION_MAKER: ['VIEW_SHARED','SUBMIT_INFORMATION','UPLOAD_DOCUMENTS','MESSAGE_PROFESSIONAL','ACKNOWLEDGE_CLIENT_DECISIONS']
}[role] || ['VIEW_SHARED']);
const validId = (value) => typeof value === 'string' && ID.test(value);
const normalizePhone = (value) => typeof value === 'string'
  ? value.trim().replace(/^\+/, '').replace(/[\s()-]/g, '') : '';

async function hmacPhone(secret, phone) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(phone)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}


async function phoneEncryptionKey(secret) {
  const material = new TextEncoder().encode('mrai-client-phone-encryption-v1:' + secret);
  const raw = new Uint8Array(await crypto.subtle.digest('SHA-256', material));
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt','decrypt']);
}
function encodeBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}
function decodeBase64Url(value) {
  const normal = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normal + '='.repeat((4 - normal.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
async function encryptPhone(secret, phone) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await phoneEncryptionKey(secret);
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(phone)));
  const combined = new Uint8Array(iv.length + encrypted.length);
  combined.set(iv); combined.set(encrypted, iv.length);
  return encodeBase64Url(combined);
}
async function decryptPhone(secret, ciphertext) {
  if (typeof ciphertext !== 'string' || ciphertext.length < 30 || ciphertext.length > 256) throw new Error('CLIENT_PHONE_CIPHERTEXT_INVALID');
  const combined = decodeBase64Url(ciphertext);
  if (combined.length < 29) throw new Error('CLIENT_PHONE_CIPHERTEXT_INVALID');
  const key = await phoneEncryptionKey(secret);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: combined.slice(0,12) }, key, combined.slice(12));
  const phone = new TextDecoder().decode(plain);
  if (!PHONE.test(phone)) throw new Error('CLIENT_PHONE_DECRYPTED_VALUE_INVALID');
  return phone;
}

async function hashInvitation(token) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Professional/client WhatsApp links are separate from professional actor links.
 * A client relationship is activated only by a provider-authenticated inbound
 * message containing the one-time invitation token from the pre-verified phone.
 * Raw phone numbers and invitation tokens are never persisted.
 */
export function createProfessionalClientWhatsAppIdentityStore({ db, phoneHashSecret, now = () => Date.now() } = {}) {
  if (!db?.prepare || typeof db.batch !== 'function') throw new TypeError('PROFESSIONAL_CLIENT_WHATSAPP_D1_REQUIRED');
  if (typeof phoneHashSecret !== 'string' || phoneHashSecret.length < 32) {
    throw new TypeError('PROFESSIONAL_CLIENT_PHONE_HASH_SECRET_REQUIRED');
  }

  return Object.freeze({
    async issueInvitation({ actorId, workTaskId, clientRef, engagementId, clientPhone, consentVersion, memberRole = 'CONTRIBUTOR', ttlMs = 48 * 60 * 60 * 1000 } = {}) {
      const phone = normalizePhone(clientPhone);
      if (![actorId,workTaskId,clientRef,engagementId].every(validId) ||
          !PHONE.test(phone) || !MEMBER_ROLES.has(memberRole) || typeof consentVersion !== 'string' ||
          !/^[A-Za-z0-9._:-]{1,80}$/.test(consentVersion) ||
          !Number.isSafeInteger(ttlMs) || ttlMs < 60_000 || ttlMs > MAX_INVITATION_MS) {
        return { ok:false, code:'PROFESSIONAL_CLIENT_WHATSAPP_INVITATION_INPUT_INVALID' };
      }
      const createdAt = now();
      if (!validTime(createdAt)) return { ok:false, code:'PROFESSIONAL_CLIENT_WHATSAPP_CLOCK_INVALID' };
      const token = newToken();
      const invitationHash = await hashInvitation(token);
      const phoneHash = await hmacPhone(phoneHashSecret, phone);
      try {
        await db.prepare(`INSERT INTO mrai_professional_client_whatsapp_invitations
          (invitation_hash,actor_id,work_task_id,client_ref,engagement_id,phone_hash,phone_ciphertext,
           consent_version,member_role,expires_at,status,created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?, 'PENDING', ?)`)
          .bind(invitationHash,actorId,workTaskId,clientRef,engagementId,phoneHash,
            await encryptPhone(phoneHashSecret, phone), consentVersion,memberRole,createdAt+ttlMs,createdAt).run();
        return { ok:true, token, expiresAt:createdAt+ttlMs, consentVersion, memberRole,
          deliveryStatus:'NOT_SENT', channel:'WHATSAPP' };
      } catch (_) {
        return { ok:false, code:'PROFESSIONAL_CLIENT_WHATSAPP_INVITATION_UNAVAILABLE', retrySafe:true };
      }
    },

    async revokeInvitation({ actorId, token, now: at = now() } = {}) {
      if (!validId(actorId) || typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,50}$/.test(token) || !validTime(at)) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_INVITATION_REVOKE_INVALID' };
      }
      try {
        const invitationHash = await hashInvitation(token);
        const result = await db.prepare(`UPDATE mrai_professional_client_whatsapp_invitations
          SET status='REVOKED',responded_at=?
          WHERE actor_id=? AND invitation_hash=? AND status='PENDING'`)
          .bind(at,actorId,invitationHash).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok:true,revoked:true }
          : { ok:false,code:'PROFESSIONAL_CLIENT_INVITATION_NOT_PENDING' };
      } catch (_) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_INVITATION_REVOKE_UNAVAILABLE',retrySafe:true };
      }
    },

    async respond({ token, senderPhone, decision, provider, messageId, processingToken, now: at = now() } = {}) {
      const phone = normalizePhone(senderPhone);
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,50}$/.test(token) ||
          !PHONE.test(phone) || !['ACCEPT','DECLINE'].includes(decision) ||
          !PROVIDERS.has(provider) || typeof messageId !== 'string' || !messageId.trim() ||
          messageId.length > 256 || typeof processingToken !== 'string' ||
          processingToken.length < 16 || processingToken.length > 256 || !validTime(at)) {
        return { ok:false, code:'PROFESSIONAL_CLIENT_WHATSAPP_RESPONSE_INVALID' };
      }
      let invitationHash, phoneHash;
      try {
        invitationHash = await hashInvitation(token);
        phoneHash = await hmacPhone(phoneHashSecret, phone);
      } catch (_) {
        return { ok:false, code:'PROFESSIONAL_CLIENT_WHATSAPP_IDENTITY_CRYPTO_UNAVAILABLE', retrySafe:true };
      }
      try {
        const event = await db.prepare(`SELECT 1 AS ok FROM whatsapp_inbound_events
          WHERE provider=? AND message_id=? AND processing_token=? AND status='PROCESSING'
            AND identity_verified=1 AND actor_id=? LIMIT 1`)
          .bind(provider,messageId,processingToken,phone).first();
        if (!event) return { ok:false, code:'PROFESSIONAL_CLIENT_WHATSAPP_SENDER_NOT_VERIFIED' };
        const status = decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
        if (decision === 'DECLINE') {
          const declined = await db.prepare(`UPDATE mrai_professional_client_whatsapp_invitations
            SET status='DECLINED',responded_at=?,provider=?,inbound_message_id=?
            WHERE invitation_hash=? AND phone_hash=? AND status='PENDING' AND expires_at>?`)
            .bind(at,provider,messageId,invitationHash,phoneHash,at).run();
          return Number(declined?.meta?.changes || 0) === 1
            ? { ok:true,status:'DECLINED',linked:false }
            : { ok:false,code:'PROFESSIONAL_CLIENT_WHATSAPP_INVITATION_INVALID_EXPIRED_OR_USED' };
        }
        const results = await db.batch([
          db.prepare(`UPDATE mrai_professional_client_whatsapp_invitations
            SET status='ACCEPTED',responded_at=?,provider=?,inbound_message_id=?
            WHERE invitation_hash=? AND phone_hash=? AND status='PENDING' AND expires_at>?`)
            .bind(at,provider,messageId,invitationHash,phoneHash,at),
          db.prepare(`INSERT INTO mrai_professional_client_whatsapp_links
            (actor_id,client_ref,engagement_id,work_task_id,phone_hash,phone_ciphertext,consent_version,member_role,consented_at,
             provider,inbound_message_id,status,revoked_at)
            SELECT actor_id,client_ref,engagement_id,work_task_id,phone_hash,phone_ciphertext,consent_version,member_role,?,
              ?,?,'ACTIVE',NULL
            FROM mrai_professional_client_whatsapp_invitations
            WHERE invitation_hash=? AND status='ACCEPTED'
              AND provider=? AND inbound_message_id=?
            ON CONFLICT(actor_id,client_ref,engagement_id,phone_hash)
            DO UPDATE SET work_task_id=excluded.work_task_id,phone_ciphertext=excluded.phone_ciphertext,consent_version=excluded.consent_version,member_role=excluded.member_role,consented_at=excluded.consented_at,
              provider=excluded.provider,inbound_message_id=excluded.inbound_message_id,
              status='ACTIVE',revoked_at=NULL`)
            .bind(at,provider,messageId,invitationHash,provider,messageId)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
            Number(results?.[1]?.meta?.changes || 0) !== 1) {
          return { ok:false,code:'PROFESSIONAL_CLIENT_WHATSAPP_ACCEPTANCE_UNCONFIRMED',retrySafe:true };
        }
        const row = await db.prepare(`SELECT actor_id,work_task_id,client_ref,engagement_id,consent_version,member_role
          FROM mrai_professional_client_whatsapp_invitations
          WHERE invitation_hash=? AND status='ACCEPTED' AND provider=? AND inbound_message_id=? LIMIT 1`)
          .bind(invitationHash,provider,messageId).first();
        if (!row) return { ok:false,code:'PROFESSIONAL_CLIENT_WHATSAPP_ACCEPTANCE_UNCONFIRMED',retrySafe:true };
        return { ok:true,status:'ACCEPTED',linked:true,actorId:row.actor_id,
          workTaskId:row.work_task_id,clientRef:row.client_ref,engagementId:row.engagement_id,consentVersion:row.consent_version,memberRole:row.member_role,memberId:phoneHash,consentedAt:at };
      } catch (_) {
        return { ok:false, code:'PROFESSIONAL_CLIENT_WHATSAPP_RESPONSE_UNAVAILABLE', retrySafe:true };
      }
    },

    async resolveClientRelationships({ senderPhone, provider, messageId, processingToken, now: at = now() } = {}) {
      const phone = normalizePhone(senderPhone);
      if (!PHONE.test(phone) || !PROVIDERS.has(provider) ||
          typeof messageId !== 'string' || !messageId.trim() || messageId.length > 256 ||
          typeof processingToken !== 'string' || processingToken.length < 16 ||
          processingToken.length > 256 || !validTime(at)) {
        return { ok:false, code:'PROFESSIONAL_CLIENT_WHATSAPP_LOOKUP_INVALID' };
      }
      try {
        const event = await db.prepare(`SELECT 1 AS ok FROM whatsapp_inbound_events
          WHERE provider=? AND message_id=? AND processing_token=? AND status='PROCESSING'
            AND identity_verified=1 AND actor_id=? LIMIT 1`)
          .bind(provider,messageId,processingToken,phone).first();
        if (!event) return { ok:false, code:'PROFESSIONAL_CLIENT_WHATSAPP_SENDER_NOT_VERIFIED' };
        const phoneHash = await hmacPhone(phoneHashSecret, phone);
        const result = await db.prepare(`SELECT actor_id,work_task_id,client_ref,engagement_id,phone_hash,consent_version,member_role,
            consented_at,provider,inbound_message_id
          FROM mrai_professional_client_whatsapp_links
          WHERE phone_hash=? AND status='ACTIVE' AND revoked_at IS NULL AND provider=?
          ORDER BY consented_at DESC LIMIT 25`)
          .bind(phoneHash,provider).all();
        const relationships = (result?.results || []).map(row => ({
          ...row,
          memberRole: row.member_role,
          memberId: row.phone_hash,
          permissions: rolePermissions(row.member_role)
        }));
        return { ok:true, relationships, requiresSelection:relationships.length > 1 };
      } catch (_) {
        return { ok:false, code:'PROFESSIONAL_CLIENT_WHATSAPP_LOOKUP_UNAVAILABLE', retrySafe:true };
      }
    },



    async authorizeMemberAction({ senderPhone, provider, messageId, processingToken, actorId, workTaskId, clientRef, engagementId, permission, now: at = now() } = {}) {
      const phone = normalizePhone(senderPhone);
      const allowedPermissions = new Set([
        'VIEW_SHARED','SUBMIT_INFORMATION','UPLOAD_DOCUMENTS','MESSAGE_PROFESSIONAL',
        'COORDINATE_APPOINTMENTS','REQUEST_MEMBER_INVITATIONS','ACKNOWLEDGE_CLIENT_DECISIONS'
      ]);
      if (!PHONE.test(phone) || !PROVIDERS.has(provider) ||
          typeof messageId !== 'string' || !messageId.trim() || messageId.length > 256 ||
          typeof processingToken !== 'string' || processingToken.length < 16 ||
          processingToken.length > 256 || !validId(actorId) || !validId(workTaskId) || !validId(clientRef) || !validId(engagementId) ||
          !allowedPermissions.has(permission) || !validTime(at)) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_MEMBER_ACTION_INPUT_INVALID' };
      }
      try {
        const event = await db.prepare(`SELECT 1 AS ok FROM whatsapp_inbound_events
          WHERE provider=? AND message_id=? AND processing_token=? AND status='PROCESSING'
            AND identity_verified=1 AND actor_id=? LIMIT 1`)
          .bind(provider,messageId,processingToken,phone).first();
        if (!event) return { ok:false,code:'PROFESSIONAL_CLIENT_MEMBER_IDENTITY_NOT_VERIFIED' };
        const phoneHash = await hmacPhone(phoneHashSecret,phone);
        const member = await db.prepare(`SELECT member_role FROM mrai_professional_client_whatsapp_links
          WHERE phone_hash=? AND actor_id=? AND work_task_id=? AND client_ref=? AND engagement_id=? AND provider=?
            AND status='ACTIVE' AND revoked_at IS NULL LIMIT 1`)
          .bind(phoneHash,actorId,workTaskId,clientRef,engagementId,provider).first();
        if (!member) return { ok:false,code:'PROFESSIONAL_CLIENT_MEMBER_NOT_ACTIVE' };
        const permissions = rolePermissions(member.member_role);
        if (!permissions.includes(permission)) {
          return { ok:false,code:'PROFESSIONAL_CLIENT_MEMBER_PERMISSION_DENIED',requiredPermission:permission };
        }
        return { ok:true,authorized:true,role:member.member_role,permission,clientRef,engagementId };
      } catch (_) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_MEMBER_AUTHORIZATION_UNAVAILABLE',retrySafe:true };
      }
    },

    async getMemberDeliveryAddress({ actorId, workTaskId, clientRef, engagementId, memberId } = {}) {
      if (![actorId,workTaskId,clientRef,engagementId].every(validId) || !HASH.test(memberId || '')) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_MEMBER_ADDRESS_LOOKUP_INVALID' };
      }
      try {
        const row = await db.prepare(`SELECT phone_ciphertext FROM mrai_professional_client_whatsapp_links
          WHERE actor_id=? AND work_task_id=? AND client_ref=? AND engagement_id=? AND phone_hash=?
            AND status='ACTIVE' AND revoked_at IS NULL LIMIT 1`)
          .bind(actorId,workTaskId,clientRef,engagementId,memberId).first();
        if (!row?.phone_ciphertext) return { ok:false,code:'PROFESSIONAL_CLIENT_MEMBER_NOT_ACTIVE' };
        const phone = await decryptPhone(phoneHashSecret,row.phone_ciphertext);
        return { ok:true,phone };
      } catch (_) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_MEMBER_ADDRESS_UNAVAILABLE',retrySafe:true };
      }
    },

    async listMembers({ actorId, workTaskId, clientRef, engagementId } = {}) {
      if (![actorId,workTaskId,clientRef,engagementId].every(validId)) {
        return { ok:false, code:'PROFESSIONAL_CLIENT_TEAM_LOOKUP_INVALID' };
      }
      try {
        const result = await db.prepare(`SELECT phone_hash AS member_id,member_role AS role,
            consent_version,consented_at,provider,status
          FROM mrai_professional_client_whatsapp_links
          WHERE actor_id=? AND work_task_id=? AND client_ref=? AND engagement_id=?
          ORDER BY consented_at ASC LIMIT 200`)
          .bind(actorId,workTaskId,clientRef,engagementId).all();
        return { ok:true, members:(result?.results || []).map(row => ({
          memberId:row.member_id, role:row.role, consentVersion:row.consent_version,
          consentedAt:row.consented_at, provider:row.provider, status:row.status,
          permissions: rolePermissions(row.role)
        })) };
      } catch (_) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_TEAM_LOOKUP_UNAVAILABLE',retrySafe:true };
      }
    },

    async revokeMember({ actorId, workTaskId, clientRef, engagementId, memberId, now: at = now() } = {}) {
      if (![actorId,workTaskId,clientRef,engagementId].every(validId) || !HASH.test(memberId || '') || !validTime(at)) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_TEAM_REVOKE_INVALID' };
      }
      try {
        const result = await db.prepare(`UPDATE mrai_professional_client_whatsapp_links
          SET status='REVOKED',revoked_at=?
          WHERE actor_id=? AND work_task_id=? AND client_ref=? AND engagement_id=? AND phone_hash=? AND status='ACTIVE'`)
          .bind(at,actorId,workTaskId,clientRef,engagementId,memberId).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok:true,revoked:true }
          : { ok:false,code:'PROFESSIONAL_CLIENT_TEAM_MEMBER_NOT_FOUND' };
      } catch (_) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_TEAM_REVOKE_UNAVAILABLE',retrySafe:true };
      }
    },

    async revoke({ actorId, workTaskId, clientRef, engagementId, senderPhone, now: at = now() } = {}) {
      const phone = normalizePhone(senderPhone);
      if (![actorId,workTaskId,clientRef,engagementId].every(validId) || !PHONE.test(phone) || !validTime(at)) {
        return { ok:false, code:'PROFESSIONAL_CLIENT_WHATSAPP_REVOKE_INPUT_INVALID' };
      }
      try {
        const phoneHash = await hmacPhone(phoneHashSecret, phone);
        const result = await db.prepare(`UPDATE mrai_professional_client_whatsapp_links
          SET status='REVOKED',revoked_at=?
          WHERE actor_id=? AND work_task_id=? AND client_ref=? AND engagement_id=? AND phone_hash=? AND status='ACTIVE'`)
          .bind(at,actorId,workTaskId,clientRef,engagementId,phoneHash).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok:true,revoked:true }
          : { ok:false,code:'PROFESSIONAL_CLIENT_WHATSAPP_LINK_NOT_FOUND' };
      } catch (_) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_WHATSAPP_REVOKE_UNAVAILABLE',retrySafe:true };
      }
    }
  });
}
