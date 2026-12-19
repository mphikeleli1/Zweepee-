/**
 * Canonical preservation manifest for mrAI's Constitution and 18 Rule Books.
 * This is inventory metadata, NOT an executable adapter registry.
 */
export const MRAI_BRAND_IDENTITY = Object.freeze({
  name: 'mrAI™',
  tagline: 'Ask • Get It • Done',
  descriptor: 'Your Personal AI Assistant on WhatsApp',
  primaryCustomerChannel: 'whatsapp',
  ordinaryUseRequiresSeparateApp: false
});

export const MRAI_CONSTITUTION_PILLARS = Object.freeze([
  { id: 'compiler', name: 'The Compiler', contract: 'COMPLAINT/REQUEST -> TRIGGER -> MEMORY -> TOOLS -> UNTIL' },
  { id: 'constitution_invariants', name: 'The Constitution & The Invariants', rules: ['NO_ADVICE', 'NO_MONEY_HELD', 'NO_IMPERSONATION', 'NO_CONSENT_BYPASS', 'REGULATED_ACTS_ROUTE_TO_LICENSED_PROFESSIONALS'] },
  { id: 'rule_books', name: 'The Rule Books' },
  { id: 'consciousness', name: 'The Consciousness Layer' },
  { id: 'sentinel', name: 'The Sentinel', checks: ['TRIFECTA_BREACHES', 'EGRESS_ALLOWLIST', 'BLAST_RADIUS_CAPS'] },
  { id: 'financial_identity', name: 'The Financial Identity Layer' },
  { id: 'share_extension', name: 'Optional Share Extension', targetPlatforms: ['iOS', 'Android'], role: 'OPTIONAL_SUPPORTING_ENTRY_POINT' },
  { id: 'whatsapp_native', name: 'The Primary WhatsApp Customer Home' },
  { id: 'one_tap_approval', name: 'The One-Tap Approval Gate' }
].map(Object.freeze));

export const MRAI_CROSS_CUTTING_LOCK = Object.freeze({
  id: 'gallery_watch',
  name: 'Gallery Watch',
  status: 'RETAINED_AS_UNNUMBERED_LOCK_LAYER',
  purpose: 'Photo provenance and anti-impersonation protection; detailed contract requires design review.'
});

export const PROFESSIONAL_WORK_OS_PROFESSIONS = Object.freeze([
  'Lawyer', 'CA', 'Doctor', 'Estate Agent', 'Trades', 'Tutor', 'Recruiter',
  'Architect', 'Beauty', 'Auto', 'Cleaning', 'Broker', 'IT', 'Driving School'
]);

