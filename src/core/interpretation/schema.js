/**
 * Core 2.0 interpretation contract.
 *
 * This file contains data contracts only. It does not classify text or dispatch work.
 * Model output must be validated by validator.js before it is trusted.
 */
export const INTERPRETATION_SCHEMA_VERSION = '2.0';

export const CORE_INTENTS = Object.freeze([
  'FOOD_GROCERY_ORDER',
  'RETAIL_SHOPPING',
  'GIFT_OR_DELIVERY_TO_OTHER',
  'JOB_SEEKING',
  'RESUME_SAVED_TASK',
  'ACCOUNT_MANAGEMENT',
  'PROFILE_MANAGEMENT',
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
  'PERSONAL_MEMORY',
  'PERSONAL_MEMORY_MANAGEMENT',
  'PROJECT_MANAGEMENT',
  'WHATSAPP_ACCOUNT_LINK',
  'WHATSAPP_ACCOUNT_UNLINK',
  'PROJECT_REMINDER_STATUS',
  'INSURANCE',
  'MONEY_PAYMENTS',
  'COMPLAINT_DISPUTE',
  'APPLICATION_ANSWER_CORRECTION',
  'APPLICATION_PACK_ANSWER',
  'PUBLIC_TENDERS',
  'ACCOMMODATION',
  'IMMIGRATION_DIASPORA',
  'FAMILY_LIFE_EVENTS',
  'PROPERTY_MUNICIPAL',
  'GROUPS_STOKVELS',
  'PUBLIC_SERVICE_GOVERNMENT',
  'SAFETY_SECURITY',
  'SMALL_TALK_GREETING',
  'OTHER'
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
