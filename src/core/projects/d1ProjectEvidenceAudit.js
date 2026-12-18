/**
 * Append-only D1 audit store for project evidence lifecycle transitions.
 * Event identity is deterministic per evidence/version so retries are safe.
 */
const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const STATES = new Set(['INITIATED','QUARANTINED','SCANNING','AVAILABLE','REJECTED','DELETE_PENDING','DELETED']);
function validEvent(e) {
  return e && ['evidenceId','projectId','workspaceId','actorId'].every(k => ID.test(e[k] || '')) &&
    STATES.has(e.toStatus) && (e.fromStatus == null || STATES.has(e.fromStatus)) &&
    Number.isSafeInteger(e.version) && e.version >= 1 &&
    Number.isSafeInteger(e.occurredAt) && e.occurredAt >= 0 &&
    (e.reasonCode == null || (typeof e.reasonCode === 'string' && /^[A-Z0-9_:-]{1,96}$/.test(e.reasonCode)));
}
export function createD1ProjectEvidenceAuditStore(db) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A D1-compatible database binding is required');
  function prepareAppend(event) {
    if (!validEvent(event)) return null;
    const eventId = event.evidenceId + ':' + event.version;
    return db.prepare(
      `INSERT INTO core_v2_project_evidence_events
       (event_id,evidence_id,project_id,workspace_id,actor_id,from_status,to_status,evidence_version,reason_code,occurred_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`
    ).bind(eventId,event.evidenceId,event.projectId,event.workspaceId,event.actorId,
      event.fromStatus ?? null,event.toStatus,event.version,event.reasonCode ?? null,event.occurredAt);
  }
  return Object.freeze({
    prepareAppend,
    async append(event) {
      if (!validEvent(event)) return { ok:false, code:'PROJECT_EVIDENCE_AUDIT_INVALID' };
      const eventId = event.evidenceId + ':' + event.version;
      try {
        const result = await db.prepare(
          `INSERT OR IGNORE INTO core_v2_project_evidence_events
           (event_id,evidence_id,project_id,workspace_id,actor_id,from_status,to_status,evidence_version,reason_code,occurred_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)`
        ).bind(eventId,event.evidenceId,event.projectId,event.workspaceId,event.actorId,
          event.fromStatus ?? null,event.toStatus,event.version,event.reasonCode ?? null,event.occurredAt).run();
        if (Number(result?.meta?.changes || 0) === 1) return { ok:true, eventId, duplicate:false };
        const existing = await db.prepare(
          'SELECT * FROM core_v2_project_evidence_events WHERE event_id = ? LIMIT 1'
        ).bind(eventId).first();
        const same = existing && existing.evidence_id === event.evidenceId &&
          existing.project_id === event.projectId && existing.workspace_id === event.workspaceId &&
          existing.actor_id === event.actorId && existing.from_status === (event.fromStatus ?? null) &&
          existing.to_status === event.toStatus && existing.evidence_version === event.version &&
          existing.reason_code === (event.reasonCode ?? null) && existing.occurred_at === event.occurredAt;
        return same ? { ok:true,eventId,duplicate:true } : { ok:false,code:'PROJECT_EVIDENCE_AUDIT_CONFLICT' };
      } catch (_) {
        return { ok:false,code:'PROJECT_EVIDENCE_AUDIT_UNAVAILABLE',retrySafe:true };
      }
    },
    async list({ evidenceId, projectId, workspaceId, limit=100 } = {}) {
      if (![evidenceId,projectId,workspaceId].every(v=>ID.test(v||'')) ||
          !Number.isSafeInteger(limit) || limit < 1 || limit > 500) return { ok:false,code:'PROJECT_EVIDENCE_AUDIT_QUERY_INVALID' };
      try {
        const result = await db.prepare(
          `SELECT event_id,evidence_id,project_id,workspace_id,actor_id,from_status,to_status,
           evidence_version,reason_code,occurred_at FROM core_v2_project_evidence_events
           WHERE evidence_id = ? AND project_id = ? AND workspace_id = ?
           ORDER BY evidence_version ASC LIMIT ?`
        ).bind(evidenceId,projectId,workspaceId,limit).all();
        return { ok:true,events:(result?.results||[]) };
      } catch (_) { return { ok:false,code:'PROJECT_EVIDENCE_AUDIT_UNAVAILABLE',retrySafe:true }; }
    }
  });
}
