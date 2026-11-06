import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentFactory, CohortEngine, EconomyLayer, ProtocolLayer, SecurityPostureEngine } from '../src/agents/factory.js';
import { THIRTY_EIGHT_RULE_BOOKS, TEN_PROFESSIONAL_FUNCTIONS } from '../src/agents/rulebookCatalog.js';
import { SuperiorJobMatchingEngine } from '../src/employment/jobMatching.js';
import { BusinessAgent } from '../src/agents/businessAgent.js';
import { CompilerEngine } from '../src/lib/router.js';
import { SecurityLayerEngine } from '../src/sentinel/sentinel.js';

test('New Batch: 20 New Rule Books and Global Instantiability', async (t) => {
  const factory = new AgentFactory();

  const twentyRuleBooks = [
    'CLAIMS',
    'JOB_TASK_SUPPORT',
    'PROFESSIONAL_PLATFORM',
    'GROUP_PRACTICE_PLATFORM',
    'EMPLOYED_PROFESSIONAL_SUPPORT',
    'CONVENIENCE_LAYER',
    'STICKINESS_LAYER',
    'TENDERS_FUNCTION',
    'MUSIC_ENGINE',
    'VOICE_ENGINE',
    'VIDEO_ENGINE',
    'IMAGE_ENGINE',
    'RURAL_DEPTH_LAYER',
    'QR_DOOR',
    'WHATSAPP_NUMBER_FRONT_DOOR',
    'SHARE_EXTENSION',
    'CREATOR_PROTECTION',
    'EDUCATION_JOURNEY',
    'NSFAS_A_Z',
    'BOOKMYTABLE_ABSORPTION'
  ];

  await t.test('All 20 new rule books exist and populate 25 fields + 7 defaults + 3 cohort fields', () => {
    for (const code of twentyRuleBooks) {
      const rb = factory.getRuleBook(code);
      assert.ok(rb, `Rule book ${code} must be defined`);
      assert.strictEqual(rb.code, code);
      assert.ok(rb.name && rb.name.length > 0);
      assert.strictEqual(rb.cost_ceiling, 500000);
      assert.deepStrictEqual(rb.rate_limit, { per_hour: 100, per_day: 1000, per_week: 5000 });
      assert.strictEqual(rb.cross_vertical_restrictions, 'per_consent');
      assert.strictEqual(rb.test_suite, 'required');
      assert.strictEqual(rb.observability_target, 'founder_dashboard');
      // 3 Cohort Fields
      assert.strictEqual(typeof rb.cohort_eligible, 'boolean');
      assert.strictEqual(rb.cohort_consent, 'per_request');
      assert.strictEqual(typeof rb.cohort_k_minimum, 'number');
      // DECLARED_GAP verification
      assert.ok(rb.price_fetchers.some(f => f.includes('DECLARED_GAP')));
    }
  });

  await t.test('Global Instantiability: Botswana and Namibia rule books declared', () => {
    const bwa = factory.getRuleBook('BOTSWANA_RULE_BOOK');
    assert.ok(bwa, 'Botswana rule book must be registered');
    assert.strictEqual(bwa.currency, 'BWP');
    assert.ok(bwa.language_scope.includes('tn'));

    const nam = factory.getRuleBook('NAMIBIA_RULE_BOOK');
    assert.ok(nam, 'Namibia rule book must be registered');
    assert.strictEqual(nam.currency, 'NAD');
    assert.ok(nam.language_scope.includes('af'));
  });
});

