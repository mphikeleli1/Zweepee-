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

function makeCoreJourney(context = {}) {
  const active = Array.isArray(context.activeJourneys)
    ? context.activeJourneys.filter(Boolean)
    : (context.activeJourney ? [context.activeJourney] : []);
  if (!active.length) return null;
  if (active.length > 1) {
    const identity = active.map((item) => String(item.type || 'journey')).sort().join('|');
    return {
      journeyId: 'legacy-multiple-' + hash(identity),
      questionId: 'select-journey',
      stateVersion: hash(identity),
      capability: 'legacy.whatsapp',
      question: 'There are multiple unfinished tasks. Ask which saved task the user means; do not advance any task.',
      answerContract: { type: 'choice', values: [] },
      answerSchema: answerSchemaFor({ type: 'choice', values: [] }),
      legacyType: 'multiple-active-journeys'
    };
  }
  const item = active[0];
  const type = String(item.type || 'legacy-whatsapp-journey');
  const question = String(item.currentQuestion || item.question || item.journeyLabel || type);
  const step = String(item.step ?? 'current');
  const contract = item.answerContract || { type: 'free_text' };
  return {
    journeyId: 'legacy-' + hash(type),
    questionId: type + ':' + hash(step + '|' + question),
    stateVersion: hash(type + '|' + step + '|' + question),
    capability: 'legacy.whatsapp',
    question,
    answerContract: contract,
    answerSchema: answerSchemaFor(contract),
    legacyType: type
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

export function canonicalOperation(intent, field, rawValue) {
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
  if (intent === 'JOB_SEEKING') {
    const controls = new Map([
      ['continue', 'RESUME_WORK_HISTORY'], ['resume', 'RESUME_WORK_HISTORY'],
      ['carry on', 'RESUME_WORK_HISTORY'], ['continue interview', 'RESUME_WORK_HISTORY'],
      ['resume interview', 'RESUME_WORK_HISTORY'], ['continue work history', 'RESUME_WORK_HISTORY'],
      ['resume work history', 'RESUME_WORK_HISTORY'],
      ['resume job search', 'RESUME_JOB_SEARCH'], ['continue job search', 'RESUME_JOB_SEARCH'],
      ['pause job search', 'PAUSE_JOB_SEARCH'], ['cancel job search', 'PAUSE_JOB_SEARCH'],
      ['stop job search', 'PAUSE_JOB_SEARCH'], ['exit job search', 'PAUSE_JOB_SEARCH'],
      ['pause jobs', 'PAUSE_JOB_SEARCH'], ['cancel jobs', 'PAUSE_JOB_SEARCH'],
      ['stop jobs', 'PAUSE_JOB_SEARCH'], ['exit jobs', 'PAUSE_JOB_SEARCH'],
      ['what is my saved job title', 'VIEW_SAVED_JOB_TITLE'], ['what job title is saved', 'VIEW_SAVED_JOB_TITLE'],
      ['what role is saved', 'VIEW_SAVED_JOB_TITLE'], ['what position is saved', 'VIEW_SAVED_JOB_TITLE'],
      ['stop job applications', 'REVOKE_APPLICATION_MANDATE'], ['revoke job applications', 'REVOKE_APPLICATION_MANDATE'],
      ['disable job applications', 'REVOKE_APPLICATION_MANDATE'],
      ['enable job applications', 'ENABLE_APPLICATION_MANDATE'],
      ['pack reviewed', 'REVIEW_APPLICATION_PACK'], ['cv approved', 'APPROVE_APPLICATION_CV'],
      ['approve', 'APPROVE_APPLICATION'], ['yes approve', 'APPROVE_APPLICATION'],
      ['decline', 'DECLINE_APPLICATION'], ['no', 'DECLINE_APPLICATION'],
      ['applied', 'REPORT_EXTERNAL_APPLICATION'], ['i applied', 'REPORT_EXTERNAL_APPLICATION'], ['done', 'REPORT_EXTERNAL_APPLICATION'],
      ['interview', 'REPORT_APPLICATION_OUTCOME'], ['rejected', 'REPORT_APPLICATION_OUTCOME'],
      ['offer', 'REPORT_APPLICATION_OUTCOME'], ['withdrawn', 'REPORT_APPLICATION_OUTCOME'],
      ['reapply', 'REAPPLY_APPLICATION'],
      ['what information did you send', 'VIEW_APPLICATION_DISCLOSURE'],
      ['my job applications', 'LIST_APPLICATIONS']
    ]);
    return controls.get(value) || rawValue;
  }
  if (intent === 'WORK_ASSISTANT') {
    const controls = new Map([
      ['resume my task', 'RESUME_PARKED_TASK'], ['continue my task', 'RESUME_PARKED_TASK'],
      ['resume', 'RESUME_PARKED_TASK'], ['continue', 'RESUME_PARKED_TASK'],
      ['resume previous task', 'RESUME_PARKED_TASK'], ['continue previous task', 'RESUME_PARKED_TASK'],
      ['resume my previous task', 'RESUME_PARKED_TASK'], ['continue my previous task', 'RESUME_PARKED_TASK'],
      ['resume my journey', 'RESUME_PARKED_TASK'], ['continue my journey', 'RESUME_PARKED_TASK'],
      ['cancel my task', 'CANCEL_HEAVYWEIGHT_GUIDE'], ['stop my task', 'CANCEL_HEAVYWEIGHT_GUIDE'],
      ['cancel', 'CANCEL_HEAVYWEIGHT_GUIDE'], ['stop', 'CANCEL_HEAVYWEIGHT_GUIDE'], ['exit', 'CANCEL_HEAVYWEIGHT_GUIDE'],
      ['cancel task', 'CANCEL_HEAVYWEIGHT_GUIDE'], ['stop task', 'CANCEL_HEAVYWEIGHT_GUIDE'],
      ['cancel my journey', 'CANCEL_HEAVYWEIGHT_GUIDE'], ['stop my journey', 'CANCEL_HEAVYWEIGHT_GUIDE']
    ]);
    return controls.get(value) || rawValue;
  }
  if (intent === 'CV_REQUEST') {
    if (exact(['create', 'make', 'draft', 'create draft', 'make a draft'])) return 'CREATE_DRAFT';
    if (exact(['regenerate', 'rebuild', 'new draft', 'regenerate draft'])) return 'REGENERATE_DRAFT';
    if (exact(['send', 'resend', 'deliver', 'send approved'])) return 'SEND_APPROVED';
    if (exact(['replace', 'replace document', 'swap'])) return 'REPLACE_DOCUMENT';
    if (exact(['update', 'edit', 'change', 'fix', 'improve', 'correct', 'rewrite', 'tailor', 'shorten', 'expand', 'format', 'add', 'remove', 'update section'])) return 'UPDATE_SECTION';
  }
  return rawValue;
}

function legacyEntities(entities = [], intent = '') {
  const result = {};
  for (const entity of entities) {
    if (!entity || typeof entity.type !== 'string' || typeof entity.value !== 'string') continue;
    const key = ENTITY_ALIASES[entity.type] || entity.type;
    result[key] = canonicalOperation(intent, entity.type, entity.value).slice(0, 120);
  }
  if (intent === 'BUSINESS_HELP' && typeof result.operation === 'string') {
    const value = result.operation.trim().toLowerCase().replace(/[.!?]+$/g, '').replace(/\s+/g, ' ');
    if (['quote', 'quotation', 'create quote', 'create a quote', 'prepare quote', 'prepare a quote'].includes(value)) {
      result.business_operation = 'CREATE_QUOTE';
    } else if (['trades quote', 'trade quote', 'create trades quote', 'create a trades quote', 'quote for trades', 'quote for a trade'].includes(value)) {
      result.business_operation = 'CREATE_TRADES_QUOTE';
    }
  }
  return result;
}

/**
 * The only production natural-language interpretation bridge for legacy WhatsApp
 * handlers. Core validates exact evidence and entities; this adapter only reshapes
 * that validated envelope and never selects or executes a handler.
 */
export async function interpretWhatsAppWithCore(env, message, context = {}) {
  const activeJourney = makeCoreJourney(context);
  const result = await interpretInboundMessage(env, message, { activeJourney });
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
  const answer = disposition === 'ANSWER';
  const help = disposition === 'HELP' && activeJourney?.legacyType !== 'multiple-active-journeys';
  const active_journey_response = {
    is_answer: answer,
    is_help_request: help,
    evidence: answer || help ? message : '',
    answer_value: answer ? String(envelope.journey.answer.value) : '',
    journey_type: answer || help ? (activeJourney?.legacyType || '') : ''
  };
  return {
    ok: true,
    interpretation: {
      language: envelope.language,
      tasks,
      droppedUnsupported: [],
      active_journey_response,
      clarifying_question: disposition === 'UNCLEAR' || tasks.some(task => task.intent === 'OTHER') || (disposition === 'HELP' && activeJourney?.legacyType === 'multiple-active-journeys')
        ? 'You have more than one unfinished task. Which saved task do you mean? Your progress is unchanged.'
        : null
    },
    model: result.model,
    ms: null,
    coreSchemaVersion: envelope.schemaVersion
  };
}
