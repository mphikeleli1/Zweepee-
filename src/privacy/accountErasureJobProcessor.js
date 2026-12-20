/**
 * Deterministic worker for the durable account-erasure tombstone.
 *
 * The caller must invoke this only after the user's exact, action-specific
 * confirmation has been durably acknowledged by the inbound Core lifecycle.
 * A processing claim is never automatically replayed after expiry.
 */
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

export function createAccountErasureJobProcessor({ jobStore, eraseAccount, notify } = {}) {
  if (!jobStore ||
      typeof jobStore.claimNext !== 'function' ||
      typeof jobStore.recordOutcome !== 'function' ||
      typeof jobStore.listNotificationPending !== 'function' ||
      typeof jobStore.acknowledgeNotification !== 'function' ||
      typeof jobStore.recoverExpired !== 'function' ||
      typeof eraseAccount !== 'function' ||
      typeof notify !== 'function') {
    throw new TypeError('Durable erasure job store, erasure service and notification function are required');
  }

  async function deliverPendingNotification(job, now) {
    let sent = false;
    try {
      const result = await notify({
        actorId: job.actorId,
        provider: job.provider,
        jobId: job.jobId,
        outcome: job.outcome
      });
      sent = result === true || result?.ok === true;
    } catch (_) {}
    if (!sent) return {
      ok: false, code: 'ERASURE_NOTIFICATION_PENDING',
      jobId: job.jobId, retrySafe: true
    };
    const acknowledged = await jobStore.acknowledgeNotification({
      jobId: job.jobId, expectedVersion: job.version, now
    });
    return acknowledged?.ok === true
      ? { ok: true, outcome: 'ERASURE_NOTIFICATION_DELIVERED', jobId: job.jobId }
      : fail('ERASURE_NOTIFICATION_ACK_PENDING', { jobId: job.jobId });
  }

  return Object.freeze({
    async runOne({ now = Date.now(), leaseMs = 120000 } = {}) {
      if (!Number.isSafeInteger(now) || now < 0) return fail('ERASURE_PROCESSOR_CLOCK_INVALID');

      // Quarantine expired in-flight deletions before looking for new work.
      // If this durable recovery check fails, do not claim or process another job.
      const recovered = await jobStore.recoverExpired({ now });
      if (recovered?.ok !== true) {
        return fail(recovered?.code || 'ERASURE_JOB_RECOVERY_FAILED');
      }

      // Notifications are retried independently; the destructive erasure is
      // never repeated just because WhatsApp delivery was unavailable.
      const pending = await jobStore.listNotificationPending({ limit: 20 });
      if (pending?.ok !== true) return fail(pending?.code || 'ERASURE_NOTIFICATION_LOOKUP_FAILED');
      if (pending.jobs.length) return deliverPendingNotification(pending.jobs[0], now);

      const claimed = await jobStore.claimNext({ now, leaseMs });
      if (claimed?.ok !== true) return fail(claimed?.code || 'ERASURE_JOB_CLAIM_FAILED');
      if (!claimed.claimed) return { ok: true, outcome: 'NO_ERASURE_JOB' };

      let result;
      try {
        result = await eraseAccount({ actorId: claimed.job.actorId, jobId: claimed.job.jobId });
      } catch (_) {
        // Leave PROCESSING. recoverExpired() will quarantine this as REVIEW_REQUIRED.
        return fail('ERASURE_OUTCOME_UNCERTAIN', { jobId: claimed.job.jobId, retrySafe: false });
      }

      const outcome = result?.success === true
        ? result.status === 'ERASED_GOOGLE_REVOCATION_UNCONFIRMED'
          ? 'ERASED_GOOGLE_REVOCATION_UNCONFIRMED' : 'ERASED'
        : 'ERASURE_PARTIAL';
      const recorded = await jobStore.recordOutcome({
        jobId: claimed.job.jobId,
        expectedVersion: claimed.job.version,
        outcome,
        now
      });
      if (recorded?.ok !== true) {
        return fail('ERASURE_OUTCOME_PERSISTENCE_PENDING', {
          jobId: claimed.job.jobId, retrySafe: false
        });
      }
      return deliverPendingNotification(recorded.job, now);
    }
  });
}
