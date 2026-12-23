/**
 * Deterministic registry from validated canonical intents to capability domains.
 * It contains no phrase matching and never invokes a provider or feature handler.
 */
import { CORE_INTENTS } from '../interpretation/schema.js';
import { CORE_V2_FEATURE_CATALOG } from './featureCatalog.js';

export const CAPABILITY_AVAILABILITY = Object.freeze([
  'PREPARATION_ONLY',
  'CONNECTED_READ_ONLY',
  'CONNECTED_WRITE_REQUIRES_APPROVAL',
  'LIVE_VERIFIED',
  'DISABLED'
]);

const INTENT_CAPABILITIES = Object.freeze({
  FOOD_GROCERY_ORDER: 'commerce.food',
  RETAIL_SHOPPING: 'commerce.retail',
  GIFT_OR_DELIVERY_TO_OTHER: 'commerce.delivery',
  JOB_SEEKING: 'employment.candidate',
  RESUME_SAVED_TASK: 'conversation',
  CV_REQUEST: 'employment.cv',
  EMPLOYMENT_RECORD_REQUEST: 'employment.worklife',
  PAY_OR_DEDUCTION_QUERY: 'employment.worklife',
  LEAVE_REQUEST: 'employment.worklife',
  WORKPLACE_GRIEVANCE: 'employment.worklife',
  DISCIPLINARY_RESPONSE: 'employment.worklife',
  EMPLOYMENT_CONTRACT_REVIEW: 'employment.worklife',
  CAREER_OR_TRAINING_REQUEST: 'employment.worklife',
  WORKPLACE_TRANSFER_REQUEST: 'employment.worklife',
  EMPLOYMENT_EXIT_REQUEST: 'employment.worklife',
  RETIREMENT_OR_PENSION_REQUEST: 'employment.worklife',
  EMPLOYMENT_BENEFIT_QUERY: 'employment.worklife',
  GIG_OR_PLATFORM_WORK_REQUEST: 'employment.worklife',
  INDEPENDENT_WORK_ADMIN_REQUEST: 'employment.worklife',
  GOVERNMENT_APPLICATIONS_LIST: 'services.sa_administration',
  GOVERNMENT_APPLICATION_RESUME: 'services.sa_administration',
  GOV_APPLICATION: 'services.sa_administration',
  NSFAS: 'services.sa_administration',
  EDUCATION_APPLICATION: 'education.applications',
  SASSA: 'services.sa_administration',
  TRADES_HIRE: 'commerce.trades',
  TRADES_QUOTE: 'commerce.trades',
  TRADES_PROVIDER_REGISTER: 'commerce.trades',
  TRADES_PROVIDER_STATUS: 'commerce.trades',
  TRADES_PROVIDER_RESPOND_TO_EVIDENCE_REQUEST: 'commerce.trades',
  TRADES_PROVIDER_WITHDRAW_LISTING: 'commerce.trades',
  TRADES_PROVIDER_UPDATE_AVAILABILITY: 'commerce.trades',
  TRADES_JOB_SELECT_PROVIDER: 'commerce.trades',
  TRADES_PROVIDER_INBOX: 'commerce.trades',
  TRADES_PROVIDER_RESPOND_TO_JOB: 'commerce.trades',
  TRADES_JOB_STATUS: 'commerce.trades',
  TRADES_JOB_CANCEL: 'commerce.trades',
  TRADES_JOB_APPROVE_QUOTE: 'commerce.trades',
  TRADES_PROVIDER_PROPOSE_APPOINTMENT: 'commerce.trades',
  TRADES_JOB_CONFIRM_APPOINTMENT: 'commerce.trades',
  TRADES_JOB_RECORD_PROGRESS: 'commerce.trades',
  TRADES_JOB_ATTACH_EVIDENCE: 'commerce.trades',
  TRADES_JOB_SUBMIT_COMPLETION: 'commerce.trades',
  TRADES_JOB_REVIEW_COMPLETION: 'commerce.trades',
  TRADES_JOB_PROPOSE_VARIATION: 'commerce.trades',
  TRADES_JOB_REVIEW_VARIATION: 'commerce.trades',
  TRADES_JOB_RECORD_PROCUREMENT: 'commerce.trades',
  TRADES_JOB_PROCUREMENT_STATUS: 'commerce.trades',
  TRADES_SUPPLIER_DISCOVER: 'commerce.trades',
  TRADES_SUPPLIER_COMPARE: 'commerce.trades',
  TRADES_SUPPLIER_RFQ_PREPARE: 'commerce.trades',
  TRADES_SUPPLIER_RFQ_RECORD_RESPONSE: 'commerce.trades',
  TRADES_SUPPLIER_RFQ_COMPARE: 'commerce.trades',
  TRADES_SUPPLIER_RFQ_PREPARE_PO_DRAFT: 'commerce.trades',
  TRADES_SUPPLIER_DELIVERY_RECORD: 'commerce.trades',
  TRADES_SUPPLIER_INVOICE_RECORD: 'commerce.trades',
  TRADES_SUPPLIER_RECONCILE: 'commerce.trades',
  TRADES_JOB_ASSIGN_CREW: 'commerce.trades',
  TRADES_JOB_CREW_SUMMARY: 'commerce.trades',
  TRADES_JOB_SCHEDULE_CREW: 'commerce.trades',
  TRADES_JOB_CREW_SCHEDULE_SUMMARY: 'commerce.trades',
  TRADES_JOB_CANCEL_CREW_SHIFT: 'commerce.trades',
  TRADES_JOB_ALLOCATE_CREW_TASK: 'commerce.trades',
  TRADES_JOB_CREW_TASK_SUMMARY: 'commerce.trades',
  TRADES_JOB_RECORD_CUSTOMER_INVOICE: 'commerce.trades',
  TRADES_JOB_RECORD_CUSTOMER_PAYMENT: 'commerce.trades',
  TRADES_JOB_BILLING_SUMMARY: 'commerce.trades',
  TRADES_JOB_CREATE_HANDOVER: 'commerce.trades',
  TRADES_JOB_RECORD_FOLLOWUP: 'commerce.trades',
  TRADES_JOB_RECORD_LABOUR: 'commerce.trades',
  TRADES_JOB_RECORD_EXPENSE: 'commerce.trades',
  TRADES_JOB_PROFITABILITY_SUMMARY: 'commerce.trades',
  PUBLIC_TENDER_DISCOVERY: 'procurement.public_tenders',
  PUBLIC_TENDER_BID_PREPARATION: 'procurement.public_tenders',
  PUBLIC_TENDER_STATUS: 'procurement.public_tenders',
  LEGAL_HELP: 'services.legal_navigation',
  HEALTH_REFERRAL: 'services.health_navigation',
  TRAVEL_BOOKING: 'travel.booking',
  MOVING_TRANSPORT: 'transport.ground',
  SELL_ITEM: 'commerce.marketplace',
  BUY_USED_ITEM: 'commerce.marketplace',
  TAX_SARS: 'services.sa_administration',
  BUSINESS_REGISTRATION: 'services.sa_administration',
  BUSINESS_HELP: 'business.administration',
  WORK_ASSISTANT: 'productivity.work_assistant',
  GOOGLE_ACCOUNT_STATUS: 'productivity.work_assistant',
  GOOGLE_ACCOUNT_CONNECT: 'productivity.work_assistant',
  GOOGLE_DRIVE: 'productivity.work_assistant',
  GOOGLE_DOCS_CREATE: 'productivity.work_assistant',
  GOOGLE_GMAIL_READ: 'productivity.work_assistant',
  GOOGLE_CALENDAR: 'productivity.work_assistant',
  GOOGLE_GMAIL_REPLY: 'productivity.work_assistant',
  GOOGLE_GMAIL_ARCHIVE: 'productivity.work_assistant',
  GOOGLE_GMAIL_TRASH: 'productivity.work_assistant',
  INSURANCE: 'services.insurance_navigation',
  MONEY_PAYMENTS: 'payments',
  COMPLAINT_DISPUTE: 'trust.disputes',
  APPLICATION_ANSWER_CORRECTION: 'employment.candidate',
  APPLICATION_PACK_ANSWER: 'employment.candidate',
  SMALL_TALK_GREETING: 'conversation',
  OTHER: 'clarification'
});

