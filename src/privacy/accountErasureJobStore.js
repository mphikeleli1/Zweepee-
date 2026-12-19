/**
 * Durable encrypted tombstone store for account erasure.
 *
 * The job row is intentionally outside the tables removed by
 * erasePersonalAccount(). It retains only an actor hash in clear text; the
 * actor ID and confirmation timestamp remain AES-GCM encrypted until the
 * completion notification is acknowledged and the row is purged.
 */
import { encryptCoreRecord, decryptCoreRecord, hasCoreRecordEncryptionKey } from '../core/persistence/encryptedRecord.js';

const TABLE = 'privacy_account_erasure_jobs';
const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const fail = (code) => ({ ok: false, code });
const context = (record) => ({
  table: TABLE, actorId: record.actorHash, recordId: record.jobId,
  version: record.version, status: record.status
});

async function actorHash(actorId) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(actorId));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function decode(row, secret) {
  if (!row) return null;
  const record = await decryptCoreRecord(row.record_json, secret, {
    table: TABLE, actorId: row.actor_hash, recordId: row.job_id,
    version: Number(row.version), status: row.status
  });
  if (!record || record.schemaVersion !== 1 || record.jobId !== row.job_id ||
      record.actorHash !== row.actor_hash || record.status !== row.status ||
      record.version !== Number(row.version)) return null;
  return record;
}

