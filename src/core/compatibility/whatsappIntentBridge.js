import { interpretInboundMessage } from '../interpretation/interpreter.js';

const hash = (value) => {
  let result = 2166136261;
  for (const char of String(value || '')) {
    result ^= char.codePointAt(0);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
};

function answerSchemaFor(contract) {
  const type = contract?.type;
  const values = Array.isArray(contract?.values) ? contract.values.map(String) : [];
  return Object.freeze({
    validate(value) {
      if (typeof value !== 'string' || !value.trim()) return false;
      if (type === 'choice' || type === 'control') return values.includes(value);
      return true;
    }
  });
}

function makeCoreJourneyCandidate(item = {}) {
  const type = String(item.type || 'legacy-whatsapp-journey');
  const question = String(item.currentQuestion || item.question || item.journeyLabel || type);
  const step = String(item.step ?? 'current');
  const sourceIdentity = [item.journeyId, item.id, item.operationId, item.selector, item.journeyLabel]
    .find(value => typeof value === 'string' || typeof value === 'number');
  const identity = type + '|' + step + '|' + question + '|' +
    (sourceIdentity == null ? '' : String(sourceIdentity).slice(0, 240));
  const contract = item.answerContract || { type: 'free_text' };
  return {
    journeyId: 'legacy-' + hash(identity),
    questionId: type + ':' + hash(identity),
    stateVersion: hash(identity),
    capability: 'legacy.whatsapp',
    question,
    answerContract: contract,
    answerSchema: answerSchemaFor(contract),
    legacyType: type
  };
}

function makeCoreJourneyContext(context = {}) {
  const journeys = Array.isArray(context.activeJourneys)
    ? context.activeJourneys.filter(Boolean)
    : (context.activeJourney ? [context.activeJourney] : []);
  const candidates = journeys.map(makeCoreJourneyCandidate);
  return {
    activeJourney: candidates.length === 1 ? candidates[0] : null,
    activeJourneys: candidates.length > 1 ? candidates : [],
    candidates
  };
}

const ENTITY_ALIASES = Object.freeze({
  role: 'target_role',
  delivery_location: 'place',
  collection_location: 'collectionLocation',
  child_age: 'childAge',
  employment_type: 'employmentType',
  salary_range: 'salaryRange',
  recipient_relationship: 'recipientRelationship',
  question_number: 'question_number'
});

function canonicalOperation(intent, field, rawValue) {
  const value = String(rawValue || '').trim().toLowerCase().replace(/[.!?]+$/g, '').replace(/\s+/g, ' ');
  const exact = (values) => values.includes(value);
  if (field === 'section' && intent === 'CV_REQUEST') {
    const sections = {
      'work experience': 'WORK_EXPERIENCE', 'employment history': 'WORK_EXPERIENCE',
      education: 'EDUCATION', qualifications: 'EDUCATION',
      'contact details': 'CONTACT_DETAILS', 'contact information': 'CONTACT_DETAILS',
      presentation: 'PRESENTATION', formatting: 'PRESENTATION',
      'whole cv': 'WHOLE_CV', 'entire cv': 'WHOLE_CV', other: 'OTHER'
    };
    return sections[value] || rawValue;
  }
  if (field !== 'operation') return rawValue;
  if (['GOOGLE_DRIVE', 'GOOGLE_GMAIL_READ'].includes(intent)) {
    if (exact(['list', 'show', 'display', 'browse', 'view files', 'list files', 'show files'])) return 'LIST';
    if (exact(['search', 'find', 'look for', 'locate'])) return 'SEARCH';
    if (exact(['read', 'open', 'read file', 'open file'])) return 'READ';
  }
  if (intent === 'GOOGLE_CALENDAR') {
    if (exact(['list', 'show', 'check', 'view', 'see'])) return 'LIST';
    if (exact(['create', 'add', 'schedule', 'book'])) return 'CREATE';
  }
  if (intent === 'JOB_SEEKING' && exact(['continue', 'resume', 'carry on', 'continue interview', 'resume interview', 'continue work history', 'resume work history'])) return 'RESUME_WORK_HISTORY';
  if (intent === 'JOB_SEEKING' && exact(['my applications', 'my job applications', 'job status', 'application status', 'check application status'])) return 'CHECK_APPLICATION_STATUS';
  if (intent === 'PROFILE_MANAGEMENT' && exact(['my name is', 'call me', 'change my name to', 'rename me to', 'i am called', 'update my name'])) return 'UPDATE_NAME';
  if (intent === 'BUSINESS_HELP' && exact(['clear business profile', 'clear saved business details', 'forget my business details', 'delete my business profile'])) return 'CLEAR_BUSINESS_PROFILE';
  if (intent === 'BUSINESS_REGISTRATION' && exact(['register as an employer', 'register my company', 'employer registration', 'register_employer', 'connect_job_agent'])) return 'REGISTER_EMPLOYER';
  if (intent === 'BUSINESS_REGISTRATION' && exact(['add my restaurant', 'register my restaurant', 'onboard my restaurant', 'add restaurant menu'])) return 'REGISTER_RESTAURANT';
  if (intent === 'CV_REQUEST') {
    if (exact(['create', 'make', 'draft', 'create draft', 'make a draft'])) return 'CREATE_DRAFT';
    if (exact(['regenerate', 'rebuild', 'new draft', 'regenerate draft'])) return 'REGENERATE_DRAFT';
    if (exact(['send', 'resend', 'deliver', 'send approved'])) return 'SEND_APPROVED';
    if (exact(['replace', 'replace document', 'swap'])) return 'REPLACE_DOCUMENT';
    if (exact(['delete', 'remove', 'forget', 'delete cv', 'delete my cv', 'remove my cv', 'delete resume', 'delete my resume'])) return 'DELETE_SAVED_CV';
    if (exact(['update', 'edit', 'change', 'fix', 'improve', 'correct', 'rewrite', 'tailor', 'shorten', 'expand', 'format', 'add', 'remove', 'update section'])) return 'UPDATE_SECTION';
  }
  return rawValue;
}

function legacyEntities(entities = [], intent = '') {
  const result = {};
  for (const entity of entities) {
    if (!entity || typeof entity.type !== 'string' || typeof entity.value !== 'string') continue;
    const key = ENTITY_ALIASES[entity.type] || entity.type;
    if (intent === 'PERSONAL_MEMORY' && key === 'subject') {
      const subject = String(entity.value || '').trim().toLowerCase();
      result.subject = ['i', "i'm", "i’m", "i've", "i’ve", 'me', 'my', 'mine', 'myself', 'we', 'us', 'our', 'ours', 'ourselves'].includes(subject)
        ? 'SELF' : 'OTHER';
    } else {
      result[key] = canonicalOperation(intent, entity.type, entity.value).slice(0, 120);
    }
  }
  if (intent === 'BUSINESS_HELP' && typeof result.operation === 'string') {
    const value = result.operation.trim().toLowerCase().replace(/[.!?]+$/g, '').replace(/\s+/g, ' ');
    const businessOperationAliases = {
      'quote': 'CREATE_QUOTE', 'quotation': 'CREATE_QUOTE', 'create quote': 'CREATE_QUOTE', 'create a quote': 'CREATE_QUOTE', 'prepare quote': 'CREATE_QUOTE', 'prepare a quote': 'CREATE_QUOTE',
      'trades quote': 'CREATE_TRADES_QUOTE', 'trade quote': 'CREATE_TRADES_QUOTE', 'create trades quote': 'CREATE_TRADES_QUOTE', 'create a trades quote': 'CREATE_TRADES_QUOTE', 'quote for trades': 'CREATE_TRADES_QUOTE', 'quote for a trade': 'CREATE_TRADES_QUOTE',
      'invoice': 'CREATE_INVOICE', 'create invoice': 'CREATE_INVOICE', 'make invoice': 'CREATE_INVOICE', 'prepare invoice': 'CREATE_INVOICE',
      'who owes me': 'SHOW_OUTSTANDING', 'show outstanding': 'SHOW_OUTSTANDING', 'outstanding invoices': 'SHOW_OUTSTANDING',
      'my quotes': 'LIST_QUOTES', 'show my quotes': 'LIST_QUOTES', 'list quotes': 'LIST_QUOTES',
      'my invoices': 'LIST_INVOICES', 'show my invoices': 'LIST_INVOICES', 'list invoices': 'LIST_INVOICES',
      'my customers': 'LIST_CUSTOMERS', 'show my customers': 'LIST_CUSTOMERS', 'list customers': 'LIST_CUSTOMERS',
      'mark invoice paid': 'MARK_INVOICE_PAID', 'invoice paid': 'MARK_INVOICE_PAID',
      'send document': 'SEND_DOCUMENT', 'send invoice': 'SEND_DOCUMENT', 'send quote': 'SEND_DOCUMENT',
      'clear business profile': 'CLEAR_BUSINESS_PROFILE', 'clear saved business details': 'CLEAR_BUSINESS_PROFILE', 'forget my business details': 'CLEAR_BUSINESS_PROFILE', 'delete my business profile': 'CLEAR_BUSINESS_PROFILE'
    };
    if (businessOperationAliases[value]) result.business_operation = businessOperationAliases[value];
  }
  return result;
}

/**
 * The only production natural-language interpretation bridge for legacy WhatsApp
 * handlers. Core validates exact evidence and entities; this adapter only reshapes
 * that validated envelope and never selects or executes a handler.
 */
export async function interpretWhatsAppWithCore(env, message, context = {}) {
  const journeyContext = makeCoreJourneyContext(context);
  const result = await interpretInboundMessage(env, message, {
    activeJourney: journeyContext.activeJourney,
    activeJourneys: journeyContext.activeJourneys
  });
  if (!result.ok) {
    const safeDiagnosticDetails = (details) => {
      if (!details || typeof details !== 'object' || Array.isArray(details)) return undefined;
      const safe = {};
      if (details.responseShape && typeof details.responseShape === 'object') {
        const shape = details.responseShape;
        const cleanKeys = value => Array.isArray(value)
          ? value.filter(key => typeof key === 'string' && /^[A-Za-z0-9_.-]{1,60}$/.test(key)).slice(0, 20)
          : undefined;
        safe.responseShape = {
          ...(typeof shape.type === 'string' ? { type: shape.type.slice(0, 20) } : {}),
          ...(typeof shape.length === 'number' ? { length: shape.length } : {}),
          ...(cleanKeys(shape.keys) ? { keys: cleanKeys(shape.keys) } : {}),
          ...(['response', 'result', 'choices', 'firstChoice', 'firstChoiceMessage'].filter(key =>
            shape[key] && typeof shape[key] === 'object'
          ).reduce((acc, key) => {
            const nested = shape[key];
            acc[key] = {
              ...(typeof nested.type === 'string' ? { type: nested.type.slice(0, 20) } : {}),
              ...(typeof nested.length === 'number' ? { length: nested.length } : {}),
              ...(cleanKeys(nested.keys) ? { keys: cleanKeys(nested.keys) } : {})
            };
            return acc;
          }, {}) )
        };
      }
      if (Array.isArray(details.differingFields)) {
        safe.differingFields = details.differingFields.filter(value =>
          typeof value === 'string' && /^[a-zA-Z0-9_.()[\]-]{1,100}$/.test(value)
        ).slice(0, 20);
      }
      for (const key of ['expected', 'actualType', 'entityIndex', 'evidencePresent', 'offsetsValid', 'sourceTextMatches', 'valueMatchesEvidence', 'verifierModelsChecked']) {
        const value = details[key];
        if (typeof value === 'string' && value.length <= 40) safe[key] = value;
        else if (typeof value === 'number' || typeof value === 'boolean') safe[key] = value;
        else if (Array.isArray(value)) safe[key] = value.filter(item => typeof item === 'string' && item.length <= 80).slice(0, 8);
      }
      return Object.keys(safe).length ? safe : undefined;
    };
    const diagnosticAttempts = (result.attempts || []).map(item => ({
      model: String(item.model || 'unknown-model').slice(0, 100),
      reason: String(item.reason || item.code || 'UNKNOWN').slice(0, 100),
      ...(safeDiagnosticDetails(item.details) ? { details: safeDiagnosticDetails(item.details) } : {})
    }));
    const diagnosticText = diagnosticAttempts.map(item =>
      `${item.model}=${item.reason}${item.details ? ` ${JSON.stringify(item.details)}` : ''}`
    );
    return {
      ok: false,
      reason: [result.code || 'CORE_INTERPRETATION_FAILED', ...diagnosticText].join(': ').slice(0, 3000),
      attempts: result.attempts || []
    };
  }

  const envelope = result.value;
  const tasks = envelope.tasks.map((task) => ({
    intent: task.intent,
    summary: task.evidence.map((span) => span.text).join(' ').slice(0, 160),
    evidence: task.evidence.map((span) => span.text).join(' ').slice(0, 200),
    entities: legacyEntities(task.entities, task.intent),
    missing: task.missing.slice(0, 5),
    confidence: task.confidence
  }));
  const disposition = envelope.journey.disposition;
  const selectedJourney = journeyContext.candidates.find((candidate) =>
    candidate.journeyId === envelope.journey.journeyId &&
    candidate.questionId === envelope.journey.questionId &&
    candidate.stateVersion === envelope.journey.stateVersion
  ) || null;
  const answer = disposition === 'ANSWER' && !!selectedJourney;
  const help = disposition === 'HELP' && !!selectedJourney;
  const active_journey_response = {
    is_answer: answer,
    is_help_request: help,
    evidence: answer || help ? message : '',
    answer_value: answer ? String(envelope.journey.answer.value) : '',
    journey_type: answer || help ? (selectedJourney?.legacyType || '') : ''
  };
  return {
    ok: true,
    interpretation: {
      language: envelope.language,
      tasks,
      droppedUnsupported: [],
      active_journey_response,
      clarifying_question: disposition === 'UNCLEAR' || tasks.some(task => task.intent === 'OTHER') || (disposition === 'HELP' && journeyContext.candidates.length > 1 && !selectedJourney)
        ? 'You have more than one unfinished task. Which saved task do you mean? Your progress is unchanged.'
        : null
    },
    model: result.model,
    ms: null,
    coreSchemaVersion: envelope.schemaVersion,
    // Preserve the exact validated Core envelope for the staged coordinator handoff.
    // This is in-memory only; callers must still bind it to the Worker claim and actor.
    validatedEnvelope: envelope
  };
}
