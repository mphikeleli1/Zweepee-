import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1AccountErasureJobStore } from '../src/privacy/accountErasureJobStore.js';

function database() {
  const rows = new Map();
  const db = {
    rows,
    prepare(sql) {
      let args = [];
      const statement = {
        bind(...values) { args = values; return statement; },
        async run() {
          if (sql.includes('INSERT OR IGNORE INTO privacy_account_erasure_jobs')) {
            const [jobId, actorHash, , createdAt, updatedAt] = args;
            const activeActor = [...rows.values()].some(row =>
              row.actor_hash === actorHash &&
              ['PENDING', 'PROCESSING', 'NOTIFICATION_PENDING', 'REVIEW_REQUIRED'].includes(row.status));
            if (rows.has(jobId) || activeActor) return { meta: { changes: 0 } };
            rows.set(jobId, {
              job_id: jobId, actor_hash: actorHash, status: 'PENDING',
              version: 1, lease_expires_at: null, record_json: args[2],
              created_at: createdAt, updated_at: updatedAt
            });
            return { meta: { changes: 1 } };
          }
          if (sql.includes("SET status = 'PROCESSING'")) {
            const [version, lease, record, updated, jobId, oldVersion] = args;
            const row = rows.get(jobId);
            if (!row || row.version !== oldVersion || row.status !== 'PENDING') return { meta: { changes: 0 } };
            Object.assign(row, { status: 'PROCESSING', version, lease_expires_at: lease, record_json: record, updated_at: updated });
            return { meta: { changes: 1 } };
          }
          if (sql.includes("SET status = 'REVIEW_REQUIRED'") && sql.includes("status = 'NOTIFICATION_PENDING'")) {
            const [version, record, updated, jobId, oldVersion] = args;
            const row = rows.get(jobId);
            if (!row || row.version !== oldVersion || row.status !== 'NOTIFICATION_PENDING') return { meta: { changes: 0 } };
            Object.assign(row, { status: 'REVIEW_REQUIRED', version, record_json: record, updated_at: updated });
            return { meta: { changes: 1 } };
          }
          if (sql.includes("SET status = 'REVIEW_REQUIRED'")) {
            const [version, record, updated, jobId, oldVersion, now] = args;
            const row = rows.get(jobId);
            if (!row || row.version !== oldVersion || row.status !== 'PROCESSING' || row.lease_expires_at > now) return { meta: { changes: 0 } };
            Object.assign(row, { status: 'REVIEW_REQUIRED', version, lease_expires_at: null, record_json: record, updated_at: updated });
            return { meta: { changes: 1 } };
          }
          if (sql.includes("SET status = 'NOTIFICATION_PENDING'")) {
            const [version, record, updated, jobId, oldVersion] = args;
            const row = rows.get(jobId);
            if (!row || row.version !== oldVersion || row.status !== 'PROCESSING') return { meta: { changes: 0 } };
            Object.assign(row, { status: 'NOTIFICATION_PENDING', version, lease_expires_at: null, record_json: record, updated_at: updated });
            return { meta: { changes: 1 } };
          }
          if (sql.includes('DELETE FROM privacy_account_erasure_jobs')) {
            const [jobId, version] = args;
            const row = rows.get(jobId);
            if (!row || row.status !== 'NOTIFICATION_PENDING' || row.version !== version) return { meta: { changes: 0 } };
            rows.delete(jobId);
            return { meta: { changes: 1 } };
          }
          throw new Error('UNHANDLED_SQL_RUN: ' + sql);
        },
        async first() {
          if (sql.includes('WHERE job_id = ?')) return rows.get(args[0]) || null;
          if (sql.includes("WHERE status = 'PENDING'")) {
            return [...rows.values()].filter(row => row.status === 'PENDING').sort((a,b) => a.created_at-b.created_at)[0] || null;
          }
          if (sql.includes("WHERE job_id = ? AND status = 'NOTIFICATION_PENDING'")) {
            const row = rows.get(args[0]);
            return row?.status === 'NOTIFICATION_PENDING' ? row : null;
          }
          return null;
        },
        async all() {
          if (sql.includes("WHERE status = 'PROCESSING'")) {
            return { results: [...rows.values()].filter(row => row.status === 'PROCESSING' && row.lease_expires_at <= args[0]) };
          }
          return { results: [] };
        }
      };
      return statement;
    }
  };
  return db;
}

