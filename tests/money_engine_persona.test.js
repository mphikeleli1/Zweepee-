import test from 'node:test';
import assert from 'node:assert/strict';
import { YieldPersonaEngine, PERSONAL_MONEY_FLOWS, BUSINESS_MONEY_FLOWS } from '../src/agents/moneyEngine.js';
import { AgentFactory } from '../src/agents/factory.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';

test('1. YieldPersonaEngine: The Millionaire Test Threshold Filtering', async (t) => {
  await t.test('Student / Jobseeker persona resolves to R20 threshold (surfacing micro-wins)', () => {
    const student = YieldPersonaEngine.resolveUserThreshold({ persona: 'student looking for part-time work' });
    assert.strictEqual(student.tierName, 'STUDENT_JOBSEEKER');
    assert.strictEqual(student.thresholdRands, 20);

    const jobseeker = YieldPersonaEngine.resolveUserThreshold({ persona: 'unemployed matriculant' });
    assert.strictEqual(jobseeker.tierName, 'STUDENT_JOBSEEKER');
    assert.strictEqual(jobseeker.thresholdRands, 20);
  });

  await t.test('Middle-Income persona resolves to R500 threshold (filtering out micro-tasks)', () => {
    const middle = YieldPersonaEngine.resolveUserThreshold({ persona: 'employed teacher', salaryMonthlyCents: 1800000 });
    assert.strictEqual(middle.tierName, 'MIDDLE_INCOME');
    assert.strictEqual(middle.thresholdRands, 500);
  });

  await t.test('Business / High-Net-Worth persona resolves to R5,000 threshold', () => {
    const biz = YieldPersonaEngine.resolveUserThreshold({ isBusiness: true, companyName: 'BuildCorp Pty Ltd' });
    assert.strictEqual(biz.tierName, 'BUSINESS_HNW');
    assert.strictEqual(biz.thresholdRands, 5000);

    const hnw = YieldPersonaEngine.resolveUserThreshold({ isHighNetWorth: true });
    assert.strictEqual(hnw.tierName, 'BUSINESS_HNW');
    assert.strictEqual(hnw.thresholdRands, 5000);
  });
});

test('2. 3-Tier Risk System Categorization', async (t) => {
  await t.test('Tier 1: Silent auto scanning for unclaimed money & rebates', () => {
    const tier1Flow = PERSONAL_MONEY_FLOWS.find(f => f.tier === 1);
    const cat = YieldPersonaEngine.categorizeRiskTier(tier1Flow);
    assert.strictEqual(cat.tier, 1);
    assert.strictEqual(cat.requiresApproval, false);
    assert.strictEqual(cat.mode, 'SILENT_SCAN');
  });

  await t.test('Tier 2: Batch weekly pulse grouping for small wins under R200', () => {
    const smallWin = { id: 'test_small', name: 'Receipt scan', randAmount: 60, tier: 2 };
    const cat = YieldPersonaEngine.categorizeRiskTier(smallWin);
    assert.strictEqual(cat.tier, 2);
    assert.strictEqual(cat.requiresApproval, false);
    assert.strictEqual(cat.mode, 'WEEKLY_PULSE_GROUPING');
  });

  await t.test('Tier 3: 1-Tap approval required for binding actions over R200', () => {
    const bindingWin = { id: 'test_binding', name: 'Contract hire', randAmount: 850, tier: 3 };
    const cat = YieldPersonaEngine.categorizeRiskTier(bindingWin);
    assert.strictEqual(cat.tier, 3);
    assert.strictEqual(cat.requiresApproval, true);
    assert.strictEqual(cat.mode, 'ONE_TAP_APPROVAL');
  });
});

test('3. Verification of 200 Flows (100 Personal, 100 Business)', async (t) => {
  await t.test('PERSONAL_MONEY_FLOWS has exactly 100 flows across 7 categories', () => {
    assert.strictEqual(PERSONAL_MONEY_FLOWS.length, 100);
    const categories = new Set(PERSONAL_MONEY_FLOWS.map(f => f.category));
    assert.ok(categories.has('Unclaimed & Govt'));
    assert.ok(categories.has('Gigs & Employment'));
    assert.ok(categories.has('Arbitrage & Flips'));
    assert.ok(categories.has('Hidden Savings'));
    assert.ok(categories.has('Data & Surveys'));
    assert.ok(categories.has('Spot the Rand'));
    assert.ok(categories.has('Debt & Negotiation'));
  });

  await t.test('BUSINESS_MONEY_FLOWS has exactly 100 flows across 7 categories', () => {
    assert.strictEqual(BUSINESS_MONEY_FLOWS.length, 100);
    const categories = new Set(BUSINESS_MONEY_FLOWS.map(f => f.category));
    assert.ok(categories.has('Tax & SARS'));
    assert.ok(categories.has('Tenders & Procurement'));
    assert.ok(categories.has('Billing & Audits'));
    assert.ok(categories.has('Asset Utilization'));
    assert.ok(categories.has('Sales & Growth'));
    assert.ok(categories.has('Business Arbitrage'));
    assert.ok(categories.has('Compliance & Hidden'));
  });
});

test('4. WhatsApp Session Engine: "Make me money" returns 3 to 5 curated actions with exact Rand amounts', async () => {
  const sessionEngine = new WhatsAppSessionEngine();
  const resStudent = await sessionEngine.processHeavyweightRuleBookRequest(
    '27821112233',
    'Make me money',
    { profile: { persona: 'student' } },
    { persona: 'student' }
  );

  assert.ok(resStudent.curatedActions, 'Must return curatedActions array');
  assert.ok(resStudent.curatedActions.length >= 3 && resStudent.curatedActions.length <= 5);
  for (const act of resStudent.curatedActions) {
    assert.ok(act.exactRandAmount > 0, 'Every action must declare an exact positive Rand amount');
    assert.ok(act.formattedRand.startsWith('R'), 'Formatted Rand must start with R');
    assert.ok(act.tapButtonText.includes('Claim R'), 'Must have explicit tap button');
  }

  // Verify render text contains exact Rand figures and no walls of text
  assert.ok(resStudent.finalRenderText.includes('💰 *Instant Money Engine'));
  assert.ok(resStudent.finalRenderText.includes('Claim R'));
});