export const MRAI_RULE_BOOKS = Object.freeze([
  { id: 'trade_back_office', name: 'Trade Back-Office', scope: 'Plumbers, electricians and builders; voice-to-quote, site photos, invoicing, CoCs and Standard Rate Card.', existingFlowIds: ['QUOTE', 'TRADES'] },
  { id: 'professional_work_os', name: 'Professional Work OS', scope: 'Exactly the 14 professions in PROFESSIONAL_WORK_OS_PROFESSIONS.' },
  { id: 'foreign_business_formation', name: 'Foreign Business Formation', scope: 'US LLC, UK Ltd, EIN, Stripe and Mercury setup navigation.' },
  { id: 'home_renovation_cad', name: 'Home Renovation CAD Drawing', scope: 'Concept floor plans, dimensions and layouts for handoff to architects.' },
  { id: 'one_tap_insurance', name: 'One-Tap Insurance', scope: 'Event cover, hospital cash plans, travel risk and funeral top-ups; licensed insurer routing.' },
  { id: 'consciousness_layer', name: 'Consciousness Layer', scope: 'User memory, non-portability, continuity and deletion lifecycle.' },
  { id: 'tool_connections', name: 'Tool Connections', scope: 'Consent-based API connections to Sage, Xero, Trello, Gmail and Stub.' },
  { id: 'content_engine', name: 'Content Engine', scope: 'Gallery-to-vlog, faceless channels, life biopics and professional pitches.' },
  { id: 'ai_virtual_assistant', name: 'AI Virtual Assistant', scope: 'Reception, calls, messages, appointments and live translation.' },
  { id: 'financial_identity_layer', name: 'Financial Identity Layer', scope: 'Verified rent, stokvel and invoice-payment evidence for financial identity.' },
  { id: 'compiler_library', name: 'Compiler Library', scope: '30 example agents, including Chase-my-money, Expiry-hunter and Bad-client shield.' },
  { id: 'education_nsfas', name: 'Education / NSFAS', scope: 'NSFAS A-Z, appeals, missing middle, accommodation, matric rewrites, textbook trackers and SGB minutes.', existingFlowIds: ['NSFAS'] },
  { id: 'oaths_affidavits', name: 'Oaths & Affidavits', scope: 'True-copy certification preparation; affidavits route to a human Commissioner of Oaths.' },
  { id: 'e_hailing', name: 'E-Hailing', scope: 'Flat-fee dispatch concept; ride booking and driver dispatch only are parked.', status: 'PARKED' },
  { id: 'hospital_opd', name: 'Hospital OPD (Edenvale Pilot)', scope: 'Pre-arrival WhatsApp queueing, file-pull lists, staggered arrival and pharmacy routing.' },
  { id: 'verification_anti_impersonation', name: 'Verification & Anti-Impersonation', scope: 'Invisible photo watermarks and image/profile authenticity checks.' },
  { id: 'stub_accounting_connection', name: 'Stub Accounting Connection', scope: 'Stub MCP connection for authorised read/write access to live books.' },
  { id: 'ai_marking', name: 'AI Marking', scope: 'Teacher-photographed scripts marked against a supplied memo; feedback drafted for teacher approval.' }
].map((book) => Object.freeze({ ...book, scope: book.scope, existingFlowIds: book.existingFlowIds ? Object.freeze(book.existingFlowIds) : undefined })));

export const MRAI_RULE_BOOK_REGISTRY_EVIDENCE = Object.freeze({
  executableDeterministicFlowIds: Object.freeze(['NSFAS', 'QUOTE', 'TRADES', 'HOME_AFFAIRS', 'ACCOMMODATION']),
  legacyScenarioLabels: Object.freeze([
    'SUBSCRIPTION_MANAGER', 'MOTORING_NATURE', 'LEGAL_SERVICE', 'MUNICIPAL_OBJECTIONS',
    'FINANCIAL_IDENTITY', 'ONE_TAP_INSURANCE', 'TOWNSHIP_ECONOMY', 'EDUCATION_RULE_BOOK',
    'JOB_SEEKER_WORK_OS', 'LEARNERSHIP_COORDINATION', 'TAX_ENGINE', 'BUSINESS_FORMATION',
    'TRADE_BACK_OFFICE', 'IMPORT_EXPORT', 'MULTISTORE', 'P2P_COMMERCE', 'TRAVEL',
    'HOME_RENOVATION_CAD', 'VEHICLE_PURCHASE_FINANCE'
  ]),
  guideFile: 'src/lib/heavyweightGuides.js',
  flowRegistryFile: 'src/lib/ruleBookRegistry.js',
  caveat: 'Guides and legacy scenario labels are not independently executable flows; only the deterministic registry proves executable flow registration.'
});

export const MRAI_HEAVYWEIGHT_ANCHOR_IDS = Object.freeze([
  'accommodation', 'education', 'immigration_diaspora', 'family_life_events',
  'home_affairs', 'sassa', 'health', 'jobs_careers', 'business_enterprise',
  'tenders', 'legal', 'property_municipal', 'transport_non_e_hailing',
  'finance_tax', 'groups_stokvels', 'insurance', 'public_service_government',
  'safety_security'
]);

