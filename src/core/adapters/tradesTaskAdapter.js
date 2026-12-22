/**
 * Core 2.0 trades intake adapter.
 *
 * Creates an actor-owned, durable request for a trades service. It does not
 * invent providers, claim availability, quote prices, contact anyone, or book
 * work. Voice transcripts arrive through the shared interpretation gate.
 */
import { createJourney, getJourney, advanceJourney } from '../journeys/journeyManager.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';
import { TRADES } from '../../lib/tradesRuleBook.js';

const ADAPTER = 'core.trades-intake.v1';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const readEntity = (task, names) => {
  const found = Array.isArray(task?.entities)
    ? task.entities.find((item) => names.includes(String(item?.type || '').toLowerCase()))
    : null;
  return typeof found?.value === 'string' ? found.value.trim().slice(0, 240) : '';
};
const readEntityValues = (task, names, max = 3000) => {
  const values = Array.isArray(task?.entities)
    ? task.entities.filter((item) => names.includes(String(item?.type || '').toLowerCase()))
      .map((item) => typeof item?.value === 'string' ? item.value.trim() : '')
      .filter(Boolean)
    : [];
  return values.join('\n').slice(0, max);
};
const clean = (value, max = 240) => typeof value === 'string' ? value.trim().slice(0, max) : '';

const QUOTE_QUESTIONS = Object.freeze(TRADES.problems[0].questions.filter((item) => item.optional !== true));
const quoteQuestionFor = (index) => {
  const item = QUOTE_QUESTIONS[index];
  if (!item) return null;
  const prompt = typeof item.prompt === 'function' ? item.prompt({ ctx: { profile: 'TRADE' } }) : item.prompt;
  return { questionId: 'trades-quote:' + item.key, text: prompt,
    answerContract: { type: 'free_text', maxLength: item.maxLength || 600 } };
};
const validateQuoteAnswer = (item, value) => {
  if (item.key === 'job') {
    return value.trim().length >= 8 ? null
      : 'Please describe the actual work in a little more detail, including the equipment, area or system involved.';
  }
  return typeof item.validate === 'function' ? item.validate(value) : null;
};

const PROVIDER_QUESTIONS = Object.freeze([
  { key: 'businessName', text: 'What is your registered business or trading name?', maxLength: 160 },
  { key: 'trade', text: 'What is your main trade or service?', maxLength: 120 },
  { key: 'specialisations', text: 'Which specialisations do you handle? List the main ones.', maxLength: 600 },
  { key: 'serviceAreas', text: 'Which suburbs or towns do you serve? List the areas.', maxLength: 600 },
  { key: 'experience', text: 'Briefly describe your experience and the type of work you take on.', maxLength: 500 },
  { key: 'credentialClaims', text: 'List relevant qualifications, registrations, licences or insurance you hold. Say “none” if none apply; we will not treat claims as verified.', maxLength: 600 },
  { key: 'authorityCredentials', text: 'If you have an official trade registration, give the issuing body, registration number and registered work scope/designation (for example SAQCC Gas registration number and gas category). If you have none, say “none”. Do not send your ID number.', maxLength: 400 },
  { key: 'publicListingConsent', text: 'Do you explicitly agree to have your business name, trade and service areas listed publicly after verification? Reply yes or no.', maxLength: 12 }
]);
const providerQuestionFor = (index) => {
  const item = PROVIDER_QUESTIONS[index];
  return item ? { questionId: 'trades-provider:' + item.key, text: item.text,
    answerContract: { type: 'free_text', maxLength: item.maxLength } } : null;
};
const parseProviderList = (value) => clean(value, 600).split(/[,;\\n]+/)
  .map((part) => part.trim()).filter(Boolean).slice(0, 30);

const QUESTION_ORDER = Object.freeze([
  { key: 'service', text: 'What work do you need done? Please describe the problem or job.', maxLength: 600 },
  { key: 'trade', text: 'Which trade is needed, if you know? For example plumber, electrician, builder, solar technician or handyman. You can say “not sure”.', maxLength: 120 },
  { key: 'specialisation', text: 'Is there a particular specialisation needed, such as geyser repair, solar installation, blocked drains or gate motors? If you are unsure, say “not sure”.', maxLength: 160 },
  { key: 'location', text: 'Which suburb or town is the job in? You can share the street address later with the selected tradesperson.', maxLength: 240 },
  { key: 'urgency', text: 'How urgent is it: emergency, today, this week, or flexible?', maxLength: 80 }
]);

const questionFor = (index) => {
  const item = QUESTION_ORDER[index];
  return item ? {
    questionId: 'trades-intake:' + item.key,
    text: item.text,
    answerContract: { type: 'free_text', maxLength: item.maxLength }
  } : null;
};

export function resolveTradesIntakeAnswerSchema(journey) {
  if (journey?.capability !== 'commerce.trades' ||
      journey.data?.adapter !== ADAPTER || !journey.currentQuestion) return null;
  const maxLength = journey.currentQuestion.answerContract?.maxLength || 600;
  return {
    contract: journey.currentQuestion.answerContract,
    validate(answer) {
      return typeof answer === 'string' && answer.trim().length > 0 &&
        answer.trim().length <= maxLength;
    }
  };
}

