import test from 'node:test';
import assert from 'node:assert/strict';
import { MRAI_BRAND_IDENTITY, MRAI_CONSTITUTION_PILLARS, MRAI_CROSS_CUTTING_LOCK, PROFESSIONAL_WORK_OS_PROFESSIONS,
  MRAI_RULE_BOOKS, MRAI_RULE_BOOK_REGISTRY_EVIDENCE, MRAI_HEAVYWEIGHT_ANCHOR_IDS,
  MRAI_CORE_MIGRATION_INVARIANTS } from '../src/core/planning/constitutionManifest.js';
import { HEAVYWEIGHT_GUIDES } from '../src/lib/heavyweightGuides.js';
import { RULEBOOK_FLOW_REGISTRY } from '../src/lib/ruleBookRegistry.js';
import { HEAVYWEIGHT_VERTICALS } from '../src/core/planning/heavyweightVerticals.js';

test('Constitution preserves all nine numbered pillars and the separate Gallery Watch lock', () => {
  assert.equal(MRAI_CONSTITUTION_PILLARS.length, 9);
  assert.equal(new Set(MRAI_CONSTITUTION_PILLARS.map((item) => item.id)).size, 9);
  assert.equal(MRAI_CROSS_CUTTING_LOCK.id, 'gallery_watch');
  assert.equal(MRAI_CROSS_CUTTING_LOCK.status, 'RETAINED_AS_UNNUMBERED_LOCK_LAYER');
});

test('Professional Work OS preserves the exact 14 professions without expansion or substitution', () => {
  assert.deepEqual(PROFESSIONAL_WORK_OS_PROFESSIONS, [
    'Lawyer', 'CA', 'Doctor', 'Estate Agent', 'Trades', 'Tutor', 'Recruiter',
    'Architect', 'Beauty', 'Auto', 'Cleaning', 'Broker', 'IT', 'Driving School'
  ]);
  assert.equal(PROFESSIONAL_WORK_OS_PROFESSIONS.length, 14);
});

test('all 18 product Rule Books are preserved independently of the 18 heavyweight anchors', () => {
  assert.equal(MRAI_RULE_BOOKS.length, 18);
  assert.equal(new Set(MRAI_RULE_BOOKS.map((item) => item.id)).size, 18);
  assert.equal(MRAI_HEAVYWEIGHT_ANCHOR_IDS.length, 18);
  assert.equal(new Set(MRAI_HEAVYWEIGHT_ANCHOR_IDS).size, 18);
  assert.equal(HEAVYWEIGHT_VERTICALS.length, 18);
  assert.deepEqual(new Set(MRAI_HEAVYWEIGHT_ANCHOR_IDS), new Set(HEAVYWEIGHT_VERTICALS.map((item) => item.id)));
});

test('manifest records all existing guide assets and does not mislabel guides as executable flows', () => {
  assert.equal(Object.keys(HEAVYWEIGHT_GUIDES).length, 20);
  assert.equal(MRAI_RULE_BOOK_REGISTRY_EVIDENCE.executableDeterministicFlowIds.length, 5);
  assert.deepEqual(
    [...Object.keys(RULEBOOK_FLOW_REGISTRY)].sort(),
    [...MRAI_RULE_BOOK_REGISTRY_EVIDENCE.executableDeterministicFlowIds].sort()
  );
  assert.equal(MRAI_RULE_BOOK_REGISTRY_EVIDENCE.legacyScenarioLabels.length, 19);
});

test('Core migration invariants preserve the universal gate, deterministic execution and parked-scope boundary', () => {
  for (const invariant of [
    'CORE_IS_THE_SINGLE_NATURAL_LANGUAGE_INGRESS_AND_FOLLOW_UP_GATE',
    'AI_INTERPRETS_AND_PLANS_ONLY',
    'DETERMINISTIC_VALIDATED_CODE_EXECUTES',
    'NO_SERVICE_OR_RULE_BOOK_IS_DROPPED_DURING_MIGRATION',
    'NO_GENERIC_APPROVAL_REUSE_ACROSS_ACTIONS',
    'PRESERVE_OWNER_SCOPE_IDEMPOTENCY_STATE_CONTINUITY_AND_RECOVERY',
    'E_HAILING_RIDE_BOOKING_AND_DRIVER_DISPATCH_ONLY_ARE_PARKED',
    'BACK_OFFICE_REMAINS_A_FIRST_CLASS_SERVICE',
    'PERSONAL_VAULT_IS_OWNED_AND_CONTROLLED_BY_THE_PERSON',
    'PIN_SETUP_MUST_NOT_IMPLY_PERSONAL_MEMORY_CONSENT',
    'PERSONAL_VAULT_MEMORY_AREAS_ENABLE_AFTER_PIN_SETUP',
    'PIN_IS_HASHED_AND_NEVER_SENT_TO_THE_INTENT_MODEL',
    'MEMORY_RECORDS_MUST_HAVE_SOURCE_AND_CONFIDENCE_PROVENANCE',
    'SOURCE_BACKED_MEMORY_CAPTURE_MUST_BE_IDEMPOTENT',
    'USER_CAN_INSPECT_CORRECT_PAUSE_AND_DELETE_PERSONAL_MEMORY',
    'OPPORTUNITY_SUGGESTIONS_MUST_BE_RELEVANT_EXPLAINABLE_AND_USER_CONTROLLED'
  ]) assert.ok(MRAI_CORE_MIGRATION_INVARIANTS.includes(invariant), invariant);
  assert.equal(MRAI_RULE_BOOKS.find((item) => item.id === 'e_hailing').status, 'PARKED');
  assert.ok(MRAI_RULE_BOOKS.some((item) => item.id === 'trade_back_office'));
});


test('brand identity makes WhatsApp the primary customer home and share extension optional', () => {
  assert.deepEqual(MRAI_BRAND_IDENTITY, {
    name: 'mrAI™',
    tagline: 'Ask • Get It • Done',
    descriptor: 'Your Personal AI Assistant on WhatsApp',
    primaryCustomerChannel: 'whatsapp',
    ordinaryUseRequiresSeparateApp: false
  });
  assert.equal(MRAI_CONSTITUTION_PILLARS.find((item) => item.id === 'whatsapp_native').name, 'The Primary WhatsApp Customer Home');
  assert.equal(MRAI_CONSTITUTION_PILLARS.find((item) => item.id === 'share_extension').role, 'OPTIONAL_SUPPORTING_ENTRY_POINT');
  for (const invariant of [
    'WHATSAPP_IS_THE_PRIMARY_CUSTOMER_HOME',
    'ORDINARY_CUSTOMER_USE_DOES_NOT_REQUIRE_A_SEPARATE_MRAI_APP',
    'EXTERNAL_HANDOFFS_RETURN_THE_CUSTOMER_TO_WHATSAPP_WHEN_POSSIBLE',
    'BROAD_PORTFOLIO_REMAINS_IN_SCOPE_WHEN_LAWFUL_AND_VIABLE'
  ]) assert.ok(MRAI_CORE_MIGRATION_INVARIANTS.includes(invariant), invariant);
});
