import test from 'node:test';
import assert from 'node:assert/strict';
import { getDestination, listDestinations, resolveDestination } from '../src/lib/destinationRegistry.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { classifyProblem, startFlow } from '../src/lib/ruleBookEngine.js';
import { HOME_AFFAIRS } from '../src/lib/homeAffairsRuleBook.js';


test('Home Affairs separates death registration/certificate requests from deceased-estate administration', () => {
  for (const phrase of ['I need a death certificate', 'register a death', 'get an unabridged death certificate']) {
    assert.equal(classifyProblem(HOME_AFFAIRS, phrase), 'DEATH_REGISTRATION', phrase);
    const started = startFlow(HOME_AFFAIRS, phrase, 'Test');
    assert.equal(started.state.problem, 'DEATH_REGISTRATION');
    assert.match(started.text, /Has the death already been registered/i);
  }
  assert.equal(classifyProblem(HOME_AFFAIRS, 'I need help with my father’s deceased estate'), 'DECEASED_ESTATE');
  const deathPack = HOME_AFFAIRS.problems.find((problem) => problem.id === 'DEATH_REGISTRATION').finish({
    status: 'already registered', where: 'Johannesburg', request: 'unabridged certificate', undertaker: 'yes'
  });
  assert.match(deathPack, /BI-132/);
  assert.match(deathPack, /separate from reporting the deceased estate/i);
  assert.match(deathPack, /have not registered the death/i);
});

test('destination registry exposes heavyweight South African service domains', () => {
  const ids = new Set(listDestinations().map((item) => item.id));
  for (const id of ['HOME_AFFAIRS', 'ACCOMMODATION', 'SASSA', 'NSFAS', 'SARS', 'CIPC', 'MUNICIPAL', 'TENDERS', 'EMPLOYMENT', 'TRAVEL', 'LEGAL', 'CCMA', 'HEALTH', 'AGRICULTURE']) {
    assert.ok(ids.has(id), `missing destination: ${id}`);
  }
});

test('subscription cancellation resolves to a provider-specific preparation journey', async () => {
  assert.equal(resolveDestination('cancel my fibre subscription')?.id, 'SUBSCRIPTIONS');
  const { getHeavyweightGuide } = await import('../src/lib/heavyweightGuides.js');
  const guide = getHeavyweightGuide('SUBSCRIPTIONS');
  assert.ok(guide.steps.length >= 5);
  assert.match(guide.prompt, /Do not send account numbers/i);
  assert.match(guide.nextStep, /does not access your account, cancel the service or stop a debit order/i);
});

test('legacy-heavyweight phrases resolve to safe destinations before mock handlers', () => {
  assert.equal(resolveDestination('Tshwane rates and valuation objection')?.id, 'MUNICIPAL');
  assert.equal(resolveDestination('Import phone cases from China')?.id, 'SARS');
  assert.equal(resolveDestination('My medical aid rejected a PMB claim')?.id, 'HEALTH');
  assert.equal(resolveDestination('Used iPhone with escrow')?.id, 'RETAIL');
  assert.equal(resolveDestination('Manage our stokvel payouts')?.id, 'STOKVEL');
  assert.equal(resolveDestination('Post to Slack')?.id, 'WORK_AUTOMATION');
});

test('destination resolver routes known intents deterministically', () => {
  assert.equal(resolveDestination('I need to renew my passport at Home Affairs')?.id, 'HOME_AFFAIRS');
  assert.equal(resolveDestination('My landlord refuses to return my rental deposit')?.id, 'RENTAL_HOUSING');
  assert.equal(resolveDestination('Help me apply for a SASSA child support grant')?.id, 'SASSA');
  assert.equal(resolveDestination('I need a SARS tax clearance certificate')?.id, 'SARS');
  assert.equal(resolveDestination('Find me a government tender')?.id, 'TENDERS');
});

test('Home Affairs marriage requests enter the dedicated marriage-record preparation flow', () => {
  assert.equal(resolveDestination('I need a copy of my marriage certificate')?.id, 'HOME_AFFAIRS');
  assert.equal(classifyProblem(HOME_AFFAIRS, 'I need a copy of my marriage certificate'), 'MARRIAGE_RECORD');
  const started = startFlow(HOME_AFFAIRS, 'I need a copy of my marriage certificate', 'Test');
  assert.equal(started.state.problem, 'MARRIAGE_RECORD');
  assert.match(started.text, /What do you need: register a civil\/customary marriage/i);
  const result = HOME_AFFAIRS.problems.find((problem) => problem.id === 'MARRIAGE_RECORD').finish({
    service: 'copy of certificate', status: 'already married', place: 'Durban', officiant: 'proof available'
  });
  assert.match(result, /steps and evidence depend on the type of marriage/i);
  assert.match(result, /have not registered a marriage/i);
});

