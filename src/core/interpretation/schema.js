/**
 * Core 2.0 interpretation contract.
 *
 * This file contains data contracts only. It does not classify text or dispatch work.
 * Model output must be validated by validator.js before it is trusted.
 */
export const INTERPRETATION_SCHEMA_VERSION = '2.0';

export const META_REQUESTS = Object.freeze([
  'NONE',
  'CAPABILITIES',
  'UNFINISHED_TASKS'
]);

export const CORE_INTENTS = Object.freeze([
  'FOOD_GROCERY_ORDER',
  'RETAIL_SHOPPING',
  'GIFT_OR_DELIVERY_TO_OTHER',
  'JOB_SEEKING',
  'RESUME_SAVED_TASK',
  'CV_REQUEST',
  'GOOGLE_ACCOUNT_STATUS',
  'GOOGLE_ACCOUNT_CONNECT',
  'GOOGLE_DRIVE',
  'GOOGLE_DOCS_CREATE',
  'GOOGLE_GMAIL_READ',
  'GOOGLE_CALENDAR',
  'GOOGLE_GMAIL_REPLY',
  'GOOGLE_GMAIL_ARCHIVE',
  'GOOGLE_GMAIL_TRASH',
  'GOV_APPLICATION',
  'NSFAS',
  'EDUCATION_APPLICATION',
  'SASSA',
  'TRADES_HIRE',
  'LEGAL_HELP',
  'HEALTH_REFERRAL',
  'TRAVEL_BOOKING',
  'MOVING_TRANSPORT',
  'SELL_ITEM',
  'BUY_USED_ITEM',
  'TAX_SARS',
  'BUSINESS_HELP',
  'BUSINESS_REGISTRATION',
  'WORK_ASSISTANT',
  'CLIENT_WHATSAPP_INVITATION_RESPONSE',
  'CLIENT_ENGAGEMENT_MESSAGE',
  'INSURANCE',
  'MONEY_PAYMENTS',
  'COMPLAINT_DISPUTE',
  'APPLICATION_ANSWER_CORRECTION',
  'APPLICATION_PACK_ANSWER',
  'SMALL_TALK_GREETING',
  'OTHER'
]);

export const PROFESSIONAL_WORK_ACTIONS = Object.freeze([
  'START_WORK', 'START_CLIENT_INTAKE', 'SHOW_DASHBOARD', 'LIST_WORK', 'RESUME_WORK', 'CAPTURE_VOICE_NOTE', 'ENABLE_REMINDERS', 'DISABLE_REMINDERS', 'SHOW_REMINDER_PLAN', 'RECORD_PROGRESS', 'RECORD_WORK_PLAN',
  'SAVE_WORK_PRODUCT', 'ATTACH_WORK_EVIDENCE', 'RECORD_PROJECT', 'RECORD_ACTION', 'RECORD_RESOURCE', 'RECORD_FINANCIAL_ENTRY', 'RECORD_PROCUREMENT', 'RECORD_ENGAGEMENT', 'RECORD_SERVICE_ACTIVITY', 'RECORD_BILLING', 'RECORD_CLIENT_INTERACTION', 'RECORD_DOCUMENT', 'LIST_VAULT_DOCUMENTS', 'LINK_VAULT_DOCUMENT', 'EXPORT_WORK_PRODUCT_TO_VAULT', 'UPDATE_ACTION', 'SEARCH_RESEARCH',
  'RECORD_DECISION', 'RECORD_MEETING', 'RECORD_LESSON', 'ADD_KNOWLEDGE', 'ADD_RESEARCH_SOURCE',
  'CREATE_HANDOVER', 'QUALITY_REVIEW', 'REQUEST_PROFESSIONAL_REVIEW', 'RECORD_PRACTICE_OPERATION',
  'REQUEST_CHANGE', 'RECORD_CLIENT_CONTEXT', 'SHARE_CLIENT_ITEM', 'INVITE_CLIENT_MEMBER', 'RECORD_LIFECYCLE_STAGE', 'RUN_PROFESSIONAL_TOOL'
]);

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
