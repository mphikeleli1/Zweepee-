/**
 * D1 evidence lifecycle ledger. This is metadata/state only: it does not accept
 * user-controlled object keys, perform scanning, or expose public URLs.
 * Every mutation is a version-checked transition through the lifecycle graph.
 */
const TABLE = 'core_v2_project_evidence';
const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const HASH = /^[a-f0-9]{64}$/;
const REF = /^ev:[A-Za-z0-9_-]{16,128}$/;
const STATES = new Set(['INITIATED','QUARANTINED','SCANNING','AVAILABLE','REJECTED','DELETE_PENDING','DELETED']);
const CLASSIFICATIONS = new Set(['INTERNAL','CONFIDENTIAL','RESTRICTED']);
const TRANSITION_FIELDS = new Set(['status','quarantineRef','storageRef','sha256','contentType','byteLength','scanProvider','scanResult','rejectionCode']);
const EVIDENCE_KINDS = new Set(['DOCUMENT','IMAGE','CERTIFICATE','INSPECTION','PHOTO','REPORT','RECEIPT','OTHER']);
const TRANSITIONS = Object.freeze({
  INITIATED: new Set(['QUARANTINED','REJECTED','DELETE_PENDING']),
  QUARANTINED: new Set(['SCANNING','REJECTED','DELETE_PENDING']),
  SCANNING: new Set(['AVAILABLE','QUARANTINED','REJECTED','DELETE_PENDING']),
  AVAILABLE: new Set(['DELETE_PENDING']),
  REJECTED: new Set(['DELETE_PENDING']),
  DELETE_PENDING: new Set(['DELETED']),
  DELETED: new Set()
});
const validIdentity = (v) => v && ['evidenceId','projectId','workspaceId','ownerActorId'].every(k => ID.test(v[k] || ''));
function rowToRecord(row) {
  if (!row) return null;
  return {
    evidenceId: row.evidence_id, projectId: row.project_id, workspaceId: row.workspace_id,
    ownerActorId: row.owner_actor_id, classification: row.classification, status: row.status,
    version: row.version, quarantineRef: row.quarantine_ref, storageRef: row.storage_ref,
    sha256: row.sha256, contentType: row.content_type, byteLength: row.byte_length,
    scanProvider: row.scan_provider, scanResult: row.scan_result,
    rejectionCode: row.rejection_code, registrationStatus:row.registration_status || 'NOT_REQUIRED',
    registrationTitle:row.registration_title || null, registrationKind:row.registration_kind || null,
    registrationWorkItemId:row.registration_work_item_id || null, createdAt: row.created_at, updatedAt: row.updated_at
  };
}
function validTransition(next) {
  if (!STATES.has(next.status)) return false;
  if (next.status === 'QUARANTINED' && !REF.test(next.quarantineRef || '')) return false;
  if (next.status === 'SCANNING' && !REF.test(next.quarantineRef || '')) return false;
  if (next.status === 'AVAILABLE' && (!REF.test(next.storageRef || '') || !HASH.test(next.sha256 || '') ||
      typeof next.contentType !== 'string' || !Number.isSafeInteger(next.byteLength) || next.byteLength < 1 ||
      next.scanResult !== 'CLEAN' || typeof next.scanProvider !== 'string' || !next.scanProvider)) return false;
  if (next.status === 'REJECTED' && (typeof next.rejectionCode !== 'string' || !next.rejectionCode)) return false;
  return true;
}
export function createD1ProjectEvidenceLedger(db, { auditStore = null } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A D1-compatible database binding is required');
  return Object.freeze({
    async create(record) {
      if (!validIdentity(record) || !CLASSIFICATIONS.has(record.classification) ||
          record.status !== 'INITIATED' || record.version !== 1 ||
          !['NOT_REQUIRED','PENDING'].includes(record.registrationStatus || 'NOT_REQUIRED') ||
          ((record.registrationStatus === 'PENDING') && (!validIdentity({evidenceId:record.evidenceId,projectId:record.projectId,workspaceId:record.workspaceId,ownerActorId:record.ownerActorId}) || typeof record.registrationTitle !== 'string' || !record.registrationTitle.trim() || record.registrationTitle.trim().length > 240 || !EVIDENCE_KINDS.has(record.registrationKind) || (record.registrationWorkItemId != null && !ID.test(record.registrationWorkItemId))) ) ||
          !Number.isSafeInteger(record.createdAt) || record.createdAt < 0 || record.updatedAt !== record.createdAt) {
        return { ok: false, code: 'PROJECT_EVIDENCE_RECORD_INVALID' };
      }
      try {
        const insert = db.prepare(
          `INSERT INTO ${TABLE} (evidence_id, project_id, workspace_id, owner_actor_id, classification, status, version, registration_status, registration_title, registration_kind, registration_work_item_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'INITIATED', 1, ?, ?, ?, ?, ?, ?)`
        ).bind(record.evidenceId, record.projectId, record.workspaceId, record.ownerActorId,
          record.classification, record.registrationStatus || 'NOT_REQUIRED', record.registrationTitle || null, record.registrationKind || null, record.registrationWorkItemId || null, record.createdAt, record.updatedAt);
        if (auditStore) {
          if (typeof auditStore.prepareAppend !== 'function' || typeof db.batch !== 'function')
            return { ok:false, code:'PROJECT_EVIDENCE_ATOMIC_AUDIT_UNAVAILABLE', retrySafe:false };
          const audit = auditStore.prepareAppend({ evidenceId:record.evidenceId, projectId:record.projectId,
            workspaceId:record.workspaceId, actorId:record.ownerActorId, fromStatus:null, toStatus:'INITIATED',
            version:1, occurredAt:record.createdAt });
          if (!audit) return { ok:false, code:'PROJECT_EVIDENCE_AUDIT_INVALID' };
          const results = await db.batch([insert,audit]);
          if (Number(results?.[0]?.meta?.changes || 0) !== 1 || Number(results?.[1]?.meta?.changes || 0) !== 1)
            return { ok:false, code:'PROJECT_EVIDENCE_CREATE_FAILED' };
        } else {
          const result = await insert.run();
          if (Number(result?.meta?.changes || 0) !== 1) return { ok:false, code:'PROJECT_EVIDENCE_CREATE_FAILED' };
        }
        return { ok:true, record:{...record} };
      } catch (_) { return { ok: false, code: 'PROJECT_EVIDENCE_CREATE_FAILED' }; }
    },
    async get({ evidenceId, projectId, workspaceId } = {}) {
      if (![evidenceId, projectId, workspaceId].every(v => ID.test(v || ''))) return null;
      const row = await db.prepare(
        `SELECT * FROM ${TABLE} WHERE evidence_id = ? AND project_id = ? AND workspace_id = ? LIMIT 1`
      ).bind(evidenceId, projectId, workspaceId).first();
      return rowToRecord(row);
    },
    async listByProject({ projectId, workspaceId, limit = 200 } = {}) {
      if (![projectId,workspaceId].every(v => ID.test(v || '')) || !Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
        return { ok:false, code:'PROJECT_EVIDENCE_QUERY_INVALID' };
      }
      try {
        const result = await db.prepare(
          `SELECT * FROM ${TABLE} WHERE project_id = ? AND workspace_id = ?
           ORDER BY created_at ASC, evidence_id ASC LIMIT ?`
        ).bind(projectId,workspaceId,limit + 1).all();
        const rows = result?.results || [];
        return { ok:true, records:rows.slice(0,limit).map(rowToRecord), hasMore:rows.length > limit };
      } catch (_) { return { ok:false, code:'PROJECT_EVIDENCE_LEDGER_UNAVAILABLE', retrySafe:true }; }
    },
    async listPendingDeletes({ limit = 50 } = {}) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
        return { ok:false, code:'PROJECT_EVIDENCE_QUERY_INVALID' };
      }
      try {
        const result = await db.prepare(
          `SELECT * FROM ${TABLE} WHERE status = 'DELETE_PENDING'
           ORDER BY updated_at ASC LIMIT ?`
        ).bind(limit).all();
        return { ok:true, records:(result?.results || []).map(rowToRecord) };
      } catch (_) {
        return { ok:false, code:'PROJECT_EVIDENCE_LEDGER_UNAVAILABLE', retrySafe:true };
      }
    },
    async listPendingRegistrations({ limit = 50 } = {}) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) return { ok:false, code:'PROJECT_EVIDENCE_QUERY_INVALID' };
      try {
        const result = await db.prepare(
          `SELECT * FROM ${TABLE} WHERE status = 'AVAILABLE' AND registration_status = 'PENDING'
           ORDER BY updated_at ASC, evidence_id ASC LIMIT ?`
        ).bind(limit).all();
        return { ok:true, records:(result?.results || []).map(rowToRecord) };
      } catch (_) { return { ok:false, code:'PROJECT_EVIDENCE_LEDGER_UNAVAILABLE', retrySafe:true }; }
    },
    async markRegistered({ evidenceId, projectId, workspaceId } = {}) {
      if (![evidenceId,projectId,workspaceId].every(v => ID.test(v || ''))) return { ok:false, code:'PROJECT_EVIDENCE_REGISTRATION_INPUT_INVALID' };
      try {
        const result = await db.prepare(
          `UPDATE ${TABLE} SET registration_status = 'REGISTERED'
           WHERE evidence_id = ? AND project_id = ? AND workspace_id = ?
             AND status = 'AVAILABLE' AND registration_status = 'PENDING'`
        ).bind(evidenceId,projectId,workspaceId).run();
        if (Number(result?.meta?.changes || 0) === 1) return { ok:true, status:'REGISTERED' };
        const current = await this.get({ evidenceId,projectId,workspaceId });
        if (current?.status === 'AVAILABLE' && current.registrationStatus === 'REGISTERED') return { ok:true, duplicate:true, status:'REGISTERED' };
        return { ok:false, code:'PROJECT_EVIDENCE_REGISTRATION_STATE_CONFLICT' };
      } catch (_) { return { ok:false, code:'PROJECT_EVIDENCE_LEDGER_UNAVAILABLE', retrySafe:true }; }
    },
    async transition({ evidenceId, projectId, workspaceId, expectedVersion, next, now, actorId } = {}) {
      if (![evidenceId, projectId, workspaceId].every(v => ID.test(v || '')) ||
          !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
          !Number.isSafeInteger(now) || now < 0 || !next || typeof next !== 'object' || Array.isArray(next)) {
        return { ok: false, code: 'PROJECT_EVIDENCE_TRANSITION_INVALID' };
      }
      const current = await this.get({ evidenceId, projectId, workspaceId });
      if (!current) return { ok: false, code: 'PROJECT_EVIDENCE_NOT_FOUND' };
      if (current.version !== expectedVersion) return { ok: false, code: 'PROJECT_EVIDENCE_VERSION_CONFLICT' };
      if (Object.keys(next).some((key) => !TRANSITION_FIELDS.has(key))) return { ok: false, code: 'PROJECT_EVIDENCE_TRANSITION_INVALID' };
      if (!TRANSITIONS[current.status]?.has(next.status)) return { ok: false, code: 'PROJECT_EVIDENCE_TRANSITION_NOT_ALLOWED' };
      const updated = { ...current, ...next, version: current.version + 1, updatedAt: now };
      if (!validTransition(updated)) return { ok: false, code: 'PROJECT_EVIDENCE_TRANSITION_INVALID' };
      const update = db.prepare(
        `UPDATE ${TABLE} SET status = ?, version = ?, quarantine_ref = ?, storage_ref = ?, sha256 = ?,
         content_type = ?, byte_length = ?, scan_provider = ?, scan_result = ?, rejection_code = ?, updated_at = ?
         WHERE evidence_id = ? AND project_id = ? AND workspace_id = ? AND version = ? AND status = ?`
      ).bind(updated.status, updated.version, updated.quarantineRef ?? null, updated.storageRef ?? null,
        updated.sha256 ?? null, updated.contentType ?? null, updated.byteLength ?? null,
        updated.scanProvider ?? null, updated.scanResult ?? null, updated.rejectionCode ?? null, now,
        evidenceId, projectId, workspaceId, expectedVersion, current.status);
      if (auditStore) {
        if (typeof auditStore.prepareAppend !== 'function' || typeof db.batch !== 'function')
          return { ok:false, code:'PROJECT_EVIDENCE_ATOMIC_AUDIT_UNAVAILABLE', retrySafe:false };
        const audit = auditStore.prepareAppend({ evidenceId, projectId, workspaceId,
          actorId:ID.test(actorId || '') ? actorId : current.ownerActorId, fromStatus:current.status,
          toStatus:updated.status, version:updated.version, reasonCode:updated.rejectionCode || null, occurredAt:now });
        if (!audit) return { ok:false, code:'PROJECT_EVIDENCE_AUDIT_INVALID' };
        let results;
        try { results = await db.batch([update,audit]); }
        catch (_) { return { ok:false, code:'PROJECT_EVIDENCE_AUDIT_TRANSACTION_UNCERTAIN', retrySafe:false }; }
        if (Number(results?.[0]?.meta?.changes || 0) !== 1) return { ok:false, code:'PROJECT_EVIDENCE_VERSION_CONFLICT' };
        if (Number(results?.[1]?.meta?.changes || 0) !== 1) return { ok:false, code:'PROJECT_EVIDENCE_AUDIT_TRANSACTION_FAILED', retrySafe:false };
      } else {
        const result = await update.run();
        if (Number(result?.meta?.changes || 0) !== 1) return { ok:false, code:'PROJECT_EVIDENCE_VERSION_CONFLICT' };
      }
      return { ok: true, record: updated };
    }
  });
}
