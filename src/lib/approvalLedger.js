/**
 * Shared durable approval reservation across mrAI external-action domains.
 * One live reservation per WhatsApp actor. A live reservation is never overwritten.
 */
function isSha256(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
}

function canonicalActorId(value) {
  const raw = String(value || '').trim();
  // Accept only documented individual WhatsApp phone JIDs or phone numbers.
  // Never turn arbitrary text, group JIDs, or malformed identifiers into an actor.
  const jid = raw.match(/^(\+?\d{10,15})@(c\.us|s\.whatsapp\.net)$/i);
  const phone = raw.match(/^\+?\d{10,15}$/);
  if (!jid && !phone) throw new TypeError('INVALID_APPROVAL_ACTOR_ID');
  return (jid ? jid[1] : phone[0]).replace(/^\+/, '');
}

export async function hashApprovalPayload(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function reserveActionApproval(db, { userId, approvalId, domain, action, resourceId, payloadHash, expiresAt, now = Date.now() }) {
  if (!db?.prepare) throw new Error('APPROVAL_STORAGE_UNAVAILABLE');
  for (const [name, value] of Object.entries({ userId, approvalId, domain, action, resourceId })) {
    if (typeof value !== 'string' || !value.trim()) throw new TypeError(name + ' is required');
  }
  if (!isSha256(payloadHash)) throw new TypeError('payloadHash must be a 64-character SHA-256 hex digest');
  const expiry = Number(expiresAt);
  if (!Number.isFinite(expiry) || expiry <= now) throw new Error('APPROVAL_EXPIRY_INVALID');
  const result = await db.prepare(`
    INSERT INTO mrai_action_approval_locks
      (user_id, approval_id, domain, action, resource_id, payload_hash, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      approval_id=excluded.approval_id, domain=excluded.domain, action=excluded.action,
      resource_id=excluded.resource_id, payload_hash=excluded.payload_hash,
      expires_at=excluded.expires_at, created_at=excluded.created_at
    WHERE mrai_action_approval_locks.expires_at <= excluded.created_at
       OR (
         mrai_action_approval_locks.approval_id = excluded.approval_id
         AND mrai_action_approval_locks.domain = excluded.domain
         AND mrai_action_approval_locks.action = excluded.action
         AND mrai_action_approval_locks.resource_id = excluded.resource_id
         AND mrai_action_approval_locks.payload_hash = excluded.payload_hash
         AND mrai_action_approval_locks.expires_at = excluded.expires_at
         AND mrai_action_approval_locks.expires_at > excluded.created_at
       )
  `).bind(canonicalActorId(userId), approvalId, domain, action, resourceId, payloadHash, expiry, now).run();
  return Number(result.meta?.changes || 0) === 1;
}

/**
 * Release only the exact reservation whose actor, approval, domain, action,
 * resource and payload digest all match. Missing identity fails closed.
 */
export async function releaseActionApproval(db, {
  userId, approvalId, domain, action, resourceId, payloadHash
}) {
  if (!db?.prepare) throw new Error('APPROVAL_STORAGE_UNAVAILABLE');
  for (const [name, value] of Object.entries({ approvalId, domain, action, resourceId })) {
    if (typeof value !== 'string' || !value.trim()) throw new TypeError(name + ' is required');
  }
  if (!isSha256(payloadHash)) throw new TypeError('payloadHash must be a 64-character SHA-256 hex digest');
  const result = await db.prepare(`
    DELETE FROM mrai_action_approval_locks
    WHERE user_id = ? AND approval_id = ? AND domain = ? AND action = ?
      AND resource_id = ? AND payload_hash = ?
  `).bind(canonicalActorId(userId), approvalId, domain, action, resourceId, payloadHash).run();
  return Number(result.meta?.changes || 0) === 1;
}

export async function consumeActionApproval(db, { userId, approvalId, domain, action, resourceId, payloadHash, now = Date.now() }) {
  if (!db?.prepare) throw new Error('APPROVAL_STORAGE_UNAVAILABLE');
  for (const [name, value] of Object.entries({ approvalId, domain, action, resourceId })) {
    if (typeof value !== 'string' || !value.trim()) throw new TypeError(name + ' is required');
  }
  if (!isSha256(payloadHash)) throw new TypeError('payloadHash must be a 64-character SHA-256 hex digest');
  const result = await db.prepare(`
    DELETE FROM mrai_action_approval_locks
    WHERE user_id = ? AND approval_id = ? AND domain = ? AND action = ? AND resource_id = ?
      AND expires_at > ? AND payload_hash = ?
    RETURNING approval_id, domain, action, resource_id, payload_hash, expires_at
  `).bind(canonicalActorId(userId), approvalId, domain, action, resourceId, now, payloadHash).first();
  return result || null;
}
