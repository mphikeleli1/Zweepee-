/**
 * Shared durable approval reservation across mrAI external-action domains.
 * One live reservation per WhatsApp actor. Every terminal approval ID is
 * retained as a tombstone so a consumed, declined, released or expired ID
 * can never be reserved again.
 */
function isSha256(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
}

function canonicalActorId(value) {
  const raw = String(value || '').trim();
  const jid = raw.match(/^(\+?\d{10,15})@(c\.us|s\.whatsapp\.net)$/i);
  const phone = raw.match(/^\+?\d{10,15}$/);
  if (!jid && !phone) throw new TypeError('INVALID_APPROVAL_ACTOR_ID');
  return (jid ? jid[1] : phone[0]).replace(/^\+/, '');
}

function requireIdentity({ approvalId, domain, action, resourceId, payloadHash }) {
  for (const [name, value] of Object.entries({ approvalId, domain, action, resourceId })) {
    if (typeof value !== 'string' || !value.trim()) throw new TypeError(name + ' is required');
  }
  if (!isSha256(payloadHash)) throw new TypeError('payloadHash must be a 64-character SHA-256 hex digest');
}

function changes(result) {
  return Number(result?.meta?.changes || 0);
}

export async function hashApprovalPayload(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function reserveActionApproval(db, {
  userId, approvalId, domain, action, resourceId, payloadHash, expiresAt, now = Date.now()
}) {
  if (!db?.prepare || typeof db.batch !== 'function') throw new Error('APPROVAL_STORAGE_UNAVAILABLE');
  requireIdentity({ approvalId, domain, action, resourceId, payloadHash });
  const actor = canonicalActorId(userId);
  const expiry = Number(expiresAt);
  if (!Number.isFinite(expiry) || expiry <= now) throw new Error('APPROVAL_EXPIRY_INVALID');

  // First tombstone and clear any expired reservation for this actor. This
  // prevents an expired approval ID from being revived by a later upsert.
  const expireOld = db.prepare(`
    INSERT INTO mrai_action_approval_tombstones
      (approval_id, user_id, domain, action, resource_id, payload_hash, expires_at, terminal_state, terminal_at)
    SELECT approval_id, user_id, domain, action, resource_id, payload_hash, expires_at, 'EXPIRED', ?
    FROM mrai_action_approval_locks
    WHERE user_id = ? AND expires_at <= ?
    ON CONFLICT(approval_id) DO NOTHING
  `).bind(now, actor, now);

  const deleteExpired = db.prepare(`
    DELETE FROM mrai_action_approval_locks
    WHERE user_id = ? AND expires_at <= ?
      AND EXISTS (
        SELECT 1 FROM mrai_action_approval_tombstones t
        WHERE t.approval_id = mrai_action_approval_locks.approval_id
          AND t.user_id = mrai_action_approval_locks.user_id
          AND t.terminal_state = 'EXPIRED'
      )
  `).bind(actor, now);

  const reserve = db.prepare(`
    INSERT INTO mrai_action_approval_locks
      (user_id, approval_id, domain, action, resource_id, payload_hash, expires_at, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?
    WHERE NOT EXISTS (
      SELECT 1 FROM mrai_action_approval_tombstones WHERE approval_id = ?
    )
    AND NOT EXISTS (
      SELECT 1 FROM mrai_action_approval_locks WHERE approval_id = ? AND user_id <> ?
    )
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
  `).bind(actor, approvalId, domain, action, resourceId, payloadHash, expiry, now, approvalId, approvalId, actor);

  const results = await db.batch([expireOld, deleteExpired, reserve]);
  return changes(results?.[2]) === 1;
}

async function terminalizeActionApproval(db, {
  userId, approvalId, domain, action, resourceId, payloadHash, now = Date.now(),
  terminalState, requireUnexpired = false
}) {
  if (!db?.prepare || typeof db.batch !== 'function') throw new Error('APPROVAL_STORAGE_UNAVAILABLE');
  requireIdentity({ approvalId, domain, action, resourceId, payloadHash });
  const actor = canonicalActorId(userId);
  if (!['CONSUMED', 'RELEASED'].includes(terminalState)) throw new TypeError('INVALID_APPROVAL_TERMINAL_STATE');

  const expiryClause = requireUnexpired ? ' AND expires_at > ?' : '';
  const insertArgs = [terminalState, now, actor, approvalId, domain, action, resourceId, payloadHash];
  if (requireUnexpired) insertArgs.push(now);

  const insertTombstone = db.prepare(`
    INSERT INTO mrai_action_approval_tombstones
      (approval_id, user_id, domain, action, resource_id, payload_hash, expires_at, terminal_state, terminal_at)
    SELECT approval_id, user_id, domain, action, resource_id, payload_hash, expires_at, ?, ?
    FROM mrai_action_approval_locks
    WHERE user_id = ? AND approval_id = ? AND domain = ? AND action = ?
      AND resource_id = ? AND payload_hash = ?${expiryClause}
    ON CONFLICT(approval_id) DO NOTHING
  `).bind(...insertArgs);

  const deleteArgs = [actor, approvalId, domain, action, resourceId, payloadHash];
  if (requireUnexpired) deleteArgs.push(now);
  deleteArgs.push(approvalId, actor, domain, action, resourceId, payloadHash, terminalState, now);

  const deleteLock = db.prepare(`
    DELETE FROM mrai_action_approval_locks
    WHERE user_id = ? AND approval_id = ? AND domain = ? AND action = ?
      AND resource_id = ? AND payload_hash = ?${requireUnexpired ? ' AND expires_at > ?' : ''}
      AND EXISTS (
        SELECT 1 FROM mrai_action_approval_tombstones t
        WHERE t.approval_id = ? AND t.user_id = ? AND t.domain = ? AND t.action = ?
          AND t.resource_id = ? AND t.payload_hash = ?
          AND t.terminal_state = ? AND t.terminal_at = ?
      )
  `).bind(...deleteArgs);

  const results = await db.batch([insertTombstone, deleteLock]);
  return changes(results?.[1]) === 1;
}

/**
 * Release only the exact reservation whose actor, approval, domain, action,
 * resource and payload digest all match. Released IDs remain permanently spent.
 */
export async function releaseActionApproval(db, args) {
  return terminalizeActionApproval(db, { ...args, terminalState: 'RELEASED' });
}

export async function consumeActionApproval(db, args) {
  const consumed = await terminalizeActionApproval(db, {
    ...args, terminalState: 'CONSUMED', requireUnexpired: true
  });
  if (!consumed) return null;
  return {
    approval_id: args.approvalId,
    domain: args.domain,
    action: args.action,
    resource_id: args.resourceId,
    payload_hash: args.payloadHash,
    expires_at: Number(args.expiresAt) || undefined
  };
}


/**
 * Atomically terminalize an exact approval and apply its domain transition.
 * The guard is checked while creating the tombstone; the final mutation must
 * reference that exact tombstone. D1 batch executes all statements in one
 * transaction, so a crash cannot consume/release an approval without moving
 * the corresponding domain row.
 */
async function terminalizeActionApprovalWithMutation(db, {
  userId, approvalId, domain, action, resourceId, payloadHash, now = Date.now(),
  terminalState, requireUnexpired = false, guardSql, guardArgs = [], mutationStatement
}) {
  if (!db?.prepare || typeof db.batch !== 'function' || !mutationStatement ||
      typeof guardSql !== 'string' || !guardSql.trim()) {
    throw new Error('APPROVAL_STORAGE_UNAVAILABLE');
  }
  requireIdentity({ approvalId, domain, action, resourceId, payloadHash });
  const actor = canonicalActorId(userId);
  if (!['CONSUMED', 'RELEASED'].includes(terminalState)) throw new TypeError('INVALID_APPROVAL_TERMINAL_STATE');
  const expiryClause = requireUnexpired ? ' AND expires_at > ?' : '';
  const insertArgs = [terminalState, now, actor, approvalId, domain, action, resourceId, payloadHash];
  if (requireUnexpired) insertArgs.push(now);
  insertArgs.push(...guardArgs);

  const insertTombstone = db.prepare(`
    INSERT INTO mrai_action_approval_tombstones
      (approval_id, user_id, domain, action, resource_id, payload_hash, expires_at, terminal_state, terminal_at)
    SELECT approval_id, user_id, domain, action, resource_id, payload_hash, expires_at, ?, ?
    FROM mrai_action_approval_locks
    WHERE user_id = ? AND approval_id = ? AND domain = ? AND action = ?
      AND resource_id = ? AND payload_hash = ?${expiryClause}
      AND EXISTS (${guardSql})
    ON CONFLICT(approval_id) DO NOTHING
  `).bind(...insertArgs);

  const deleteArgs = [actor, approvalId, domain, action, resourceId, payloadHash];
  if (requireUnexpired) deleteArgs.push(now);
  deleteArgs.push(approvalId, actor, domain, action, resourceId, payloadHash, terminalState, now);
  const deleteLock = db.prepare(`
    DELETE FROM mrai_action_approval_locks
    WHERE user_id = ? AND approval_id = ? AND domain = ? AND action = ?
      AND resource_id = ? AND payload_hash = ?${requireUnexpired ? ' AND expires_at > ?' : ''}
      AND EXISTS (
        SELECT 1 FROM mrai_action_approval_tombstones t
        WHERE t.approval_id = ? AND t.user_id = ? AND t.domain = ? AND t.action = ?
          AND t.resource_id = ? AND t.payload_hash = ?
          AND t.terminal_state = ? AND t.terminal_at = ?
      )
  `).bind(...deleteArgs);

  const results = await db.batch([insertTombstone, deleteLock, mutationStatement]);
  return changes(results?.[0]) === 1 && changes(results?.[1]) === 1 && changes(results?.[2]) === 1;
}

export async function consumeActionApprovalWithMutation(db, args) {
  return terminalizeActionApprovalWithMutation(db, {
    ...args, terminalState: 'CONSUMED', requireUnexpired: true
  });
}

export async function releaseActionApprovalWithMutation(db, args) {
  return terminalizeActionApprovalWithMutation(db, {
    ...args, terminalState: 'RELEASED'
  });
}


/**
 * Reserve an exact approval and persist its domain object in the same D1
 * transaction. Use this when a reservation must never outlive a failed create.
 */
export async function reserveActionApprovalWithMutation(db, {
  userId, approvalId, domain, action, resourceId, payloadHash, expiresAt,
  now = Date.now(), guardSql, guardArgs = [], mutationStatements = []
}) {
  if (!db?.prepare || typeof db.batch !== 'function' ||
      typeof guardSql !== 'string' || !guardSql.trim() ||
      !Array.isArray(mutationStatements) || mutationStatements.length === 0) {
    throw new Error('APPROVAL_STORAGE_UNAVAILABLE');
  }
  requireIdentity({ approvalId, domain, action, resourceId, payloadHash });
  const actor = canonicalActorId(userId);
  const expiry = Number(expiresAt);
  if (!Number.isFinite(expiry) || expiry <= now) throw new Error('APPROVAL_EXPIRY_INVALID');

  const expireOld = db.prepare(`
    INSERT INTO mrai_action_approval_tombstones
      (approval_id, user_id, domain, action, resource_id, payload_hash, expires_at, terminal_state, terminal_at)
    SELECT approval_id, user_id, domain, action, resource_id, payload_hash, expires_at, 'EXPIRED', ?
    FROM mrai_action_approval_locks
    WHERE user_id = ? AND expires_at <= ?
    ON CONFLICT(approval_id) DO NOTHING
  `).bind(now, actor, now);
  const deleteExpired = db.prepare(`
    DELETE FROM mrai_action_approval_locks
    WHERE user_id = ? AND expires_at <= ?
      AND EXISTS (
        SELECT 1 FROM mrai_action_approval_tombstones t
        WHERE t.approval_id = mrai_action_approval_locks.approval_id
          AND t.user_id = mrai_action_approval_locks.user_id
          AND t.terminal_state = 'EXPIRED'
      )
  `).bind(actor, now);
  const reserve = db.prepare(`
    INSERT INTO mrai_action_approval_locks
      (user_id, approval_id, domain, action, resource_id, payload_hash, expires_at, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?
    WHERE NOT EXISTS (
      SELECT 1 FROM mrai_action_approval_tombstones WHERE approval_id = ?
    )
    AND NOT EXISTS (
      SELECT 1 FROM mrai_action_approval_locks WHERE approval_id = ? AND user_id <> ?
    )
    AND EXISTS (${guardSql})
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
  `).bind(actor, approvalId, domain, action, resourceId, payloadHash,
    expiry, now, approvalId, approvalId, actor, ...guardArgs);

  const results = await db.batch([expireOld, deleteExpired, reserve, ...mutationStatements]);
  return changes(results?.[2]) === 1 &&
    mutationStatements.every((_, index) => changes(results?.[index + 3]) === 1);
}
