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

const CONTROL_ENTITY_SCHEMAS = Object.freeze({
  JOB_SEARCH_CONTROL: Object.freeze({ action: ['PAUSE', 'CANCEL', 'RESUME'] }),
  CV_APPROVAL: Object.freeze({ decision: ['APPROVE', 'REJECT'] }),
  EMPLOYMENT_MANDATE_CONTROL: Object.freeze({ action: ['ENABLE', 'REVOKE'] }),
  JOB_APPLICATION_DECISION: Object.freeze({ decision: ['APPROVE', 'DECLINE'], applicationRef: null }),
  JOB_APPLICATION_STATUS: Object.freeze({ action: ['LIST'] })
});


function stableSerialize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableSerialize).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableSerialize(value[key])).join(',') + '}';
}

/** Hash only the state that can change the meaning of the current pending answer/approval. */
export async function createStateVersion(snapshot) {
  const bytes = new TextEncoder().encode(stableSerialize(snapshot || {}));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function buildJourneyStateSnapshot(session = {}, employment = null) {
  const activeEmployment = employment && typeof employment === 'object'
    ? { step: employment.step || null, isPaused: employment.isPaused === true, data: employment.data || {} }
    : null;
  return {
    pendingAccountErasure: session?.pendingAccountErasure === true,
    pendingUniversalExecution: session?.pendingUniversalExecution
      ? { id: session.pendingUniversalExecution.id || null, previewVersion: session.pendingUniversalExecution.previewVersion || null }
      : null,
    employment: activeEmployment
  };
}

const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const compact = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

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
        const entity = clean(value, 120);
        const controlSchema = CONTROL_ENTITY_SCHEMAS[intent];
        const allowedControlEntity = !!controlSchema && Array.isArray(controlSchema[name]) && controlSchema[name].includes(entity.toUpperCase());
        if (name && entity && (!controlSchema || Object.prototype.hasOwnProperty.call(controlSchema, name)) &&
            (sourceCompact.includes(compact(entity)) || allowedControlEntity)) {
          entities[name] = allowedControlEntity ? entity.toUpperCase() : entity;
        }
      }
    }
    const controlSchema = CONTROL_ENTITY_SCHEMAS[intent];
    if (controlSchema && Object.entries(controlSchema).some(([name, values]) =>
      Array.isArray(values) && !Object.prototype.hasOwnProperty.call(entities, name))) continue;
    if (intent === 'JOB_APPLICATION_DECISION' && entities.applicationRef && !/^MR-[A-Z0-9-]{4,64}$/i.test(entities.applicationRef)) delete entities.applicationRef;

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
  maxAgeMs = 2 * 60 * 1000,
  stateVersion = null
} = {}) {
  if (!envelope || envelope.version !== 1 || envelope.source !== 'AI_INTERPRETATION') {
    return { ok: false, code: 'MISSING_OR_INVALID_INTERPRETATION_ENVELOPE' };
  }
  if (stateVersion !== null && envelope.stateVersion !== stateVersion) {
    return { ok: false, code: 'INTERPRETATION_ENVELOPE_STATE_VERSION_MISMATCH' };
  }
  if (envelope.actorId !== actorId || envelope.id !== messageId) {
    return { ok: false, code: 'INTERPRETATION_ENVELOPE_ACTOR_OR_MESSAGE_MISMATCH' };
  }
  if (!Number.isFinite(envelope.createdAt) || now < envelope.createdAt ||
      now - envelope.createdAt > maxAgeMs) {
    return { ok: false, code: 'STALE_INTERPRETATION_ENVELOPE' };
  }
  if (!Array.isArray(envelope.tasks) || envelope.tasks.length > MAX_TASKS ||
      envelope.tasks.some(task => {
        if (!task || typeof task !== 'object' || !allowedIntents.includes(task.intent) ||
            task.intent === 'OTHER' || typeof task.evidence !== 'string' ||
            !Number.isFinite(task.confidence) || task.confidence < 0.6 || task.confidence > 1 ||
            !task.entities || typeof task.entities !== 'object' || Array.isArray(task.entities)) return true;
        const schema = CONTROL_ENTITY_SCHEMAS[task.intent];
        if (!schema) return false;
        if (Object.entries(schema).some(([key, values]) => Array.isArray(values) && !Object.prototype.hasOwnProperty.call(task.entities, key))) return true;
        return Object.entries(task.entities).some(([key, value]) => {
          if (!Object.prototype.hasOwnProperty.call(schema, key) || typeof value !== 'string') return true;
          if (Array.isArray(schema[key])) return !schema[key].includes(value.toUpperCase());
          return key === 'applicationRef' && !/^MR-[A-Z0-9-]{4,64}$/i.test(value);
        });
      })) {
    return { ok: false, code: 'INVALID_INTERPRETATION_TASKS' };
  }
  if (envelope.activeJourneyResponse?.isAnswer && envelope.tasks.length) {
    return { ok: false, code: 'TASK_AND_ACTIVE_ANSWER_CONFLICT' };
  }
  return { ok: true };
}
