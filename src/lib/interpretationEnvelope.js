/**
 * Canonical inbound interpretation envelope.
 *
 * This module does not interpret language and never executes an action.
 * It converts a successful AI interpretation into a bounded, immutable
 * contract that downstream dispatchers can validate before routing.
 */
const MAX_TASKS = 6;
const MAX_TEXT = 12000;
const MAX_EVIDENCE = 200;

const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const compact = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

const exactPhoneInSource = (source, value) => {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return false;
  const candidates = String(source || '').match(/\+?\d[\d\s().-]{7,}\d/g) || [];
  return candidates.some(candidate => candidate.replace(/\D/g, '') === digits);
};
const exactNumberTokenInSource = (source, value) => {
  const digits = String(value || '');
  return /^\d{1,6}$/.test(digits) &&
    new RegExp('(?:^|\\D)' + digits + '(?:\\D|$)').test(String(source || ''));
};
import { getDestinationForIntent } from './destinationRegistry.js';
import { getRuleBookFlow } from './ruleBookRegistry.js';

export function createInterpretationEnvelope({
  interpretationResult,
  messageId,
  actorId,
  rawText,
  stateVersion = null,
  allowedIntents = []
} = {}) {
  if (interpretationResult?.ok !== true || !interpretationResult.interpretation) {
    return { ok: false, code: 'AI_INTERPRETATION_REQUIRED' };
  }
  const sourceText = clean(rawText, MAX_TEXT);
  const actor = clean(actorId, 128);
  const id = clean(messageId, 160);
  if (!sourceText || !actor || !id || !Array.isArray(allowedIntents) || !allowedIntents.length) {
    return { ok: false, code: 'INVALID_ENVELOPE_INPUT' };
  }

  const sourceCompact = compact(sourceText);
  const tasks = Array.isArray(interpretationResult.interpretation.tasks)
    ? interpretationResult.interpretation.tasks.slice(0, MAX_TASKS)
    : [];
  const validatedTasks = [];
  for (const task of tasks) {
    const intent = clean(task?.intent, 64);
    const evidence = clean(task?.evidence, MAX_EVIDENCE);
    const confidence = Number(task?.confidence);
    const evidenceCompact = compact(evidence);
    if (!allowedIntents.includes(intent) || intent === 'OTHER' ||
        !evidenceCompact || !sourceCompact.includes(evidenceCompact) ||
        !Number.isFinite(confidence) || confidence < 0.6 || confidence > 1) {
      continue;
    }
    const entities = {};
    if (task.entities && typeof task.entities === 'object' && !Array.isArray(task.entities)) {
      for (const [key, value] of Object.entries(task.entities).slice(0, 8)) {
        const name = clean(key, 40);
        const entity = clean(value, name === 'answer' ? 2000 : 120);
        const allowedDestination = name === 'destinationId' && Boolean(getDestinationForIntent(intent, entity));
        const selectedDestinationId = getDestinationForIntent(intent, task.entities?.destinationId)?.id || ({ NSFAS: 'NSFAS', TRADES_HIRE: 'TRADES' })[intent] || null;
        const selectedRuleBook = selectedDestinationId ? getRuleBookFlow(selectedDestinationId) : null;
        const allowedProblem = name === 'problemId' && Boolean(selectedRuleBook?.problems?.some(problem => problem.id === entity.toUpperCase()));
        const allowedControlAction = name === 'action' && (
          (intent === 'JOB_SEARCH_CONTROL' && ['PAUSE', 'CANCEL', 'RESUME'].includes(entity.toUpperCase())) ||
          (intent === 'CV_REVIEW' && ['APPROVE', 'REJECT'].includes(entity.toUpperCase())) ||
          (intent === 'JOB_APPLICATION_DECISION' && ['APPROVE', 'DECLINE'].includes(entity.toUpperCase())) ||
          (intent === 'JOB_APPLICATIONS_STATUS' && ['REPORT_SUBMITTED'].includes(entity.toUpperCase())) ||
          (intent === 'JOB_APPLICATION_MANDATE' && ['ENABLE', 'REVOKE'].includes(entity.toUpperCase())) ||
          (intent === 'JOB_SEEKING' && ['FIND_JOBS', 'PREPARE_APPLICATION', 'ANSWER_SCREENING_QUESTION', 'SHOW_APPLICATION_QUESTIONS', 'CANCEL_APPLICATION_PACK', 'SHOW_CAREER_PROFILE', 'TAILOR_CV', 'CREATE_COVER_LETTER', 'INTERVIEW_PREP'].includes(entity.toUpperCase())) ||
          (intent === 'CV_REQUEST' && ['BUILD_CV', 'DELETE_CV', 'Z83_FORM'].includes(entity.toUpperCase())) ||
          (intent === 'BUSINESS_REGISTRATION' && ['REGISTER_EMPLOYER', 'ADD_RESTAURANT_MENU'].includes(entity.toUpperCase())) ||
          (intent === 'BUSINESS_HELP' && ['SEND_DOCUMENT', 'UPDATE_RESTAURANT_MENU', 'UPDATE_RESTAURANT_ADDRESS', 'CLEAR_BUSINESS_PROFILE', 'ACCEPT_RESTAURANT_ORDER', 'REJECT_RESTAURANT_ORDER', 'PAUSE_RESTAURANT', 'RESUME_RESTAURANT', 'MARK_ITEM_UNAVAILABLE', 'MARK_ITEM_AVAILABLE', 'UPDATE_MENU_ITEM_PRICE', 'SET_RESTAURANT_PAYOUT_ACCOUNT', 'SHOW_OUTSTANDING_INVOICES', 'MARK_INVOICE_PAID', 'LIST_QUOTES', 'LIST_INVOICES', 'LIST_CUSTOMERS'].includes(entity.toUpperCase())) ||
          (['FOOD_GROCERY_ORDER', 'RETAIL_SHOPPING', 'GIFT_OR_DELIVERY_TO_OTHER'].includes(intent) && ['CANCEL_ORDER', 'GET_ORDER_STATUS', 'PAY_ORDER', 'FIND_STORE', 'CLICK_AND_COLLECT'].includes(entity.toUpperCase())) ||
          (intent === 'WORK_ASSISTANT' && ['UPDATE_PROFILE_NAME', 'PROCESS_PHOTO_EVIDENCE', 'LIST_CONTRACTS', 'EXPORT_CONTRACT', 'PLACE_PHONE_CALL'].includes(entity.toUpperCase())) ||
          (intent === 'JOURNEY_CONTROL' && ['PAUSE', 'CANCEL', 'RESUME'].includes(entity.toUpperCase())) ||
          (intent === 'WORKSPACE_ACTION' && ['LIST_DRIVE', 'SEARCH_DRIVE', 'CREATE_DRIVE_FILE', 'EDIT_DRIVE_FILE', 'RENAME_DRIVE_FILE', 'BROWSE_DRIVE_FOLDER', 'CREATE_DRIVE_FOLDER', 'SHARE_DRIVE_FILE', 'MOVE_DRIVE_FILE', 'DELETE_DRIVE_FILE', 'LIST_CALENDAR', 'SEARCH_GMAIL', 'READ_GMAIL', 'SEND_GMAIL', 'CREATE_GOOGLE_DOC', 'CREATE_CALENDAR_EVENT'].includes(entity.toUpperCase()))
        );
        const groundedInSource =
          (['phoneNumber', 'recipientPhone'].includes(name) && exactPhoneInSource(sourceText, entity)) ||
          (name === 'documentNumber' && exactNumberTokenInSource(sourceText, entity)) ||
          (name === 'purpose' && sourceText.toLowerCase().includes(entity.toLowerCase())) ||
          (!['phoneNumber', 'recipientPhone', 'documentNumber', 'purpose'].includes(name) && sourceCompact.includes(compact(entity)));
        if (name && entity && !(name === 'action' && !allowedControlAction) && (groundedInSource || allowedControlAction || allowedDestination || allowedProblem)) entities[name] = allowedControlAction || allowedProblem ? entity.toUpperCase() : (allowedDestination ? getDestinationForIntent(intent, entity).id : entity);
      }
    }
    validatedTasks.push(Object.freeze({
      intent,
      evidence,
      confidence,
      entities: Object.freeze(entities),
      missing: Object.freeze(Array.isArray(task.missing)
        ? task.missing.map(value => clean(value, 120)).filter(Boolean).slice(0, 5)
        : [])
    }));
  }

  const journey = interpretationResult.interpretation.active_journey_response;
  const activeJourneyResponse = Object.freeze({
    isAnswer: journey?.is_answer === true && validatedTasks.length === 0 &&
      compact(journey?.evidence) === sourceCompact,
    evidence: journey?.is_answer === true && validatedTasks.length === 0 &&
      compact(journey?.evidence) === sourceCompact ? clean(journey.evidence, MAX_EVIDENCE) : '',
    answerValue: journey?.is_answer === true && validatedTasks.length === 0 &&
      compact(journey?.evidence) === sourceCompact ? clean(journey.answer_value, 80) : ''
  });

  return {
    ok: true,
    envelope: Object.freeze({
      version: 1,
      id,
      actorId: actor,
      source: 'AI_INTERPRETATION',
      createdAt: Date.now(),
      stateVersion: stateVersion == null ? null : String(stateVersion).slice(0, 128),
      tasks: Object.freeze(validatedTasks),
      activeJourneyResponse,
      requiresClarification: validatedTasks.length === 0 && !activeJourneyResponse.isAnswer,
      // Model summaries are deliberately excluded: they are display-only and
      // must never influence destination resolution or execution.
    })
  };
}

