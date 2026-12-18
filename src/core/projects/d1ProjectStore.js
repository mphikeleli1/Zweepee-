/**
 * Encrypted D1 persistence for universal project aggregates.
 * Owner scoping is enforced in every query; team access must be checked by
 * the organisation/project authority layer before a caller receives a record.
 */
import { encryptCoreRecord, decryptCoreRecord, hasCoreRecordEncryptionKey } from '../persistence/encryptedRecord.js';

const TABLE = 'core_v2_projects';
const valid = (record) => record && record.schemaVersion === 1 &&
  typeof record.projectId === 'string' && typeof record.workspaceId === 'string' &&
  typeof record.ownerActorId === 'string' && typeof record.status === 'string' &&
  Number.isSafeInteger(record.version) && record.version >= 1 &&
  Number.isSafeInteger(record.createdAt) && Number.isSafeInteger(record.updatedAt);

const context = (record) => ({
  table: TABLE, actorId: record.ownerActorId, recordId: record.projectId,
  version: record.version, status: record.status
});

async function encode(record, encryptionSecret) {
  if (!valid(record)) return null;
  return encryptCoreRecord(record, encryptionSecret, context(record));
}

async function decode(row, encryptionSecret) {
  if (!row || typeof row.record_json !== 'string') return null;
  const record = await decryptCoreRecord(row.record_json, encryptionSecret, {
    table: TABLE, actorId: row.owner_actor_id, recordId: row.project_id,
    version: row.version, status: row.status
  });
  if (!valid(record) || record.projectId !== row.project_id ||
      record.workspaceId !== row.workspace_id || record.ownerActorId !== row.owner_actor_id ||
      record.status !== row.status || record.version !== row.version ||
      record.createdAt !== row.created_at || record.updatedAt !== row.updated_at) return null;
  return record;
}

export function createD1ProjectStore(db, { encryptionSecret } = {}) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('A D1-compatible database binding is required');
  }
  if (!hasCoreRecordEncryptionKey(encryptionSecret)) {
    throw new TypeError('A Core project record encryption key is required');
  }

  return Object.freeze({
    async insert(record) {
      const encrypted = await encode(record, encryptionSecret);
      if (!encrypted) return false;
      try {
        const result = await db.prepare(
          `INSERT INTO ${TABLE}
           (project_id, workspace_id, owner_actor_id, status, version, record_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(record.projectId, record.workspaceId, record.ownerActorId, record.status,
          record.version, encrypted, record.createdAt, record.updatedAt).run();
        return Number(result?.meta?.changes || 0) === 1;
      } catch (_) {
        return false;
      }
    },

    async get(actorId, projectId) {
      if (typeof actorId !== 'string' || !actorId || typeof projectId !== 'string' || !projectId) return null;
      const row = await db.prepare(
        `SELECT project_id, workspace_id, owner_actor_id, status, version, record_json, created_at, updated_at
         FROM ${TABLE} WHERE owner_actor_id = ? AND project_id = ? LIMIT 1`
      ).bind(actorId, projectId).first();
      return decode(row, encryptionSecret);
    },

    async listByOwner(actorId) {
      if (typeof actorId !== 'string' || !actorId) return [];
      const result = await db.prepare(
        `SELECT project_id, workspace_id, owner_actor_id, status, version, record_json, created_at, updated_at
         FROM ${TABLE} WHERE owner_actor_id = ? ORDER BY updated_at DESC, project_id ASC`
      ).bind(actorId).all();
      const rows = Array.isArray(result?.results) ? result.results : [];
      const decoded = await Promise.all(rows.map((row) => decode(row, encryptionSecret)));
      return decoded.filter(Boolean);
    },

    // Internal workspace lookup. The runtime must authorize the caller before
    // returning a decoded record to a team member.
    async getByProjectId(projectId) {
      if (typeof projectId !== 'string' || !projectId) return null;
      const row = await db.prepare(
        `SELECT project_id, workspace_id, owner_actor_id, status, version, record_json, created_at, updated_at
         FROM ${TABLE} WHERE project_id = ? LIMIT 1`
      ).bind(projectId).first();
      return decode(row, encryptionSecret);
    },

    async listByWorkspace(workspaceId) {
      if (typeof workspaceId !== 'string' || !workspaceId) return [];
      const result = await db.prepare(
        `SELECT project_id, workspace_id, owner_actor_id, status, version, record_json, created_at, updated_at
         FROM ${TABLE} WHERE workspace_id = ? ORDER BY updated_at DESC, project_id ASC`
      ).bind(workspaceId).all();
      const rows = Array.isArray(result?.results) ? result.results : [];
      const decoded = await Promise.all(rows.map((row) => decode(row, encryptionSecret)));
      return decoded.filter(Boolean);
    },

    async compareAndSwapInWorkspace(workspaceId, projectId, expectedVersion, nextRecord) {
      if (typeof workspaceId !== 'string' || !workspaceId || typeof projectId !== 'string' || !projectId ||
          !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
          !valid(nextRecord) || nextRecord.workspaceId !== workspaceId ||
          nextRecord.projectId !== projectId || nextRecord.version !== expectedVersion + 1) return false;
      const encrypted = await encode(nextRecord, encryptionSecret);
      if (!encrypted) return false;
      const result = await db.prepare(
        `UPDATE ${TABLE}
         SET status = ?, version = ?, record_json = ?, updated_at = ?
         WHERE workspace_id = ? AND project_id = ? AND version = ?`
      ).bind(nextRecord.status, nextRecord.version, encrypted, nextRecord.updatedAt,
        workspaceId, projectId, expectedVersion).run();
      return Number(result?.meta?.changes || 0) === 1;
    },

    async compareAndSwap(actorId, projectId, expectedVersion, nextRecord) {
      if (typeof actorId !== 'string' || !actorId || typeof projectId !== 'string' || !projectId ||
          !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
          !valid(nextRecord) || nextRecord.ownerActorId !== actorId ||
          nextRecord.projectId !== projectId || nextRecord.version !== expectedVersion + 1) return false;
      const encrypted = await encode(nextRecord, encryptionSecret);
      if (!encrypted) return false;
      const result = await db.prepare(
        `UPDATE ${TABLE}
         SET status = ?, version = ?, record_json = ?, updated_at = ?
         WHERE owner_actor_id = ? AND project_id = ? AND version = ?`
      ).bind(nextRecord.status, nextRecord.version, encrypted, nextRecord.updatedAt,
        actorId, projectId, expectedVersion).run();
      return Number(result?.meta?.changes || 0) === 1;
    }
  });
}
