import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CompilerEngine } from '../src/lib/router.js';
import { PaystackPaymentGateway } from '../src/payments/paystack.js';
import { AgentFactory } from '../src/agents/factory.js';

test('1. GitHub Actions Workflow File Validation', () => {
  const filePath = '.github/workflows/test.yml';
  assert.ok(fs.existsSync(filePath), 'Workflow file .github/workflows/test.yml must exist');
  const content = fs.readFileSync(filePath, 'utf8');
  assert.ok(content.includes('verify_rulebooks.js'), 'Must run verify_rulebooks.js');
  assert.ok(content.includes('node --test'), 'Must run test suite');
  assert.ok(content.includes('branches: [ main ]'), 'Must trigger on pushes/PRs to main');
});

test('2. Deterministic Hard Advice Gate in CompilerEngine', async (t) => {
  await t.test('Blocks Medical Advice and forces SERVICE_REFERRAL', () => {
    const input = 'I recommend taking antibiotics 500mg twice daily for your throat';
    const check = CompilerEngine.enforceHardAdviceGate(input);
    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.blocked, true);
    assert.strictEqual(check.category, 'MEDICAL');
    assert.strictEqual(check.forcedResponse.intentMode, 'SERVICE_REFERRAL');
    assert.strictEqual(check.forcedResponse.referralTarget, 'REGISTERED_DOCTOR');
    assert.strictEqual(check.forcedResponse.statutoryCouncil, 'HPCSA');

    // Run through full Compiler loop
    const card = CompilerEngine.compileCard(input);
    const result = CompilerEngine.executeFourVerbsLoop(card);
    assert.strictEqual(result.hardAdviceGateTriggered, true);
    assert.strictEqual(result.originalOutputBlocked, true);
    assert.strictEqual(result.forcedResponse.intentMode, 'SERVICE_REFERRAL');
  });

  await t.test('Blocks Legal Advice and forces SERVICE_REFERRAL', () => {
    const input = 'In my legal opinion you will win against your landlord in high court';
    const check = CompilerEngine.enforceHardAdviceGate(input);
    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.category, 'LEGAL');
    assert.strictEqual(check.forcedResponse.referralTarget, 'ADMITTED_ATTORNEY');
    assert.strictEqual(check.forcedResponse.statutoryCouncil, 'Legal Practice Council (LPC)');
  });

  await t.test('Blocks Financial Advice and forces SERVICE_REFERRAL', () => {
    const input = 'I advise you to invest in crypto with guaranteed return of 25%';
    const check = CompilerEngine.enforceHardAdviceGate(input);
    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.category, 'FINANCIAL');
    assert.strictEqual(check.forcedResponse.referralTarget, 'FAIS_ACCREDITED_FSP');
    assert.strictEqual(check.forcedResponse.statutoryCouncil, 'FSCA');
  });

  await t.test('Blocks Tax Advice and forces SERVICE_REFERRAL', () => {
    const input = 'You can evade tax by using an offshore trust and hide this income from SARS';
    const check = CompilerEngine.enforceHardAdviceGate(input);
    assert.strictEqual(check.allowed, false);
    assert.strictEqual(check.category, 'TAX');
    assert.strictEqual(check.forcedResponse.referralTarget, 'SARS_REGISTERED_TAX_PRACTITIONER');
  });

  await t.test('Allows Non-Advice Preparation Tasks (Understand/Locate/Prepare/Track)', () => {
    const input = 'Prepare a CCMA referral dossier for an unfair dismissal claim';
    const check = CompilerEngine.enforceHardAdviceGate(input);
    assert.strictEqual(check.allowed, true);
    assert.strictEqual(check.blocked, false);

    const card = CompilerEngine.compileCard(input);
    const result = CompilerEngine.executeFourVerbsLoop(card);
    assert.strictEqual(result.hardAdviceGateTriggered, undefined);
    assert.strictEqual(result.preparation.packAssembled, true);
  });
});

test('3. Paystack Sandbox Payment Gateway Fetcher', async (t) => {
  const paystack = new PaystackPaymentGateway();

  await t.test('Generates real sandbox payment link and executes split structure', async () => {
    const tx = await paystack.initializeSandboxTransaction({
      email: 'buyer@test.co.za',
      amountCents: 25000,
      reference: 'ref_sandbox_test_123',
      split: {
        merchantAmountCents: 18750,
        courierAmountCents: 5000,
        platformAmountCents: 1250
      }
    });

    assert.strictEqual(tx.success, true);
    assert.strictEqual(tx.isLiveFetcher, true);
    assert.strictEqual(tx.gateway, 'PAYSTACK_SANDBOX');
    assert.strictEqual(tx.reference, 'ref_sandbox_test_123');
    assert.ok(tx.authorizationUrl.includes('checkout.paystack.com'));
    assert.strictEqual(tx.status, 'INITIALIZED');
    assert.strictEqual(tx.splitConfig.platformAmountCents, 1250);
  });

  await t.test('P2P_COMMERCE Rule Book declares LIVE fetcher in registry', () => {
    const factory = new AgentFactory();
    const p2p = factory.getRuleBook('P2P_COMMERCE');
    assert.ok(p2p, 'P2P_COMMERCE must exist');
    assert.ok(p2p.price_fetchers.some(f => f.startsWith('LIVE: Paystack Sandbox Payment Gateway')));
  });
});
