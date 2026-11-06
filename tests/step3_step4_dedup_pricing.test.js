import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentFactory } from '../src/agents/factory.js';
import { CANONICAL_LEGAL_SERVICE, CANONICAL_TAX_ENGINE } from '../src/agents/rulebookCatalog.js';
import { getPricingConfig, DEFAULT_PRICING_CONFIG } from '../src/lib/pricing.js';
import fs from 'node:fs';

test('Step 3: De-duplicate and merge canonical declarations for LEGAL_SERVICE and TAX_ENGINE', async (t) => {
  const factory = new AgentFactory();

  await t.test('LEGAL_SERVICE resolves to single canonical declaration with merged properties', () => {
    const rb = factory.getRuleBook('LEGAL_SERVICE');
    assert.ok(rb, 'LEGAL_SERVICE must be retrievable');
    assert.strictEqual(rb.code, 'LEGAL_SERVICE');
    assert.strictEqual(rb.name, 'Legal Rule Book');
    assert.strictEqual(rb.render_shape, 'ACTION_PACK');
    assert.deepStrictEqual(rb, CANONICAL_LEGAL_SERVICE);
    assert.ok(rb.regulators.includes('Legal Practice Council (LPC)'));
    assert.ok(rb.regulators.includes('Department of Justice'));
    assert.ok(rb.regulators.includes('CCMA'));
    assert.ok(rb.core_functions.includes('ccma_dispute_prep'));
    assert.ok(rb.core_functions.includes('police_clearance_dossier_assembly'));
  });

  await t.test('TAX_ENGINE resolves to single canonical declaration with merged properties', () => {
    const rb = factory.getRuleBook('TAX_ENGINE');
    assert.ok(rb, 'TAX_ENGINE must be retrievable');
    assert.strictEqual(rb.code, 'TAX_ENGINE');
    assert.strictEqual(rb.name, 'Tax Rule Book');
    assert.strictEqual(rb.render_shape, 'ACTION_PACK');
    assert.deepStrictEqual(rb, CANONICAL_TAX_ENGINE);
    assert.ok(rb.regulators.includes('SARS'));
    assert.ok(rb.regulators.includes('Office of the Tax Ombud'));
    assert.ok(rb.core_functions.includes('sars_notice_of_objection_dossier'));
    assert.ok(rb.core_functions.includes('vat_reconciliation_prep'));
  });
});

test('Step 4: Pricing Seeds in schema.sql & Master Pricing Model', async (t) => {
  const sql = fs.readFileSync('schema.sql', 'utf8');

  await t.test('schema.sql pricing_config seed contains all declared parameters', () => {
    assert.match(sql, /\('FLAT_FEE_CENTS', '15000'/);
    assert.match(sql, /\('STORE_GOODS_MARKUP_PERCENT', '0'/);
    assert.match(sql, /\('STORE_GOODS_SERVICE_FEE_PERCENT', '5'/);
    assert.match(sql, /\('FOOD_GROCERY_MARKUP_PERCENT', '0'/);
    assert.match(sql, /\('FOOD_GROCERY_SERVICE_FEE_PERCENT', '0'/);
    assert.match(sql, /\('TRANSPORT_MARGIN_PERCENT', '20'/);
    assert.match(sql, /\('P2P_GOODS_COMMISSION_PERCENT', '5'/);
    assert.match(sql, /\('P2P_TRANSPORT_MARGIN_PERCENT', '20'/);
    assert.match(sql, /\('RECOVERY_PERCENT_CAP', '10'/);
    assert.match(sql, /\('STORE_COMMISSION_PERCENT_CAP', '1.5'/);
    assert.match(sql, /\('PLATFORM_COMMISSION_PERCENT_CAP', '1.5'/);
    assert.match(sql, /\('SOLO_PROFESSIONAL_PLATFORM_CENTS', '29900'/);
    assert.match(sql, /\('SME_BACK_OFFICE_CENTS', '29900'/);
    assert.match(sql, /\('GROUP_PRACTICE_CENTS', '59900'/);
    assert.match(sql, /\('JOB_MATCHING_JOB_SEEKER_FEE_CENTS', '0'/);
    assert.match(sql, /\('PAYMENT_PROCESSING_FEE_CENTS', '0'/);
  });

  await t.test('DEFAULT_PRICING_CONFIG and getPricingConfig match declared values', async () => {
    const config = await getPricingConfig();
    assert.strictEqual(config.FLAT_FEE_CENTS, 15000);
    assert.strictEqual(config.STORE_GOODS_MARKUP_PERCENT, 0);
    assert.strictEqual(config.STORE_GOODS_SERVICE_FEE_PERCENT, 5);
    assert.strictEqual(config.FOOD_GROCERY_MARKUP_PERCENT, 0);
    assert.strictEqual(config.FOOD_GROCERY_SERVICE_FEE_PERCENT, 0);
    assert.strictEqual(config.TRANSPORT_MARGIN_PERCENT, 20);
    assert.strictEqual(config.P2P_GOODS_COMMISSION_PERCENT, 5);
    assert.strictEqual(config.P2P_TRANSPORT_MARGIN_PERCENT, 20);
    assert.strictEqual(config.RECOVERY_PERCENT_CAP, 10);
    assert.strictEqual(config.STORE_COMMISSION_PERCENT_CAP, 1.5);
    assert.strictEqual(config.PLATFORM_COMMISSION_PERCENT_CAP, 1.5);
    assert.strictEqual(config.SOLO_PROFESSIONAL_PLATFORM_CENTS, 29900);
    assert.strictEqual(config.SME_BACK_OFFICE_CENTS, 29900);
    assert.strictEqual(config.GROUP_PRACTICE_CENTS, 59900);
    assert.strictEqual(config.JOB_MATCHING_JOB_SEEKER_FEE_CENTS, 0);
    assert.strictEqual(config.PAYMENT_PROCESSING_FEE_CENTS, 0);
  });
});