test('New Batch: 15 Profession Sub-Flows (10 Functions each)', async (t) => {
  const factory = new AgentFactory();
  const professionCodes = [
    'PROFESSION_DOCTOR', 'PROFESSION_LAWYER', 'PROFESSION_ACCOUNTANT', 'PROFESSION_ENGINEER',
    'PROFESSION_ARCHITECT', 'PROFESSION_PHARMACIST', 'PROFESSION_INSURANCE_BROKER', 'PROFESSION_TAX_PRACTITIONER',
    'PROFESSION_PSYCHOLOGIST', 'PROFESSION_VETERINARIAN', 'PROFESSION_DENTIST', 'PROFESSION_PHYSIOTHERAPIST',
    'PROFESSION_QUANTITY_SURVEYOR', 'PROFESSION_LAND_SURVEYOR', 'PROFESSION_AUDITOR'
  ];

  for (const code of professionCodes) {
    const rb = factory.getRuleBook(code);
    assert.ok(rb, `Profession rule book ${code} must exist`);
    assert.ok(rb.sub_flows, `Profession ${code} must declare sub_flows`);

    for (const fn of TEN_PROFESSIONAL_FUNCTIONS) {
      assert.ok(fn in rb.sub_flows, `Profession ${code} missing sub_flow function: ${fn}`);
      assert.strictEqual(typeof rb.sub_flows[fn], 'string');
      assert.ok(rb.sub_flows[fn].length > 0);
    }
  }
});

test('New Batch: 4 Named Engines', async (t) => {
  await t.test('21. CohortEngine (k-anonymity, per-request consent, data moat only)', () => {
    const moat = [
      { ruleBookCode: 'SME', category: 'retail', pattern: 'reorder', outcomeMetric: 5 },
      { ruleBookCode: 'SME', category: 'retail', pattern: 'reorder', outcomeMetric: 8 }
    ];
    const engine = new CohortEngine(moat);

    // No consent -> halted
    const noConsent = engine.compileCohort({ ruleBookCode: 'SME', userConsent: false });
    assert.strictEqual(noConsent.compiled, false);

    // Below k minimum -> halted
    const belowK = engine.compileCohort({ ruleBookCode: 'SME', minK: 10, userConsent: true });
    assert.strictEqual(belowK.compiled, false);
    assert.strictEqual(belowK.kAnonymous, false);

    // Above k minimum -> synthesized
    const readyMoat = Array.from({ length: 55 }, (_, i) => ({
      ruleBookCode: 'SME',
      category: 'retail',
      pattern: `pattern_${i}`,
      outcomeMetric: i
    }));
    const readyEngine = new CohortEngine(readyMoat);
    const success = readyEngine.compileCohort({ ruleBookCode: 'SME', minK: 50, userConsent: true });
    assert.strictEqual(success.compiled, true);
    assert.strictEqual(success.kAnonymous, true);
    assert.strictEqual(success.count, 55);
  });

  await t.test('22. EconomyLayer (township/sector infrastructure, Data Moat only)', () => {
    const moat = [{ sectorCode: 'TOWNSHIP_SPAZA', event: 'bulk_order' }];
    const economy = new EconomyLayer(moat);

    const noConsent = economy.synthesizeSectorInfrastructure({ sectorCode: 'TOWNSHIP_SPAZA', userConsent: false });
    assert.strictEqual(noConsent.active, false);

    const active = economy.synthesizeSectorInfrastructure({ sectorCode: 'TOWNSHIP_SPAZA', userConsent: true });
    assert.strictEqual(active.active, true);
    assert.strictEqual(active.sectorCode, 'TOWNSHIP_SPAZA');
  });

  await t.test('23. ProtocolLayer (open standard card/rulebook/frame)', () => {
    const spec = ProtocolLayer.getProtocolSpecification();
    assert.strictEqual(spec.protocol, 'mrAI-Agent-Protocol');
    assert.strictEqual(spec.containsUserData, false);
    assert.ok(spec.schemas.card.includes('COMPLAINT'));
  });

  await t.test('24. SecurityPostureEngine', () => {
    const arch = SecurityPostureEngine.getSecurityArchitecture();
    assert.ok(arch.infrastructure.includes('Cloudflare edge Workers'));
    assert.ok(arch.boundaries.includes('No advice ever'));
    assert.ok(arch.statement.includes("mrAI runs on Cloudflare's edge"));
  });
});

