/**
 * Customer selection, provider acceptance and quote approval for durable Trades jobs.
 * Provider eligibility is revalidated at selection. Quotes require provider acceptance.
 * Customer approval is explicit and never creates a booking or sends an external message.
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
const decodeQuote = (row) => {
  if (!row || typeof row.quote_json !== 'string') return null;
  try {
    const quote = JSON.parse(row.quote_json);
    if (!quote || quote.quoteId !== row.quote_id || quote.jobId !== row.job_id ||
        quote.providerActorId !== row.provider_actor_id) return null;
    return { quoteId: row.quote_id, jobId: row.job_id, providerActorId: row.provider_actor_id,
      status: row.status, version: row.version, quote, createdAt: row.created_at, updatedAt: row.updated_at };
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
  async function getQuoteRow(jobId) {
    return db.prepare(`
      SELECT quote_id,job_id,provider_actor_id,status,quote_json,version,created_at,updated_at
      FROM core_trades_job_quotes WHERE job_id=? ORDER BY rowid DESC LIMIT 1
    `).bind(jobId).first();
  }
  function eligible(provider, request, timestamp) {
    if (!provider || provider.verification_status !== 'VERIFIED' ||
        !Number.isFinite(provider.verification_valid_until) || provider.verification_valid_until <= timestamp ||
        provider.public_listing_consent !== 1 || !['AVAILABLE','LIMITED'].includes(provider.availability_status)) return false;
    let specialisations, areas;
    try { specialisations = JSON.parse(provider.specialisations_json); areas = JSON.parse(provider.service_areas_json); }
    catch (_) { return false; }
    const trade = norm(request.trade), specialisation = norm(request.specialisation);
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
        const job = decode(await getJob(jobId));
        if (!job || job.customerActorId !== customerActorId) return fail('TRADES_JOB_NOT_OWNED');
        if (job.version !== expectedVersion) return fail('TRADES_JOB_VERSION_CONFLICT');
        if (!['REQUESTED','PROVIDER_ACCEPTED'].includes(job.status)) return fail('TRADES_JOB_NOT_SELECTABLE');
        if (job.providerResponseStatus === 'AWAITING_RESPONSE' || job.providerResponseStatus === 'ACCEPTED') {
          if (job.providerActorId === providerActorId) return { ok: true, outcome: 'TRADES_PROVIDER_SELECTION_ALREADY_RECORDED', job, replay: true };
          return fail('TRADES_JOB_PROVIDER_RESPONSE_PENDING_OR_ACCEPTED');
        }
        const candidates = Array.isArray(job.request.providerMatches) ? job.request.providerMatches : [];
        const candidate = candidates.find((item) => item.providerId === providerActorId);
        if (!candidate) return fail('TRADES_PROVIDER_NOT_IN_CUSTOMER_DISCOVERY_RESULTS');
        if (!Number.isSafeInteger(candidate.profileVersion)) return fail('TRADES_PROVIDER_DISCOVERY_SNAPSHOT_INVALID');
        const provider = await db.prepare(`
          SELECT actor_id,profile_version,trade,specialisations_json,service_areas_json,availability_status,
            public_listing_consent,verification_status,verification_valid_until
          FROM core_trades_providers WHERE actor_id=? LIMIT 1
        `).bind(providerActorId).first();
        if (!eligible(provider, job.request, timestamp) || provider.profile_version !== candidate.profileVersion) return fail('TRADES_PROVIDER_NO_LONGER_ELIGIBLE');
        const eventId = 'trades-job-provider-selected:' + crypto.randomUUID();
        const results = await db.batch([
          db.prepare(`
            UPDATE core_trades_jobs SET provider_actor_id=?,provider_response_status='AWAITING_RESPONSE',
              version=version+1,updated_at=? WHERE job_id=? AND customer_actor_id=? AND version=?
              AND status IN ('REQUESTED','PROVIDER_ACCEPTED')
              AND provider_response_status IN ('NOT_SENT','DECLINED')
          `).bind(providerActorId, timestamp, jobId, customerActorId, expectedVersion),
          db.prepare(`
            INSERT INTO core_trades_job_lifecycle_events
              (event_id,job_id,actor_id,actor_role,event_type,provider_actor_id,details_json,recorded_at)
            SELECT ?,?,?,'CUSTOMER','PROVIDER_SELECTED',?,?,?
            WHERE EXISTS (SELECT 1 FROM core_trades_jobs WHERE job_id=? AND customer_actor_id=?
              AND provider_actor_id=? AND provider_response_status='AWAITING_RESPONSE' AND updated_at=?)
          `).bind(eventId, jobId, customerActorId, providerActorId,
            JSON.stringify({ providerBusinessName: candidate.businessName || null }), timestamp,
            jobId, customerActorId, providerActorId, timestamp)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 || Number(results?.[1]?.meta?.changes || 0) !== 1) {
          return fail('TRADES_JOB_PROVIDER_SELECTION_CONFLICT');
        }
        const saved = decode(await getJob(jobId));
        return saved ? { ok: true, outcome: 'TRADES_PROVIDER_SELECTED_AWAITING_RESPONSE', job: saved,
          note: 'Customer selection recorded. No WhatsApp message or other contact has been sent.' }
          : fail('TRADES_JOB_PROVIDER_SELECTION_PERSISTENCE_FAILED');
      } catch (_) { return fail('TRADES_JOB_PROVIDER_SELECTION_FAILED'); }
    },
    async listIncoming({ providerActorId, limit = 20 } = {}) {
      if (!validActor(providerActorId) || !Number.isInteger(limit) || limit < 1 || limit > 50) return fail('TRADES_JOB_PROVIDER_INBOX_INPUT_INVALID');
      try {
        const result = await db.prepare(`
          SELECT job_id,customer_actor_id,provider_actor_id,status,provider_response_status,request_json,version,created_at,updated_at
          FROM core_trades_jobs WHERE provider_actor_id=? AND provider_response_status='AWAITING_RESPONSE'
          ORDER BY updated_at ASC,job_id ASC LIMIT ?
        `).bind(providerActorId, limit).all();
        const jobs = (result?.results || []).map(decode);
        return jobs.some((job) => !job) ? fail('TRADES_JOB_PROVIDER_INBOX_INVALID') : { ok: true, jobs };
      } catch (_) { return fail('TRADES_JOB_PROVIDER_INBOX_UNAVAILABLE'); }
    },
    async listAcceptedForProvider({ providerActorId, limit = 20 } = {}) {
      if (!validActor(providerActorId) || !Number.isInteger(limit) || limit < 1 || limit > 50) return fail('TRADES_JOB_PROVIDER_INBOX_INPUT_INVALID');
      try {
        const result = await db.prepare(`
          SELECT job_id,customer_actor_id,provider_actor_id,status,provider_response_status,request_json,version,created_at,updated_at
          FROM core_trades_jobs WHERE provider_actor_id=? AND provider_response_status='ACCEPTED'
            AND status='PROVIDER_ACCEPTED'
            AND NOT EXISTS (SELECT 1 FROM core_trades_job_quotes q WHERE q.job_id=core_trades_jobs.job_id AND q.status IN ('SUBMITTED','ACCEPTED'))
          ORDER BY updated_at DESC,job_id ASC LIMIT ?
        `).bind(providerActorId, limit).all();
        const jobs = (result?.results || []).map(decode);
        return jobs.some((job) => !job) ? fail('TRADES_JOB_PROVIDER_INBOX_INVALID') : { ok: true, jobs };
      } catch (_) { return fail('TRADES_JOB_PROVIDER_INBOX_UNAVAILABLE'); }
    },
    async respondToRequest({ providerActorId, jobId, decision, expectedVersion } = {}) {
      if (!validActor(providerActorId) || !clean(jobId, 160) || !['ACCEPT','DECLINE'].includes(decision) ||
          !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) return fail('TRADES_JOB_PROVIDER_RESPONSE_INVALID');
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_JOB_CLOCK_INVALID');
      try {
        const job = decode(await getJob(jobId));
        if (!job || job.providerActorId !== providerActorId) return fail('TRADES_JOB_PROVIDER_NOT_ASSIGNED');
        if (job.version !== expectedVersion || job.providerResponseStatus !== 'AWAITING_RESPONSE') {
          if (job.version === expectedVersion + 1 && job.providerResponseStatus === (decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED')) {
            return { ok: true, outcome: 'TRADES_JOB_PROVIDER_RESPONSE_ALREADY_RECORDED', job, replay: true };
          }
          return fail('TRADES_JOB_PROVIDER_RESPONSE_STALE');
        }
        if (decision === 'ACCEPT') {
          const candidate = (job.request.providerMatches || []).find((item) => item.providerId === providerActorId);
          const provider = await db.prepare(`
            SELECT actor_id,profile_version,trade,specialisations_json,service_areas_json,availability_status,
              public_listing_consent,verification_status,verification_valid_until
            FROM core_trades_providers WHERE actor_id=? LIMIT 1
          `).bind(providerActorId).first();
          if (!candidate || !Number.isSafeInteger(candidate.profileVersion) ||
              !eligible(provider, job.request, timestamp) || provider.profile_version !== candidate.profileVersion) {
            return fail('TRADES_PROVIDER_NO_LONGER_ELIGIBLE');
          }
        }
        const nextResponse = decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
        const eventId = 'trades-job-provider-response:' + crypto.randomUUID();
        const results = await db.batch([
          db.prepare(`UPDATE core_trades_jobs SET provider_response_status=?,status=?,version=version+1,updated_at=?
            WHERE job_id=? AND provider_actor_id=? AND version=? AND provider_response_status='AWAITING_RESPONSE'`)
            .bind(nextResponse, decision === 'ACCEPT' ? 'PROVIDER_ACCEPTED' : job.status, timestamp, jobId, providerActorId, expectedVersion),
          db.prepare(`INSERT INTO core_trades_job_lifecycle_events
            (event_id,job_id,actor_id,actor_role,event_type,provider_actor_id,details_json,recorded_at)
            SELECT ?,?,?,'PROVIDER',?,?,?,? WHERE EXISTS (SELECT 1 FROM core_trades_jobs
              WHERE job_id=? AND provider_actor_id=? AND version=? AND provider_response_status=?)`)
            .bind(eventId, jobId, providerActorId, decision === 'ACCEPT' ? 'PROVIDER_ACCEPTED' : 'PROVIDER_DECLINED',
              providerActorId, JSON.stringify({ decision }), timestamp, jobId, providerActorId, expectedVersion + 1, nextResponse)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 || Number(results?.[1]?.meta?.changes || 0) !== 1) return fail('TRADES_JOB_PROVIDER_RESPONSE_CONFLICT');
        const saved = decode(await getJob(jobId));
        return saved ? { ok: true, outcome: decision === 'ACCEPT' ? 'TRADES_JOB_PROVIDER_ACCEPTED' : 'TRADES_JOB_PROVIDER_DECLINED',
          job: saved, note: decision === 'ACCEPT' ? 'Provider accepted the enquiry. No quote or booking exists yet.' : 'Provider declined the enquiry.' }
          : fail('TRADES_JOB_PROVIDER_RESPONSE_PERSISTENCE_FAILED');
      } catch (_) { return fail('TRADES_JOB_PROVIDER_RESPONSE_FAILED'); }
    },
    async submitQuote({ providerActorId, jobId, quoteDraft, quoteDetails = {} } = {}) {
      if (!validActor(providerActorId) || !clean(jobId, 160) ||
          typeof quoteDraft !== 'string' || quoteDraft.length < 40 || quoteDraft.length > 12000 ||
          !quoteDetails || typeof quoteDetails !== 'object' || Array.isArray(quoteDetails)) return fail('TRADES_JOB_QUOTE_INVALID');
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_JOB_CLOCK_INVALID');
      try {
        const job = decode(await getJob(jobId));
        if (!job || job.providerActorId !== providerActorId) return fail('TRADES_JOB_PROVIDER_NOT_ASSIGNED');
        const existing = decodeQuote(await getQuoteRow(jobId));
        if (existing?.status === 'SUBMITTED') {
          if (existing.providerActorId === providerActorId && existing.quote.quoteDraft === quoteDraft &&
              job.status === 'QUOTE_SUBMITTED') {
            return { ok: true, outcome: 'TRADES_JOB_QUOTE_ALREADY_SUBMITTED', job, quote: existing, replay: true };
          }
          return fail('TRADES_JOB_QUOTE_ALREADY_EXISTS');
        }
        if (existing?.status === 'ACCEPTED' || job.status === 'QUOTE_ACCEPTED') return fail('TRADES_JOB_QUOTE_ALREADY_ACCEPTED');
        if (job.providerResponseStatus !== 'ACCEPTED' || job.status !== 'PROVIDER_ACCEPTED') return fail('TRADES_JOB_NOT_READY_FOR_QUOTE');
        const candidate = (job.request.providerMatches || []).find((item) => item.providerId === providerActorId);
        const provider = await db.prepare(`
          SELECT actor_id,profile_version,trade,specialisations_json,service_areas_json,availability_status,
            public_listing_consent,verification_status,verification_valid_until
          FROM core_trades_providers WHERE actor_id=? LIMIT 1
        `).bind(providerActorId).first();
        if (!candidate || !Number.isSafeInteger(candidate.profileVersion) ||
            !eligible(provider, job.request, timestamp) || provider.profile_version !== candidate.profileVersion) {
          return fail('TRADES_PROVIDER_NO_LONGER_ELIGIBLE');
        }
        const quoteId = 'trades-quote-' + crypto.randomUUID();
        const quote = { quoteId, jobId, providerActorId, quoteDraft,
          details: quoteDetails, source: 'PROVIDER_PREPARED_RULEBOOK_DRAFT', externalActionsPerformed: false };
        const eventId = 'trades-job-quote-submitted:' + crypto.randomUUID();
        const results = await db.batch([
          db.prepare(`UPDATE core_trades_jobs SET status='QUOTE_SUBMITTED',version=version+1,updated_at=?
            WHERE job_id=? AND provider_actor_id=? AND status='PROVIDER_ACCEPTED'
              AND provider_response_status='ACCEPTED' AND version=?`).bind(timestamp, jobId, providerActorId, job.version),
          db.prepare(`INSERT OR IGNORE INTO core_trades_job_quotes
            (quote_id,job_id,provider_actor_id,status,quote_json,version,created_at,updated_at)
            SELECT ?,?,?, 'SUBMITTED',?,1,?,? WHERE EXISTS
              (SELECT 1 FROM core_trades_jobs WHERE job_id=? AND provider_actor_id=? AND status='QUOTE_SUBMITTED' AND version=?)`)
            .bind(quoteId, jobId, providerActorId, JSON.stringify(quote), timestamp, timestamp, jobId, providerActorId, job.version + 1),
          db.prepare(`INSERT INTO core_trades_job_lifecycle_events
            (event_id,job_id,actor_id,actor_role,event_type,provider_actor_id,details_json,recorded_at)
            SELECT ?,?,?,'PROVIDER','QUOTE_SUBMITTED',?,?,? WHERE EXISTS
              (SELECT 1 FROM core_trades_job_quotes WHERE quote_id=? AND job_id=? AND status='SUBMITTED')`)
            .bind(eventId, jobId, providerActorId, providerActorId,
              JSON.stringify({ quoteId }), timestamp, quoteId, jobId)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
            Number(results?.[1]?.meta?.changes || 0) !== 1 ||
            Number(results?.[2]?.meta?.changes || 0) !== 1) {
          const replay = decodeQuote(await getQuoteRow(jobId));
          return replay && replay.providerActorId === providerActorId && replay.quote.quoteDraft === quoteDraft
            ? { ok: true, outcome: 'TRADES_JOB_QUOTE_ALREADY_SUBMITTED', job: decode(await getJob(jobId)), quote: replay, replay: true }
            : fail('TRADES_JOB_QUOTE_SUBMISSION_CONFLICT');
        }
        const savedJob = decode(await getJob(jobId)), savedQuote = decodeQuote(await getQuoteRow(jobId));
        return savedJob && savedQuote ? { ok: true, outcome: 'TRADES_JOB_QUOTE_SUBMITTED',
          job: savedJob, quote: savedQuote,
          note: 'Quote is saved for the customer to review. No WhatsApp message has been sent and no booking has been made.' }
          : fail('TRADES_JOB_QUOTE_PERSISTENCE_FAILED');
      } catch (_) { return fail('TRADES_JOB_QUOTE_SUBMISSION_FAILED'); }
    },
    async getQuote({ actorId, jobId } = {}) {
      if (!validActor(actorId) || !clean(jobId, 160)) return fail('TRADES_JOB_QUOTE_LOOKUP_INVALID');
      try {
        const job = decode(await getJob(jobId));
        if (!job || (job.customerActorId !== actorId && job.providerActorId !== actorId)) return fail('TRADES_JOB_NOT_OWNED');
        const quote = decodeQuote(await getQuoteRow(jobId));
        return { ok: true, quote };
      } catch (_) { return fail('TRADES_JOB_QUOTE_LOOKUP_FAILED'); }
    },
    async respondToQuote({ customerActorId, jobId, quoteId, decision, expectedVersion } = {}) {
      if (!validActor(customerActorId) || !clean(jobId, 160) || !clean(quoteId, 180) ||
          !['ACCEPT','DECLINE'].includes(decision) || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
        return fail('TRADES_JOB_QUOTE_RESPONSE_INVALID');
      }
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_JOB_CLOCK_INVALID');
      try {
        const job = decode(await getJob(jobId));
        if (!job || job.customerActorId !== customerActorId) return fail('TRADES_JOB_NOT_OWNED');
        const quote = decodeQuote(await getQuoteRow(jobId));
        if (!quote || quote.quoteId !== quoteId) return fail('TRADES_JOB_QUOTE_NOT_FOUND');
        const nextQuoteStatus = decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
        if (quote.status === nextQuoteStatus &&
            ((decision === 'ACCEPT' && job.status === 'QUOTE_ACCEPTED') ||
             (decision === 'DECLINE' && job.status === 'PROVIDER_ACCEPTED'))) {
          return { ok: true, outcome: 'TRADES_JOB_QUOTE_RESPONSE_ALREADY_RECORDED', job, quote, replay: true };
        }
        if (job.version !== expectedVersion || job.status !== 'QUOTE_SUBMITTED' || quote.status !== 'SUBMITTED') {
          return fail('TRADES_JOB_QUOTE_RESPONSE_STALE');
        }
        const nextJobStatus = decision === 'ACCEPT' ? 'QUOTE_ACCEPTED' : 'PROVIDER_ACCEPTED';
        const eventId = 'trades-job-quote-response:' + crypto.randomUUID();
        const results = await db.batch([
          db.prepare(`UPDATE core_trades_jobs SET status=?,version=version+1,updated_at=?
            WHERE job_id=? AND customer_actor_id=? AND status='QUOTE_SUBMITTED' AND version=?`)
            .bind(nextJobStatus, timestamp, jobId, customerActorId, expectedVersion),
          db.prepare(`UPDATE core_trades_job_quotes SET status=?,version=version+1,updated_at=?
            WHERE job_id=? AND quote_id=? AND status='SUBMITTED' AND version=?`)
            .bind(nextQuoteStatus, timestamp, jobId, quoteId, quote.version),
          db.prepare(`INSERT INTO core_trades_job_lifecycle_events
            (event_id,job_id,actor_id,actor_role,event_type,provider_actor_id,details_json,recorded_at)
            SELECT ?,?,?,'CUSTOMER',?,?,?,? WHERE EXISTS
              (SELECT 1 FROM core_trades_job_quotes WHERE job_id=? AND quote_id=? AND status=?)`)
            .bind(eventId, jobId, customerActorId,
              decision === 'ACCEPT' ? 'QUOTE_ACCEPTED' : 'QUOTE_DECLINED',
              job.providerActorId, JSON.stringify({ quoteId, decision }), timestamp,
              jobId, quoteId, nextQuoteStatus)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
            Number(results?.[1]?.meta?.changes || 0) !== 1 ||
            Number(results?.[2]?.meta?.changes || 0) !== 1) return fail('TRADES_JOB_QUOTE_RESPONSE_CONFLICT');
        const savedJob = decode(await getJob(jobId)), savedQuote = decodeQuote(await getQuoteRow(jobId));
        return savedJob && savedQuote ? { ok: true,
          outcome: decision === 'ACCEPT' ? 'TRADES_JOB_QUOTE_ACCEPTED' : 'TRADES_JOB_QUOTE_DECLINED',
          job: savedJob, quote: savedQuote,
          note: decision === 'ACCEPT'
            ? 'Customer accepted the quote. This is not a booking; scheduling and booking remain separate.'
            : 'Customer declined the quote. No booking has been made.' }
          : fail('TRADES_JOB_QUOTE_RESPONSE_PERSISTENCE_FAILED');
      } catch (_) { return fail('TRADES_JOB_QUOTE_RESPONSE_FAILED'); }
    }
  });
}
