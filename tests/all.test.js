import { buildCv } from '../src/employment/cvBuilder.js';
import { interpretMessage, buildMessages, normalizeInterpretation, buildOrchestrationTasks } from '../src/intentLayer.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { randsToCents, centsToRandsFormatted, addCents } from '../src/lib/money.js';
import { calculatePricing, DEFAULT_PRICING_CONFIG } from '../src/lib/pricing.js';
import { DoubleEntryLedger } from '../src/lib/ledger.js';
import { TransactionStateMachine, TRANSACTION_STATES } from '../src/lib/stateMachine.js';
import { IdempotencyManager } from '../src/lib/idempotency.js';
import { classifyIntent, INTENT_MODES } from '../src/lib/router.js';
import { TransportAggregator, classifyLoadVehicle } from '../src/transport/aggregator.js';
import { MultiStopRouteOptimizer } from '../src/transport/multistop.js';
import { PersonalAgent } from '../src/agents/personalAgent.js';
import { AgentFactory } from '../src/agents/factory.js';
import { ScamPreventionEngine } from '../src/trust/scamPrevention.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { PaystackPaymentGateway } from '../src/payments/paystack.js';
import { PayFastPaymentGateway } from '../src/payments/payfast.js';
import { PayShapPaymentGateway } from '../src/payments/payshap.js';
import { DuffelFlightEngine } from '../src/commerce/duffelFlight.js';
import { AeronologyAdapter } from '../src/commerce/aeronologyAdapter.js';
import { CheckinAdapter } from '../src/commerce/checkinAdapter.js';
import { FlightIssuer } from '../src/commerce/flightIssue.js';
import { CheckinWorker } from '../src/commerce/checkinWorker.js';

function setClassifiedAnswer(engine, text, journeyType = '') {
  const result = {
    ok: true,
    interpretation: {
      language: 'en', tasks: [],
      active_journey_response: { is_answer: true, is_help_request: false, evidence: text, answer_value: text, journey_type: journeyType },
      clarifying_question: null
    }
  };
  engine._lastAiInterpretation = { text, result };
  engine.aiInterpreter = async () => result;
}

function setClassifiedIntent(engine, intent, text, entities = {}) {
  const result = {
    ok: true,
    interpretation: {
      language: 'en',
      tasks: [{ intent, summary: intent, evidence: text, entities, missing: [], confidence: 0.98 }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '', journey_type: '' },
      clarifying_question: null
    }
  };
  engine._lastAiInterpretation = { text, result };
  engine.aiInterpreter = async () => result;
}

import { FlightChangeHandler } from '../src/commerce/changeHandler.js';
import { FlightDisruptionMonitor } from '../src/commerce/disruptionMonitor.js';
import { TripManagementEngine } from '../src/commerce/tripManagement.js';
import { SentinelSelfHealingMonitor } from '../src/sentinel/sentinel.js';
import { ExternalAgentInteropAdapter } from '../src/network/interop.js';
import { AgentMatchingEngine } from '../src/network/matching.js';
import { NetworkDiscovery } from '../src/network/discovery.js';
import { CatalogExtractor } from '../src/agents/catalogExtractor.js';
import { UserOnboardingEngine } from '../src/whatsapp/onboarding.js';
import { CommerceAggregator } from '../src/commerce/aggregator.js';
import { DisputeResolutionEngine } from '../src/trust/disputes.js';
import { OneCartAggregatorAdapter } from '../src/commerce/adapters/onecart.js';
import { AntiAbuseGuardEngine } from '../src/trust/antiAbuse.js';
import { P2PCommerceEngine } from '../src/trust/p2pFeatures.js';
import { AICostCurtailmentEngine } from '../src/lib/aiOptimizer.js';
import { A2ACommerceEngine } from '../src/trust/a2aCommerce.js';
import { MCPServerAdapter } from '../src/network/mcpServer.js';
import { SAApiStackManager } from '../src/commerce/saApiStack.js';
import { detectLanguage, translate, SUPPORTED_LANGUAGES } from '../src/lib/i18n.js';
import { EmploymentReadinessEngine } from '../src/employment/readinessPack.js';
import { SAJobAggregator } from '../src/employment/jobAggregator.js';
import { JobSeekerOnboardingEngine } from '../src/employment/jobOnboarding.js';
import { RecruitmentContractEngine } from '../src/employment/msaContract.js';

test('1. Pricing Threshold Boundaries (R99.99, R100, R100.01)', () => {
  const rawTransport = 5000;

  const price9999 = calculatePricing({
    intentMode: 'BUY_PLUS_DELIVER',
    goodsSubtotalCents: 9999,
    rawTransportQuoteCents: rawTransport,
    config: DEFAULT_PRICING_CONFIG
  });
  assert.equal(price9999.goodsMarkupCents, 0, 'Store goods markup must be 0%');
  assert.equal(price9999.transportMarginCents, 500, 'R99.99 cart must use 10% transport margin');

  const price10000 = calculatePricing({
    intentMode: 'BUY_PLUS_DELIVER',
    goodsSubtotalCents: 10000,
    rawTransportQuoteCents: rawTransport,
    config: DEFAULT_PRICING_CONFIG
  });
  assert.equal(price10000.goodsMarkupCents, 0, 'Store goods markup must be 0%');
  assert.equal(price10000.transportMarginCents, 1000, 'R100.00 cart must exclusively use 20% transport margin');

  const price10001 = calculatePricing({
    intentMode: 'BUY_PLUS_DELIVER',
    goodsSubtotalCents: 10001,
    rawTransportQuoteCents: rawTransport,
    config: DEFAULT_PRICING_CONFIG
  });
  assert.equal(price10001.transportMarginCents, 1000, 'R100.01 cart must use 20% transport margin');

  const p2pPrice = calculatePricing({
    intentMode: 'P2P_SALE',
    goodsSubtotalCents: 20000,
    rawTransportQuoteCents: 10000,
    config: DEFAULT_PRICING_CONFIG
  });
  assert.equal(p2pPrice.p2pCommissionCents, 1000, 'P2P goods commission must be 5% of R200 = R10 (1000 cents)');
  assert.equal(p2pPrice.transportMarginCents, 2000, 'P2P transport margin must be 20% of R100 = R20 (2000 cents)');
});

test('2. Double-Entry Ledger Balancing & Minor Units Formatting', async () => {
  const ledger = new DoubleEntryLedger();

  assert.equal(randsToCents('R 1,250.50'), 125050);
  assert.equal(randsToCents('12abc'), 0, 'Reject trailing non-numeric characters');
  assert.equal(randsToCents('1e6'), 0, 'Reject exponent notation');
  assert.equal(randsToCents('R12.34'), 1234);
  assert.equal(randsToCents('R12.345'), 0, 'Reject more than two decimal places');
  assert.equal(centsToRandsFormatted(125050), 'R1,250.50');

  const result = await ledger.recordTransaction({
    transactionId: 'tx_123',
    idempotencyKey: 'idem_ledger_1',
    entries: [
      { account: 'ASSETS:CUSTOMER_PAYMENT', type: 'DEBIT', amountCents: 15000 },
      { account: 'LIABILITIES:MERCHANT_PAYABLE', type: 'CREDIT', amountCents: 10000 },
      { account: 'LIABILITIES:COURIER_PAYABLE', type: 'CREDIT', amountCents: 4000 },
      { account: 'REVENUE:MYAI_MARGIN', type: 'CREDIT', amountCents: 1000 }
    ]
  });

  assert.equal(result.success, true);
  assert.equal(result.totalAmountCents, 15000);

  await assert.rejects(async () => {
    await ledger.recordTransaction({
      transactionId: 'tx_124',
      idempotencyKey: 'idem_ledger_2',
      entries: [
        { account: 'ASSETS:CUSTOMER_PAYMENT', type: 'DEBIT', amountCents: 15000 },
        { account: 'LIABILITIES:MERCHANT_PAYABLE', type: 'CREDIT', amountCents: 10000 }
      ]
    });
  }, /Ledger imbalance/);
});

test('3. State Machine Invalid Transitions & Approval Gate Enforcement', () => {
  const smP2P = new TransactionStateMachine({
    id: 'tx_p2p_1',
    intentMode: 'A2A_SELL',
    state: TRANSACTION_STATES.INTENT
  });

  smP2P.transitionTo(TRANSACTION_STATES.MATCHED);
  smP2P.transitionTo(TRANSACTION_STATES.QUOTED);
  smP2P.transitionTo(TRANSACTION_STATES.PENDING_APPROVAL);

  assert.throws(() => {
    smP2P.transitionTo(TRANSACTION_STATES.AUTHORISED);
  }, /Approval Gate Block/);

  smP2P.registerBuyerApproval();
  assert.throws(() => {
    smP2P.transitionTo(TRANSACTION_STATES.AUTHORISED);
  }, /Approval Gate Block/);

  smP2P.registerSellerApproval();
  const transitionResult = smP2P.transitionTo(TRANSACTION_STATES.AUTHORISED);
  assert.equal(transitionResult.newState, TRANSACTION_STATES.AUTHORISED);

  assert.throws(() => {
    smP2P.transitionTo(TRANSACTION_STATES.COMPLETED);
  }, /Invalid state transition/);
});

test('4. Idempotency Key Replay Protection', async () => {
  const idempotency = new IdempotencyManager();

  const firstCheck = await idempotency.checkAndLock('key_abc_123');
  assert.equal(firstCheck.isDuplicate, false);

  const secondCheck = await idempotency.checkAndLock('key_abc_123');
  assert.equal(secondCheck.isDuplicate, true);

  await idempotency.complete('key_abc_123', { success: true });
  const thirdCheck = await idempotency.checkAndLock('key_abc_123');
  assert.equal(thirdCheck.isDuplicate, true);
  assert.equal(thirdCheck.record.status, 'COMPLETED');
});

test('5. Legacy router does not discover natural-language intent', () => {
  assert.equal(classifyIntent('I want to sell my used laptop'), null);
  assert.equal(classifyIntent('Get KFC'), null);
  assert.equal(classifyIntent('Find me a drone specialist pilot job'), null);
  assert.equal(classifyIntent('unrelated wording', { explicitIntent: INTENT_MODES.A2A_SELL }), INTENT_MODES.A2A_SELL);
});

test('6. Transport Vehicle Selection & Capabilities', async () => {
  const bikeVehicle = classifyLoadVehicle({ items: [{ category: 'Food' }], totalWeightKg: 2 });
  assert.equal(bikeVehicle, 'BIKE');

  const furnitureVehicle = classifyLoadVehicle({ items: [{ category: 'Furniture' }], totalWeightKg: 50 });
  assert.equal(furnitureVehicle, 'BAKKIE_1TON');

  const heavyVehicle = classifyLoadVehicle({ items: [], totalWeightKg: 5000 });
  assert.equal(heavyVehicle, 'TRUCK_8TON');

  const transportAggregator = new TransportAggregator();
  const quotes = await transportAggregator.getQuotes({
    distanceKm: 10,
    items: [{ category: 'Furniture' }],
    totalWeightKg: 50
  });

  assert.equal(quotes.requiredVehicleClass, 'BAKKIE_1TON');
  assert.equal(quotes.cheapestQuote, null);
  assert.deepEqual(quotes.allQuotes, []);
  assert.equal(quotes.errorCode, 'COURIER_QUOTES_NOT_CONFIGURED');
});

test('7. Multi-Stop Route Optimization', () => {
  const optimizer = new MultiStopRouteOptimizer();
  const stops = [
    { id: 'kfc', lat: -26.20, lng: 28.04, type: 'PICKUP', name: 'KFC' },
    { id: 'pnp', lat: -26.21, lng: 28.05, type: 'PICKUP', name: 'Pick n Pay' },
    { id: 'customer', lat: -26.22, lng: 28.06, type: 'DROPOFF', name: 'Customer' }
  ];

  const result = optimizer.optimiseRoute(stops);
  assert.equal(result.stops.length, 3);
  assert.equal(result.stops[2].type, 'DROPOFF', 'Customer dropoff must be last stop');
  assert.ok(result.totalDistanceKm > 0);
});

test('8. Agent Factory Draft Cleanup & Validation', async () => {
  const factory = new AgentFactory();

  const draft = factory.createDraft('usr_john', 'John Resto', 'Restaurant');
  assert.equal(draft.status, 'DRAFT');

  const validation = factory.validateConfig(draft);
  assert.equal(validation.valid, false);

  factory.collectData(draft.id, { catalog: [{ name: 'Burger', priceCents: 5000 }] });
  const activeAgent = factory.activate(draft.id);
  assert.equal(activeAgent.status, 'ACTIVE');

  const oldDraft = factory.createDraft('usr_mary', 'Old Store', 'General');
  factory.drafts.get(oldDraft.id).updatedAt = Date.now() - (49 * 60 * 60 * 1000);

  const cleanupResult = await factory.cleanupExpiredDrafts();
  assert.equal(cleanupResult.cleanedCount, 1);
});

test('9. Scam Prevention, IMEI Luhn Check & Contact Masking', () => {
  const scamEngine = new ScamPreventionEngine();

  const unmaskedText = 'Call 0821234567 or pay to account 12345678901 or wa.me/27820000000';
  const maskedText = scamEngine.maskOffPlatformContacts(unmaskedText);

  assert.ok(!maskedText.includes('0821234567'));
  assert.ok(!maskedText.includes('12345678901'));
  assert.ok(maskedText.includes('[CONTACT MASKED BY MYAI]'));
  assert.ok(maskedText.includes('[ACCOUNT MASKED BY MYAI]'));

  assert.equal(scamEngine.isValidIMEI('352099001761481'), true);
  assert.equal(scamEngine.isValidIMEI('123456789012345'), false);
});

