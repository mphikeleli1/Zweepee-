/**
 * Customer selection and provider acceptance for durable Trades jobs.
 * Selection is revalidated against current provider consent, verification,
 * availability and service-area data. Acceptance is not a booking.
 */
const fail = (code) => ({ ok: false, code });
const validActor = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 128;
const clean = (v, max = 240) => typeof v === 'string' ? v.trim().replace(/\\s+/g, ' ').slice(0, max) : '';
const norm = (v) => clean(v, 240).toLocaleLowerCase();
const decode = (row) => {
  if (!row || typeof row.request_json !== 'string') return null;
  try {
    const request = JSON.parse(row.request_json);
    if (!request || request.requestId !== row.job_id || request.customerActorId !== row.customer_actor_id) return null;
    return {
      jobId: row.job_id, customerActorId: row.customer_actor_id,
      providerActorId: row.provider_actor_id || null, status: row.status,
      providerResponseStatus: row.provider_response_status || 'NOT_SENT',
      version: row.version, request, createdAt: row.created_at, updatedAt: row.updated_at
    };
  } catch (_) { return null; }
};

export function createD1TradesJobLifecycleStore(db, { now = () => Date.now() } = {}) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('Core D1 Trades job lifecycle database is required');
  }
  async function getJob(jobId) {
    return db.prepare(`
      SELECT job_id,customer_actor_id,provider_actor_id,status,provider_response_status,
        request_json,version,created_at,updated_at
      FROM core_trades_jobs WHERE job_id=? LIMIT 1
    `).bind(jobId).first();
  }
  function eligible(provider, request, timestamp) {
    if (!provider || provider.verification_status !== 'VERIFIED' ||
        !Number.isFinite(provider.verification_valid_until) || provider.verification_valid_until <= timestamp ||
        provider.public_listing_consent !== 1 || !['AVAILABLE','LIMITED'].includes(provider.availability_status)) return false;
    let specialisations, areas;
    try {
      specialisations = JSON.parse(provider.specialisations_json);
      areas = JSON.parse(provider.service_areas_json);
    } catch (_) { return false; }
    const trade = norm(request.trade);
    const specialisation = norm(request.specialisation);
    const tradeMatch = trade && norm(provider.trade) === trade;
    const specialisationMatch = specialisation && Array.isArray(specialisations) &&
      specialisations.some((item) => norm(item) === specialisation);
    return Boolean((tradeMatch || specialisationMatch) && Array.isArray(areas) &&
      areas.some((area) => norm(area) === norm(request.location)));
  }
  return Object.freeze({
    async selectProvider({ customerActorId, jobId, providerActorId, expectedVersion } = {}) {
      if (!validActor(customerActorId) || !clean(jobId, 160) || !validActor(providerActorId) ||
          !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 || customerActorId === providerActorId) {
        return fail('TRADES_JOB_PROVIDER_SELECTION_INVALID');
      }
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_JOB_CLOCK_INVALID');
      try {
        const row = await getJob(jobId);
        const job = decode(row);
        if (!job || job.customerActorId !== customerActorId) return fail('TRADES_JOB_NOT_OWNED');
        if (job.version !== expectedVersion) return fail('TRADES_JOB_VERSION_CONFLICT');
        if (!['REQUESTED','PROVIDER_ACCEPTED'].includes(job.status)) return fail('TRADES_JOB_NOT_SELECTABLE');
        if (job.providerResponseStatus === 'AWAITING_RESPONSE' || job.providerResponseStatus === 'ACCEPTED') {
          if (job.providerActorId === providerActorId) {
            return { ok: true, outcome: 'TRADES_PROVIDER_SELECTION_ALREADY_RECORDED', job, replay: true };
          }
          return fail('TRADES_JOB_PROVIDER_RESPONSE_PENDING_OR_ACCEPTED');
        }
        const candidates = Array.isArray(job.request.providerMatches) ? job.request.providerMatches : [];
        if (!candidates.some((candidate) => candidate.providerId === providerActorId)) {
          return fail('TRADES_PROVIDER_NOT_IN_CUSTOMER_DISCOVERY_RESULTS');
        }
        const selectedCandidate = candidates.find((candidate) => candidate.providerId === providerActorId);
        if (!selectedCandidate || !Number.isSafeInteger(selectedCandidate.profileVersion)) return fail('TRADES_PROVIDER_DISCOVERY_SNAPSHOT_INVALID');
        const provider = await db.prepare(`
          SELECT actor_id,profile_version,trade,specialisations_json,service_areas_json,availability_status,
            public_listing_consent,verification_status,verification_valid_until
          FROM core_trades_providers WHERE actor_id=? LIMIT 1
        `).bind(providerActorId).first();
        if (!eligible(provider, job.request, timestamp) || provider.profile_version !== selectedCandidate.profileVersion) return fail('TRADES_PROVIDER_NO_LONGER_ELIGIBLE');
        const eventId = 'trades-job-provider-selected:' + crypto.randomUUID();
        const results = await db.batch([
          db.prepare(`
            UPDATE core_trades_jobs
            SET provider_actor_id=?,provider_response_status='AWAITING_RESPONSE',
              version=version+1,updated_at=?
            WHERE job_id=? AND customer_actor_id=? AND version=?
              AND status IN ('REQUESTED','PROVIDER_ACCEPTED')
              AND provider_response_status IN ('NOT_SENT','DECLINED')
          `).bind(providerActorId, timestamp, jobId, customerActorId, expectedVersion),
          db.prepare(`
            INSERT INTO core_trades_job_lifecycle_events
              (event_id,job_id,actor_id,actor_role,event_type,provider_actor_id,details_json,recorded_at)
            SELECT ?,?,?,'CUSTOMER','PROVIDER_SELECTED',?,?,?
            WHERE EXISTS (SELECT 1 FROM core_trades_jobs
              WHERE job_id=? AND customer_actor_id=? AND provider_actor_id=?
                AND provider_response_status='AWAITING_RESPONSE' AND updated_at=?)
          `).bind(eventId, jobId, customerActorId, providerActorId,
            JSON.stringify({ providerBusinessName: candidates.find((candidate) => candidate.providerId === providerActorId)?.businessName || null }),
            timestamp, jobId, customerActorId, providerActorId, timestamp)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
            Number(results?.[1]?.meta?.changes || 0) !== 1) return fail('TRADES_JOB_PROVIDER_SELECTION_CONFLICT');
        const saved = decode(await getJob(jobId));
        return saved ? { ok: true, outcome: 'TRADES_PROVIDER_SELECTED_AWAITING_RESPONSE', job: saved,
          note: 'The customer selection is recorded. No WhatsApp message or other contact has been sent.' }
          : fail('TRADES_JOB_PROVIDER_SELECTION_PERSISTENCE_FAILED');
      } catch (_) { return fail('TRADES_JOB_PROVIDER_SELECTION_FAILED'); }
    },
    async listIncoming({ providerActorId, limit = 20 } = {}) {
      if (!validActor(providerActorId) || !Number.isInteger(limit) || limit < 1 || limit > 50) {
        return fail('TRADES_JOB_PROVIDER_INBOX_INPUT_INVALID');
      }
      try {
        const result = await db.prepare(`
          SELECT job_id,customer_actor_id,provider_actor_id,status,provider_response_status,
            request_json,version,created_at,updated_at
          FROM core_trades_jobs
          WHERE provider_actor_id=? AND provider_response_status='AWAITING_RESPONSE'
          ORDER BY updated_at ASC,job_id ASC LIMIT ?
        `).bind(providerActorId, limit).all();
        const jobs = (result?.results || []).map(decode);
        if (jobs.some((job) => !job)) return fail('TRADES_JOB_PROVIDER_INBOX_INVALID');
        return { ok: true, jobs };
      } catch (_) { return fail('TRADES_JOB_PROVIDER_INBOX_UNAVAILABLE'); }
    },
    async respondToRequest({ providerActorId, jobId, decision, expectedVersion } = {}) {
      if (!validActor(providerActorId) || !clean(jobId, 160) ||
          !['ACCEPT','DECLINE'].includes(decision) ||
          !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
        return fail('TRADES_JOB_PROVIDER_RESPONSE_INVALID');
      }
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_JOB_CLOCK_INVALID');
      try {
        const row = await getJob(jobId);
        const job = decode(row);
        if (!job || job.providerActorId !== providerActorId) return fail('TRADES_JOB_PROVIDER_NOT_ASSIGNED');
        if (job.version !== expectedVersion || job.providerResponseStatus !== 'AWAITING_RESPONSE') {
          if (job.version === expectedVersion + 1 &&
              job.providerResponseStatus === (decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED')) {
            return { ok: true, outcome: 'TRADES_JOB_PROVIDER_RESPONSE_ALREADY_RECORDED', job, replay: true };
          }
          return fail('TRADES_JOB_PROVIDER_RESPONSE_STALE');
        }
        const eventId = 'trades-job-provider-response:' + crypto.randomUUID();
        const nextResponse = decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
        const nextStatus = decision === 'ACCEPT' ? 'PROVIDER_ACCEPTED' : job.status;
        const results = await db.batch([
          db.prepare(`
            UPDATE core_trades_jobs SET provider_response_status=?,status=?,
              version=version+1,updated_at=?
            WHERE job_id=? AND provider_actor_id=? AND version=?
              AND provider_response_status='AWAITING_RESPONSE'
          `).bind(nextResponse, nextStatus, timestamp, jobId, providerActorId, expectedVersion),
          db.prepare(`
            INSERT INTO core_trades_job_lifecycle_events
              (event_id,job_id,actor_id,actor_role,event_type,provider_actor_id,details_json,recorded_at)
            SELECT ?,?,?,'PROVIDER',?,?,?,?
            WHERE EXISTS (SELECT 1 FROM core_trades_jobs
              WHERE job_id=? AND provider_actor_id=? AND version=? AND provider_response_status=?)
          `).bind(eventId, jobId, providerActorId,
            decision === 'ACCEPT' ? 'PROVIDER_ACCEPTED' : 'PROVIDER_DECLINED',
            providerActorId, JSON.stringify({ decision }), timestamp,
            jobId, providerActorId, expectedVersion + 1, nextResponse)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
            Number(results?.[1]?.meta?.changes || 0) !== 1) return fail('TRADES_JOB_PROVIDER_RESPONSE_CONFLICT');
        const saved = decode(await getJob(jobId));
        return saved ? { ok: true,
          outcome: decision === 'ACCEPT' ? 'TRADES_JOB_PROVIDER_ACCEPTED' : 'TRADES_JOB_PROVIDER_DECLINED',
          job: saved,
          note: decision === 'ACCEPT'
            ? 'The provider accepted the enquiry. No quote has been agreed and no booking has been made.'
            : 'The provider declined the enquiry. The customer may choose another eligible provider.' }
          : fail('TRADES_JOB_PROVIDER_RESPONSE_PERSISTENCE_FAILED');
      } catch (_) { return fail('TRADES_JOB_PROVIDER_RESPONSE_FAILED'); }
    }
  });
}
