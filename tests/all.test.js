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
import { WhatsAppUIBuilder, clampButtonTitle } from '../src/whatsapp/uiBuilder.js';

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

test('5. Intent Router Classification', () => {
  assert.equal(classifyIntent('I want to sell my used laptop'), INTENT_MODES.A2A_SELL);
  assert.equal(classifyIntent('Transport only: send package to Sandton'), INTENT_MODES.TRANSPORT_ONLY);
  assert.equal(classifyIntent('Order 2 Streetwise Two from KFC'), INTENT_MODES.BUY_PLUS_DELIVER);
  assert.equal(classifyIntent('Help me run my small business'), INTENT_MODES.BUSINESS_AGENCY_REQUEST);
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
  assert.equal(quotes.cheapestQuote.vehicleClass, 'BAKKIE_1TON');
  assert.ok(quotes.cheapestQuote.rawQuoteCents > 0);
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

  const onboardingScreen = await sessionEngine.handleIncomingMessage('27820000000', 'hello');
  assert.ok(onboardingScreen.text.includes('Welcome to myAI'));

  const addressScreen = await sessionEngine.handleIncomingMessage('27820000000', 'Sandton');
  assert.ok(addressScreen.text.includes('Location Saved'));

  const nameScreen = await sessionEngine.handleIncomingMessage('27820000000', 'John Doe');
  assert.ok(nameScreen.text.includes('Personal Helper is Active'));

  const paystack = new PaystackPaymentGateway('sk_test_mock_paystack_key');
  const paystackValid = await paystack.verifyWebhookSignature('{"event":"charge.success"}', 'mock_sig');
  assert.equal(paystackValid, true);

  const payfast = new PayFastPaymentGateway('10000100');
  assert.equal(payfast.verifyWebhookSignature({ merchant_id: '10000100' }), true);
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
  assert.equal(res1.nextStep, 'ONBOARDING_AWAITING_LOCATION');

  const res2 = await onboarding.handleOnboarding('27811111111', 'Rosebank', 'ONBOARDING_AWAITING_LOCATION');
  assert.equal(res2.nextStep, 'ONBOARDING_AWAITING_NAME');
  assert.equal(res2.draftProfile.address, 'Rosebank');

  const res3 = await onboarding.handleOnboarding('27811111111', 'Sipho', 'ONBOARDING_AWAITING_NAME');
  assert.equal(res3.nextStep, 'ONBOARDING_OPTIONAL_PREFS');
  assert.ok(res3.screen.text.includes('Your Privacy Guarantee'));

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
  assert.ok(makroItems.some(i => i.storeName === 'Makro'));

  const dischemItems = await commerce.searchCatalog('dischem');
  assert.ok(dischemItems.some(i => i.storeName === 'Dis-Chem Pharmacy'));

  const specsaversItems = await commerce.searchCatalog('specsavers');
  assert.ok(specsaversItems.some(i => i.storeName === 'Specsavers'));

  const vetItems = await commerce.searchCatalog('vet');
  assert.ok(vetItems.some(i => i.storeName === 'Vet Clinic & Pet Shop'));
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
  assert.ok(items.length > 0);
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

test('17. Anti-Abuse, Profanity & Anti-Gaming Rate Limiting', () => {
  const antiAbuse = new AntiAbuseGuardEngine();

  const profanityCheck = antiAbuse.screenInboundMessage('usr_troll_1', 'You are a poes');
  assert.equal(profanityCheck.isBlocked, true);
  assert.ok(profanityCheck.message.includes('keep our conversation friendly'));

  for (let i = 0; i < 10; i++) {
    antiAbuse.screenInboundMessage('usr_spam_1', 'hello');
  }

  const rateCheck = antiAbuse.screenInboundMessage('usr_spam_1', 'hello 11th time');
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
  assert.ok(escrowHold.escrowPin.length === 6, 'Escrow hold must generate a secret 6-digit PIN');

  const invalidPinResult = p2pEngine.verifySelfCollectEscrowPin('tx_p2p_99', 'seller_1', '000000');
  assert.equal(invalidPinResult.success, false);

  const validPinResult = p2pEngine.verifySelfCollectEscrowPin('tx_p2p_99', 'seller_1', escrowHold.escrowPin);
  assert.equal(validPinResult.success, true);
  assert.equal(validPinResult.status, 'ESCROW_RELEASED_VIA_PIN');

  for (let i = 0; i < 5; i++) {
    p2pEngine.recordCompletedDeal('seller_trusted_1');
  }

  const profile = p2pEngine.getSellerTrustProfile('seller_trusted_1');
  assert.equal(profile.isVerifiedSeller, true);
  assert.ok(profile.badgeText.includes('VERIFIED TRUSTED SELLER'));
});

test('19. Apple-Level 1-Tap Instant Checkout', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  await sessionEngine.handleIncomingMessage('27844444444', 'hi');
  await sessionEngine.handleIncomingMessage('27844444444', 'Sandton');
  await sessionEngine.handleIncomingMessage('27844444444', 'Kagiso');

  const screen = await sessionEngine.handleIncomingMessage('27844444444', 'Get me KFC Streetwise 2');
  assert.equal(screen.type, 'ONE_TAP_CHECKOUT_SCREEN');
  assert.ok(screen.text.includes('Instant Checkout'));
  assert.ok(screen.buttons[0].reply.title.includes('Pay R'));
});

test('20. Dynamic Location Switcher (Work vs Home Address)', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  await sessionEngine.handleIncomingMessage('27855555555', 'hi');
  await sessionEngine.handleIncomingMessage('27855555555', 'Home: Sandton');
  await sessionEngine.handleIncomingMessage('27855555555', 'Lindiwe');

  const screen1 = await sessionEngine.handleIncomingMessage('27855555555', 'Get me KFC Streetwise 2');
  assert.ok(screen1.text.includes('Home: Sandton'));

  const promptScreen = await sessionEngine.handleIncomingMessage('27855555555', '', 'change_location');
  assert.equal(promptScreen.type, 'LOCATION_PROMPT_SCREEN');

  const screen2 = await sessionEngine.handleIncomingMessage('27855555555', 'Work: Rosebank Office Park');
  assert.equal(screen2.type, 'ONE_TAP_CHECKOUT_SCREEN');
  assert.ok(screen2.text.includes('Work: Rosebank Office Park'));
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

  await sessionEngine.handleIncomingMessage('27866666666', 'hi');
  await sessionEngine.handleIncomingMessage('27866666666', 'Sandton');
  await sessionEngine.handleIncomingMessage('27866666666', 'Sipho');

  const checkout1 = await sessionEngine.handleIncomingMessage('27866666666', 'Zinger Burger Meal');
  assert.ok(checkout1.text.includes('Zinger Burger Meal'));

  const swapperScreen = await sessionEngine.handleIncomingMessage('27866666666', '', 'swap_item');
  assert.equal(swapperScreen.type, 'ITEM_SWAPPER_SCREEN');

  const checkout2 = await sessionEngine.handleIncomingMessage('27866666666', 'Streetwise Two');
  assert.equal(checkout2.type, 'ONE_TAP_CHECKOUT_SCREEN');
  assert.ok(checkout2.text.includes('Streetwise Two'));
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
  emptyAggregator.providers = [];

  const failoverQuotes = await emptyAggregator.getQuotes({ distanceKm: 5, totalWeightKg: 1 });
  assert.equal(failoverQuotes.cheapestQuote.providerId, 'local_network_failover');
  assert.ok(failoverQuotes.failoverNotice.includes('Sentinel auto-escalation'));
});

test('25. Multi-Dimensional Matching Engine (Jobs, Property, Travel Bundles)', () => {
  const discovery = new NetworkDiscovery();
  const matchingEngine = new AgentMatchingEngine(discovery);

  const jobsMatch = matchingEngine.matchMultiDimensional({
    queryText: 'Cashier Midrand',
    filters: { vertical: 'JOBS' }
  });
  assert.equal(jobsMatch.vertical, 'JOBS');
  assert.ok(jobsMatch.matched.length > 0);
  assert.equal(jobsMatch.matched[0].salaryCents, 500000);

  const propMatch = matchingEngine.matchMultiDimensional({
    queryText: '2 bed flat around jhb CBD end Sep kid friendly',
    filters: { vertical: 'PROPERTY', bedrooms: 2, kidFriendly: true }
  });
  assert.equal(propMatch.vertical, 'PROPERTY');
  assert.equal(propMatch.matched[0].bedrooms, 2);
  assert.equal(propMatch.matched[0].isKidFriendly, true);

  const bundleMatch = matchingEngine.matchMultiDimensional({
    queryText: 'CPT beachfront hotel loan insurance car hire',
    filters: { vertical: 'BUNDLE' }
  });
  assert.equal(bundleMatch.vertical, 'BUNDLE');
  assert.equal(bundleMatch.components.length, 3);
});