test('10. Stateful WhatsApp Session Engine & Payment Webhooks', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  setClassifiedIntent(sessionEngine, 'SMALL_TALK_GREETING', 'hello');
  const onboardingScreen = await sessionEngine.handleIncomingMessage('27820000000', 'hello');
  assert.match(onboardingScreen.text, /mrAI/i);
  assert.ok(onboardingScreen.text.includes('what should I call you'));
  assert.doesNotMatch(onboardingScreen.text, /KFC|Woolies|Pick n Pay|24\/7 personal helper/i);

  const locationScreen = await sessionEngine.handleIncomingMessage('27820000000', 'John Doe');
  assert.ok(locationScreen.text.includes('What suburb and city'));

  const activeScreen = await sessionEngine.handleIncomingMessage('27820000000', 'Sandton, Johannesburg');
  assert.ok(activeScreen.text.includes("You're all set"));

  const savedProfile = await sessionEngine.onboardingEngine.getUserProfile('27820000000');
  assert.equal(savedProfile.name, 'John Doe');
  assert.equal(savedProfile.address, 'Sandton, Johannesburg');

  const paystack = new PaystackPaymentGateway('sk_test_mock_paystack_key');
  const paystackValid = await paystack.verifyWebhookSignature('{"event":"charge.success"}', 'mock_sig');
  assert.equal(paystackValid, false);

  const payfast = new PayFastPaymentGateway('10000100');
  assert.equal(payfast.verifyWebhookSignature({ merchant_id: '10000100' }), false);
});

test('11. Sentinel Self-Healing & Jargon-Free Owner Notification', async () => {
  const sentinel = new SentinelSelfHealingMonitor();
  const report = await sentinel.runHealthCheckAndSelfHeal();

  assert.equal(report.status, 'HEALTHY');
  assert.ok(report.ownerAlertMessage.includes('Everything is running smoothly!'));
  assert.ok(!report.ownerAlertMessage.includes('database'));
  assert.ok(!report.ownerAlertMessage.includes('SQL'));
  assert.ok(!report.ownerAlertMessage.includes('HTTP'));
});

test('12. External Agent Interoperability & Catalog Ingestion Extractor', async () => {
  const discovery = new NetworkDiscovery();
  const matching = new AgentMatchingEngine(discovery);
  const interop = new ExternalAgentInteropAdapter(matching);

  const request = {
    protocol: 'GOOGLE_A2A_V1',
    senderAgentId: 'ext_agent_google_123',
    action: 'DISCOVER_OR_MATCH',
    query: 'Streetwise Two'
  };

  const response = await interop.handleExternalAgentQuery(request);
  assert.equal(response.status, 'SUCCESS');
  assert.equal(response.protocol, 'GOOGLE_A2A_V1');

  const extractor = new CatalogExtractor();
  const rawText = 'Pizza Margherita - R120.00\nBurger Meal - R85.50';
  const catalog = extractor.parseTextToCatalog(rawText);

  assert.equal(catalog.length, 2);
  assert.equal(catalog[0].name, 'Pizza Margherita');
  assert.equal(catalog[0].priceCents, 12000);
  assert.equal(catalog[1].priceCents, 8550);
});

test('13. New User Onboarding Engine', async () => {
  const onboarding = new UserOnboardingEngine();
  const res1 = await onboarding.handleOnboarding('27811111111', 'hi', 'ONBOARDING_START');
  assert.equal(res1.nextStep, 'ONBOARDING_AWAITING_NAME');
  assert.ok(res1.screen.text.includes('Welcome. Your personal AI assistant on WhatsApp.'));

  const res2 = await onboarding.handleOnboarding('27811111111', 'Sipho', 'ONBOARDING_AWAITING_NAME');
  assert.equal(res2.nextStep, 'ONBOARDING_AWAITING_LOCATION');
  assert.equal(res2.draftProfile.name, 'Sipho');

  const res3 = await onboarding.handleOnboarding('27811111111', 'Rosebank, Johannesburg', 'ONBOARDING_AWAITING_LOCATION');
  assert.equal(res3.nextStep, 'ONBOARDING_COMPLETED');
  assert.equal(res3.completedProfile.address, 'Rosebank, Johannesburg');
  assert.ok(res3.screen.text.includes('mrAI personal assistant'));

  const res4 = await onboarding.handleOnboarding('27811111111', 'skip_prefs', 'ONBOARDING_OPTIONAL_PREFS');
  assert.equal(res4.nextStep, 'ONBOARDING_COMPLETED');
});

test('14. GPS Location Pin Capturing & Universal Click & Collect Stores', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  const gpsPinScreen = await sessionEngine.handleIncomingMessage(
    '27822222222',
    '',
    null,
    { latitude: -26.1076, longitude: 28.0567, address: 'Sandton City, Johannesburg' }
  );

  assert.equal(gpsPinScreen.type, 'LOCATION_PIN_SCREEN');
  assert.ok(gpsPinScreen.text.includes('-26.1076'));

  const commerce = new CommerceAggregator();
  const makroItems = await commerce.searchCatalog('makro');
  assert.deepEqual(makroItems, [], 'no fabricated Makro offers before a live feed is connected');

  const dischemItems = await commerce.searchCatalog('dischem');
  assert.deepEqual(dischemItems, [], 'no fabricated Dis-Chem offers before a live feed is connected');

  const specsaversItems = await commerce.searchCatalog('specsavers');
  assert.deepEqual(specsaversItems, [], 'no fabricated Specsavers offers before a live feed is connected');

  const vetItems = await commerce.searchCatalog('vet');
  assert.deepEqual(vetItems, [], 'no fabricated vet offers before a live feed is connected');
});

test('15. Dispute Resolution Engine & OneCart Aggregator', async () => {
  const disputeEngine = new DisputeResolutionEngine();
  const dispute = await disputeEngine.fileDispute({
    orderId: 'ord_test_99',
    customerPhone: '27820000000',
    issueType: 'PARCEL_NOT_DELIVERED',
    comments: 'Parcel not delivered'
  });

  assert.equal(dispute.status, 'UNDER_INVESTIGATION');
  assert.equal(dispute.payoutStatus, 'PAUSED');

  const resolution = await disputeEngine.resolveDispute(dispute.disputeId, 'FREE_REMAKE');
  assert.equal(resolution.success, true);
  assert.ok(resolution.customerMessage.includes('brand new replacement order'));

  const onecart = new OneCartAggregatorAdapter();
  const items = await onecart.fetchCatalog('woolworths');
  assert.deepEqual(items, [], 'no OneCart sample prices before the real API is connected');
});

test('16. Fleet Fault Rider Theft Claim', async () => {
  const disputeEngine = new DisputeResolutionEngine();
  const result = await disputeEngine.claimFleetRiderTheft({
    orderId: 'ord_kfc_441',
    courierProvider: 'Pingo',
    riderId: 'rider_pingo_99'
  });

  assert.equal(result.success, true);
  assert.equal(result.fleetClaimRecord.faultType, 'FLEET_FAULT');
  assert.equal(result.fleetClaimRecord.storePayoutCharged, false, 'Store must NOT be charged');
  assert.ok(result.customerMessage.includes('zero extra cost'));
  assert.ok(result.ownerNotice.includes('Rider rider_pingo_99 on Pingo stole order'));
});

test('17. Anti-Abuse, Profanity & Anti-Gaming Rate Limiting', async () => {
  const antiAbuse = new AntiAbuseGuardEngine();

  const profanityCheck = await antiAbuse.screenInboundMessage('usr_troll_1', 'You are a poes');
  assert.equal(profanityCheck.isBlocked, true);
  assert.ok(profanityCheck.message.includes('keep our conversation friendly'));

  for (let i = 0; i < 10; i++) {
    await antiAbuse.screenInboundMessage('usr_spam_1', 'hello');
  }

  const rateCheck = await antiAbuse.screenInboundMessage('usr_spam_1', 'hello 11th time');
  assert.equal(rateCheck.isBlocked, true);
  assert.ok(rateCheck.message.includes('break'));
});

test('18. P2P Strategic Features (Trust Score & 24h Inspection Escrow)', () => {
  const p2pEngine = new P2PCommerceEngine();

  const escrowHold = p2pEngine.createP2PEscrowHold({
    transactionId: 'tx_p2p_99',
    buyerId: 'buyer_1',
    sellerId: 'seller_1',
    amountCents: 350000
  });

  assert.equal(escrowHold.status, 'ESCROW_HELD');
  assert.equal(escrowHold.inspectionWindowHours, 24);
  assert.equal('escrowPin' in escrowHold, false, 'Courier-only fulfilment must not create a face-to-face release PIN');

  const retiredPinResult = p2pEngine.verifySelfCollectEscrowPin('tx_p2p_99', 'seller_1', '123456');
  assert.equal(retiredPinResult.success, false);
  assert.equal(retiredPinResult.status, 'SELF_COLLECTION_RETIRED');
  assert.equal(escrowHold.status, 'ESCROW_HELD');

  for (let i = 0; i < 5; i++) {
    p2pEngine.recordCompletedDeal('seller_trusted_1');
  }

  const profile = p2pEngine.getSellerTrustProfile('seller_trusted_1');
  assert.equal(profile.isVerifiedSeller, true);
  assert.ok(profile.badgeText.includes('VERIFIED TRUSTED SELLER'));
});

