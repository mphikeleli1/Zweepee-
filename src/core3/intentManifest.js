import { CORE_INTENTS } from "../core/interpretation/schema.js";

/**
 * Exhaustive intent-to-domain ownership manifest.
 * A Core 3 production registry must provide an enabled deterministic adapter
 * for every canonical intent before the Worker can activate the runtime.
 */
export const CORE3_INTENT_CAPABILITY = Object.freeze({
  FOOD_GROCERY_ORDER: "commerce.food",
  RETAIL_SHOPPING: "commerce.retail",
  GIFT_OR_DELIVERY_TO_OTHER: "commerce.delivery",
  JOB_SEEKING: "employment.candidate",
  RESUME_SAVED_TASK: "conversation",
  CV_REQUEST: "employment.cv",
  GOOGLE_ACCOUNT_STATUS: "productivity.work_assistant",
  GOOGLE_ACCOUNT_CONNECT: "productivity.work_assistant",
  GOOGLE_DRIVE: "productivity.work_assistant",
  GOOGLE_DOCS_CREATE: "productivity.work_assistant",
  GOOGLE_GMAIL_READ: "productivity.work_assistant",
  GOOGLE_CALENDAR: "productivity.work_assistant",
  GOOGLE_GMAIL_REPLY: "productivity.work_assistant",
  GOOGLE_GMAIL_ARCHIVE: "productivity.work_assistant",
  GOOGLE_GMAIL_TRASH: "productivity.work_assistant",
  GOV_APPLICATION: "services.sa_administration",
  NSFAS: "services.sa_administration",
  EDUCATION_APPLICATION: "education.applications",
  SASSA: "services.sa_administration",
  TRADES_HIRE: "commerce.trades",
  LEGAL_HELP: "services.legal_navigation",
  HEALTH_REFERRAL: "services.health_navigation",
  TRAVEL_BOOKING: "travel.booking",
  MOVING_TRANSPORT: "transport.ground",
  SELL_ITEM: "commerce.marketplace",
  BUY_USED_ITEM: "commerce.marketplace",
  TAX_SARS: "services.sa_administration",
  BUSINESS_HELP: "business.administration",
  BUSINESS_REGISTRATION: "business.registration",
  WORK_ASSISTANT: "productivity.work_assistant",
  INSURANCE: "services.insurance_navigation",
  MONEY_PAYMENTS: "payments",
  COMPLAINT_DISPUTE: "trust.disputes",
  APPLICATION_ANSWER_CORRECTION: "employment.candidate",
  APPLICATION_PACK_ANSWER: "employment.candidate",
  SMALL_TALK_GREETING: "conversation",
  OTHER: "clarification"
});

export function validateCore3IntentManifest() {
  const missing = CORE_INTENTS.filter(intent => !CORE3_INTENT_CAPABILITY[intent]);
  const unknown = Object.keys(CORE3_INTENT_CAPABILITY).filter(intent => !CORE_INTENTS.includes(intent));
  if (missing.length || unknown.length) {
    throw new Error("CORE3_INTENT_MANIFEST_MISMATCH:" + [...missing,...unknown].join(","));
  }
  return true;
}

export function assertCore3CapabilityCoverage(registry) {
  validateCore3IntentManifest();
  const unavailable = CORE_INTENTS.filter(intent => {
    const capability = registry?.resolve?.(intent);
    return !capability || capability.id !== CORE3_INTENT_CAPABILITY[intent];
  });
  if (unavailable.length) throw new Error("CORE3_CAPABILITY_COVERAGE_INCOMPLETE:" + unavailable.join(","));
  return true;
}
