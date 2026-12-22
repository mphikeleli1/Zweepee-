import { locationComponents } from '../location/localityMatching.js';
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
const decodeVariation = (row) => {
  if (!row || typeof row.variation_json !== 'string') return null;
  try { const v=JSON.parse(row.variation_json); if(!v||v.variationId!==row.variation_id||v.jobId!==row.job_id||v.providerActorId!==row.provider_actor_id)return null; return {variationId:row.variation_id,jobId:row.job_id,providerActorId:row.provider_actor_id,status:row.status,version:row.version,variation:v,createdAt:row.created_at,updatedAt:row.updated_at}; } catch(_){return null;}
};
const decodeAppointment = (row) => {
  if (!row || typeof row.appointment_id !== 'string') return null;
  return { appointmentId: row.appointment_id, jobId: row.job_id,
    providerActorId: row.provider_actor_id, status: row.cancelled_at ? 'CANCELLED' : row.status,
    startsAt: row.starts_at, endsAt: row.ends_at, startsAtMs: row.starts_at_ms,
    endsAtMs: row.ends_at_ms, location: row.location, version: row.version,
    cancelledAt: row.cancelled_at || null, cancelledBy: row.cancelled_by || null,
    cancellationReason: row.cancellation_reason || null,
    createdAt: row.created_at, updatedAt: row.updated_at };
};
const normalizeSAInstant = (value) => {
  const raw = clean(value, 64).replace(' ', 'T');
  const local = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(raw);
  const zoned = /(?:Z|[+-]\d{2}:\d{2})$/i.test(raw);
  if (!local && !zoned) return null;
  const input = local ? raw + '+02:00' : raw;
  const milliseconds = Date.parse(input);
  return Number.isFinite(milliseconds)
    ? { iso: new Date(milliseconds + 2 * 60 * 60 * 1000).toISOString().replace('Z', '+02:00'), milliseconds } : null;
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
  async function getAppointmentRow(jobId) {
    return db.prepare(`
      SELECT appointment_id,job_id,provider_actor_id,status,starts_at,ends_at,
        starts_at_ms,ends_at_ms,location,version,cancelled_at,cancelled_by,cancellation_reason,created_at,updated_at
      FROM core_trades_job_appointments WHERE job_id=? ORDER BY rowid DESC LIMIT 1
    `).bind(jobId).first();
  }
  function eligible(provider, request, timestamp) {
    if (!provider || provider.verification_status !== 'VERIFIED' ||
        !Number.isFinite(provider.verification_valid_until) || provider.verification_valid_until <= timestamp ||
        provider.public_listing_consent !== 1 || !['AVAILABLE','LIMITED'].includes(provider.availability_status)) return false;
    let specialisations, areas, verifiedScopes;
    try {
      specialisations = JSON.parse(provider.specialisations_json);
      areas = JSON.parse(provider.service_areas_json);
      verifiedScopes = JSON.parse(provider.verification_scopes_json || '[]');
    } catch (_) { return false; }
    if (!Array.isArray(verifiedScopes) || !verifiedScopes.length) return false;
    const trade = norm(request.trade), specialisation = norm(request.specialisation);
    const tradeMatch = trade && norm(provider.trade) === trade;
    const specialisationMatch = specialisation && Array.isArray(specialisations) &&
      specialisations.some((item) => norm(item) === specialisation);
    const verifiedTradeMatch = trade && verifiedScopes.some((item) => norm(item) === trade);
    const verifiedSpecialisationMatch = specialisation && verifiedScopes.some((item) => norm(item) === specialisation);
    const scopeMatch = trade && specialisation
      ? Boolean(tradeMatch && specialisationMatch && verifiedTradeMatch && verifiedSpecialisationMatch)
      : trade ? Boolean(tradeMatch && verifiedTradeMatch)
        : Boolean(specialisationMatch && verifiedSpecialisationMatch);
    const requestedAreas = locationComponents(request.location);
    const declaredAreas = Array.isArray(areas)
      ? areas.flatMap((area) => locationComponents(area))
      : [];
    const locationMatch = declaredAreas.some((area) => requestedAreas.includes(area));
    return Boolean(scopeMatch && locationMatch);
  }
  async function currentProviderEligibleForJob(job, timestamp) {
    if (!job?.providerActorId || !job?.request || !Number.isSafeInteger(timestamp)) return false;
    const candidate = Array.isArray(job.request.providerMatches)
      ? job.request.providerMatches.find((item) => item.providerId === job.providerActorId) : null;
    if (!candidate || !Number.isSafeInteger(candidate.profileVersion)) return false;
    const provider = await db.prepare(`
      SELECT actor_id,profile_version,trade,specialisations_json,verification_scopes_json,
        verification_status,verification_valid_until,availability_status
      FROM core_trades_providers WHERE actor_id=? LIMIT 1
    `).bind(job.providerActorId).first();
    if (!provider || provider.profile_version !== candidate.profileVersion ||
        provider.verification_status !== 'VERIFIED' ||
        !Number.isFinite(provider.verification_valid_until) || provider.verification_valid_until <= timestamp ||
        !['AVAILABLE','LIMITED'].includes(provider.availability_status)) return false;
    let scopes, specialisations;
    try {
      scopes = JSON.parse(provider.verification_scopes_json || '[]');
      specialisations = JSON.parse(provider.specialisations_json);
    } catch (_) { return false; }
    if (!Array.isArray(scopes) || !Array.isArray(specialisations) || !scopes.length) return false;
    const trade = norm(job.request.trade), specialisation = norm(job.request.specialisation);
    const tradeMatch = trade && norm(provider.trade) === trade &&
      scopes.some((scope) => norm(scope) === trade);
    const specialisationMatch = specialisation &&
      specialisations.some((scope) => norm(scope) === specialisation) &&
      scopes.some((scope) => norm(scope) === specialisation);
    return trade && specialisation
      ? Boolean(tradeMatch && specialisationMatch)
      : Boolean(tradeMatch || specialisationMatch);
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
          SELECT actor_id,profile_version,trade,specialisations_json,service_areas_json,verification_scopes_json,availability_status,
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
            AND (
              (status='PROVIDER_ACCEPTED' AND NOT EXISTS (
                SELECT 1 FROM core_trades_job_quotes q WHERE q.job_id=core_trades_jobs.job_id AND q.status IN ('SUBMITTED','ACCEPTED')
              ))
              OR
              (status='QUOTE_ACCEPTED' AND NOT EXISTS (
                SELECT 1 FROM core_trades_job_appointments a WHERE a.job_id=core_trades_jobs.job_id AND a.status IN ('PROPOSED','CONFIRMED')
              ))
              OR status IN ('BOOKED','IN_PROGRESS','COMPLETION_SUBMITTED')
            )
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
            SELECT actor_id,profile_version,trade,specialisations_json,service_areas_json,verification_scopes_json,availability_status,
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
          SELECT actor_id,profile_version,trade,specialisations_json,service_areas_json,verification_scopes_json,availability_status,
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
        if (decision === 'ACCEPT' && !(await currentProviderEligibleForJob(job, timestamp))) {
          return fail('TRADES_PROVIDER_VERIFICATION_OR_SCOPE_CHANGED_BEFORE_QUOTE_ACCEPTANCE');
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
    },
    async proposeAppointment({ providerActorId, jobId, startsAt, endsAt, location = null } = {}) {
      if (!validActor(providerActorId) || !clean(jobId, 160)) return fail('TRADES_APPOINTMENT_INPUT_INVALID');
      const start = normalizeSAInstant(startsAt), end = normalizeSAInstant(endsAt);
      const timestamp = now();
      if (!start || !end || !Number.isSafeInteger(timestamp) || timestamp < 0 ||
          start.milliseconds <= timestamp || end.milliseconds <= start.milliseconds ||
          end.milliseconds - start.milliseconds < 15 * 60000 ||
          end.milliseconds - start.milliseconds > 12 * 60 * 60000) return fail('TRADES_APPOINTMENT_TIME_INVALID');
      try {
        const job = decode(await getJob(jobId));
        if (!job || job.providerActorId !== providerActorId) return fail('TRADES_JOB_PROVIDER_NOT_ASSIGNED');
        if (job.status !== 'QUOTE_ACCEPTED' || job.providerResponseStatus !== 'ACCEPTED') return fail('TRADES_JOB_QUOTE_NOT_ACCEPTED');
        const quote = decodeQuote(await getQuoteRow(jobId));
        if (!quote || quote.status !== 'ACCEPTED') return fail('TRADES_JOB_QUOTE_NOT_ACCEPTED');
        const candidate = (job.request.providerMatches || []).find((item) => item.providerId === providerActorId);
        const provider = await db.prepare(`
          SELECT actor_id,profile_version,trade,specialisations_json,service_areas_json,verification_scopes_json,availability_status,
            public_listing_consent,verification_status,verification_valid_until
          FROM core_trades_providers WHERE actor_id=? LIMIT 1
        `).bind(providerActorId).first();
        if (!candidate || !Number.isSafeInteger(candidate.profileVersion) ||
            !eligible(provider, job.request, timestamp) || provider.profile_version !== candidate.profileVersion) {
          return fail('TRADES_PROVIDER_NO_LONGER_ELIGIBLE');
        }
        const pending = decodeAppointment(await getAppointmentRow(jobId));
        if (pending?.status === 'PROPOSED') return fail('TRADES_APPOINTMENT_PROPOSAL_ALREADY_PENDING');
        const appointmentLocation = clean(location, 240) || clean(job.request.location, 240);
        if (!appointmentLocation) return fail('TRADES_APPOINTMENT_LOCATION_REQUIRED');
        const conflict = await db.prepare(`
          SELECT appointment_id FROM core_trades_job_appointments
          WHERE provider_actor_id=? AND status IN ('PROPOSED','CONFIRMED')
            AND cancelled_at IS NULL AND starts_at_ms < ? AND ends_at_ms > ? LIMIT 1
        `).bind(providerActorId, end.milliseconds, start.milliseconds).first();
        if (conflict) return fail('TRADES_PROVIDER_APPOINTMENT_TIME_CONFLICT');
        const appointmentId = 'trades-appointment-' + crypto.randomUUID();
        const eventId = 'trades-appointment-proposed:' + crypto.randomUUID();
        const appointment = { appointmentId, jobId, providerActorId,
          startsAt: start.iso, endsAt: end.iso, location: appointmentLocation };
        const results = await db.batch([
          db.prepare(`UPDATE core_trades_jobs SET version=version+1,updated_at=?
            WHERE job_id=? AND provider_actor_id=? AND status='QUOTE_ACCEPTED' AND version=?`)
            .bind(timestamp, jobId, providerActorId, job.version),
          db.prepare(`INSERT INTO core_trades_job_appointments
            (appointment_id,job_id,provider_actor_id,status,starts_at,ends_at,starts_at_ms,ends_at_ms,location,version,created_at,updated_at)
            SELECT ?,?,?,'PROPOSED',?,?,?,?,?,1,?,? WHERE EXISTS
              (SELECT 1 FROM core_trades_jobs WHERE job_id=? AND provider_actor_id=? AND status='QUOTE_ACCEPTED' AND version=?)`)
            .bind(appointmentId, jobId, providerActorId, start.iso, end.iso,
              start.milliseconds, end.milliseconds, appointmentLocation, timestamp, timestamp,
              jobId, providerActorId, job.version + 1),
          db.prepare(`INSERT INTO core_trades_job_appointment_events
            (event_id,appointment_id,job_id,actor_id,actor_role,event_type,details_json,recorded_at)
            SELECT ?,?,?,?,'PROVIDER','APPOINTMENT_PROPOSED',?,? WHERE EXISTS
              (SELECT 1 FROM core_trades_job_appointments WHERE appointment_id=? AND status='PROPOSED')`)
            .bind(eventId, appointmentId, jobId, providerActorId, JSON.stringify(appointment),
              timestamp, appointmentId)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
            Number(results?.[1]?.meta?.changes || 0) !== 1 ||
            Number(results?.[2]?.meta?.changes || 0) !== 1) return fail('TRADES_APPOINTMENT_PROPOSAL_CONFLICT');
        const saved = decodeAppointment(await getAppointmentRow(jobId));
        const savedJob = decode(await getJob(jobId));
        return saved && savedJob ? { ok: true, outcome: 'TRADES_APPOINTMENT_PROPOSED',
          job: savedJob, appointment: saved,
          note: 'Appointment proposal saved for customer confirmation. No calendar event or external message was created.' }
          : fail('TRADES_APPOINTMENT_PERSISTENCE_FAILED');
      } catch (_) { return fail('TRADES_APPOINTMENT_PROPOSAL_FAILED'); }
    },
    async getWorkHistory({ actorId, jobId, limit = 40 } = {}) {
      if (!validActor(actorId) || !clean(jobId, 160) || !Number.isInteger(limit) || limit < 1 || limit > 100) {
        return fail('TRADES_JOB_WORK_HISTORY_INPUT_INVALID');
      }
      try {
        const job = decode(await getJob(jobId));
        if (!job || (job.customerActorId !== actorId && job.providerActorId !== actorId)) return fail('TRADES_JOB_NOT_OWNED');
        const result = await db.prepare(`
          SELECT event_id,actor_id,actor_role,event_type,details_json,recorded_at
          FROM core_trades_job_work_events WHERE job_id=? ORDER BY recorded_at DESC,event_id DESC LIMIT ?
        `).bind(jobId, limit).all();
        const events = (result?.results || []).map((row) => {
          try { return { eventId: row.event_id, actorId: row.actor_id, actorRole: row.actor_role,
            eventType: row.event_type, details: JSON.parse(row.details_json), recordedAt: row.recorded_at }; }
          catch (_) { return null; }
        }).reverse();
        return events.some((item) => !item) ? fail('TRADES_JOB_WORK_HISTORY_INVALID') : { ok: true, job, events };
      } catch (_) { return fail('TRADES_JOB_WORK_HISTORY_UNAVAILABLE'); }
    },
    async recordWorkProgress({ providerActorId, jobId, note, eventId, expectedVersion } = {}) {
      const progressNote = clean(note, 2000), id = clean(eventId, 180);
      if (!validActor(providerActorId) || !clean(jobId, 160) || progressNote.length < 3 ||
          !id || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) return fail('TRADES_JOB_PROGRESS_INPUT_INVALID');
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_JOB_CLOCK_INVALID');
      const details = { note: progressNote };
      const detailsJson = JSON.stringify(details);
      try {
        const existing = await db.prepare(`SELECT job_id,actor_id,event_type,details_json FROM core_trades_job_work_events WHERE event_id=? LIMIT 1`).bind(id).first();
        if (existing) {
          if (existing.job_id !== jobId || existing.actor_id !== providerActorId ||
              !['WORK_STARTED','PROGRESS_RECORDED'].includes(existing.event_type) ||
              existing.details_json !== detailsJson) return fail('TRADES_JOB_PROGRESS_IDEMPOTENCY_CONFLICT');
          return { ok: true, outcome: 'TRADES_JOB_PROGRESS_ALREADY_RECORDED', job: decode(await getJob(jobId)), replay: true };
        }
        const job = decode(await getJob(jobId));
        if (!job || job.providerActorId !== providerActorId) return fail('TRADES_JOB_PROVIDER_NOT_ASSIGNED');
        if (job.version !== expectedVersion || !['BOOKED','IN_PROGRESS'].includes(job.status)) return fail('TRADES_JOB_NOT_OPEN_FOR_PROGRESS');
        const nextStatus = 'IN_PROGRESS';
        const eventType = job.status === 'BOOKED' ? 'WORK_STARTED' : 'PROGRESS_RECORDED';
        const results = await db.batch([
          db.prepare(`UPDATE core_trades_jobs SET status=?,version=version+1,updated_at=?
            WHERE job_id=? AND provider_actor_id=? AND status=? AND version=?`)
            .bind(nextStatus, timestamp, jobId, providerActorId, job.status, expectedVersion),
          db.prepare(`INSERT INTO core_trades_job_work_events
            (event_id,job_id,actor_id,actor_role,event_type,details_json,recorded_at)
            SELECT ?,?,?,'PROVIDER',?,?,? WHERE EXISTS
              (SELECT 1 FROM core_trades_jobs WHERE job_id=? AND provider_actor_id=? AND status=? AND version=?)`)
            .bind(id, jobId, providerActorId, eventType, detailsJson, timestamp,
              jobId, providerActorId, nextStatus, expectedVersion + 1)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
            Number(results?.[1]?.meta?.changes || 0) !== 1) return fail('TRADES_JOB_PROGRESS_CONFLICT');
        return { ok: true, outcome: eventType === 'WORK_STARTED' ? 'TRADES_JOB_WORK_STARTED' : 'TRADES_JOB_PROGRESS_RECORDED',
          job: decode(await getJob(jobId)), event: { eventId: id, eventType, details, recordedAt: timestamp } };
      } catch (_) { return fail('TRADES_JOB_PROGRESS_FAILED'); }
    },
    async attachWorkEvidence({ providerActorId, jobId, description, reference = null, eventId, expectedVersion } = {}) {
      const evidenceDescription = clean(description, 1000), evidenceReference = clean(reference, 500) || null;
      const id = clean(eventId, 180);
      if (!validActor(providerActorId) || !clean(jobId, 160) || evidenceDescription.length < 3 ||
          !id || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) return fail('TRADES_JOB_EVIDENCE_INPUT_INVALID');
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_JOB_CLOCK_INVALID');
      const details = { description: evidenceDescription, reference: evidenceReference,
        referenceStatus: evidenceReference ? 'USER_SUPPLIED_REFERENCE_NOT_FETCHED' : 'DESCRIPTION_ONLY' };
      const detailsJson = JSON.stringify(details);
      try {
        const existing = await db.prepare(`SELECT job_id,actor_id,event_type,details_json FROM core_trades_job_work_events WHERE event_id=? LIMIT 1`).bind(id).first();
        if (existing) {
          if (existing.job_id !== jobId || existing.actor_id !== providerActorId ||
              existing.event_type !== 'EVIDENCE_ATTACHED' || existing.details_json !== detailsJson) return fail('TRADES_JOB_EVIDENCE_IDEMPOTENCY_CONFLICT');
          return { ok: true, outcome: 'TRADES_JOB_EVIDENCE_ALREADY_RECORDED', job: decode(await getJob(jobId)), replay: true };
        }
        const job = decode(await getJob(jobId));
        if (!job || job.providerActorId !== providerActorId) return fail('TRADES_JOB_PROVIDER_NOT_ASSIGNED');
        if (job.version !== expectedVersion || job.status !== 'IN_PROGRESS') return fail('TRADES_JOB_NOT_IN_PROGRESS');
        const results = await db.batch([
          db.prepare(`UPDATE core_trades_jobs SET version=version+1,updated_at=?
            WHERE job_id=? AND provider_actor_id=? AND status='IN_PROGRESS' AND version=?`)
            .bind(timestamp, jobId, providerActorId, expectedVersion),
          db.prepare(`INSERT INTO core_trades_job_work_events
            (event_id,job_id,actor_id,actor_role,event_type,details_json,recorded_at)
            SELECT ?,?,?,'PROVIDER','EVIDENCE_ATTACHED',?,? WHERE EXISTS
              (SELECT 1 FROM core_trades_jobs WHERE job_id=? AND provider_actor_id=? AND status='IN_PROGRESS' AND version=?)`)
            .bind(id, jobId, providerActorId, detailsJson, timestamp, jobId, providerActorId, expectedVersion + 1)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
            Number(results?.[1]?.meta?.changes || 0) !== 1) return fail('TRADES_JOB_EVIDENCE_CONFLICT');
        return { ok: true, outcome: 'TRADES_JOB_EVIDENCE_RECORDED',
          job: decode(await getJob(jobId)), event: { eventId: id, eventType: 'EVIDENCE_ATTACHED', details, recordedAt: timestamp } };
      } catch (_) { return fail('TRADES_JOB_EVIDENCE_FAILED'); }
    },
    async submitWorkCompletion({ providerActorId, jobId, summary, eventId, expectedVersion } = {}) {
      const completionSummary = clean(summary, 3000), id = clean(eventId, 180);
      if (!validActor(providerActorId) || !clean(jobId, 160) || completionSummary.length < 10 ||
          !id || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) return fail('TRADES_JOB_COMPLETION_INPUT_INVALID');
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_JOB_CLOCK_INVALID');
      try {
        const existing = await db.prepare(`SELECT job_id,actor_id,event_type,details_json FROM core_trades_job_work_events WHERE event_id=? LIMIT 1`).bind(id).first();
        if (existing) {
          let priorCompletion;
          try { priorCompletion = JSON.parse(existing.details_json); } catch (_) { priorCompletion = null; }
          if (existing.job_id !== jobId || existing.actor_id !== providerActorId ||
              existing.event_type !== 'COMPLETION_SUBMITTED' || priorCompletion?.summary !== completionSummary) {
            return fail('TRADES_JOB_COMPLETION_IDEMPOTENCY_CONFLICT');
          }
          return { ok: true, outcome: 'TRADES_JOB_COMPLETION_ALREADY_SUBMITTED',
            job: decode(await getJob(jobId)), completion: priorCompletion, replay: true };
        }
        const job = decode(await getJob(jobId));
        if (!job || job.providerActorId !== providerActorId) return fail('TRADES_JOB_PROVIDER_NOT_ASSIGNED');
        if (job.version !== expectedVersion || job.status !== 'IN_PROGRESS') return fail('TRADES_JOB_NOT_IN_PROGRESS');
        const evidence = await db.prepare(`SELECT event_id FROM core_trades_job_work_events
          WHERE job_id=? AND actor_role='PROVIDER' AND event_type='EVIDENCE_ATTACHED' LIMIT 1`).bind(jobId).first();
        if (!evidence) return fail('TRADES_JOB_COMPLETION_EVIDENCE_REQUIRED');
        const completionId = 'trades-completion-' + crypto.randomUUID();
        const details = { completionId, summary: completionSummary, evidenceEventId: evidence.event_id };
        const detailsJson = JSON.stringify(details);
        const results = await db.batch([
          db.prepare(`UPDATE core_trades_jobs SET status='COMPLETION_SUBMITTED',version=version+1,updated_at=?
            WHERE job_id=? AND provider_actor_id=? AND status='IN_PROGRESS' AND version=?`)
            .bind(timestamp, jobId, providerActorId, expectedVersion),
          db.prepare(`INSERT INTO core_trades_job_work_events
            (event_id,job_id,actor_id,actor_role,event_type,details_json,recorded_at)
            SELECT ?,?,?,'PROVIDER','COMPLETION_SUBMITTED',?,? WHERE EXISTS
              (SELECT 1 FROM core_trades_jobs WHERE job_id=? AND provider_actor_id=? AND status='COMPLETION_SUBMITTED' AND version=?)`)
            .bind(id, jobId, providerActorId, detailsJson, timestamp, jobId, providerActorId, expectedVersion + 1)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
            Number(results?.[1]?.meta?.changes || 0) !== 1) return fail('TRADES_JOB_COMPLETION_SUBMISSION_CONFLICT');
        return { ok: true, outcome: 'TRADES_JOB_COMPLETION_SUBMITTED',
          job: decode(await getJob(jobId)), completion: details, recordedAt: timestamp };
      } catch (_) { return fail('TRADES_JOB_COMPLETION_SUBMISSION_FAILED'); }
    },
    async reviewWorkCompletion({ customerActorId, jobId, completionId, decision, note = null, eventId, expectedVersion } = {}) {
      if (!validActor(customerActorId) || !clean(jobId, 160) || !clean(completionId, 180) ||
          !['ACCEPT','REQUEST_CHANGES','DISPUTE'].includes(decision) || !clean(eventId, 180) ||
          !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) return fail('TRADES_JOB_COMPLETION_REVIEW_INPUT_INVALID');
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_JOB_CLOCK_INVALID');
      try {
        const existing = await db.prepare(`SELECT job_id,actor_id,event_type,details_json FROM core_trades_job_work_events WHERE event_id=? LIMIT 1`).bind(eventId).first();
        if (existing) {
          const expectedType = decision === 'ACCEPT' ? 'COMPLETION_ACCEPTED'
            : decision === 'DISPUTE' ? 'JOB_DISPUTED' : 'COMPLETION_CHANGES_REQUESTED';
          let priorReview;
          try { priorReview = JSON.parse(existing.details_json); } catch (_) { priorReview = null; }
          if (existing.job_id !== jobId || existing.actor_id !== customerActorId ||
              existing.event_type !== expectedType || priorReview?.completionId !== completionId ||
              priorReview?.decision !== decision) return fail('TRADES_JOB_COMPLETION_REVIEW_IDEMPOTENCY_CONFLICT');
          return { ok: true, outcome: 'TRADES_JOB_COMPLETION_REVIEW_ALREADY_RECORDED',
            job: decode(await getJob(jobId)), review: priorReview, replay: true };
        }
        const job = decode(await getJob(jobId));
        if (!job || job.customerActorId !== customerActorId) return fail('TRADES_JOB_NOT_OWNED');
        if (job.version !== expectedVersion || job.status !== 'COMPLETION_SUBMITTED') return fail('TRADES_JOB_COMPLETION_NOT_AWAITING_CUSTOMER');
        const latest = await db.prepare(`SELECT details_json FROM core_trades_job_work_events
          WHERE job_id=? AND event_type='COMPLETION_SUBMITTED' ORDER BY recorded_at DESC LIMIT 1`).bind(jobId).first();
        let completion;
        try { completion = JSON.parse(latest?.details_json || 'null'); } catch (_) { completion = null; }
        if (!completion || completion.completionId !== completionId) return fail('TRADES_JOB_COMPLETION_REFERENCE_STALE');
        const nextStatus = decision === 'ACCEPT' ? 'COMPLETED' : decision === 'DISPUTE' ? 'DISPUTED' : 'IN_PROGRESS';
        const eventType = decision === 'ACCEPT' ? 'COMPLETION_ACCEPTED'
          : decision === 'DISPUTE' ? 'JOB_DISPUTED' : 'COMPLETION_CHANGES_REQUESTED';
        const details = { completionId, decision, note: clean(note, 1500) || null };
        const results = await db.batch([
          db.prepare(`UPDATE core_trades_jobs SET status=?,version=version+1,updated_at=?
            WHERE job_id=? AND customer_actor_id=? AND status='COMPLETION_SUBMITTED' AND version=?`)
            .bind(nextStatus, timestamp, jobId, customerActorId, expectedVersion),
          db.prepare(`INSERT INTO core_trades_job_work_events
            (event_id,job_id,actor_id,actor_role,event_type,details_json,recorded_at)
            SELECT ?,?,?,'CUSTOMER',?,?,? WHERE EXISTS
              (SELECT 1 FROM core_trades_jobs WHERE job_id=? AND customer_actor_id=? AND status=? AND version=?)`)
            .bind(eventId, jobId, customerActorId, eventType, JSON.stringify(details), timestamp,
              jobId, customerActorId, nextStatus, expectedVersion + 1)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
            Number(results?.[1]?.meta?.changes || 0) !== 1) return fail('TRADES_JOB_COMPLETION_REVIEW_CONFLICT');
        return { ok: true, outcome: eventType, job: decode(await getJob(jobId)), review: details };
      } catch (_) { return fail('TRADES_JOB_COMPLETION_REVIEW_FAILED'); }
    },
    async proposeVariation({providerActorId,jobId,scopeChange,reason,priceDeltaCents=null,timeImpactDays=null,eventId,expectedVersion}={}) {
      const scope=clean(scopeChange,3000),why=clean(reason,1500),id=clean(eventId,180);
      if(!validActor(providerActorId)||!clean(jobId,160)||scope.length<8||why.length<3||!id||!Number.isSafeInteger(expectedVersion)||expectedVersion<1||
        (priceDeltaCents!==null&&(!Number.isSafeInteger(priceDeltaCents)||Math.abs(priceDeltaCents)>100000000000))||
        (timeImpactDays!==null&&(!Number.isSafeInteger(timeImpactDays)||Math.abs(timeImpactDays)>3650)))return fail('TRADES_JOB_VARIATION_INPUT_INVALID');
      const timestamp=now();if(!Number.isSafeInteger(timestamp)||timestamp<0)return fail('TRADES_JOB_CLOCK_INVALID');
      try{
        const job=decode(await getJob(jobId));if(!job||job.providerActorId!==providerActorId)return fail('TRADES_JOB_PROVIDER_NOT_ASSIGNED');
        if(job.version!==expectedVersion||!['QUOTE_ACCEPTED','BOOKED','IN_PROGRESS'].includes(job.status))return fail('TRADES_JOB_NOT_OPEN_FOR_VARIATION');
        const quote=decodeQuote(await getQuoteRow(jobId));if(!quote||quote.status!=='ACCEPTED')return fail('TRADES_JOB_ACCEPTED_QUOTE_REQUIRED');
        const prior=await db.prepare(`SELECT variation_id,job_id,actor_id,event_type,details_json FROM core_trades_job_variation_events WHERE event_id=? LIMIT 1`).bind(id).first();
        if(prior){let d;try{d=JSON.parse(prior.details_json);}catch(_){d=null;}
          if(prior.job_id!==jobId||prior.actor_id!==providerActorId||prior.event_type!=='VARIATION_SUBMITTED'||d?.scopeChange!==scope||d?.reason!==why||d?.priceDeltaCents!==priceDeltaCents||d?.timeImpactDays!==timeImpactDays)return fail('TRADES_JOB_VARIATION_IDEMPOTENCY_CONFLICT');
          const saved=decodeVariation(await db.prepare(`SELECT variation_id,job_id,provider_actor_id,status,variation_json,version,created_at,updated_at FROM core_trades_job_variations WHERE variation_id=? LIMIT 1`).bind(prior.variation_id).first());
          return saved?{ok:true,outcome:'TRADES_JOB_VARIATION_ALREADY_SUBMITTED',job:decode(await getJob(jobId)),variation:saved,replay:true}:fail('TRADES_JOB_VARIATION_REPLAY_MISSING');}
        const pending=await db.prepare(`SELECT variation_id FROM core_trades_job_variations WHERE job_id=? AND status='SUBMITTED' LIMIT 1`).bind(jobId).first();
        if(pending)return fail('TRADES_JOB_VARIATION_ALREADY_PENDING');
        const variationId='trades-variation-'+crypto.randomUUID();
        const variation={variationId,jobId,providerActorId,scopeChange:scope,reason:why,currency:'ZAR',priceDeltaCents,timeImpactDays,baselineQuoteId:quote.quoteId,source:'PROVIDER_PREPARED_CHANGE_ORDER',externalActionsPerformed:false};
        const details=JSON.stringify({variationId,baselineQuoteId:quote.quoteId,scopeChange:scope,reason:why,priceDeltaCents,timeImpactDays});
        const results=await db.batch([
          db.prepare(`UPDATE core_trades_jobs SET version=version+1,updated_at=? WHERE job_id=? AND provider_actor_id=? AND status IN ('QUOTE_ACCEPTED','BOOKED','IN_PROGRESS') AND version=?`).bind(timestamp,jobId,providerActorId,expectedVersion),
          db.prepare(`INSERT INTO core_trades_job_variations (variation_id,job_id,provider_actor_id,status,variation_json,version,created_at,updated_at) SELECT ?,?,?,'SUBMITTED',?,1,?,? WHERE EXISTS (SELECT 1 FROM core_trades_jobs WHERE job_id=? AND provider_actor_id=? AND version=?)`).bind(variationId,jobId,providerActorId,JSON.stringify(variation),timestamp,timestamp,jobId,providerActorId,expectedVersion+1),
          db.prepare(`INSERT INTO core_trades_job_variation_events (event_id,variation_id,job_id,actor_id,actor_role,event_type,details_json,recorded_at) SELECT ?,?,?,?,'PROVIDER','VARIATION_SUBMITTED',?,? WHERE EXISTS (SELECT 1 FROM core_trades_job_variations WHERE variation_id=? AND status='SUBMITTED')`).bind(id,variationId,jobId,providerActorId,details,timestamp,variationId)
        ]);
        if(Number(results?.[0]?.meta?.changes||0)!==1||Number(results?.[1]?.meta?.changes||0)!==1||Number(results?.[2]?.meta?.changes||0)!==1)return fail('TRADES_JOB_VARIATION_SUBMISSION_CONFLICT');
        const saved=decodeVariation(await db.prepare(`SELECT variation_id,job_id,provider_actor_id,status,variation_json,version,created_at,updated_at FROM core_trades_job_variations WHERE variation_id=? LIMIT 1`).bind(variationId).first());
        return saved?{ok:true,outcome:'TRADES_JOB_VARIATION_SUBMITTED',job:decode(await getJob(jobId)),variation:saved,note:'Change order saved for customer review. Original accepted quote and scope remain unchanged until exact customer acceptance.'}:fail('TRADES_JOB_VARIATION_PERSISTENCE_FAILED');
      }catch(_){return fail('TRADES_JOB_VARIATION_SUBMISSION_FAILED');}
    },
    async getVariations({actorId,jobId}={}) {
      if(!validActor(actorId)||!clean(jobId,160))return fail('TRADES_JOB_VARIATION_LOOKUP_INVALID');
      try{const job=decode(await getJob(jobId));if(!job||(job.customerActorId!==actorId&&job.providerActorId!==actorId))return fail('TRADES_JOB_NOT_OWNED');
        const result=await db.prepare(`SELECT variation_id,job_id,provider_actor_id,status,variation_json,version,created_at,updated_at FROM core_trades_job_variations WHERE job_id=? ORDER BY created_at ASC,variation_id ASC`).bind(jobId).all();
        const variations=(result?.results||[]).map(decodeVariation);return variations.some(x=>!x)?fail('TRADES_JOB_VARIATION_HISTORY_INVALID'):{ok:true,job,variations};
      }catch(_){return fail('TRADES_JOB_VARIATION_LOOKUP_FAILED');}
    },
    async reviewVariation({customerActorId,jobId,variationId,decision,eventId,expectedVersion}={}) {
      if(!validActor(customerActorId)||!clean(jobId,160)||!clean(variationId,180)||!['ACCEPT','DECLINE'].includes(decision)||!clean(eventId,180)||!Number.isSafeInteger(expectedVersion)||expectedVersion<1)return fail('TRADES_JOB_VARIATION_REVIEW_INPUT_INVALID');
      const timestamp=now();if(!Number.isSafeInteger(timestamp)||timestamp<0)return fail('TRADES_JOB_CLOCK_INVALID');
      try{
        const prior=await db.prepare(`SELECT variation_id,job_id,actor_id,event_type,details_json FROM core_trades_job_variation_events WHERE event_id=? LIMIT 1`).bind(eventId).first();
        const status=decision==='ACCEPT'?'ACCEPTED':'DECLINED',type=decision==='ACCEPT'?'VARIATION_ACCEPTED':'VARIATION_DECLINED';
        if(prior){let d;try{d=JSON.parse(prior.details_json);}catch(_){d=null;}if(prior.job_id!==jobId||prior.actor_id!==customerActorId||prior.variation_id!==variationId||prior.event_type!==type||d?.decision!==decision)return fail('TRADES_JOB_VARIATION_REVIEW_IDEMPOTENCY_CONFLICT');
          const v=decodeVariation(await db.prepare(`SELECT variation_id,job_id,provider_actor_id,status,variation_json,version,created_at,updated_at FROM core_trades_job_variations WHERE variation_id=? LIMIT 1`).bind(variationId).first());
          return {ok:true,outcome:'TRADES_JOB_VARIATION_REVIEW_ALREADY_RECORDED',job:decode(await getJob(jobId)),variation:v,replay:true};}
        const job=decode(await getJob(jobId));if(!job||job.customerActorId!==customerActorId)return fail('TRADES_JOB_NOT_OWNED');
        if(job.version!==expectedVersion||!['QUOTE_ACCEPTED','BOOKED','IN_PROGRESS'].includes(job.status))return fail('TRADES_JOB_VARIATION_REVIEW_STALE');
        const row=await db.prepare(`SELECT variation_id,job_id,provider_actor_id,status,variation_json,version,created_at,updated_at FROM core_trades_job_variations WHERE variation_id=? AND job_id=? LIMIT 1`).bind(variationId,jobId).first();
        const variation=decodeVariation(row);if(!variation||variation.status!=='SUBMITTED')return fail('TRADES_JOB_VARIATION_NOT_PENDING');
        const results=await db.batch([
          db.prepare(`UPDATE core_trades_jobs SET version=version+1,updated_at=? WHERE job_id=? AND customer_actor_id=? AND status IN ('QUOTE_ACCEPTED','BOOKED','IN_PROGRESS') AND version=?`).bind(timestamp,jobId,customerActorId,expectedVersion),
          db.prepare(`UPDATE core_trades_job_variations SET status=?,version=version+1,updated_at=? WHERE variation_id=? AND job_id=? AND status='SUBMITTED' AND version=?`).bind(status,timestamp,variationId,jobId,variation.version),
          db.prepare(`INSERT INTO core_trades_job_variation_events (event_id,variation_id,job_id,actor_id,actor_role,event_type,details_json,recorded_at) SELECT ?,?,?,?,'CUSTOMER',?,?,? WHERE EXISTS (SELECT 1 FROM core_trades_job_variations WHERE variation_id=? AND job_id=? AND status=?)`).bind(eventId,variationId,jobId,customerActorId,type,JSON.stringify({decision,baselineQuoteId:variation.variation.baselineQuoteId}),timestamp,variationId,jobId,status)
        ]);
        if(Number(results?.[0]?.meta?.changes||0)!==1||Number(results?.[1]?.meta?.changes||0)!==1||Number(results?.[2]?.meta?.changes||0)!==1)return fail('TRADES_JOB_VARIATION_REVIEW_CONFLICT');
        const savedJob=decode(await getJob(jobId)),saved=decodeVariation(await db.prepare(`SELECT variation_id,job_id,provider_actor_id,status,variation_json,version,created_at,updated_at FROM core_trades_job_variations WHERE variation_id=? LIMIT 1`).bind(variationId).first());
        return savedJob&&saved?{ok:true,outcome:decision==='ACCEPT'?'TRADES_JOB_VARIATION_ACCEPTED':'TRADES_JOB_VARIATION_DECLINED',job:savedJob,variation:saved,note:decision==='ACCEPT'?'Exact change order accepted as an additional agreed record; original quote preserved.':'Change order declined; original accepted quote and scope unchanged.'}:fail('TRADES_JOB_VARIATION_REVIEW_PERSISTENCE_FAILED');
      }catch(_){return fail('TRADES_JOB_VARIATION_REVIEW_FAILED');}
    },
    async cancelJob({ actorId, jobId, reason = null, expectedVersion, eventId } = {}) {
      if (!validActor(actorId) || !clean(jobId, 160) ||
          !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
          !clean(eventId, 200) ||
          (reason != null && (typeof reason !== 'string' || reason.length > 1000))) {
        return fail('TRADES_JOB_CANCELLATION_INPUT_INVALID');
      }
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_JOB_CLOCK_INVALID');
      try {
        const job = decode(await getJob(jobId));
        if (!job || (job.customerActorId !== actorId && job.providerActorId !== actorId)) {
          return fail('TRADES_JOB_NOT_OWNED');
        }
        const actorRole = job.customerActorId === actorId ? 'CUSTOMER' : 'PROVIDER';
        if (actorRole === 'PROVIDER' && job.providerResponseStatus !== 'ACCEPTED') {
          return fail('TRADES_JOB_PROVIDER_CANNOT_CANCEL_UNACCEPTED_ASSIGNMENT');
        }
        if (job.status === 'CANCELLED') {
          const prior = await db.prepare(`
            SELECT actor_id,actor_role,from_status,reason,appointment_id,recorded_at
            FROM core_trades_job_cancellations WHERE job_id=? LIMIT 1
          `).bind(jobId).first();
          if (prior && prior.actor_id === actorId &&
              (prior.reason || null) === (clean(reason, 1000) || null)) {
            return { ok: true, outcome: 'TRADES_JOB_CANCELLATION_ALREADY_RECORDED',
              job, cancellation: { actorId: prior.actor_id, actorRole: prior.actor_role,
                fromStatus: prior.from_status, reason: prior.reason || null,
                appointmentId: prior.appointment_id || null, recordedAt: prior.recorded_at },
              replay: true };
          }
          return fail('TRADES_JOB_ALREADY_CANCELLED');
        }
        const cancellable = ['REQUESTED', 'PROVIDER_ACCEPTED', 'QUOTE_SUBMITTED', 'QUOTE_ACCEPTED', 'BOOKED'];
        if (!cancellable.includes(job.status)) return fail('TRADES_JOB_NOT_CANCELLABLE_AFTER_WORK_STARTED');
        if (job.version !== expectedVersion) return fail('TRADES_JOB_CANCELLATION_STALE');

        const appointment = decodeAppointment(await getAppointmentRow(jobId));
        const activeAppointment = appointment && !appointment.cancelledAt &&
          ['PROPOSED', 'CONFIRMED'].includes(appointment.status) ? appointment : null;
        const appointmentId = activeAppointment?.appointmentId || null;
        const cleanReason = clean(reason, 1000) || null;
        const appointmentGuard = activeAppointment
          ? ` AND EXISTS (
              SELECT 1 FROM core_trades_job_appointments
              WHERE appointment_id=? AND job_id=? AND version=? AND status=? AND cancelled_at IS NULL
            )`
          : '';
        const statements = [
          db.prepare(`
            UPDATE core_trades_jobs SET status='CANCELLED',version=version+1,updated_at=?
            WHERE job_id=? AND version=? AND status=?
              AND (customer_actor_id=? OR provider_actor_id=?)${appointmentGuard}
          `).bind(...[
            timestamp, jobId, expectedVersion, job.status, actorId, actorId,
            ...(activeAppointment ? [appointmentId, jobId, activeAppointment.version, activeAppointment.status] : [])
          ]),
          db.prepare(`
            INSERT INTO core_trades_job_cancellations
              (event_id,job_id,actor_id,actor_role,from_status,reason,appointment_id,recorded_at)
            SELECT ?,?,?,?,?,?,?,? WHERE EXISTS (
              SELECT 1 FROM core_trades_jobs
              WHERE job_id=? AND status='CANCELLED' AND version=? AND updated_at=?
            )
          `).bind(eventId, jobId, actorId, actorRole, job.status, cleanReason,
            appointmentId, timestamp, jobId, expectedVersion + 1, timestamp)
        ];
        if (activeAppointment) {
          const nextAppointmentStatus = activeAppointment.status === 'PROPOSED' ? 'DECLINED' : 'CONFIRMED';
          const appointmentEventId = 'trades-appointment-job-cancelled:' + crypto.randomUUID();
          statements.push(
            db.prepare(`
              UPDATE core_trades_job_appointments SET status=?,cancelled_at=?,cancelled_by=?,
                cancellation_reason=?,version=version+1,updated_at=?
              WHERE appointment_id=? AND job_id=? AND status=? AND cancelled_at IS NULL AND version=?
            `).bind(nextAppointmentStatus, timestamp, actorId, cleanReason, timestamp,
              appointmentId, jobId, activeAppointment.status, activeAppointment.version),
            db.prepare(`
              INSERT INTO core_trades_job_appointment_cancellations
                (event_id,appointment_id,job_id,actor_id,reason,recorded_at)
              SELECT ?,?,?,?,?,? WHERE EXISTS (
                SELECT 1 FROM core_trades_job_appointments
                WHERE appointment_id=? AND job_id=? AND cancelled_at=? AND cancelled_by=?
              )
            `).bind(appointmentEventId, appointmentId, jobId, actorId, cleanReason, timestamp,
              appointmentId, jobId, timestamp, actorId),
            db.prepare(`
              INSERT INTO core_trades_job_appointment_events
                (event_id,appointment_id,job_id,actor_id,actor_role,event_type,details_json,recorded_at)
              SELECT ?,?,?,?,?,'APPOINTMENT_DECLINED',?,? WHERE EXISTS (
                SELECT 1 FROM core_trades_job_appointments
                WHERE appointment_id=? AND job_id=? AND cancelled_at=? AND cancelled_by=?
              )
            `).bind(appointmentEventId + ':event', appointmentId, jobId, actorId, actorRole,
              JSON.stringify({ decision: 'JOB_CANCELLED', reason: cleanReason }), timestamp,
              appointmentId, jobId, timestamp, actorId)
          );
        }
        const results = await db.batch(statements);
        if (!Array.isArray(results) || results.length !== statements.length ||
            results.some((item) => Number(item?.meta?.changes || 0) !== 1)) {
          return fail('TRADES_JOB_CANCELLATION_CONFLICT');
        }
        const savedJob = decode(await getJob(jobId));
        const savedAppointment = appointmentId ? decodeAppointment(await getAppointmentRow(jobId)) : null;
        if (!savedJob || savedJob.status !== 'CANCELLED') return fail('TRADES_JOB_CANCELLATION_PERSISTENCE_FAILED');
        return {
          ok: true, outcome: 'TRADES_JOB_CANCELLED', job: savedJob,
          appointment: savedAppointment,
          cancellation: { actorId, actorRole, fromStatus: job.status,
            reason: cleanReason, appointmentId, recordedAt: timestamp },
          note: 'The job was cancelled before work started. Any active appointment was cancelled and retained in history. No payment, refund or external message was processed.'
        };
      } catch (_) { return fail('TRADES_JOB_CANCELLATION_FAILED'); }
    },
    async getCancellation({ actorId, jobId } = {}) {
      if (!validActor(actorId) || !clean(jobId, 160)) return fail('TRADES_JOB_CANCELLATION_LOOKUP_INVALID');
      try {
        const job = decode(await getJob(jobId));
        if (!job || (job.customerActorId !== actorId && job.providerActorId !== actorId)) {
          return fail('TRADES_JOB_NOT_OWNED');
        }
        if (job.status !== 'CANCELLED') return { ok: true, cancellation: null };
        const row = await db.prepare(`
          SELECT actor_id,actor_role,from_status,reason,appointment_id,recorded_at
          FROM core_trades_job_cancellations WHERE job_id=? LIMIT 1
        `).bind(jobId).first();
        if (!row) return fail('TRADES_JOB_CANCELLATION_RECORD_MISSING');
        return { ok: true, cancellation: {
          actorId: row.actor_id, actorRole: row.actor_role, fromStatus: row.from_status,
          reason: row.reason || null, appointmentId: row.appointment_id || null,
          recordedAt: row.recorded_at
        } };
      } catch (_) { return fail('TRADES_JOB_CANCELLATION_LOOKUP_FAILED'); }
    },
    async getAppointment({ actorId, jobId } = {}) {
      if (!validActor(actorId) || !clean(jobId, 160)) return fail('TRADES_APPOINTMENT_LOOKUP_INVALID');
      try {
        const job = decode(await getJob(jobId));
        if (!job || (job.customerActorId !== actorId && job.providerActorId !== actorId)) return fail('TRADES_JOB_NOT_OWNED');
        return { ok: true, appointment: decodeAppointment(await getAppointmentRow(jobId)) };
      } catch (_) { return fail('TRADES_APPOINTMENT_LOOKUP_FAILED'); }
    },
    async respondToAppointment({ customerActorId, jobId, appointmentId, decision, expectedVersion, reason = null } = {}) {
      if (!validActor(customerActorId) || !clean(jobId, 160) || !clean(appointmentId, 180) ||
          !['CONFIRM','DECLINE','CANCEL'].includes(decision) || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
          (reason != null && (typeof reason !== 'string' || reason.length > 1000))) {
        return fail('TRADES_APPOINTMENT_RESPONSE_INVALID');
      }
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_JOB_CLOCK_INVALID');
      try {
        const job = decode(await getJob(jobId));
        if (!job || job.customerActorId !== customerActorId) return fail('TRADES_JOB_NOT_OWNED');
        const appointment = decodeAppointment(await getAppointmentRow(jobId));
        if (!appointment || appointment.appointmentId !== appointmentId) return fail('TRADES_APPOINTMENT_NOT_FOUND');
        if (decision === 'CONFIRM' && !(await currentProviderEligibleForJob(job, timestamp))) {
          return fail('TRADES_PROVIDER_VERIFICATION_OR_SCOPE_CHANGED_BEFORE_BOOKING');
        }

        if (decision === 'CANCEL') {
          if (appointment.status === 'CANCELLED' && job.status === 'QUOTE_ACCEPTED') {
            return { ok: true, outcome: 'TRADES_APPOINTMENT_CANCELLATION_ALREADY_RECORDED', job, appointment, replay: true };
          }
          if (job.version !== expectedVersion || job.status !== 'BOOKED' ||
              appointment.status !== 'CONFIRMED' || appointment.cancelledAt) {
            return fail('TRADES_CONFIRMED_APPOINTMENT_NOT_CANCELLABLE');
          }
          const eventId = 'trades-appointment-cancelled:' + crypto.randomUUID();
          const cancellationReason = clean(reason, 1000) || null;
          const results = await db.batch([
            db.prepare(`UPDATE core_trades_jobs SET status='QUOTE_ACCEPTED',version=version+1,updated_at=?
              WHERE job_id=? AND customer_actor_id=? AND status='BOOKED' AND version=?`)
              .bind(timestamp, jobId, customerActorId, expectedVersion),
            db.prepare(`UPDATE core_trades_job_appointments SET cancelled_at=?,cancelled_by=?,
              cancellation_reason=?,version=version+1,updated_at=?
              WHERE appointment_id=? AND job_id=? AND status='CONFIRMED' AND cancelled_at IS NULL AND version=?`)
              .bind(timestamp, customerActorId, cancellationReason, timestamp,
                appointmentId, jobId, appointment.version),
            db.prepare(`INSERT INTO core_trades_job_appointment_cancellations
              (event_id,appointment_id,job_id,actor_id,reason,recorded_at)
              SELECT ?,?,?,?,?,? WHERE EXISTS (
                SELECT 1 FROM core_trades_job_appointments
                WHERE appointment_id=? AND job_id=? AND cancelled_at=? AND cancelled_by=?
              )`)
              .bind(eventId, appointmentId, jobId, customerActorId, cancellationReason, timestamp,
                appointmentId, jobId, timestamp, customerActorId)
          ]);
          if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
              Number(results?.[1]?.meta?.changes || 0) !== 1 ||
              Number(results?.[2]?.meta?.changes || 0) !== 1) return fail('TRADES_APPOINTMENT_CANCELLATION_CONFLICT');
          const savedJob = decode(await getJob(jobId));
          const savedAppointment = decodeAppointment(await getAppointmentRow(jobId));
          return savedJob && savedAppointment ? {
            ok: true, outcome: 'TRADES_APPOINTMENT_CANCELLED',
            job: savedJob, appointment: savedAppointment,
            note: 'The confirmed appointment was cancelled in mrAI. The accepted quote remains active; the provider may propose a new appointment. No calendar event or WhatsApp message was changed or sent.'
          } : fail('TRADES_APPOINTMENT_CANCELLATION_PERSISTENCE_FAILED');
        }

        const nextAppointmentStatus = decision === 'CONFIRM' ? 'CONFIRMED' : 'DECLINED';
        if (appointment.status === nextAppointmentStatus &&
            ((decision === 'CONFIRM' && job.status === 'BOOKED') ||
             (decision === 'DECLINE' && job.status === 'QUOTE_ACCEPTED'))) {
          return { ok: true, outcome: 'TRADES_APPOINTMENT_RESPONSE_ALREADY_RECORDED', job, appointment, replay: true };
        }
        if (job.version !== expectedVersion || job.status !== 'QUOTE_ACCEPTED' ||
            appointment.status !== 'PROPOSED') return fail('TRADES_APPOINTMENT_RESPONSE_STALE');
        if (decision === 'CONFIRM') {
          if (appointment.startsAtMs <= timestamp) return fail('TRADES_APPOINTMENT_PROPOSAL_EXPIRED');
          const candidate = (job.request.providerMatches || []).find((item) => item.providerId === job.providerActorId);
          const provider = await db.prepare(`
            SELECT actor_id,profile_version,trade,specialisations_json,service_areas_json,verification_scopes_json,availability_status,
              public_listing_consent,verification_status,verification_valid_until
            FROM core_trades_providers WHERE actor_id=? LIMIT 1
          `).bind(job.providerActorId).first();
          if (!candidate || !Number.isSafeInteger(candidate.profileVersion) ||
              !eligible(provider, job.request, timestamp) || provider.profile_version !== candidate.profileVersion) {
            return fail('TRADES_PROVIDER_NO_LONGER_ELIGIBLE');
          }
        }
        const nextJobStatus = decision === 'CONFIRM' ? 'BOOKED' : 'QUOTE_ACCEPTED';
        const eventId = 'trades-appointment-response:' + crypto.randomUUID();
        const results = await db.batch([
          db.prepare(`UPDATE core_trades_jobs SET status=?,version=version+1,updated_at=?
            WHERE job_id=? AND customer_actor_id=? AND status='QUOTE_ACCEPTED' AND version=?`)
            .bind(nextJobStatus, timestamp, jobId, customerActorId, expectedVersion),
          db.prepare(`UPDATE core_trades_job_appointments SET status=?,version=version+1,updated_at=?
            WHERE appointment_id=? AND job_id=? AND status='PROPOSED' AND version=?`)
            .bind(nextAppointmentStatus, timestamp, appointmentId, jobId, appointment.version),
          db.prepare(`INSERT INTO core_trades_job_appointment_events
            (event_id,appointment_id,job_id,actor_id,actor_role,event_type,details_json,recorded_at)
            SELECT ?,?,?,?,'CUSTOMER',?,?,? WHERE EXISTS
              (SELECT 1 FROM core_trades_job_appointments WHERE appointment_id=? AND status=?)`)
            .bind(eventId, appointmentId, jobId, customerActorId,
              decision === 'CONFIRM' ? 'APPOINTMENT_CONFIRMED' : 'APPOINTMENT_DECLINED',
              JSON.stringify({ decision }), timestamp, appointmentId, nextAppointmentStatus)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
            Number(results?.[1]?.meta?.changes || 0) !== 1 ||
            Number(results?.[2]?.meta?.changes || 0) !== 1) return fail('TRADES_APPOINTMENT_RESPONSE_CONFLICT');
        const savedJob = decode(await getJob(jobId));
        const savedAppointment = decodeAppointment(await getAppointmentRow(jobId));
        return savedJob && savedAppointment ? { ok: true,
          outcome: decision === 'CONFIRM' ? 'TRADES_JOB_BOOKED' : 'TRADES_APPOINTMENT_DECLINED',
          job: savedJob, appointment: savedAppointment,
          note: decision === 'CONFIRM'
            ? 'Customer confirmed the provider-proposed appointment. The job is internally booked; no external calendar event, message or payment was created.'
            : 'Customer declined the proposed appointment. The quote remains accepted and the provider may propose another time.' }
          : fail('TRADES_APPOINTMENT_RESPONSE_PERSISTENCE_FAILED');
      } catch (_) { return fail('TRADES_APPOINTMENT_RESPONSE_FAILED'); }
    }
  });
}