test('New Batch: 3+3+2+3 Absorbed Additions', async (t) => {
  await t.test('Vurgo additions in SuperiorJobMatchingEngine', () => {
    const engine = new SuperiorJobMatchingEngine();

    // 1. pay_on_placement fee mode: R700 per successful hire, R0 on failure
    const failure = engine.calculatePayOnPlacementFee({ isSuccessfulHire: false });
    assert.strictEqual(failure.feeCents, 0);
    const success = engine.calculatePayOnPlacementFee({ isSuccessfulHire: true });
    assert.strictEqual(success.feeCents, 70000);

    // 2. Verified worker availability filter
    const workers = [{ id: 'w1', availability: 'today' }, { id: 'w2', availability: 'longer_term' }];
    const todayOnly = engine.filterVerifiedWorkerAvailability(workers, 'today');
    assert.strictEqual(todayOnly.length, 1);
    assert.strictEqual(todayOnly[0].id, 'w1');

    // 3. WorkScore
    const score = engine.calculateWorkScore({ completedWorkCount: 10, employerRatingAverage: 4.8, verifiedReferencesCount: 2 });
    assert.strictEqual(score.tier, 'TOP_TIER');
    assert.ok(score.workScore >= 90);
  });

  await t.test('Native additions in BusinessAgent', () => {
    const agent = new BusinessAgent({ ownerUserId: 'u1', name: 'Store' });

    // 1. URL onboarding
    const seed = agent.seedPassportFromWebsiteURL('https://store.co.za', { name: 'Store Online' });
    assert.strictEqual(seed.seeded, true);
    assert.strictEqual(agent.name, 'Store Online');

    // 2. Approval or autopilot toggle
    const toggle = agent.setExecutionMode('AUTOPILOT');
    assert.strictEqual(toggle.executionMode, 'AUTOPILOT');
    assert.strictEqual(toggle.defaultSafe, false);

    // 3. Day-before Pulse line
    const pulse = agent.generateDayBeforePulseLine('Post weekly menu');
    assert.ok(pulse.pulseLine.includes('Action scheduled for tomorrow'));
    assert.strictEqual(pulse.canCancelBeforePublish, true);
  });

  await t.test('Zenzap additions in CompilerEngine', () => {
    // 1. Per-conversation isolation
    const isolated = CompilerEngine.compileIsolatedConversationCard('conv_999', 'Parcel missing');
    assert.strictEqual(isolated.conversationId, 'conv_999');
    assert.strictEqual(isolated.isolated, true);

    // 2. Multi-agent handoff (Compound Agent pattern)
    const handoff = CompilerEngine.executeMultiAgentCompoundHandoff({
      threadId: 'th_01',
      fromAgentType: 'SALES',
      toAgentType: 'FINANCE',
      sharedEvidence: ['quote_receipt_123']
    });
    assert.strictEqual(handoff.fromAgentType, 'SALES');
    assert.strictEqual(handoff.toAgentType, 'FINANCE');
    assert.strictEqual(handoff.evidencePreserved, true);
  });

  await t.test('Infisical additions in SecurityLayerEngine', () => {
    const sentinel = new SecurityLayerEngine();

    // 1. Session token model
    const token = sentinel.issueSessionToken('agent_44');
    assert.strictEqual(token.tokenType, 'EPHEMERAL_SESSION_TOKEN');
    assert.strictEqual(token.holdsRawCredentials, false);

    // 2. Access bundle
    const bundle = sentinel.defineAccessBundle('ESCROW_OPS', ['paystack_escrow', 'stitch_payshap']);
    assert.strictEqual(bundle.bundleName, 'ESCROW_OPS');
    assert.strictEqual(bundle.enforced, true);

    // 3. Proxy log
    const log = sentinel.recordProxyLog('agent_44', 'https://api.stitch.money');
    assert.strictEqual(log.loggedToAuditLedger, true);
    assert.ok(sentinel.provenanceLogs.some(l => l.proxyLogId === log.proxyLogId));
  });
});