const SECRET = 'test-account-erasure-key-that-is-at-least-32-characters';

test('erasure job stores actor identity encrypted and supports idempotent enqueue', async () => {
  const db = database();
  const store = createD1AccountErasureJobStore(db, { encryptionSecret: SECRET });
  const first = await store.enqueue({ actorId: '27820000000', provider: 'GREEN_API', jobId: 'erase-1', confirmedAt: 100, now: 101 });
  assert.equal(first.ok, true);
  assert.equal(first.created, true);
  const row = db.rows.get('erase-1');
  assert.equal(row.actor_hash.length, 64);
  assert.equal(row.record_json.includes('27820000000'), false);
  const replay = await store.enqueue({ actorId: '27820000000', provider: 'GREEN_API', jobId: 'erase-1', confirmedAt: 100, now: 102 });
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  const conflict = await store.enqueue({ actorId: '27821111111', provider: 'GREEN_API', jobId: 'erase-1', confirmedAt: 100, now: 103 });
  assert.equal(conflict.code, 'ERASURE_JOB_ID_CONFLICT');
});

test('erasure job claim is single-use and outcome remains available for completion notification', async () => {
  const db = database();
  const store = createD1AccountErasureJobStore(db, { encryptionSecret: SECRET });
  await store.enqueue({ actorId: '27820000000', provider: 'GREEN_API', jobId: 'erase-2', confirmedAt: 100, now: 101 });
  const claimed = await store.claimNext({ now: 200, leaseMs: 5000 });
  assert.equal(claimed.ok, true);
  assert.equal(claimed.claimed, true);
  assert.equal(claimed.job.actorId, '27820000000');
  assert.equal(claimed.job.version, 2);
  const secondClaim = await store.claimNext({ now: 201, leaseMs: 5000 });
  assert.equal(secondClaim.claimed, false);
  const recorded = await store.recordOutcome({
    jobId: 'erase-2', expectedVersion: 2, outcome: 'ERASED_GOOGLE_REVOCATION_UNCONFIRMED', now: 300
  });
  assert.equal(recorded.ok, true);
  const pending = await store.getNotificationPending('erase-2');
  assert.equal(pending.job.actorId, '27820000000');
  assert.equal(pending.job.outcome, 'ERASED_GOOGLE_REVOCATION_UNCONFIRMED');
  const ack = await store.acknowledgeNotification({ jobId: 'erase-2', expectedVersion: 3, now: 400 });
  assert.equal(ack.purged, true);
  assert.equal(db.rows.has('erase-2'), false);
});

test('expired erasure execution is quarantined for review rather than automatically replayed', async () => {
  const db = database();
  const store = createD1AccountErasureJobStore(db, { encryptionSecret: SECRET });
  await store.enqueue({ actorId: '27820000000', provider: 'GREEN_API', jobId: 'erase-3', confirmedAt: 100, now: 101 });
  const claimed = await store.claimNext({ now: 200, leaseMs: 1000 });
  assert.equal(claimed.claimed, true);
  const recovered = await store.recoverExpired({ now: 1200 });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.movedToReview, 1);
  const next = await store.claimNext({ now: 1300 });
  assert.equal(next.claimed, false);
  assert.equal(db.rows.get('erase-3').status, 'REVIEW_REQUIRED');
});

test('erasure job records cannot be decoded with another encryption key', async () => {
  const db = database();
  const store = createD1AccountErasureJobStore(db, { encryptionSecret: SECRET });
  await store.enqueue({ actorId: '27820000000', provider: 'GREEN_API', jobId: 'erase-4', confirmedAt: 100, now: 101 });
  const wrongKeyStore = createD1AccountErasureJobStore(db, {
    encryptionSecret: 'different-account-erasure-key-that-is-at-least-32-characters'
  });
  const claim = await wrongKeyStore.claimNext({ now: 200 });
  assert.equal(claim.code, 'ERASURE_JOB_RECORD_CORRUPT');
});