export const MRAI_CORE_MIGRATION_INVARIANTS = Object.freeze([
  'WHATSAPP_IS_THE_PRIMARY_CUSTOMER_HOME',
  'ORDINARY_CUSTOMER_USE_DOES_NOT_REQUIRE_A_SEPARATE_MRAI_APP',
  'EXTERNAL_HANDOFFS_RETURN_THE_CUSTOMER_TO_WHATSAPP_WHEN_POSSIBLE',
  'BROAD_PORTFOLIO_REMAINS_IN_SCOPE_WHEN_LAWFUL_AND_VIABLE',
  'CORE_IS_THE_SINGLE_NATURAL_LANGUAGE_INGRESS_AND_FOLLOW_UP_GATE',
  'AI_INTERPRETS_AND_PLANS_ONLY',
  'DETERMINISTIC_VALIDATED_CODE_EXECUTES',
  'NO_SERVICE_OR_RULE_BOOK_IS_DROPPED_DURING_MIGRATION',
  'NO_GENERIC_APPROVAL_REUSE_ACROSS_ACTIONS',
  'NO_CONSEQUENTIAL_EXECUTION_WITHOUT_ACTION_SPECIFIC_APPROVAL',
  'PRESERVE_OWNER_SCOPE_IDEMPOTENCY_STATE_CONTINUITY_AND_RECOVERY',
  'UNKNOWN_PROVIDER_OUTCOMES_REMAIN_UNKNOWN_UNTIL_RECONCILED',
  'E_HAILING_RIDE_BOOKING_AND_DRIVER_DISPATCH_ONLY_ARE_PARKED',
  'ALL_OTHER_TRANSPORT_AND_ALL_OTHER_ANCHORS_REMAIN_IN_SCOPE',
  'BACK_OFFICE_REMAINS_A_FIRST_CLASS_SERVICE',
  'NO_CATALOGUE_ENTRY_IS_EXECUTABLE_WITHOUT_A_REAL_TESTED_ADAPTER',
  'PERSONAL_VAULT_IS_OWNED_AND_CONTROLLED_BY_THE_PERSON',
  'PIN_SETUP_MUST_NOT_IMPLY_PERSONAL_MEMORY_CONSENT',
  'PERSONAL_VAULT_MEMORY_AREAS_ENABLE_AFTER_PIN_SETUP',
  'PIN_IS_HASHED_AND_NEVER_SENT_TO_THE_INTENT_MODEL',
  'MEMORY_RECORDS_MUST_HAVE_SOURCE_AND_CONFIDENCE_PROVENANCE',
  'SOURCE_BACKED_MEMORY_CAPTURE_MUST_BE_IDEMPOTENT',
  'USER_CAN_INSPECT_CORRECT_PAUSE_AND_DELETE_PERSONAL_MEMORY',
  'OPPORTUNITY_SUGGESTIONS_MUST_BE_RELEVANT_EXPLAINABLE_AND_USER_CONTROLLED',
  'ECONOMIC_RECORDS_MUST_PRESERVE_SOURCE_AND_EVIDENCE_QUALITY',
  'PURCHASE_ACTIVITY_MUST_NOT_BE_TREATED_AS_INCOME_OR_CREDITWORTHINESS',
  'NO_CREDIT_SCORE_WITHOUT_VALIDATED_LAWFUL_AND_EXPLAINABLE_METHOD'
]);

export const MRAI_CONSTITUTION_MANIFEST = Object.freeze({
  pillars: MRAI_CONSTITUTION_PILLARS,
  crossCuttingLock: MRAI_CROSS_CUTTING_LOCK,
  ruleBooks: MRAI_RULE_BOOKS,
  professionalWorkOsProfessions: PROFESSIONAL_WORK_OS_PROFESSIONS,
  heavyweightAnchorIds: MRAI_HEAVYWEIGHT_ANCHOR_IDS,
  migrationInvariants: MRAI_CORE_MIGRATION_INVARIANTS,
  ruleBookRegistryEvidence: MRAI_RULE_BOOK_REGISTRY_EVIDENCE
});