export function createCapabilityRegistry(overrides = {}) {
  const descriptors = new Map();
  for (const intent of CORE_INTENTS) {
    const capabilityId = INTENT_CAPABILITIES[intent];
    if (!capabilityId) throw new Error('No capability mapping for canonical intent: ' + intent);
    if (!descriptors.has(capabilityId)) {
      descriptors.set(capabilityId, {
        capabilityId,
        intents: [],
        supportedIntents: [],
        featureIds: [],
        availability: 'PREPARATION_ONLY',
        requiresApproval: true
      });
    }
    const descriptor = descriptors.get(capabilityId);
    descriptor.intents.push(intent);
    descriptor.supportedIntents.push(intent);
    for (const feature of CORE_V2_FEATURE_CATALOG) {
      if (feature.intent.includes(intent) && !descriptor.featureIds.includes(feature.id)) {
        descriptor.featureIds.push(feature.id);
      }
    }
  }

  for (const [capabilityId, override] of Object.entries(overrides)) {
    const current = descriptors.get(capabilityId);
    if (!current) throw new Error('Cannot override unknown capability: ' + capabilityId);
    if (override.availability && !CAPABILITY_AVAILABILITY.includes(override.availability)) {
      throw new Error('Invalid capability availability: ' + override.availability);
    }
    if (override.supportedIntents !== undefined &&
        (!Array.isArray(override.supportedIntents) ||
         override.supportedIntents.some((intent) => !current.intents.includes(intent)) ||
         new Set(override.supportedIntents).size !== override.supportedIntents.length)) {
      throw new Error('Invalid supported intents for capability: ' + capabilityId);
    }
    descriptors.set(capabilityId, {
      ...current,
      ...override,
      intents: [...current.intents],
      supportedIntents: [...(override.supportedIntents ?? current.supportedIntents)],
      featureIds: [...current.featureIds]
    });
  }

  return Object.freeze({
    getByIntent(intent) {
      const capabilityId = INTENT_CAPABILITIES[intent];
      const descriptor = capabilityId ? descriptors.get(capabilityId) : null;
      return descriptor ? Object.freeze({
        ...descriptor,
        intents: Object.freeze([...descriptor.intents]),
        supportedIntents: Object.freeze([...descriptor.supportedIntents]),
        featureIds: Object.freeze([...descriptor.featureIds])
      }) : null;
    },
    list() {
      return [...descriptors.values()].map((descriptor) => Object.freeze({
        ...descriptor,
        intents: Object.freeze([...descriptor.intents]),
        supportedIntents: Object.freeze([...descriptor.supportedIntents]),
        featureIds: Object.freeze([...descriptor.featureIds])
      }));
    }
  });
}

export const DEFAULT_CAPABILITY_REGISTRY = createCapabilityRegistry();
