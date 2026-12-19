/**
 * Deterministic registry from validated canonical intents to capability domains.
 * It contains no phrase matching and never invokes a provider or feature handler.
 */
import { CORE_INTENTS } from '../interpretation/schema.js';
import { CORE_V2_FEATURE_CATALOG } from './featureCatalog.js';
import { HEAVYWEIGHT_VERTICALS } from './heavyweightVerticals.js';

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
  ACCOUNT_MANAGEMENT: 'privacy.account_management',
  PROFILE_MANAGEMENT: 'profile.personal_details',
  CV_REQUEST: 'employment.cv',
  GOV_APPLICATION: 'services.sa_administration',
  NSFAS: 'services.sa_administration',
  EDUCATION_APPLICATION: 'education.applications',
  SASSA: 'services.sa_administration',
  TRADES_HIRE: 'commerce.trades',
  LEGAL_HELP: 'services.legal_navigation',
  HEALTH_REFERRAL: 'services.health_navigation',
  TRAVEL_BOOKING: 'travel.booking',
  MOVING_TRANSPORT: 'transport.ground',
  SELL_ITEM: 'commerce.marketplace',
  BUY_USED_ITEM: 'commerce.marketplace',
  TAX_SARS: 'services.sa_administration',
  BUSINESS_HELP: 'business.administration',
  BUSINESS_REGISTRATION: 'business.registration',
  WORK_ASSISTANT: 'productivity.work_assistant',
  PERSONAL_MEMORY: 'memory.personal_vault',
  PERSONAL_MEMORY_MANAGEMENT: 'memory.personal_vault',
  PROJECT_MANAGEMENT: 'work.project-management',
  WHATSAPP_ACCOUNT_LINK: 'work.project-management',
  WHATSAPP_ACCOUNT_UNLINK: 'work.project-management',
  PROJECT_REMINDER_STATUS: 'work.project-management',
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
  PUBLIC_TENDERS: 'public.procurement',
  ACCOMMODATION: 'travel.booking',
  IMMIGRATION_DIASPORA: 'services.sa_administration',
  FAMILY_LIFE_EVENTS: 'services.sa_administration',
  PROPERTY_MUNICIPAL: 'services.sa_administration',
  GROUPS_STOKVELS: 'payments',
  PUBLIC_SERVICE_GOVERNMENT: 'services.sa_administration',
  SAFETY_SECURITY: 'trust.disputes',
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
        verticalIds: [],
        availability: 'PREPARATION_ONLY',
        requiresApproval: capabilityId !== 'memory.personal_vault'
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

  // Expose heavyweight vertical coverage on the same descriptors used by the Core planner.
  // These are capability coverage candidates, not a per-task vertical classification.
  // This is inventory/crosswalk metadata only; it does not enable a disabled adapter.
  for (const vertical of HEAVYWEIGHT_VERTICALS) {
    for (const capabilityId of vertical.capabilityIds) {
      const descriptor = descriptors.get(capabilityId);
      if (!descriptor) throw new Error('Heavyweight vertical references unknown capability: ' + capabilityId);
      if (!descriptor.verticalIds.includes(vertical.id)) descriptor.verticalIds.push(vertical.id);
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
      featureIds: [...current.featureIds],
      verticalIds: [...current.verticalIds]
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
        featureIds: Object.freeze([...descriptor.featureIds]),
        verticalIds: Object.freeze([...descriptor.verticalIds])
      }) : null;
    },
    list() {
      return [...descriptors.values()].map((descriptor) => Object.freeze({
        ...descriptor,
        intents: Object.freeze([...descriptor.intents]),
        supportedIntents: Object.freeze([...descriptor.supportedIntents]),
        featureIds: Object.freeze([...descriptor.featureIds]),
        verticalIds: Object.freeze([...descriptor.verticalIds])
      }));
    }
  });
}

export const DEFAULT_CAPABILITY_REGISTRY = createCapabilityRegistry();
