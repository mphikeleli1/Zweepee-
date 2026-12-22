import {
  CORE_INTENTS,
  INTERPRETATION_SCHEMA_VERSION,
  JOURNEY_DISPOSITIONS,
  MAX_ENTITIES_PER_TASK,
  MAX_EVIDENCE_SPANS_PER_TASK,
  MAX_MESSAGE_LENGTH,
  MAX_TASKS_PER_MESSAGE,
  META_REQUESTS,
  PROFESSIONAL_WORK_ACTIONS
} from './schema.js';

const INTENTS = new Set(CORE_INTENTS);
const DISPOSITIONS = new Set(JOURNEY_DISPOSITIONS);
const META_REQUEST_SET = new Set(META_REQUESTS);
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value, max = 500) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const isInteger = Number.isInteger;
const VALIDATED_ENVELOPES = new WeakSet();
const VALIDATED_ENVELOPE_MESSAGES = new WeakMap();

export function isValidatedInterpretation(value) {
  return isRecord(value) && VALIDATED_ENVELOPES.has(value);
}

export function isValidatedInterpretationForMessage(value, message) {
  return isValidatedInterpretation(value) &&
    typeof message === 'string' && VALIDATED_ENVELOPE_MESSAGES.get(value) === message;
}

function failure(code, details = undefined) {
  return { ok: false, code, ...(details === undefined ? {} : { details }) };
}

function validateSpan(span, message, { requireWholeMessage = false } = {}) {
  if (!isRecord(span) || !isInteger(span.start) || !isInteger(span.end)) return false;
  if (span.start < 0 || span.end <= span.start || span.end > message.length) return false;
  if (typeof span.text !== 'string' || span.text !== message.slice(span.start, span.end)) return false;
  if (requireWholeMessage && (span.start !== 0 || span.end !== message.length)) return false;
  return true;
}

function validateJourney(journey, activeJourney, tasks, message) {
  if (!isRecord(journey) || !DISPOSITIONS.has(journey.disposition)) {
    return failure('INVALID_JOURNEY_DISPOSITION');
  }

  const disposition = journey.disposition;
  const candidates = Array.isArray(activeJourney?.journeys)
    ? activeJourney.journeys.filter(isRecord)
    : [activeJourney];
  if (!activeJourney) {
    if (disposition !== 'NONE') return failure('JOURNEY_WITHOUT_ACTIVE_JOURNEY');
    if (journey.journeyId != null || journey.questionId != null || journey.stateVersion != null || journey.answer != null) {
      return failure('UNEXPECTED_JOURNEY_REFERENCE');
    }
    return { ok: true };
  }

  if (disposition === 'NONE') return failure('ACTIVE_JOURNEY_DISPOSITION_REQUIRED');

  const owners = candidates.filter(candidate =>
    journey.journeyId === candidate.journeyId &&
    journey.questionId === candidate.questionId &&
    journey.stateVersion === candidate.stateVersion
  );
  const owner = owners.length === 1 ? owners[0] : null;

  if (disposition === 'ANSWER' || disposition === 'HELP' || disposition === 'MIXED') {
    if (!owner) return failure('ACTIVE_JOURNEY_REFERENCE_MISMATCH');
  } else if (journey.journeyId != null || journey.questionId != null ||
      journey.stateVersion != null || journey.answer != null) {
    return failure('UNEXPECTED_JOURNEY_REFERENCE');
  }

  if (disposition === 'ANSWER') {
    if (tasks.length !== 0) return failure('ANSWER_CANNOT_CONTAIN_NEW_TASKS');
    if (!isRecord(journey.answer) || !validateSpan(journey.answer.evidence, message, { requireWholeMessage: true })) {
      return failure('ACTIVE_ANSWER_NOT_GROUNDED_TO_WHOLE_MESSAGE');
    }
    if (!(typeof journey.answer.value === 'string' && journey.answer.value.trim()) &&
        !(typeof journey.answer.value === 'number' && Number.isFinite(journey.answer.value)) &&
        typeof journey.answer.value !== 'boolean') {
      return failure('INVALID_ACTIVE_ANSWER_VALUE');
    }
    // Choice/control answers must be the user's exact whole-message selection.
    // A model may identify ownership, but it cannot silently change "2" into "1"
    // or convert an unrelated message into an approval/selection.
    if (['choice', 'control'].includes(owner.answerContract?.type) &&
        String(journey.answer.value).trim().toLowerCase() !== message.trim().toLowerCase()) {
      return failure('ACTIVE_ANSWER_NOT_EXACT_USER_SELECTION');
    }
    if (owner.answerSchema && typeof owner.answerSchema.validate === 'function') {
      let valid = false;
      try { valid = owner.answerSchema.validate(journey.answer.value) === true; } catch (_) {}
      if (!valid) return failure('ACTIVE_ANSWER_SCHEMA_REJECTED');
    } else {
      return failure('ACTIVE_ANSWER_SCHEMA_REQUIRED');
    }
  } else if (disposition === 'HELP') {
    if (tasks.length !== 0 || journey.answer != null) return failure('HELP_MUST_NOT_ADVANCE_OR_DISPATCH');
  } else if (disposition === 'NEW_REQUEST') {
    if (tasks.length === 0 || journey.answer != null) return failure('NEW_REQUEST_TASK_REQUIRED');
  } else if (disposition === 'MIXED') {
    if (tasks.length === 0 || journey.answer != null) return failure('MIXED_REQUEST_TASK_REQUIRED');
  } else if (disposition === 'UNCLEAR') {
    if (tasks.length !== 0 || journey.answer != null) return failure('UNCLEAR_MUST_NOT_DISPATCH');
  }

  return { ok: true };
}