export function createD1AccountErasureJobStore(db, { encryptionSecret } = {}) {
  if (!db || typeof db.prepare !== 'function' || !hasCoreRecordEncryptionKey(encryptionSecret)) {
    throw new TypeError('D1 and the Core record encryption key are required');
  }

  return Object.freeze({
    async enqueue({ actorId, provider, jobId, confirmedAt, now = Date.now() } = {}) {
      if (typeof actorId !== 'string' || !actorId.trim() || !['GREEN_API', 'META_WEBHOOK'].includes(provider) || !ID.test(jobId || '') ||
          !Number.isSafeInteger(confirmedAt) || confirmedAt < 0 ||
          !Number.isSafeInteger(now) || now < 0) return fail('ERASURE_JOB_INPUT_INVALID');
      const hash = await actorHash(actorId);
      const record = {
        schemaVersion: 1, jobId, actorHash: hash, actorId, provider,
        confirmedAt, status: 'PENDING', version: 1, attempts: 0
      };
      const encrypted = await encryptCoreRecord(record, encryptionSecret, context(record));
      if (!encrypted) return fail('ERASURE_JOB_ENCRYPTION_FAILED');
      let inserted;
      try {
        inserted = await db.prepare(
          `INSERT OR IGNORE INTO ${TABLE}
           (job_id, actor_hash, status, version, lease_expires_at, record_json, created_at, updated_at)
           VALUES (?, ?, 'PENDING', 1, NULL, ?, ?, ?)`
        ).bind(jobId, hash, encrypted, now, now).run();
      } catch (_) {
        return fail('ERASURE_JOB_PERSISTENCE_FAILED');
      }
      if (Number(inserted?.meta?.changes || 0) === 1) return { ok: true, job: record, created: true };
      const existing = await db.prepare(
        `SELECT job_id, actor_hash, status, version, record_json FROM ${TABLE} WHERE job_id = ? LIMIT 1`
      ).bind(jobId).first();
      const decoded = await decode(existing, encryptionSecret);
      if (decoded && decoded.actorHash === hash && decoded.confirmedAt === confirmedAt && decoded.provider === provider) {
        return { ok: true, job: decoded, created: false, replay: true };
      }
      return fail('ERASURE_JOB_ID_CONFLICT');
    },

    async claimNext({ now = Date.now(), leaseMs = 120000 } = {}) {
      if (!Number.isSafeInteger(now) || now < 0 ||
          !Number.isSafeInteger(leaseMs) || leaseMs < 1000 || leaseMs > 15 * 60 * 1000) {
        return fail('ERASURE_JOB_CLAIM_INPUT_INVALID');
      }
      // Never automatically reclaim a PROCESSING erasure: the prior worker may
      // have completed external Google revocation or part of local cleanup.
      // Expired claims are moved to REVIEW_REQUIRED by recoverExpired().
      const row = await db.prepare(
        `SELECT job_id, actor_hash, status, version, record_json
         FROM ${TABLE} WHERE status = 'PENDING'
         ORDER BY created_at ASC LIMIT 1`
      ).first();
      if (!row) return { ok: true, claimed: false };
      const current = await decode(row, encryptionSecret);
      if (!current || !current.actorId) return fail('ERASURE_JOB_RECORD_CORRUPT');
      const next = {
        ...current, status: 'PROCESSING', version: current.version + 1,
        attempts: current.attempts + 1, leaseExpiresAt: now + leaseMs
      };
      const encrypted = await encryptCoreRecord(next, encryptionSecret, context(next));
      if (!encrypted) return fail('ERASURE_JOB_ENCRYPTION_FAILED');
      const changed = await db.prepare(
        `UPDATE ${TABLE} SET status = 'PROCESSING', version = ?, lease_expires_at = ?,
          record_json = ?, updated_at = ?
         WHERE job_id = ? AND version = ? AND status = 'PENDING'`
      ).bind(next.version, next.leaseExpiresAt, encrypted, now,
        current.jobId, current.version).run();
      if (Number(changed?.meta?.changes || 0) !== 1) return fail('ERASURE_JOB_ALREADY_CLAIMED');
      return { ok: true, claimed: true, job: next };
    },

    async recoverExpired({ now = Date.now() } = {}) {
      if (!Number.isSafeInteger(now) || now < 0) return fail('ERASURE_JOB_RECOVERY_INPUT_INVALID');
      const rows = await db.prepare(
        `SELECT job_id, actor_hash, status, version, record_json
         FROM ${TABLE} WHERE status = 'PROCESSING' AND lease_expires_at <= ?
         ORDER BY created_at ASC LIMIT 100`
      ).bind(now).all();
      let moved = 0;
      for (const row of rows?.results || []) {
        const current = await decode(row, encryptionSecret);
        if (!current) return fail('ERASURE_JOB_RECORD_CORRUPT');
        const next = {
          ...current, status: 'REVIEW_REQUIRED', version: current.version + 1,
          leaseExpiresAt: null, reviewReason: 'ERASURE_WORKER_OUTCOME_UNKNOWN'
        };
        const encrypted = await encryptCoreRecord(next, encryptionSecret, context(next));
        if (!encrypted) return fail('ERASURE_JOB_ENCRYPTION_FAILED');
        const changed = await db.prepare(
          `UPDATE ${TABLE} SET status = 'REVIEW_REQUIRED', version = ?,
            lease_expires_at = NULL, record_json = ?, updated_at = ?
           WHERE job_id = ? AND version = ? AND status = 'PROCESSING' AND lease_expires_at <= ?`
        ).bind(next.version, encrypted, now, current.jobId, current.version, now).run();
        moved += Number(changed?.meta?.changes || 0);
      }
      return { ok: true, movedToReview: moved };
    },

    async recordOutcome({ jobId, expectedVersion, outcome, now = Date.now() } = {}) {
      if (!ID.test(jobId || '') || !Number.isSafeInteger(expectedVersion) ||
          !['ERASED', 'ERASED_GOOGLE_REVOCATION_UNCONFIRMED', 'ERASURE_PARTIAL'].includes(outcome) ||
          !Number.isSafeInteger(now) || now < 0) return fail('ERASURE_JOB_OUTCOME_INVALID');
      const row = await db.prepare(
        `SELECT job_id, actor_hash, status, version, record_json FROM ${TABLE} WHERE job_id = ? LIMIT 1`
      ).bind(jobId).first();
      const current = await decode(row, encryptionSecret);
      if (!current || current.status !== 'PROCESSING' || current.version !== expectedVersion) {
        return fail('ERASURE_JOB_STATE_CONFLICT');
      }
      const next = {
        ...current, status: 'NOTIFICATION_PENDING', version: current.version + 1,
        outcome, outcomeAt: now, leaseExpiresAt: null
      };
      const encrypted = await encryptCoreRecord(next, encryptionSecret, context(next));
      if (!encrypted) return fail('ERASURE_JOB_ENCRYPTION_FAILED');
      const changed = await db.prepare(
        `UPDATE ${TABLE} SET status = 'NOTIFICATION_PENDING', version = ?,
          lease_expires_at = NULL, record_json = ?, updated_at = ?
         WHERE job_id = ? AND version = ? AND status = 'PROCESSING'`
      ).bind(next.version, encrypted, now, jobId, expectedVersion).run();
      return Number(changed?.meta?.changes || 0) === 1
        ? { ok: true, job: next }
        : fail('ERASURE_JOB_STATE_CONFLICT');
    },

    async listNotificationPending({ limit = 20 } = {}) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        return fail('ERASURE_JOB_NOTIFICATION_LIMIT_INVALID');
      }
      const rows = await db.prepare(
        `SELECT job_id, actor_hash, status, version, record_json FROM ${TABLE}
         WHERE status = 'NOTIFICATION_PENDING' ORDER BY updated_at ASC LIMIT ?`
      ).bind(limit).all();
      const jobs = [];
      for (const row of rows?.results || []) {
        const job = await decode(row, encryptionSecret);
        if (!job) return fail('ERASURE_JOB_RECORD_CORRUPT');
        jobs.push(job);
      }
      return { ok: true, jobs };
    },

    async getNotificationPending(jobId) {
      if (!ID.test(jobId || '')) return fail('ERASURE_JOB_ID_INVALID');
      const row = await db.prepare(
        `SELECT job_id, actor_hash, status, version, record_json FROM ${TABLE}
         WHERE job_id = ? AND status = 'NOTIFICATION_PENDING' LIMIT 1`
      ).bind(jobId).first();
      const job = await decode(row, encryptionSecret);
      return job ? { ok: true, job } : fail('ERASURE_JOB_NOT_FOUND');
    },

    async acknowledgeNotification({ jobId, expectedVersion, now = Date.now() } = {}) {
      if (!ID.test(jobId || '') || !Number.isSafeInteger(expectedVersion) ||
          !Number.isSafeInteger(now) || now < 0) return fail('ERASURE_JOB_ACK_INPUT_INVALID');
      const row = await db.prepare(
        `SELECT job_id, actor_hash, status, version, record_json FROM ${TABLE}
         WHERE job_id = ? AND status = 'NOTIFICATION_PENDING' AND version = ? LIMIT 1`
      ).bind(jobId, expectedVersion).first();
      const current = await decode(row, encryptionSecret);
      if (!current || current.version !== expectedVersion) return fail('ERASURE_JOB_ACK_CONFLICT');
      if (current.outcome === 'ERASURE_PARTIAL') {
        const next = {
          ...current, status: 'REVIEW_REQUIRED', version: current.version + 1,
          reviewReason: 'ACCOUNT_ERASURE_PARTIAL_AFTER_NOTIFICATION'
        };
        const encrypted = await encryptCoreRecord(next, encryptionSecret, context(next));
        if (!encrypted) return fail('ERASURE_JOB_ENCRYPTION_FAILED');
        const moved = await db.prepare(
          `UPDATE ${TABLE} SET status = 'REVIEW_REQUIRED', version = ?,
            record_json = ?, updated_at = ?
           WHERE job_id = ? AND status = 'NOTIFICATION_PENDING' AND version = ?`
        ).bind(next.version, encrypted, now, jobId, expectedVersion).run();
        return Number(moved?.meta?.changes || 0) === 1
          ? { ok: true, reviewRequired: true }
          : fail('ERASURE_JOB_ACK_CONFLICT');
      }
      const result = await db.prepare(
        `DELETE FROM ${TABLE} WHERE job_id = ? AND status = 'NOTIFICATION_PENDING' AND version = ?`
      ).bind(jobId, expectedVersion).run();
      return Number(result?.meta?.changes || 0) === 1
        ? { ok: true, purged: true }
        : fail('ERASURE_JOB_ACK_CONFLICT');
    }
  });
}
