#!/usr/bin/env node
import { AgentFactory } from '../src/agents/factory.js';
import { THIRTY_EIGHT_RULE_BOOKS } from '../src/agents/rulebookCatalog.js';
import { getPricingConfig } from '../src/lib/pricing.js';
import fs from 'node:fs';

async function verifyAllRuleBooks() {
  console.log('--- mrAI Rule Books & Pricing Verification ---');
  const factory = new AgentFactory();
  const allRuleBooks = factory.getAllRuleBooks();

  const expectedCatalogCount = Object.keys(THIRTY_EIGHT_RULE_BOOKS).length;
  console.log(`Loaded rule books count: ${allRuleBooks.size} (Catalog manifest count: ${expectedCatalogCount})`);
  if (allRuleBooks.size !== expectedCatalogCount) {
    throw new Error(`Expected exactly ${expectedCatalogCount} rule books from catalog manifest, found ${allRuleBooks.size}`);
  }

  const standard25Fields = [
    'code', 'name', 'render_shape', 'is_purchase_rule_book', 'depth_layer_under',
    'serves', 'problem', 'core_functions', 'price_fetchers', 'boundary',
    'monetisation', 'line', 'evidence_chain', 'escalation_ladder', 'regulators',
    'binding_threshold', 'failure_mode', 'memory_scope', 'metrics', 'handoff_triggers',
    'consent_class', 'retention', 'data_sources_freshness', 'kill_switch', 'audit_surface'
  ];

  const approved7Defaults = [
    'cost_ceiling', 'rate_limit', 'exclusion_list', 'cross_vertical_restrictions',
    'test_suite', 'observability_target', 'effective_date'
  ];

  const seenCodes = new Set();

  for (const [code, rb] of allRuleBooks.entries()) {
    if (seenCodes.has(code)) {
      throw new Error(`Duplicate rule book code found: ${code}`);
    }
    seenCodes.add(code);

    // Assert 25 standard fields
    for (const field of standard25Fields) {
      if (!(field in rb)) {
        throw new Error(`Rule book ${code} missing standard field: ${field}`);
      }
    }

    // Assert 7 approved defaults
    for (const field of approved7Defaults) {
      if (!(field in rb)) {
        throw new Error(`Rule book ${code} missing approved default: ${field}`);
      }
    }

    // Assert 3 cohort fields
    if (!('cohort_eligible' in rb) || !('cohort_consent' in rb) || !('cohort_k_minimum' in rb)) {
      throw new Error(`Rule book ${code} missing cohort fields`);
    }
  }

  console.log(`✓ All ${allRuleBooks.size} rule books loaded with no duplicates.`);
  console.log('✓ All 25 standard fields present on every rule book.');
  console.log('✓ All 7 approved defaults present on every rule book.');

  // Check LIVE vs DECLARED_GAP fetchers count
  let liveCount = 0;
  let gapCount = 0;
  for (const rb of allRuleBooks.values()) {
    for (const f of rb.price_fetchers) {
      if (f.startsWith('LIVE:')) liveCount++;
      else gapCount++;
    }
  }
  console.log(`✓ Fetcher Status: ${liveCount} LIVE, ${gapCount} DECLARED_GAP.`);
  if (liveCount < 1) throw new Error('Expected at least 1 LIVE fetcher (Paystack sandbox)');

  // Assert pricing config
  const pricing = await getPricingConfig();
  if (pricing.FLAT_FEE_CENTS !== 15000) throw new Error('FLAT_FEE_CENTS must be 15000 (R150)');
  if (pricing.STORE_GOODS_MARKUP_PERCENT !== 0) throw new Error('STORE_GOODS_MARKUP_PERCENT must be 0');
  if (pricing.STORE_GOODS_SERVICE_FEE_PERCENT !== 5) throw new Error('STORE_GOODS_SERVICE_FEE_PERCENT must be 5%');
  if (pricing.FOOD_GROCERY_MARKUP_PERCENT !== 0) throw new Error('FOOD_GROCERY_MARKUP_PERCENT must be 0');
  if (pricing.FOOD_GROCERY_SERVICE_FEE_PERCENT !== 0) throw new Error('FOOD_GROCERY_SERVICE_FEE_PERCENT must be 0');
  if (pricing.TRANSPORT_MARGIN_PERCENT !== 20) throw new Error('TRANSPORT_MARGIN_PERCENT must be 20%');
  if (pricing.P2P_GOODS_COMMISSION_PERCENT !== 5) throw new Error('P2P_GOODS_COMMISSION_PERCENT must be 5%');
  if (pricing.P2P_TRANSPORT_MARGIN_PERCENT !== 20) throw new Error('P2P_TRANSPORT_MARGIN_PERCENT must be 20%');
  if (pricing.RECOVERY_PERCENT_CAP !== 10) throw new Error('RECOVERY_PERCENT_CAP must be 10%');
  if (pricing.STORE_COMMISSION_PERCENT_CAP !== 1.5) throw new Error('STORE_COMMISSION_PERCENT_CAP must be 1.5%');
  if (pricing.PLATFORM_COMMISSION_PERCENT_CAP !== 1.5) throw new Error('PLATFORM_COMMISSION_PERCENT_CAP must be 1.5%');
  if (pricing.SOLO_PROFESSIONAL_PLATFORM_CENTS !== 29900) throw new Error('SOLO_PROFESSIONAL_PLATFORM_CENTS must be 29900');
  if (pricing.SME_BACK_OFFICE_CENTS !== 29900) throw new Error('SME_BACK_OFFICE_CENTS must be 29900');
  if (pricing.GROUP_PRACTICE_CENTS !== 59900) throw new Error('GROUP_PRACTICE_CENTS must be 59900');
  if (pricing.JOB_MATCHING_JOB_SEEKER_FEE_CENTS !== 0) throw new Error('JOB_MATCHING_JOB_SEEKER_FEE_CENTS must be 0');
  if (pricing.PAYMENT_PROCESSING_FEE_CENTS !== 0) throw new Error('PAYMENT_PROCESSING_FEE_CENTS must be 0');

  console.log('✓ Pricing config matches declared model of record.');
  console.log('--- ALL REGRESSION CHECKS PASSED ---');
}

verifyAllRuleBooks().catch(err => {
  console.error('VERIFICATION FAILED:', err.message);
  process.exit(1);
});
