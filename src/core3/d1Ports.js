/**
 * Cloudflare D1 ports for Core 3.0.
 * Uses only the additive core_v3_* schema in migration 0070.
 */
const fail = code => ({ ok: false, code });
const safeJson = value => {
  try { return JSON.stringify(value); } catch (_) { return null; }
};
const decode = value => {
  if (typeof value !== 'string') return null;
  try { const parsed = JSON.parse(value); return parsed && typeof parsed === 'object' ? parsed : null; }
  catch (_) { return null; }
};

export function createCore3D1Ports(db, { leaseMs = 120000, clock = () => Date.now() } = {}) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('Core 3.0 requires a Cloudflare D1 binding');
  }
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 10000 || leaseMs > 600000) {
    throw new TypeError('Core 3.0 inbound lease must be between 10 seconds and 10 minutes');
  }

  const ledger = Object.freeze({
    async claim(identity) {
      const { provider, eventId, actorId, messageHash } = identity || {};
      if (!['GREEN_API', 'META_WEBHOOK'].includes(provider) ||
          typeof eventId !== 'string' || !eventId ||
          typeof actorId !== 'string' || !actorId ||
          typeof messageHash !== 'string' || !/^[a-f0-9]{64}$/.test(messageHash)) {
        return fail('INBOUND_EVENT_IDENTITY_INVALID');
      }
      const now = clock();
      const token = crypto.randomUUID();
      const inserted = await db.prepare(`
        INSERT OR IGNORE INTO core_v3_inbound_events
          (provider,event_id,actor_id,message_hash,status,claim_token,lease_expires_at,created_at,updated_at)
        VALUES (?,?,?,?,'PROCESSING',?,?,?,?)
      `).bind(provider,eventId,actorId,messageHash,token,now+leaseMs,now,now).run();
      if (Number(inserted?.meta?.changes || 0) === 1) {
        return { ok: true, token };
      }
      const row = await db.prepare(`
        SELECT actor_id,message_hash,status,claim_token,lease_expires_at,result_json
        FROM core_v3_inbound_events WHERE provider=? AND event_id=? LIMIT 1
      `).bind(provider,eventId).first();
      if (!row || row.actor_id !== actorId || row.message_hash !== messageHash) {
        return fail('INBOUND_EVENT_IDENTITY_CONFLICT');
      }
      if (row.status === 'COMPLETED') {
        const result = decode(row.result_json);
        return result ? { ok: false, duplicate: true, result } : fail('INBOUND_EVENT_RESULT_CORRUPT');
      }
      if (row.status === 'PROCESSING' && Number(row.lease_expires_at || 0) > now) {
        return fail('INBOUND_EVENT_ALREADY_PROCESSING');
      }
      const reclaimed = await db.prepare(`
        UPDATE core_v3_inbound_events
        SET status='PROCESSING',claim_token=?,lease_expires_at=?,updated_at=?,result_json=NULL
        WHERE provider=? AND event_id=? AND actor_id=? AND message_hash=?
          AND (status='RECOVERY_REQUIRED' OR (status='PROCESSING' AND lease_expires_at<=?))
      `).bind(token,now+leaseMs,now,provider,eventId,actorId,messageHash,now).run();
      return Number(reclaimed?.meta?.changes || 0) === 1
        ? { ok: true, token, recovery: true }
        : fail('INBOUND_EVENT_ALREADY_PROCESSING');
    },

    async savePlan(identity, plan) {
      const encoded = safeJson(plan);
      if (!encoded || encoded.length > 500000) return fail('CORE3_PLAN_SERIALIZATION_FAILED');
      const now = clock();
      const planId = 'c3-' + identity.provider.toLowerCase() + '-' + identity.eventId;
      const result = await db.prepare(`
        INSERT OR IGNORE INTO core_v3_plans
          (plan_id,provider,event_id,actor_id,status,plan_json,created_at,updated_at)
        SELECT ?,?,?,?,'RECORDED',?,?,?
        WHERE EXISTS (
          SELECT 1 FROM core_v3_inbound_events
          WHERE provider=? AND event_id=? AND actor_id=? AND status='PROCESSING' AND claim_token=?
        )
      `).bind(planId,identity.provider,identity.eventId,identity.actorId,encoded,now,now,
        identity.provider,identity.eventId,identity.actorId,identity.claimToken).run();
      if (Number(result?.meta?.changes || 0) !== 1) return fail('CORE3_PLAN_NOT_PERSISTED');
      return { ok: true, planId };
    },

    async finish(identity, result) {
      const encoded = safeJson(result);
      if (!encoded || encoded.length > 120000) return fail('CORE3_RESULT_SERIALIZATION_FAILED');
      const hasUncertainTask = Array.isArray(result?.tasks) &&
        result.tasks.some(task => task?.status === 'OUTCOME_UNCERTAIN');
      const status = result?.retrySafe === true ||
        (typeof result?.code === 'string' && result.code.includes('UNCERTAIN')) ||
        hasUncertainTask ? 'RECOVERY_REQUIRED' : 'COMPLETED';
      const updated = await db.prepare(`
        UPDATE core_v3_inbound_events
        SET status=?,result_json=?,claim_token=NULL,lease_expires_at=NULL,updated_at=?
        WHERE provider=? AND event_id=? AND actor_id=? AND status='PROCESSING' AND claim_token=?
      `).bind(status,encoded,clock(),identity.provider,identity.eventId,identity.actorId,identity.claimToken).run();
      return Number(updated?.meta?.changes || 0) === 1
        ? { ok: true } : fail('CORE3_INBOUND_RESULT_NOT_RECORDED');
    }
  });

  const approvals = Object.freeze({
    async issue({ actorId, approvalId, taskHash, expiresAt }) {
      if (!actorId || !approvalId || !/^[a-f0-9]{64}$/.test(taskHash || '') ||
          !Number.isSafeInteger(expiresAt) || expiresAt <= clock()) return fail('APPROVAL_INPUT_INVALID');
      const result = await db.prepare(`
        INSERT INTO core_v3_approvals
          (approval_id,actor_id,task_hash,status,expires_at,created_at)
        VALUES (?,?,?,'PENDING',?,?)
      `).bind(approvalId,actorId,taskHash,expiresAt,clock()).run();
      return Number(result?.meta?.changes || 0) === 1
        ? { ok: true } : fail('APPROVAL_ALREADY_EXISTS');
    },

    async consumeExactBatch(requests) {
      if (!Array.isArray(requests) || requests.length < 1 || requests.length > 12) {
        return fail('APPROVAL_BATCH_INVALID');
      }
      const now = requests[0]?.now ?? clock();
      const seen = new Set();
      for (const item of requests) {
        const key = String(item?.actorId) + '\\u0000' + String(item?.approvalId);
        if (!item?.actorId || !item?.approvalId ||
            !/^[a-f0-9]{64}$/.test(item?.taskHash || '') ||
            item.now !== now || seen.has(key)) return fail('APPROVAL_BATCH_INVALID');
        seen.add(key);
      }
      const tuple = '(actor_id=? AND approval_id=? AND task_hash=? AND expires_at>?)';
      const disjunction = requests.map(() => tuple).join(' OR ');
      const values = [];
      for (const item of requests) values.push(item.actorId,item.approvalId,item.taskHash,now);
      const statement = `
        UPDATE core_v3_approvals
        SET status='CONSUMED',consumed_at=?
        WHERE status='PENDING' AND (${disjunction})
          AND (
            SELECT COUNT(*) FROM core_v3_approvals
            WHERE status='PENDING' AND (${disjunction})
          )=?
      `;
      const result = await db.prepare(statement)
        .bind(now,...values,...values,requests.length).run();
      return Number(result?.meta?.changes || 0) === requests.length
        ? { ok: true }
        : fail('APPROVAL_NOT_VALID_FOR_EXACT_PLAN');
    }
  });

  return Object.freeze({ ledger, approvals });
}
