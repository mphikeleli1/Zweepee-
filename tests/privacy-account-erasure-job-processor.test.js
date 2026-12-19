import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountErasureJobProcessor } from '../src/privacy/accountErasureJobProcessor.js';

function storeFixture() {
  let job = {
    jobId: 'erase-1', actorId: '27820000000', status: 'PENDING',
    version: 1, attempts: 0, confirmedAt: 10
  };
  return {
    get job() { return job && structuredClone(job); },
    async recoverExpired({ now }) {
      if (job?.status === 'PROCESSING' && job.leaseExpiresAt <= now) {
        job = { ...job, status: 'REVIEW_REQUIRED', version: job.version + 1 };
      }
      return { ok: true, movedToReview: 0 };
    },
    async listNotificationPending() {
      return { ok: true, jobs: job?.status === 'NOTIFICATION_PENDING' ? [structuredClone(job)] : [] };
    },
    async claimNext({ now, leaseMs }) {
      if (!job || job.status !== 'PENDING') return { ok: true, claimed: false };
      job = { ...job, status: 'PROCESSING', version: job.version + 1, attempts: job.attempts + 1, leaseExpiresAt: now + leaseMs };
      return { ok: true, claimed: true, job: structuredClone(job) };
    },
    async recordOutcome({ jobId, expectedVersion, outcome, now }) {
      if (!job || job.jobId !== jobId || job.status !== 'PROCESSING' || job.version !== expectedVersion) {
        return { ok: false, code: 'ERASURE_JOB_STATE_CONFLICT' };
      }
      job = { ...job, status: 'NOTIFICATION_PENDING', version: job.version + 1, outcome, outcomeAt: now };
      return { ok: true, job: structuredClone(job) };
    },
    async acknowledgeNotification({ jobId, expectedVersion }) {
      if (!job || job.jobId !== jobId || job.status !== 'NOTIFICATION_PENDING' || job.version !== expectedVersion) {
        return { ok: false, code: 'ERASURE_JOB_ACK_CONFLICT' };
      }
      job = null;
      return { ok: true, purged: true };
    }
  };
}

test('account erasure runs once and retries only the completion notification', async () => {
  const jobStore = storeFixture();
  let eraseCalls = 0;
  let notifyCalls = 0;
  const processor = createAccountErasureJobProcessor({
    jobStore,
    async eraseAccount({ actorId }) {
      eraseCalls += 1;
      assert.equal(actorId, '27820000000');
      return { success: true, status: 'ERASED' };
    },
    async notify({ actorId, outcome }) {
      notifyCalls += 1;
      assert.equal(actorId, '27820000000');
      assert.equal(outcome, 'ERASED');
      return notifyCalls > 1;
    }
  });

  const first = await processor.runOne({ now: 100 });
  assert.equal(first.code, 'ERASURE_NOTIFICATION_PENDING');
  assert.equal(eraseCalls, 1);
  assert.equal(jobStore.job.status, 'NOTIFICATION_PENDING');

  const second = await processor.runOne({ now: 200 });
  assert.equal(second.outcome, 'ERASURE_NOTIFICATION_DELIVERED');
  assert.equal(eraseCalls, 1, 'notification retry must not repeat account deletion');
  assert.equal(notifyCalls, 2);
  assert.equal(jobStore.job, null);
});

test('uncertain erasure outcome is not reported as success or automatically replayed', async () => {
  const jobStore = storeFixture();
  let eraseCalls = 0;
  let notifyCalls = 0;
  const processor = createAccountErasureJobProcessor({
    jobStore,
    async eraseAccount() {
      eraseCalls += 1;
      throw new Error('worker interrupted after external side effect');
    },
    async notify() { notifyCalls += 1; return true; }
  });

  const result = await processor.runOne({ now: 100, leaseMs: 1000 });
  assert.equal(result.code, 'ERASURE_OUTCOME_UNCERTAIN');
  assert.equal(result.retrySafe, false);
  assert.equal(eraseCalls, 1);
  assert.equal(notifyCalls, 0);

  const later = await processor.runOne({ now: 1200, leaseMs: 1000 });
  assert.equal(later.outcome, 'NO_ERASURE_JOB');
  assert.equal(jobStore.job.status, 'REVIEW_REQUIRED');
  assert.equal(eraseCalls, 1);
});

test('partial erasure is surfaced as partial and never described as complete', async () => {
  const jobStore = storeFixture();
  let notified;
  const processor = createAccountErasureJobProcessor({
    jobStore,
    async eraseAccount() { return { success: false, status: 'ERASURE_PERSONAL_MEMORY_PENDING' }; },
    async notify(input) { notified = input; return true; }
  });
  const result = await processor.runOne({ now: 100 });
  assert.equal(result.outcome, 'ERASURE_NOTIFICATION_DELIVERED');
  assert.equal(notified.outcome, 'ERASURE_PARTIAL');
  assert.equal(jobStore.job, null);
});

test('expired-job recovery is required before any erasure or notification work', async () => {
  const jobStore = storeFixture();
  let eraseCalls = 0;
  let notifyCalls = 0;
  jobStore.recoverExpired = async () => ({ ok: false, code: 'ERASURE_RECOVERY_STORE_UNAVAILABLE' });
  const processor = createAccountErasureJobProcessor({
    jobStore,
    async eraseAccount() { eraseCalls += 1; return { success: true, status: 'ERASED' }; },
    async notify() { notifyCalls += 1; return true; }
  });

  const result = await processor.runOne({ now: 100 });
  assert.equal(result.code, 'ERASURE_RECOVERY_STORE_UNAVAILABLE');
  assert.equal(eraseCalls, 0);
  assert.equal(notifyCalls, 0);
  assert.equal(jobStore.job.status, 'PENDING');
});
