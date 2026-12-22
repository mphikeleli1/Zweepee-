/**
 * Durable customer-owned Trades job request records.
 * Initial creation is idempotent and append-only in its event history.
 * Provider selection and acceptance are handled by a separate lifecycle store;
 * contact, quotes and booking still require later authorised stages.
 */
const fail = (code) => ({ ok: false, code });
const validActor = (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= 128;
const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';

function decodeJob(row) {
  if (!row || typeof row.request_json !== 'string') return null;
  try {
    const request = JSON.parse(row.request_json);
    if (!request || request.requestId !== row.job_id ||
        request.customerActorId !== row.customer_actor_id) return null;
    return {
      jobId: row.job_id,
      customerActorId: row.customer_actor_id,
      providerActorId: row.provider_actor_id || null,
      status: row.status,
      providerResponseStatus: row.provider_response_status || 'NOT_SENT',
      version: row.version,
      request,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  } catch (_) { return null; }
}

export function createD1TradesJobStore(db, { now = () => Date.now() } = {}) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('Core D1 trades job store is required');
  }
  async function getRow(jobId) {
    return db.prepare(`
      SELECT job_id,customer_actor_id,provider_actor_id,status,provider_response_status,request_json,version,created_at,updated_at
      FROM core_trades_jobs WHERE job_id=? LIMIT 1
    `).bind(jobId).first();
  }
  return Object.freeze({
    async createFromRequest(customerActorId, request) {
      if (!validActor(customerActorId) || !request || typeof request !== 'object' ||
          request.customerActorId !== customerActorId ||
          !/^trades-[A-Za-z0-9._:-]{1,150}$/.test(clean(request.requestId, 160)) ||
          request.kind !== 'TRADES_SERVICE_REQUEST' ||
          !clean(request.service, 600) || !clean(request.location, 240)) {
        return fail('TRADES_JOB_REQUEST_INVALID');
      }
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_JOB_CLOCK_INVALID');
      const jobId = request.requestId;
      const requestJson = JSON.stringify(request);
      const eventId = 'trades-request-prepared:' + jobId;
      try {
        const existing = await getRow(jobId);
        if (existing) {
          const decoded = decodeJob(existing);
          if (!decoded || decoded.customerActorId !== customerActorId ||
              ['service','trade','specialisation','location','urgency'].some((key) =>
                (decoded.request[key] || null) !== (request[key] || null))) {
            return fail('TRADES_JOB_IDENTITY_CONFLICT');
          }
          return { ok: true, outcome: 'TRADES_JOB_REQUEST_ALREADY_RECORDED', job: decoded, replay: true };
        }
        const results = await db.batch([
          db.prepare(`
            INSERT OR IGNORE INTO core_trades_jobs
              (job_id,customer_actor_id,provider_actor_id,status,request_json,version,created_at,updated_at)
            VALUES (?,?,NULL,'REQUESTED',?,1,?,?)
          `).bind(jobId, customerActorId, requestJson, timestamp, timestamp),
          db.prepare(`
            INSERT OR IGNORE INTO core_trades_job_events
              (event_id,job_id,actor_id,actor_role,event_type,from_status,to_status,details_json,recorded_at)
            SELECT ?,?,?,'CUSTOMER','REQUEST_PREPARED',NULL,'REQUESTED',?,?
            WHERE EXISTS (
              SELECT 1 FROM core_trades_jobs
              WHERE job_id=? AND customer_actor_id=? AND request_json=?
            )
          `).bind(eventId, jobId, customerActorId,
            JSON.stringify({ discoveryStatus: request.providerDiscoveryStatus || 'NOT_CHECKED' }),
            timestamp, jobId, customerActorId, requestJson)
        ]);
        if (!Array.isArray(results) || results.length !== 2) return fail('TRADES_JOB_REQUEST_PERSISTENCE_FAILED');
        const saved = await getRow(jobId);
        const decoded = decodeJob(saved);
        if (!decoded || decoded.customerActorId !== customerActorId ||
            JSON.stringify(decoded.request) !== requestJson) return fail('TRADES_JOB_REQUEST_PERSISTENCE_FAILED');
        const event = await db.prepare(`
          SELECT event_id FROM core_trades_job_events WHERE event_id=? AND job_id=? LIMIT 1
        `).bind(eventId, jobId).first();
        if (!event) return fail('TRADES_JOB_EVENT_PERSISTENCE_FAILED', { retrySafe: true });
        return { ok: true, outcome: 'TRADES_JOB_REQUEST_RECORDED', job: decoded };
      } catch (_) { return fail('TRADES_JOB_REQUEST_PERSISTENCE_FAILED'); }
    },
    async getOwned(customerActorId, jobId) {
      if (!validActor(customerActorId) || !clean(jobId, 160)) return fail('TRADES_JOB_OWNER_REQUIRED');
      try {
        const row = await db.prepare(`
          SELECT job_id,customer_actor_id,provider_actor_id,status,provider_response_status,request_json,version,created_at,updated_at
          FROM core_trades_jobs WHERE customer_actor_id=? AND job_id=? LIMIT 1
        `).bind(customerActorId, jobId).first();
        if (!row) return { ok: true, job: null };
        const job = decodeJob(row);
        return job ? { ok: true, job } : fail('TRADES_JOB_RECORD_INVALID');
      } catch (_) { return fail('TRADES_JOB_LOOKUP_FAILED'); }
    },
    async getAccessible(actorId, jobId) {
      if (!validActor(actorId) || !clean(jobId, 160)) return fail('TRADES_JOB_ACTOR_REQUIRED');
      try {
        const row = await db.prepare(`
          SELECT job_id,customer_actor_id,provider_actor_id,status,provider_response_status,
            request_json,version,created_at,updated_at
          FROM core_trades_jobs
          WHERE job_id=? AND (customer_actor_id=? OR provider_actor_id=?) LIMIT 1
        `).bind(jobId, actorId, actorId).first();
        if (!row) return { ok: true, job: null };
        const job = decodeJob(row);
        return job ? { ok: true, job } : fail('TRADES_JOB_RECORD_INVALID');
      } catch (_) { return fail('TRADES_JOB_LOOKUP_FAILED'); }
    },
    async listOwned(customerActorId, { limit = 20 } = {}) {
      if (!validActor(customerActorId) || !Number.isInteger(limit) || limit < 1 || limit > 50) {
        return fail('TRADES_JOB_OWNER_REQUIRED');
      }
      try {
        const result = await db.prepare(`
          SELECT job_id,customer_actor_id,provider_actor_id,status,provider_response_status,request_json,version,created_at,updated_at
          FROM core_trades_jobs WHERE customer_actor_id=?
          ORDER BY updated_at DESC, job_id ASC LIMIT ?
        `).bind(customerActorId, limit).all();
        const rows = Array.isArray(result?.results) ? result.results : [];
        const jobs = rows.map(decodeJob);
        if (jobs.some((job) => !job)) return fail('TRADES_JOB_RECORD_INVALID');
        return { ok: true, jobs };
      } catch (_) { return fail('TRADES_JOB_LIST_UNAVAILABLE'); }
    }
  });
}
