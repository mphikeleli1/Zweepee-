/**
 * D1 adapter for Core 2.0 explicit consent evidence.
 */
const TABLE = 'core_v2_consents';
function decode(row) {
  if (!row || typeof row.record_json !== 'string') return null;
  try {
    const r = JSON.parse(row.record_json);
    if (r?.schemaVersion !== 1 || r.consentId !== row.consent_id ||
        r.actorId !== row.actor_id || r.status !== row.status ||
        r.version !== row.version) return null;
    return r;
  } catch (_) { return null; }
}
export function createD1ConsentEvidenceStore(db) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('CORE_D1_REQUIRED');
  return Object.freeze({
    async insert(r) {
      const result = await db.prepare(
        `INSERT INTO ${TABLE}
         (consent_id, actor_id, task_id, action_id, target_ref, payload_hash, purpose,
          status, version, expires_at, record_json, created_at, updated_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(r.consentId, r.actorId, r.taskId, r.actionId, r.targetRef, r.payloadHash,
        r.purpose, r.status, r.version, r.expiresAt, JSON.stringify(r),
        r.createdAt, r.updatedAt, r.revokedAt).run();
      return Number(result?.meta?.changes || 0) === 1;
    },
    async get(actorId, consentId) {
      const row = await db.prepare(
        `SELECT * FROM ${TABLE} WHERE actor_id = ? AND consent_id = ? LIMIT 1`
      ).bind(actorId, consentId).first();
      return decode(row);
    },
    async compareAndSwap(actorId, consentId, expectedVersion, next) {
      const result = await db.prepare(
        `UPDATE ${TABLE} SET status = ?, version = ?, record_json = ?, updated_at = ?, revoked_at = ?
         WHERE actor_id = ? AND consent_id = ? AND version = ? AND status = 'ACTIVE'`
      ).bind(next.status, next.version, JSON.stringify(next), next.updatedAt,
        next.revokedAt, actorId, consentId, expectedVersion).run();
      return Number(result?.meta?.changes || 0) === 1;
    }
  });
}