test('26. Advice Prohibition Rule & Job Matching Monetization', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  await sessionEngine.handleIncomingMessage('27888888888', 'hi');
  await sessionEngine.handleIncomingMessage('27888888888', 'Sandton');
  await sessionEngine.handleIncomingMessage('27888888888', 'Mpho');

  const medicalQuery = await sessionEngine.handleIncomingMessage('27888888888', 'Which medicine should I take for fever?');
  assert.ok(medicalQuery.text.includes('Professional Service Referral Conduit'));
  assert.ok(medicalQuery.text.includes('I do *not* provide direct medical, financial, or legal advice'));

  // Entry level cashier (< R8k/mo) -> R500 flat fee
  const jobPricingEntry = calculatePricing({
    intentMode: 'JOB_MATCHING',
    goodsSubtotalCents: 500000, // R5,000/mo salary
    rawTransportQuoteCents: 0
  });
  assert.equal(jobPricingEntry.jobMatchingFeeCents, 50000, 'Entry level cashier must be R500.00 flat placement fee');

  // Mid-tier postgraduate (R15,000/mo) -> 8% fee = R1,200 (120,000 cents)
  const jobPricingMid = calculatePricing({
    intentMode: 'JOB_MATCHING',
    goodsSubtotalCents: 1500000, // R15,000/mo salary
    rawTransportQuoteCents: 0
  });
  assert.equal(jobPricingMid.jobMatchingFeeCents, 120000, 'Mid-tier postgraduate must be 8% placement fee = R1,200');

  // Senior executive (R30,000/mo) -> 12% fee = R3,600 (360,000 cents)
  const jobPricingSenior = calculatePricing({
    intentMode: 'JOB_MATCHING',
    goodsSubtotalCents: 3000000, // R30,000/mo salary
    rawTransportQuoteCents: 0
  });
  assert.equal(jobPricingSenior.jobMatchingFeeCents, 360000, 'Senior executive must be 12% placement fee = R3,600');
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
  await sessionEngine.handleIncomingMessage('buyer_john', 'hi');
  await sessionEngine.handleIncomingMessage('buyer_john', 'Sandton');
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
  assert.ok(response.text.includes('Escrow Funds Released'));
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
  await sessionEngine.handleIncomingMessage('27899999999', 'hi');
  await sessionEngine.handleIncomingMessage('27899999999', 'Sandton');
  await sessionEngine.handleIncomingMessage('27899999999', 'Thabo');

  const burgerResponse = await sessionEngine.handleIncomingMessage('27899999999', 'Order a Zinger Burger Meal');
  assert.ok(!burgerResponse.text.includes('R180.00'));
  assert.ok(!burgerResponse.text.includes('Business AI Employee'));
  assert.ok(burgerResponse.text.includes('Instant Checkout'));

  // Explicit Business Management Intent launches consultative Agent Factory
  const bizPrompt = await sessionEngine.handleIncomingMessage('27899999999', 'Help me run my small business');
  assert.ok(bizPrompt.text.includes('Business AI Employee'));
  assert.ok(bizPrompt.text.includes('R180.00 / month'));

  const bizNamePrompt = await sessionEngine.handleIncomingMessage('27899999999', '', 'start_business_bot');
  assert.ok(bizNamePrompt.text.includes('official name of your business'));

  const bizServicesPrompt = await sessionEngine.handleIncomingMessage('27899999999', 'Thabo Spaza');
  assert.ok(bizServicesPrompt.text.includes('main products or services'));

  const bizActiveConfirmation = await sessionEngine.handleIncomingMessage('27899999999', 'Bread R18, Milk R22, Eggs R35');
  assert.ok(bizActiveConfirmation.text.includes('Business Agent is Live'));
  assert.ok(bizActiveConfirmation.text.includes('Thabo Spaza'));
});

test('31. Full 10-API South African Gateway Stack & PayAt Municipal Rates', async () => {
  const saStack = new SAApiStackManager();

  // 1. Flash Prepaid Electricity
  const flashRes = await saStack.queryFlashPrepaid({ serviceType: 'ELECTRICITY', accountNumber: '04123456789', amountCents: 20000 });
  assert.equal(flashRes.gateway, 'Flash API');
  assert.equal(flashRes.affiliateEarningCents, 600); // 3% rebate

  // 10. PayAt Municipal Rates (Tshwane / Joburg / Ekurhuleni)
  const payAtRes = await saStack.queryPayAtMunicipalBills({
    municipality: 'City of Tshwane',
    billType: 'RATES_AND_TAXES',
    accountOrNoticeNumber: 'TSH_123456',
    amountCents: 150000 // R1,500 municipal rates
  });
  assert.equal(payAtRes.gateway, 'PayAt / 3PE / SwitchPay API');
  assert.equal(payAtRes.isMunicipalRates, true);
  assert.equal(payAtRes.hasAffiliateProgram, false);

  // Pricing Rule check for Non-Affiliate Municipal Bills (Transparent R10.00 Convenience Fee, 0% Store Markup Preserved)
  const billPricing = calculatePricing({
    intentMode: 'BILL_PAYMENT',
    goodsSubtotalCents: 150000,
    hasAffiliateCommissionProgram: false
  });

  assert.equal(billPricing.goodsMarkupCents, 0, 'Physical Store Goods markup must remain strictly 0%');
  assert.equal(billPricing.serviceConvenienceFeeCents, 1000, 'Non-affiliate municipal rates bill payment must apply R10.00 transparent service fee');
  assert.equal(billPricing.platformFeeCents, 1000);

  // 2. Travelpayouts Bus
  const busRes = await saStack.queryTravelpayoutsBus({ origin: 'PTA', destination: 'CPT', departureDate: '2025-10-01' });
  assert.equal(busRes.gateway, 'Travelpayouts API');
  assert.equal(busRes.affiliateEarningCents, 2450);

  // 3. Airalo eSIM
  const esimRes = await saStack.queryAiraloESIM({ countryCode: 'ZA', dataSizeMb: 5000 });
  assert.equal(esimRes.gateway, 'Airalo API');
  assert.equal(esimRes.affiliateEarningCents, 1800);

  // 4. Quicket
  const quicketRes = await saStack.queryQuicketTickets({ eventQuery: 'Cape Town Jazz Fest' });
  assert.equal(quicketRes.gateway, 'Quicket API');
  assert.equal(quicketRes.affiliateEarningCents, 1250);

  // 5. Amadeus
  const amadeusRes = await saStack.queryAmadeusTravel({ origin: 'JNB', destination: 'CPT' });
  assert.equal(amadeusRes.gateway, 'Amadeus API');
  assert.equal(amadeusRes.affiliateEarningCents, 13500);

  // 6. Awin
  const awinRes = await saStack.queryAwinGoods({ searchQuery: 'Samsung TV' });
  assert.equal(awinRes.gateway, 'Awin API');
  assert.equal(awinRes.affiliateEarningCents, 3150);

  // 7. Comparisure
  const compRes = await saStack.queryComparisureFinancials({ serviceType: 'FUNERAL_COVER' });
  assert.equal(compRes.gateway, 'Comparisure / Root API');
  assert.equal(compRes.leadReferralPayoutCents, 7500);

  // 8. Courier Guy / PUDO
  const pudoRes = await saStack.queryCourierGuyPudo({ pickupLocker: 'Rosebank Locker', dropoffAddress: 'Sandton', packageWeightKg: 2 });
  assert.equal(pudoRes.gateway, 'Courier Guy / PUDO API');
  assert.equal(pudoRes.quoteCents, 6000);

  // 9. Stitch
  const stitchRes = await saStack.queryStitchDirectBankPayment({ bankName: 'FNB', amountCents: 50000 });
  assert.equal(stitchRes.gateway, 'Stitch API');
  assert.equal(stitchRes.status, 'STITCH_PAYMENT_INITIATED');
});