/**
 * Validate an untrusted model interpretation against the exact inbound message.
 * No routing decision should be made from the returned object unless ok === true.
 *
 * options.entitySchemas: { INTENT: ['entity_type', ...] }
 * options.confidenceThresholds: { INTENT: 0.75 }
 * options.activeJourney: { journeyId, questionId, stateVersion, answerSchema }
 */
export function validateInterpretationEnvelope(input, message, options = {}) {
  if (!isRecord(input)) return failure('INTERPRETATION_NOT_OBJECT');
  if (typeof message !== 'string' || message.length > MAX_MESSAGE_LENGTH) return failure('INVALID_MESSAGE');
  if (input.schemaVersion !== INTERPRETATION_SCHEMA_VERSION) {
    return failure('UNSUPPORTED_SCHEMA_VERSION', {
      expected: INTERPRETATION_SCHEMA_VERSION,
      actualType: typeof input.schemaVersion,
      ...(typeof input.schemaVersion === 'string' || typeof input.schemaVersion === 'number'
        ? { actual: String(input.schemaVersion).slice(0, 40) }
        : {})
    });
  }
  if (!isText(input.interpretationId, 128)) return failure('MISSING_INTERPRETATION_ID');
  if (!isText(input.language, 12)) return failure('MISSING_LANGUAGE');
  const metaRequest = input.meta_request == null ? 'NONE' : input.meta_request;
  if (!META_REQUEST_SET.has(metaRequest)) return failure('INVALID_META_REQUEST');
  if (!Array.isArray(input.tasks) || input.tasks.length > MAX_TASKS_PER_MESSAGE) return failure('INVALID_TASK_LIST');

  const taskIds = new Set();
  const tasks = [];

  for (const rawTask of input.tasks) {
    if (!isRecord(rawTask)) return failure('INVALID_TASK');
    if (!isText(rawTask.taskId, 128) || taskIds.has(rawTask.taskId)) return failure('INVALID_OR_DUPLICATE_TASK_ID');
    if (rawTask.workTargetTaskId != null) {
      const targets = Array.isArray(options.activeProfessionalWork) ? options.activeProfessionalWork : [];
      if (rawTask.intent !== 'WORK_ASSISTANT' || rawTask.workAction == null || typeof rawTask.workTargetTaskId !== 'string' ||
          !targets.some((item) => item?.taskId === rawTask.workTargetTaskId)) {
        return failure('PROFESSIONAL_WORK_TARGET_NOT_IN_CONTEXT');
      }
    }
    if (rawTask.workAction != null &&
        (rawTask.intent !== 'WORK_ASSISTANT' || !PROFESSIONAL_WORK_ACTIONS.includes(rawTask.workAction))) {
      return failure('INVALID_PROFESSIONAL_WORK_ACTION');
    }
    if (['SAVE_WORK_PRODUCT', 'CREATE_HANDOVER'].includes(rawTask.workAction) && rawTask.workProductDraft == null) {
      return failure('PROFESSIONAL_WORK_PRODUCT_DRAFT_REQUIRED');
    }
    if (rawTask.workProductDraft != null) {
      const draft = rawTask.workProductDraft;
      if (rawTask.intent !== 'WORK_ASSISTANT' || !['SAVE_WORK_PRODUCT', 'CREATE_HANDOVER'].includes(rawTask.workAction) ||
          !isRecord(draft) || !isText(draft.title, 180) ||
          !/^[A-Z_]{2,40}$/.test(draft.type || '') ||
          typeof draft.content !== 'string' || draft.content.trim().length < 80 ||
          draft.content.length > 20000) {
        return failure('INVALID_PROFESSIONAL_WORK_PRODUCT_DRAFT');
      }
    }
    taskIds.add(rawTask.taskId);
    if (!INTENTS.has(rawTask.intent)) return failure('UNSUPPORTED_INTENT', rawTask.intent);
    if (!Array.isArray(rawTask.evidence) || rawTask.evidence.length < 1 || rawTask.evidence.length > MAX_EVIDENCE_SPANS_PER_TASK) {
      return failure('INVALID_TASK_EVIDENCE');
    }
    if (!rawTask.evidence.every((span) => validateSpan(span, message))) return failure('UNSUPPORTED_OR_UNGROUNDED_EVIDENCE');
    if (!Array.isArray(rawTask.entities) || rawTask.entities.length > MAX_ENTITIES_PER_TASK) return failure('INVALID_ENTITY_LIST');
    if (!Array.isArray(rawTask.missing) || rawTask.missing.some((item) => !isText(item, 240))) return failure('INVALID_MISSING_FIELDS');
    if (typeof rawTask.confidence !== 'number' || !Number.isFinite(rawTask.confidence) || rawTask.confidence < 0 || rawTask.confidence > 1) {
      return failure('INVALID_CONFIDENCE');
    }
    const threshold = options.confidenceThresholds?.[rawTask.intent] ?? 0.75;
    if (rawTask.confidence < threshold) return failure('LOW_CONFIDENCE', rawTask.intent);

    const allowedEntityTypes = options.entitySchemas?.[rawTask.intent];
    const entities = [];
    for (const entity of rawTask.entities) {
      if (!isRecord(entity) || !isText(entity.type, 80) || !isText(entity.value, 500)) return failure('INVALID_ENTITY');
      if (!Array.isArray(allowedEntityTypes) || !allowedEntityTypes.includes(entity.type)) {
        return failure('ENTITY_NOT_ALLOWED_FOR_INTENT', { intent: rawTask.intent, type: entity.type });
      }
      if (!validateSpan(entity.evidence, message)) {
        const span = isRecord(entity.evidence) ? entity.evidence : null;
        const offsetsValid = !!span && isInteger(span.start) && isInteger(span.end) &&
          span.start >= 0 && span.end > span.start && span.end <= message.length;
        return failure('UNGROUNDED_ENTITY', {
          entityIndex: entities.length,
          type: entity.type,
          evidencePresent: !!span,
          offsetsValid,
          sourceTextMatches: offsetsValid && typeof span.text === 'string' &&
            span.text === message.slice(span.start, span.end)
        });
      }
      if (entity.value !== entity.evidence.text) return failure('ENTITY_VALUE_NOT_EXACT_EVIDENCE', {
        entityIndex: entities.length,
        type: entity.type,
        valueMatchesEvidence: false
      });
      entities.push(Object.freeze({
        type: entity.type,
        value: entity.value,
        evidence: Object.freeze({ ...entity.evidence })
      }));
    }

    tasks.push(Object.freeze({
      taskId: rawTask.taskId,
      intent: rawTask.intent,
      ...(rawTask.workAction != null ? { workAction: rawTask.workAction } : {}),
      ...(rawTask.workTargetTaskId != null ? { workTargetTaskId: rawTask.workTargetTaskId } : {}),
      ...(rawTask.workProductDraft != null ? { workProductDraft: Object.freeze({ title: rawTask.workProductDraft.title.trim(), type: rawTask.workProductDraft.type, content: rawTask.workProductDraft.content.trim() }) } : {}),
      evidence: Object.freeze(rawTask.evidence.map((span) => Object.freeze({ ...span }))),
      entities: Object.freeze(entities),
      missing: Object.freeze([...rawTask.missing]),
      confidence: rawTask.confidence
    }));
  }

  const journeyCheck = validateJourney(input.journey, options.activeJourney || null, tasks, message);
  if (!journeyCheck.ok) return journeyCheck;

  const envelope = Object.freeze({
    schemaVersion: INTERPRETATION_SCHEMA_VERSION,
    interpretationId: input.interpretationId,
    language: input.language,
    meta_request: metaRequest,
    tasks: Object.freeze(tasks),
    journey: Object.freeze({
      disposition: input.journey.disposition,
      ...(input.journey.journeyId != null ? { journeyId: input.journey.journeyId } : {}),
      ...(input.journey.questionId != null ? { questionId: input.journey.questionId } : {}),
      ...(input.journey.stateVersion != null ? { stateVersion: input.journey.stateVersion } : {}),
      ...(input.journey.answer != null ? {
        answer: Object.freeze({
          value: input.journey.answer.value,
          evidence: Object.freeze({ ...input.journey.answer.evidence })
        })
      } : {})
    })
  });

  VALIDATED_ENVELOPES.add(envelope);
  VALIDATED_ENVELOPE_MESSAGES.set(envelope, message);
  return { ok: true, value: envelope };
}