export function validateInterpretationEnvelope(envelope, {
  actorId,
  messageId,
  allowedIntents = [],
  now = Date.now(),
  maxAgeMs = 2 * 60 * 1000
} = {}) {
  if (!envelope || envelope.version !== 1 || envelope.source !== 'AI_INTERPRETATION') {
    return { ok: false, code: 'MISSING_OR_INVALID_INTERPRETATION_ENVELOPE' };
  }
  if (envelope.actorId !== actorId || envelope.id !== messageId) {
    return { ok: false, code: 'INTERPRETATION_ENVELOPE_ACTOR_OR_MESSAGE_MISMATCH' };
  }
  if (!Number.isFinite(envelope.createdAt) || now < envelope.createdAt ||
      now - envelope.createdAt > maxAgeMs) {
    return { ok: false, code: 'STALE_INTERPRETATION_ENVELOPE' };
  }
  if (!Array.isArray(envelope.tasks) || envelope.tasks.length > MAX_TASKS ||
      envelope.tasks.some(task => !allowedIntents.includes(task.intent) ||
        task.intent === 'OTHER' || typeof task.evidence !== 'string' ||
        !Number.isFinite(task.confidence) || task.confidence < 0.6 || task.confidence > 1)) {
    return { ok: false, code: 'INVALID_INTERPRETATION_TASKS' };
  }
  if (envelope.activeJourneyResponse?.isAnswer && envelope.tasks.length) {
    return { ok: false, code: 'TASK_AND_ACTIVE_ANSWER_CONFLICT' };
  }
  return { ok: true };
}
