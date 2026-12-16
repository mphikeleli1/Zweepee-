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
  CV_REQUEST: 'employment.cv',
  APPLICATION_PACK_ANSWER: 'employment.candidate',
  GOOGLE_ACCOUNT_STATUS: 'google.account',
  GOOGLE_ACCOUNT_CONNECT: 'google.account',
  GOOGLE_DRIVE: 'google.drive_docs',
  GOOGLE_DOCS_CREATE: 'google.drive_docs',
  GOOGLE_GMAIL_READ: 'google.gmail',
  GOOGLE_GMAIL_REPLY: 'google.gmail',
  GOOGLE_GMAIL_ARCHIVE: 'google.gmail',
  GOOGLE_GMAIL_TRASH: 'google.gmail',
  GOOGLE_CALENDAR: 'google.calendar',
  GOV_APPLICATION: 'services.sa_administration',
  NSFAS: 'services.sa_administration',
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
  INSURANCE: 'services.insurance_navigation',
  MONEY_PAYMENTS: 'payments',
  COMPLAINT_DISPUTE: 'trust.disputes',
  APPLICATION_ANSWER_CORRECTION: 'employment.candidate',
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
        featureIds: [],
        availability: 'PREPARATION_ONLY',
        requiresApproval: true
      });
    }
    const descriptor = descriptors.get(capabilityId);
    descriptor.intents.push(intent);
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
    descriptors.set(capabilityId, {
      ...current,
      ...override,
      intents: [...current.intents],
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
        featureIds: Object.freeze([...descriptor.featureIds])
      }) : null;
    },
    list() {
      return [...descriptors.values()].map((descriptor) => Object.freeze({
        ...descriptor,
        intents: Object.freeze([...descriptor.intents]),
        featureIds: Object.freeze([...descriptor.featureIds])
      }));
    }
  });
}

export const DEFAULT_CAPABILITY_REGISTRY = createCapabilityRegistry();