test('Home Affairs personal-particulars changes use a dedicated safe preparation flow', () => {
  const phrase = 'I need to change my surname on my Smart ID';
  assert.equal(resolveDestination(phrase)?.id, 'HOME_AFFAIRS');
  assert.equal(classifyProblem(HOME_AFFAIRS, phrase), 'PERSONAL_DETAILS');
  const started = startFlow(HOME_AFFAIRS, phrase, 'Test');
  assert.equal(started.state.problem, 'PERSONAL_DETAILS');
  assert.match(started.text, /What needs to be corrected or changed/i);
  const result = HOME_AFFAIRS.problems.find((problem) => problem.id === 'PERSONAL_DETAILS').finish({
    change: 'surname', record: 'Smart ID', reason: 'legal name change', evidence: 'marriage certificate', location: 'Johannesburg'
  });
  assert.match(result, /not necessarily the same process/i);
  assert.match(result, /have not changed a record/i);
});

test('destination metadata never implies an unconnected provider is live', () => {
  const dha = getDestination('HOME_AFFAIRS');
  assert.equal(dha.capability, 'PREPARATION_ONLY');
  assert.equal(dha.providerStatus, 'NOT_CONNECTED');
  const nsfas = getDestination('NSFAS');
  assert.equal(nsfas.capability, 'EXECUTABLE_RULEBOOK');
  assert.equal(nsfas.providerStatus, 'NO_EXTERNAL_SUBMISSION');
  assert.equal(resolveDestination('   '), null);
});

test('central gate blocks legacy municipal and unsupported employment mock outputs', () => {
  const engine = new WhatsAppSessionEngine();
  for (const request of ['Tshwane rates and valuation objection', 'Code 14 driver permanent job with CV and Z83', 'Import phone cases from China', 'My medical aid rejected a PMB claim', 'Used iPhone with escrow', 'Manage our stokvel payouts', 'Post to Slack']) {
    const result = engine.processHeavyweightRuleBookRequest('27820000000', request, {}, { name: 'Test' });
    assert.ok(result, request);
    assert.equal(result.sentinelPause, 'Y');
    assert.match(result.fetcherOutputOrGap, /not connected/i);
    assert.match(result.finalRenderText, /not live yet/i);
    assert.doesNotMatch(result.finalRenderText, /TSH_998821|0 outstanding|active Code 14|4 active|R370 Grant active|matched with accredited/i);
  }
});

test('central heavyweight gate prevents legacy mock execution claims', () => {
  const engine = new WhatsAppSessionEngine();
  for (const request of [
    'I need a Home Affairs passport renewal',
    'My landlord is withholding my rental deposit',
    'Help me apply for a SASSA child support grant',
    'I need a SARS tax clearance certificate',
    'Find me a government tender'
  ]) {
    const result = engine.processHeavyweightRuleBookRequest('27820000000', request, {}, { name: 'Test' });
    assert.ok(result, request);
    assert.equal(result.sentinelPause, 'Y');
    assert.match(result.finalRenderText, /not live yet/);
    assert.match(result.fetcherOutputOrGap, /not connected/);
    assert.doesNotMatch(result.finalRenderText, /pre-filled|submitted|booked|approved|issued|ready for payment/i);
  }
});


