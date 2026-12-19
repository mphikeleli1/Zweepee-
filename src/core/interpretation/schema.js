/**
 * Core 2.0 interpretation contract.
 *
 * This file contains data contracts only. It does not classify text or dispatch work.
 * Model output must be validated by validator.js before it is trusted.
 */
export const INTERPRETATION_SCHEMA_VERSION = '2.0';

// Capability selection is supplied at runtime by the registered adapter catalogue.
export const JOURNEY_DISPOSITIONS = Object.freeze([
  'NONE',
  'ANSWER',
  'HELP',
  'NEW_REQUEST',
  'MIXED',
  'UNCLEAR'
]);

export const MAX_TASKS_PER_MESSAGE = 8;
export const MAX_EVIDENCE_SPANS_PER_TASK = 6;
export const MAX_ENTITIES_PER_TASK = 24;
export const MAX_MESSAGE_LENGTH = 12000;

/**
 * Expected untrusted interpreter shape:
 * {
 *   schemaVersion, interpretationId, language,
 *   tasks: [{ taskId, intent, evidence:[{start,end,text}], entities:[{
 *     type,value,evidence:{start,end,text}
 *   }], missing:[string], confidence:number }],
 *   journey: { disposition, journeyId?, questionId?, stateVersion?,
 *     answer?: { value, evidence:{start,end,text} } }
 * }
 *
 * Summaries and free-form model explanations are deliberately not routing fields.
 */