export function createTradesTaskAdapter({ taskStore, journeyStore, providerStore = null, jobStore = null, jobLifecycleStore = null, professionalWork = null, supplierDiscovery = null } = {}) {
  if (!taskStore || !journeyStore) throw new TypeError('Core task and journey stores are required');

  async function syncTaskQuestion(actorId, taskId, question, now) {
    const found = await getTask(taskStore, actorId, taskId);
    if (!found.ok) return found;
    if (found.task.status === 'WAITING_FOR_USER_INPUT' &&
        JSON.stringify(found.task.pendingQuestion) === JSON.stringify(question)) {
      return { ok: true, task: found.task, replay: true };
    }
    if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) {
      return fail('TRADES_TASK_STATE_CONFLICT');
    }
    return transitionTask(taskStore, {
      actorId, taskId, expectedVersion: found.task.version,
      nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
    }, now);
  }

  async function prepare(actorId, task, data, now) {
    const service = clean(data.service);
    const trade = clean(data.trade, 120);
    const specialisation = clean(data.specialisation, 160);
    const location = clean(data.location);
    const urgency = clean(data.urgency, 80);
    if (!service || !location || !urgency) return fail('TRADES_INTAKE_REQUIRED_FIELDS_MISSING');
    const searchableTrade = trade && !/^not sure$/i.test(trade) ? trade : '';
    const searchableSpecialisation = specialisation && !/^not sure$/i.test(specialisation) ? specialisation : '';
    const matches = providerStore && (searchableTrade || searchableSpecialisation)
      ? await providerStore.listVerified({ trade: searchableTrade, specialisation: searchableSpecialisation, location, limit: 10 })
      : { ok: true, providers: [] };
    const brief = {
      kind: 'TRADES_SERVICE_REQUEST',
      requestId: 'trades-' + task.taskId,
      customerActorId: actorId,
      service,
      trade: searchableTrade || null,
      specialisation: searchableSpecialisation || null,
      location,
      urgency,
      budget: clean(data.budget, 80) || null,
      photosOrDocuments: [],
      source: data.inputModality === 'VOICE_TRANSCRIPT' ? 'VOICE_TRANSCRIPT_THROUGH_SHARED_AI_GATE' : 'WHATSAPP_TEXT',
      status: 'READY_FOR_PROVIDER_DISCOVERY',
      providerDiscoveryStatus: matches.ok ? (matches.providers.length ? 'VERIFIED_MATCHES_FOUND' : 'NO_VERIFIED_MATCHES') : 'PROVIDER_SEARCH_UNAVAILABLE',
      providerMatches: matches.ok ? matches.providers.map(({ providerId, businessName, trade: matchedTrade, specialisations, serviceAreas, availabilityStatus, profileVersion, verificationAuthorityId, verificationRoute, verificationAuthorityReference, verificationAuthorityCheckedAt, verifiedScopes }) => ({ providerId, businessName, trade: matchedTrade, specialisations, serviceAreas, availabilityStatus, profileVersion, verificationAuthorityId, verificationRoute, verificationAuthorityReference, verificationAuthorityCheckedAt, verifiedScopes })) : [],
      providerAvailabilityStatus: matches.ok && matches.providers.length ? 'PROFILE_AVAILABILITY_DECLARED_NOT_LIVE_CONFIRMED' : 'NOT_CHECKED',
      quoteStatus: 'NOT_REQUESTED',
      bookingStatus: 'NOT_BOOKED',
      customerContactedProvider: false,
      externalActionsPerformed: false
    };
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.status === 'PREPARED') {
      return { ok: true, outcome: 'TRADES_REQUEST_ALREADY_PREPARED', task: found.task, replay: true };
    }
    const durableJob = jobStore && typeof jobStore.createFromRequest === 'function'
      ? await jobStore.createFromRequest(actorId, brief)
      : null;
    if (durableJob && !durableJob.ok) return durableJob;
    const durableBrief = durableJob?.job?.request || brief;
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED',
      patch: {
        preparedActionRef: { ...durableBrief, jobId: durableJob?.job?.jobId || brief.requestId, jobLifecycleStatus: durableJob?.job?.status || 'REQUESTED' },
        confirmedInputs: Object.entries({ service, trade, specialisation, location, urgency, budget: brief.budget })
          .filter(([, value]) => value != null && value !== '')
          .map(([key, value]) => ({ key, value }))
      }
    }, now);
    return saved.ok
      ? { ok: true, outcome: 'TRADES_REQUEST_PREPARED', task: saved.task, request: durableBrief, job: durableJob?.job || null,
          message: 'I have prepared your job request. I have not contacted or booked a tradesperson.' }
      : fail('TRADES_REQUEST_PERSISTENCE_PENDING', { retrySafe: true, reason: saved.code });
  }

  return Object.freeze({
    capabilityId: 'commerce.trades',
    supportedIntents: Object.freeze(['TRADES_HIRE', 'TRADES_QUOTE', 'TRADES_PROVIDER_REGISTER', 'TRADES_PROVIDER_STATUS', 'TRADES_PROVIDER_RESPOND_TO_EVIDENCE_REQUEST', 'TRADES_PROVIDER_WITHDRAW_LISTING', 'TRADES_PROVIDER_UPDATE_AVAILABILITY', 'TRADES_JOB_SELECT_PROVIDER', 'TRADES_PROVIDER_INBOX', 'TRADES_PROVIDER_RESPOND_TO_JOB', 'TRADES_JOB_STATUS', 'TRADES_JOB_CANCEL', 'TRADES_JOB_APPROVE_QUOTE', 'TRADES_PROVIDER_PROPOSE_APPOINTMENT', 'TRADES_JOB_CONFIRM_APPOINTMENT',
      'TRADES_JOB_RECORD_PROGRESS', 'TRADES_JOB_ATTACH_EVIDENCE',
      'TRADES_JOB_SUBMIT_COMPLETION', 'TRADES_JOB_REVIEW_COMPLETION',
      'TRADES_JOB_PROPOSE_VARIATION', 'TRADES_JOB_REVIEW_VARIATION',
      'TRADES_JOB_RECORD_PROCUREMENT', 'TRADES_JOB_PROCUREMENT_STATUS',
      'TRADES_SUPPLIER_DISCOVER', 'TRADES_SUPPLIER_COMPARE',
      'TRADES_SUPPLIER_RFQ_PREPARE', 'TRADES_SUPPLIER_RFQ_RECORD_RESPONSE', 'TRADES_SUPPLIER_RFQ_COMPARE', 'TRADES_SUPPLIER_RFQ_PREPARE_PO_DRAFT', 'TRADES_SUPPLIER_DELIVERY_RECORD', 'TRADES_SUPPLIER_INVOICE_RECORD', 'TRADES_SUPPLIER_RECONCILE', 'TRADES_JOB_ASSIGN_CREW', 'TRADES_JOB_CREW_SUMMARY', 'TRADES_JOB_SCHEDULE_CREW', 'TRADES_JOB_CREW_SCHEDULE_SUMMARY', 'TRADES_JOB_CANCEL_CREW_SHIFT', 'TRADES_JOB_ALLOCATE_CREW_TASK', 'TRADES_JOB_CREW_TASK_SUMMARY', 'TRADES_JOB_RECORD_CUSTOMER_INVOICE', 'TRADES_JOB_RECORD_CUSTOMER_PAYMENT', 'TRADES_JOB_BILLING_SUMMARY', 'TRADES_JOB_CREATE_HANDOVER', 'TRADES_JOB_RECORD_FOLLOWUP', 'TRADES_JOB_RECORD_LABOUR', 'TRADES_JOB_RECORD_EXPENSE', 'TRADES_JOB_PROFITABILITY_SUMMARY']),

    async start({ actorId, task, professionalWorkContext = null, inboundPayload = null, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId ||
          task.capabilityId !== this.capabilityId || !this.supportedIntents.includes(task.intent)) {
        return fail('INVALID_TRADES_TASK');
      }
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (['TRADES_JOB_SELECT_PROVIDER', 'TRADES_PROVIDER_INBOX', 'TRADES_PROVIDER_RESPOND_TO_JOB', 'TRADES_JOB_STATUS', 'TRADES_JOB_CANCEL', 'TRADES_JOB_APPROVE_QUOTE', 'TRADES_PROVIDER_PROPOSE_APPOINTMENT', 'TRADES_JOB_CONFIRM_APPOINTMENT',
          'TRADES_JOB_RECORD_PROGRESS', 'TRADES_JOB_ATTACH_EVIDENCE',
          'TRADES_JOB_SUBMIT_COMPLETION', 'TRADES_JOB_REVIEW_COMPLETION',
          'TRADES_JOB_PROPOSE_VARIATION', 'TRADES_JOB_REVIEW_VARIATION',
          'TRADES_JOB_RECORD_PROCUREMENT', 'TRADES_JOB_PROCUREMENT_STATUS',
          'TRADES_SUPPLIER_DISCOVER', 'TRADES_SUPPLIER_COMPARE',
          'TRADES_SUPPLIER_RFQ_PREPARE', 'TRADES_SUPPLIER_RFQ_RECORD_RESPONSE', 'TRADES_SUPPLIER_RFQ_COMPARE', 'TRADES_SUPPLIER_RFQ_PREPARE_PO_DRAFT', 'TRADES_SUPPLIER_DELIVERY_RECORD', 'TRADES_SUPPLIER_INVOICE_RECORD', 'TRADES_SUPPLIER_RECONCILE', 'TRADES_JOB_ASSIGN_CREW', 'TRADES_JOB_CREW_SUMMARY', 'TRADES_JOB_SCHEDULE_CREW', 'TRADES_JOB_CREW_SCHEDULE_SUMMARY', 'TRADES_JOB_CANCEL_CREW_SHIFT', 'TRADES_JOB_ALLOCATE_CREW_TASK', 'TRADES_JOB_CREW_TASK_SUMMARY', 'TRADES_JOB_RECORD_CUSTOMER_INVOICE', 'TRADES_JOB_RECORD_CUSTOMER_PAYMENT', 'TRADES_JOB_BILLING_SUMMARY', 'TRADES_JOB_CREATE_HANDOVER', 'TRADES_JOB_RECORD_FOLLOWUP', 'TRADES_JOB_RECORD_LABOUR', 'TRADES_JOB_RECORD_EXPENSE', 'TRADES_JOB_PROFITABILITY_SUMMARY'].includes(task.intent)) {
        if (!jobStore || !jobLifecycleStore) return fail('TRADES_JOB_LIFECYCLE_NOT_CONFIGURED');
        let result = null;
        let message = '';
        let preparedActionRef = null;
        if (task.intent === 'TRADES_JOB_STATUS') {
          const requested = readEntity(task, ['job_id', 'jobid', 'request_id']);
          let job = null;
          let accessibleCount = 0;
          if (requested) {
            const accessible = await jobStore.getAccessible(actorId, requested);
            if (!accessible.ok) return accessible;
            job = accessible.job;
          } else {
            const customerJobs = await jobStore.listOwned(actorId, { limit: 20 });
            if (!customerJobs.ok) return customerJobs;
            const providerJobs = typeof jobLifecycleStore.listAcceptedForProvider === 'function'
              ? await jobLifecycleStore.listAcceptedForProvider({ providerActorId: actorId, limit: 20 })
              : { ok: true, jobs: [] };
            if (!providerJobs.ok) return providerJobs;
            const combined = [...customerJobs.jobs, ...(providerJobs.jobs || [])];
            const unique = [...new Map(combined.map((item) => [item.jobId, item])).values()];
            accessibleCount = unique.length;
            job = unique.length === 1 ? unique[0] : null;
          }
          if (!job) return { ok: false, code: accessibleCount > 1 ? 'TRADES_JOB_STATUS_NEEDS_JOB_REFERENCE' : 'TRADES_JOB_NOT_FOUND',
            message: accessibleCount > 1 ? 'Please identify which trades job you mean.' : 'I cannot find a trades job saved to your account.' };
          const response = job.providerResponseStatus || 'NOT_SENT';
          const quoteResult = await jobLifecycleStore.getQuote({ actorId, jobId: job.jobId });
          if (!quoteResult.ok) return quoteResult;
          const currentQuote = quoteResult.quote;
          const cancellationResult = job.status === 'CANCELLED'
            ? await jobLifecycleStore.getCancellation({ actorId, jobId: job.jobId })
            : { ok: true, cancellation: null };
          if (!cancellationResult.ok) return cancellationResult;
          const cancellation = cancellationResult.cancellation;
          const appointmentResult = await jobLifecycleStore.getAppointment({ actorId, jobId: job.jobId });
          if (!appointmentResult.ok) return appointmentResult;
          const currentAppointment = appointmentResult.appointment;
          const variationResult = await jobLifecycleStore.getVariations({ actorId, jobId: job.jobId });
          if (!variationResult.ok) return variationResult;
          const variations = variationResult.variations || [];
          const variationText = variations.length
            ? '\nChange orders:\n' + variations.map((item) =>
              '- ' + item.variationId + ' (' + item.status + '): ' + item.variation.scopeChange +
              (item.variation.priceDeltaCents == null ? '' : ' | price change R' + (item.variation.priceDeltaCents / 100).toFixed(2)) +
              (item.variation.timeImpactDays == null ? '' : ' | time impact ' + item.variation.timeImpactDays + ' days')
            ).join('\n')
            : '';
          const workHistoryResult = await jobLifecycleStore.getWorkHistory({ actorId, jobId: job.jobId, limit: 40 });
          if (!workHistoryResult.ok) return workHistoryResult;
          const workEvents = workHistoryResult.events || [];
          const workHistoryText = workEvents.length
            ? '\nWork history:\n' + workEvents.map((event) =>
              '- ' + event.eventType + ': ' +
              (event.details?.note || event.details?.description || event.details?.summary ||
                event.details?.decision || 'recorded') +
              (event.details?.reference ? ' (' + event.details.reference + ')' : '') +
              (event.details?.completionId ? ' [' + event.details.completionId + ']' : '')).join('\n')
            : '';
          const latestCompletion = [...workEvents].reverse().find((event) => event.eventType === 'COMPLETION_SUBMITTED');
          const quoteStateText = job.status === 'CANCELLED'
            ? ' This job was cancelled before work started.'
            : currentQuote?.status === 'SUBMITTED'
              ? ' A quote is awaiting your decision; the job is not booked.'
            : currentQuote?.status === 'ACCEPTED'
              ? (job.status === 'BOOKED' ? ' The quote and appointment are confirmed; the job is booked in mrAI.'
                : ' You accepted the quote; the job is still not booked.')
              : currentQuote?.status === 'DECLINED'
                ? ' The quote was declined; no booking has been made.'
                : response === 'ACCEPTED' ? ' The provider accepted the enquiry; no quote has been agreed and no booking has been made.'
                  : response === 'DECLINED' ? ' The provider declined the enquiry; you can select another eligible provider.'
                    : response === 'AWAITING_RESPONSE' ? ' The provider has not responded yet.'
                      : ' No provider response has been recorded yet.';
          const appointmentText = currentAppointment
            ? ' Appointment ' + currentAppointment.appointmentId + ' (' + currentAppointment.status + '): ' +
              currentAppointment.startsAt + ' to ' + currentAppointment.endsAt + ', ' + currentAppointment.location + '.'
            : '';
          const cancellationText = cancellation
            ? '\\nCancellation: initiated by the ' + cancellation.actorRole.toLowerCase() +
              (cancellation.reason ? ' — ' + cancellation.reason : '') +
              (cancellation.recordedAt ? ' (' + new Date(cancellation.recordedAt).toISOString() + ')' : '') + '.'
            : '';
          message = 'Job ' + job.jobId + ': ' + job.status + '. Provider response: ' + response + '.' +
            (currentQuote ? ' Quote ' + currentQuote.quoteId + ' (' + (job.status === 'CANCELLED' ? 'HISTORICAL_' + currentQuote.status : currentQuote.status) + '):\n' + currentQuote.quote.quoteDraft : '') +
            quoteStateText + appointmentText + cancellationText;
          preparedActionRef = { kind: 'TRADES_JOB_STATUS', jobId: job.jobId,
            lifecycleStatus: job.status, providerResponseStatus: response,
            quoteId: currentQuote?.quoteId || null, quoteStatus: currentQuote?.status || 'NONE',
            appointmentId: currentAppointment?.appointmentId || null,
            appointmentStatus: currentAppointment?.status || 'NONE',
            cancellation,
            latestCompletionId: latestCompletion?.details?.completionId || null,
            workEventCount: workEvents.length, variationCount: variations.length,
            latestVariationId: variations.length ? variations[variations.length - 1].variationId : null,
            externalActionsPerformed: false };
          message += variationText + workHistoryText;
          result = { ok: true, job };
        } else if (task.intent === 'TRADES_JOB_CANCEL') {
          const requested = readEntity(task, ['job_id', 'jobid', 'request_id']);
          const reason = readEntityValues(task, ['reason', 'cancellation_reason', 'explanation'], 1000) || null;
          if (!requested) return { ok: false, code: 'TRADES_JOB_CANCELLATION_REFERENCE_REQUIRED',
            message: 'Please identify the exact job reference you want cancelled. Nothing has changed.' };
          if (typeof jobStore.getAccessible !== 'function') return fail('TRADES_JOB_ACCESS_LOOKUP_NOT_CONFIGURED');
          const accessible = await jobStore.getAccessible(actorId, requested);
          if (!accessible.ok) return accessible;
          if (!accessible.job) return fail('TRADES_JOB_NOT_OWNED');
          result = await jobLifecycleStore.cancelJob({
            actorId, jobId: requested, reason, expectedVersion: accessible.job.version,
            eventId: 'trades-job-cancel:' + task.taskId
          });
          if (!result.ok) return result;
          message = result.cancellation.actorRole === 'CUSTOMER'
            ? 'You cancelled Trades job ' + requested + ' before work started.'
            : 'You cancelled your assignment on Trades job ' + requested + ' before work started.';
          message += ' Any active appointment was cancelled and retained in the job history. No payment or refund was processed.';
          preparedActionRef = { kind: 'TRADES_JOB_CANCELLATION', jobId: requested,
            cancellation: result.cancellation, lifecycleStatus: result.job.status,
            externalActionsPerformed: false };
        } else if (task.intent === 'TRADES_JOB_SELECT_PROVIDER') {
          const jobs = await jobStore.listOwned(actorId, { limit: 20 });
          if (!jobs.ok) return jobs;
          const requested = readEntity(task, ['job_id', 'jobid', 'request_id']);
          const openJobs = jobs.jobs.filter((job) => ['REQUESTED', 'PROVIDER_ACCEPTED'].includes(job.status));
          const job = requested ? openJobs.find((item) => item.jobId === requested)
            : openJobs.length === 1 ? openJobs[0] : null;
          if (!job) return { ok: false, code: openJobs.length > 1 ? 'TRADES_JOB_SELECTION_NEEDS_JOB_REFERENCE' : 'TRADES_NO_OPEN_CUSTOMER_JOB',
            message: openJobs.length > 1 ? 'You have more than one open trades job. Please identify which job you mean.' : 'I cannot find an open trades job to attach this provider choice to.' };
          const providerName = readEntity(task, ['business_name', 'provider_name', 'business']);
          if (!providerName) return { ok: false, code: 'TRADES_PROVIDER_NAME_REQUIRED',
            message: 'Please give me the exact business name from your verified provider shortlist. I will not guess which provider you mean.' };
          const matches = (job.request.providerMatches || []).filter((candidate) =>
            clean(candidate.businessName, 160).toLocaleLowerCase() === providerName.toLocaleLowerCase());
          if (matches.length !== 1) return { ok: false, code: 'TRADES_PROVIDER_CHOICE_NOT_UNIQUE',
            message: 'I cannot match that exact business name to one provider in this job’s saved verified shortlist. No provider was selected.' };
          result = await jobLifecycleStore.selectProvider({ customerActorId: actorId, jobId: job.jobId,
            providerActorId: matches[0].providerId, expectedVersion: job.version });
          if (!result.ok) return result;
          message = 'Your choice of ' + (matches[0].businessName || 'the selected provider') +
            ' is recorded. Verification route: ' + (matches[0].verificationRoute || 'not recorded') +
            (matches[0].verificationAuthorityId ? ' (' + matches[0].verificationAuthorityId + ')' : '') +
            (matches[0].verificationAuthorityReference ? '; verification reference: ' + matches[0].verificationAuthorityReference : '') +
            (Array.isArray(matches[0].verifiedScopes) && matches[0].verifiedScopes.length ? '; verified scope: ' + matches[0].verifiedScopes.join(', ') : '') +
            '. The provider has not yet accepted and this is not a booking. A separate notice may be queued only through the verified notification path.';
          preparedActionRef = { kind: 'TRADES_JOB_PROVIDER_SELECTION', jobId: job.jobId,
            providerActorId: matches[0].providerId, lifecycleStatus: result.job.status,
            externalActionsPerformed: false };
        } else if (task.intent === 'TRADES_PROVIDER_INBOX') {
          result = await jobLifecycleStore.listIncoming({ providerActorId: actorId, limit: 20 });
          if (!result.ok) return result;
          const accepted = typeof jobLifecycleStore.listAcceptedForProvider === 'function'
            ? await jobLifecycleStore.listAcceptedForProvider({ providerActorId: actorId, limit: 20 })
            : { ok: true, jobs: [] };
          if (!accepted.ok) return accepted;
          message = (result.jobs.length
            ? 'Requests awaiting your response:\n' + result.jobs.map((job) =>
              '- ' + job.jobId + ': ' + (job.request?.service || 'service request') +
              ' (' + (job.request?.trade || 'trade not specified') + ', ' + (job.request?.location || 'location not specified') + ')').join('\n') +
              '\nReply accept or decline and identify the job reference.'
            : 'You have no new trades job requests awaiting your response.') +
            (accepted.jobs.length ? '\n\nAccepted jobs requiring your next step:\n' + accepted.jobs.map((job) =>
              '- ' + job.jobId + ': ' + (job.request?.service || 'service request') +
              (job.status === 'QUOTE_ACCEPTED'
                ? '. The customer accepted your quote. Propose an appointment for this job.'
                : ['BOOKED','IN_PROGRESS'].includes(job.status)
                  ? '. Record progress, attach evidence and submit completion when the work is finished.'
                  : job.status === 'COMPLETION_SUBMITTED'
                    ? '. Your completion submission is awaiting the customer.'
                    : '. Prepare or revise the quote for this job.')).join('\n') : '');
          preparedActionRef = { kind: 'TRADES_PROVIDER_INBOX', pendingCount: result.jobs.length,
            acceptedJobCount: accepted.jobs.length, externalActionsPerformed: false };
        } else if (task.intent === 'TRADES_JOB_RECORD_PROGRESS') {
          const requested = readEntity(task, ['job_id', 'jobid', 'request_id']);
          const note = readEntity(task, ['progress_note', 'note', 'description']) ||
            (task.evidence || []).map((item) => item.text).filter(Boolean).join(' ');
          if (!requested || !note || note.trim().length < 3) return { ok: false, code: 'TRADES_JOB_PROGRESS_DETAILS_REQUIRED',
            message: 'Please identify the booked job and describe the work completed so far. Nothing has been recorded yet.' };
          const owned = await jobStore.getAccessible(actorId, requested);
          if (!owned.ok) return owned;
          if (!owned.job) return fail('TRADES_JOB_NOT_OWNED');
          result = await jobLifecycleStore.recordWorkProgress({ providerActorId: actorId, jobId: requested,
            note, eventId: 'trades-progress:' + task.taskId, expectedVersion: owned.job.version });
          if (!result.ok) return result;
          message = 'Progress recorded for job ' + requested + '. The job is now ' + result.job.status +
            '. This records progress only; any customer notice is queued separately only if the customer has a current verified WhatsApp link.';
          preparedActionRef = { kind: 'TRADES_JOB_PROGRESS', jobId: requested,
            eventId: 'trades-progress:' + task.taskId, lifecycleStatus: result.job.status, externalActionsPerformed: false };
        } else if (task.intent === 'TRADES_JOB_ATTACH_EVIDENCE') {
          const requested = readEntity(task, ['job_id', 'jobid', 'request_id']);
          const description = readEntity(task, ['evidence_description', 'description', 'title']);
          const reference = readEntity(task, ['evidence_reference', 'source_url', 'reference']) || null;
          if (!requested || !description) return { ok: false, code: 'TRADES_JOB_EVIDENCE_DETAILS_REQUIRED',
            message: 'Please identify the job and describe the supporting evidence. You may include a document or photo reference, but this chat action does not upload files.' };
          const owned = await jobStore.getAccessible(actorId, requested);
          if (!owned.ok) return owned;
          if (!owned.job) return fail('TRADES_JOB_NOT_OWNED');
          result = await jobLifecycleStore.attachWorkEvidence({ providerActorId: actorId, jobId: requested,
            description, reference, eventId: 'trades-evidence:' + task.taskId, expectedVersion: owned.job.version });
          if (!result.ok) return result;
          message = 'Evidence description recorded for job ' + requested +
            (reference ? '. The supplied reference was saved but not fetched or verified.' : '.') +
            ' No file was uploaded. Any customer notice is handled separately through the verified notification outbox.';
          preparedActionRef = { kind: 'TRADES_JOB_EVIDENCE', jobId: requested,
            eventId: 'trades-evidence:' + task.taskId, externalActionsPerformed: false };
        } else if (task.intent === 'TRADES_JOB_SUBMIT_COMPLETION') {
          const requested = readEntity(task, ['job_id', 'jobid', 'request_id']);
          const summary = readEntity(task, ['completion_summary', 'summary', 'description']);
          if (!requested || !summary || summary.trim().length < 10) return { ok: false, code: 'TRADES_JOB_COMPLETION_DETAILS_REQUIRED',
            message: 'Please identify the job and provide a clear completion summary. At least one evidence record must already be attached. Nothing has been submitted.' };
          const owned = await jobStore.getAccessible(actorId, requested);
          if (!owned.ok) return owned;
          if (!owned.job) return fail('TRADES_JOB_NOT_OWNED');
          result = await jobLifecycleStore.submitWorkCompletion({ providerActorId: actorId, jobId: requested,
            summary, eventId: 'trades-completion-submit:' + task.taskId, expectedVersion: owned.job.version });
          if (!result.ok) return result;
          message = 'Completion ' + result.completion.completionId + ' submitted for job ' + requested +
            '. The customer must review and explicitly accept, request changes or raise a dispute. The job is not marked complete yet; any notice is queued separately only for a currently verified recipient.';
          preparedActionRef = { kind: 'TRADES_JOB_COMPLETION_SUBMISSION', jobId: requested,
            completionId: result.completion.completionId, lifecycleStatus: result.job.status, externalActionsPerformed: false };
        } else if (['TRADES_JOB_RECORD_PROCUREMENT', 'TRADES_JOB_PROCUREMENT_STATUS', 'TRADES_SUPPLIER_RFQ_PREPARE', 'TRADES_SUPPLIER_RFQ_RECORD_RESPONSE', 'TRADES_SUPPLIER_RFQ_COMPARE', 'TRADES_SUPPLIER_RFQ_PREPARE_PO_DRAFT', 'TRADES_SUPPLIER_DELIVERY_RECORD', 'TRADES_SUPPLIER_INVOICE_RECORD', 'TRADES_SUPPLIER_RECONCILE', 'TRADES_JOB_ASSIGN_CREW', 'TRADES_JOB_CREW_SUMMARY', 'TRADES_JOB_SCHEDULE_CREW', 'TRADES_JOB_CREW_SCHEDULE_SUMMARY', 'TRADES_JOB_CANCEL_CREW_SHIFT', 'TRADES_JOB_ALLOCATE_CREW_TASK', 'TRADES_JOB_CREW_TASK_SUMMARY', 'TRADES_JOB_RECORD_CUSTOMER_INVOICE', 'TRADES_JOB_RECORD_CUSTOMER_PAYMENT', 'TRADES_JOB_BILLING_SUMMARY', 'TRADES_JOB_CREATE_HANDOVER', 'TRADES_JOB_RECORD_FOLLOWUP', 'TRADES_JOB_RECORD_LABOUR', 'TRADES_JOB_RECORD_EXPENSE', 'TRADES_JOB_PROFITABILITY_SUMMARY'].includes(task.intent)) {
          if (found.task.status === 'PREPARED' &&
              ['TRADES_JOB_PROCUREMENT_RECORD', 'TRADES_JOB_PROCUREMENT_STATUS', 'TRADES_SUPPLIER_RFQ_PREPARED', 'TRADES_SUPPLIER_RFQ_RESPONSE', 'TRADES_SUPPLIER_RFQ_COMPARISON', 'TRADES_SUPPLIER_RFQ_PO_DRAFT', 'TRADES_SUPPLIER_DELIVERY_RECORDED', 'TRADES_SUPPLIER_INVOICE_RECORDED', 'TRADES_SUPPLIER_RECONCILIATION', 'TRADES_JOB_CREW_ASSIGNED', 'TRADES_JOB_CREW_SUMMARY', 'TRADES_JOB_SHIFT_SCHEDULED', 'TRADES_JOB_CREW_SCHEDULE_SUMMARY', 'TRADES_JOB_SHIFT_CANCELLED', 'TRADES_JOB_CREW_TASK_ALLOCATED', 'TRADES_JOB_CREW_TASK_SUMMARY', 'TRADES_JOB_CUSTOMER_INVOICE_DRAFTED', 'TRADES_JOB_CUSTOMER_PAYMENT_RECORDED', 'TRADES_JOB_BILLING_SUMMARY', 'TRADES_JOB_HANDOVER_DRAFTED', 'TRADES_JOB_FOLLOWUP_RECORDED', 'TRADES_JOB_LABOUR_RECORDED', 'TRADES_JOB_EXPENSE_RECORDED', 'TRADES_JOB_PROFITABILITY_SUMMARY'].includes(found.task.preparedActionRef?.kind)) {
            return { ok: true, outcome: 'TRADES_JOB_ACTION_ALREADY_RECORDED', task: found.task, replay: true };
          }
          const jobId = readEntity(task, ['job_id', 'jobid', 'request_id']);
          if (!jobId) return { ok: false, code: 'TRADES_JOB_PROCUREMENT_JOB_REFERENCE_REQUIRED',
            message: 'Please give the exact Trades job reference. Nothing has been recorded.' };
          const owned = await jobStore.getAccessible(actorId, jobId);
          if (!owned.ok) return owned;
          if (!owned.job || owned.job.providerActorId !== actorId) return fail('TRADES_JOB_PROVIDER_NOT_ASSIGNED');
          if (!['BOOKED', 'IN_PROGRESS', 'COMPLETION_SUBMITTED', 'COMPLETED'].includes(owned.job.status)) {
            return { ok: false, code: 'TRADES_JOB_NOT_READY_FOR_PROCUREMENT',
              message: 'This job-linked operation requires a booked, active or completed job. No record has been changed.' };
          }
          const quoteResult = await jobLifecycleStore.getQuote({ actorId, jobId });
          if (!quoteResult.ok) return quoteResult;
          if (!quoteResult.quote || quoteResult.quote.status !== 'ACCEPTED') return fail('TRADES_JOB_ACCEPTED_QUOTE_REQUIRED');
          const scopeReference = readEntity(task, ['scope_reference', 'variation_id']) || quoteResult.quote.quoteId;
          if (scopeReference !== quoteResult.quote.quoteId) {
            const variations = await jobLifecycleStore.getVariations({ actorId, jobId });
            if (!variations.ok) return variations;
            if (!variations.variations.some((item) => item.variationId === scopeReference && item.status === 'ACCEPTED')) {
              return fail('TRADES_SUPPLIER_SCOPE_REFERENCE_NOT_ACCEPTED');
            }
          }
          const context = professionalWorkContext?.ok === true && professionalWorkContext.context
            ? professionalWorkContext.context : (professionalWorkContext || {});
          const workstreams = Array.isArray(context.activeProfessionalWork) ? context.activeProfessionalWork : [];
          const requestedWorkstream = readEntity(task, ['professional_work_reference', 'workstream_reference', 'workstream_id']);
          const candidates = requestedWorkstream
            ? workstreams.filter((item) => item.taskId === requestedWorkstream)
            : workstreams;
          if (candidates.length !== 1) return {
            ok: false,
            code: candidates.length ? 'TRADES_PROCUREMENT_WORKSTREAM_SELECTION_REQUIRED' : 'TRADES_PROCUREMENT_WORKSTREAM_REQUIRED',
            message: candidates.length
              ? 'You have more than one active Professional Work workspace. Please identify the exact workspace reference to attach this job’s procurement record. Nothing has been recorded.'
              : 'Please open or create your Professional Work workspace first. Trades procurement records are kept in that existing workspace, not in a duplicate back office.'
          };
          const work = await getTask(taskStore, actorId, candidates[0].taskId);
          if (!work.ok) return work;
          if (!work.task || work.task.actorId !== actorId ||
              work.task.capabilityId !== 'productivity.work_assistant' ||
              work.task.intent !== 'WORK_ASSISTANT' ||
              work.task.status !== 'PREPARED' ||
              work.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
              work.task.preparedActionRef?.actorId !== actorId) return fail('TRADES_PROCUREMENT_WORKSTREAM_NOT_OWNED');
          if (task.intent === 'TRADES_JOB_ASSIGN_CREW') {
            if (!professionalWork || typeof professionalWork.recordResource !== 'function') return fail('TRADES_PROFESSIONAL_RESOURCE_REGISTER_NOT_CONFIGURED');
            const memberName = readEntity(task, ['resource_name', 'team_member', 'subcontractor', 'person_name', 'title']);
            const role = readEntity(task, ['team_role', 'role']);
            const responsibility = readEntityValues(task, ['responsibility', 'description', 'notes'], 1200);
            const assignmentTypeText = readEntity(task, ['assignment_type', 'worker_type']);
            const assignmentType = assignmentTypeText ? assignmentTypeText.toUpperCase() : null;
            if (!memberName || !role || !assignmentType || !['EMPLOYEE','SUBCONTRACTOR','SELF'].includes(assignmentType)) {
              return { ok: false, code: 'TRADES_CREW_ASSIGNMENT_DETAILS_REQUIRED',
                message: 'Please provide the crew member or subcontractor name, their job role, and whether they are an employee, subcontractor or yourself. Nothing has been assigned.' };
            }
            const assignmentId = 'trades-crew-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
            const record = await professionalWork.recordResource({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              resourceId: assignmentId, name: memberName, resourceType: 'PERSON',
              projectReference: jobId, relatedReference: jobId, role, responsibility,
              assignmentStatus: 'ASSIGNED', assignmentType,
              notes: 'Private internal crew allocation for Trades job ' + jobId +
                '. No invitation, subcontract, external contact or payment was created.'
            });
            if (!record.ok) return record;
            result = { ok: true, assignment: record.entry, jobId, workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
            message = 'Recorded ' + memberName + ' as ' + role + ' on job ' + jobId +
              (responsibility ? '. Responsibility: ' + responsibility : '') +
              '. This is an internal assignment only; no invitation or subcontract was sent.';
            preparedActionRef = { kind: 'TRADES_JOB_CREW_ASSIGNED', jobId, assignmentId, workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_CREW_SUMMARY') {
            const crew = Array.isArray(work.task.resources)
              ? work.task.resources.filter((item) => item.relatedReference === jobId && item.assignmentStatus === 'ASSIGNED' && String(item.resourceId || '').startsWith('trades-crew-'))
              : [];
            result = { ok: true, jobId, crew, count: crew.length, verificationStatus: 'USER_REPORTED_NOT_INDEPENDENTLY_VERIFIED', externalActionsPerformed: false };
            message = crew.length
              ? 'Crew recorded for job ' + jobId + ': ' + crew.map((item) => item.name + ' — ' + (item.role || item.resourceType) +
                  ' (' + (item.assignmentType || 'TYPE_NOT_RECORDED') + ')' + (item.responsibility ? '; ' + item.responsibility : '')).join('; ') +
                '. These are provider-entered internal assignments, not verified attendance or accepted subcontract agreements.'
              : 'No crew assignments are recorded for job ' + jobId + '.';
            preparedActionRef = { kind: 'TRADES_JOB_CREW_SUMMARY', jobId, workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_SCHEDULE_CREW') {
            if (!professionalWork || typeof professionalWork.recordResource !== 'function') return fail('TRADES_PROFESSIONAL_RESOURCE_REGISTER_NOT_CONFIGURED');
            const memberName = readEntity(task, ['resource_name', 'team_member', 'person_name']);
            const workDate = readEntity(task, ['work_date', 'date']);
            const startTime = readEntity(task, ['start_time', 'starts_at', 'time']);
            const endTime = readEntity(task, ['end_time', 'ends_at']);
            const assignmentId = readEntity(task, ['crew_assignment_id', 'assignment_id']);
            const assignments = Array.isArray(work.task.resources)
              ? work.task.resources.filter((item) =>
                  item.relatedReference === jobId && item.assignmentStatus === 'ASSIGNED' &&
                  String(item.resourceId || '').startsWith('trades-crew-'))
              : [];
            const matchingAssignments = assignments.filter((item) =>
              assignmentId ? item.resourceId === assignmentId :
                memberName && String(item.name || '').trim().toLocaleLowerCase() === memberName.toLocaleLowerCase());
            if (!workDate || !/^\d{4}-\d{2}-\d{2}$/.test(workDate) ||
                !startTime || !/^\d{2}:\d{2}$/.test(startTime) ||
                !endTime || !/^\d{2}:\d{2}$/.test(endTime) ||
                matchingAssignments.length !== 1) {
              return { ok: false, code: 'TRADES_CREW_SCHEDULE_DETAILS_REQUIRED',
                message: matchingAssignments.length > 1
                  ? 'More than one crew assignment matches that name. Give the exact crew assignment reference.'
                  : 'Give the exact assigned crew member, work date, start time and end time. The person must already be assigned to this job. Nothing has been scheduled.' };
            }
            const startMs = Date.parse(workDate + 'T' + startTime + ':00+02:00');
            const endMs = Date.parse(workDate + 'T' + endTime + ':00+02:00');
            const nowMs = Number(now);
            if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || !Number.isFinite(nowMs) ||
                new Date(startMs + 2 * 60 * 60 * 1000).toISOString().slice(0, 10) !== workDate ||
                startMs <= nowMs || endMs <= startMs || endMs - startMs > 12 * 60 * 60 * 1000) {
              return { ok: false, code: 'TRADES_CREW_SCHEDULE_TIME_INVALID',
                message: 'The shift must be in the future, end after it starts, and be no longer than 12 hours. Nothing has been scheduled.' };
            }
            const period = workDate + 'T' + startTime + ':00+02:00/' + workDate + 'T' + endTime + ':00+02:00';
            const member = matchingAssignments[0];
            const shiftResources = work.task.resources || [];
            const cancelledShiftIds = new Set(shiftResources.filter((item) =>
              String(item.resourceId || '').startsWith('trades-shift-cancel-'))
              .map((item) => String(item.notes || '').match(/shiftId=([A-Za-z0-9_-]+)/)?.[1]).filter(Boolean));
            const scheduledShifts = shiftResources.filter((item) =>
              item.resourceId && String(item.resourceId).startsWith('trades-shift-') &&
              !String(item.resourceId).startsWith('trades-shift-cancel-') &&
              !cancelledShiftIds.has(item.resourceId) &&
              String(item.name || '').trim().toLocaleLowerCase() === String(member.name || '').trim().toLocaleLowerCase());
            const overlap = scheduledShifts.some((item) => {
              const parts = String(item.period || '').split('/');
              const priorStart = Date.parse(parts[0]), priorEnd = Date.parse(parts[1]);
              return Number.isFinite(priorStart) && Number.isFinite(priorEnd) &&
                priorStart < endMs && priorEnd > startMs;
            });
            if (overlap) return { ok: false, code: 'TRADES_CREW_SHIFT_OVERLAP',
              message: 'That crew member already has an overlapping shift recorded in this Professional Work workspace. Nothing has been scheduled.' };
            const durationHours = (endMs - startMs) / 3600000;
            const shiftId = 'trades-shift-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
            const savedShift = await professionalWork.recordResource({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              resourceId: shiftId, name: member.name, resourceType: 'PERSON',
              projectReference: jobId, relatedReference: jobId, role: member.role || 'Crew member',
              responsibility: member.responsibility || null, assignmentStatus: 'ASSIGNED',
              assignmentType: member.assignmentType, period, allocated: durationHours, unit: 'hours',
              notes: 'TRADES_CREW_SHIFT; assignmentId=' + member.resourceId +
                '; South Africa time (UTC+02:00). Internal plan only; availability and attendance are not verified.'
            });
            if (!savedShift.ok) return savedShift;
            result = { ok: true, shift: savedShift.entry, assignmentId: member.resourceId,
              jobId, durationHours, timezone: 'Africa/Johannesburg', availabilityVerified: false,
              attendanceVerified: false, externalActionsPerformed: false };
            message = 'Scheduled ' + member.name + ' for job ' + jobId + ' on ' + workDate +
              ' from ' + startTime + ' to ' + endTime + ' South African time (' +
              durationHours + ' hours). This is an internal work plan only; live availability, acceptance and attendance are not confirmed.';
            preparedActionRef = { kind: 'TRADES_JOB_SHIFT_SCHEDULED', jobId,
              assignmentId: member.resourceId, shiftId, workstreamTaskId: work.task.taskId,
              externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_CREW_SCHEDULE_SUMMARY') {
            const resourceEntries = Array.isArray(work.task.resources) ? work.task.resources : [];
            const cancelledShiftIds = new Set(resourceEntries.filter((item) =>
              String(item.resourceId || '').startsWith('trades-shift-cancel-'))
              .map((item) => String(item.notes || '').match(/shiftId=([A-Za-z0-9_-]+)/)?.[1]).filter(Boolean));
            const shifts = resourceEntries.filter((item) =>
              item.relatedReference === jobId && String(item.resourceId || '').startsWith('trades-shift-') &&
              !String(item.resourceId).startsWith('trades-shift-cancel-') && !cancelledShiftIds.has(item.resourceId));
            result = { ok: true, jobId, shifts, count: shifts.length,
              timezone: 'Africa/Johannesburg', availabilityVerified: false,
              attendanceVerified: false, externalActionsPerformed: false };
            message = shifts.length
              ? 'Internal crew schedule for job ' + jobId + ': ' + shifts.map((item) =>
                  item.name + ' — ' + String(item.period || '').replace('/', ' to ') +
                  ' (' + (item.allocated || 0) + ' hours)').join('; ') +
                '. Times are South African time. This plan does not confirm live availability or attendance.'
              : 'No crew shifts are scheduled for job ' + jobId + '.';
            preparedActionRef = { kind: 'TRADES_JOB_CREW_SCHEDULE_SUMMARY', jobId,
              workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_CANCEL_CREW_SHIFT') {
            if (!professionalWork || typeof professionalWork.recordResource !== 'function') return fail('TRADES_PROFESSIONAL_RESOURCE_REGISTER_NOT_CONFIGURED');
            const shiftId = readEntity(task, ['shift_reference', 'shift_id', 'crew_shift_id']);
            const entries = Array.isArray(work.task.resources) ? work.task.resources : [];
            const cancelledShiftIds = new Set(entries.filter((item) =>
              String(item.resourceId || '').startsWith('trades-shift-cancel-'))
              .map((item) => String(item.notes || '').match(/shiftId=([A-Za-z0-9_-]+)/)?.[1]).filter(Boolean));
            const target = entries.find((item) => item.resourceId === shiftId &&
              String(item.resourceId || '').startsWith('trades-shift-') &&
              !String(item.resourceId).startsWith('trades-shift-cancel-') &&
              item.relatedReference === jobId && !cancelledShiftIds.has(item.resourceId));
            if (!shiftId || !target) return { ok: false, code: 'TRADES_CREW_SHIFT_NOT_FOUND_OR_ALREADY_CANCELLED',
              message: 'Give the exact active shift reference for this job. No schedule record was changed.' };
            const cancellationId = 'trades-shift-cancel-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
            const savedCancellation = await professionalWork.recordResource({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              resourceId: cancellationId, name: target.name, resourceType: 'OTHER',
              projectReference: jobId, relatedReference: jobId, period: target.period,
              notes: 'TRADES_CREW_SHIFT_CANCELLED; shiftId=' + shiftId +
                '; cancellation recorded by provider. Original shift retained for audit history.'
            });
            if (!savedCancellation.ok) return savedCancellation;
            result = { ok: true, jobId, shiftId, cancellation: savedCancellation.entry,
              originalShiftRetained: true, externalActionsPerformed: false };
            message = 'Cancelled the internal crew shift for ' + target.name + ' on job ' + jobId +
              '. The original schedule record remains in history. No crew member was notified.';
            preparedActionRef = { kind: 'TRADES_JOB_SHIFT_CANCELLED', jobId, shiftId,
              workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_ALLOCATE_CREW_TASK') {
            if (!professionalWork || typeof professionalWork.recordAction !== 'function') return fail('TRADES_PROFESSIONAL_ACTION_REGISTER_NOT_CONFIGURED');
            const shiftId = readEntity(task, ['shift_reference', 'shift_id', 'crew_shift_id']);
            const description = readEntityValues(task, ['work_description', 'task_description', 'description', 'work_item'], 1800);
            const entries = Array.isArray(work.task.resources) ? work.task.resources : [];
            const cancelledShiftIds = new Set(entries.filter((item) =>
              String(item.resourceId || '').startsWith('trades-shift-cancel-'))
              .map((item) => String(item.notes || '').match(/shiftId=([A-Za-z0-9_-]+)/)?.[1]).filter(Boolean));
            const shift = entries.find((item) => item.resourceId === shiftId &&
              String(item.resourceId || '').startsWith('trades-shift-') &&
              !String(item.resourceId).startsWith('trades-shift-cancel-') &&
              item.relatedReference === jobId && !cancelledShiftIds.has(item.resourceId));
            const assignmentId = shift && String(shift.notes || '').match(/assignmentId=([A-Za-z0-9_-]+)/)?.[1];
            const assignment = entries.find((item) => item.resourceId === assignmentId &&
              String(item.resourceId || '').startsWith('trades-crew-') &&
              item.relatedReference === jobId && item.assignmentStatus === 'ASSIGNED');
            if (!shiftId || !shift || !assignment || !description) return {
              ok: false, code: 'TRADES_CREW_TASK_ALLOCATION_DETAILS_REQUIRED',
              message: 'Give the exact active crew shift reference and the work to be done. The shift must belong to a currently assigned crew member on this job. Nothing was allocated.'
            };
            const shiftParts = String(shift.period || '').split('/');
            const dueAt = shiftParts.length === 2 ? Date.parse(shiftParts[1]) : NaN;
            if (!Number.isFinite(dueAt)) return fail('TRADES_CREW_SHIFT_PERIOD_INVALID');
            const actionId = 'trades-crew-work-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
            const savedAction = await professionalWork.recordAction({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              actionId, description, owner: assignment.name, ownerReference: assignment.resourceId,
              relatedReference: jobId, scheduleReference: shiftId, dueAt,
              priority: 'NORMAL', status: 'OPEN', dependencyIds: []
            });
            if (!savedAction.ok) return savedAction;
            result = { ok: true, jobId, action: savedAction.entry, crewAssignmentId: assignment.resourceId,
              shiftId, externalActionsPerformed: false };
            message = 'Allocated this work to ' + assignment.name + ' for the scheduled shift on job ' + jobId +
              ': ' + description + '. It is recorded as an internal open work item; no notification was sent.';
            preparedActionRef = { kind: 'TRADES_JOB_CREW_TASK_ALLOCATED', jobId, actionId,
              crewAssignmentId: assignment.resourceId, shiftId, workstreamTaskId: work.task.taskId,
              externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_CREW_TASK_SUMMARY') {
            const actions = Array.isArray(work.task.actions) ? work.task.actions.filter((item) =>
              item.relatedReference === jobId && String(item.actionId || '').startsWith('trades-crew-work-')) : [];
            result = { ok: true, jobId, actions, count: actions.length, externalActionsPerformed: false };
            message = actions.length
              ? 'Crew work allocations for job ' + jobId + ': ' + actions.map((item) =>
                  item.owner + ' — ' + item.description + ' (' + item.status + ')').join('; ') +
                '. These are internal assignments, not proof of acceptance or completion.'
              : 'No individual crew work items are allocated to job ' + jobId + '.';
            preparedActionRef = { kind: 'TRADES_JOB_CREW_TASK_SUMMARY', jobId,
              workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_RECORD_CUSTOMER_INVOICE') {
            if (!professionalWork || typeof professionalWork.recordBilling !== 'function') return fail('TRADES_PROFESSIONAL_BILLING_NOT_CONFIGURED');
            const amountText = readEntity(task, ['amount', 'invoice_amount', 'total']);
            const currency = readEntity(task, ['currency']);
            const dueDate = readEntity(task, ['due_date', 'invoice_due_date']);
            const title = readEntity(task, ['title', 'description']) || 'Customer invoice draft for Trades job ' + jobId;
            const invoiceReference = readEntity(task, ['invoice_reference', 'invoice_number']) ||
              'trades-customer-invoice-ref-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-32);
            const amount = Number(amountText);
            if (!amountText || !Number.isFinite(amount) || amount <= 0 ||
                !/^[A-Za-z]{3}$/.test(currency) || !dueDate ||
                !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
              return { ok: false, code: 'TRADES_CUSTOMER_INVOICE_DETAILS_REQUIRED',
                message: 'Give the exact invoice amount, three-letter currency, and due date (YYYY-MM-DD). The amount will not be inferred from the quote. Nothing was drafted.' };
            }
            const billing = Array.isArray(work.task.billingRecords) ? work.task.billingRecords : [];
            if (billing.some((item) => item.relatedReference === jobId &&
                item.billingType === 'INVOICE_DRAFT' && item.invoiceReference === invoiceReference)) {
              return { ok: false, code: 'TRADES_CUSTOMER_INVOICE_REFERENCE_ALREADY_USED',
                message: 'That invoice reference is already used for this job. Give a different exact invoice reference. Nothing new was drafted.' };
            }
            const recordId = 'trades-customer-invoice-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
            const taxText = readEntity(task, ['tax_amount', 'vat_amount']);
            const taxAmount = taxText ? Number(taxText) : null;
            const draft = await professionalWork.recordBilling({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              recordId, billingType: 'INVOICE_DRAFT', title, invoiceReference, amount,
              taxAmount, currency: currency.toUpperCase(), dueDate, relatedReference: jobId,
              notes: 'Trades job customer invoice draft. Job reference=' + jobId +
                '; accepted quote reference=' + quoteResult.quote.quoteId +
                '. User-entered amount; not issued, tax-validated or independently verified.'
            });
            if (!draft.ok) return draft;
            result = { ok: true, invoice: draft.entry, jobId, issued: false,
              taxValidated: false, externalActionsPerformed: false };
            message = 'Saved customer invoice draft ' + invoiceReference + ' for job ' + jobId +
              ' for ' + currency.toUpperCase() + ' ' + amount.toFixed(2) +
              ', due ' + dueDate + '. It has not been issued or sent, and no payment was collected.';
            preparedActionRef = { kind: 'TRADES_JOB_CUSTOMER_INVOICE_DRAFTED', jobId,
              invoiceRecordId: recordId, invoiceReference, workstreamTaskId: work.task.taskId,
              externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_RECORD_CUSTOMER_PAYMENT') {
            if (!professionalWork || typeof professionalWork.recordBilling !== 'function') return fail('TRADES_PROFESSIONAL_BILLING_NOT_CONFIGURED');
            const invoiceReference = readEntity(task, ['invoice_reference', 'invoice_number']);
            const amountText = readEntity(task, ['amount', 'payment_amount']);
            const currency = readEntity(task, ['currency']);
            const paymentReference = readEntity(task, ['payment_reference', 'transaction_reference', 'reference']);
            const amount = Number(amountText);
            const billing = Array.isArray(work.task.billingRecords) ? work.task.billingRecords : [];
            const invoice = billing.find((item) => item.relatedReference === jobId &&
              item.billingType === 'INVOICE_DRAFT' && item.invoiceReference === invoiceReference);
            if (!invoiceReference || !invoice || !amountText || !Number.isFinite(amount) || amount <= 0 ||
                !/^[A-Za-z]{3}$/.test(currency) || String(invoice.currency).toUpperCase() !== currency.toUpperCase()) {
              return { ok: false, code: 'TRADES_CUSTOMER_PAYMENT_DETAILS_INVALID',
                message: 'Give the exact saved customer invoice reference, payment amount and matching currency. No payment was processed or recorded.' };
            }
            const priorPayments = billing.filter((item) => item.relatedReference === jobId &&
              item.billingType === 'PAYMENT_RECEIPT' && item.invoiceReference === invoiceReference &&
              String(item.currency).toUpperCase() === currency.toUpperCase());
            const alreadyReported = priorPayments.reduce((sum, item) => sum + Number(item.amount || 0), 0);
            if (alreadyReported + amount > Number(invoice.amount) + 0.000001) {
              return { ok: false, code: 'TRADES_CUSTOMER_PAYMENT_EXCEEDS_INVOICE',
                message: 'That payment would make user-reported receipts exceed the invoice amount. Check the figures first. Nothing was recorded.' };
            }
            const recordId = 'trades-customer-payment-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
            const receipt = await professionalWork.recordBilling({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              recordId, billingType: 'PAYMENT_RECEIPT',
              title: 'User-reported customer payment for Trades job ' + jobId,
              invoiceReference, amount, currency: currency.toUpperCase(), paymentReference,
              relatedReference: jobId,
              notes: 'User-reported payment receipt only. Not independently verified, bank-reconciled or confirmed as cleared.'
            });
            if (!receipt.ok) return receipt;
            result = { ok: true, receipt: receipt.entry, jobId, invoiceReference,
              totalPreviouslyReported: alreadyReported, totalNowReported: alreadyReported + amount,
              paymentReconciled: false, externalActionsPerformed: false };
            message = 'Recorded a user-reported payment of ' + currency.toUpperCase() + ' ' +
              amount.toFixed(2) + ' against invoice ' + invoiceReference +
              '. It has not been bank-reconciled or confirmed as cleared.';
            preparedActionRef = { kind: 'TRADES_JOB_CUSTOMER_PAYMENT_RECORDED', jobId,
              invoiceReference, paymentRecordId: recordId, workstreamTaskId: work.task.taskId,
              externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_BILLING_SUMMARY') {
            const billing = Array.isArray(work.task.billingRecords) ? work.task.billingRecords : [];
            const invoices = billing.filter((item) => item.relatedReference === jobId && item.billingType === 'INVOICE_DRAFT');
            const payments = billing.filter((item) => item.relatedReference === jobId && item.billingType === 'PAYMENT_RECEIPT');
            const summary = invoices.map((invoice) => {
              const receipts = payments.filter((item) => item.invoiceReference === invoice.invoiceReference &&
                String(item.currency).toUpperCase() === String(invoice.currency).toUpperCase());
              const reportedPaid = receipts.reduce((sum, item) => sum + Number(item.amount || 0), 0);
              return { invoiceReference: invoice.invoiceReference, amount: invoice.amount,
                currency: invoice.currency, dueDate: invoice.dueDate, status: invoice.status,
                issued: invoice.invoiceIssued === true, userReportedPayments: reportedPaid,
                userReportedBalance: Math.max(0, Number(invoice.amount) - reportedPaid),
                paymentReconciled: false };
            });
            result = { ok: true, jobId, invoices: summary, unallocatedPayments:
              payments.filter((item) => !invoices.some((invoice) => invoice.invoiceReference === item.invoiceReference)),
              paymentVerification: 'NOT_INDEPENDENTLY_VERIFIED', externalActionsPerformed: false };
            message = summary.length
              ? 'Billing records for job ' + jobId + ': ' + summary.map((item) =>
                  'invoice ' + item.invoiceReference + ' — ' + item.currency + ' ' + item.amount +
                  '; user-reported payments ' + item.userReportedPayments +
                  '; user-reported balance ' + item.userReportedBalance + '; ' + item.status).join('; ') +
                '. These are draft and user-reported figures only; invoices have not been issued and payments are not reconciled.'
              : 'No customer invoice drafts are recorded for job ' + jobId + '.';
            preparedActionRef = { kind: 'TRADES_JOB_BILLING_SUMMARY', jobId,
              workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_CREATE_HANDOVER') {
            if (!professionalWork || typeof professionalWork.createHandover !== 'function' ||
                typeof professionalWork.saveWorkProduct !== 'function') return fail('TRADES_PROFESSIONAL_HANDOVER_NOT_CONFIGURED');
            if (owned.job.status !== 'COMPLETED') return {
              ok: false, code: 'TRADES_JOB_COMPLETION_ACCEPTANCE_REQUIRED',
              message: 'The customer must accept the submitted completion before a final handover is drafted. Nothing was changed.'
            };
            const recipient = readEntity(task, ['recipient', 'customer_name', 'client_name']);
            const summary = readEntityValues(task, ['handover_summary', 'summary', 'description'], 5000);
            const openItems = readEntityValues(task, ['open_items', 'outstanding_items'], 3000).split('\n').filter(Boolean);
            const risks = readEntityValues(task, ['risks', 'warnings'], 2000).split('\n').filter(Boolean);
            if (!recipient || !summary) return {
              ok: false, code: 'TRADES_HANDOVER_DETAILS_REQUIRED',
              message: 'Give the customer or recipient and the handover summary. Include any outstanding items or warnings if applicable. Nothing was drafted.'
            };
            const handoverId = 'trades-handover-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
            const productId = 'trades-handover-doc-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
            const handover = await professionalWork.createHandover({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              handoverId, recipient, summary, productId, productVersion: 1,
              openItems, risks, references: [jobId, quoteResult.quote.quoteId]
            });
            if (!handover.ok) return handover;
            const saved = await professionalWork.saveWorkProduct({
              actorId, taskId: work.task.taskId, expectedVersion: handover.task.version,
              productId, title: 'Trades job handover — ' + jobId, type: 'HANDOVER',
              content: summary, lifecycleStageId: 'delivery',
              requestContext: [{ description: 'Trades job ' + jobId + '; accepted quote ' + quoteResult.quote.quoteId }]
            });
            if (!saved.ok) return saved;
            result = { ok: true, handover: handover.entry, workProduct: saved.entry,
              jobId, delivered: false, externalActionsPerformed: false };
            message = 'Saved the handover draft for job ' + jobId +
              '. It has not been sent to the customer or marked delivered.';
            preparedActionRef = { kind: 'TRADES_JOB_HANDOVER_DRAFTED', jobId, handoverId,
              productId, workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_RECORD_FOLLOWUP') {
            if (!professionalWork || typeof professionalWork.recordClientInteraction !== 'function') return fail('TRADES_PROFESSIONAL_CLIENT_RECORDS_NOT_CONFIGURED');
            if (!['COMPLETED', 'DISPUTED'].includes(owned.job.status)) return {
              ok: false, code: 'TRADES_JOB_COMPLETION_OR_DISPUTE_REQUIRED',
              message: 'After-service follow-up can be recorded once the job is completed or disputed. Nothing was recorded.'
            };
            const followUpDate = readEntity(task, ['follow_up_date', 'due_date']);
            const nextFollowUp = readEntityValues(task, ['next_follow_up', 'follow_up_action', 'description'], 1000);
            const summary = readEntityValues(task, ['summary', 'notes', 'description'], 3000);
            const channel = (readEntity(task, ['channel']) || 'WHATSAPP').toUpperCase();
            if (!followUpDate || !/^\d{4}-\d{2}-\d{2}$/.test(followUpDate) || !nextFollowUp || !summary ||
                !['PHONE', 'EMAIL', 'WHATSAPP', 'VIDEO', 'IN_PERSON', 'OTHER', 'NOT_STATED'].includes(channel)) {
              return { ok: false, code: 'TRADES_FOLLOWUP_DETAILS_REQUIRED',
                message: 'Give the follow-up date, what needs to happen, a short record of the follow-up context, and a valid contact channel. No reminder or message was sent.' };
            }
            const interactionId = 'trades-followup-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
            const recorded = await professionalWork.recordClientInteraction({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              interactionId, interactionType: 'SERVICE_NOTE', channel, direction: 'INTERNAL',
              clientReference: jobId, interactionDate: new Date(now).toISOString().slice(0, 10),
              summary, nextFollowUp, followUpDate, consentStatus: 'NOT_RECORDED',
              status: 'USER_RECORDED', provenance: 'TRADES_AFTER_SERVICE_FOLLOWUP_USER_RECORDED',
              verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED'
            });
            if (!recorded.ok) return recorded;
            result = { ok: true, followUp: recorded.entry, jobId,
              reminderScheduled: false, customerContacted: false, externalActionsPerformed: false };
            message = 'Recorded the after-service follow-up for job ' + jobId +
              ' for ' + followUpDate + '. No reminder was scheduled and the customer was not contacted.';
            preparedActionRef = { kind: 'TRADES_JOB_FOLLOWUP_RECORDED', jobId, interactionId,
              workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_RECORD_LABOUR') {
            if (!professionalWork || typeof professionalWork.recordServiceActivity !== 'function') return fail('TRADES_PROFESSIONAL_TIME_TRACKING_NOT_CONFIGURED');
            const workDate = readEntity(task, ['work_date', 'date']);
            const minutesText = readEntity(task, ['duration_minutes']);
            const hoursText = readEntity(task, ['hours']);
            const durationMinutes = minutesText ? Number(minutesText) : hoursText ? Number(hoursText) * 60 : NaN;
            const rateText = readEntity(task, ['hourly_rate', 'rate']);
            const hourlyRate = rateText ? Number(rateText.replace(/^(?:R|ZAR)\s*/i, '').replace(/,/g, '').trim()) : NaN;
            const currencyText = readEntity(task, ['currency']);
            const currency = /^(?:R|ZAR)$/i.test(currencyText) ? 'ZAR' : currencyText.toUpperCase();
            const title = readEntity(task, ['title', 'description']) || 'Labour on Trades job ' + jobId;
            if (!workDate || !/^\d{4}-\d{2}-\d{2}$/.test(workDate) ||
                !Number.isFinite(durationMinutes) || durationMinutes <= 0 || durationMinutes > 1440 ||
                !Number.isFinite(hourlyRate) || hourlyRate < 0 || !/^[A-Z]{3}$/.test(currency)) {
              return { ok: false, code: 'TRADES_JOB_LABOUR_DETAILS_REQUIRED',
                message: 'Provide the exact work date, duration (hours or minutes), hourly labour rate and currency. Nothing has been recorded.' };
            }
            const activityId = 'trades-labour-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
            const activity = await professionalWork.recordServiceActivity({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              activityId, activityType: 'TIME_ENTRY', title, relatedReference: jobId,
              workDate, durationMinutes, hourlyRate, currency, billingStatus: 'UNCLASSIFIED',
              notes: 'Provider-entered labour time and rate linked to Trades job ' + jobId +
                '. Not independently verified. ' + (readEntityValues(task, ['notes'], 1200) || '')
            });
            if (!activity.ok) return activity;
            const labourCost = durationMinutes / 60 * hourlyRate;
            result = { ok: true, activity: activity.entry, jobId, labourCost, currency,
              workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
            message = 'Recorded ' + (durationMinutes / 60) + ' labour hours on job ' + jobId +
              ' at ' + currency + ' ' + hourlyRate + ' per hour. Recorded labour cost: ' +
              currency + ' ' + labourCost.toFixed(2) +
              '. This is your own time and rate entry, not independently verified.';
            preparedActionRef = { kind: 'TRADES_JOB_LABOUR_RECORDED', jobId,
              activityId, workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_RECORD_EXPENSE') {
            if (!professionalWork || typeof professionalWork.recordFinancialEntry !== 'function') return fail('TRADES_PROFESSIONAL_FINANCIAL_RECORDS_NOT_CONFIGURED');
            const amountText = readEntity(task, ['amount']);
            const amount = amountText ? Number(amountText.replace(/^(?:R|ZAR)\s*/i, '').replace(/,/g, '').trim()) : NaN;
            const currencyText = readEntity(task, ['currency']);
            const currency = /^(?:R|ZAR)$/i.test(currencyText) ? 'ZAR' : currencyText.toUpperCase();
            const title = readEntity(task, ['title', 'description']);
            const category = readEntity(task, ['category']) || 'TRADES_JOB_EXPENSE';
            if (!title || !Number.isFinite(amount) || amount < 0 || !/^[A-Z]{3}$/.test(currency)) {
              return { ok: false, code: 'TRADES_JOB_EXPENSE_DETAILS_REQUIRED',
                message: 'Provide the expense description, exact amount and currency. Nothing has been recorded.' };
            }
            const entryId = 'trades-expense-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
            const expense = await professionalWork.recordFinancialEntry({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              entryId, entryType: 'ACTUAL', description: title, amount, currency,
              category, reference: jobId, counterparty: readEntity(task, ['counterparty', 'supplier']) || null,
              notes: 'Provider-reported job expense for Trades job ' + jobId +
                '. Not independently verified. ' + (readEntityValues(task, ['notes'], 1200) || '')
            });
            if (!expense.ok) return expense;
            result = { ok: true, expense: expense.entry, jobId, externalActionsPerformed: false };
            message = 'Recorded ' + currency + ' ' + amount + ' as a user-reported expense for job ' +
              jobId + '. It has not been independently verified.';
            preparedActionRef = { kind: 'TRADES_JOB_EXPENSE_RECORDED', jobId,
              entryId, workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_JOB_PROFITABILITY_SUMMARY') {
            const procurementRecords = Array.isArray(work.task.preparedActionRef.procurementRecords)
              ? work.task.preparedActionRef.procurementRecords.filter((item) => item.relatedReference === jobId)
              : [];
            const labourEntries = Array.isArray(work.task.preparedActionRef.serviceActivities)
              ? work.task.preparedActionRef.serviceActivities.filter((item) =>
                  item.activityType === 'TIME_ENTRY' && item.relatedReference === jobId)
              : [];
            const financialEntries = Array.isArray(work.task.preparedActionRef.financialEntries)
              ? work.task.preparedActionRef.financialEntries.filter((item) => item.reference === jobId)
              : [];
            const variationsResult = await jobLifecycleStore.getVariations({ actorId, jobId });
            if (!variationsResult.ok) return variationsResult;
            const acceptedVariations = (variationsResult.variations || []).filter((item) => item.status === 'ACCEPTED');
            const scopeIds = new Set([quoteResult.quote.quoteId, ...acceptedVariations.map((item) => item.variationId)]);
            const scopedProcurement = procurementRecords.filter((item) => scopeIds.has(item.scopeReference));
            const sumByCurrency = (entries, amountOf) => {
              const totals = {};
              for (const entry of entries) {
                const currency = String(entry.currency || '').toUpperCase();
                const amount = amountOf(entry);
                if (/^[A-Z]{3}$/.test(currency) && Number.isFinite(amount)) totals[currency] = (totals[currency] || 0) + amount;
              }
              return totals;
            };
            const labourMinutes = labourEntries.reduce((sum, item) => sum + (Number(item.durationMinutes) || 0), 0);
            const labourCostByCurrency = sumByCurrency(labourEntries.filter((item) =>
              item.hourlyRate != null && Number.isFinite(Number(item.hourlyRate)) && item.currency),
              (item) => Number(item.durationMinutes) / 60 * Number(item.hourlyRate));
            const labourUncostedMinutes = labourEntries.filter((item) =>
              item.hourlyRate == null || !Number.isFinite(Number(item.hourlyRate)) || !item.currency)
              .reduce((sum, item) => sum + (Number(item.durationMinutes) || 0), 0);
            const invoices = scopedProcurement.filter((item) => item.procurementType === 'INVOICE_RECORD');
            const purchaseOrders = scopedProcurement.filter((item) => item.procurementType === 'PURCHASE_ORDER_DRAFT');
            const invoicesByPo = new Map();
            for (const invoice of invoices) {
              const match = String(invoice.notes || '').match(/purchaseOrderDraftId=([A-Za-z0-9_-]+)/);
              if (!match) continue;
              if (!invoicesByPo.has(match[1])) invoicesByPo.set(match[1], []);
              invoicesByPo.get(match[1]).push(invoice);
            }
            const openPurchaseOrders = purchaseOrders.map((po) => {
              const linkedInvoices = invoicesByPo.get(po.recordId) || [];
              const sameCurrencyInvoiced = linkedInvoices
                .filter((item) => String(item.currency || '').toUpperCase() === String(po.currency || '').toUpperCase())
                .reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
              return { ...po, amount: Math.max(0, Number(po.amount) - sameCurrencyInvoiced) };
            }).filter((po) => po.amount > 0);
            const supplierInvoicePoMismatchCount = purchaseOrders.filter((po) => {
              const linkedInvoices = invoicesByPo.get(po.recordId) || [];
              if (!linkedInvoices.length) return false;
              const invoiceTotal = linkedInvoices.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
              return linkedInvoices.some((item) =>
                String(item.currency || '').toUpperCase() !== String(po.currency || '').toUpperCase()) ||
                invoiceTotal !== Number(po.amount);
            }).length;
            const supplierInvoicedByCurrency = sumByCurrency(invoices, (item) => Number(item.amount));
            const supplierCommittedByCurrency = sumByCurrency(openPurchaseOrders, (item) => Number(item.amount));
            const actualExpenses = financialEntries.filter((item) => item.entryType === 'ACTUAL');
            const commitments = financialEntries.filter((item) => item.entryType === 'COMMITMENT');
            const expensesByCurrency = sumByCurrency(actualExpenses, (item) => Number(item.amount));
            const commitmentsByCurrency = sumByCurrency(commitments, (item) => Number(item.amount));
            const acceptedVariationAdjustmentZar = acceptedVariations.reduce((sum, item) =>
              sum + (Number(item.variation?.priceDeltaCents) || 0), 0) / 100;
            const fmt = (totals) => Object.keys(totals).sort().map((currency) =>
              currency + ' ' + totals[currency].toFixed(2)).join(', ') || 'none recorded';
            const labourText = fmt(labourCostByCurrency);
            const supplierInvoiceText = fmt(supplierInvoicedByCurrency);
            const supplierCommitmentText = fmt(supplierCommittedByCurrency);
            const expenseText = fmt(expensesByCurrency);
            const commitmentText = fmt(commitmentsByCurrency);
            result = { ok: true, jobId, workstreamTaskId: work.task.taskId,
              labourHours: labourMinutes / 60, labourCostByCurrency,
              labourUncostedHours: labourUncostedMinutes / 60,
              supplierInvoicedByCurrency, unInvoicedPurchaseOrdersByCurrency: supplierCommittedByCurrency,
              supplierInvoicePoMismatchCount, otherActualExpensesByCurrency: expensesByCurrency, otherCommitmentsByCurrency: commitmentsByCurrency,
              acceptedVariationAdjustmentZar, acceptedVariationCount: acceptedVariations.length,
              baseQuoteRevenue: null, profitability: null,
              revenueStatus: 'NOT_STRUCTURED_IN_ACCEPTED_QUOTE',
              verificationStatus: 'USER_REPORTED_INPUTS_NOT_INDEPENDENTLY_VERIFIED',
              externalActionsPerformed: false };
            message = 'Job cost summary for ' + jobId + ': labour ' + (labourMinutes / 60).toFixed(2) +
              ' hours; labour cost ' + labourText + '; supplier invoices ' + supplierInvoiceText +
              '; remaining purchase-order commitment ' + supplierCommitmentText +
              '; supplier invoice/PO mismatches ' + supplierInvoicePoMismatchCount +
              '; other reported actual expenses ' + expenseText +
              '; other recorded commitments ' + commitmentText +
              '; accepted variation price adjustments ZAR ' + acceptedVariationAdjustmentZar.toFixed(2) +
              '. Amounts remain separated by currency. The accepted quote stores its customer price as free text, so revenue, profit and margin cannot yet be calculated reliably. These are user-entered records, not verified accounts or tax figures.';
            preparedActionRef = { kind: 'TRADES_JOB_PROFITABILITY_SUMMARY', jobId,
              workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_SUPPLIER_RFQ_PREPARE') {
            if (!professionalWork || typeof professionalWork.recordProcurement !== 'function') return fail('TRADES_PROFESSIONAL_PROCUREMENT_NOT_CONFIGURED');
            const title = readEntity(task, ['title', 'materials', 'material', 'item']);
            const description = readEntityValues(task, ['description', 'specification', 'materials', 'notes'], 2800);
            const quantityText = readEntity(task, ['quantity']);
            const normalizedQuantity = quantityText ? quantityText.replace(/,/g, '').trim() : '';
            if (normalizedQuantity && !/^\d{1,8}(?:\.\d{1,3})?$/.test(normalizedQuantity)) return fail('TRADES_SUPPLIER_RFQ_QUANTITY_INVALID');
            const quantity = normalizedQuantity ? Number(normalizedQuantity) : null;
            const unit = readEntity(task, ['unit', 'capacity_unit']) || null;
            const rfqId = 'trades-rfq-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-48);
            const record = await professionalWork.recordProcurement({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              recordId: rfqId, procurementId: rfqId, procurementType: 'REQUISITION',
              title, description: description || null, quantity, unit,
              scopeReference, relatedReference: jobId, status: 'DRAFT',
              notes: 'RFQ draft only. No supplier has been contacted, no RFQ distributed and no purchase authorised.'
            });
            if (!record.ok) return record;
            result = { ok: true, rfqId, requisition: record.entry, workstreamTaskId: work.task.taskId,
              jobId, privateToProvider: true, externalActionsPerformed: false };
            message = 'Supplier RFQ draft ' + rfqId + ' saved for job ' + jobId +
              '. Requirements: ' + title + (description ? '. ' + description : '') +
              (quantity == null ? '' : '. Quantity: ' + quantity + (unit ? ' ' + unit : '')) +
              '. This is not sent to any supplier. Review the specification and arrange supplier contact through an authorised channel.';
            preparedActionRef = { kind: 'TRADES_SUPPLIER_RFQ_PREPARED', jobId, rfqId,
              scopeReference, workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_SUPPLIER_RFQ_RECORD_RESPONSE') {
            if (!professionalWork || typeof professionalWork.recordProcurement !== 'function') return fail('TRADES_PROFESSIONAL_PROCUREMENT_NOT_CONFIGURED');
            const rfqId = readEntity(task, ['rfq_reference', 'procurement_id', 'rfq_id']);
            const supplier = readEntity(task, ['supplier', 'supplier_name']);
            const title = readEntity(task, ['title', 'item', 'material']);
            const amountText = readEntity(task, ['amount', 'price', 'quoted_amount']);
            const normalizedAmount = amountText ? amountText.replace(/^(?:R|ZAR)\s*/i, '').replace(/,/g, '').trim() : '';
            if (!rfqId || !supplier || !title || !normalizedAmount || !/^\d{1,10}(?:\.\d{1,2})?$/.test(normalizedAmount)) {
              return { ok: false, code: 'TRADES_SUPPLIER_RFQ_RESPONSE_DETAILS_REQUIRED',
                message: 'Give the exact RFQ reference, supplier name, quoted item or package, total amount and currency. No response has been recorded.' };
            }
            const rfq = (work.task.preparedActionRef.procurementRecords || []).find((item) =>
              item.procurementId === rfqId && item.recordId === rfqId &&
              item.procurementType === 'REQUISITION' && item.relatedReference === jobId &&
              item.scopeReference === scopeReference);
            if (!rfq) return fail('TRADES_SUPPLIER_RFQ_REFERENCE_NOT_FOUND');
            const amount = Number(normalizedAmount);
            const currencyText = readEntity(task, ['currency']);
            const currency = (currencyText || (/^(?:R|ZAR)\s*/i.test(amountText) ? 'ZAR' : '')).toUpperCase();
            if (!/^[A-Z]{3}$/.test(currency) || !Number.isFinite(amount) || amount < 0) {
              return { ok: false, code: 'TRADES_SUPPLIER_RFQ_RESPONSE_AMOUNT_INVALID',
                message: 'Give the quotation currency explicitly (for example ZAR or R). No response has been recorded.' };
            }
            const quantityText = readEntity(task, ['quantity']);
            const quantity = quantityText ? Number(quantityText.replace(/,/g, '').trim()) : null;
            const responseUnit = readEntity(task, ['unit', 'capacity_unit']) || rfq.unit || null;
            if (quantityText && (!Number.isFinite(quantity) || quantity <= 0)) return fail('TRADES_SUPPLIER_RFQ_RESPONSE_QUANTITY_INVALID');
            if (rfq.quantity != null && (quantity !== rfq.quantity || responseUnit !== rfq.unit)) {
              return { ok: false, code: 'TRADES_SUPPLIER_RFQ_RESPONSE_QUANTITY_MISMATCH',
                message: 'The supplier response quantity and unit must match the RFQ before it can be compared. No response has been recorded.' };
            }
            const responseRecord = await professionalWork.recordProcurement({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              recordId: 'trades-rfq-response-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40),
              procurementId: rfqId, procurementType: 'QUOTATION', title, supplier, amount, currency,
              quantity, unit: responseUnit,
              description: readEntityValues(task, ['description', 'specification', 'delivery_terms', 'validity'], 2500) || null,
              scopeReference, relatedReference: jobId, status: 'RECEIVED',
              notes: 'Provider-recorded supplier response received outside mrAI. Supplier, quotation, VAT, stock and delivery are not independently verified.'
            });
            if (!responseRecord.ok) return responseRecord;
            result = { ok: true, rfqId, quotation: responseRecord.entry, workstreamTaskId: work.task.taskId,
              jobId, privateToProvider: true, externalActionsPerformed: false };
            message = 'Supplier quotation from ' + supplier + ' recorded against RFQ ' + rfqId +
              ': ' + currency + ' ' + amount + '. It was entered by you from a response received outside mrAI; it has not been independently verified and has not been accepted or ordered.';
            preparedActionRef = { kind: 'TRADES_SUPPLIER_RFQ_RESPONSE', jobId, rfqId,
              procurementRecordId: responseRecord.entry.recordId, workstreamTaskId: work.task.taskId,
              externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_SUPPLIER_RFQ_COMPARE') {
            const rfqId = readEntity(task, ['rfq_reference', 'procurement_id', 'rfq_id']);
            if (!rfqId) return { ok: false, code: 'TRADES_SUPPLIER_RFQ_REFERENCE_REQUIRED',
              message: 'Give the exact RFQ reference. No comparison has been created.' };
            const records = Array.isArray(work.task.preparedActionRef.procurementRecords)
              ? work.task.preparedActionRef.procurementRecords.filter((item) => item.procurementId === rfqId &&
                  item.relatedReference === jobId && item.scopeReference === scopeReference)
              : [];
            const requisition = records.find((item) => item.procurementType === 'REQUISITION' && item.recordId === rfqId);
            const quotations = records.filter((item) => item.procurementType === 'QUOTATION' && item.status === 'RECEIVED');
            if (!requisition) return fail('TRADES_SUPPLIER_RFQ_REFERENCE_NOT_FOUND');
            if (quotations.length < 2) return { ok: false, code: 'TRADES_SUPPLIER_RFQ_MORE_QUOTES_REQUIRED',
              message: 'At least two supplier quotations recorded against this exact RFQ are needed for comparison.' };
            const groups = new Map();
            for (const quotation of quotations) {
              const currency = String(quotation.currency || '').toUpperCase();
              if (!/^[A-Z]{3}$/.test(currency) || !Number.isFinite(quotation.amount)) continue;
              const quantityKey = quotation.quantity == null ? 'UNSPECIFIED' : String(quotation.quantity);
              const unitKey = quotation.unit || 'UNSPECIFIED';
              const groupKey = [currency, quantityKey, unitKey].join('|');
              if (!groups.has(groupKey)) groups.set(groupKey, { currency, quantity: quotation.quantity ?? null, unit: quotation.unit || null, entries: [] });
              groups.get(groupKey).entries.push(quotation);
            }
            const comparisons = [...groups.values()].map(({ currency, quantity, unit, entries }) => ({
              currency, quantity, unit, quotes: entries.sort((left, right) => left.amount - right.amount).map((item) => ({
                supplier: item.supplier, title: item.title, amount: item.amount,
                description: item.description, quantity: item.quantity, unit: item.unit,
                recordedAt: item.recordedAt, verificationStatus: item.verificationStatus
              }))
            }));
            const comparisonRecord = await professionalWork.recordProcurement({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              recordId: 'trades-rfq-comparison-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-36),
              procurementId: rfqId, procurementType: 'COMPARISON',
              title: 'Supplier quote comparison for ' + rfqId,
              description: 'Compared ' + quotations.length + ' provider-recorded supplier quotations for the same RFQ. Prices are ranked only within matching currency, quantity and unit.',
              scopeReference, relatedReference: jobId, status: 'DRAFT',
              notes: 'Price-only comparison. Verify exact specification, quantities, VAT, delivery, warranty, quote validity and supplier identity before any decision. No supplier selected; no spend approved; no order issued.'
            });
            if (!comparisonRecord.ok) return comparisonRecord;
            result = { ok: true, rfqId, comparisons, comparison: comparisonRecord.entry,
              workstreamTaskId: work.task.taskId, privateToProvider: true, externalActionsPerformed: false };
            message = 'Supplier quote comparison for RFQ ' + rfqId + ':\n' + comparisons.map((group) =>
              'Currency ' + group.currency + (group.quantity == null ? '' : '; quantity ' + group.quantity + (group.unit ? ' ' + group.unit : '')) + ':\n' + group.quotes.map((item, index) =>
                (index + 1) + '. ' + item.supplier + ' — ' + group.currency + ' ' + item.amount +
                (item.description ? '; details: ' + item.description : '')).join('\n')
            ).join('\n') +
              '\nThis is a price-only comparison within each currency. It does not establish best value. Check specifications, VAT, delivery, warranty and validity. No supplier has been selected and no order has been placed.';
            preparedActionRef = { kind: 'TRADES_SUPPLIER_RFQ_COMPARISON', jobId, rfqId,
              quotationCount: quotations.length, workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_SUPPLIER_RFQ_PREPARE_PO_DRAFT') {
            if (!professionalWork || typeof professionalWork.recordProcurement !== 'function') return fail('TRADES_PROFESSIONAL_PROCUREMENT_NOT_CONFIGURED');
            const rfqId = readEntity(task, ['rfq_reference', 'procurement_id', 'rfq_id']);
            const quotationId = readEntity(task, ['quotation_reference', 'quotation_id', 'procurement_record_id']);
            if (!rfqId || !quotationId) return { ok: false, code: 'TRADES_SUPPLIER_RFQ_PO_REFERENCES_REQUIRED',
              message: 'Give the exact RFQ reference and the exact saved supplier quotation record reference. No purchase-order draft has been created.' };
            const records = Array.isArray(work.task.preparedActionRef.procurementRecords)
              ? work.task.preparedActionRef.procurementRecords.filter((item) =>
                  item.procurementId === rfqId && item.relatedReference === jobId && item.scopeReference === scopeReference)
              : [];
            const requisition = records.find((item) => item.procurementType === 'REQUISITION' && item.recordId === rfqId);
            const quotation = records.find((item) => item.procurementType === 'QUOTATION' &&
              item.recordId === quotationId && item.status === 'RECEIVED');
            if (!requisition || !quotation || !quotation.supplier || !Number.isFinite(quotation.amount) ||
                !/^[A-Z]{3}$/.test(String(quotation.currency || '').toUpperCase())) {
              return fail('TRADES_SUPPLIER_RFQ_SELECTED_QUOTATION_NOT_FOUND_OR_INCOMPLETE');
            }
            const existingDraft = records.find((item) => item.procurementType === 'PURCHASE_ORDER_DRAFT' &&
              typeof item.notes === 'string' && item.notes.includes('selectedQuotationRecordId=' + quotationId));
            if (existingDraft) return { ok: true, outcome: 'TRADES_SUPPLIER_RFQ_PO_DRAFT_ALREADY_EXISTS',
              rfqId, quotationId, purchaseOrderDraft: existingDraft, replay: true,
              externalActionsPerformed: false };
            const poDraftId = 'trades-po-draft-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
            const savedDraft = await professionalWork.recordProcurement({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              recordId: poDraftId, procurementId: rfqId, procurementType: 'PURCHASE_ORDER_DRAFT',
              title: quotation.title, description: quotation.description || null,
              supplier: quotation.supplier, amount: quotation.amount, currency: quotation.currency,
              quantity: quotation.quantity, unit: quotation.unit || null,
              scopeReference, relatedReference: jobId, status: 'DRAFT',
              notes: 'Provider-selected quotation for internal draft only. selectedQuotationRecordId=' + quotationId +
                '. Not approved, not issued, not sent to supplier. Supplier quotation is provider-reported and not independently verified.'
            });
            if (!savedDraft.ok) return savedDraft;
            result = { ok: true, rfqId, quotationId, purchaseOrderDraft: savedDraft.entry,
              workstreamTaskId: work.task.taskId, jobId, privateToProvider: true,
              externalActionsPerformed: false };
            message = 'Internal purchase-order draft ' + poDraftId + ' prepared from supplier quotation ' +
              quotationId + ' (' + quotation.supplier + ', ' + quotation.currency + ' ' + quotation.amount +
              '). It is not approved, issued or sent. Confirm the supplier quotation, scope, VAT, delivery, warranty and terms before any authorised purchase.';
            preparedActionRef = { kind: 'TRADES_SUPPLIER_RFQ_PO_DRAFT', jobId, rfqId, quotationId,
              purchaseOrderDraftId: poDraftId, workstreamTaskId: work.task.taskId, externalActionsPerformed: false };
          } else if (task.intent === 'TRADES_SUPPLIER_DELIVERY_RECORD' ||
                     task.intent === 'TRADES_SUPPLIER_INVOICE_RECORD' ||
                     task.intent === 'TRADES_SUPPLIER_RECONCILE') {
            if (!professionalWork || typeof professionalWork.recordProcurement !== 'function') return fail('TRADES_PROFESSIONAL_PROCUREMENT_NOT_CONFIGURED');
            const rfqId = readEntity(task, ['rfq_reference', 'procurement_id', 'rfq_id']);
            const poId = readEntity(task, ['purchase_order_reference', 'purchase_order_id', 'po_reference']);
            if (!rfqId || !poId) return { ok: false, code: 'TRADES_SUPPLIER_PO_REFERENCE_REQUIRED',
              message: 'Give the exact RFQ reference and purchase-order draft reference. Nothing has been recorded.' };
            const records = Array.isArray(work.task.preparedActionRef.procurementRecords)
              ? work.task.preparedActionRef.procurementRecords.filter((item) =>
                  item.procurementId === rfqId && item.relatedReference === jobId && item.scopeReference === scopeReference)
              : [];
            const requisition = records.find((item) => item.recordId === rfqId && item.procurementType === 'REQUISITION');
            const po = records.find((item) => item.recordId === poId && item.procurementType === 'PURCHASE_ORDER_DRAFT');
            if (!requisition || !po || !po.supplier || !Number.isFinite(po.amount) ||
                !/^[A-Z]{3}$/.test(String(po.currency || '').toUpperCase())) return fail('TRADES_SUPPLIER_PO_NOT_FOUND_OR_INCOMPLETE');
            if (task.intent === 'TRADES_SUPPLIER_DELIVERY_RECORD') {
              const deliveryRef = readEntity(task, ['delivery_reference', 'delivery_note', 'dispatch_reference']);
              const receivedText = readEntity(task, ['received_quantity', 'quantity_received']);
              const received = receivedText ? Number(receivedText.replace(/,/g, '').trim()) : NaN;
              const supplier = readEntity(task, ['supplier', 'supplier_name']);
              const title = readEntity(task, ['title', 'item', 'material']) || po.title;
              const unit = readEntity(task, ['unit', 'capacity_unit']) || po.unit || null;
              if (!deliveryRef || !supplier || supplier.toLowerCase() !== po.supplier.toLowerCase() ||
                  !Number.isFinite(received) || received <= 0 || !Number.isFinite(po.quantity) ||
                  received > po.quantity || (po.unit && unit !== po.unit)) {
                return { ok: false, code: 'TRADES_SUPPLIER_DELIVERY_DETAILS_INVALID',
                  message: 'Provide the delivery-note reference, exact supplier, item, received quantity and matching unit. The supplier must match the purchase-order draft, and received quantity cannot exceed the ordered quantity. Nothing was recorded.' };
              }
              const deliveryId = 'trades-delivery-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
              const duplicate = records.find((item) => item.recordId === deliveryId && item.procurementType === 'DELIVERY_RECORD');
              if (duplicate) return { ok: true, outcome: 'TRADES_SUPPLIER_DELIVERY_ALREADY_RECORDED', delivery: duplicate, replay: true, externalActionsPerformed: false };
              const priorDelivered = records.filter((item) => item.procurementType === 'DELIVERY_RECORD' &&
                typeof item.notes === 'string' && item.notes.includes('purchaseOrderDraftId=' + poId))
                .reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
              if (priorDelivered + received > po.quantity) return { ok: false, code: 'TRADES_SUPPLIER_DELIVERY_EXCEEDS_ORDER',
                message: 'This delivery would make the recorded total exceed the ordered quantity. Check the delivery records before adding it.' };
              const delivery = await professionalWork.recordProcurement({
                actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
                recordId: deliveryId, procurementId: rfqId, procurementType: 'DELIVERY_RECORD',
                title, description: readEntityValues(task, ['description', 'condition', 'delivery_date', 'notes'], 1800) || null,
                supplier, quantity: received, unit, currency: po.currency, scopeReference, relatedReference: jobId,
                status: priorDelivered + received === po.quantity ? 'USER_REPORTED_RECEIVED' : 'PARTIALLY_RECEIVED',
                notes: 'Provider-reported delivery only; not independently confirmed. purchaseOrderDraftId=' + poId +
                  '; deliveryReference=' + deliveryRef + '; cumulativeQuantityBefore=' + priorDelivered +
                  '; condition and date are provider-reported.'
              });
              if (!delivery.ok) return delivery;
              result = { ok: true, delivery: delivery.entry, purchaseOrderDraftId: poId, jobId,
                privateToProvider: true, externalActionsPerformed: false };
              message = 'Delivery ' + deliveryRef + ' recorded against purchase-order draft ' + poId +
                ': ' + received + (unit ? ' ' + unit : '') + ' of ' + po.quantity +
                '. This is your record of what was received, not an independent supplier or delivery confirmation.';
              preparedActionRef = { kind: 'TRADES_SUPPLIER_DELIVERY_RECORDED', jobId, rfqId, purchaseOrderDraftId: poId,
                deliveryRecordId: delivery.entry.recordId, externalActionsPerformed: false };
            } else if (task.intent === 'TRADES_SUPPLIER_INVOICE_RECORD') {
              const supplier = readEntity(task, ['supplier', 'supplier_name']);
              const invoiceNumber = readEntity(task, ['invoice_number', 'invoice_reference']);
              const amountText = readEntity(task, ['amount', 'invoice_amount', 'total']);
              const normalizedAmount = amountText ? amountText.replace(/^(?:R|ZAR)\s*/i, '').replace(/,/g, '').trim() : '';
              const currencyText = readEntity(task, ['currency']);
              const currency = (currencyText || (/^(?:R|ZAR)\s*/i.test(amountText) ? 'ZAR' : '')).toUpperCase();
              const amount = Number(normalizedAmount);
              const title = readEntity(task, ['title', 'item', 'material']) || po.title;
              if (!supplier || supplier.toLowerCase() !== po.supplier.toLowerCase() || !invoiceNumber ||
                  !/^\d{1,10}(?:\.\d{1,2})?$/.test(normalizedAmount) ||
                  !/^[A-Z]{3}$/.test(currency) || !Number.isFinite(amount) || amount < 0) {
                return { ok: false, code: 'TRADES_SUPPLIER_INVOICE_DETAILS_INVALID',
                  message: 'Provide the exact supplier, invoice number, invoice total and currency. The supplier must match the purchase-order draft. Nothing was recorded.' };
              }
              const invoiceId = 'trades-invoice-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-40);
              const duplicate = records.find((item) => item.recordId === invoiceId && item.procurementType === 'INVOICE_RECORD');
              if (duplicate) return { ok: true, outcome: 'TRADES_SUPPLIER_INVOICE_ALREADY_RECORDED', invoice: duplicate, replay: true, externalActionsPerformed: false };
              const invoice = await professionalWork.recordProcurement({
                actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
                recordId: invoiceId, procurementId: rfqId, procurementType: 'INVOICE_RECORD',
                title, description: readEntityValues(task, ['description', 'invoice_date', 'vat', 'notes'], 1800) || null,
                supplier, amount, currency, quantity: po.quantity, unit: po.unit || null,
                scopeReference, relatedReference: jobId, status: 'RECEIVED',
                notes: 'Provider-entered invoice record only; not authenticated, tax-validated or approved. purchaseOrderDraftId=' + poId +
                  '; invoiceNumber=' + invoiceNumber + '; purchaseOrderAmount=' + po.amount + '; purchaseOrderCurrency=' + po.currency
              });
              if (!invoice.ok) return invoice;
              result = { ok: true, invoice: invoice.entry, purchaseOrderDraftId: poId, jobId,
                privateToProvider: true, externalActionsPerformed: false };
              message = 'Invoice ' + invoiceNumber + ' recorded against purchase-order draft ' + poId +
                ' for ' + currency + ' ' + amount + '. It is not verified, approved or paid.';
              preparedActionRef = { kind: 'TRADES_SUPPLIER_INVOICE_RECORDED', jobId, rfqId, purchaseOrderDraftId: poId,
                invoiceRecordId: invoice.entry.recordId, externalActionsPerformed: false };
            } else {
              const invoiceId = readEntity(task, ['invoice_reference', 'invoice_id', 'procurement_record_id']);
              if (!invoiceId) return { ok: false, code: 'TRADES_SUPPLIER_RECONCILE_INVOICE_REQUIRED',
                message: 'Give the exact saved invoice record reference to reconcile. Nothing was changed.' };
              const invoice = records.find((item) => item.recordId === invoiceId && item.procurementType === 'INVOICE_RECORD' &&
                typeof item.notes === 'string' && item.notes.includes('purchaseOrderDraftId=' + poId));
              if (!invoice) return fail('TRADES_SUPPLIER_RECONCILE_INVOICE_NOT_FOUND');
              const deliveries = records.filter((item) => item.procurementType === 'DELIVERY_RECORD' &&
                typeof item.notes === 'string' && item.notes.includes('purchaseOrderDraftId=' + poId));
              const delivered = deliveries.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
              const ordered = Number(po.quantity);
              const quantityMatches = Number.isFinite(ordered) && delivered === ordered;
              const currencyMatches = String(invoice.currency || '').toUpperCase() === String(po.currency || '').toUpperCase();
              const amountMatches = currencyMatches && Number(invoice.amount) === Number(po.amount);
              const outcome = quantityMatches && amountMatches ? 'MATCHED_FOR_HUMAN_REVIEW' : 'EXCEPTION_REVIEW_REQUIRED';
              const reviewId = 'trades-match-review-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-36);
              const prior = records.find((item) => item.recordId === reviewId && item.procurementType === 'MATCH_REVIEW');
              if (prior) return { ok: true, outcome: 'TRADES_SUPPLIER_MATCH_REVIEW_ALREADY_EXISTS', review: prior, replay: true, externalActionsPerformed: false };
              const review = await professionalWork.recordProcurement({
                actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
                recordId: reviewId, procurementId: rfqId, procurementType: 'MATCH_REVIEW',
                title: 'PO, delivery and invoice reconciliation for ' + poId,
                description: 'Ordered quantity ' + ordered + '; recorded delivered quantity ' + delivered +
                  '; PO amount ' + po.currency + ' ' + po.amount + '; invoice amount ' + invoice.currency + ' ' + invoice.amount +
                  '; delivery records ' + deliveries.length + '; invoice ' + invoiceId,
                supplier: po.supplier, amount: invoice.amount, currency: invoice.currency,
                quantity: delivered, unit: po.unit || null, scopeReference, relatedReference: jobId, status: 'DRAFT_REVIEW',
                notes: 'reconciliationOutcome=' + outcome + '. Automated arithmetic/record-link check only; no proof of physical receipt, supplier authenticity, VAT compliance, invoice validity, approval or payment. purchaseOrderDraftId=' + poId +
                  '; invoiceRecordId=' + invoiceId + '; quantityMatches=' + quantityMatches + '; amountMatches=' + amountMatches
              });
              if (!review.ok) return review;
              result = { ok: true, review: review.entry, outcome, purchaseOrderDraftId: poId,
                orderedQuantity: ordered, recordedDeliveredQuantity: delivered,
                poAmount: po.amount, invoiceAmount: invoice.amount, externalActionsPerformed: false };
              message = 'Reconciliation result for ' + poId + ': ' + outcome +
                '. Ordered quantity ' + ordered + '; recorded deliveries ' + delivered +
                '; PO total ' + po.currency + ' ' + po.amount + '; invoice total ' + invoice.currency + ' ' + invoice.amount +
                '. This checks saved records only. A person must verify the goods, invoice, VAT and supplier before approval or payment. No approval or payment has occurred.';
              preparedActionRef = { kind: 'TRADES_SUPPLIER_RECONCILIATION', jobId, rfqId, purchaseOrderDraftId: poId,
                invoiceRecordId: invoiceId, outcome, externalActionsPerformed: false };
            }
          } else if (task.intent === 'TRADES_JOB_PROCUREMENT_STATUS') {
            const records = Array.isArray(work.task.preparedActionRef.procurementRecords)
 Array.isArray(work.task.preparedActionRef.procurementRecords)
              ? work.task.preparedActionRef.procurementRecords.filter((item) => item.relatedReference === jobId)
              : [];
            message = records.length
              ? 'Private procurement records for job ' + jobId + ':\n' + records.map((item) =>
                '- ' + item.procurementType + ': ' + item.title + ' (' + item.status + ')' +
                (item.supplier ? ' | supplier: ' + item.supplier : '') +
                (item.amount == null ? '' : ' | amount: ' + item.currency + ' ' + item.amount)
              ).join('\n')
              : 'There are no procurement records linked to job ' + jobId + ' in this Professional Work workspace.';
            result = { ok: true, records, workstreamTaskId: work.taskId, privateToProvider: true };
            preparedActionRef = { kind: 'TRADES_JOB_PROCUREMENT_STATUS', jobId, recordCount: records.length, externalActionsPerformed: false };
          } else {
            if (!professionalWork || typeof professionalWork.recordProcurement !== 'function') return fail('TRADES_PROFESSIONAL_PROCUREMENT_NOT_CONFIGURED');
            const procurementType = readEntity(task, ['procurement_type']).toUpperCase();
            const title = readEntity(task, ['title', 'item', 'material']);
            const supplier = readEntity(task, ['supplier', 'counterparty']) || null;
            const amountText = readEntity(task, ['amount', 'price']);
            const quantityText = readEntity(task, ['quantity']);
            const normalizedAmount = amountText ? amountText.replace(/^(?:R|ZAR)\s*/i, '').replace(/,/g, '').trim() : '';
            if (normalizedAmount && !/^\d{1,10}(?:\.\d{1,2})?$/.test(normalizedAmount)) return fail('TRADES_JOB_PROCUREMENT_AMOUNT_INVALID');
            const amount = normalizedAmount ? Number(normalizedAmount) : null;
            const normalizedQuantity = quantityText ? quantityText.replace(/,/g, '').trim() : '';
            if (normalizedQuantity && !/^\d{1,8}(?:\.\d{1,3})?$/.test(normalizedQuantity)) return fail('TRADES_JOB_PROCUREMENT_QUANTITY_INVALID');
            const quantity = normalizedQuantity ? Number(normalizedQuantity) : null;
            const currency = readEntity(task, ['currency']) || (amountText ? 'ZAR' : null);
            const allowedTypes = ['REQUISITION', 'QUOTATION', 'COMPARISON', 'APPROVAL_REQUEST',
              'PURCHASE_ORDER_DRAFT', 'DELIVERY_RECORD', 'INVOICE_RECORD', 'MATCH_REVIEW'];
            if (!allowedTypes.includes(procurementType) || !title) return {
              ok: false, code: 'TRADES_JOB_PROCUREMENT_DETAILS_REQUIRED',
              message: 'Please state the exact job, what material or procurement record this is, and its type (requisition, supplier quotation, comparison, approval request, purchase-order draft, delivery, invoice or match review). Nothing has been recorded.'
            };
            if (procurementType === 'QUOTATION' && amount == null) return { ok: false, code: 'TRADES_JOB_SUPPLIER_QUOTE_AMOUNT_REQUIRED',
              message: 'Please include the supplier’s quoted amount and currency. Nothing has been recorded.' };
            if ((procurementType === 'QUOTATION' || procurementType === 'PURCHASE_ORDER_DRAFT' ||
                 procurementType === 'DELIVERY_RECORD' || procurementType === 'INVOICE_RECORD') && !supplier) {
              return { ok: false, code: 'TRADES_JOB_PROCUREMENT_SUPPLIER_REQUIRED',
                message: 'Please identify the supplier for this record. Nothing has been recorded.' };
            }
            if (amountText && (!Number.isFinite(amount) || amount < 0) ||
                quantityText && (!Number.isFinite(quantity) || quantity <= 0)) return fail('TRADES_JOB_PROCUREMENT_AMOUNT_OR_QUANTITY_INVALID');
            const scopeReference = readEntity(task, ['scope_reference', 'variation_id']) || quoteResult.quote.quoteId;
            if (scopeReference !== quoteResult.quote.quoteId) {
              const variations = await jobLifecycleStore.getVariations({ actorId, jobId });
              if (!variations.ok) return variations;
              if (!variations.variations.some((item) => item.variationId === scopeReference && item.status === 'ACCEPTED')) {
                return { ok: false, code: 'TRADES_JOB_PROCUREMENT_SCOPE_REFERENCE_INVALID',
                  message: 'Procurement can only be linked to the accepted quote or an exact customer-accepted change order. Nothing has been recorded.' };
              }
            }
            const record = await professionalWork.recordProcurement({
              actorId, taskId: work.task.taskId, expectedVersion: work.task.version,
              recordId: 'trades-procurement-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-48),
              procurementType, title, description: readEntityValues(task, ['description', 'materials', 'notes'], 2500) || null,
              supplier, amount, currency, quantity, unit: readEntity(task, ['unit', 'capacity_unit']) || null,
              scopeReference, relatedReference: jobId,
              status: readEntity(task, ['status']) || null,
              notes: 'Linked to Trades job ' + jobId + '. Provider-entered record; supplier, price, delivery and invoice are not independently verified.'
            });
            if (!record.ok) return record;
            result = { ok: true, procurement: record.entry, workstreamTaskId: work.task.taskId,
              jobId, privateToProvider: true, externalActionPerformed: false };
            message = 'Saved ' + procurementType.toLowerCase().replace(/_/g, ' ') + ' for job ' + jobId +
              ' in your existing Professional Work workspace. This is a private record only: no supplier was contacted, no purchase order was issued, no payment was made, and supplier details/prices have not been independently verified.';
            preparedActionRef = { kind: 'TRADES_JOB_PROCUREMENT_RECORD', jobId,
              procurementRecordId: record.entry.recordId, procurementType, workstreamTaskId: work.task.taskId,
              externalActionsPerformed: false };
          }
        } else if (task.intent === 'TRADES_SUPPLIER_DISCOVER') {
          if (found.task.status === 'PREPARED' && found.task.preparedActionRef?.kind === 'TRADES_SUPPLIER_DISCOVERY') {
            return { ok: true, outcome: 'TRADES_SUPPLIER_DISCOVERY_ALREADY_SAVED', task: found.task, replay: true };
          }
          const jobId = readEntity(task, ['job_id', 'jobid', 'request_id']);
          const materials = readEntityValues(task, ['materials', 'material', 'item', 'supplier_search'], 2500);
          if (!jobId || !materials) return { ok: false, code: 'TRADES_SUPPLIER_SEARCH_DETAILS_REQUIRED',
            message: 'Give the exact booked job reference and the materials or items you need. No supplier search was started.' };
          const owned = await jobStore.getAccessible(actorId, jobId);
          if (!owned.ok) return owned;
          if (!owned.job || owned.job.providerActorId !== actorId) return fail('TRADES_JOB_PROVIDER_NOT_ASSIGNED');
          if (!['BOOKED', 'IN_PROGRESS'].includes(owned.job.status)) return fail('TRADES_SUPPLIER_JOB_NOT_BOOKED');
          const quoteResult = await jobLifecycleStore.getQuote({ actorId, jobId });
          if (!quoteResult.ok) return quoteResult;
          if (!quoteResult.quote || quoteResult.quote.status !== 'ACCEPTED') return fail('TRADES_JOB_ACCEPTED_QUOTE_REQUIRED');
          const scopeReference = readEntity(task, ['scope_reference', 'variation_id']) || quoteResult.quote.quoteId;
          if (scopeReference !== quoteResult.quote.quoteId) {
            const variations = await jobLifecycleStore.getVariations({ actorId, jobId });
            if (!variations.ok) return variations;
            if (!variations.variations.some((item) => item.variationId === scopeReference && item.status === 'ACCEPTED')) {
              return fail('TRADES_SUPPLIER_SCOPE_REFERENCE_NOT_ACCEPTED');
            }
          }
          if (!supplierDiscovery || typeof supplierDiscovery.search !== 'function') return fail('TRADES_SUPPLIER_DISCOVERY_NOT_CONFIGURED');
          const location = readEntity(task, ['location', 'delivery_location', 'suburb']) || owned.job.request?.location || '';
          if (!location) return { ok: false, code: 'TRADES_SUPPLIER_LOCATION_REQUIRED',
            message: 'Please provide the suburb or delivery area for these materials. No supplier search was started.' };
          const searched = await supplierDiscovery.search({
            actorId, query: materials, location, currency: readEntity(task, ['currency']) || 'ZAR',
            limit: 12, providerId: readEntity(task, ['provider_id']), toolId: readEntity(task, ['tool_id'])
          });
          if (!searched.ok) return searched;
          if (!Array.isArray(searched.results) || searched.results.length === 0) return {
            ok: true, outcome: 'TRADES_SUPPLIER_SEARCH_NO_MATCHES', results: [],
            sourceStatuses: Array.isArray(searched.sourceStatuses) ? searched.sourceStatuses : [],
            searchedSourceCount: searched.searchedSourceCount || 0,
            failedSourceCount: searched.failedSourceCount || 0,
            message: 'No offers were returned by the supplier sources that completed the search.' +
              ((searched.failedSourceCount || 0) ? ' ' + searched.failedSourceCount + ' other source(s) failed and were not treated as no-match results.' : '') +
              ((searched.invalidResultCount || 0) ? ' ' + searched.invalidResultCount + ' malformed offer(s) were excluded.' : '') +
              ' No supplier has been contacted and no prices or stock have been assumed.'
          };
          if (searched.results.length > 30) return fail('TRADES_SUPPLIER_RESULT_LIMIT_EXCEEDED');
          const offers = [];
          for (let index = 0; index < searched.results.length; index += 1) {
            const item = searched.results[index];
            if (!item || typeof item !== 'object' || Array.isArray(item) ||
                typeof item.supplierName !== 'string' || !item.supplierName.trim() || item.supplierName.length > 180 ||
                typeof item.itemName !== 'string' || !item.itemName.trim() || item.itemName.length > 240 ||
                typeof item.price !== 'number' || !Number.isFinite(item.price) || item.price < 0 ||
                typeof item.currency !== 'string' || !/^[A-Z]{3}$/.test(item.currency) ||
                typeof item.unit !== 'string' || !item.unit.trim() || item.unit.length > 60 ||
                !['IN_STOCK', 'LIMITED', 'OUT_OF_STOCK', 'UNKNOWN'].includes(item.availabilityStatus) ||
                typeof item.sourceUrl !== 'string' || !/^https:\/\//i.test(item.sourceUrl) || item.sourceUrl.length > 2000 ||
                typeof item.sourceProviderId !== 'string' || !item.sourceProviderId.trim() ||
                typeof item.sourceToolId !== 'string' || !item.sourceToolId.trim() ||
                (item.deliveryEstimateDays != null && (!Number.isInteger(item.deliveryEstimateDays) || item.deliveryEstimateDays < 0 || item.deliveryEstimateDays > 365))) {
              return fail('TRADES_SUPPLIER_RESULT_INVALID', { sideEffects: false });
            }
            offers.push({
              offerId: 'offer-' + String(task.taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(-36) + '-' + index,
              supplierName: item.supplierName.trim(), itemName: item.itemName.trim(),
              specification: typeof item.specification === 'string' ? item.specification.slice(0, 1000) : null,
              price: item.price, currency: item.currency, unit: item.unit.trim(),
              availabilityStatus: item.availabilityStatus,
              deliveryEstimateDays: item.deliveryEstimateDays ?? null,
              location: typeof item.location === 'string' ? item.location.slice(0, 180) : location,
              sourceUrl: item.sourceUrl, sourceProviderId: item.sourceProviderId,
              sourceToolId: item.sourceToolId,
              sourceProviderIds: Array.isArray(item.sourceProviderIds) ? item.sourceProviderIds : [item.sourceProviderId],
              sourceToolIds: Array.isArray(item.sourceToolIds) ? item.sourceToolIds : [item.sourceToolId],
              observedAt: now, provenance: 'CONNECTED_SUPPLIER_SOURCE_RESULT',
              verificationStatus: 'SOURCE_RETURNED_NOT_INDEPENDENTLY_VERIFIED'
            });
          }
          const saved = await transitionTask(taskStore, {
            actorId, taskId: task.taskId, expectedVersion: found.task.version, nextStatus: 'PREPARED',
            patch: { preparedActionRef: { kind: 'TRADES_SUPPLIER_DISCOVERY', actorId, jobId,
              scopeReference, query: materials, location,
              providerIds: Array.isArray(searched.providerIds) ? searched.providerIds : [],
              toolIds: Array.isArray(searched.toolIds) ? searched.toolIds : [],
              sourceStatuses: Array.isArray(searched.sourceStatuses) ? searched.sourceStatuses : [],
              sourceReceipts: Array.isArray(searched.sourceReceipts) ? searched.sourceReceipts : [],
              observedAt: now, offers, externalActionsPerformed: false } }
          }, now);
          if (!saved.ok) return fail('TRADES_SUPPLIER_DISCOVERY_PERSISTENCE_PENDING', { retrySafe: true, reason: saved.code });
          message = 'Supplier results from ' + (Array.isArray(searched.providerIds) ? searched.providerIds.join(', ') : 'connected sources') + ' for job ' + jobId +
            ((searched.invalidResultCount || 0) ? ' (' + searched.invalidResultCount + ' malformed offer(s) excluded)' : '') + ':\n' +
            offers.map((offer) => '- ' + offer.supplierName + ': ' + offer.itemName + ' — ' +
              offer.currency + ' ' + offer.price + ' per ' + offer.unit + '; stock: ' + offer.availabilityStatus +
              (offer.deliveryEstimateDays == null ? '' : '; delivery estimate: ' + offer.deliveryEstimateDays + ' days') +
              '; source: ' + offer.sourceUrl).join('\n') +
            '\nThese are source results observed at ' + new Date(now).toISOString() +
            '. Supplier stock, final pricing and delivery must be confirmed before purchase. No supplier was contacted.';
          return { ok: true, outcome: 'TRADES_SUPPLIER_DISCOVERY_SAVED', task: saved.task,
            offers, message, externalActionsPerformed: false };
        } else if (task.intent === 'TRADES_SUPPLIER_COMPARE') {
          if (found.task.status === 'PREPARED' && found.task.preparedActionRef?.kind === 'TRADES_SUPPLIER_COMPARISON') {
            return { ok: true, outcome: 'TRADES_SUPPLIER_COMPARISON_ALREADY_SAVED', task: found.task, replay: true };
          }
          const discoveryTaskId = readEntity(task, ['discovery_task_id', 'supplier_search_reference', 'source_task_id']);
          if (!discoveryTaskId) return { ok: false, code: 'TRADES_SUPPLIER_DISCOVERY_REFERENCE_REQUIRED',
            message: 'Give the exact supplier-search task reference so I compare only its saved source results.' };
          const source = await getTask(taskStore, actorId, discoveryTaskId);
          if (!source.ok) return source;
          const discovery = source.task?.preparedActionRef;
          if (!source.task || source.task.actorId !== actorId || source.task.capabilityId !== this.capabilityId ||
              source.task.intent !== 'TRADES_SUPPLIER_DISCOVER' || source.task.status !== 'PREPARED' ||
              discovery?.kind !== 'TRADES_SUPPLIER_DISCOVERY' || discovery.actorId !== actorId) {
            return fail('TRADES_SUPPLIER_DISCOVERY_REFERENCE_NOT_OWNED');
          }
          if (!Number.isFinite(discovery.observedAt) || now - discovery.observedAt > 24 * 60 * 60 * 1000 || discovery.observedAt > now) {
            return { ok: false, code: 'TRADES_SUPPLIER_DISCOVERY_RESULTS_STALE',
              message: 'These supplier results are older than 24 hours. Run a fresh search before comparing prices or availability.' };
          }
          const itemFilter = readEntity(task, ['item_name', 'material', 'item']);
          const offers = Array.isArray(discovery.offers) ? discovery.offers.filter((offer) =>
            !itemFilter || offer.itemName.toLocaleLowerCase() === itemFilter.toLocaleLowerCase()) : [];
          if (!offers.length) return fail('TRADES_SUPPLIER_COMPARISON_NO_MATCHING_OFFERS');
          const groups = new Map();
          for (const offer of offers) {
            const key = [offer.itemName.toLocaleLowerCase(), (offer.specification || '').toLocaleLowerCase(), offer.currency, offer.unit.toLocaleLowerCase()].join('|');
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(offer);
          }
          const comparisons = [...groups.values()].map((group) => ({
            itemName: group[0].itemName, specification: group[0].specification, currency: group[0].currency, unit: group[0].unit,
            comparable: true, offers: [...group].sort((left, right) => left.price - right.price)
          }));
          const saved = await transitionTask(taskStore, {
            actorId, taskId: task.taskId, expectedVersion: found.task.version, nextStatus: 'PREPARED',
            patch: { preparedActionRef: { kind: 'TRADES_SUPPLIER_COMPARISON', actorId,
              jobId: discovery.jobId, discoveryTaskId, comparisons, observedAt: now,
              rankingBasis: 'PRICE_ONLY_WITHIN_EXACT_ITEM_SPECIFICATION_CURRENCY_AND_UNIT',
              externalActionsPerformed: false } }
          }, now);
          if (!saved.ok) return fail('TRADES_SUPPLIER_COMPARISON_PERSISTENCE_PENDING', { retrySafe: true, reason: saved.code });
          message = 'Supplier comparison for job ' + discovery.jobId + ':\n' + comparisons.map((group) =>
            group.itemName + (group.specification ? ' — ' + group.specification : '') + ' (' + group.currency + ' per ' + group.unit + '):\n' +
            group.offers.map((offer, index) => (index + 1) + '. ' + offer.supplierName + ' — ' +
              offer.currency + ' ' + offer.price + '; stock: ' + offer.availabilityStatus +
              (offer.deliveryEstimateDays == null ? '' : '; delivery estimate: ' + offer.deliveryEstimateDays + ' days') +
              '; source: ' + offer.sourceUrl).join('\n')
          ).join('\n') +
            '\nRanking is by listed price only within the same item, currency and unit. It does not establish best overall value. Confirm specifications, stock, delivery, VAT and final price with the supplier before buying.';
          return { ok: true, outcome: 'TRADES_SUPPLIER_COMPARISON_SAVED', task: saved.task,
            comparisons, message, externalActionsPerformed: false };
        } else if (task.intent === 'TRADES_JOB_PROPOSE_VARIATION') {
          const jobId=readEntity(task,['job_id','jobid','request_id']),scopeChange=readEntityValues(task,['scope_change','variation_scope','additional_work'],3000),reason=readEntityValues(task,['reason','variation_reason','explanation'],1500);
          const rawPrice=readEntity(task,['price_delta','additional_price','price_change']),rawDays=readEntity(task,['time_impact_days','additional_days','schedule_impact_days']);
          let priceDeltaCents=null,timeImpactDays=null;
          if(rawPrice){if(!/^-?\d{1,8}(?:\.\d{1,2})?$/.test(rawPrice))return{ok:false,code:'TRADES_VARIATION_PRICE_FORMAT_INVALID',message:'State the price change as a plain rand amount, e.g. 1250.00 or -250.00. Nothing changed.'};priceDeltaCents=Math.round(Number(rawPrice)*100);}
          if(rawDays){if(!/^-?\d{1,4}$/.test(rawDays))return{ok:false,code:'TRADES_VARIATION_TIME_FORMAT_INVALID',message:'State the schedule impact as a whole number of days. Nothing changed.'};timeImpactDays=Number(rawDays);}
          if(!jobId||!scopeChange||!reason)return{ok:false,code:'TRADES_JOB_VARIATION_DETAILS_REQUIRED',message:'Give the exact job reference, describe the changed or additional work, and explain why. State price/time impact if applicable. Nothing changed.'};
          const owned=await jobStore.getAccessible(actorId,jobId);if(!owned.ok)return owned;if(!owned.job||owned.job.providerActorId!==actorId)return fail('TRADES_JOB_PROVIDER_NOT_ASSIGNED');
          result=await jobLifecycleStore.proposeVariation({providerActorId:actorId,jobId,scopeChange,reason,priceDeltaCents,timeImpactDays,eventId:'trades-variation-submit:'+task.taskId,expectedVersion:owned.job.version});
          if(!result.ok)return result;message='Change order '+result.variation.variationId+' saved for customer review. The original accepted quote and approved scope have not changed. No extra work or charge is authorised until the customer accepts this exact change order.';
          preparedActionRef={kind:'TRADES_JOB_VARIATION_SUBMISSION',jobId,variationId:result.variation.variationId,variationStatus:result.variation.status,externalActionsPerformed:false};
        } else if (task.intent === 'TRADES_JOB_REVIEW_VARIATION') {
          const jobId=readEntity(task,['job_id','jobid','request_id']),variationId=readEntity(task,['variation_id','variationid','change_order_id']),decisionValue=readEntity(task,['decision','response','action']).toLowerCase();
          const decision=/^(accept|accepted|approve|approved)$/i.test(decisionValue)?'ACCEPT':/^(decline|declined|reject|rejected)$/i.test(decisionValue)?'DECLINE':null;
          if(!jobId||!variationId||!decision)return{ok:false,code:'TRADES_JOB_VARIATION_REVIEW_DETAILS_REQUIRED',message:'Identify the exact job and change-order reference, then explicitly accept or decline it. A plain yes/no is not enough. Nothing changed.'};
          const owned=await jobStore.getOwned(actorId,jobId);if(!owned.ok)return owned;if(!owned.job||owned.job.customerActorId!==actorId)return fail('TRADES_JOB_NOT_OWNED');
          result=await jobLifecycleStore.reviewVariation({customerActorId:actorId,jobId,variationId,decision,eventId:'trades-variation-review:'+task.taskId,expectedVersion:owned.job.version});
          if(!result.ok)return result;message=decision==='ACCEPT'?'You accepted change order '+variationId+'. It is recorded as additional agreed scope; the original quote remains preserved. No payment was collected and no external message was sent.':'You declined change order '+variationId+'. The original accepted quote and approved scope remain unchanged.';
          preparedActionRef={kind:'TRADES_JOB_VARIATION_DECISION',jobId,variationId,decision,variationStatus:result.variation.status,externalActionsPerformed:false};
        } else if (task.intent === 'TRADES_JOB_REVIEW_COMPLETION') {
          const requested = readEntity(task, ['job_id', 'jobid', 'request_id']);
          const completionId = readEntity(task, ['completion_id', 'completionid']);
          const decisionValue = readEntity(task, ['decision', 'response', 'action']).toLowerCase();
          const decision = /^(accept|accepted|approve|approved|complete|completed)$/i.test(decisionValue) ? 'ACCEPT'
            : /^(changes|request changes|revise|redo|not complete)$/i.test(decisionValue) ? 'REQUEST_CHANGES'
              : /^(dispute|disputed|raise dispute)$/i.test(decisionValue) ? 'DISPUTE' : null;
          if (!requested || !completionId || !decision) return { ok: false, code: 'TRADES_JOB_COMPLETION_REVIEW_DETAILS_REQUIRED',
            message: 'Please identify the exact job and completion reference, then explicitly say accept, request changes or dispute. A plain yes or no is not enough. Nothing has changed.' };
          const owned = await jobStore.getOwned(actorId, requested);
          if (!owned.ok) return owned;
          if (!owned.job) return fail('TRADES_JOB_NOT_OWNED');
          result = await jobLifecycleStore.reviewWorkCompletion({ customerActorId: actorId, jobId: requested,
            completionId, decision, note: readEntity(task, ['review_note', 'notes', 'description']) || null,
            eventId: 'trades-completion-review:' + task.taskId, expectedVersion: owned.job.version });
          if (!result.ok) return result;
          message = decision === 'ACCEPT'
            ? 'You accepted completion ' + completionId + '. Job ' + requested + ' is now marked completed in mrAI. This is customer sign-off, not an independent technical certification.'
            : decision === 'DISPUTE'
              ? 'Your dispute for job ' + requested + ' has been recorded. The job is marked disputed; no independent resolution has occurred.'
              : 'You requested changes to completion ' + completionId + '. The job has returned to in-progress status for the provider to address.';
          preparedActionRef = { kind: 'TRADES_JOB_COMPLETION_REVIEW', jobId: requested,
            completionId, decision, lifecycleStatus: result.job.status, externalActionsPerformed: false };
        } else if (task.intent === 'TRADES_PROVIDER_PROPOSE_APPOINTMENT') {
          const requested = readEntity(task, ['job_id', 'jobid', 'request_id']);
          const startsAt = readEntity(task, ['starts_at', 'start_time', 'appointment_start', 'appointment_time']);
          const endsAt = readEntity(task, ['ends_at', 'end_time', 'appointment_end']);
          if (!requested || !startsAt || !endsAt) return { ok: false, code: 'TRADES_APPOINTMENT_DETAILS_REQUIRED',
            message: 'Please provide the accepted job reference, appointment start date/time and end date/time. Use South African local time (UTC+02:00). Nothing has been booked.' };
          result = await jobLifecycleStore.proposeAppointment({ providerActorId: actorId,
            jobId: requested, startsAt, endsAt,
            location: readEntity(task, ['appointment_location', 'location', 'address']) || null });
          if (!result.ok) return result;
          message = 'Your appointment proposal ' + result.appointment.appointmentId + ' is saved for job ' +
            requested + ' at ' + result.appointment.startsAt + ' to ' + result.appointment.endsAt +
            '. The customer must confirm it. No calendar event was created; any notice is queued separately only for a verified recipient.';
          preparedActionRef = { kind: 'TRADES_APPOINTMENT_PROPOSAL', jobId: requested,
            appointmentId: result.appointment.appointmentId, appointmentStatus: result.appointment.status,
            externalActionsPerformed: false };
        } else if (task.intent === 'TRADES_JOB_CONFIRM_APPOINTMENT') {
          if (found.task.status === 'PREPARED' &&
              found.task.preparedActionRef?.kind === 'TRADES_APPOINTMENT_DECISION') {
            return { ok: true, outcome: 'TRADES_APPOINTMENT_RESPONSE_ALREADY_RECORDED',
              task: found.task, replay: true };
          }
          const requested = readEntity(task, ['job_id', 'jobid', 'request_id']);
          const appointmentId = readEntity(task, ['appointment_id', 'appointmentid']);
          const decisionValue = readEntity(task, ['decision', 'response', 'action']).toLowerCase();
          const decision = /^(confirm|confirmed|accept|accepted)$/i.test(decisionValue) ? 'CONFIRM'
            : /^(decline|declined|reject|rejected)$/i.test(decisionValue) ? 'DECLINE'
              : /^(cancel|cancelled|canceled)$/i.test(decisionValue) ? 'CANCEL' : null;
          if (!requested || !appointmentId || !decision) return { ok: false, code: 'TRADES_APPOINTMENT_DECISION_DETAILS_REQUIRED',
            message: 'Please say confirm, decline or cancel and identify the exact job and appointment reference. A plain yes or no is not enough.' };
          const owned = await jobStore.getOwned(actorId, requested);
          if (!owned.ok) return owned;
          if (!owned.job) return fail('TRADES_JOB_NOT_OWNED');
          result = await jobLifecycleStore.respondToAppointment({ customerActorId: actorId,
            jobId: requested, appointmentId, decision, expectedVersion: owned.job.version,
            reason: readEntity(task, ['reason', 'cancellation_reason']) || null });
          if (!result.ok) return result;
          message = decision === 'CONFIRM'
            ? 'You confirmed appointment ' + appointmentId + '. Job ' + requested + ' is now booked in mrAI. No external calendar event or payment was created; any provider notice is queued separately only for a verified recipient.'
            : decision === 'CANCEL'
              ? 'You cancelled confirmed appointment ' + appointmentId + '. The accepted quote remains active and the provider may propose a new time. No external calendar event or message was changed or sent.'
              : 'You declined appointment ' + appointmentId + '. The accepted quote remains in place; the provider may propose another time.';
          preparedActionRef = { kind: 'TRADES_APPOINTMENT_DECISION', jobId: requested,
            appointmentId, decision, lifecycleStatus: result.job.status, externalActionsPerformed: false };
        } else if (task.intent === 'TRADES_JOB_APPROVE_QUOTE') {
          if (found.task.status === 'PREPARED' &&
              found.task.preparedActionRef?.kind === 'TRADES_JOB_QUOTE_DECISION') {
            return { ok: true, outcome: 'TRADES_JOB_QUOTE_RESPONSE_ALREADY_RECORDED',
              task: found.task, replay: true };
          }
          const requested = readEntity(task, ['job_id', 'jobid', 'request_id']);
          const quoteId = readEntity(task, ['quote_id', 'quoteid']);
          const decisionValue = readEntity(task, ['decision', 'response', 'action']).toLowerCase();
          const decision = /^(accept|accepted|approve|approved)$/i.test(decisionValue) ? 'ACCEPT'
            : /^(decline|declined|reject|rejected)$/i.test(decisionValue) ? 'DECLINE' : null;
          if (!requested || !quoteId || !decision) return { ok: false, code: 'TRADES_JOB_QUOTE_APPROVAL_DETAILS_REQUIRED',
            message: 'To record your decision, please say accept or decline and identify the exact job and quote reference. A plain yes or no is not enough. Nothing has changed.' };
          const owned = await jobStore.getOwned(actorId, requested);
          if (!owned.ok) return owned;
          if (!owned.job) return fail('TRADES_JOB_NOT_OWNED');
          result = await jobLifecycleStore.respondToQuote({ customerActorId: actorId,
            jobId: requested, quoteId, decision, expectedVersion: owned.job.version });
          if (!result.ok) return result;
          message = decision === 'ACCEPT'
            ? 'You accepted quote ' + quoteId + '. The quote is agreed, but the job is not booked. Scheduling and booking are separate steps.'
            : 'You declined quote ' + quoteId + '. No booking has been made.';
          preparedActionRef = { kind: 'TRADES_JOB_QUOTE_DECISION', jobId: requested,
            quoteId, decision, lifecycleStatus: result.job.status, externalActionsPerformed: false };
        } else {
          const decisionValue = readEntity(task, ['decision', 'response', 'action']).toLowerCase();
          const decision = /^(accept|accepted)$/.test(decisionValue) ? 'ACCEPT'
            : /^(decline|declined)$/.test(decisionValue) ? 'DECLINE' : null;
          if (!decision) return { ok: false, code: 'TRADES_PROVIDER_DECISION_REQUIRED',
            message: 'Please clearly say accept or decline. Nothing has changed.' };
          const requested = readEntity(task, ['job_id', 'jobid', 'request_id']);
          const inbox = await jobLifecycleStore.listIncoming({ providerActorId: actorId, limit: 20 });
          if (!inbox.ok) return inbox;
          const job = requested ? inbox.jobs.find((item) => item.jobId === requested)
            : inbox.jobs.length === 1 ? inbox.jobs[0] : null;
          if (!job) return { ok: false, code: inbox.jobs.length > 1 ? 'TRADES_PROVIDER_RESPONSE_NEEDS_JOB_REFERENCE' : 'TRADES_PROVIDER_REQUEST_NOT_FOUND',
            message: inbox.jobs.length > 1 ? 'You have multiple incoming requests. Please give the job reference before accepting or declining.' : 'I cannot find a pending request assigned to your account.' };
          result = await jobLifecycleStore.respondToRequest({ providerActorId: actorId,
            jobId: job.jobId, decision, expectedVersion: job.version });
          if (!result.ok) return result;
          message = decision === 'ACCEPT'
            ? 'You accepted this customer enquiry. No quote has been agreed and no booking has been made; a separate verified notification step may queue a notice.'
            : 'You declined this customer enquiry. A separate verified notification step may queue a notice.';
          preparedActionRef = { kind: 'TRADES_PROVIDER_JOB_RESPONSE', jobId: job.jobId,
            decision, lifecycleStatus: result.job.status, externalActionsPerformed: false };
        }
        const prepared = await transitionTask(taskStore, { actorId, taskId: task.taskId,
          expectedVersion: found.task.version, nextStatus: 'PREPARED',
          patch: { preparedActionRef, confirmedInputs: task.entities || [] } }, now);
        return prepared.ok ? { ok: true, outcome: result?.outcome || 'TRADES_PROVIDER_INBOX_RETURNED',
          task: prepared.task, result, message }
          : fail('TRADES_JOB_LIFECYCLE_TASK_PERSISTENCE_PENDING', { retrySafe: true, reason: prepared.code });
      }
      if (found.task.status === 'PREPARED') {
        return { ok: true, outcome: task.intent === 'TRADES_PROVIDER_STATUS' ? 'TRADES_PROVIDER_STATUS_ALREADY_RETURNED'
          : task.intent === 'TRADES_QUOTE' ? 'TRADES_QUOTE_DRAFT_ALREADY_PREPARED' : 'TRADES_REQUEST_ALREADY_PREPARED',
          task: found.task, replay: true };
      }
      if (task.intent === 'TRADES_PROVIDER_RESPOND_TO_EVIDENCE_REQUEST') {
        if (!providerStore || typeof providerStore.getEvidenceRequest !== 'function' ||
            typeof providerStore.submitEvidenceResponse !== 'function') {
          return fail('TRADES_PROVIDER_EVIDENCE_RESPONSE_NOT_CONFIGURED');
        }
        const request = await providerStore.getEvidenceRequest(actorId);
        if (!request.ok) return request;
        if (!request.request) return fail('TRADES_PROVIDER_NO_OPEN_EVIDENCE_REQUEST');
        const journeyId = 'trades-provider-evidence-' + task.taskId;
        const existing = await getJourney(journeyStore, actorId, journeyId);
        if (existing.ok) {
          const journey = existing.journey;
          if (journey.taskId !== task.taskId || journey.capability !== this.capabilityId ||
              journey.data?.adapter !== ADAPTER || journey.data?.mode !== 'PROVIDER_EVIDENCE_RESPONSE' ||
              journey.data?.reviewDecisionId !== request.request.reviewDecisionId) {
            return fail('TRADES_PROVIDER_EVIDENCE_JOURNEY_IDENTITY_CONFLICT');
          }
          if (journey.status !== 'ACTIVE') return fail('TRADES_PROVIDER_EVIDENCE_JOURNEY_NOT_ACTIVE');
          const synced = await syncTaskQuestion(actorId, task.taskId, journey.currentQuestion, now);
          return synced.ok
            ? { ok: true, outcome: 'TRADES_PROVIDER_EVIDENCE_RESPONSE_INPUT_REQUIRED',
                task: synced.task, journey, replay: true }
            : fail('TRADES_PROVIDER_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
        }
        if (request.request.alreadyResponded) {
          return fail('TRADES_PROVIDER_EVIDENCE_RESPONSE_ALREADY_SUBMITTED');
        }
        const currentQuestion = {
          questionId: 'trades-provider:evidence-response',
          text: 'Please explain how you have addressed the reviewer’s request. Include the names or reference details of any supporting documents you have, but do not send ID numbers or sensitive personal information. This records your response only; it does not upload or verify files.',
          answerContract: { type: 'free_text', maxLength: 2000 }
        };
        const created = await createJourney(journeyStore, {
          actorId, journeyId, taskId: task.taskId, capability: this.capabilityId,
          currentQuestion,
          data: { adapter: ADAPTER, mode: 'PROVIDER_EVIDENCE_RESPONSE', stepIndex: 0,
            reviewDecisionId: request.request.reviewDecisionId,
            profileVersion: request.request.profileVersion }
        }, now);
        if (!created.ok) return created;
        const synced = await syncTaskQuestion(actorId, task.taskId, currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRADES_PROVIDER_EVIDENCE_RESPONSE_INPUT_REQUIRED',
              task: synced.task, journey: created.journey }
          : fail('TRADES_PROVIDER_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
      }
      if (task.intent === 'TRADES_PROVIDER_STATUS') {
        if (!providerStore || typeof providerStore.getVerificationProgress !== 'function') {
          return fail('TRADES_PROVIDER_STATUS_NOT_CONFIGURED');
        }
        const result = await providerStore.getVerificationProgress(actorId);
        if (!result.ok) return result;
        if (!result.provider) {
          const message = 'I cannot find a tradesperson profile registered to this WhatsApp account. If you registered using another account, use that same account to check its status.';
          const prepared = await transitionTask(taskStore, {
            actorId, taskId: task.taskId, expectedVersion: found.task.version,
            nextStatus: 'PREPARED',
            patch: { preparedActionRef: { kind: 'TRADES_PROVIDER_STATUS', outcome: 'PROFILE_NOT_FOUND', externalActionsPerformed: false } }
          }, now);
          return prepared.ok
            ? { ok: true, outcome: 'TRADES_PROVIDER_PROFILE_NOT_FOUND', task: prepared.task, message }
            : fail('TRADES_PROVIDER_STATUS_TASK_PERSISTENCE_PENDING', { retrySafe: true, reason: prepared.code });
        }
        const provider = result.provider;
        const verificationText = {
          AWAITING_INDEPENDENT_REVIEW: 'No independent verification decision has been recorded yet',
          MORE_EVIDENCE_REQUIRED: 'The reviewer has requested more evidence',
          VERIFIED_CURRENT: 'Independently verified and current',
          REVERIFICATION_REQUIRED: 'Verification has expired and must be renewed',
          NOT_APPROVED: 'The application was not approved',
          STATUS_REQUIRES_SUPPORT: 'The status needs support review'
        }[provider.verificationStatus] || 'Status unavailable';
        const verificationBasisText = provider.verificationRoute
          ? 'Verified by: ' + (provider.verificationRoute === 'CONTRACTED_VERIFICATION_PARTNER' ? 'a contracted verification partner' : 'an official authority or issuer') +
            (provider.verificationAuthorityId ? ' (' + provider.verificationAuthorityId + ')' : '') +
            (provider.verificationAuthorityReference ? '; external reference: ' + provider.verificationAuthorityReference : '') +
            (provider.verificationAuthorityCheckedAt ? '; checked: ' + new Date(provider.verificationAuthorityCheckedAt).toISOString() : '')
          : null;
        const listingText = {
          CONSENT_NOT_ACTIVE: 'Public listing consent is not active',
          ELIGIBLE_FOR_PUBLIC_SEARCH: 'Eligible for public search, subject to matching the customer\'s trade and service area',
          NOT_CURRENTLY_DISCOVERABLE: 'Not currently visible in customer search'
        }[provider.publicListingStatus] || 'Public listing status unavailable';
        const availabilityText = {
          AVAILABLE: 'Available',
          LIMITED: 'Limited availability',
          UNAVAILABLE: 'Unavailable',
          NOT_DECLARED: 'Not declared'
        }[provider.availabilityStatus] || 'Not declared';
        const dateText = (value) => Number.isFinite(value)
          ? new Date(value).toISOString().slice(0, 10) : null;
        const expiry = dateText(provider.verificationValidUntil);
        const lastReview = dateText(provider.lastReviewedAt);
        const lines = [
          'Your tradesperson profile: ' + provider.businessName,
          'Trade: ' + provider.trade,
          'Verification: ' + verificationText + '.',
          verificationBasisText,
          Array.isArray(provider.verifiedScopes) && provider.verifiedScopes.length
            ? 'Verified trade scope(s): ' + provider.verifiedScopes.join(', ') : null,
          expiry ? 'Verification valid until: ' + expiry + '.' : null,
          lastReview ? 'Last review decision recorded: ' + lastReview + '.' : null,
          provider.verificationStatus === 'MORE_EVIDENCE_REQUIRED'
            ? (provider.evidenceRequest
              ? 'Evidence requested by the reviewer: ' + provider.evidenceRequest
              : 'The reviewer requested more evidence but did not provide a reason in the recorded decision.')
            : null,
          'Public listing: ' + listingText + '.',
          'Your declared availability: ' + availabilityText + '.',
          'mrAI records the status supplied by its verification workflow; it does not itself certify trade qualifications.'
        ].filter(Boolean);
        const prepared = await transitionTask(taskStore, {
          actorId, taskId: task.taskId, expectedVersion: found.task.version,
          nextStatus: 'PREPARED',
          patch: { preparedActionRef: {
            kind: 'TRADES_PROVIDER_STATUS',
            verificationStatus: provider.verificationStatus,
            publicListingStatus: provider.publicListingStatus,
            externalActionsPerformed: false
          } }
        }, now);
        return prepared.ok
          ? { ok: true, outcome: 'TRADES_PROVIDER_STATUS_RETURNED', task: prepared.task,
              providerStatus: provider, message: lines.join('\n') }
          : fail('TRADES_PROVIDER_STATUS_TASK_PERSISTENCE_PENDING', { retrySafe: true, reason: prepared.code });
      }
      if (task.intent === 'TRADES_PROVIDER_REGISTER') {
        if (!providerStore) return fail('TRADES_PROVIDER_REGISTRATION_NOT_CONFIGURED');
        const journeyId = 'trades-provider-' + task.taskId;
        const existingProvider = await getJourney(journeyStore, actorId, journeyId);
        if (existingProvider.ok) {
          const journey = existingProvider.journey;
          if (journey.taskId !== task.taskId || journey.capability !== this.capabilityId ||
              journey.data?.adapter !== ADAPTER || journey.data?.mode !== 'PROVIDER_REGISTER') {
            return fail('TRADES_PROVIDER_JOURNEY_IDENTITY_CONFLICT');
          }
          if (journey.status !== 'ACTIVE') return fail('TRADES_PROVIDER_JOURNEY_NOT_ACTIVE');
          const synced = await syncTaskQuestion(actorId, task.taskId, journey.currentQuestion, now);
          return synced.ok
            ? { ok: true, outcome: 'TRADES_PROVIDER_REGISTRATION_RESUMED', task: synced.task, journey, replay: true }
            : fail('TRADES_PROVIDER_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
        }
        const entity = (names) => readEntity(task, names);
        const data = {
          adapter: ADAPTER, mode: 'PROVIDER_REGISTER',
          businessName: entity(['business_name', 'business']),
          trade: entity(['trade']),
          specialisations: readEntityValues(task, ['specialisation', 'specialization']),
          serviceAreas: readEntityValues(task, ['service_area', 'location', 'areas_served']),
          experience: entity(['experience']),
          credentialClaims: readEntityValues(task, ['qualification', 'registration', 'licence', 'license', 'insurance']),
          authorityCredentials: entity(['authority_credentials', 'registration_details', 'registration_number']),
          publicListingConsent: entity(['public_listing_consent', 'consent'])
        };
        const index = PROVIDER_QUESTIONS.findIndex((item) => !clean(data[item.key], item.maxLength) ||
          (item.key === 'publicListingConsent' && !/^(yes|i agree|agree)$/i.test(clean(data[item.key], 12))));
        if (index < 0) return this.prepareProvider({ actorId, task, data, now });
        const currentQuestion = providerQuestionFor(index);
        const created = await createJourney(journeyStore, {
          actorId, journeyId, taskId: task.taskId, capability: this.capabilityId,
          currentQuestion, data: { ...data, adapter: ADAPTER, mode: 'PROVIDER_REGISTER', stepIndex: index }
        }, now);
        if (!created.ok) return created;
        const synced = await syncTaskQuestion(actorId, task.taskId, currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRADES_PROVIDER_REGISTRATION_INFORMATION_REQUIRED', task: synced.task, journey: created.journey }
          : fail('TRADES_PROVIDER_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
      }
      if (task.intent === 'TRADES_PROVIDER_WITHDRAW_LISTING') {
        if (!providerStore || typeof providerStore.getOwned !== 'function' ||
            typeof providerStore.withdrawPublicListingConsent !== 'function') {
          return fail('TRADES_PROVIDER_CONSENT_CONTROLS_NOT_CONFIGURED');
        }
        const owned = await providerStore.getOwned(actorId);
        if (!owned.ok) return owned;
        if (!owned.provider || owned.provider.publicListingConsent !== true) {
          return { ok: true, outcome: 'TRADES_PROVIDER_LISTING_ALREADY_PRIVATE',
            message: 'There is no active public listing consent on your provider profile.' };
        }
        const journeyId = 'trades-provider-withdraw-' + task.taskId;
        const existing = await getJourney(journeyStore, actorId, journeyId);
        if (existing.ok) {
          const journey = existing.journey;
          if (journey.taskId !== task.taskId || journey.capability !== this.capabilityId ||
              journey.data?.adapter !== ADAPTER || journey.data?.mode !== 'PROVIDER_WITHDRAW') {
            return fail('TRADES_PROVIDER_WITHDRAW_JOURNEY_IDENTITY_CONFLICT');
          }
          if (journey.status !== 'ACTIVE') return fail('TRADES_PROVIDER_WITHDRAW_JOURNEY_NOT_ACTIVE');
          const synced = await syncTaskQuestion(actorId, task.taskId, journey.currentQuestion, now);
          return synced.ok
            ? { ok: true, outcome: 'TRADES_PROVIDER_WITHDRAW_CONFIRMATION_REQUIRED',
                task: synced.task, journey, replay: true }
            : fail('TRADES_PROVIDER_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
        }
        const currentQuestion = {
          questionId: 'trades-provider:withdraw-listing',
          text: 'Do you want me to remove your business from public tradesperson search? Your private provider record will remain. Reply yes to confirm or no to keep it listed.',
          answerContract: { type: 'free_text', maxLength: 12 }
        };
        const created = await createJourney(journeyStore, {
          actorId, journeyId, taskId: task.taskId, capability: this.capabilityId,
          currentQuestion,
          data: { adapter: ADAPTER, mode: 'PROVIDER_WITHDRAW', stepIndex: 0 }
        }, now);
        if (!created.ok) return created;
        const synced = await syncTaskQuestion(actorId, task.taskId, currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRADES_PROVIDER_WITHDRAW_CONFIRMATION_REQUIRED',
              task: synced.task, journey: created.journey }
          : fail('TRADES_PROVIDER_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
      }
      if (task.intent === 'TRADES_PROVIDER_UPDATE_AVAILABILITY') {
        if (!providerStore || typeof providerStore.getOwned !== 'function' ||
            typeof providerStore.setAvailability !== 'function') {
          return fail('TRADES_PROVIDER_AVAILABILITY_CONTROLS_NOT_CONFIGURED');
        }
        const owned = await providerStore.getOwned(actorId);
        if (!owned.ok) return owned;
        if (!owned.provider) return fail('TRADES_PROVIDER_PROFILE_NOT_FOUND');
        const journeyId = 'trades-provider-availability-' + task.taskId;
        const existing = await getJourney(journeyStore, actorId, journeyId);
        if (existing.ok) {
          const journey = existing.journey;
          if (journey.taskId !== task.taskId || journey.capability !== this.capabilityId ||
              journey.data?.adapter !== ADAPTER || journey.data?.mode !== 'PROVIDER_AVAILABILITY') {
            return fail('TRADES_PROVIDER_AVAILABILITY_JOURNEY_IDENTITY_CONFLICT');
          }
          if (journey.status !== 'ACTIVE') return fail('TRADES_PROVIDER_AVAILABILITY_JOURNEY_NOT_ACTIVE');
          const synced = await syncTaskQuestion(actorId, task.taskId, journey.currentQuestion, now);
          return synced.ok
            ? { ok: true, outcome: 'TRADES_PROVIDER_AVAILABILITY_INPUT_REQUIRED',
                task: synced.task, journey, replay: true }
            : fail('TRADES_PROVIDER_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
        }
        const currentQuestion = {
          questionId: 'trades-provider:availability',
          text: 'What is your current work availability? Reply available, limited, or unavailable.',
          answerContract: { type: 'free_text', maxLength: 24 }
        };
        const created = await createJourney(journeyStore, {
          actorId, journeyId, taskId: task.taskId, capability: this.capabilityId,
          currentQuestion,
          data: { adapter: ADAPTER, mode: 'PROVIDER_AVAILABILITY', stepIndex: 0 }
        }, now);
        if (!created.ok) return created;
        const synced = await syncTaskQuestion(actorId, task.taskId, currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRADES_PROVIDER_AVAILABILITY_INPUT_REQUIRED',
              task: synced.task, journey: created.journey }
          : fail('TRADES_PROVIDER_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
      }
      if (task.intent === 'TRADES_QUOTE') {
        const journeyId = 'trades-quote-' + task.taskId;
        const existingQuote = await getJourney(journeyStore, actorId, journeyId);
        if (existingQuote.ok) {
          const journey = existingQuote.journey;
          if (journey.taskId !== task.taskId || journey.capability !== this.capabilityId ||
              journey.data?.adapter !== ADAPTER || journey.data?.mode !== 'QUOTE') {
            return fail('TRADES_QUOTE_JOURNEY_IDENTITY_CONFLICT');
          }
          if (journey.status !== 'ACTIVE') return fail('TRADES_QUOTE_JOURNEY_NOT_ACTIVE');
          const synced = await syncTaskQuestion(actorId, task.taskId, journey.currentQuestion, now);
          return synced.ok
            ? { ok: true, outcome: 'TRADES_QUOTE_RESUMED', task: synced.task, journey, replay: true }
            : fail('TRADES_QUOTE_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
        }
        const entity = (names) => readEntity(task, names);
        const inputModality = inboundPayload?.inputModality === 'VOICE_TRANSCRIPT' ||
          professionalWorkContext?.inputModality === 'VOICE_TRANSCRIPT' ||
          professionalWorkContext?.context?.inputModality === 'VOICE_TRANSCRIPT'
          ? 'VOICE_TRANSCRIPT' : 'TEXT';
        const data = {
          adapter: ADAPTER, mode: 'QUOTE', inputModality,
          jobId: entity(['job_id', 'jobid', 'request_id']),
          trade: entity(['trade']),
          business: entity(['business', 'business_name']),
          vat: entity(['vat']),
          customer: entity(['customer']),
          job: entity(['job', 'service']),
          location: entity(['location']),
          items: readEntityValues(task, ['items', 'materials']),
          valid: entity(['valid', 'validity']),
          extra: entity(['notes', 'extra'])
        };
        const index = QUOTE_QUESTIONS.findIndex((item) => {
          const value = clean(data[item.key], item.maxLength || 600);
          if (!value || value.length < (item.minLength || 1)) return true;
          return Boolean(validateQuoteAnswer(item, value));
        });
        if (index < 0) return this.prepareQuote({ actorId, task, data, now });
        const currentQuestion = quoteQuestionFor(index);
        const created = await createJourney(journeyStore, {
          actorId, journeyId, taskId: task.taskId, capability: this.capabilityId,
          currentQuestion, data: { ...data, adapter: ADAPTER, mode: 'QUOTE', stepIndex: index }
        }, now);
        if (!created.ok) return created;
        const synced = await syncTaskQuestion(actorId, task.taskId, currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRADES_QUOTE_INFORMATION_REQUIRED', task: synced.task, journey: created.journey }
          : fail('TRADES_QUOTE_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
      }
      const existing = await getJourney(journeyStore, actorId, 'trades-intake-' + task.taskId);
      if (existing.ok) {
        const journey = existing.journey;
        if (journey.taskId !== task.taskId || journey.capability !== this.capabilityId ||
            journey.data?.adapter !== ADAPTER) return fail('TRADES_JOURNEY_IDENTITY_CONFLICT');
        if (journey.status !== 'ACTIVE') return fail('TRADES_JOURNEY_NOT_ACTIVE');
        const synced = await syncTaskQuestion(actorId, task.taskId, journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRADES_INTAKE_RESUMED', task: synced.task, journey, replay: true }
          : fail('TRADES_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
      }

      const inputModality = inboundPayload?.inputModality === 'VOICE_TRANSCRIPT' ||
        professionalWorkContext?.inputModality === 'VOICE_TRANSCRIPT' ||
        professionalWorkContext?.context?.inputModality === 'VOICE_TRANSCRIPT'
        ? 'VOICE_TRANSCRIPT' : 'TEXT';
      const data = {
        adapter: ADAPTER,
        inputModality,
        service: readEntity(task, ['service', 'problem', 'job_description']),
        trade: readEntity(task, ['trade']),
        specialisation: readEntity(task, ['specialisation', 'specialization', 'service_type']),
        location: readEntity(task, ['location', 'suburb', 'town']),
        urgency: readEntity(task, ['urgency']),
        budget: readEntity(task, ['budget'])
      };
      let index = QUESTION_ORDER.findIndex((item) => !clean(data[item.key]));
      if (index < 0) {
        const prepared = await prepare(actorId, task, data, now);
        return prepared;
      }
      const currentQuestion = questionFor(index);
      const created = await createJourney(journeyStore, {
        actorId, journeyId: 'trades-intake-' + task.taskId, taskId: task.taskId,
        capability: this.capabilityId, currentQuestion,
        data: { ...data, adapter: ADAPTER, stepIndex: index }
      }, now);
      if (!created.ok) return created;
      const synced = await syncTaskQuestion(actorId, task.taskId, currentQuestion, now);
      return synced.ok
        ? { ok: true, outcome: 'TRADES_INTAKE_INFORMATION_REQUIRED',
            task: synced.task, journey: created.journey }
        : fail('TRADES_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
    },

    async prepareProvider({ actorId, task, data, now = Date.now(), journey = null } = {}) {
      if (!providerStore || !actorId || task?.actorId !== actorId ||
          task.intent !== 'TRADES_PROVIDER_REGISTER' || task.capabilityId !== this.capabilityId ||
          data?.adapter !== ADAPTER || data?.mode !== 'PROVIDER_REGISTER') {
        return fail('INVALID_TRADES_PROVIDER_REGISTRATION');
      }
      if (!/^(yes|i agree|agree)$/i.test(clean(data.publicListingConsent, 12))) {
        return fail('TRADES_PROVIDER_PUBLIC_LISTING_CONSENT_REQUIRED');
      }
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.status === 'PREPARED') {
        return { ok: true, outcome: 'TRADES_PROVIDER_REGISTRATION_ALREADY_SAVED', task: found.task, replay: true };
      }
      const registered = await providerStore.register(actorId, {
        businessName: clean(data.businessName, 160), trade: clean(data.trade, 120),
        specialisations: parseProviderList(data.specialisations),
        serviceAreas: parseProviderList(data.serviceAreas),
        experience: clean(data.experience, 500),
        credentialClaims: parseProviderList(data.credentialClaims),
        authorityCredentials: clean(data.authorityCredentials, 400),
        publicListingConsent: true
      });
      if (!registered.ok) return registered;
      const saved = await transitionTask(taskStore, {
        actorId, taskId: task.taskId, expectedVersion: found.task.version,
        nextStatus: 'PREPARED', patch: { preparedActionRef: {
          kind: 'TRADES_PROVIDER_REGISTRATION', verificationStatus: 'PENDING_REVIEW',
          publicListingConsent: true, publicListingStatus: 'HIDDEN_UNTIL_VERIFIED',
          externalActionsPerformed: false
        } }
      }, now);
      return saved.ok
        ? { ok: true, outcome: 'TRADES_PROVIDER_REGISTERED_PENDING_VERIFICATION',
            task: saved.task, journey,
            message: 'Your provider profile is saved privately. It is awaiting verification and is not visible to customers yet.' }
        : fail('TRADES_PROVIDER_TASK_PERSISTENCE_PENDING', { retrySafe: true, reason: saved.code });
    },

    async prepareQuote({ actorId, task, data, now = Date.now(), journey = null } = {}) {
      if (!actorId || task?.actorId !== actorId || task.intent !== 'TRADES_QUOTE' ||
          task.capabilityId !== this.capabilityId || data?.adapter !== ADAPTER || data?.mode !== 'QUOTE') {
        return fail('INVALID_TRADES_QUOTE_PREPARATION');
      }
      const generatedQuote = TRADES.problems[0].finish(data, null, {});
      const jobId = clean(data.jobId, 160);
      const quote = jobId && typeof generatedQuote === 'string'
        ? generatedQuote.replace(/I have \*not\* sent this to anyone\.[^\n]*/,
            'This quotation is attached to job ' + jobId + ' for customer review. No external message or booking has been made.')
        : generatedQuote;
      if (typeof quote !== 'string' || !quote.includes('QUOTATION (DRAFT, not sent)') ||
          (jobId && quote === generatedQuote)) {
        return fail('TRADES_QUOTE_DRAFT_GENERATION_FAILED');
      }
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.status === 'PREPARED') {
        const priorAction = found.task.preparedActionRef || null;
        const priorJobResult = priorAction?.jobId && typeof jobStore?.getAccessible === 'function'
          ? await jobStore.getAccessible(actorId, priorAction.jobId) : null;
        if (priorJobResult && !priorJobResult.ok) return priorJobResult;
        return { ok: true, outcome: 'TRADES_QUOTE_DRAFT_ALREADY_PREPARED',
          task: found.task, quote: priorAction,
          job: priorJobResult?.job || null, replay: true };
      }
      let submittedQuote = null;
      if (clean(data.jobId, 160)) {
        if (!jobLifecycleStore || typeof jobLifecycleStore.submitQuote !== 'function') {
          return fail('TRADES_JOB_QUOTE_SUBMISSION_NOT_CONFIGURED');
        }
        submittedQuote = await jobLifecycleStore.submitQuote({
          providerActorId: actorId, jobId: clean(data.jobId, 160), quoteDraft: quote,
          quoteDetails: { trade: clean(data.trade, 120), business: clean(data.business, 80),
            customer: clean(data.customer, 80), job: clean(data.job, 500),
            location: clean(data.location, 160), inputModality: data.inputModality || 'TEXT' }
        });
        if (!submittedQuote.ok) return submittedQuote;
      }
      const prepared = {
        kind: submittedQuote ? 'TRADES_JOB_QUOTE_SUBMISSION' : 'TRADES_QUOTE_DRAFT',
        jobId: clean(data.jobId, 160) || null,
        quoteId: submittedQuote?.quote?.quoteId || null,
        trade: clean(data.trade, 120), business: clean(data.business, 80),
        customer: clean(data.customer, 80), job: clean(data.job, 500),
        location: clean(data.location, 160), quoteDraft: quote,
        quoteStatus: submittedQuote ? 'SUBMITTED_TO_CUSTOMER_IN_APP' : 'DRAFT_NOT_SENT',
        approvalStatus: submittedQuote ? 'AWAITING_CUSTOMER_DECISION' : 'NOT_REQUESTED',
        externalActionsPerformed: false, customerContacted: false,
        source: 'CORE_TRADES_ADAPTER_REUSING_EXISTING_QUOTE_RULEBOOK',
        inputModality: data.inputModality || 'TEXT'
      };
      const saved = await transitionTask(taskStore, {
        actorId, taskId: task.taskId, expectedVersion: found.task.version,
        nextStatus: 'PREPARED', patch: { preparedActionRef: prepared,
          confirmedInputs: Object.entries(data).filter(([key, value]) =>
            !['adapter', 'mode', 'stepIndex'].includes(key) && value != null && value !== '')
            .map(([key, value]) => ({ key, value })) }
      }, now);
      return saved.ok
        ? { ok: true, outcome: submittedQuote ? 'TRADES_JOB_QUOTE_SUBMITTED' : 'TRADES_QUOTE_DRAFT_PREPARED',
            task: saved.task, quote: prepared, job: submittedQuote?.job || null, journey,
            message: submittedQuote
              ? 'Your quote is saved against job ' + data.jobId + ' for the customer to review. Quote reference: ' + submittedQuote.quote.quoteId + '. No WhatsApp message has been sent directly and no booking has been made; a separate verified notification step may queue a notice.'
              : 'Your quotation draft is ready. It has not been sent to the customer.' }
        : fail('TRADES_QUOTE_PERSISTENCE_PENDING', { retrySafe: true, reason: saved.code });
    },

    async advance({ actorId, journey, answer, inboundEventId, now = Date.now() } = {}) {
      if (!journey || journey.capability !== this.capabilityId ||
          journey.data?.adapter !== ADAPTER || journey.status !== 'ACTIVE') {
        return fail('TRADES_JOURNEY_NOT_OWNED_BY_ADAPTER');
      }
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      const schema = resolveTradesIntakeAnswerSchema(journey);
      if (!schema || !schema.validate(answer)) return fail('TRADES_ANSWER_REJECTED');
      if (journey.data.mode === 'PROVIDER_EVIDENCE_RESPONSE') {
        if (journey.currentQuestion.questionId !== 'trades-provider:evidence-response' ||
            typeof journey.data.reviewDecisionId !== 'string' ||
            !Number.isSafeInteger(journey.data.profileVersion)) {
          return fail('TRADES_PROVIDER_EVIDENCE_QUESTION_STATE_MISMATCH');
        }
        const submitted = await providerStore.submitEvidenceResponse(actorId, {
          reviewDecisionId: journey.data.reviewDecisionId,
          profileVersion: journey.data.profileVersion,
          response: clean(answer, 2000)
        });
        if (!submitted.ok) return submitted;
        const advanced = await advanceJourney(journeyStore, {
          actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
          questionId: journey.currentQuestion.questionId, answer: clean(answer, 2000),
          inboundEventId, validateAnswer: schema.validate,
          nextQuestion: null,
          nextData: { ...journey.data, stepIndex: 1, responseId: submitted.responseId }
        }, now);
        if (!advanced.ok) return { ...advanced, retrySafe: true };
        const prepared = await transitionTask(taskStore, {
          actorId, taskId: journey.taskId, expectedVersion: taskResult.task.version,
          nextStatus: 'PREPARED',
          patch: { preparedActionRef: {
            kind: 'TRADES_PROVIDER_EVIDENCE_RESPONSE',
            responseId: submitted.responseId,
            reviewDecisionId: journey.data.reviewDecisionId,
            externalActionsPerformed: false
          } }
        }, now);
        if (!prepared.ok) return fail('TRADES_PROVIDER_EVIDENCE_TASK_PERSISTENCE_PENDING',
          { retrySafe: true, reason: prepared.code });
        return { ok: true, outcome: submitted.outcome, task: prepared.task,
          journey: advanced.journey,
          message: 'Your response has been recorded for the independent reviewer. Your verification status has not changed. Supporting files have not been uploaded or verified.' };
      }
      if (journey.data.mode === 'PROVIDER_WITHDRAW') {
        if (journey.currentQuestion.questionId !== 'trades-provider:withdraw-listing') {
          return fail('TRADES_PROVIDER_WITHDRAW_QUESTION_STATE_MISMATCH');
        }
        const decision = clean(answer, 12).toLowerCase();
        if (!['yes', 'no'].includes(decision)) {
          return { ok: false, code: 'TRADES_PROVIDER_WITHDRAW_ANSWER_INVALID',
            message: 'Please reply yes or no. Nothing has been changed.' };
        }
        if (decision === 'yes') {
          const withdrawn = await providerStore.withdrawPublicListingConsent(actorId);
          if (!withdrawn.ok) return { ...withdrawn, retrySafe: true };
        }
        const advanced = await advanceJourney(journeyStore, {
          actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
          questionId: journey.currentQuestion.questionId, answer: decision,
          inboundEventId, validateAnswer: schema.validate,
          nextQuestion: null,
          nextData: { ...journey.data, decision, stepIndex: 1 }
        }, now);
        if (!advanced.ok) return advanced;
        const prepared = await transitionTask(taskStore, {
          actorId, taskId: journey.taskId, expectedVersion: taskResult.task.version,
          nextStatus: 'PREPARED',
          patch: { preparedActionRef: {
            kind: 'TRADES_PROVIDER_LISTING_CONSENT_DECISION',
            outcome: decision === 'yes' ? 'PUBLIC_LISTING_WITHDRAWN' : 'PUBLIC_LISTING_RETAINED',
            publicListingConsent: decision !== 'yes',
            externalActionsPerformed: false
          } }
        }, now);
        if (!prepared.ok) return fail('TRADES_PROVIDER_WITHDRAW_TASK_PERSISTENCE_PENDING',
          { retrySafe: true, reason: prepared.code });
        return {
          ok: true,
          outcome: decision === 'yes' ? 'TRADES_PROVIDER_LISTING_WITHDRAWN' : 'TRADES_PROVIDER_LISTING_RETAINED',
          task: prepared.task, journey: advanced.journey,
          message: decision === 'yes'
            ? 'Your business has been removed from public tradesperson search. Your private provider record and verification history remain.'
            : 'Your public listing consent remains unchanged. Nothing was removed.'
        };
      }
      if (journey.data.mode === 'PROVIDER_AVAILABILITY') {
        if (journey.currentQuestion.questionId !== 'trades-provider:availability') {
          return fail('TRADES_PROVIDER_AVAILABILITY_QUESTION_STATE_MISMATCH');
        }
        const selected = clean(answer, 24).toLowerCase();
        const availabilityStatus = selected === 'available' ? 'AVAILABLE'
          : selected === 'limited' ? 'LIMITED'
            : selected === 'unavailable' ? 'UNAVAILABLE' : null;
        if (!availabilityStatus) {
          return { ok: false, code: 'TRADES_PROVIDER_AVAILABILITY_ANSWER_INVALID',
            message: 'Please reply available, limited, or unavailable. Your current setting has not changed.' };
        }
        const updated = await providerStore.setAvailability(actorId, availabilityStatus);
        if (!updated.ok) return { ...updated, retrySafe: true };
        const advanced = await advanceJourney(journeyStore, {
          actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
          questionId: journey.currentQuestion.questionId, answer: selected,
          inboundEventId, validateAnswer: schema.validate,
          nextQuestion: null,
          nextData: { ...journey.data, availabilityStatus, stepIndex: 1 }
        }, now);
        if (!advanced.ok) return { ...advanced, retrySafe: true };
        const prepared = await transitionTask(taskStore, {
          actorId, taskId: journey.taskId, expectedVersion: taskResult.task.version,
          nextStatus: 'PREPARED',
          patch: { preparedActionRef: {
            kind: 'TRADES_PROVIDER_AVAILABILITY_UPDATE',
            availabilityStatus,
            externalActionsPerformed: false
          } }
        }, now);
        if (!prepared.ok) return fail('TRADES_PROVIDER_AVAILABILITY_TASK_PERSISTENCE_PENDING',
          { retrySafe: true, reason: prepared.code });
        return {
          ok: true, outcome: 'TRADES_PROVIDER_AVAILABILITY_UPDATED',
          task: prepared.task, journey: advanced.journey,
          message: 'Your availability is updated. This is your declared availability, not a live appointment confirmation.'
        };
      }
      if (journey.data.mode === 'PROVIDER_REGISTER') {
        const providerItem = PROVIDER_QUESTIONS[journey.data.stepIndex];
        if (!providerItem || journey.currentQuestion.questionId !== 'trades-provider:' + providerItem.key) {
          return fail('TRADES_PROVIDER_QUESTION_STATE_MISMATCH');
        }
        const providerAnswer = clean(answer, providerItem.maxLength);
        if (providerItem.key === 'publicListingConsent' && !/^(yes|i agree|agree|no)$/i.test(providerAnswer)) {
          return { ok: false, code: 'TRADES_PROVIDER_CONSENT_ANSWER_INVALID',
            message: 'Please answer yes or no so I can record your listing choice clearly.' };
        }
        if (providerItem.key === 'publicListingConsent' && /^no$/i.test(providerAnswer)) {
          return { ok: false, code: 'TRADES_PROVIDER_LISTING_CONSENT_DECLINED',
            message: 'I will not publish or register a public listing without your explicit consent. No profile has been submitted.' };
        }
        const providerData = { ...journey.data, [providerItem.key]: providerAnswer };
        if (providerItem.key === 'specialisations') providerData.specialisations = providerAnswer;
        if (providerItem.key === 'serviceAreas') providerData.serviceAreas = providerAnswer;
        if (providerItem.key === 'credentialClaims') providerData.credentialClaims = providerAnswer;
        const nextIndex = PROVIDER_QUESTIONS.findIndex((item, index) =>
          index > journey.data.stepIndex && !clean(providerData[item.key], item.maxLength));
        const nextQuestion = nextIndex >= 0 ? providerQuestionFor(nextIndex) : null;
        const advanced = await advanceJourney(journeyStore, {
          actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
          questionId: journey.currentQuestion.questionId, answer: providerAnswer,
          inboundEventId, validateAnswer: schema.validate,
          nextQuestion, nextData: { ...providerData, stepIndex: nextIndex >= 0 ? nextIndex : PROVIDER_QUESTIONS.length }
        }, now);
        if (!advanced.ok) return advanced;
        if (nextQuestion) {
          const synced = await syncTaskQuestion(actorId, journey.taskId, nextQuestion, now);
          return synced.ok
            ? { ok: true, outcome: 'TRADES_PROVIDER_REGISTRATION_INFORMATION_REQUIRED',
                task: synced.task, journey: advanced.journey }
            : fail('TRADES_PROVIDER_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
        }
        return this.prepareProvider({ actorId, task: taskResult.task, data: providerData, now, journey: advanced.journey });
      }
      if (journey.data.mode === 'QUOTE') {
        const quoteItem = QUOTE_QUESTIONS[journey.data.stepIndex];
        if (!quoteItem || journey.currentQuestion.questionId !== 'trades-quote:' + quoteItem.key) {
          return fail('TRADES_QUOTE_QUESTION_STATE_MISMATCH');
        }
        const quoteAnswer = clean(answer, quoteItem.maxLength || 600);
        const validationMessage = validateQuoteAnswer(quoteItem, quoteAnswer);
        if (validationMessage) return { ok: false, code: 'TRADES_QUOTE_ANSWER_NEEDS_CORRECTION', message: validationMessage };
        const quoteData = { ...journey.data, [quoteItem.key]: quoteAnswer };
        const nextIndex = QUOTE_QUESTIONS.findIndex((entry, index) => {
          if (index <= journey.data.stepIndex) return false;
          const value = clean(quoteData[entry.key], entry.maxLength || 600);
          if (!value || value.length < (entry.minLength || 1)) return true;
          return typeof entry.validate === 'function' && Boolean(entry.validate(value));
        });
        const nextQuestion = nextIndex >= 0 ? quoteQuestionFor(nextIndex) : null;
        const advancedQuote = await advanceJourney(journeyStore, {
          actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
          questionId: journey.currentQuestion.questionId, answer: quoteAnswer,
          inboundEventId, validateAnswer: schema.validate,
          nextQuestion, nextData: { ...quoteData, stepIndex: nextIndex >= 0 ? nextIndex : QUOTE_QUESTIONS.length }
        }, now);
        if (!advancedQuote.ok) return advancedQuote;
        if (nextQuestion) {
          const synced = await syncTaskQuestion(actorId, journey.taskId, nextQuestion, now);
          return synced.ok
            ? { ok: true, outcome: 'TRADES_QUOTE_INFORMATION_REQUIRED', task: synced.task, journey: advancedQuote.journey }
            : fail('TRADES_QUOTE_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
        }
        return this.prepareQuote({ actorId, task: taskResult.task, data: quoteData, now, journey: advancedQuote.journey });
      }
      const item = QUESTION_ORDER[journey.data.stepIndex];
      if (!item || journey.currentQuestion.questionId !== 'trades-intake:' + item.key) {
        return fail('TRADES_QUESTION_STATE_MISMATCH');
      }
      const data = { ...journey.data, [item.key]: clean(answer, item.maxLength) };
      const nextIndex = QUESTION_ORDER.findIndex((entry, index) => index > journey.data.stepIndex && !clean(data[entry.key]));
      const nextQuestion = nextIndex >= 0 ? questionFor(nextIndex) : null;
      const advanced = await advanceJourney(journeyStore, {
        actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
        questionId: journey.currentQuestion.questionId, answer: clean(answer, item.maxLength),
        inboundEventId, validateAnswer: schema.validate,
        nextQuestion, nextData: { ...data, stepIndex: nextIndex >= 0 ? nextIndex : QUESTION_ORDER.length }
      }, now);
      if (!advanced.ok) return advanced;
      if (nextQuestion) {
        const synced = await syncTaskQuestion(actorId, journey.taskId, nextQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRADES_INTAKE_INFORMATION_REQUIRED',
              task: synced.task, journey: advanced.journey }
          : fail('TRADES_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
      }
      const prepared = await prepare(actorId, taskResult.task, data, now);
      return prepared.ok ? { ...prepared, journey: advanced.journey } : prepared;
    },

    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      if (!actorId || !journeyId) return fail('TRADES_RECONCILIATION_IDENTITY_REQUIRED');
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (journey.capability !== this.capabilityId || journey.data?.adapter !== ADAPTER) {
        return fail('TRADES_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      }
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      if (journey.status === 'ACTIVE') {
        const synced = await syncTaskQuestion(actorId, journey.taskId, journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRADES_TASK_STATE_RECONCILED', task: synced.task }
          : fail('TRADES_RECONCILIATION_PENDING', { retrySafe: true, reason: synced.code });
      }
      if (journey.status === 'COMPLETED' && journey.data?.mode === 'PROVIDER_AVAILABILITY' &&
          taskResult.task.status === 'WAITING_FOR_USER_INPUT' &&
          ['AVAILABLE', 'LIMITED', 'UNAVAILABLE'].includes(journey.data.availabilityStatus)) {
        const availabilityStatus = journey.data.availabilityStatus;
        const prepared = await transitionTask(taskStore, {
          actorId, taskId: journey.taskId, expectedVersion: taskResult.task.version,
          nextStatus: 'PREPARED',
          patch: { preparedActionRef: {
            kind: 'TRADES_PROVIDER_AVAILABILITY_UPDATE',
            availabilityStatus,
            externalActionsPerformed: false
          } }
        }, now);
        return prepared.ok
          ? { ok: true, outcome: 'TRADES_PROVIDER_AVAILABILITY_RECOVERED', task: prepared.task, journey, replay: true }
          : fail('TRADES_PROVIDER_AVAILABILITY_TASK_PERSISTENCE_PENDING', { retrySafe: true, reason: prepared.code });
      }
      if (journey.status === 'COMPLETED' && taskResult.task.status === 'PREPARED') {
        return { ok: true, outcome: 'TRADES_REQUEST_ALREADY_PREPARED', task: taskResult.task, replay: true };
      }
      if (journey.status === 'COMPLETED' && journey.data?.mode === 'PROVIDER_WITHDRAW' &&
          taskResult.task.status === 'WAITING_FOR_USER_INPUT' &&
          ['yes', 'no'].includes(String(journey.data.decision || '').toLowerCase())) {
        const decision = String(journey.data.decision).toLowerCase();
        const prepared = await transitionTask(taskStore, {
          actorId, taskId: journey.taskId, expectedVersion: taskResult.task.version,
          nextStatus: 'PREPARED',
          patch: { preparedActionRef: {
            kind: 'TRADES_PROVIDER_LISTING_CONSENT_DECISION',
            outcome: decision === 'yes' ? 'PUBLIC_LISTING_WITHDRAWN' : 'PUBLIC_LISTING_RETAINED',
            publicListingConsent: decision !== 'yes',
            externalActionsPerformed: false
          } }
        }, now);
        return prepared.ok
          ? { ok: true, outcome: 'TRADES_PROVIDER_WITHDRAW_RECOVERED', task: prepared.task, journey, replay: true }
          : fail('TRADES_PROVIDER_WITHDRAW_TASK_PERSISTENCE_PENDING', { retrySafe: true, reason: prepared.code });
      }
      return fail('TRADES_RECONCILIATION_EVIDENCE_UNAVAILABLE');
    }
  });
}