test('CCMA, health and legal guides prepare evidence without claiming professional action', async () => {
  const { getHeavyweightGuide } = await import('../src/lib/heavyweightGuides.js');
  for (const id of ['CCMA', 'HEALTH', 'LEGAL']) {
    const guide = getHeavyweightGuide(id);
    assert.ok(guide.steps.length >= 5, id);
    assert.match(guide.officialUrl, /^https:\/\//, id);
    assert.ok(guide.checklist.length >= 4, id);
    assert.match(guide.nextStep, /verify|seek|check/i, id);
  }
  assert.match(getHeavyweightGuide('LEGAL').prompt, /not a lawyer/i);
  assert.match(getHeavyweightGuide('HEALTH').prompt, /not share/i);
});


test('municipal guide collects complaint facts without exposing account credentials', async () => {
  const { getHeavyweightGuide } = await import('../src/lib/heavyweightGuides.js');
  const guide = getHeavyweightGuide('MUNICIPAL');
  assert.ok(guide.steps.some((step) => /municipality/i.test(step.question)));
  assert.ok(guide.steps.some((step) => /account numbers/i.test(step.question)));
  assert.match(guide.nextStep, /differ by municipality/i);
  assert.match(guide.nextStep, /No complaint, payment or account change/i);
});


test('licensing and business regulatory guides preserve regulator-specific verification boundaries', async () => {
  const { getHeavyweightGuide } = await import('../src/lib/heavyweightGuides.js');
  const licensing = getHeavyweightGuide('LICENSING');
  const regulatory = getHeavyweightGuide('BUSINESS_REGULATORY');
  assert.ok(licensing.steps.length >= 5);
  assert.ok(regulatory.steps.length >= 5);
  assert.match(licensing.nextStep, /differ by licence type and province/i);
  assert.match(regulatory.nextStep, /differ significantly between regulators/i);
  assert.match(licensing.nextStep, /does not issue, renew or amend/i);
  assert.match(regulatory.nextStep, /does not grant accreditation or registration/i);
});


test('overlapping regulator keywords resolve to one clear destination', () => {
  assert.equal(resolveDestination('PSIRA registration for my security company')?.id, 'BUSINESS_REGULATORY');
  assert.equal(resolveDestination('drone remote pilot licence')?.id, 'LICENSING');
  assert.equal(resolveDestination('SABS fire safety certification')?.id, 'BUSINESS_REGULATORY');
});


test('agriculture and property management guides avoid collecting sensitive records or claiming external execution', async () => {
  const { getHeavyweightGuide } = await import('../src/lib/heavyweightGuides.js');
  const agriculture = getHeavyweightGuide('AGRICULTURE');
  const property = getHeavyweightGuide('PROPERTY_RENTALS');
  assert.ok(agriculture.steps.length >= 5);
  assert.ok(property.steps.length >= 5);
  assert.match(agriculture.nextStep, /does not approve funding or issue permits/i);
  assert.match(property.nextStep, /does not collect rent, screen tenants or make legal determinations/i);
});


test('financial-services guide supports provider verification without product advice or money handling', async () => {
  const { getHeavyweightGuide } = await import('../src/lib/heavyweightGuides.js');
  const guide = getHeavyweightGuide('FINANCIAL_REFERRALS');
  assert.ok(guide.steps.length >= 5);
  assert.match(guide.prompt, /do not recommend loans, insurance or investments/i);
  assert.match(guide.nextStep, /does not assess suitability/i);
  assert.match(guide.nextStep, /handle money/i);
});


test('stokvel guide prepares governance records without handling members money', async () => {
  const { getHeavyweightGuide } = await import('../src/lib/heavyweightGuides.js');
  const guide = getHeavyweightGuide('STOKVEL');
  assert.ok(guide.steps.length >= 5);
  assert.match(guide.prompt, /do not hold, transfer, collect or distribute/i);
  assert.match(guide.nextStep, /never handles or controls stokvel funds/i);
});


test('destination resolver exposes all equally ranked matches instead of hiding ambiguity', () => {
  const result = resolveDestination('flight hotel');
  assert.equal(result.ambiguous, true);
  assert.deepEqual(result.alternatives.map((item) => item.id).sort(), ['ACCOMMODATION_BOOKING', 'TRAVEL']);
});


test('WhatsApp task clarification stores the user choice before starting a destination', async () => {
  const engine = new WhatsAppSessionEngine();
  const task = { id: 1, intent: 'TRAVEL_BOOKING', summary: 'flight hotel', evidence: 'flight hotel', status: 'PENDING', route: { dispatch: 'DESTINATION_CLARIFICATION', candidates: [{ id: 'TRAVEL', label: 'Flights and travel' }, { id: 'ACCOMMODATION_BOOKING', label: 'Hotels and short-stay accommodation' }] } };
  const session = { pendingOrchestration: { tasks: [task], activeTaskId: null, status: 'AWAITING_TASK_SELECTION' }, pendingDestinationClarification: { taskId: 1, candidates: task.route.candidates } };
  engine.antiAbuse = { screenInboundMessage: () => ({ isBlocked: false }) };
  engine.getSession = async () => session;
  engine.saveSession = async () => {};
  const result = await engine.handleIncomingMessage('27820000000', '2');
  assert.match(result.text, /Hotels and short-stay accommodation/);
  assert.equal(task.destinationId, 'ACCOMMODATION_BOOKING');
  assert.equal(task.route.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(task.route.handler, 'HEAVYWEIGHT_GUIDE');
  assert.equal(task.status, 'PENDING');
  assert.equal(session.pendingDestinationClarification, undefined);
});


test('destination keyword matching respects whole words and avoids substring false positives', () => {
  assert.equal(resolveDestination('Passed Matric 2021')?.id ?? null, null);
  assert.equal(resolveDestination('Forward CV: Curriculum Vitae for a cashier')?.id, 'EMPLOYMENT');
  assert.equal(resolveDestination('ATR compliance report')?.id, 'BUSINESS_REGULATORY');
  assert.equal(resolveDestination('I need to renew my driving licences')?.id, 'LICENSING');
});


test('legacy heavyweight gate refuses to choose a tied destination automatically', () => {
  const engine = new WhatsAppSessionEngine();
  const result = engine.processHeavyweightRuleBookRequest('27820000000', 'flight hotel', {}, { name: 'Test' });
  assert.equal(result, null);
});


test('landlord deposit and repair wording prioritises rental disputes over incidental geyser work', () => {
  const match = resolveDestination('My landlord refuses to fix the geyser and wants to keep my deposit');
  assert.equal(match.id, 'RENTAL_HOUSING');
  assert.equal(match.ambiguous, false);
});


test('an OTHER classification cannot be overridden by raw ambiguous destination wording', async () => {
  const engine = new WhatsAppSessionEngine();
  const text = 'I need help with SASSA or NSFAS';
  await engine.onboardingEngine.saveUserProfile('27820000001', { name: 'Test User', location: 'Sandton, Johannesburg' });
  engine._lastAiInterpretation = {
    text,
    result: {
      ok: true,
      interpretation: {
        tasks: [{ intent: 'OTHER', summary: 'Unresolved request', evidence: text, confidence: 0.95, entities: {}, missing: [] }],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: 'What outcome do you need help with?'
      }
    }
  };
  const result = await engine.handleIncomingMessage('27820000001', text);
  assert.notEqual(result.type, 'DESTINATION_CLARIFICATION');
  assert.equal(engine.inMemorySessions.get('session:27820000001')?.pendingDestinationClarification, undefined);
  assert.doesNotMatch(result.text || '', /NSFAS Appeal|SASSA grant application/i);
});

test('every destination has an explicit guide, deterministic Rule Book, or declared session boundary', async () => {
  const { getHeavyweightGuide } = await import('../src/lib/heavyweightGuides.js');
  const { listRuleBookFlows } = await import('../src/lib/ruleBookRegistry.js');
  const ruleBookIds = new Set(listRuleBookFlows().map((flow) => flow.id));
  // These destinations intentionally use specialised session handlers or remain
  // unavailable until a provider/catalogue is connected. They are not preparation
  // guides and must never be described as completed external services.
  const sessionBoundaryIds = new Set([
    'EMPLOYMENT', 'TRAVEL', 'ACCOMMODATION_BOOKING', 'PAYMENTS',
    'REMITTANCE', 'RETAIL', 'GROCERY', 'COURIER', 'TRANSPORT',
    'WORK_AUTOMATION'
  ]);
  const destinations = listDestinations();
  for (const destination of destinations) {
    const hasGuide = Boolean(getHeavyweightGuide(destination.id)?.steps?.length);
    const hasRuleBook = ruleBookIds.has(destination.id);
    const hasDeclaredBoundary = sessionBoundaryIds.has(destination.id);
    assert.equal(
      Number(hasGuide || hasRuleBook || hasDeclaredBoundary),
      1,
      `destination must have at least one explicit implementation classification: ${destination.id}`
    );
  }
});

test('hotel and guesthouse requests cannot enter the residential rental dispute Rule Book', async () => {
  assert.equal(resolveDestination('find me accommodation in Durban')?.id, 'ACCOMMODATION_BOOKING');
  assert.equal(resolveDestination('book a hotel in Cape Town')?.id, 'ACCOMMODATION_BOOKING');
  assert.equal(resolveDestination('my landlord refuses to refund my rental accommodation deposit')?.id, 'RENTAL_HOUSING');
  const { getHeavyweightGuide } = await import('../src/lib/heavyweightGuides.js');
  const guide = getHeavyweightGuide('ACCOMMODATION_BOOKING');
  assert.ok(guide.steps.length >= 5);
  assert.match(guide.nextStep, /No room has been reserved and no payment has been made/i);
});