test('19. Apple-Level 1-Tap Instant Checkout', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  setClassifiedIntent(sessionEngine, 'SMALL_TALK_GREETING', 'hi');
  await sessionEngine.handleIncomingMessage('27844444444', 'hi');
  setClassifiedAnswer(sessionEngine, 'Sandton', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27844444444', 'Sandton');
  setClassifiedAnswer(sessionEngine, 'Kagiso', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27844444444', 'Kagiso');

  setClassifiedIntent(sessionEngine, 'FOOD_GROCERY_ORDER', 'Get me KFC Streetwise 2', { store: 'KFC', item: 'Streetwise 2' });
  const screen = await sessionEngine.handleIncomingMessage('27844444444', 'Get me KFC Streetwise 2');
  assert.match(screen.text, /live restaurant pricing and courier booking are not connected yet|haven't yet matched that request to a verified mrAI service/i);
  assert.doesNotMatch(screen.text, /CONFIRMED|DISPATCHED|Pay R/i);
});

test('20. Dynamic Location Switcher (Work vs Home Address)', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  setClassifiedIntent(sessionEngine, 'SMALL_TALK_GREETING', 'hi');
  await sessionEngine.handleIncomingMessage('27855555555', 'hi');
  setClassifiedAnswer(sessionEngine, 'Home: Sandton', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27855555555', 'Home: Sandton');
  setClassifiedAnswer(sessionEngine, 'Lindiwe', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27855555555', 'Lindiwe');

  setClassifiedIntent(sessionEngine, 'FOOD_GROCERY_ORDER', 'Get me KFC Streetwise 2', { store: 'KFC', item: 'Streetwise 2' });
  const screen1 = await sessionEngine.handleIncomingMessage('27855555555', 'Get me KFC Streetwise 2');
  assert.match(screen1.text, /live restaurant pricing and courier booking are not connected yet|haven't yet matched that request to a verified mrAI service/i);

  const promptScreen = await sessionEngine.handleIncomingMessage('27855555555', '', 'change_location');
  assert.equal(promptScreen.type, 'LOCATION_PROMPT_SCREEN');

  setClassifiedAnswer(sessionEngine, 'Work: Rosebank Office Park', 'location-selection');
  const screen2 = await sessionEngine.handleIncomingMessage('27855555555', 'Work: Rosebank Office Park');
  assert.match(screen2.text, /cannot verify|live courier quote|nothing has been ordered/i);
  assert.doesNotMatch(screen2.text, /ORDER CONFIRMED|PAYMENT CONFIRMED|DISPATCHED/i);
});

test('21. AI Cost Curtailment Engine (Fast-Path Bypass & KV Semantic Caching)', async () => {
  const aiOptimizer = new AICostCurtailmentEngine();

  assert.equal(aiOptimizer.isFastPathBypass('kfc', null, null), true);
  assert.equal(aiOptimizer.isFastPathBypass('', 'action_food', null), true);
  assert.equal(aiOptimizer.isFastPathBypass('', null, { latitude: -26.2, longitude: 28.0 }), true);

  await aiOptimizer.cacheParsedIntent('Get me KFC Streetwise 2', { intentMode: 'BUY_PLUS_DELIVER' });
  const cached = await aiOptimizer.getCachedIntent('Get me KFC Streetwise 2');
  assert.equal(cached.isCached, true);
  assert.equal(cached.intentData.intentMode, 'BUY_PLUS_DELIVER');
});

test('22. Frictionless Item Swapping (Zinger Burger to Streetwise 2)', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  setClassifiedIntent(sessionEngine, 'SMALL_TALK_GREETING', 'hi');
  await sessionEngine.handleIncomingMessage('27866666666', 'hi');
  setClassifiedAnswer(sessionEngine, 'Sandton', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27866666666', 'Sandton');
  setClassifiedAnswer(sessionEngine, 'Sipho', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27866666666', 'Sipho');

  setClassifiedIntent(sessionEngine, 'FOOD_GROCERY_ORDER', 'Zinger Burger Meal', { item: 'Zinger Burger Meal' });
  const checkout1 = await sessionEngine.handleIncomingMessage('27866666666', 'Zinger Burger Meal');
  assert.match(checkout1.text, /live restaurant pricing and courier booking are not connected yet|haven't yet matched that request to a verified mrAI service/i);

  const swapperScreen = await sessionEngine.handleIncomingMessage('27866666666', '', 'swap_item');
  assert.equal(swapperScreen.type, 'ITEM_SWAPPER_SCREEN');

  setClassifiedIntent(sessionEngine, 'FOOD_GROCERY_ORDER', 'Streetwise Two', { item: 'Streetwise Two' });
  const checkout2 = await sessionEngine.handleIncomingMessage('27866666666', 'Streetwise Two');
  assert.match(checkout2.text, /live restaurant pricing and courier booking are not connected yet|haven't yet matched that request to a verified mrAI service/i);
});

test('23. A2A Commerce Autonomous Price Negotiation', () => {
  const a2aEngine = new A2ACommerceEngine();

  const result = a2aEngine.negotiatePrice({
    buyerMaxCents: 330000,
    askingPriceCents: 350000,
    sellerMinCents: 320000
  });

  assert.equal(result.agreed, true);
  assert.equal(result.agreedPriceCents, 325000);
});

test('24. PersonalAgent Multi-BA Ownership & Transport Failover Escalation', async () => {
  const pa = new PersonalAgent({ phoneNumber: '27877777777', name: 'John Doe' });

  const taxiBa = pa.createOrLinkBusinessAgent({ name: "John's Taxi Business", category: 'Transport' });
  const restoBa = pa.createOrLinkBusinessAgent({ name: "John's Restaurant", category: 'Food' });
  const hardwareBa = pa.createOrLinkBusinessAgent({ name: "John's Hardware Store", category: 'Hardware' });

  assert.equal(pa.getOwnedBusinessAgents().length, 3);
  assert.equal(restoBa.ownerUserId, pa.userId);

  const emptyAggregator = new TransportAggregator([]);
  const unavailableQuotes = await emptyAggregator.getQuotes({ distanceKm: 5, totalWeightKg: 1 });
  assert.equal(unavailableQuotes.cheapestQuote, null);
  assert.equal(unavailableQuotes.errorCode, 'COURIER_QUOTES_NOT_CONFIGURED');
});

test('25. Multi-Dimensional Matching Engine (Jobs, Property, Travel Bundles)', () => {
  const discovery = new NetworkDiscovery();
  const matchingEngine = new AgentMatchingEngine(discovery);

  // Legacy network hiring must not invent candidate records. All employment
  // matches come from source-backed vacancies through EmploymentJourneyEngine.
  const jobsMatch = matchingEngine.matchMultiDimensional({
    queryText: 'Cashier Midrand',
    filters: { vertical: 'JOBS' }
  });
  assert.equal(jobsMatch.vertical, 'JOBS');
  assert.deepEqual(jobsMatch.matched, []);
  assert.equal(jobsMatch.status, 'NO_VERIFIED_MATCHES');

  const propMatch = matchingEngine.matchMultiDimensional({
    queryText: '2 bed flat around jhb CBD end Sep kid friendly',
    filters: { vertical: 'PROPERTY', bedrooms: 2, kidFriendly: true }
  });
  assert.equal(propMatch.vertical, 'PROPERTY');
  assert.deepEqual(propMatch.matched, []);
  assert.equal(propMatch.status, 'NO_VERIFIED_MATCHES');

  const bundleMatch = matchingEngine.matchMultiDimensional({
    queryText: 'CPT beachfront hotel loan insurance car hire',
    filters: { vertical: 'BUNDLE' }
  });
  assert.equal(bundleMatch.vertical, 'BUNDLE');
  assert.deepEqual(bundleMatch.matched, []);
  assert.equal(bundleMatch.status, 'NO_VERIFIED_MATCHES');
});

test('26. Advice Prohibition Rule & Job Matching Monetization', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  setClassifiedIntent(sessionEngine, 'SMALL_TALK_GREETING', 'hi');
  await sessionEngine.handleIncomingMessage('27888888888', 'hi');
  setClassifiedAnswer(sessionEngine, 'Sandton', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27888888888', 'Sandton');
  setClassifiedAnswer(sessionEngine, 'Mpho', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27888888888', 'Mpho');

  setClassifiedIntent(sessionEngine, 'HEALTH_REFERRAL', 'Which medicine should I take for fever?');
  const medicalQuery = await sessionEngine.handleIncomingMessage('27888888888', 'Which medicine should I take for fever?');
  assert.match(medicalQuery.text, /health regulator|practitioner register|medical-scheme complaint|Professional Service Referral Conduit/i);
  assert.doesNotMatch(medicalQuery.text, /take .* medicine|dosage|diagnose you/i);

  // Phase 1: no employer placement fee at any salary level
  const jobPricingEntry = calculatePricing({
    intentMode: 'JOB_MATCHING',
    goodsSubtotalCents: 500000, // R5,000/mo salary
    rawTransportQuoteCents: 0
  });
  assert.equal(jobPricingEntry.jobMatchingFeeCents, 0, 'Phase 1 must not charge an employer placement fee');

  // Mid-tier role remains fee-free in Phase 1
  const jobPricingMid = calculatePricing({
    intentMode: 'JOB_MATCHING',
    goodsSubtotalCents: 1500000, // R15,000/mo salary
    rawTransportQuoteCents: 0
  });
  assert.equal(jobPricingMid.jobMatchingFeeCents, 0, 'Phase 1 must not charge a mid-tier placement fee');

  // Senior roles also remain fee-free in Phase 1
  const jobPricingSenior = calculatePricing({
    intentMode: 'JOB_MATCHING',
    goodsSubtotalCents: 3000000, // R30,000/mo salary
    rawTransportQuoteCents: 0
  });
  assert.equal(jobPricingSenior.jobMatchingFeeCents, 0, 'Phase 1 must not charge a senior placement fee');
});

test('27. Dynamic Affiliate Referral Commissions & Buyer Early Escrow Release Override', async () => {
  // 1. Dynamic Per-Affiliate Referral Commission
  const defaultRef = calculatePricing({
    intentMode: 'SERVICE_REFERRAL',
    goodsSubtotalCents: 100000 // R1,000
  });
  assert.equal(defaultRef.referralCommissionCents, 5000, 'Default affiliate referral must be 5% = R50 (5000 cents)');

  const customRef15 = calculatePricing({
    intentMode: 'SERVICE_REFERRAL',
    goodsSubtotalCents: 100000,
    customReferralCommissionPercent: 15
  });
  assert.equal(customRef15.referralCommissionCents, 15000, 'Custom 15% affiliate deal must yield R150 (15000 cents)');

  // 2. Buyer Early Escrow Release Override
  const sessionEngine = new WhatsAppSessionEngine();
  setClassifiedIntent(sessionEngine, 'SMALL_TALK_GREETING', 'hi');
  await sessionEngine.handleIncomingMessage('buyer_john', 'hi');
  setClassifiedAnswer(sessionEngine, 'Sandton', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('buyer_john', 'Sandton');
  setClassifiedAnswer(sessionEngine, 'John', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('buyer_john', 'John');

  sessionEngine.p2pEngine.createP2PEscrowHold({
    transactionId: 'tx_escrow_101',
    buyerId: 'buyer_john',
    sellerId: 'seller_mary',
    amountCents: 200000
  });

  const unauthorizedRelease = sessionEngine.p2pEngine.buyerReleaseEscrowEarly('tx_escrow_101', 'buyer_fake');
  assert.equal(unauthorizedRelease.success, false);

  const authorizedRelease = sessionEngine.p2pEngine.buyerReleaseEscrowEarly('tx_escrow_101', 'buyer_john');
  assert.equal(authorizedRelease.success, true);
  assert.equal(authorizedRelease.status, 'ESCROW_RELEASED_EARLY_BY_BUYER');

  // Re-create hold for session engine test
  sessionEngine.p2pEngine.createP2PEscrowHold({
    transactionId: 'tx_escrow_102',
    buyerId: 'buyer_john',
    sellerId: 'seller_mary',
    amountCents: 200000
  });

  // Seed session with tx
  const session = await sessionEngine.getSession('buyer_john');
  session.transactionId = 'tx_escrow_102';
  await sessionEngine.saveSession('buyer_john', session);

  const response = await sessionEngine.handleIncomingMessage('buyer_john', 'Release escrow now');
  assert.match(response.text, /couldn’t safely understand|could not safely understand|not fully sure I understood/i);
  assert.doesNotMatch(response.text, /Escrow Funds Released/i);
  assert.equal(sessionEngine.p2pEngine.escrowHolds.get('tx_escrow_102')?.status, 'ESCROW_HELD', 'ordinary free text must not act as release approval');
});

test('28. Multi-Stop Tour Splitting (>3 Pickups) & Partial Fulfillment Refunds', async () => {
  const optimizer = new MultiStopRouteOptimizer();
  const stops8 = [
    { id: 'kfc', lat: -26.20, lng: 28.04, type: 'PICKUP', name: 'KFC' },
    { id: 'pnp', lat: -26.21, lng: 28.05, type: 'PICKUP', name: 'Pick n Pay' },
    { id: 'makro', lat: -26.22, lng: 28.06, type: 'PICKUP', name: 'Makro' },
    { id: 'spar', lat: -26.23, lng: 28.07, type: 'PICKUP', name: 'Spar' },
    { id: 'steers', lat: -26.24, lng: 28.08, type: 'PICKUP', name: 'Steers' },
    { id: 'rocomamas', lat: -26.25, lng: 28.09, type: 'PICKUP', name: 'Rocomamas' },
    { id: 'pharmacy', lat: -26.26, lng: 28.10, type: 'PICKUP', name: 'Dis-Chem Pharmacy' },
    { id: 'nandos', lat: -26.27, lng: 28.11, type: 'PICKUP', name: 'Nando\'s' },
    { id: 'customer', lat: -26.28, lng: 28.12, type: 'DROPOFF', name: 'Customer' }
  ];

  const result = optimizer.optimiseRoute(stops8);
  assert.equal(result.isMultiTourSplit, true);
  assert.equal(result.tourClusters.length, 3); // 8 pickups split into 3-3-2 = 3 parallel courier tours
  assert.equal(result.tourClusters[0].pickupCount, 3);
  assert.equal(result.tourClusters[1].pickupCount, 3);
  assert.equal(result.tourClusters[2].pickupCount, 2);

  const disputeEngine = new DisputeResolutionEngine();
  const partialRefund = await disputeEngine.processPartialFulfillmentRefund({
    transactionId: 'tx_multi_8',
    failedStoreId: 'pharmacy_1',
    failedStoreName: 'Dis-Chem Pharmacy',
    failedItemCents: 15000 // R150.00
  });

  assert.equal(partialRefund.success, true);
  assert.equal(partialRefund.refundRecord.refundAmountCents, 15000);
  assert.ok(partialRefund.customerMessage.includes('Dis-Chem Pharmacy was out of stock'));
  assert.ok(partialRefund.customerMessage.includes('refund of R150.00'));
});

test('29. Model Context Protocol (MCP) Server Adapter & JSON-RPC 2.0 Interop', async () => {
  const discovery = new NetworkDiscovery();
  const matching = new AgentMatchingEngine(discovery);
  const p2p = new P2PCommerceEngine();
  const a2a = new A2ACommerceEngine();
  const mcp = new MCPServerAdapter(matching, p2p, a2a);

  // 1. Tool listing request (tools/list)
  const toolsResponse = await mcp.handleJSONRPCRequest({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/list'
  });

  assert.equal(toolsResponse.jsonrpc, '2.0');
  assert.equal(toolsResponse.id, 1);
  assert.ok(toolsResponse.result.tools.some(t => t.name === 'discover_supply_demand'));
  assert.ok(toolsResponse.result.tools.some(t => t.name === 'post_supply_offer'));
  assert.ok(toolsResponse.result.tools.some(t => t.name === 'negotiate_a2a_deal'));
  assert.ok(toolsResponse.result.tools.some(t => t.name === 'request_transaction_checkout'));

  // 2. Tool execution (tools/call: discover_supply_demand)
  const discoverCall = await mcp.handleJSONRPCRequest({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: {
      name: 'discover_supply_demand',
      arguments: { query: '11 cashiers Midrand', vertical: 'JOBS' }
    }
  });

  assert.equal(discoverCall.id, 2);
  const contentObj = JSON.parse(discoverCall.result.content[0].text);
  assert.equal(contentObj.status, 'SUCCESS');
  assert.equal(contentObj.zeroAdBias, true);
  assert.equal(contentObj.vertical, 'JOBS');

  // 3. Tool execution (tools/call: negotiate_a2a_deal)
  const negCall = await mcp.handleJSONRPCRequest({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'negotiate_a2a_deal',
      arguments: { buyerMaxCents: 330000, askingPriceCents: 350000, sellerMinCents: 320000 }
    }
  });

  const negObj = JSON.parse(negCall.result.content[0].text);
  assert.equal(negObj.agreed, true);
  assert.equal(negObj.agreedPriceCents, 325000);
});

test('30. Consultative Business Agent Creation Isolation & Factory Interview', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  // Retail Burger Order must NEVER receive business bot offers!
  setClassifiedIntent(sessionEngine, 'SMALL_TALK_GREETING', 'hi');
  await sessionEngine.handleIncomingMessage('27899999999', 'hi');
  setClassifiedAnswer(sessionEngine, 'Sandton', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27899999999', 'Sandton');
  setClassifiedAnswer(sessionEngine, 'Thabo', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27899999999', 'Thabo');

  setClassifiedIntent(sessionEngine, 'FOOD_GROCERY_ORDER', 'Order a Zinger Burger Meal');
  const burgerResponse = await sessionEngine.handleIncomingMessage('27899999999', 'Order a Zinger Burger Meal');
  assert.ok(!burgerResponse.text.includes('R180.00'));
  assert.ok(!burgerResponse.text.includes('Business AI Employee'));

  // Explicit Business Management Intent launches consultative Agent Factory
  setClassifiedIntent(sessionEngine, 'BUSINESS_HELP', 'Help me run my small business');
  const bizPrompt = await sessionEngine.handleIncomingMessage('27899999999', 'Help me run my small business');
  assert.match(bizPrompt.text, /What would you like to prepare: a general quote, a trades quote, an invoice, or something else\?/i);
  assert.doesNotMatch(bizPrompt.text, /Business AI Employee/);
  sessionEngine.aiInterpreter = null;

  const bizNamePrompt = await sessionEngine.handleIncomingMessage('27899999999', '', 'start_business_bot');
  assert.ok(bizNamePrompt.text.includes('official name of your business'));

  setClassifiedAnswer(sessionEngine, 'Thabo Spaza', 'business-agent-creation');
  const bizServicesPrompt = await sessionEngine.handleIncomingMessage('27899999999', 'Thabo Spaza');
  assert.ok(bizServicesPrompt.text.includes('main products or services'));

  setClassifiedAnswer(sessionEngine, 'Bread R18, Milk R22, Eggs R35', 'business-agent-creation');
  const bizActiveConfirmation = await sessionEngine.handleIncomingMessage('27899999999', 'Bread R18, Milk R22, Eggs R35');
  assert.ok(bizActiveConfirmation.text.includes('Business Agent is Live'));
  assert.ok(bizActiveConfirmation.text.includes('Thabo Spaza'));
});

test('31. Declared South African providers fail closed until real adapters are connected', async () => {
  const saStack = new SAApiStackManager();
  const methods = [
    () => saStack.queryFlashPrepaid({ serviceType: 'ELECTRICITY', accountNumber: '04123456789', amountCents: 20000 }),
    () => saStack.queryPayAtMunicipalBills({ municipality: 'City of Tshwane', accountOrNoticeNumber: 'TSH_123456', amountCents: 150000 }),
    () => saStack.queryTravelpayoutsBus({ origin: 'PTA', destination: 'CPT', departureDate: '2026-12-20' }),
    () => saStack.queryAiraloESIM({ countryCode: 'ZA', dataSizeMb: 5000 }),
    () => saStack.queryQuicketTickets({ eventQuery: 'Cape Town Jazz Fest' }),
    () => saStack.queryAmadeusTravel({ origin: 'JNB', destination: 'CPT' }),
    () => saStack.queryAwinGoods({ searchQuery: 'Samsung TV' }),
    () => saStack.queryComparisureFinancials({ serviceType: 'FUNERAL_COVER' }),
    () => saStack.queryCourierGuyPudo({ pickupLocker: 'Rosebank Locker', dropoffAddress: 'Sandton', packageWeightKg: 2 }),
    () => saStack.queryStitchDirectBankPayment({ bankName: 'FNB', amountCents: 50000 }),
    () => saStack.queryBlueLabelVouchers({ voucherType: '1VOUCHER', amountCents: 10000 }),
    () => saStack.queryAxxessFibreInstall({ address: 'Sandton', speedMbps: 100 }),
    () => saStack.queryTakealotFreshGrocery({ searchQuery: 'milk' }),
    () => saStack.queryPayJustNowBNPL({ amountCents: 10000 }),
    () => saStack.queryMukuruRemittance({ recipientCountry: 'Zimbabwe', amountCents: 10000 }),
    () => saStack.queryPayPropRentCollection({ rentCents: 100000, landlordId: 'landlord-1' })
  ];
  for (const call of methods) {
    const result = await call();
    assert.equal(result.status, 'DECLARED_NOT_CONNECTED');
    assert.equal(result.executed, false);
    assert.equal(result.priceCents, undefined);
    assert.equal(result.referenceNumber, undefined);
    assert.equal(result.pin, undefined);
  }
  const fallback = await saStack.executeBrowserRenderingFallback({ portalName: 'DHA' });
  assert.equal(fallback.status, 'DECLARED_NOT_CONNECTED');
  assert.equal(fallback.surrogateCredentialUsed, false);
  assert.equal(fallback.executed, false);
  assert.ok(saStack.listIntegrationStatuses().every((item) => item.status === 'DECLARED_NOT_CONNECTED'));
});

test('32. PayFast fails closed until signed hosted checkout is implemented', async () => {
  const payfast = new PayFastPaymentGateway('10000100', 'merchant-key', 'passphrase');

  assert.equal(payfast.isInstantZeroFeePayFastEligible(300000), true);
  assert.equal(payfast.isInstantZeroFeePayFastEligible(300001), false);
  assert.equal(payfast.isInstantZeroFeePayFastEligible(-1), false);
  assert.equal(payfast.isInstantZeroFeePayFastEligible(1.5), false);

  const checkout = await payfast.createPaymentSession({
    transactionId: 'tx_eft_zero',
    amountCents: 150000,
    paymentMethod: 'eft'
  });
  assert.equal(checkout.success, false);
  assert.equal(checkout.status, 'CHECKOUT_NOT_IMPLEMENTED');
  assert.equal(checkout.authorizationUrl, undefined);

  const concierge = await payfast.createConciergePaymentUrl({
    sessionRef: 'session_123',
    amountCents: 10000
  });
  assert.equal(concierge.success, false);
  assert.equal(concierge.status, 'CHECKOUT_NOT_IMPLEMENTED');

  const pricingZero = calculatePricing({
    intentMode: 'BUY_PLUS_DELIVER',
    goodsSubtotalCents: 10000,
    rawTransportQuoteCents: 5000,
    isPayFastInstantEFT: true,
    config: DEFAULT_PRICING_CONFIG
  });
  assert.equal(pricingZero.isZeroFeeInstantEFT, true);
  assert.equal(pricingZero.paymentFeeCents, 0);

  const pricingStandard = calculatePricing({
    intentMode: 'BUY_PLUS_DELIVER',
    goodsSubtotalCents: 350000,
    rawTransportQuoteCents: 5000,
    isPayFastInstantEFT: true,
    config: DEFAULT_PRICING_CONFIG
  });
  assert.equal(pricingStandard.isZeroFeeInstantEFT, false);
  assert.equal(pricingStandard.paymentFeeCents, 250);
});

test('33. Universal Multi-Vertical Dispute Resolution Mechanisms', async () => {
  const disputeEngine = new DisputeResolutionEngine();

  // 1. Electricity / Flash Meter Token Dispute
  const elecDispute = await disputeEngine.fileMultiVerticalDispute({
    orderId: 'tx_elec_101',
    customerPhone: '27821111111',
    vertical: 'AIRTIME_DATA_ELECTRICITY',
    issueCode: 'TOKEN_NOT_RECEIVED',
    details: 'Meter token failed to arrive'
  });
  const elecRes = await disputeEngine.autoResolveVerticalDispute(elecDispute.disputeId);
  assert.equal(elecRes.success, true);
  assert.equal(elecRes.record.resolutionAction, 'PREPARATION_ONLY');
  assert.ok(elecRes.customerMessage.includes('No provider has been contacted'));

  // 2. Travel & Hotel Check-in Dispute
  const hotelDispute = await disputeEngine.fileMultiVerticalDispute({
    orderId: 'tx_hotel_202',
    customerPhone: '27822222222',
    vertical: 'TRAVEL_HOTEL_FLIGHT',
    issueCode: 'CHECKIN_REFUSED',
    details: 'Hotel desk denied checkin'
  });
  const hotelRes = await disputeEngine.autoResolveVerticalDispute(hotelDispute.disputeId);
  assert.equal(hotelRes.success, true);
  assert.equal(hotelRes.record.resolutionAction, 'PREPARATION_ONLY');
  assert.ok(hotelRes.customerMessage.includes('no refund, replacement, payment reversal, booking change'));

  // 3. Car Rental Deposit Hold Dispute
  const rentalDispute = await disputeEngine.fileMultiVerticalDispute({
    orderId: 'tx_car_303',
    customerPhone: '27823333333',
    vertical: 'CAR_RENTAL',
    issueCode: 'DEPOSIT_HOLD_DISPUTE',
    details: 'Rental deposit hold not released'
  });
  const rentalRes = await disputeEngine.autoResolveVerticalDispute(rentalDispute.disputeId);
  assert.equal(rentalRes.success, true);
  assert.equal(rentalRes.record.resolutionAction, 'PREPARATION_ONLY');
  assert.ok(rentalRes.customerMessage.includes('no refund, replacement, payment reversal'));

  // 4. PUDO Smart Locker PIN Expired Dispute
  const lockerDispute = await disputeEngine.fileMultiVerticalDispute({
    orderId: 'tx_locker_404',
    customerPhone: '27824444444',
    vertical: 'COURIER_LOCKER',
    issueCode: 'LOCKER_PIN_EXPIRED',
    details: 'Locker door PIN expired'
  });
  const lockerRes = await disputeEngine.autoResolveVerticalDispute(lockerDispute.disputeId);
  assert.equal(lockerRes.success, true);
  assert.equal(lockerRes.record.resolutionAction, 'PREPARATION_ONLY');
  assert.ok(lockerRes.customerMessage.includes('No provider has been contacted'));

  // 5. Instant EFT Duplicate Bank Debit Dispute
  const eftDispute = await disputeEngine.fileMultiVerticalDispute({
    orderId: 'tx_eft_505',
    customerPhone: '27825555555',
    vertical: 'INSTANT_EFT_BANK',
    issueCode: 'DUPLICATE_DEBIT',
    details: 'Double debited on Stitch'
  });
  const eftRes = await disputeEngine.autoResolveVerticalDispute(eftDispute.disputeId);
  assert.equal(eftRes.success, true);
  assert.equal(eftRes.record.resolutionAction, 'PREPARATION_ONLY');
  assert.ok(eftRes.customerMessage.includes('no refund, replacement, payment reversal'));

  // 6. Test Session Engine Dispute Intercept
  const sessionEngine = new WhatsAppSessionEngine();
  await sessionEngine.handleIncomingMessage('27826666666', 'hi');
  await sessionEngine.handleIncomingMessage('27826666666', 'Sandton');
  await sessionEngine.handleIncomingMessage('27826666666', 'Lindiwe');

  setClassifiedIntent(sessionEngine, 'COMPLAINT_DISPUTE', 'Meter token failed to generate');
  const disputeResponse = await sessionEngine.handleIncomingMessage('27826666666', 'Meter token failed to generate');
  assert.equal(disputeResponse.type, 'DISPUTE_RESOLUTION_SCREEN');
  assert.ok(disputeResponse.text.includes('not connected') || disputeResponse.text.includes('No provider'));
});

test('34. Multilingual Language Detection & Localized UI Templates', () => {
  // 1. Language Detection
  assert.equal(detectLanguage('Sawubona, ngicela ukuta ukudla'), SUPPORTED_LANGUAGES.ZU);
  assert.equal(detectLanguage('Molo, unjani namhlanje'), SUPPORTED_LANGUAGES.XH);
  assert.equal(detectLanguage('Goeiedag, ek wil graag kos bestel'), SUPPORTED_LANGUAGES.AF);
  assert.equal(detectLanguage('Dumela, re a leboga'), SUPPORTED_LANGUAGES.NSO);
  assert.equal(detectLanguage('Hello, I would like to order food'), SUPPORTED_LANGUAGES.EN);

  // 2. Localization Translations
  const zuWelcome = translate('welcome', SUPPORTED_LANGUAGES.ZU);
  assert.ok(zuWelcome.includes('Siyakwamukela'));

  const afPayNow = translate('pay_now', SUPPORTED_LANGUAGES.AF, { total: 'R150.00' });
  assert.equal(afPayNow, '💳 Betaal R150.00');

  const xhCheckoutHeader = translate('checkout_title', SUPPORTED_LANGUAGES.XH);
  assert.ok(xhCheckoutHeader.includes('Ukuhlawula Kwangoko'));
});

test('35. Additional SA providers remain unavailable until verified adapters are installed', async () => {
  const saStack = new SAApiStackManager();
  const results = await Promise.all([
    saStack.queryBlueLabelVouchers({ voucherType: '1VOUCHER', amountCents: 10000 }),
    saStack.queryAxxessFibreInstall({ address: 'Sandton', speedMbps: 100 }),
    saStack.queryTakealotFreshGrocery({ searchQuery: 'Milk & Bread' }),
    saStack.queryPayJustNowBNPL({ amountCents: 150000, installments: 3 }),
    saStack.queryMukuruRemittance({ recipientCountry: 'Zimbabwe', amountCents: 50000 }),
    saStack.queryPayPropRentCollection({ rentCents: 1000000, landlordId: 'landlord_99' })
  ]);
  for (const result of results) {
    assert.equal(result.status, 'DECLARED_NOT_CONNECTED');
    assert.equal(result.executed, false);
    assert.equal(result.priceCents, undefined);
    assert.equal(result.commissionCents, undefined);
  }

  // Separate courier aggregation has its own supplier quote contract.
  const transport = new TransportAggregator();
  const quotes = await transport.getQuotes({ distanceKm: 10, items: [{ category: 'Food' }] });
  assert.equal(quotes.allQuotes.length, 0);
  assert.equal(quotes.cheapestQuote, null);
  assert.equal(quotes.errorCode, 'COURIER_QUOTES_NOT_CONFIGURED');
});

test('36. ATS CV Builder, Z83 Form Auto-Filler & Employment Readiness Pack (R29.00)', async () => {
  const empEngine = new EmploymentReadinessEngine();

  // 1. ATS CV Generation
  const cv = empEngine.generateATSCV({
    fullName: 'Sipho Dlamini',
    phone: '0821234567',
    email: 'sipho@gmail.com',
    address: 'Soweto, Johannesburg',
    matricYear: 2020,
    skills: ['Retail Operations', 'Cashier', 'Customer Service']
  });

  assert.equal(cv.isATSCompliant, true);
  assert.ok(cv.cvText.includes('Sipho Dlamini'));
  assert.ok(cv.cvText.includes('CURRICULUM VITAE'));
  assert.equal(cv.pdfDownloadUrl, null);
  assert.equal(cv.pdfGenerated, false);
  assert.ok(!/Basic Computer Literacy, Teamwork|Retail & Customer Operations Assistant|candidate@myai/.test(cv.cvText));

  // 2. Official Z83 Government Form Auto-Filler
  const z83 = empEngine.fillZ83GovernmentForm({
    fullName: 'Sipho Dlamini',
    idNumber: '0001015800088',
    departmentName: 'Department of Health',
    postReferenceNumber: 'REF-HEALTH-2025-01',
    positionAppliedFor: 'Admin Clerk'
  });

  assert.ok(z83.z83Text.includes('Z83 APPLICATION INFORMATION — DRAFT ONLY'));
  assert.equal(z83.isOfficialZ83, false);
  assert.equal(z83.pdfDownloadUrl, null);
  assert.ok(z83.z83Text.includes('Department of Health'));
  assert.ok(z83.z83Text.includes('0001015800088'));

  // 3. Employment Readiness Pack Assembly (R29.00)
  const pack = empEngine.assembleReadinessPack({
    fullName: 'Sipho Dlamini',
    positionAppliedFor: 'Admin Clerk'
  });

  assert.equal(pack.priceCents, 0, 'Pack price must be 100% FREE (R0.00)');
  assert.ok(pack.coverLetter.includes('Dear Hiring Manager'));
  assert.ok(pack.interviewGuide.includes('INTERVIEW PREPARATION'));

  // 4. Session Engine Intercept
  const sessionEngine = new WhatsAppSessionEngine();
  setClassifiedIntent(sessionEngine, 'SMALL_TALK_GREETING', 'hi');
  await sessionEngine.handleIncomingMessage('27831111111', 'hi');
  setClassifiedAnswer(sessionEngine, 'Sandton', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27831111111', 'Sandton');
  setClassifiedAnswer(sessionEngine, 'Sipho', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27831111111', 'Sipho');

  setClassifiedIntent(sessionEngine, 'CV_REQUEST', 'I need a CV and z83 form for a government job', { operation: 'CREATE_DRAFT', section: 'WHOLE_CV' });
  const packScreen = await sessionEngine.handleIncomingMessage('27831111111', 'I need a CV and z83 form for a government job');
  // Z83 filling is a declared gap: the bot must say so and never invent a filled form or links
  assert.ok(packScreen.text.includes('not switched on yet'));
  assert.ok(!/cdn\.myai\.co\.za/.test(packScreen.text));

  // CV contains only what the user said; nothing invented
  const cvOut = buildCv({ name: 'Thabo', phone: '27820001111', jobProfile: { intent: 'cashier', highestEducation: 'Matric 2022', cvVerification: { qualification: true } }, extras: {} });
  assert.ok(cvOut.includes('Thabo') && cvOut.includes('Matric 2022'));
  assert.ok(!cvOut.includes('Not provided yet'), 'A CV must omit missing sections rather than display placeholder text');
  assert.ok(!cvOut.includes('cashier'), 'A broad onboarding intent must not be presented as a confirmed target role');
  const seekerCv = buildCv({
    name: 'Nomsa', phone: '27820002222',
    jobProfile: {
      intent: 'shop assistant', highestEducation: 'Matric 2021', cvVerification: { qualification: true, grossMargin: true, targetPerformance: true, commercialTurnover: true, salesTargetResponsibility: true },
      experienceAndSkills: 'Worked as a cashier for two years and handled customer queries',
      email: 'nomsa@example.com', languages: 'isiZulu and English', workType: 'Permanent'
    },
    seekerType: 'GENERAL'
  });
  assert.ok(seekerCv.includes('cashier for two years'));
  assert.ok(seekerCv.includes('nomsa@example.com'));
  assert.ok(seekerCv.includes('isiZulu and English'));
  assert.ok(!seekerCv.includes('Not provided yet'));
  assert.ok(!/@|780101|candidate@|Retail & Customer Operations/.test(cvOut));
});

test('37. RSA ID Age Gate Verification & Intelligent Vehicle Sizing', () => {
  const antiAbuse = new AntiAbuseGuardEngine();

  // 1. RSA ID Age Gate Check (Adult: 9505125800085 -> Born May 12, 1995 -> 29 years old)
  const adultCheck = antiAbuse.verifyAgeGate('9505125800085');
  assert.equal(adultCheck.isAdult, true);
  assert.ok(adultCheck.age >= 18);

  // Minor: 1005125800084 -> Born May 12, 2010 -> 14 years old
  const minorCheck = antiAbuse.verifyAgeGate('1005125800084');
  assert.equal(minorCheck.isAdult, false);
  assert.ok(minorCheck.reason.includes('failed'));

  // 2. Intelligent Light Load Classification (Flowers + 6-pack beer + KFC <= 10kg must be BIKE)
  const lightLoadVehicle = classifyLoadVehicle({
    items: [{ name: 'Fresh Rose Bouquet', category: 'Flowers' }, { name: '6-Pack Beer', category: 'Liquor' }, { name: 'KFC Meal', category: 'Food' }],
    totalWeightKg: 3
  });
  assert.equal(lightLoadVehicle, 'BIKE', 'Light bouquet + 6-pack beer + food (3kg) must use BIKE');

  // Heavy Load (>10kg) upgrade to BAKKIE_1TON
  const heavyVehicle = classifyLoadVehicle({
    items: [{ name: 'L-Shape Couch', category: 'Furniture' }],
    totalWeightKg: 50
  });
  assert.equal(heavyVehicle, 'BAKKIE_1TON', 'Heavy load >10kg must upgrade to BAKKIE_1TON');
});

test('38. Legacy agent-network hiring returns no matches without a verified candidate directory', () => {
  const matchingEngine = new AgentMatchingEngine();
  const result = matchingEngine.matchMultiDimensional({
    queryText: 'Cashier Midrand',
    filters: { vertical: 'JOBS' }
  });
  assert.equal(result.vertical, 'JOBS');
  assert.deepEqual(result.matched, []);
  assert.equal(result.status, 'NO_VERIFIED_MATCHES');
});

test('39. SA Job Board Aggregator, WhatsApp CV Forwarding & Reputation Graph', async () => {
  const aggregator = new SAJobAggregator();

  // 1. External Vacancy Ingestion (< 5-minute push window)
  assert.equal(aggregator.externalVacancies.size, 0, 'no invented vacancies are seeded');

  const vac = aggregator.ingestExternalVacancy({
    source: 'Careers24 / Indeed API',
    sourceReference: 'https://example.com/vacancy/123',
    verifiedSource: true,
    title: 'Store Assistant',
    company: 'Woolworths SA',
    location: 'Sandton',
    salaryCents: 550000
  });

  assert.equal(vac.success, true);
  assert.ok(vac.vacancy.vacancyId.includes('vac_'));
  assert.equal(vac.vacancy.company, 'Woolworths SA');
  assert.equal(vac.vacancy.sourceVerified, true);

  // 2. Employer "Forward-a-CV" WhatsApp Endpoint
  const rawCv = 'Curriculum Vitae for Thabo Mokoena. Passed Matric 2021. Worked as Cashier at Pick n Pay for 2 years. Code 8 Driver License.';
  const cvReport = aggregator.ingestEmployerForwardedCV({
    employerPhone: '27829998888',
    rawCvText: rawCv,
    targetRole: 'Cashier'
  });

  assert.equal(cvReport.success, true);
  assert.ok(cvReport.keywordScore >= 75);
  assert.match(cvReport.summary, /not an independently validated ATS score/i);
  assert.equal(cvReport.isRecommended, false);

  // 3. Candidate Interview Attendance Reputation Graph
  const rep1 = aggregator.recordInterviewAttendance('cand_thabo_1', true);
  assert.equal(rep1.reputationScore, 100);

  const rep2 = aggregator.recordInterviewAttendance('cand_thabo_1', false);
  assert.equal(rep2.reputationScore, 50, '1 attended out of 2 total interviews = 50% score');

  // 4. Session Engine CV Forwarding Intercept
  const sessionEngine = new WhatsAppSessionEngine();
  setClassifiedIntent(sessionEngine, 'SMALL_TALK_GREETING', 'hi');
  await sessionEngine.handleIncomingMessage('27829998888', 'hi');
  setClassifiedAnswer(sessionEngine, 'Sandton', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27829998888', 'Sandton');
  setClassifiedAnswer(sessionEngine, 'Manager', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27829998888', 'Manager');

  const forwardResponse = await sessionEngine.handleIncomingMessage('27829998888', `Forward CV: ${rawCv}`);
  assert.match(forwardResponse.text, /couldn’t safely understand|could not safely understand|not fully sure I understood/i);
  assert.doesNotMatch(forwardResponse.text, /CV forwarded|sent to employer|keyword overlap indicator/i);
});

test('40. Intent-first adaptive job seeker onboarding, pause/resume and per-application mandate', async () => {
  const onboarding = new JobSeekerOnboardingEngine();

  const q1 = await onboarding.handleJobSeekerMessage('27840001111', 'Code 10 Truck Driver looking for work');
  assert.ok(q1.text.toLowerCase().includes('already have a cv'));
  const cvYes = await onboarding.handleJobSeekerMessage('27840001111', 'YES');
  assert.ok(cvYes.text.toLowerCase().includes('upload your existing cv'));
  const cvSkip = await onboarding.handleJobSeekerMessage('27840001111', 'SKIP');
  assert.ok(cvSkip.text.toLowerCase().includes('licence code'));
  const greeting = await onboarding.handleJobSeekerMessage('27840001111', 'Hi');
  assert.ok(greeting.text.startsWith('Hi!'));
  assert.ok(greeting.text.toLowerCase().includes('licence code'), 'a greeting must repeat the current prompt without changing the saved step');

  const pauseRes = await onboarding.handleJobSeekerMessage('27840001111', 'PAUSE');
  assert.ok(pauseRes.text.includes('progress is saved'));

  const resumeRes = await onboarding.handleJobSeekerMessage('27840001111', 'RESUME');
  assert.ok(resumeRes.text.includes('Code 8'));

  const answers = [
    'Code 10', 'Yes', 'Code 10 delivery driver', 'I drove delivery trucks for three years',
    'Currently employed and looking for a better role', 'Matric 2004', 'English and isiZulu', 'skip',
    'Soweto, up to 20km', 'South African citizen', 'Permanent', 'On-site', 'Any employer type', 'No adjustments needed', 'Code 10 and valid PrDP', 'Immediately', 'R15,000'
  ];
  let result;
  for (const answer of answers) result = await onboarding.handleJobSeekerMessage('27840001111', answer);
  const driverStateBeforeMandate = await onboarding.getOnboardingState('27840001111');
  assert.equal(driverStateBeforeMandate.step, 'EMPLOYMENT_MANDATE', JSON.stringify(driverStateBeforeMandate));
  assert.ok(result.text.includes('separately'));
  result = await onboarding.handleJobSeekerMessage('27840001111', 'YES');
  assert.equal(result.completed, true);
  assert.equal(result.seekerType, 'DRIVER');
  assert.equal(result.candidateProfile.applicationMandate, true);
  assert.equal(result.candidateProfile.employerOutreachConsent, false);

  const graduate = new JobSeekerOnboardingEngine();
  const first = await graduate.handleJobSeekerMessage('27840002222', 'I am a software engineer with a BSc CompSci');
  assert.ok(first.text.toLowerCase().includes('already have a cv'));
  const noCv = await graduate.handleJobSeekerMessage('27840002222', 'NO');
  assert.ok(noCv.text.includes('qualification'));
  const gradAnswers = [
    'BSc Computer Science from Wits, 2024', 'Software Engineer',
    'Two and a half years building Node.js services', 'Currently employed and open to a career move',
    'English', 'me@example.com', 'Rosebank, Gauteng', 'South African citizen',
    'Permanent', 'Hybrid', 'Private or public sector', 'No adjustments needed', 'None', '30 days notice', 'R22,000'
  ];
  for (const answer of gradAnswers) result = await graduate.handleJobSeekerMessage('27840002222', answer);
  const graduateStateBeforeMandate = await graduate.getOnboardingState('27840002222');
  assert.equal(graduateStateBeforeMandate.step, 'EMPLOYMENT_MANDATE', JSON.stringify(graduateStateBeforeMandate));
  result = await graduate.handleJobSeekerMessage('27840002222', 'NO');
  assert.equal(result.completed, true);
  assert.equal(result.seekerType, 'GRADUATE');
  assert.equal(result.candidateProfile.applicationMandate, false);
});


test('CV repair asks only for the missing job title and experience, then restores the completed profile', async () => {
  const onboarding = new JobSeekerOnboardingEngine();
  const sender = '27840003333';
  await onboarding.saveOnboardingState(sender, {
    step: 'CV_REPAIR_TARGET_ROLE',
    cvRepairNeedsExperience: true,
    seekerType: 'GRADUATE',
    data: { highestEducation: 'BCom degree', languages: 'English', locationAndTransport: 'Sandton', workType: 'Permanent' }
  });
  const rolePrompt = await onboarding.handleJobSeekerMessage(sender, 'Store Supervisor');
  assert.match(rolePrompt.text, /work experience and practical skills/i);
  const completed = await onboarding.handleJobSeekerMessage(sender, 'I supervised a retail team, managed stock and handled customer queries.');
  assert.equal(completed.completed, true);
  assert.equal(completed.cvRepairCompleted, true);
  assert.equal(completed.candidateProfile.targetRole, 'Store Supervisor');
  assert.match(completed.candidateProfile.experienceAndSkills, /managed stock/i);
  assert.equal((await onboarding.getOnboardingState(sender)).step, 'COMPLETED');
});

test('41. 1-Click Master Service Agreement (MSA) Contract & Anti-Circumvention Enforcement', async () => {
  const contractEngine = new RecruitmentContractEngine();

  const msaText = contractEngine.getContractText('Pick n Pay Sandton');
  assert.ok(msaText.includes('12-MONTH NON-CIRCUMVENTION CLAUSE'));
  assert.ok(msaText.includes('14-DAY FREE REPLACEMENT GUARANTEE'));

  const acceptRes = await contractEngine.acceptContract({
    employerId: 'emp_pnp_sandton',
    companyName: 'Pick n Pay Sandton',
    candidateId: 'cand_sipho_101'
  });

  assert.equal(acceptRes.success, true);
  assert.ok(acceptRes.contractId.startsWith('msa_'));
  assert.equal(acceptRes.record.status, 'ACCEPTED_LEGAL_BINDING');
  assert.ok(acceptRes.confirmationText.includes('Master Service Agreement Signed & Recorded'));
});

test('42. Proactive Intelligent Sourcing Clarification Intercept', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  await sessionEngine.handleIncomingMessage('27842222222', 'hi');
  await sessionEngine.handleIncomingMessage('27842222222', 'Sandton');
  await sessionEngine.handleIncomingMessage('27842222222', 'John');

  // Simulate the same validated Core 2.0 result that the production Worker
  // supplies before the session engine can enter a shopping clarification.
  sessionEngine._lastAiInterpretation = {
    text: 'Get me Sony headphones',
    result: {
      ok: true,
      interpretation: {
        tasks: [{
          intent: 'RETAIL_SHOPPING',
          confidence: 0.95,
          evidence: 'Get me Sony headphones'
        }]
      }
    }
  };
  const clarificationScreen = await sessionEngine.handleIncomingMessage('27842222222', 'Get me Sony headphones');
  assert.equal(clarificationScreen.type, 'PROACTIVE_CLARIFICATION_SCREEN');
  assert.ok(clarificationScreen.text.includes('Intelligent Sourcing Clarification'));
  assert.ok(clarificationScreen.text.includes('Preferred Store'));
  assert.ok(clarificationScreen.buttons.length === 3);

  const checkoutScreen = await sessionEngine.handleIncomingMessage('27842222222', '', 'clarify_new_budget');
  assert.notEqual(checkoutScreen.type, 'ONE_TAP_CHECKOUT_SCREEN');
  assert.doesNotMatch(checkoutScreen.text, /Instant Checkout|Pay Now|CONFIRMED/i);
});

test('43. Composite Multi-Intent Bundle & Age Gate Verification Intercept', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  setClassifiedIntent(sessionEngine, 'SMALL_TALK_GREETING', 'hi');
  await sessionEngine.handleIncomingMessage('27843333333', 'hi');
  setClassifiedAnswer(sessionEngine, 'Sandton', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27843333333', 'Sandton');
  setClassifiedAnswer(sessionEngine, 'Kagiso', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('27843333333', 'Kagiso');

  // The universal AI gate separates the mixed request into independently owned tasks.
  const compositeText = 'Get me KFC, flowers, beer, airtime, rental car from Sep 21-24, hotel from Sep 24-27';
  const compositeInterpretation = {
    language: 'en',
    tasks: [
      { intent: 'FOOD_GROCERY_ORDER', summary: 'KFC order', evidence: 'KFC', entities: { store: 'KFC' }, missing: [], confidence: 0.98 },
      { intent: 'GIFT_OR_DELIVERY_TO_OTHER', summary: 'flowers delivery', evidence: 'flowers', entities: { item: 'flowers' }, missing: [], confidence: 0.96 },
      { intent: 'RETAIL_SHOPPING', summary: 'beer and airtime', evidence: 'beer, airtime', entities: {}, missing: [], confidence: 0.95 },
      { intent: 'TRAVEL_BOOKING', summary: 'rental car and hotel', evidence: 'rental car from Sep 21-24, hotel from Sep 24-27', entities: {}, missing: [], confidence: 0.97 }
    ],
    active_journey_response: { is_answer: false, is_help_request: false, evidence: '', journey_type: '' },
    clarifying_question: null
  };
  const compositeResult = { ok: true, interpretation: compositeInterpretation };
  sessionEngine._lastAiInterpretation = { text: compositeText, result: compositeResult };
  sessionEngine.aiInterpreter = async () => compositeResult;
  const taskPlan = await sessionEngine.handleIncomingMessage('27843333333', compositeText);
  assert.match(taskPlan.text, /separated your request into 4 tasks/i);
  assert.match(taskPlan.text, /KFC order|flowers delivery|beer and airtime|rental car and hotel/i);
  assert.doesNotMatch(taskPlan.text, /Age Gate Verification Required|CONFIRMED|DISPATCHED|Pay R/i);
});

test('44. Employer Legal Evidence Trail, SHA-256 Signatures & Contract Bundle Retrieval', async () => {
  const contractEngine = new RecruitmentContractEngine();

  // 1. Contract Acceptance with Client Metadata
  const signRes = await contractEngine.acceptContract({
    employerId: 'emp_woolies_sandton',
    companyName: 'Woolworths Sandton',
    candidateId: 'cand_lerato_808',
    ipAddress: '102.165.20.1',
    userAgent: 'WhatsApp/2.24.1'
  });

  assert.equal(signRes.success, true);
  assert.ok(signRes.contractId.startsWith('msa_'));
  assert.ok(signRes.record.sha256DigitalSignature.length === 64, 'Digital signature must be SHA-256 hash (64 hex chars)');
  assert.equal(signRes.record.clientMetadata.ipAddress, '102.165.20.1');

  // 2. Employer Contract History Retrieval
  const employerContracts = await contractEngine.getEmployerContracts('emp_woolies_sandton');
  assert.equal(employerContracts.length, 1);
  assert.equal(employerContracts[0].contractId, signRes.contractId);

  // 3. Court-Admissible Evidence Bundle Export
  const unauthorizedBundle = await contractEngine.getContractEvidenceBundle(signRes.contractId, 'emp_other_company');
  assert.equal(unauthorizedBundle.success, false, 'another employer must not retrieve this contract by guessing its ID');
  assert.equal(unauthorizedBundle.error, 'Contract reference not found');

  const bundle = await contractEngine.getContractEvidenceBundle(signRes.contractId, 'emp_woolies_sandton');
  assert.equal(bundle.success, true);
  assert.ok(bundle.evidenceText.includes('COURT-ADMISSIBLE MSA LEGAL EVIDENCE BUNDLE'));
  assert.ok(bundle.evidenceText.includes('ECTA Act 25 of 2002'));
  assert.ok(bundle.evidenceText.includes(signRes.record.sha256DigitalSignature));

  // 4. WhatsApp Session Engine "MY CONTRACTS" & "EXPORT CONTRACT" Commands
  const sessionEngine = new WhatsAppSessionEngine();
  setClassifiedIntent(sessionEngine, 'SMALL_TALK_GREETING', 'hi');
  await sessionEngine.handleIncomingMessage('emp_woolies_sandton', 'hi');
  setClassifiedAnswer(sessionEngine, 'Sandton', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('emp_woolies_sandton', 'Sandton');
  setClassifiedAnswer(sessionEngine, 'Woolworths Manager', 'user-onboarding');
  await sessionEngine.handleIncomingMessage('emp_woolies_sandton', 'Woolworths Manager');

  // Seed contract into session engine contract engine map
  sessionEngine.contractEngine.acceptedContracts.set(signRes.contractId, signRes.record);

  const listScreen = await sessionEngine.handleIncomingMessage('emp_woolies_sandton', '', 'view_my_contracts');
  assert.ok(listScreen.text.includes('Signed Legal Contracts'));
  assert.ok(listScreen.text.includes(signRes.contractId));

  const exportScreen = await sessionEngine.handleIncomingMessage('emp_woolies_sandton', `EXPORT CONTRACT ${signRes.contractId}`);
  assert.match(exportScreen.text, /couldn’t safely understand|could not safely understand|not fully sure I understood/i);
  assert.doesNotMatch(exportScreen.text, /COURT-ADMISSIBLE MSA LEGAL EVIDENCE BUNDLE|102\.165\.20\.1/, 'raw free text cannot invoke a private contract export');

  const otherEmployerSession = new WhatsAppSessionEngine();
  setClassifiedIntent(otherEmployerSession, 'SMALL_TALK_GREETING', 'hi');
  await otherEmployerSession.handleIncomingMessage('emp_other_company', 'hi');
  setClassifiedAnswer(otherEmployerSession, 'Cape Town', 'user-onboarding');
  await otherEmployerSession.handleIncomingMessage('emp_other_company', 'Cape Town');
  setClassifiedAnswer(otherEmployerSession, 'Other Employer', 'user-onboarding');
  await otherEmployerSession.handleIncomingMessage('emp_other_company', 'Other Employer');
  otherEmployerSession.contractEngine.acceptedContracts.set(signRes.contractId, signRes.record);
  const crossEmployerExport = await otherEmployerSession.handleIncomingMessage(
    'emp_other_company', `EXPORT CONTRACT ${signRes.contractId}`
  );
  assert.ok(!crossEmployerExport.text.includes('COURT-ADMISSIBLE MSA LEGAL EVIDENCE BUNDLE'));
  assert.match(crossEmployerExport.text, /couldn’t safely understand|could not safely understand|not fully sure I understood/i);
});

test('45. Flight concierge never fabricates payment links or booking confirmations', async () => {
  const sessionEngine = new WhatsAppSessionEngine();
  assert.equal(sessionEngine.flightsLive, false);
  const response = await sessionEngine.processConciergePaymentWebhook({
    reference: 'paystack_concierge_fake_27845555555',
    amountCents: 130000,
    gateway: 'PAYSTACK',
    isSuccess: true
  });
  assert.equal(response.type, 'FLIGHTS_NOT_LIVE');
  assert.match(response.text, /not switched on yet/i);
});

test('46. Flight concierge remains unavailable until real integrations are connected', async () => {
  const sessionEngine = new WhatsAppSessionEngine();
  sessionEngine.flightsLive = true; // even an accidental feature-flag change cannot fake payment evidence
  const response = await sessionEngine.processConciergePaymentWebhook({
    reference: 'paystack_concierge_fake_27849990000',
    amountCents: 130000,
    gateway: 'PAYSTACK',
    isSuccess: true
  });
  assert.equal(response.type, 'FLIGHTS_NOT_LIVE');
  assert.match(response.text, /not switched on yet/i);
});

test('47. Travel prototype fails closed without verified provider connections', async () => {
  const aeronology = new AeronologyAdapter();
  const checkin = new CheckinAdapter();
  const tripManager = new TripManagementEngine(aeronology, new SAApiStackManager());
  const search = await tripManager.searchMultiAirlineFlights({ origin: 'JNB', destination: 'CPT' });
  assert.equal(search.success, false);
  assert.equal(search.code, 'AERONOLOGY_NOT_CONFIGURED');
  assert.equal(search.executed, false);
  const checkIn = await tripManager.executeAutoCheckIn({ pnr: 'PNR-REAL', passengerLastName: 'Mokoena' });
  assert.equal(checkIn.success, false);
  assert.equal(checkIn.code, 'CHECKIN_NOT_CONFIGURED');
  const ground = await tripManager.arrangeGroundTransfer();
  assert.equal(ground.status, 'SERVICE_RETIRED');
  const hotel = await tripManager.executeHotelReconfirmation({ hotelName: 'Example', bookingRef: 'X' });
  assert.equal(hotel.success, false);
  const refund = tripManager.calculateFareRefundRules({ originalFareCents: 100000 });
  assert.equal(refund.code, 'OUT_OF_SCOPE');
  const invoice = tripManager.generateTaxInvoice({ invoiceNumber: 'INV-1' });
  assert.equal(invoice.success, false);
  assert.equal(invoice.code, 'NOT_CONFIGURED');
  const disruption = await tripManager.checkDisruptionAndAutoRebook({ pnr: 'PNR-REAL' });
  assert.equal(disruption.success, false);
  assert.equal(disruption.autoRebooked, false);
  const passport = tripManager.validatePassportAndVisaRules({ nationality: 'ZA' });
  assert.equal(passport.isValid, null);
  assert.equal(passport.verified, false);
});

test('48. Flight booking and check-in require real provider receipts', async () => {
  const aeronology = new AeronologyAdapter();
  const checkin = new CheckinAdapter();
  const issuer = new FlightIssuer(aeronology, checkin);
  const worker = new CheckinWorker(issuer, checkin);
  const changer = new FlightChangeHandler(issuer, aeronology);
  const monitor = new FlightDisruptionMonitor(issuer, aeronology);
  const noApproval = await issuer.processAndIssueTicket({ offerId: 'offer-1', passengerDetails: { firstName: 'Test', lastName: 'Passenger' } });
  assert.equal(noApproval.success, false);
  assert.equal(noApproval.code, 'APPROVAL_OR_PAYMENT_MISSING');
  const noProvider = await issuer.processAndIssueTicket({ offerId: 'offer-1', passengerDetails: { firstName: 'Test', lastName: 'Passenger' }, paymentReference: 'verified-payment-ref', approved: true });
  assert.equal(noProvider.success, false);
  assert.equal(noProvider.code, 'AERONOLOGY_NOT_CONFIGURED');
  assert.equal(issuer.storedPnrs.size, 0);
  const batch = await worker.runScheduledCheckinBatch();
  assert.equal(batch.processedBatchSize, 0);
  assert.equal(batch.checkedInCount, 0);
  const webhook = await checkin.receiveBoardingPassWebhook({ pnr: 'PNR-FAKE' });
  assert.equal(webhook.success, false);
  assert.equal(webhook.code, 'WEBHOOK_VERIFICATION_NOT_CONFIGURED');
  const change = await changer.processFlightChangeRequest({ pnr: 'PNR-FAKE', newDepartureDate: '2027-01-01' });
  assert.equal(change.success, false);
  assert.equal(change.code, 'PNR_NOT_FOUND');
  const disruption = await monitor.checkFlightDisruptionAndAutoRebook('PNR-FAKE');
  assert.equal(disruption.success, false);
  assert.equal(disruption.autoRebooked, false);
});
test('49. Verification of the 15 Heavyweight Request Render Shapes', async () => {
  const sessionEngine = new WhatsAppSessionEngine();
  const waId = '27829990000';

  const requests = [
    { name: 'Request 1: Import 500 phone cases from China', input: 'Import 500 phone cases from China' },
    { name: 'Request 2: Landlord/geyser/deposit/legal', input: 'Landlord refusing to fix geyser and threatening deposit' },
    { name: 'Request 3: SASSA/water bill/indigent', input: 'SASSA SRD grant status and water bill indigent relief' },
    { name: 'Request 4: CIPC + VAT201 + bank + invoicing', input: 'CIPC company registration, VAT201, bank account, and invoicing' },
    { name: 'Request 5: Medical aid PMB rejection + HPCSA + CMS', input: 'Medical aid PMB rejection appeal to CMS and HPCSA' },
    { name: 'Request 6: Code 14 job + CV + Z83', input: 'Code 14 driver job with ATS CV and Z83 form' },
    { name: 'Request 7: Rooibos export to Germany', input: 'Rooibos export to Germany phytosanitary permit' },
    { name: 'Request 8: CASP grant + borehole + offtake', input: 'CASP grant application for borehole and offtake agreement' },
    { name: 'Request 9: Flight + hotel + car hire + check-in', input: 'Flight, hotel, car hire, and check-in bundle' },
    { name: 'Request 10: Unfair dismissal + CCMA + UIF', input: 'Unfair dismissal CCMA LRA 7.11 and UIF claim' },
    { name: 'Request 11: Used iPhone + escrow + courier + PIN', input: 'Used iPhone purchase with escrow hold and PIN' },
    { name: 'Request 12: Tshwane rates dispute + valuation + fines', input: 'Tshwane rates dispute valuation objection and fines' },
    { name: 'Request 13: 10-member stokvel + 1:1 payouts', input: '10-member stokvel rotation payouts' },
    { name: 'Request 14: Slack + HR email + eFiling download', input: 'Slack notification, HR email, and eFiling download' },
    { name: 'Request 15: Facebook + R45k FNB invoice + 500 suppliers', input: 'Facebook post R45k FNB invoice to 500 suppliers' }
  ];

  for (const req of requests) {
    const res = await sessionEngine.processHeavyweightRuleBookRequest(waId, req.input, {}, { name: 'Test User' });
    assert.equal(res, null, `${req.name} cannot enter a legacy scenario without a matching universal AI classification`);
  }
});

test('53. 50 Complex User Requests Acceptance Matrix across 10 Categories', async () => {
  const sessionEngine = new WhatsAppSessionEngine();
  const waId = '27829990000';

  const testPhrases = [
    // Category 1
    'Import 500 phone cases from China with customs tariff code and landed cost',
    'Export 20 tons of macadamia nuts to Rotterdam with EUR.1 certificate and phytosanitary permit',
    'Clear 10 containers of solar panels at Durban Port with SARS EDI customs declaration',
    'Cross-border road transport SAD 500 for mining machinery to Zambia',
    'SARS Customs rebate registration for manufacturing textiles under Schedule 3',

    // Category 2
    'File CCMA LRA 7.11 case within 30 days for unfair dismissal with proof of service affidavit',
    'Rental Housing Tribunal complaint against landlord withholding deposit and geyser repair',
    'Municipal rates valuation objection to City of Tshwane under Section 49',
    'High Court eviction defense under PIE Act Section 4 with Notice of Intention to Defend',
    'Building plan objection to City of Joburg under Town Planning Scheme',

    // Category 3
    'SASSA SRD R370 grant appeal to ITSAA tribunal for stopped grant and back-pay',
    'Application for municipal indigent water and electricity subsidy in Joburg',
    'Apply for SASSA Child Support Grant and Foster Care Grant with Childrens Court order',
    'Apply for SASSA Old Age Pension with means test verification',
    'NSFAS financial aid appeal for university student with SASA Section 39 school fee exemption',

    // Category 4
    'Register Pty Ltd on CIPC BizPortal, open FNB business account, setup invoicing',
    'File CIPC annual returns CoR30.1 and financial accountability supplement FAS',
    'CIPC external company registration CoR17.1 for foreign business',
    'Voluntary liquidation and winding-up CoR40.1 for solvent company',
    'NPO registration with Department of Social Development and Section 18A PBO tax exemption',

    // Category 5
    'Appeal medical aid PMB rejection to Council for Medical Schemes CMS under Section 47',
    'HPCSA specialist referral for second medical opinion on chronic condition',
    'Register traditional health practitioner with THPCA and get flora harvesting permit from DFFE',
    'CMS healthcare broker accreditation Form BR1 under Section 65',
    'SABS fire safety compliance certificate for commercial building under SANS 10400-T',

    // Category 6
    'Apply for CASP agricultural infrastructure grant, borehole WULA, and retail offtake',
    'Rooibos tea export phytosanitary certificate and EUR.1 to Germany',
    'Commercial Water Use License Application e-WULAAS Section 21 for farm abstraction',
    'NEMA Environmental Impact Assessment EIA Basic Assessment Report BAR for commercial site',
    'Register livestock identification brand mark with DALRRD and SAPS Stock Theft Unit',

    // Category 7
    'Multi-store KFC and Shoprite groceries in single courier delivery in Sandton',
    'Pre-owned iPhone P2P purchase with Paystack escrow hold and 6-digit PIN',
    'Spaza shop bulk FMCG wholesale order from Trade Depot with 1-ton bakkie delivery',
    'Turnkey travel bundle: JNB to CPT flight, Sea Point hotel, Polo car hire, 1Checkin',
    'E-hailing vehicle operating license OLTT application and passenger liability',

    // Category 8
    'Outward integration: post to Slack webhook, send email to HR, download tax clearance from eFiling',
    'Sentinel Security Gate: post my product to Facebook and send email to 500 suppliers with R45k invoice',
    'Solar PV net-metering SSEG grid connection request to City Power with CoC',
    'Cross-border Mukuru cash remittance to Zimbabwe with SADC FinSurv reporting',
    'Government tender bid preparation SBD 4 and CSD verification for Public Works',

    // Category 9
    'Deceased estate reporting to Master of High Court J192 and Letters of Executorship',
    'Rescission of default judgment in High Court and TransUnion credit bureau removal',
    'Antenuptial Contract ANC with Accrual before Notary Public and Deeds Office registration',
    'Property transfer duty clearance certificate TDI on SARS eFiling',
    'SAPS Firearm license renewal SAPS 518a and competency certificate',

    // Category 10
    'Permanent job Code 14 driver in Ekurhuleni with ATS CV builder and Z83 form',
    'SETA Workplace Skills Plan WSP/ATR and learnership grant for 10 learners',
    'Red Seal Electrician trade test ARPL portfolio to QCTO INDLELA center',
    'SACAA commercial drone remote pilot license RPL and ROC operator certificate',
    'PSIRA security business registration S1 form and Grade A clearance'
  ];

  for (let idx = 0; idx < testPhrases.length; idx++) {
    const phrase = testPhrases[idx];
    const res = await sessionEngine.processHeavyweightRuleBookRequest(waId, phrase, {}, { name: 'Test User' });
    assert.equal(res, null, `Request ${idx + 1} cannot enter a legacy scenario without a matching universal AI classification`);
  }
});

test('52. Verification of 15 Additional Complex Request Flows (Requests 61-75)', async () => {
  const sessionEngine = new WhatsAppSessionEngine();
  const waId = '27829990000';

  const requests = [
    { name: 'Request 61: CCMA Section 189 Retrenchment Consultation & Severance Dispute', input: 'Section 189 retrenchment consultation severance dispute' },
    { name: 'Request 62: CIPC Annual Return Submission & Deregistration Penalty Relief', input: 'CIPC annual return deregistration reinstatement FAS' },
    { name: 'Request 63: Municipal Property Rates Clearance Certificate (RCC) for Transfer', input: 'Municipal property rates clearance certificate RCC transfer' },
    { name: 'Request 64: SAPS Firearm License Renewal & Competency Certificate', input: 'SAPS firearm license renewal competency certificate' },
    { name: 'Request 65: SARS Provisional Tax IRP6 Submission & Penalty Relief', input: 'SARS IRP6 provisional tax return period 2' },
    { name: 'Request 66: Estate Agency Affairs Board (EAAB/PPRA) Fidelity Fund Certificate', input: 'PPRA fidelity fund certificate renewal FFC' },
    { name: 'Request 67: Department of Home Affairs Critical Skills Work Visa', input: 'DHA critical skills work visa SAQA' },
    { name: 'Request 68: Driving License Renewal Slot Booking & Eye Test Certificate', input: 'NaTIS driving license renewal slot eye test' },
    { name: 'Request 69: National Bargaining Council Dispute & Main Agreement Compliance', input: 'Bargaining council dispute main agreement exemption' },
    { name: 'Request 70: Home Affairs Birth Certificate Amendment & Paternity Rectification', input: 'DHA birth certificate amendment paternity DNA' },
    { name: 'Request 71: Corporate Insolvency Liquidation & Voluntary Winding-Up (CoR40.1)', input: 'Insolvency voluntary liquidation CoR40.1 winding-up' },
    { name: 'Request 72: SASSA Primary Caregiver Grant Transfer', input: 'SASSA caregiver transfer primary caregiver' },
    { name: 'Request 73: Municipal Building Fire Safety Certificate & Emergency Plan', input: 'Municipal fire safety certificate SANS 10400-T' },
    { name: 'Request 74: Department of Agriculture Animal Identification Brand Registration', input: 'DALRRD animal brand livestock registration' },
    { name: 'Request 75: SARS EMP501 Employer Paye Reconciled Declaration', input: 'SARS EMP501 employer PAYE reconciliation' }
  ];

  for (const req of requests) {
    const res = await sessionEngine.processHeavyweightRuleBookRequest(waId, req.input, {}, { name: 'Test User' });
    assert.equal(res, null, `${req.name} cannot enter a legacy scenario without a matching universal AI classification`);
  }
});

test('51. Verification of 30 Additional Complex Request Flows (Requests 31-60)', async () => {
  const sessionEngine = new WhatsAppSessionEngine();
  const waId = '27829990000';

  const requests = [
    { name: 'Request 31: Government Tender Submission & CSD Verification', input: 'Government tender bid submission CSD verification' },
    { name: 'Request 32: Prospecting Right & Mining Permit Application', input: 'DMRE section 27 mining permit prospecting right' },
    { name: 'Request 33: CIDB Contractor Registration & Grading Upgrade', input: 'CIDB contractor grading upgrade 4GB CE' },
    { name: 'Request 34: SARS Tax Audit Defense & Voluntary Disclosure Program (VDP)', input: 'SARS tax audit response VDP affidavit' },
    { name: 'Request 35: Liquor License Application & Provincial Board Hearing', input: 'Provincial liquor license board application' },
    { name: 'Request 36: Estate Late Deceased Estate & Master of High Court Reporting', input: 'Estate late deceased estate reporting master of the high court' },
    { name: 'Request 37: CCMA Arbitration & Formal Rescission Application', input: 'CCMA arbitration rule 31 rescission application' },
    { name: 'Request 38: SASSA Disability Grant Medical Assessment Appeal', input: 'SASSA disability grant medical assessment appeal' },
    { name: 'Request 39: Municipal Water Connection & Excessive Billing Dispute', input: 'Municipal water connection high water bill dispute' },
    { name: 'Request 40: SARS Import/Export Customs Trader Registration', input: 'SARS customs trader DA 185 exporter code' },
    { name: 'Request 41: Property Transfer Duty Clearance & SARS eFiling TDI', input: 'Property transfer duty clearance SARS TDI' },
    { name: 'Request 42: Artisan QCTO Red Seal Trade Test Registration', input: 'Artisan QCTO red seal trade test ARPL' },
    { name: 'Request 43: Commercial Agribusiness Crop Offtake & Harvest Insurance', input: 'Agribusiness crop offtake harvest insurance' },
    { name: 'Request 44: SACAA Commercial Drone Remote Pilot License (RPL) & ROC', input: 'SACAA commercial drone license RPL ROC' },
    { name: 'Request 45: Private Security Industry (PSIRA) Business Registration', input: 'PSIRA security company registration' },
    { name: 'Request 46: Cross-Border Transit Permit & SADC Freight Customs Clearance', input: 'SADC cross-border freight transit permit C-BRTA' },
    { name: 'Request 47: SASSA Foster Child & Child Support Grant Application', input: 'SASSA foster child grant child support grant' },
    { name: 'Request 48: NPO / NPC Non-Profit Organization Registration & Section 18A Tax', input: 'NPO registration section 18a tax exemption' },
    { name: 'Request 49: Commercial Water Use License Application (WULA) & DWS Permit', input: 'Commercial water use license WULA DWS permit' },
    { name: 'Request 50: Environmental Impact Assessment (EIA) & NEMA Clearance', input: 'NEMA environmental impact assessment EIA BAR' },
    { name: 'Request 51: Municipal Zoning & Land Use Town Planning Scheme', input: 'Municipal SPLUMA zoning town planning scheme' },
    { name: 'Request 52: National Credit Regulator (NCR) Credit Provider Registration', input: 'NCR credit provider registration section 40' },
    { name: 'Request 53: Medical Scheme Registration & CMS Broker Accreditation', input: 'CMS broker accreditation medical scheme section 65' },
    { name: 'Request 54: SASSA Old Age Pension & War Veterans Grant', input: 'SASSA old age pension grant means test' },
    { name: 'Request 55: High Court Antenuptial Contract (ANC) & Notarial Execution', input: 'High Court antenuptial ANC contract notarial' },
    { name: 'Request 56: Export Credit Insurance & ECIC Guarantee', input: 'ECIC export credit insurance risk cover' },
    { name: 'Request 57: SASSA Care Dependency Grant Application', input: 'SASSA care dependency grant child disability' },
    { name: 'Request 58: SARS Secondary Tax Exemption & Double Taxation Agreement (DTA)', input: 'SARS double taxation DTA exemption declaration' },
    { name: 'Request 59: Municipal Electrical Substation Connection & Bulk Supply', input: 'Municipal bulk electrical connection substation 3-phase' },
    { name: 'Request 60: High Court Motion for Rescission of Judgment & Credit Bureau Removal', input: 'High Court rescission of judgment credit judgment removal' }
  ];

  for (const req of requests) {
    const res = await sessionEngine.processHeavyweightRuleBookRequest(waId, req.input, {}, { name: 'Test User' });
    assert.equal(res, null, `${req.name} cannot enter a legacy scenario without a matching universal AI classification`);
  }
});

test('50. Verification of 15 Additional Complex Request Flows (Requests 16-30)', async () => {
  const sessionEngine = new WhatsAppSessionEngine();
  const waId = '27829990000';

  const requests = [
    { name: 'Request 16: Home Renovation CAD & Municipal Plan Approval', input: 'Home renovation architectural CAD drafting and plan approval' },
    { name: 'Request 17: One-Tap Commercial Insurance Policy & Claim', input: 'Commercial property insurance policy schedule and claim' },
    { name: 'Request 18: Foreign Business Formation in SA & FinSurv Direct Investment', input: 'Foreign business formation and FinSurv direct investment clearance' },
    { name: 'Request 19: Creator Content Licensing, SAMRO & Copyright', input: 'Creator content licensing SAMRO registration and copyright' },
    { name: 'Request 20: Corporate Compliance Calendar, COIDA & BBBEE Certificate', input: 'Corporate compliance calendar COIDA return of earnings and BBBEE' },
    { name: 'Request 21: SETA Learnership Grant & Work Experience Coordination', input: 'SETA learnership grant application and WSP' },
    { name: 'Request 22: Traditional Health Practitioner Registration & Plant Conservation Permit', input: 'Traditional practitioner registration and herbal plant permit' },
    { name: 'Request 23: Public Transport Commuter Subsidy & Taxi Rank Route Association', input: 'Public transport taxi rank route operating license' },
    { name: 'Request 24: Vehicle Finance Approval, TransUnion Credit Score & Dealer Licensing', input: 'Vehicle finance pre-approval TransUnion credit score' },
    { name: 'Request 25: Spaza Shop Bulk FMCG Consortium Sourcing & Direct Delivery', input: 'Spaza shop bulk FMCG consortium order' },
    { name: 'Request 26: Solar PV Net-Metering Registration & Municipal Grid Feed-In', input: 'Solar PV net-metering grid feed-in application' },
    { name: 'Request 27: High Court Civil Summons & Eviction Order Defense', input: 'High Court summons unlawful eviction defense' },
    { name: 'Request 28: School Exemption Subsidy & National Student Financial Aid (NSFAS) Appeal', input: 'NSFAS appeal and school exemption subsidy' },
    { name: 'Request 29: Cross-Border Remittance, SADC Customs & Mukuru Transfer', input: 'Cross-border Mukuru cash remittance' },
    { name: 'Request 30: E-Hailing Fleet Vehicle Operator License & OLTT Permit Application', input: 'E-hailing Bolt permit operating license' }
  ];

  for (const req of requests) {
    const res = await sessionEngine.processHeavyweightRuleBookRequest(waId, req.input, {}, { name: 'Test User' });
    assert.equal(res, null, `${req.name} cannot enter a legacy scenario without a matching universal AI classification`);
  }
});

test('NSFAS and CCMA enter only through their classified service routes', () => {
  const engine = new WhatsAppSessionEngine();
  const nsfasRequest = 'my nsfas allowance never came, what now';
  const built = buildOrchestrationTasks({
    tasks: [{ intent: 'NSFAS', summary: 'NSFAS allowance enquiry', evidence: nsfasRequest, entities: {}, missing: [], confidence: 0.98 }]
  });
  assert.equal(built.length, 1);
  assert.equal(built[0].route.dispatch, 'NSFAS_FLOW');
  setClassifiedIntent(engine, 'NSFAS', nsfasRequest);
  assert.equal(engine.processHeavyweightRuleBookRequest('27829990000', nsfasRequest, {}, { name: 'Busani' }), null,
    'NSFAS must not enter through the legacy heavyweight router');

  const ccmaRequest = 'Unfair dismissal CCMA LRA 7.11 and UIF claim';
  setClassifiedIntent(engine, 'LEGAL_HELP', ccmaRequest);
  const ccma = engine.processHeavyweightRuleBookRequest('27829990000', ccmaRequest, {}, { name: 'B' });
  assert.equal(ccma?.type, 'HEAVYWEIGHT_GUIDE');
  assert.ok(ccma.finalRenderText.includes('official provider connection is not live yet'));
  assert.doesNotMatch(ccma.finalRenderText, /referred|lodged|submitted/i);
});

test('Configured provider adapters are not marked active before a verified response', () => {
  const configured = new SAApiStackManager({ adapters: { flash: { queryPrepaid: async () => ({ status: 'QUOTE', verified: false, priceCents: 1234 }) } } });
  const status = configured.getIntegrationStatus('flash');
  assert.equal(status.active, false);
  assert.equal(status.status, 'CONFIGURED_UNVERIFIED');
});


test('Heavyweight government and housing adapters are declared but fail closed', async () => {
  const manager = new SAApiStackManager();
  const cases = [
    ['dha', () => manager.queryHomeAffairs({ service: 'passport' })],
    ['sassa', () => manager.querySassa({ grant: 'SRD' })],
    ['sars', () => manager.querySars({ task: 'tax-clearance' })],
    ['cipc', () => manager.queryCipc({ task: 'annual-return' })],
    ['rht', () => manager.queryRentalHousingTribunal({ province: 'Gauteng' })],
    ['municipal', () => manager.queryMunicipalService({ municipality: 'Johannesburg' })],
    ['etenders', () => manager.queryGovernmentTenders({ category: 'supplies' })]
  ];
  for (const [id, invoke] of cases) {
    assert.equal(manager.getIntegrationStatus(id).active, false);
    const result = await invoke();
    assert.equal(result.status, 'DECLARED_NOT_CONNECTED');
    assert.equal(result.executed, false);
  }
});

test('Heavyweight adapters reject unverified provider data and accept explicitly verified responses', async () => {
  const manager = new SAApiStackManager({
    adapters: {
      sassa: { queryGrantStatus: async () => ({ status: 'APPROVED', verified: false, grantAmount: 370 }) },
      cipc: { queryCompanyOrFiling: async () => ({ status: 'RECEIVED', verified: true, receipt: 'provider-receipt-1', verification: { providerRequestId: 'req-123', checkedAt: '2026-12-08T16:00:00Z', sourceUrl: 'https://www.cipc.co.za/' } }) }
    }
  });
  const unverified = await manager.querySassa({ grant: 'SRD' });
  assert.equal(unverified.status, 'UNVERIFIED_PROVIDER_RESPONSE');
  assert.equal(unverified.executed, false);
  const verified = await manager.queryCipc({ task: 'annual-return' });
  assert.equal(verified.executed, true);
  assert.equal(verified.provider, 'Companies and Intellectual Property Commission');
  assert.equal(verified.receipt, 'provider-receipt-1');
  assert.equal(manager.getIntegrationStatus('cipc').status, 'LIVE_VERIFIED');
  assert.equal(manager.getIntegrationStatus('cipc').active, true);
});

test('A verified flag alone cannot activate a provider without traceable source evidence', async () => {
  const manager = new SAApiStackManager({
    adapters: { dha: { queryService: async () => ({ status: 'APPOINTMENT_CONFIRMED', verified: true }) } }
  });
  const result = await manager.queryHomeAffairs({ service: 'passport' });
  assert.equal(result.status, 'UNVERIFIED_PROVIDER_RESPONSE');
  assert.equal(result.executed, false);
  assert.equal(manager.getIntegrationStatus('dha').active, false);
  assert.equal(manager.getIntegrationStatus('dha').status, 'CONFIGURED_UNVERIFIED');
});


test('Pending KFC area prompt cannot consume a separately classified trades request', async () => {
  const sessionEngine = new WhatsAppSessionEngine();
  const waId = '27840000091';
  await sessionEngine.onboardingEngine.saveUserProfile(waId, { name: 'Test User', address: 'Sandton, Johannesburg' });
  setClassifiedIntent(sessionEngine, 'SMALL_TALK_GREETING', 'hi');
  await sessionEngine.handleIncomingMessage(waId, 'hi');
  await sessionEngine.handleIncomingMessage(waId, 'Sandton');
  await sessionEngine.handleIncomingMessage(waId, 'Kagiso');
  const userSession = await sessionEngine.getSession(waId);
  delete userSession.activeAddress;
  await sessionEngine.saveSession(waId, userSession);

  sessionEngine._lastAiInterpretation = {
    text: 'Kfc',
    result: { ok: true, interpretation: { tasks: [{
      intent: 'FOOD_GROCERY_ORDER', summary: 'Order from KFC', evidence: 'Kfc', confidence: 0.96
    }] } }
  };
  sessionEngine.aiInterpreter = async () => sessionEngine._lastAiInterpretation.result;
  const kfcPrompt = await sessionEngine.handleIncomingMessage(waId, 'Kfc');
  assert.match(kfcPrompt.text, /which suburb and city/i);
  const pending = await sessionEngine.getSession(waId);
  assert.equal(pending.pendingPublicRestaurantBrand, 'kfc');

  const message = 'I need someone to fix a leaking tap';
  sessionEngine._lastAiInterpretation = {
    text: message,
    result: {
      ok: true,
      interpretation: {
        tasks: [{
          intent: 'TRADES_HIRE',
          summary: 'Hire a plumber to fix a leaking tap',
          evidence: message,
          confidence: 0.96
        }]
      }
    }
  };

  sessionEngine.aiInterpreter = async () => sessionEngine._lastAiInterpretation.result;
  const reply = await sessionEngine.handleIncomingMessage(waId, message);
  assert.equal(reply.type, 'TRADES_PROVIDER_SEARCH_UNAVAILABLE');
  assert.match(reply.text, /verified tradesperson directory/i);
  assert.doesNotMatch(reply.text, /KFC|restaurant|menu|ordering site/i);
  const after = await sessionEngine.getSession(waId);
  assert.equal(after.pendingPublicRestaurantBrand, undefined);
});


test('Deterministic employment choice replies bypass AI only for exact allowed answers', async () => {
  let aiCalls = 0;
  const env = { AI: { run: async () => { aiCalls++; throw new Error('AI must not be called'); } } };
  const context = { activeJourney: { type: 'employment', step: 'availability', answerContract: { type: 'choice', values: ['yes', 'no', 'depends'] } } };

  for (const [message, expected] of [['yes', 'yes'], ['No.', 'no'], ['it depends', 'depends']]) {
    const result = await interpretMessage(env, message, context);
    assert.equal(result.ok, true);
    assert.equal(result.model, 'deterministic-choice');
    assert.deepEqual(result.interpretation.tasks, []);
    assert.deepEqual(result.interpretation.active_journey_response, {
      is_answer: true, evidence: message.trim(), answer_value: expected
    });
  }
  assert.equal(aiCalls, 0);
});

test('Deterministic employment choice matcher never accepts a message with an appended request', async () => {
  let aiCalls = 0;
  const env = { AI: { run: async () => { aiCalls++; return { response: 'not-json' }; } } };
  const context = { activeJourney: { type: 'employment', step: 'availability', answerContract: { type: 'choice', values: ['yes', 'no', 'depends'] } } };
  const result = await interpretMessage(env, 'yes, find me a plumber', context);
  assert.equal(result.ok, false);
  assert.equal(result.interpretation, undefined);
  assert.ok(aiCalls > 0);
});


test('new food request cannot be accepted as an answer to an active employment interview', () => {
  const userText = 'Get khc';
  const context = { activeJourney: { type: 'employment', step: 'WORK_HISTORY_INTERVIEW', currentQuestion: 'Describe your sales cycle.' } };
  const messages = buildMessages(userText, context);
  assert.match(messages[0].content, /Do not force typos, phonetic spellings, slang, abbreviations or short commands into an active interview answer/);
  const result = normalizeInterpretation({
    language: 'en',
    tasks: [{ intent: 'FOOD_GROCERY_ORDER', summary: 'likely KFC order; confirm', evidence: 'khc', entities: {}, missing: ['confirm KFC'], confidence: 0.8 }],
    active_journey_response: { is_answer: true, evidence: userText }
  }, userText, context);
  assert.equal(result.active_journey_response.is_answer, false);
  assert.equal(result.tasks[0].intent, 'FOOD_GROCERY_ORDER');
});

test('ungrounded restaurant guesses require clarification and cannot proceed as a food order', () => {
  const userText = 'Get me fck';
  const result = normalizeInterpretation({
    language: 'en',
    tasks: [{ intent: 'FOOD_GROCERY_ORDER', summary: 'order from KFC', evidence: userText, entities: { store: 'KFC' }, missing: [], confidence: 0.9 }],
    active_journey_response: { is_answer: true, evidence: userText },
    clarifying_question: 'Did you mean KFC?'
  }, userText, { activeJourney: { type: 'employment', currentQuestion: 'Describe your sales cycle.' } });
  assert.equal(result.active_journey_response.is_answer, false);
  assert.equal(result.groundingClarificationRequired, true);
  assert.equal(result.tasks[0].entities.store, undefined);
  assert.equal(result.clarifying_question, 'Did you mean KFC?');
});

test('drone specialist pilot request remains a new employment task during an active interview', () => {
  const userText = 'Find me a job as a drone specialist pilot';
  const context = { activeJourney: { type: 'employment', step: 'WORK_HISTORY_INTERVIEW', currentQuestion: 'Describe your sales cycle.' } };
  const result = normalizeInterpretation({
    language: 'en',
    tasks: [{ intent: 'JOB_SEEKING', summary: 'find drone specialist pilot vacancies', evidence: userText, entities: {}, missing: [], confidence: 0.95 }],
    active_journey_response: { is_answer: true, evidence: userText }
  }, userText, context);
  assert.equal(result.active_journey_response.is_answer, false);
  assert.equal(result.tasks[0].intent, 'JOB_SEEKING');
});