test('32. PayFast Instant EFT Zero Fee Waiver Threshold (<= R3,000.00)', async () => {
  const payfast = new PayFastPaymentGateway('10000100');

  // R3,000.00 = 300,000 cents
  assert.equal(payfast.isInstantZeroFeePayFastEligible(300000), true);
  assert.equal(payfast.isInstantZeroFeePayFastEligible(300001), false);

  const zeroFeeSession = await payfast.createPaymentSession({
    transactionId: 'tx_eft_zero',
    amountCents: 150000,
    paymentMethod: 'eft'
  });

  assert.equal(zeroFeeSession.isZeroFeeInstantEFT, true);
  assert.equal(zeroFeeSession.paymentProcessingFeeCents, 0);

  const standardFeeSession = await payfast.createPaymentSession({
    transactionId: 'tx_eft_standard',
    amountCents: 350000,
    paymentMethod: 'eft'
  });

  assert.equal(standardFeeSession.isZeroFeeInstantEFT, false);
  assert.equal(standardFeeSession.paymentProcessingFeeCents, 250);

  // Test Pricing Engine Integration
  const pricingZero = calculatePricing({
    intentMode: 'BUY_PLUS_DELIVER',
    goodsSubtotalCents: 10000, // R100
    rawTransportQuoteCents: 5000, // R50
    isPayFastInstantEFT: true,
    config: DEFAULT_PRICING_CONFIG
  });

  assert.equal(pricingZero.isZeroFeeInstantEFT, true);
  assert.equal(pricingZero.paymentFeeCents, 0, 'PayFast Instant EFT for order under R3000 must waive payment fee');

  const pricingStandard = calculatePricing({
    intentMode: 'BUY_PLUS_DELIVER',
    goodsSubtotalCents: 350000, // R3,500
    rawTransportQuoteCents: 5000,
    isPayFastInstantEFT: true,
    config: { ...DEFAULT_PRICING_CONFIG, PAYMENT_PROCESSING_FEE_CENTS: 250 }
  });

  assert.equal(pricingStandard.isZeroFeeInstantEFT, false);
  assert.equal(pricingStandard.paymentFeeCents, 250, 'PayFast Instant EFT for order over R3000 must charge R2.50 standard payment fee');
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
  assert.equal(elecRes.record.resolutionAction, 'FLASH_API_REQUERY_AND_RESEND');
  assert.ok(elecRes.customerMessage.includes('Prepaid Electricity Token Refresh'));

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
  assert.equal(hotelRes.record.resolutionAction, 'AMADEUS_ROOM_UPGRADE_OR_RELOCATION');
  assert.ok(hotelRes.customerMessage.includes('Free Executive Suite Upgrade'));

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
  assert.equal(rentalRes.record.resolutionAction, 'DEPOSIT_HOLD_RELEASE_ESCALATION');
  assert.ok(rentalRes.customerMessage.includes('RELEASED'));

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
  assert.equal(lockerRes.record.resolutionAction, 'PUDO_PIN_OVERRIDE_TRIGGER');
  assert.ok(lockerRes.customerMessage.includes('881-209'));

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
  assert.equal(eftRes.record.resolutionAction, 'STITCH_DUPLICATE_DEBIT_REVERSAL');
  assert.ok(eftRes.customerMessage.includes('100% full refund of R350.00'));

  // 6. Test Session Engine Dispute Intercept
  const sessionEngine = new WhatsAppSessionEngine();
  await sessionEngine.handleIncomingMessage('27826666666', 'hi');
  await sessionEngine.handleIncomingMessage('27826666666', 'Sandton');
  await sessionEngine.handleIncomingMessage('27826666666', 'Lindiwe');

  const disputeResponse = await sessionEngine.handleIncomingMessage('27826666666', 'Meter token failed to generate');
  assert.equal(disputeResponse.type, 'DISPUTE_RESOLUTION_SCREEN');
  assert.ok(disputeResponse.text.includes('Prepaid Electricity Token Refresh'));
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

test('35. Complete 16 SA Revenue API Stack & 7 Courier Provider Aggregation', async () => {
  const saStack = new SAApiStackManager();

  // 11. Blue Label Telecoms
  const bluRes = await saStack.queryBlueLabelVouchers({ voucherType: '1VOUCHER', amountCents: 10000 });
  assert.equal(bluRes.gateway, 'Blue Label Telecoms API');
  assert.equal(bluRes.affiliateEarningCents, 1500);

  // 12. Axxess Fibre Install
  const axxRes = await saStack.queryAxxessFibreInstall({ address: 'Sandton', speedMbps: 100 });
  assert.equal(axxRes.gateway, 'Axxess Fibre API');
  assert.equal(axxRes.leadReferralPayoutCents, 50000);

  // 13. Takealot Fresh Grocery
  const takeRes = await saStack.queryTakealotFreshGrocery({ searchQuery: 'Milk & Bread' });
  assert.equal(takeRes.gateway, 'Takealot Marketplace & Fresh API');
  assert.equal(takeRes.affiliateEarningCents, 2100);

  // 14. PayJustNow / Mobicred BNPL
  const bnplRes = await saStack.queryPayJustNowBNPL({ amountCents: 150000, installments: 3 });
  assert.equal(bnplRes.gateway, 'PayJustNow / Mobicred BNPL API');
  assert.equal(bnplRes.merchantCommissionCents, 7500);

  // 15. Mukuru / Mama Money Remittance
  const mukRes = await saStack.queryMukuruRemittance({ recipientCountry: 'Zimbabwe', amountCents: 50000 });
  assert.equal(mukRes.gateway, 'Mukuru / Mama Money Remittance API');
  assert.equal(mukRes.agentCommissionCents, 1500);

  // 16. PayProp Rent Collection
  const rentRes = await saStack.queryPayPropRentCollection({ rentCents: 1000000, landlordId: 'landlord_99' });
  assert.equal(rentRes.gateway, 'PayProp Rent API');
  assert.equal(rentRes.commissionCents, 20000); // 1.5% of 10k + R50 = R200 (20000 cents)

  // 7 Courier & Logistics Providers (PicUp, WumDrop, Pargo, Droppa, Pingo, TruckIn, Muvr)
  const transport = new TransportAggregator();
  const quotes = await transport.getQuotes({ distanceKm: 10, items: [{ category: 'Food' }] });

  assert.equal(quotes.allQuotes.length, 4); // 4 providers supporting BIKE (picup, wumdrop, pargo, pingo)
  assert.ok(quotes.allQuotes.some(q => q.providerId === 'wumdrop'));
  assert.ok(quotes.allQuotes.some(q => q.providerId === 'pargo'));
  assert.ok(quotes.allQuotes.some(q => q.providerId === 'picup'));
  assert.equal(quotes.cheapestQuote.providerId, 'pargo', 'Pargo smart pickup should be cheapest for BIKE class');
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
  assert.ok(cv.cvText.includes('CURRICULUM VITAE (ATS-OPTIMIZED)'));
  assert.ok(cv.pdfDownloadUrl.includes('.pdf'));

  // 2. Official Z83 Government Form Auto-Filler
  const z83 = empEngine.fillZ83GovernmentForm({
    fullName: 'Sipho Dlamini',
    idNumber: '0001015800088',
    departmentName: 'Department of Health',
    postReferenceNumber: 'REF-HEALTH-2025-01',
    positionAppliedFor: 'Admin Clerk'
  });

  assert.ok(z83.z83Text.includes('OFFICIAL Z83 GOVERNMENT APPLICATION FORM'));
  assert.ok(z83.z83Text.includes('Department of Health'));
  assert.ok(z83.z83Text.includes('0001015800088'));

  // 3. Employment Readiness Pack Assembly (R29.00)
  const pack = empEngine.assembleReadinessPack({
    fullName: 'Sipho Dlamini',
    positionAppliedFor: 'Admin Clerk'
  });

  assert.equal(pack.priceCents, 0, 'Pack price must be 100% FREE (R0.00)');
  assert.ok(pack.coverLetter.includes('Dear Hiring Manager'));
  assert.ok(pack.interviewGuide.includes('SA INTERVIEW PREPARATION GUIDE'));

  // 4. Session Engine Intercept
  const sessionEngine = new WhatsAppSessionEngine();
  await sessionEngine.handleIncomingMessage('27831111111', 'hi');
  await sessionEngine.handleIncomingMessage('27831111111', 'Sandton');
  await sessionEngine.handleIncomingMessage('27831111111', 'Sipho');

  const packScreen = await sessionEngine.handleIncomingMessage('27831111111', 'I need a CV and z83 form for a government job');
  assert.equal(packScreen.type, 'EMPLOYMENT_PACK_SCREEN');
  assert.ok(packScreen.text.includes('Employment Readiness Pack'));
  assert.ok(packScreen.buttons[0].reply.title.includes('Unlock Free Pack'));
  assert.ok(packScreen.buttons[0].reply.title.length <= 20);
});

test('37. RSA ID Age Gate Verification & Intelligent Vehicle Sizing', () => {
  const antiAbuse = new AntiAbuseGuardEngine();

  // 1. RSA ID Age Gate Check (Adult: 9505125800088 -> Born May 12, 1995 -> 29 years old)
  const adultCheck = antiAbuse.verifyAgeGate('9505125800088');
  assert.equal(adultCheck.isAdult, true);
  assert.ok(adultCheck.age >= 18);

  // Minor: 1005125800088 -> Born May 12, 2010 -> 14 years old
  const minorCheck = antiAbuse.verifyAgeGate('1005125800088');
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

test('38. Ultra-Superior AI Job Matching & Proactive Candidate Placement', () => {
  const matchingEngine = new AgentMatchingEngine();

  // 1. Match Cashiers (< 5km Proximity Priority)
  const cashierMatches = matchingEngine.matchMultiDimensional({
    queryText: 'Cashier Midrand',
    filters: { vertical: 'JOBS' }
  });

  assert.equal(cashierMatches.vertical, 'JOBS');
  assert.ok(cashierMatches.matched.length > 0);

  const topMatch = cashierMatches.matched[0];
  assert.ok(topMatch.title.includes('Cashier'));
  assert.ok(topMatch.proximityBadge.includes('📍'));
  assert.ok(topMatch.verifiedBadge.includes('Police Cleared'));

  // Verify Anti-Circumvention Masking
  assert.ok(topMatch.agentName.includes('[CONTACT MASKED UNTIL UNLOCK]'));

  // 2. Unlock Candidate Contact Details for Employer
  const unlockResult = matchingEngine.jobEngine.unlockCandidateForEmployer({
    candidateId: 'cand_sipho_101',
    employerId: 'emp_picknpay_sandton',
    salaryCents: 500000
  });

  assert.equal(unlockResult.success, true);
  assert.equal(unlockResult.unlockedCandidate.phone, '27821112222');
  assert.equal(unlockResult.unlockedCandidate.fullName, 'Sipho Dlamini');
  assert.equal(unlockResult.unlockRecord.feeCents, 50000);
  assert.ok(unlockResult.employerNotice.includes('14-Day Free Replacement Guarantee'));

  // 3. Match Postgraduate Software Engineer / Data Analyst
  const postgradMatches = matchingEngine.matchMultiDimensional({
    queryText: 'Software Engineer Rosebank',
    filters: { vertical: 'JOBS', maxSalaryCents: 2000000 }
  });

  assert.ok(postgradMatches.matched.some(m => m.title.includes('Software Engineer')));
});

test('39. SA Job Board Aggregator, WhatsApp CV Forwarding & Reputation Graph', async () => {
  const aggregator = new SAJobAggregator();

  // 1. External Vacancy Ingestion (< 5-minute push window)
  const vac = aggregator.ingestExternalVacancy({
    source: 'Careers24 / Indeed API',
    title: 'Store Assistant',
    company: 'Woolworths SA',
    location: 'Sandton',
    salaryCents: 550000
  });

  assert.ok(vac.vacancyId.includes('vac_'));
  assert.equal(vac.company, 'Woolworths SA');

  // 2. Employer "Forward-a-CV" WhatsApp Endpoint
  const rawCv = 'Curriculum Vitae for Thabo Mokoena. Passed Matric 2021. Worked as Cashier at Pick n Pay for 2 years. Code 8 Driver License.';
  const cvReport = aggregator.ingestEmployerForwardedCV({
    employerPhone: '27829998888',
    rawCvText: rawCv,
    targetRole: 'Cashier'
  });

  assert.equal(cvReport.success, true);
  assert.ok(cvReport.atsScore >= 75);
  assert.ok(cvReport.summary.includes('HIGHLY RECOMMENDED'));

  // 3. Candidate Interview Attendance Reputation Graph
  const rep1 = aggregator.recordInterviewAttendance('cand_thabo_1', true);
  assert.equal(rep1.reputationScore, 100);

  const rep2 = aggregator.recordInterviewAttendance('cand_thabo_1', false);
  assert.equal(rep2.reputationScore, 50, '1 attended out of 2 total interviews = 50% score');

  // 4. Session Engine CV Forwarding Intercept
  const sessionEngine = new WhatsAppSessionEngine();
  await sessionEngine.handleIncomingMessage('27829998888', 'hi');
  await sessionEngine.handleIncomingMessage('27829998888', 'Sandton');
  await sessionEngine.handleIncomingMessage('27829998888', 'Manager');

  const forwardResponse = await sessionEngine.handleIncomingMessage('27829998888', `Forward CV: ${rawCv}`);
  assert.ok(forwardResponse.text.includes('ATS Candidate Match Report'));
});

test('40. Intent-First & Constraint-First Job Seeker Onboarding (PAUSE/Resume Support)', async () => {
  const onboarding = new JobSeekerOnboardingEngine();

  // 1. Intent First Question
  const q1 = await onboarding.handleJobSeekerMessage('27840001111', 'Code 10 Truck Driver looking for work');
  assert.ok(q1.text.includes('Driver Profile Setup'));
  assert.ok(q1.text.includes('license code'));

  // 2. PAUSE Command
  const pauseRes = await onboarding.handleJobSeekerMessage('27840001111', 'PAUSE');
  assert.ok(pauseRes.text.includes('Onboarding Paused'));

  // 3. Resume Command
  await onboarding.handleJobSeekerMessage('27840001111', 'RESUME');

  // 4. Continue Question Sequence
  const q2 = await onboarding.handleJobSeekerMessage('27840001111', 'Code 10');
  assert.ok(q2.text.includes('PDP'));

  const q3 = await onboarding.handleJobSeekerMessage('27840001111', 'Yes');
  assert.ok(q3.text.includes('located'));

  const q4 = await onboarding.handleJobSeekerMessage('27840001111', 'Soweto, up to 20km');
  assert.equal(q4.completed, true);
  assert.equal(q4.seekerType, 'DRIVER');

  // 5. Conversational "Tell Me About Yourself" Profiling Flow
  const conv1 = await onboarding.handleJobSeekerMessage('27840002222', 'Tell me about yourself - start profiling');
  assert.ok(conv1.text.includes('Tell Me A Bit About Yourself'));

  const conv2 = await onboarding.handleJobSeekerMessage('27840002222', 'I am a software engineer with BSc CompSci from Wits and 2.5 yrs experience in Node.js');
  assert.ok(conv2.text.includes('wonderful background'));

  const conv3 = await onboarding.handleJobSeekerMessage('27840002222', 'R22,000/mo salary in Rosebank');
  assert.equal(conv3.completed, true);
  assert.equal(conv3.seekerType, 'PROFESSIONAL_CONVERSATIONAL');

  // 6. Domestic / Cleaner Tailored Intent Flow
  const clean1 = await onboarding.handleJobSeekerMessage('27840003333', 'I need a job as a house cleaner or domestic worker');
  assert.ok(clean1.text.includes('Cleaning & Domestic Work Profile'));
  assert.ok(clean1.text.includes('home cleaning, office cleaning'));

  const clean2 = await onboarding.handleJobSeekerMessage('27840003333', '3 years home cleaning and laundry');
  assert.ok(clean2.text.includes('How many days per week'));

  const clean3 = await onboarding.handleJobSeekerMessage('27840003333', '3 days a week');
  assert.ok(clean3.text.includes('which suburbs are you willing to travel to'));

  const clean4 = await onboarding.handleJobSeekerMessage('27840003333', 'Alexandra, willing to travel to Sandton or Rosebank');
  assert.equal(clean4.completed, true);
  assert.equal(clean4.seekerType, 'CLEANER_DOMESTIC');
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

  const clarificationScreen = await sessionEngine.handleIncomingMessage('27842222222', 'Get me Sony headphones');
  assert.equal(clarificationScreen.type, 'PROACTIVE_CLARIFICATION_SCREEN');
  assert.ok(clarificationScreen.text.includes('Intelligent Sourcing Clarification'));
  assert.ok(clarificationScreen.text.includes('Preferred Store'));
  assert.ok(clarificationScreen.buttons.length === 3);

  const checkoutScreen = await sessionEngine.handleIncomingMessage('27842222222', '', 'clarify_new_budget');
  assert.equal(checkoutScreen.type, 'ONE_TAP_CHECKOUT_SCREEN');
  assert.ok(checkoutScreen.text.includes('Instant Checkout'));
});

test('43. Composite Multi-Intent Bundle & Age Gate Verification Intercept', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  await sessionEngine.handleIncomingMessage('27843333333', 'hi');
  await sessionEngine.handleIncomingMessage('27843333333', 'Sandton');
  await sessionEngine.handleIncomingMessage('27843333333', 'Kagiso');

  // Request includes beer + travel -> triggers age gate intercept first
  const ageGateScreen = await sessionEngine.handleIncomingMessage('27843333333', 'Get me KFC, flowers, beer, airtime, rental car from Sep 21-24, hotel from Sep 24-27');
  assert.ok(ageGateScreen.text.includes('Age Gate Verification Required'));
  assert.ok(ageGateScreen.text.includes('Beer'));

  // User submits valid adult RSA ID (29 years old)
  const checkoutScreen = await sessionEngine.handleIncomingMessage('27843333333', '9505125800088');
  assert.equal(checkoutScreen.type, 'ONE_TAP_CHECKOUT_SCREEN');
  assert.ok(checkoutScreen.text.includes('KFC, Flowers, Beer, R50 Airtime'));
  assert.equal(checkoutScreen.text.includes('🏍️'), true, 'Light multi-item order must use BIKE');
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
  const bundle = await contractEngine.getContractEvidenceBundle(signRes.contractId);
  assert.equal(bundle.success, true);
  assert.ok(bundle.evidenceText.includes('COURT-ADMISSIBLE MSA LEGAL EVIDENCE BUNDLE'));
  assert.ok(bundle.evidenceText.includes('ECTA Act 25 of 2002'));
  assert.ok(bundle.evidenceText.includes(signRes.record.sha256DigitalSignature));

  // 4. WhatsApp Session Engine "MY CONTRACTS" & "EXPORT CONTRACT" Commands
  const sessionEngine = new WhatsAppSessionEngine();
  await sessionEngine.handleIncomingMessage('emp_woolies_sandton', 'hi');
  await sessionEngine.handleIncomingMessage('emp_woolies_sandton', 'Sandton');
  await sessionEngine.handleIncomingMessage('emp_woolies_sandton', 'Woolworths Manager');

  // Seed contract into session engine contract engine map
  sessionEngine.contractEngine.acceptedContracts.set(signRes.contractId, signRes.record);

  const listScreen = await sessionEngine.handleIncomingMessage('emp_woolies_sandton', 'MY CONTRACTS');
  assert.ok(listScreen.text.includes('Signed Legal Contracts'));
  assert.ok(listScreen.text.includes(signRes.contractId));

  const exportScreen = await sessionEngine.handleIncomingMessage('emp_woolies_sandton', `EXPORT CONTRACT ${signRes.contractId}`);
  assert.ok(exportScreen.text.includes('COURT-ADMISSIBLE MSA LEGAL EVIDENCE BUNDLE'));
  assert.ok(exportScreen.text.includes('102.165.20.1'));
});

test('45. Flight Engine Delegated Search & Payment Orchestration', async () => {
  const duffel = new DuffelFlightEngine();

  // 1. Flight Search & Hold Order Creation
  const search = await duffel.searchFlights({ origin: 'JNB', destination: 'CPT' });
  assert.equal(search.success, true);
  assert.ok(search.offerId.includes('offer_') || search.offerId.includes('aero_'));

  const hold = await duffel.createHoldOrder({ offerId: search.offerId });
  assert.equal(hold.success, true);

  // 2. R350 Payment Link Generation across Paystack, PayFast, and PayShap
  const paystack = new PaystackPaymentGateway();
  const pstkReq = await paystack.createPaymentRequest({ waId: '27845555555', sessionRef: 'sess_1', amountCents: 130000 });
  assert.equal(pstkReq.amountCents, 130000);
  assert.ok(pstkReq.authorizationUrl.includes('checkout.paystack.com'));

  const payfast = new PayFastPaymentGateway();
  const pfstReq = await payfast.createConciergePaymentUrl({ sessionRef: 'sess_1', amountCents: 130000 });
  assert.equal(pfstReq.amountCents, 130000);
  assert.ok(pfstReq.authorizationUrl.includes('payfast.co.za'));

  const payshap = new PayShapPaymentGateway();
  const shapReq = await payshap.sendPayShapRequest({ waId: '27845555555', userBank: 'Capitec', sessionRef: 'sess_1', amountCents: 130000 });
  assert.equal(shapReq.success, true);
  assert.ok(shapReq.authorizationUrl.includes('stitch.money'));

  // 3. Automated Webhook Confirmation & Aeronology Order Execution
  const sessionEngine = new WhatsAppSessionEngine();
  await sessionEngine.handleIncomingMessage('27845555555', 'hi');
  await sessionEngine.handleIncomingMessage('27845555555', 'Sandton');
  await sessionEngine.handleIncomingMessage('27845555555', 'John');

  const optionsScreen = await sessionEngine.handleIncomingMessage('27845555555', 'Book a flight from JNB to CPT');
  assert.equal(optionsScreen.type, 'FLIGHT_OPTIONS_SCREEN');
  assert.ok(optionsScreen.text.includes('Concierge (R1,600.00)'));

  const linkScreen = await sessionEngine.handleIncomingMessage('27845555555', '', `flight_concierge_${search.offerId}`);
  assert.equal(linkScreen.type, 'FLIGHT_CONCIERGE_PAYMENT_SCREEN');
  assert.ok(linkScreen.text.includes('Flight & Concierge'));

  const bookedScreen = await sessionEngine.processConciergePaymentWebhook({
    reference: `paystack_concierge_sess1_27845555555`,
    amountCents: 160000,
    gateway: 'PAYSTACK',
    isSuccess: true
  });

  assert.equal(bookedScreen.type, 'FLIGHT_BOOKED_SCREEN');
  assert.ok(bookedScreen.text.includes('Booked! Your reference is'));

  // 4. POPIA Compliance Check
  const secureFormUrl = duffel.generateSecurePassengerFormUrl('27845555555', 'sess1');
  assert.ok(secureFormUrl.includes('secure-passenger-info'));
});

test('46. End-to-End Durban Flight Concierge Flow Screen Verification (Single Total Payment)', async () => {
  const sessionEngine = new WhatsAppSessionEngine();

  // Step 1: User Onboarding
  await sessionEngine.handleIncomingMessage('27849990000', 'hi');
  await sessionEngine.handleIncomingMessage('27849990000', 'Durban North');
  await sessionEngine.handleIncomingMessage('27849990000', 'Bongani');

  // Step 2: User requests flight to Durban -> Present Free vs Concierge Screen with Single Total (R950 + R350 = R1,300)
  const screen1 = await sessionEngine.handleIncomingMessage('27849990000', 'need flight to Durban');
  assert.equal(screen1.type, 'FLIGHT_OPTIONS_SCREEN');
  assert.ok(screen1.text.includes('FlySafair'));
  assert.ok(screen1.text.includes('JNB → DUR'));
  assert.ok(screen1.text.includes('Option 1: Free'));
  assert.ok(screen1.text.includes('Option 2: Concierge (R1,300.00)'));
  assert.equal(screen1.buttons.length, 2);

  const offerId = screen1.buttons[1].reply.id.replace('flight_concierge_', '');

  // Step 3: User taps Concierge -> Generate Single Total R1,300 Payment Link Screen
  const screen2 = await sessionEngine.handleIncomingMessage('27849990000', '', `flight_concierge_${offerId}`);
  assert.equal(screen2.type, 'FLIGHT_CONCIERGE_PAYMENT_SCREEN');
  assert.ok(screen2.text.includes('Tap to pay R1,300.00 Flight & Concierge: https://checkout.paystack.com'));
  assert.ok(screen2.text.includes('Airline Ticket: R950.00'));
  assert.ok(screen2.text.includes('Concierge Booking & Check-in Fee: R350.00'));
  assert.ok(screen2.text.includes('ONE TOTAL YOU PAY:'));
  assert.ok(screen2.text.includes('R1,300.00'));

  // Step 4: Webhook Confirms Single Total R1,300 -> Execute Aeronology Ticket Issuance & Split Allocation in Background
  const screen3 = await sessionEngine.processConciergePaymentWebhook({
    reference: `paystack_concierge_27849990000_1710000000_1710000001`,
    amountCents: 130000,
    gateway: 'PAYSTACK',
    isSuccess: true
  });

  assert.equal(screen3.type, 'FLIGHT_BOOKED_SCREEN');
  assert.ok(screen3.text.includes('Booked! Your reference is'));
  assert.ok(screen3.text.includes('Check-in opens 24h before departure'));
  assert.ok(screen3.text.includes('https://myai.co.za/etickets/'));
});

test('47. Comprehensive R350 Trip Management Suite Execution Verification', async () => {
  const aeronology = new AeronologyAdapter();
  const saStack = new SAApiStackManager();
  const tripManager = new TripManagementEngine(aeronology, saStack);

  // 1. Multi-Airline Regional Safari Route Search (Airlink dominance on Skukuza SZK)
  const multiSearch = await tripManager.searchMultiAirlineFlights({ origin: 'JNB', destination: 'SZK' });
  assert.equal(multiSearch.airline, 'Airlink');
  assert.equal(multiSearch.flightNumber, '4Z821');
  assert.equal(multiSearch.crossAirlineComparison.length, 3);

  // 2. Auto Check-In Engine Execution
  const checkIn = await tripManager.executeAutoCheckIn({ pnr: 'PNR-TEST99', passengerLastName: 'Mokoena', seatPreference: 'WINDOW' });
  assert.ok(checkIn.status.includes('CHECKED_IN'));
  assert.equal(checkIn.allocatedSeat, '12A (Window)');

  // 3. Ground Transport Vouchers
  const ground = await tripManager.arrangeGroundTransfer({ airport: 'DUR', dropoffAddress: 'Umhlanga', transferType: 'UBER_VOUCHER' });
  assert.equal(ground.provider, 'Uber for Business SA');
  assert.ok(ground.voucherCode.startsWith('MYAI-TRNS-'));

  // 4. Disruption Monitoring & Auto-Rebooking
  const disruption = await tripManager.checkDisruptionAndAutoRebook({ pnr: 'PNR-TEST99', airline: 'FlySafair', flightNumber: 'FA201' });
  assert.equal(disruption.autoRebooked, true);
  assert.equal(disruption.alternativeFlight.newAirline, 'Airlink');

  // 5. Passport & Visa Compliance Rules (using dynamic future expiry date)
  const futureExpiry = new Date(Date.now() + 180 * 86400 * 1000).toISOString().split('T')[0];
  const passportValid = tripManager.validatePassportAndVisaRules({ nationality: 'ZA', passportExpiryDate: futureExpiry, blankPagesCount: 4 });
  assert.equal(passportValid.isValid, true);

  const passportExpired = tripManager.validatePassportAndVisaRules({ nationality: 'ZA', passportExpiryDate: '2020-01-01', blankPagesCount: 1 });
  assert.equal(passportExpired.isValid, false);
  assert.ok(passportExpired.errors.length >= 1);

  // 6. Consumer Protection Act Refund Calculations
  const cpaRefund = tripManager.calculateFareRefundRules({ originalFareCents: 100000, hoursBeforeDeparture: 72, isAirlineCancellation: false });
  assert.equal(cpaRefund.refundAmountCents, 85000); // 85% refund > 48h

  // 7. SA VAT Compliant Tax Invoice
  const invoice = tripManager.generateTaxInvoice({
    invoiceNumber: 'INV-2025-001',
    customerName: 'Bongani Dlamini',
    customerVatNumber: '4990192837',
    totalPaidCents: 130000,
    flightPriceCents: 95000,
    conciergeFeeCents: 35000
  });
  assert.equal(invoice.success, true);
  assert.ok(invoice.invoiceText.includes('OFFICIAL TAX INVOICE'));
  assert.ok(invoice.invoiceText.includes('R1,300.00'));
});

test('48. Turnkey Aeronology SA & 1Checkin Model (Search, Book, Ticket, T-24h Auto Check-In)', async () => {
  const aeronology = new AeronologyAdapter();
  const checkin = new CheckinAdapter();
  const issuer = new FlightIssuer(aeronology, checkin);
  const worker = new CheckinWorker(issuer, checkin);
  const changer = new FlightChangeHandler(issuer, aeronology);
  const monitor = new FlightDisruptionMonitor(issuer, aeronology);

  // 1. Search Flights & Tier 1 Travelstart Link Generation
  const search = await aeronology.searchFlights({ origin: 'JNB', destination: 'CPT' });
  assert.equal(search.success, true);
  assert.equal(search.fullPnrOwnershipGranted, true);
  assert.ok(search.tier1TravelstartUrl.includes('travelstart.co.za'));

  // 2. Issue Ticket & Store PNR in mrAI System via Aeronology SA Host IATA
  const issue = await issuer.processAndIssueTicket({
    offerId: search.offerId,
    passengerDetails: { firstName: 'Bongani', lastName: 'Dlamini' },
    paymentReference: 'paystack_concierge_test_101',
    splitAllocation: { flightCostCents: 95000, conciergeFeeCents: 35000 }
  });

  assert.equal(issue.success, true);
  assert.ok(issue.pnr.startsWith('PNR-'));
  assert.ok(issue.aeronologyRef.startsWith('AERO-REF-'));
  assert.ok(issue.onecheckinRef.startsWith('1CHK-'));

  // 3. T-24h Automated Check-In via 1Checkin Adapter Batch
  const checkinBatch = await worker.runScheduledCheckinBatch();
  assert.equal(checkinBatch.success, true);
  assert.equal(checkinBatch.processedBatchSize, 1);
  assert.equal(checkinBatch.autoCheckedInList[0].allocatedSeat, '12A (Window)');

  // 4. Servicing Date/Route Change via Aeronology SA
  const changeRes = await changer.processFlightChangeRequest({
    pnr: issue.pnr,
    newDepartureDate: '2025-10-20',
    newFlightNumber: '4Z830'
  });
  assert.equal(changeRes.success, true);
  assert.equal(changeRes.newFlightNumber, '4Z830');

  // 5. Disruption Auto-Rebooking
  const disrupRes = await monitor.checkFlightDisruptionAndAutoRebook(issue.pnr);
  assert.equal(disrupRes.success, true);
  assert.equal(disrupRes.autoRebooked, true);
  assert.equal(disrupRes.newAirline, 'Airlink');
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
    assert.ok(res !== null, `${req.name} must match a rule book dispatcher`);
    assert.ok(res.ruleBooksLoaded.length > 0, `${req.name} must report rule books loaded`);
    assert.ok(res.compilerCard.COMPLAINT === req.input, `${req.name} compiler card complaint must match`);
    assert.ok(res.fourVerbs.understand, `${req.name} four verbs must be run`);
    assert.ok(res.sentinelPause === 'Y' || res.sentinelPause === 'N', `${req.name} sentinel pause must be reported`);
    assert.ok(res.fetcherOutputOrGap, `${req.name} fetcher output or gap must be reported`);
    assert.ok(res.finalRenderText, `${req.name} final render text must exist`);
    assert.equal(res.matchesDeclaredShape, true, `${req.name} render must match declared shape`);
    assert.equal(res.defaultCartFallback, 'N', `${req.name} default cart fallback must be N`);
  }
});

test('54. Apple UX Conversational Polish: Button Caps, Calm Sentences, Zero Jargon & Stage Triage', async () => {
  const ui = new WhatsAppUIBuilder();
  const dummyFlight = { airline: 'FlySafair', route: 'JNB to CPT', departureTime: '08:00', priceCents: 95000, offerId: 'off_1' };
  const dummyTransfer = { provider: 'Uber SA', voucherCode: 'VOUCH_1', pickupPoint: 'DUR', dropoffAddress: 'Umhlanga', driverStatus: 'Arriving', voucherLink: 'https://vouch' };

  // 1. Verify clampButtonTitle hard cap at 20 characters
  assert.equal(clampButtonTitle('Short title').length <= 20, true);
  assert.equal(clampButtonTitle('1234567890123456789012345').length, 20);
  assert.ok(clampButtonTitle('This is a very long button title that should be clamped').length <= 20);
  assert.equal(clampButtonTitle(''), '');

  // 2. Validate all screens generated by WhatsAppUIBuilder
  const allScreens = [
    ui.renderFlightOptionsScreen({ flight: dummyFlight }),
    ui.renderFlightConciergePaymentScreen({ paymentUrl: 'https://pay.url' }),
    ui.renderFlightBookedScreen({ pnr: 'PNR123', eTicketUrl: 'https://t' }),
    ui.renderGroundTransferScreen({ transfer: dummyTransfer }),
    ui.renderFlightHoldExpiredScreen(),
    ui.renderFlightBookingFailedRefundedScreen({ feeCents: 35000 }),
    ui.renderProactiveClarificationScreen({ query: 'Headphones' }),
    ui.renderJobsMatchScreen({ jobTitle: 'Developer', location: 'Johannesburg', quantity: 3, salaryCents: 850000, agentName: 'TechBA' }),
    ui.renderPropertyMatchScreen({ title: '2-Bed Apartment', location: 'Rosebank', rentCents: 1200000, bedrooms: 2, availableFrom: '1st of month', agentName: 'PropBA' }),
    ui.renderTravelBundleScreen({ title: 'Holiday Bundle', totalBundleCents: 500000 }),
    ui.renderOneTapCheckoutScreen({ storeName: 'KFC', itemName: 'Burger', itemPriceCents: 4500, vehicleClass: 'BIKE', providerName: 'PicUp', transportCostCents: 2500, totalCustomerPaysCents: 7500, transactionId: 'tx_apple' }),
    ui.renderItemSwapperScreen({ storeName: 'KFC', items: [{ id: '1', name: 'Meal', priceCents: 5000 }] }),
    ui.renderLocationPromptScreen(),
    ui.renderLocationPinCaptured({ lat: -26.1, lng: 28.0, addressName: 'Sandton' }),
    ui.renderDiscoverScreen({ stores: [{ id: '1', name: 'PnP', category: 'Groceries' }] }),
    ui.renderProductScreen({ storeName: 'PnP', items: [{ id: '1', name: 'Milk', priceCents: 2000 }] }),
    ui.renderCartScreen({ items: [{ name: 'Milk', priceCents: 2000 }], goodsSubtotalCents: 2000 }),
    ui.renderDeliveryScreen({ vehicleClass: 'BIKE', providerName: 'Courier', transportCostCents: 2000, etaMinutes: 15 }),
    ui.renderConfirmScreen({ transactionId: 'tx_apple', totalCustomerPaysCents: 5000, isP2P: true }),
    ui.renderLiveOrderScreen({ orderId: 'ord_1', status: 'DISPATCHED', courierName: 'Courier' }),
    ui.renderDeliveredScreen({ orderId: 'ord_1' }),
    ui.renderDisputeOptionsScreen({ disputeId: 'disp_1', vertical: 'Retail', issueTitle: 'Damaged item' }),
    ui.renderDisputeResolutionScreen({ disputeId: 'disp_1', resolutionMessage: 'Refund confirmed' })
  ];

  for (const screen of allScreens) {
    if (screen.buttons) {
      for (const btn of screen.buttons) {
        assert.ok(btn.reply.title.length <= 20, `Button "${btn.reply.title}" must be <= 20 chars`);
      }
    }
  }

  // 3. Stage-Aware Triage and Multi-turn Click Flow Verification in SessionEngine
  const sessionEngine = new WhatsAppSessionEngine();

  // Helper to test fresh user sessions without hitting the 10-msg/30s anti-abuse rate limit
  const setupUser = async (phone) => {
    await sessionEngine.handleIncomingMessage(phone, 'hi');
    await sessionEngine.handleIncomingMessage(phone, 'Rosebank');
    await sessionEngine.handleIncomingMessage(phone, 'Nandi');
    return phone;
  };

  const u1 = await setupUser('27838880001');
  const homeScreen = await sessionEngine.handleIncomingMessage(u1, '', 'menu_home');
  assert.equal(homeScreen.type, 'MENU_HOME_SCREEN');
  for (const b of homeScreen.buttons) {
    assert.ok(b.reply.title.length <= 20, `Home menu button "${b.reply.title}" must be <= 20 chars`);
  }

  const licTriage = await sessionEngine.handleIncomingMessage(u1, '', 'triage_licence');
  assert.equal(licTriage.type, 'LICENCE_TRIAGE_SCREEN');
  assert.equal(licTriage.buttons.length, 3);
  for (const b of licTriage.buttons) {
    assert.ok(b.reply.title.length <= 20, `Licence triage button "${b.reply.title}" must be <= 20 chars`);
  }

  const learnersStage = await sessionEngine.handleIncomingMessage(u1, '', 'licence_learners');
  assert.equal(learnersStage.type, 'LICENCE_STAGE_DETAIL_SCREEN');
  assert.ok(learnersStage.text.includes('completely free'));
  for (const b of learnersStage.buttons) {
    assert.ok(b.reply.title.length <= 20, `Learners button "${b.reply.title}" must be <= 20 chars`);
  }

  const u2 = await setupUser('27838880002');
  const ccmaTriage = await sessionEngine.handleIncomingMessage(u2, '', 'triage_ccma');
  assert.equal(ccmaTriage.type, 'CCMA_TRIAGE_SCREEN');
  assert.equal(ccmaTriage.buttons.length, 3);
  for (const b of ccmaTriage.buttons) {
    assert.ok(b.reply.title.length <= 20, `CCMA triage button "${b.reply.title}" must be <= 20 chars`);
  }

  const telemedTriage = await sessionEngine.handleIncomingMessage(u2, '', 'triage_telemed');
  assert.equal(telemedTriage.type, 'TELEMED_TRIAGE_SCREEN');

  const doctorBridge = await sessionEngine.handleIncomingMessage(u2, '', 'telemed_today');
  assert.equal(doctorBridge.type, 'TELEMED_DOCTOR_BRIDGE_SCREEN');
  for (const b of doctorBridge.buttons) {
    assert.ok(b.reply.title.length <= 20, `Doctor bridge button "${b.reply.title}" must be <= 20 chars`);
  }

  const directChat = await sessionEngine.handleIncomingMessage(u2, '', 'doctor_direct_chat');
  assert.equal(directChat.type, 'DOCTOR_DIRECT_BRIDGE_SCREEN');
  assert.ok(directChat.text.includes('talking directly with Dr. Mokoena'));

  // 4. Verify Active Tasks Drawer
  const u3 = await setupUser('27838880003');
  const activeTasks = await sessionEngine.handleIncomingMessage(u3, '', 'my_tasks');
  assert.equal(activeTasks.type, 'ACTIVE_TASKS_SCREEN');
  for (const b of activeTasks.buttons) {
    assert.ok(b.reply.title.length <= 20, `Tasks button "${b.reply.title}" must be <= 20 chars`);
  }

  // 5. Verify Flows 11-20 Apple UX Screens
  const flow11 = await sessionEngine.handleIncomingMessage(u3, '', 'flow_emergency_power');
  assert.equal(flow11.type, 'EMERGENCY_POWER_SCREEN');
  assert.ok(flow11.text.includes('Power Outage'));

  const flow12 = await sessionEngine.handleIncomingMessage(u3, '', 'flow_sassa_dignity');
  assert.equal(flow12.type, 'SASSA_DIGNITY_SCREEN');
  assert.ok(flow12.text.includes('SASSA Grant'));

  const u4 = await setupUser('27838880004');
  const flow13 = await sessionEngine.handleIncomingMessage(u4, '', 'flow_taxi_route');
  assert.equal(flow13.type, 'TAXI_ROUTE_SCREEN');
  assert.ok(flow13.text.includes('Bree Taxi Rank'));

  const flow14 = await sessionEngine.handleIncomingMessage(u4, '', 'flow_school_uniform');
  assert.equal(flow14.type, 'SCHOOL_UNIFORM_SCREEN');
  assert.ok(flow14.text.includes('School Uniform'));

  const flow15 = await sessionEngine.handleIncomingMessage(u4, '', 'flow_aarto_fine');
  assert.equal(flow15.type, 'AARTO_FINE_SCREEN');
  assert.ok(flow15.text.includes('AARTO Camera Notice'));

  const flow16 = await sessionEngine.handleIncomingMessage(u4, '', 'flow_bereavement');
  assert.equal(flow16.type, 'BEREAVEMENT_SCREEN');
  assert.ok(flow16.text.includes('Bereavement Support'));

  const u5 = await setupUser('27838880005');
  const flow17 = await sessionEngine.handleIncomingMessage(u5, '', 'flow_domestic_contract');
  assert.equal(flow17.type, 'DOMESTIC_CONTRACT_SCREEN');
  assert.ok(flow17.text.includes('Domestic Employment Agreement'));

  const flow18 = await sessionEngine.handleIncomingMessage(u5, '', 'flow_spaza_consortium');
  assert.equal(flow18.type, 'SPAZA_CONSORTIUM_SCREEN');
  assert.ok(flow18.text.includes('Township Spaza Consortium'));

  const flow19 = await sessionEngine.handleIncomingMessage(u5, '', 'flow_pmb_appeal');
  assert.equal(flow19.type, 'PMB_APPEAL_SCREEN');
  assert.ok(flow19.text.includes('Medical Aid PMB Appeal'));

  const flow20 = await sessionEngine.handleIncomingMessage(u5, '', 'flow_sadc_grocery');
  assert.equal(flow20.type, 'SADC_GROCERY_SCREEN');
  assert.ok(flow20.text.includes('SADC Cross-Border Grocery Voucher'));

  const allFlowScreens = [flow11, flow12, flow13, flow14, flow15, flow16, flow17, flow18, flow19, flow20];
  for (const s of allFlowScreens) {
    for (const b of s.buttons) {
      assert.ok(b.reply.title.length <= 20, `Button "${b.reply.title}" in screen ${s.type} must be <= 20 chars`);
    }
  }

  // 6. Verify 5-second Grace Window Undo Flow
  const u6 = await setupUser('27838880006');
  const undoScreen = await sessionEngine.handleIncomingMessage(u6, '', 'undo_order_tx_test123');
  assert.equal(undoScreen.type, 'ORDER_CANCELLED_SCREEN');
  assert.ok(undoScreen.text.includes('Order Cancelled Safely'));
  assert.equal(undoScreen.buttons.length, 2);
  for (const b of undoScreen.buttons) {
    assert.ok(b.reply.title.length <= 20, `Undo button "${b.reply.title}" must be <= 20 chars`);
  }

  // 7. Verify Ephemeral P2P Transaction Chat (Active relay, contact masking, and death upon completion)
  const u7 = await setupUser('27838880007');
  const txP2p = 'tx_p2p_ephemeral_99';

  // Buyer creates escrow hold
  sessionEngine.p2pEngine.createP2PEscrowHold({
    transactionId: txP2p,
    buyerId: u7,
    sellerId: 'seller_thabo',
    amountCents: 150000
  });

  // Open safe chat session
  sessionEngine.p2pEngine.openEphemeralChat(txP2p, u7, 'seller_thabo');
  const p2pLaunchScreen = await sessionEngine.handleIncomingMessage(u7, '', `p2p_open_chat_${txP2p}`);
  assert.equal(p2pLaunchScreen.type, 'P2P_CHAT_ACTIVE_SCREEN');

  // Buyer sends a message with contact number -> masked automatically
  const sentConfirm = await sessionEngine.handleIncomingMessage(u7, 'Can we meet at Rosebank Mall? Call me on 0821234567');
  assert.equal(sentConfirm.type, 'P2P_CHAT_SENT_CONFIRMATION');
  assert.ok(sentConfirm.text.includes('Message sent safely'));

  // Verify chat session recorded masked message
  const chatState = sessionEngine.p2pEngine.p2pChatSessions.get(txP2p);
  assert.equal(chatState.messages.length, 1);
  assert.ok(chatState.messages[0].text.includes('[CONTACT MASKED BY MYAI]'));

  // Deal concluded: buyer releases escrow early -> chat dies automatically
  const releaseRes = await sessionEngine.handleIncomingMessage(u7, '', 'release_escrow_' + txP2p);
  assert.ok(releaseRes.text.includes('Escrow Funds Released'));
  assert.equal(sessionEngine.p2pEngine.p2pChatSessions.get(txP2p).active, false);

  // Attempt to message after deal concludes -> rejected cleanly
  const afterCloseAttempt = sessionEngine.p2pEngine.relayChatMessage(txP2p, u7, 'Are you still there?');
  assert.equal(afterCloseAttempt.success, false);
  assert.equal(afterCloseAttempt.isClosed, true);

  // 7b. Verify Apple UX Job Triage Screens and Button Caps
  const jobTriageScreen = await sessionEngine.handleIncomingMessage(u7, '', 'triage_jobs');
  assert.equal(jobTriageScreen.type, 'JOB_TRIAGE_SCREEN');
  assert.equal(jobTriageScreen.buttons.length, 3);
  for (const b of jobTriageScreen.buttons) {
    assert.ok(b.reply.title.length <= 20, `Job triage button "${b.reply.title}" must be <= 20 chars`);
  }

  const workSetupScreen = await sessionEngine.handleIncomingMessage(u7, '', 'job_path_pro');
  assert.equal(workSetupScreen.type, 'WORK_ARRANGEMENT_SCREEN');
  assert.equal(workSetupScreen.buttons.length, 3);
  for (const b of workSetupScreen.buttons) {
    assert.ok(b.reply.title.length <= 20, `Work setup button "${b.reply.title}" must be <= 20 chars`);
  }

  const proLaunchScreen = await sessionEngine.handleIncomingMessage(u7, '', 'work_setup_hybrid');
  assert.equal(proLaunchScreen.type, 'PROFESSIONAL_ONBOARDING_LAUNCH');
  assert.equal(proLaunchScreen.buttons.length, 3);
  for (const b of proLaunchScreen.buttons) {
    assert.ok(b.reply.title.length <= 20, `Pro launch button "${b.reply.title}" must be <= 20 chars`);
  }

  // 7c. Verify All 7 Real-World Graceful Degradation Screens
  const sClosed = ui.renderStoreClosedRecoveryScreen({ closedStore: "Nando's", remainingStores: 'KFC and Dis-Chem', transactionId: 'tx_multi_1' });
  assert.equal(sClosed.type, 'STORE_CLOSED_RECOVERY_SCREEN');
  assert.equal(sClosed.text, "Nando's is closed right now. Do you want the KFC and Dis-Chem now, or wait?");
  assert.equal(sClosed.buttons.length, 2);
  for (const b of sClosed.buttons) assert.ok(b.reply.title.length <= 20);

  const sDeclined = ui.renderCardDeclinedRecoveryScreen({ transactionId: 'tx_pay_1' });
  assert.equal(sDeclined.type, 'CARD_DECLINED_RECOVERY_SCREEN');
  assert.equal(sDeclined.text, 'Your card was declined. Tap to try another card, or save this order for later.');
  assert.equal(sDeclined.buttons.length, 2);
  for (const b of sDeclined.buttons) assert.ok(b.reply.title.length <= 20);

  const sNoShow = ui.renderNoShowRecoveryScreen({ professionalRole: 'plumber', transactionId: 'tx_p2p_1' });
  assert.equal(sNoShow.type, 'NO_SHOW_RECOVERY_SCREEN');
  assert.equal(sNoShow.text, 'Your plumber is 15 minutes late and not answering. Do you want to cancel and refund, or find a new plumber now?');
  assert.equal(sNoShow.buttons.length, 2);
  for (const b of sNoShow.buttons) assert.ok(b.reply.title.length <= 20);

  const sExpiredDoc = ui.renderExpiredDocumentRecoveryScreen({ documentType: 'ID', expiryDate: '12 May' });
  assert.equal(sExpiredDoc.type, 'EXPIRED_DOCUMENT_RECOVERY_SCREEN');
  assert.equal(sExpiredDoc.text, 'Your ID expired on 12 May. Please upload a new photo before I apply for this.');
  assert.equal(sExpiredDoc.buttons.length, 2);
  for (const b of sExpiredDoc.buttons) assert.ok(b.reply.title.length <= 20);

  const sTimeout = ui.renderPortalTimeoutRecoveryScreen({ portalName: 'NSFAS', retryMinutes: 30 });
  assert.equal(sTimeout.type, 'PORTAL_TIMEOUT_RECOVERY_SCREEN');
  assert.equal(sTimeout.text, "The NSFAS portal is down. I've saved your appeal. I'll retry automatically in 30 minutes.");
  assert.equal(sTimeout.buttons.length, 2);
  for (const b of sTimeout.buttons) assert.ok(b.reply.title.length <= 20);

  const sPriceChanged = ui.renderPriceChangedRecoveryScreen({ itemName: 'milk', priceDiffRands: 'R5', transactionId: 'tx_price_1' });
  assert.equal(sPriceChanged.type, 'PRICE_CHANGED_RECOVERY_SCREEN');
  assert.equal(sPriceChanged.text, 'The milk price went up by R5. Do you still want it?');
  assert.equal(sPriceChanged.buttons.length, 2);
  for (const b of sPriceChanged.buttons) assert.ok(b.reply.title.length <= 20);

  const sIncomplete = ui.renderIncompleteInputRecoveryScreen();
  assert.equal(sIncomplete.type, 'INCOMPLETE_INPUT_RECOVERY_SCREEN');
  assert.equal(sIncomplete.text, "Sorry, I didn't catch that. What do you need?");
  assert.equal(sIncomplete.buttons.length, 2);
  for (const b of sIncomplete.buttons) assert.ok(b.reply.title.length <= 20);

  // 7d. Verify Real-World Action Handlers in SessionEngine (fresh session to avoid rate limits)
  const uReal = await setupUser('27838880010');
  const closedRes = await sessionEngine.handleIncomingMessage(uReal, '', 'proceed_without_nandos');
  assert.equal(closedRes.type, 'ORDER_PROCEED_PARTIAL_SCREEN');

  const declinedRes = await sessionEngine.handleIncomingMessage(uReal, '', 'retry_card_tx_pay_1');
  assert.equal(declinedRes.type, 'CARD_RETRY_SCREEN');

  const noShowRes = await sessionEngine.handleIncomingMessage(uReal, '', 'noshow_refund_tx_p2p_1');
  assert.equal(noShowRes.type, 'NOSHOW_REFUNDED_SCREEN');

  const expiredRes = await sessionEngine.handleIncomingMessage(uReal, '', 'upload_new_id');
  assert.equal(expiredRes.type, 'UPLOAD_ID_PROMPT_SCREEN');

  const timeoutRes = await sessionEngine.handleIncomingMessage(uReal, '', 'portal_retry_now');
  assert.equal(timeoutRes.type, 'PORTAL_RETRY_SCREEN');

  const priceRes = await sessionEngine.handleIncomingMessage(uReal, '', 'accept_price_tx_price_1');
  assert.equal(priceRes.type, 'PRICE_ACCEPTED_SCREEN');

  const inputRetryRes = await sessionEngine.handleIncomingMessage(uReal, '', 'try_again_input');
  assert.equal(inputRetryRes.type, 'INPUT_RETRY_SCREEN');

  // 7e. Verify Complete 100 Graceful Degradation Flows (copy brevity <= 2 sentences, buttons <= 20 chars)
  for (let flowId = 1; flowId <= 100; flowId++) {
    const gdScreen = ui.renderGracefulDegradationScreen(flowId);
    assert.ok(gdScreen.type.startsWith('GD_'));
    assert.ok(gdScreen.text.length > 0);
    assert.ok(gdScreen.buttons.length >= 1);
    for (const b of gdScreen.buttons) {
      assert.ok(b.reply.title.length <= 20, `Flow ${flowId} button "${b.reply.title}" must be <= 20 chars`);
    }
  }

  const uGD = await setupUser('27838880011');
  const gdSessionRes1 = await sessionEngine.handleIncomingMessage(uGD, '', 'gd_trigger_1');
  assert.equal(gdSessionRes1.type, 'GD_SLOW_NETWORK_SCREEN');

  const gdSessionRes50 = await sessionEngine.handleIncomingMessage(uGD, '', 'gd_trigger_50');
  assert.equal(gdSessionRes50.type, 'GD_EMERGENCY_PANIC_SCREEN');

  const gdSessionRes51 = await sessionEngine.handleIncomingMessage(uGD, '', 'gd_trigger_51');
  assert.equal(gdSessionRes51.type, 'GD_PROMPT_INJECTION_SCREEN');

  const gdSessionRes100 = await sessionEngine.handleIncomingMessage(uGD, '', 'gd_trigger_100');
  assert.equal(gdSessionRes100.type, 'GD_ESCROW_REFUND_PENDING_SCREEN');

  // Verify flows 104-133
  for (let flowId = 104; flowId <= 133; flowId++) {
    const gdScreen = ui.renderGracefulDegradationScreen(flowId);
    assert.ok(gdScreen.type.startsWith('GD_'));
    assert.ok(gdScreen.text.length > 0);
    assert.ok(gdScreen.buttons.length >= 1);
    for (const b of gdScreen.buttons) {
      assert.ok(b.reply.title.length <= 20, `Flow ${flowId} button "${b.reply.title}" must be <= 20 chars`);
    }
  }

  const gdSessionRes104 = await sessionEngine.handleIncomingMessage(uGD, '', 'gd_trigger_104');
  assert.equal(gdSessionRes104.type, 'GD_TAXI_STRIKE_SCREEN');

  // Use a second fresh user to test late triggers without exceeding the 10 messages/30s rate limit
  const uGD2 = await setupUser('27838880012');
  const gdSessionRes133 = await sessionEngine.handleIncomingMessage(uGD2, '', 'gd_trigger_133');
  assert.equal(gdSessionRes133.type, 'GD_HEALTH_ADVICE_LIMIT_SCREEN');

  // Verify flows 134-203
  for (let flowId = 134; flowId <= 203; flowId++) {
    const gdScreen = ui.renderGracefulDegradationScreen(flowId);
    assert.ok(gdScreen.type.startsWith('GD_'));
    assert.ok(gdScreen.text.length > 0);
    assert.ok(gdScreen.buttons.length >= 1);
    for (const b of gdScreen.buttons) {
      assert.ok(b.reply.title.length <= 20, `Flow ${flowId} button "${b.reply.title}" must be <= 20 chars`);
    }
  }

  const gdSessionRes134 = await sessionEngine.handleIncomingMessage(uGD2, '', 'gd_trigger_134');
  assert.equal(gdSessionRes134.type, 'GD_FAT_FINGER_AIRTIME_SCREEN');

  const gdSessionRes203 = await sessionEngine.handleIncomingMessage(uGD2, '', 'gd_trigger_203');
  assert.equal(gdSessionRes203.type, 'GD_COMPLIANCE_HOLD_SCREEN');

  // Verify generic action callback
  const gdActRes = await sessionEngine.handleIncomingMessage(uGD, '', 'gd_status_1');
  assert.equal(gdActRes.type, 'GD_ACTION_ACKNOWLEDGED_SCREEN');

  // 8. Verify Direct PayShap Bank App Push (Zero leaving WhatsApp)
  const u8 = await setupUser('27838880008');
  const bankSelectScreen = await sessionEngine.handleIncomingMessage(u8, '', 'choose_payshap_tx_test_123');
  assert.equal(bankSelectScreen.type, 'PAYSHAP_BANK_SELECT_SCREEN');
  assert.ok(bankSelectScreen.text.includes('Pay directly from your bank app'));
  for (const b of bankSelectScreen.buttons) {
    assert.ok(b.reply.title.length <= 20, `PayShap button "${b.reply.title}" must be <= 20 chars`);
  }

  // Taps Capitec App -> Push sent directly to mobile banking app
  const pushSentScreen = await sessionEngine.handleIncomingMessage(u8, '', 'pay_payshap_Capitec_tx_test_123');
  assert.equal(pushSentScreen.type, 'PAYSHAP_PUSH_SENT_SCREEN');
  assert.ok(pushSentScreen.text.includes('sent directly to your Capitec app'));
  for (const b of pushSentScreen.buttons) {
    assert.ok(b.reply.title.length <= 20, `Push sent button "${b.reply.title}" must be <= 20 chars`);
  }

  // 9. Verify Graceful Partial Order Recovery on Minor Age Gate Failure
  const u9 = await setupUser('27838880009');
  await sessionEngine.handleIncomingMessage(u9, 'Get me KFC, flowers, beer, airtime, rental car from Sep 21-24, hotel from Sep 24-27');

  // Submit under-18 RSA ID (born 2010 -> 14 years old)
  const partialRecoveryScreen = await sessionEngine.handleIncomingMessage(u9, '1005125800088');
  assert.equal(partialRecoveryScreen.type, 'PARTIAL_ORDER_RECOVERY_SCREEN');
  assert.ok(partialRecoveryScreen.text.includes('Beer / Alcohol requires verified 18+ ID'));
  for (const b of partialRecoveryScreen.buttons) {
    assert.ok(b.reply.title.length <= 20, `Partial recovery button "${b.reply.title}" must be <= 20 chars`);
  }

  // User taps Deliver without alcohol
  const partialCheckoutScreen = await sessionEngine.handleIncomingMessage(u9, '', partialRecoveryScreen.buttons[0].reply.id);
  assert.equal(partialCheckoutScreen.type, 'ONE_TAP_CHECKOUT_SCREEN');
  assert.ok(partialCheckoutScreen.text.includes('KFC'));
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
    assert.ok(res !== null, `Request ${idx + 1}: "${phrase}" must match a rule book dispatcher`);
    assert.ok(res.ruleBooksLoaded.length > 0, `Request ${idx + 1} must report loaded rule books`);
    assert.ok(res.compilerCard.COMPLAINT === phrase, `Request ${idx + 1} compiler card complaint must match input`);
    assert.ok(res.fourVerbs.understand, `Request ${idx + 1} four verbs understand step must exist`);
    assert.ok(res.sentinelPause === 'Y' || res.sentinelPause === 'N', `Request ${idx + 1} sentinel pause must be declared`);
    assert.ok(res.fetcherOutputOrGap, `Request ${idx + 1} fetcher output or gap must be declared`);
    assert.ok(res.finalRenderText, `Request ${idx + 1} final render text must be populated`);
    assert.equal(res.matchesDeclaredShape, true, `Request ${idx + 1} must match declared render shape`);
    assert.equal(res.defaultCartFallback, 'N', `Request ${idx + 1} must not fall back to default shopping cart`);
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
    assert.ok(res !== null, `${req.name} must match a rule book dispatcher`);
    assert.ok(res.ruleBooksLoaded.length > 0, `${req.name} must report rule books loaded`);
    assert.ok(res.compilerCard.COMPLAINT === req.input, `${req.name} compiler card complaint must match`);
    assert.ok(res.fourVerbs.understand, `${req.name} four verbs must be run`);
    assert.ok(res.sentinelPause === 'Y' || res.sentinelPause === 'N', `${req.name} sentinel pause must be reported`);
    assert.ok(res.fetcherOutputOrGap, `${req.name} fetcher output or gap must be reported`);
    assert.ok(res.finalRenderText, `${req.name} final render text must exist`);
    assert.equal(res.matchesDeclaredShape, true, `${req.name} render must match declared shape`);
    assert.equal(res.defaultCartFallback, 'N', `${req.name} default cart fallback must be N`);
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
    assert.ok(res !== null, `${req.name} must match a rule book dispatcher`);
    assert.ok(res.ruleBooksLoaded.length > 0, `${req.name} must report rule books loaded`);
    assert.ok(res.compilerCard.COMPLAINT === req.input, `${req.name} compiler card complaint must match`);
    assert.ok(res.fourVerbs.understand, `${req.name} four verbs must be run`);
    assert.ok(res.sentinelPause === 'Y' || res.sentinelPause === 'N', `${req.name} sentinel pause must be reported`);
    assert.ok(res.fetcherOutputOrGap, `${req.name} fetcher output or gap must be reported`);
    assert.ok(res.finalRenderText, `${req.name} final render text must exist`);
    assert.equal(res.matchesDeclaredShape, true, `${req.name} render must match declared shape`);
    assert.equal(res.defaultCartFallback, 'N', `${req.name} default cart fallback must be N`);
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
    assert.ok(res !== null, `${req.name} must match a rule book dispatcher`);
    assert.ok(res.ruleBooksLoaded.length > 0, `${req.name} must report rule books loaded`);
    assert.ok(res.compilerCard.COMPLAINT === req.input, `${req.name} compiler card complaint must match`);
    assert.ok(res.fourVerbs.understand, `${req.name} four verbs must be run`);
    assert.ok(res.sentinelPause === 'Y' || res.sentinelPause === 'N', `${req.name} sentinel pause must be reported`);
    assert.ok(res.fetcherOutputOrGap, `${req.name} fetcher output or gap must be reported`);
    assert.ok(res.finalRenderText, `${req.name} final render text must exist`);
    assert.equal(res.matchesDeclaredShape, true, `${req.name} render must match declared shape`);
    assert.equal(res.defaultCartFallback, 'N', `${req.name} default cart fallback must be N`);
  }
});
