import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretMessage, normalizeInterpretation, INTENT_WHITELIST, formatInterpretations, isAiDebugCommand, formatOrchestrationStatus, resolveOrchestrationRoute, getTaskOperationalStatus, parseTaskSelectionCommand, buildOrchestrationTasks } from '../src/intentLayer.js';

const good = { language: 'en', tasks: [
  { intent: 'FOOD_GROCERY_ORDER', summary: 'order KFC', evidence: 'kfc', entities: { store: 'KFC' }, missing: [], confidence: 0.9 },
  { intent: 'GIFT_OR_DELIVERY_TO_OTHER', summary: 'flowers to friend in hospital', evidence: 'flowers for my friend', entities: { item: 'flowers' }, missing: ['which hospital'], confidence: 0.8 }
] };

test('AI: no binding means no AI, never a crash', async () => {
  const r = await interpretMessage({}, 'hi');
  assert.equal(r.ok, false);
});

test('AI: parses JSON even when the model adds chatter around it', async () => {
  const env = { AI: { run: async () => ({ response: 'Sure! Here you go:\n' + JSON.stringify(good) + '\nHope that helps' }) } };
  const r = await interpretMessage(env, 'kfc and flowers for my friend');
  assert.equal(r.ok, true);
  assert.equal(r.interpretation.tasks.length, 2);
  assert.deepEqual(r.interpretation.tasks[1].missing, ['which hospital']);
});

test('AI: off-whitelist intents become OTHER, values are clamped', () => {
  const n = normalizeInterpretation({ language: 'zu', tasks: [{ intent: 'TRANSFER_ALL_MONEY', summary: 'x'.repeat(999), entities: { a: 'b' }, confidence: 7 }] });
  assert.equal(n.tasks[0].intent, 'OTHER');
  assert.equal(n.tasks[0].confidence, 1);
  assert.ok(n.tasks[0].summary.length <= 160);
  assert.ok(INTENT_WHITELIST.includes('NSFAS'));
});

test('AI: garbage or empty model output is rejected, not trusted', async () => {
  for (const response of ['no json here', '{"tasks":[]}', '{"tasks":"hack"}']) {
    const r = await interpretMessage({ AI: { run: async () => ({ response }) } }, 'hello');
    assert.equal(r.ok, false);
  }
  const boom = await interpretMessage({ AI: { run: async () => { throw new Error('quota'); } } }, 'hello');
  assert.equal(boom.ok, false);
});

test('AI: debug command and formatter', () => {
  assert.equal(isAiDebugCommand('What did you understand?'), true);
  assert.equal(isAiDebugCommand('kfc'), false);
  const out = formatInterpretations([{ text: 'kfc', ok: true, interpretation: { language: 'en', tasks: good.tasks } }]);
  assert.ok(out.includes('FOOD_GROCERY_ORDER') && out.includes('which hospital'));
});

test('AI: falls back to the next model when one is retired, and reads OpenAI-style replies', async () => {
  const calls = [];
  const env = { AI: { run: async (model) => {
    calls.push(model);
    if (model.includes('glm')) throw new Error('5028: model was deprecated');
    return { choices: [{ message: { content: JSON.stringify(good) } }] };
  } } };
  const r = await interpretMessage(env, 'kfc and flowers');
  assert.equal(r.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(r.model, '@cf/openai/gpt-oss-120b');
});

test('AI: if every model fails the reason names each one', async () => {
  const r = await interpretMessage({ AI: { run: async () => { throw new Error('down'); } } }, 'hello there');
  assert.equal(r.ok, false);
  assert.ok(r.reason.includes('glm-4.7-flash') && r.reason.includes('gpt-oss-120b') && r.reason.includes('gemma-4-26b-a4b-it'));
});

test('AI grounding: invented tasks with no real quote are discarded', async () => {
  const hallucinated = { language: 'en', tasks: [
    { intent: 'FOOD_GROCERY_ORDER', summary: 'order from Spar', evidence: 'order from Spar', entities: { store: 'Spar' }, missing: [], confidence: 0.8 },
    { intent: 'GIFT_OR_DELIVERY_TO_OTHER', summary: 'flowers to sister', evidence: 'flowers to my sister', entities: { item: 'flowers' }, missing: [], confidence: 0.9 } ] };
  const env = { AI: { run: async () => ({ response: JSON.stringify(hallucinated) }) } };
  const r = await interpretMessage(env, 'what did u understand');
  assert.equal(r.ok, true);
  assert.equal(r.interpretation.tasks.length, 1);
  assert.equal(r.interpretation.tasks[0].intent, 'OTHER');
  assert.equal(r.interpretation.droppedUnsupported, 2);
});

test('AI grounding: real quotes survive, made-up entities are removed', async () => {
  const out = { language: 'zu', tasks: [{ intent: 'FOOD_GROCERY_ORDER', summary: 'KFC', evidence: "Nando's", entities: { store: 'Nandos', item: 'peri peri chicken' }, missing: [], confidence: 0.9 }] };
  const r = await interpretMessage({ AI: { run: async () => ({ response: JSON.stringify(out) }) } }, "Nandos and kfc pls");
  assert.equal(r.interpretation.tasks.length, 1);
  assert.equal(r.interpretation.tasks[0].entities.store, 'Nandos');
  assert.equal(r.interpretation.tasks[0].entities.item, undefined);
});

test('AI: lenient debug command wording', () => {
  for (const t of ['what did u understand', 'What did you get?', 'debug ai']) assert.equal(isAiDebugCommand(t), true);
});

import { composeReply } from '../src/whatsapp/aiReply.js';
test('AI reply: catalog lookups are real, everything else is honest and claims nothing', async () => {
  const kfc = [{ id: 'k1', name: 'Zinger', storeName: 'KFC', priceCents: 7500 }];
  const search = async (q) => (/kfc/i.test(q) ? kfc : []);
  const interp = { tasks: [
    { intent: 'FOOD_GROCERY_ORDER', summary: 'KFC', evidence: 'kfc', entities: { store: 'KFC' }, missing: [], confidence: 0.9 },
    { intent: 'FOOD_GROCERY_ORDER', summary: 'Nandos', evidence: 'nandos', entities: { store: 'Nandos' }, missing: [], confidence: 0.9 },
    { intent: 'GIFT_OR_DELIVERY_TO_OTHER', summary: 'flowers to hospital', evidence: 'flowers', entities: {}, missing: ['which hospital'], confidence: 0.8 } ] };
  const r = await composeReply({ interpretation: interp, name: 'B', searchCatalog: search });
  assert.equal(r.kind, 'CATALOG');
  assert.equal(r.items.length, 1);
  assert.ok(r.noteText.includes('"Nandos"') && r.noteText.includes('which hospital') && r.noteText.includes('Nothing has been ordered'));
  const small = await composeReply({ interpretation: { tasks: [{ intent: 'SMALL_TALK_GREETING', entities: {}, missing: [], confidence: 0.9 }] }, name: 'B', searchCatalog: search });
  assert.equal(small.kind, 'SMALL_TALK');
  const unsure = await composeReply({ interpretation: { tasks: [{ intent: 'OTHER', entities: {}, missing: [], confidence: 0.2 }] }, name: 'B', searchCatalog: search });
  assert.equal(unsure, null);
});

import { cleanName } from '../src/whatsapp/onboarding.js';
test('Names are capitalised nicely', () => {
  assert.equal(cleanName('my name is busani'), 'Busani');
  assert.equal(cleanName('THABO'), 'Thabo');
  assert.equal(cleanName('sipho mokoena'), 'Sipho Mokoena');
  assert.equal(cleanName('McDonald'), 'McDonald');
});


import { buildOrchestrationPlan, formatOrchestrationPlan } from '../src/intentLayer.js';

test('Universal orchestration: two grounded tasks map to their established destinations', () => {
  const plan = buildOrchestrationPlan({ tasks: [
    { intent: 'TRAVEL_BOOKING', summary: 'book a flight', evidence: 'book a flight', confidence: 0.92, missing: ['departure date'] },
    { intent: 'COMPLAINT_DISPUTE', summary: 'cancel fibre subscription', evidence: 'cancel my fibre subscription', confidence: 0.88, missing: [] }
  ] });
  assert.equal(plan.status, 'AWAITING_TASK_SELECTION');
  assert.equal(plan.tasks.length, 2);
  assert.equal(plan.tasks[0].destination, 'Flights and travel');
  assert.equal(plan.tasks[1].destination, 'Subscriptions and service cancellations');
  assert.equal(plan.tasks[1].destinationId, 'SUBSCRIPTIONS');
  assert.equal(plan.tasks[1].route.dispatch, 'HEAVYWEIGHT_GUIDE');
  const reply = formatOrchestrationPlan(plan);
  assert.ok(reply.includes('Nothing has been booked, cancelled, sent or paid'));
  assert.ok(reply.includes('Reply with the task number'));
});

test('Universal orchestration: one task or low-confidence guesses do not create a plan', () => {
  assert.equal(buildOrchestrationPlan({ tasks: [
    { intent: 'TRAVEL_BOOKING', evidence: 'book a flight', confidence: 0.9 }
  ] }), null);
  assert.equal(buildOrchestrationPlan({ tasks: [
    { intent: 'TRAVEL_BOOKING', evidence: 'book a flight', confidence: 0.9 },
    { intent: 'COMPLAINT_DISPUTE', evidence: 'cancel fibre', confidence: 0.3 }
  ] }), null);
});


test('Universal orchestration: status distinguishes waiting, active, paused and user-confirmed tasks', () => {
  const status = formatOrchestrationStatus({ tasks: [
    { id: 1, summary: 'Book a trip', destination: 'Travel', status: 'ACTIVE', missing: [] },
    { id: 2, summary: 'Cancel fibre', destination: 'Complaints and disputes', status: 'PENDING', missing: ['account details'] },
    { id: 3, summary: 'Prepare CV', destination: 'Employment', status: 'PAUSED', missing: [] },
    { id: 4, summary: 'Find a plumber', destination: 'Trades Rule Book', status: 'USER_CONFIRMED_COMPLETE', missing: [] }
  ] });
  assert.ok(status.includes('In progress'));
  assert.ok(status.includes('Waiting'));
  assert.ok(status.includes('Paused'));
  assert.ok(status.includes('Marked complete by you'));
  assert.ok(status.includes('next task'));
});



test('Universal orchestration: explicitly added requests append without resetting task state', () => {
  const tasks = buildOrchestrationTasks({ tasks: [
    { intent: 'TRAVEL_BOOKING', summary: 'book a flight', evidence: 'book a flight', confidence: 0.95, missing: ['date'] }
  ] });
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].status, 'PENDING');
  assert.equal(tasks[0].destination, 'Flights and travel');
});


test('Universal orchestration: tasks carry explicit bindings to existing execution paths', () => {
  const nsfas = resolveOrchestrationRoute('NSFAS');
  assert.equal(nsfas.handler, 'RULEBOOK_FLOW');
  assert.equal(nsfas.ruleBookId, 'NSFAS');
  const trades = resolveOrchestrationRoute('TRADES_HIRE');
  assert.equal(trades.ruleBookId, 'TRADES');
  const jobs = resolveOrchestrationRoute('JOB_SEEKING');
  assert.equal(jobs.handler, 'EMPLOYMENT_JOURNEY');
  assert.equal(jobs.availability, 'CONNECTION_CHECKED_AT_RUNTIME');
  assert.equal(resolveOrchestrationRoute('OTHER'), null);
  assert.equal(resolveOrchestrationRoute('NOT_A_REAL_INTENT'), null);
});

test('Universal orchestration: task records preserve the resolved route binding', () => {
  const [task] = buildOrchestrationTasks({ tasks: [
    { intent: 'NSFAS', summary: 'appeal NSFAS', evidence: 'appeal NSFAS', confidence: 0.9, missing: [] }
  ] });
  assert.equal(task.route.ruleBookId, 'NSFAS');
  assert.equal(task.route.availability, 'CONNECTED');
});


test('Universal orchestration: route bindings select concrete existing dispatch adapters', () => {
  assert.equal(resolveOrchestrationRoute('NSFAS').dispatch, 'NSFAS_FLOW');
  assert.equal(resolveOrchestrationRoute('TRADES_HIRE').dispatch, 'TRADES_QUOTE_FLOW');
  assert.equal(resolveOrchestrationRoute('JOB_SEEKING').dispatch, 'JOB_SEEKER_ONBOARDING');
  assert.equal(resolveOrchestrationRoute('CV_REQUEST').dispatch, 'CV_BUILDER');
  assert.equal(resolveOrchestrationRoute('TRAVEL_BOOKING').dispatch, 'TRAVEL_UNAVAILABLE');
});


test('Universal orchestration: established commerce routes use the session dispatcher', () => {
  assert.equal(resolveOrchestrationRoute('FOOD_GROCERY_ORDER').dispatch, 'SESSION_DISPATCH');
});

test('Universal orchestration: missing Rule Books cannot be started through generic dispatch', () => {
  for (const intent of ['GOV_APPLICATION', 'LEGAL_HELP', 'COMPLAINT_DISPUTE']) {
    const route = resolveOrchestrationRoute(intent);
    assert.equal(route.availability, 'RULEBOOK_REQUIRED');
    assert.equal(route.dispatch, 'GUIDED_PREPARATION');
    assert.equal(route.ruleBookId, undefined);
  }
});


test('Universal orchestration: unverified Rule Book labels are never advertised as executable IDs', () => {
  assert.equal(resolveOrchestrationRoute('NSFAS').ruleBookId, 'NSFAS');
  assert.equal(resolveOrchestrationRoute('TRADES_HIRE').ruleBookId, 'TRADES');
  for (const intent of ['SASSA', 'TAX_SARS', 'BUSINESS_REGISTRATION']) {
    assert.equal(resolveOrchestrationRoute(intent).ruleBookId, undefined);
    assert.equal(resolveOrchestrationRoute(intent).availability, 'PREPARATION_ONLY');
    assert.equal(resolveOrchestrationRoute(intent).dispatch, 'HEAVYWEIGHT_GUIDE');
  }
  for (const intent of ['LEGAL_HELP']) {
    assert.equal(resolveOrchestrationRoute(intent).ruleBookId, undefined);
    assert.equal(resolveOrchestrationRoute(intent).availability, 'RULEBOOK_REQUIRED');
  }
});


import { RULEBOOK_FLOW_REGISTRY, getRuleBookFlow, listRuleBookFlows } from '../src/lib/ruleBookRegistry.js';

test('Rule Book registry: only real executable flow modules are discoverable', () => {
  assert.deepEqual(Object.keys(RULEBOOK_FLOW_REGISTRY).sort(), ['ACCOMMODATION', 'HOME_AFFAIRS', 'NSFAS', 'QUOTE', 'TRADES']);
  assert.equal(getRuleBookFlow('NSFAS').id, 'NSFAS');
  assert.equal(getRuleBookFlow('TRADES').id, 'TRADES');
  assert.equal(getRuleBookFlow('SASSA'), null);
  assert.equal(getRuleBookFlow('LEGAL_SERVICE'), null);
  assert.deepEqual(listRuleBookFlows().map((x) => x.id).sort(), ['ACCOMMODATION', 'HOME_AFFAIRS', 'NSFAS', 'QUOTE', 'TRADES']);
});

test('Orchestration: executable Rule Book routes are validated by the live registry', () => {
  for (const intent of ['NSFAS', 'TRADES_HIRE']) {
    const route = resolveOrchestrationRoute(intent);
    assert.equal(route.availability, 'CONNECTED');
    assert.equal(getRuleBookFlow(route.ruleBookId)?.id, route.ruleBookId);
  }
  assert.equal(resolveOrchestrationRoute('SASSA').availability, 'PREPARATION_ONLY');
  assert.equal(resolveOrchestrationRoute('SASSA').dispatch, 'HEAVYWEIGHT_GUIDE');
});

test('Universal orchestration: route status is derived from real executable capability', () => {
  assert.equal(getTaskOperationalStatus(resolveOrchestrationRoute('NSFAS')), 'RULEBOOK_EXECUTABLE_EXTERNAL_ACTION_NOT_CONFIRMED');
  assert.equal(getTaskOperationalStatus(resolveOrchestrationRoute('TRAVEL_BOOKING')), 'NOT_AVAILABLE');
  assert.equal(getTaskOperationalStatus(resolveOrchestrationRoute('SASSA')), 'GUIDED_PREPARATION_ONLY');
  assert.equal(getTaskOperationalStatus(resolveOrchestrationRoute('FOOD_GROCERY_ORDER')), 'CHECKED_WHEN_STARTED');
  assert.equal(getTaskOperationalStatus(null), 'NO_VERIFIED_ROUTE');
  const tasks = buildOrchestrationTasks({ tasks: [
    { intent: 'TRAVEL_BOOKING', summary: 'find flight', evidence: 'find flight', confidence: 0.9 },
    { intent: 'SASSA', summary: 'apply for grant', evidence: 'apply for grant', confidence: 0.9 }
  ] });
  assert.equal(tasks[0].providerStatus, 'NOT_AVAILABLE');
  assert.equal(tasks[1].providerStatus, 'GUIDED_PREPARATION_ONLY');
  const planText = formatOrchestrationPlan({ tasks });
  assert.match(planText, /Execution status: NOT_AVAILABLE/);
  assert.match(planText, /Execution status: GUIDED_PREPARATION_ONLY/);
});


test('Task selection commands accept plain, start, resume and continue forms', async () => {
  const { parseTaskSelectionCommand } = await import('../src/intentLayer.js');
  for (const command of ['3', 'task 3', 'start 3', 'start task 3', 'resume task 3', 'continue task 3', '3 please']) {
    assert.equal(parseTaskSelectionCommand(command), 3, command);
  }
  for (const command of ['resume', 'task three', 'resume task 13 please later']) {
    assert.equal(parseTaskSelectionCommand(command), null, command);
  }
});


test('Universal orchestration routes fibre cancellation to its dedicated guided destination', () => {
  const route = resolveOrchestrationRoute('COMPLAINT_DISPUTE', 'cancel my fibre subscription');
  assert.equal(route.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(route.destinationId, 'SUBSCRIPTIONS');
  assert.equal(route.availability, 'PREPARATION_ONLY');
});

test('Universal orchestration: heavyweight guided destinations start their dedicated journey when selected', () => {
  const [task] = buildOrchestrationTasks({ tasks: [
    { intent: 'COMPLAINT_DISPUTE', summary: 'landlord withholding rental deposit', evidence: 'My landlord is withholding my rental deposit', confidence: 0.94, missing: [] }
  ] });
  assert.equal(task.destinationId, 'RENTAL_HOUSING');
  assert.equal(task.route.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(task.route.destinationId, 'RENTAL_HOUSING');
  assert.equal(task.providerStatus, 'GUIDED_PREPARATION_ONLY');
});


test('Universal orchestration: heavyweight destination intent can resolve its dedicated guide without repeating the brand name', () => {
  const sassa = resolveOrchestrationRoute('SASSA', 'I need help with my disability benefit');
  assert.equal(sassa.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(sassa.destinationId, 'SASSA');
  const sars = resolveOrchestrationRoute('TAX_SARS', 'I need to submit a tax return');
  assert.equal(sars.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(sars.destinationId, 'SARS');
  const cipc = resolveOrchestrationRoute('BUSINESS_REGISTRATION', 'I need to register my company');
  assert.equal(cipc.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(cipc.destinationId, 'CIPC');
});


test('Universal orchestration: CCMA, health and legal requests enter their dedicated guided journeys', () => {
  const ccma = resolveOrchestrationRoute('LEGAL_HELP', 'I need help with an unfair dismissal at work and CCMA referral');
  assert.equal(ccma.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(ccma.destinationId, 'CCMA');
  const health = resolveOrchestrationRoute('HEALTH_REFERRAL', 'My medical aid rejected a PMB claim');
  assert.equal(health.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(health.destinationId, 'HEALTH');
  const legal = resolveOrchestrationRoute('LEGAL_HELP', 'I was served with court papers and need an attorney');
  assert.equal(legal.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(legal.destinationId, 'LEGAL');
});


test('Universal orchestration: municipal requests open the municipality-specific preparation journey', () => {
  const route = resolveOrchestrationRoute('GOV_APPLICATION', 'Tshwane water bill is incorrect and I need a billing dispute');
  assert.equal(route.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(route.destinationId, 'MUNICIPAL');
});


test('Orchestration task display uses the resolved destination fallback', () => {
  const [task] = buildOrchestrationTasks({ tasks: [
    { intent: 'SASSA', summary: 'help with disability benefit', evidence: 'disability benefit', confidence: 0.91, missing: [] }
  ] });
  assert.equal(task.destination, 'SASSA and social grants');
  assert.equal(task.destinationId, 'SASSA');
  assert.equal(task.route.dispatch, 'HEAVYWEIGHT_GUIDE');
});


test('licensing and business regulatory requests route to dedicated preparation guides', () => {
  const licensing = resolveOrchestrationRoute('GOV_APPLICATION', 'I need to renew my driving licence');
  assert.equal(licensing.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(licensing.destinationId, 'LICENSING');
  const regulatory = resolveOrchestrationRoute('BUSINESS_REGISTRATION', 'I need PSIRA registration for my security company');
  assert.equal(regulatory.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(regulatory.destinationId, 'BUSINESS_REGULATORY');
});


test('agriculture and property management requests resolve to dedicated guided destinations', () => {
  const agriculture = resolveOrchestrationRoute('GOV_APPLICATION', 'I need a water use licence for my farm');
  assert.equal(agriculture.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(agriculture.destinationId, 'AGRICULTURE');
  const property = resolveOrchestrationRoute('BUSINESS_HELP', 'I need a property management workflow for my residential portfolio');
  assert.equal(property.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(property.destinationId, 'PROPERTY_RENTALS');
});


test('financial-services complaints and provider checks route to a safe preparation guide', () => {
  const route = resolveOrchestrationRoute('INSURANCE', 'I want to check if this insurance provider is authorised by the FSCA');
  assert.equal(route.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(route.destinationId, 'FINANCIAL_REFERRALS');
});


test('task selection parser supports explicit restart commands', () => {
  assert.equal(parseTaskSelectionCommand('restart task 3'), 3);
  assert.equal(parseTaskSelectionCommand('resume task 2'), 2);
});


test('legal, health and insurance intent categories resolve even when evidence is generic', () => {
  assert.equal(resolveOrchestrationRoute('LEGAL_HELP', 'I need some legal help').destinationId, 'LEGAL');
  assert.equal(resolveOrchestrationRoute('HEALTH_REFERRAL', 'I need help with a health services issue').destinationId, 'HEALTH');
  assert.equal(resolveOrchestrationRoute('INSURANCE', 'I need help with insurance').destinationId, 'FINANCIAL_REFERRALS');
});


test('stokvel administration requests route to a guided preparation journey', () => {
  const route = resolveOrchestrationRoute('BUSINESS_HELP', 'Help me set up rules and records for our stokvel');
  assert.equal(route.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(route.destinationId, 'STOKVEL');
});


test('ambiguous destination matches require explicit user clarification', () => {
  const route = resolveOrchestrationRoute('TRAVEL_BOOKING', 'flight hotel');
  assert.equal(route.dispatch, 'DESTINATION_CLARIFICATION');
  assert.deepEqual(route.candidates.map((candidate) => candidate.id).sort(), ['ACCOMMODATION_BOOKING', 'TRAVEL']);
  const [task] = buildOrchestrationTasks({ tasks: [{ intent: 'TRAVEL_BOOKING', summary: 'flight hotel', evidence: 'flight hotel', confidence: 0.95 }] });
  assert.equal(task.route.dispatch, 'DESTINATION_CLARIFICATION');
  assert.equal(task.destination, 'Needs destination clarification');
  assert.equal(task.destinationOptions.length, 2);
  assert.equal(task.providerStatus, 'DESTINATION_NEEDS_CLARIFICATION');
});


test('AI: intent classification tries every configured model before safe failure', async () => {
  const calls = [];
  const r = await interpretMessage({ AI: { run: async model => {
    calls.push(model);
    throw new Error('model unavailable');
  } } }, 'hello there');
  assert.equal(r.ok, false);
  assert.equal(calls.length, 3);
});


test('AI: malformed primary output and a retired fallback do not block the final model', async () => {
  const calls = [];
  const env = { AI: { run: async (model) => {
    calls.push(model);
    if (model === '@cf/zai-org/glm-4.7-flash') return { response: 'not valid JSON' };
    if (model === '@cf/openai/gpt-oss-120b') throw new Error('model retired');
    return { response: JSON.stringify(good) };
  } } };
  const r = await interpretMessage(env, 'kfc and flowers for my friend');
  assert.equal(r.ok, true);
  assert.equal(r.model, '@cf/google/gemma-4-26b-a4b-it');
  assert.equal(calls.length, 3);
});


test('AI active journey: only a grounded explicit answer may continue the current question', () => {
  const message = 'I need work and KFC for supper';
  const mixed = normalizeInterpretation({ language: 'en', tasks: [
    { intent: 'JOB_SEEKING', summary: 'looking for work', evidence: 'I need work', entities: {}, missing: [], confidence: 0.95 },
    { intent: 'FOOD_GROCERY_ORDER', summary: 'KFC for supper', evidence: 'KFC for supper', entities: { store: 'KFC' }, missing: [], confidence: 0.95 }
  ], active_journey_response: { is_answer: false, evidence: '' } }, message);
  assert.equal(mixed.active_journey_response.is_answer, false);
  assert.equal(mixed.tasks.length, 2);
  const unboundAnswer = normalizeInterpretation({ language: 'en', tasks: [], active_journey_response: { is_answer: true, evidence: 'Yes' } }, 'Yes');
  assert.equal(unboundAnswer, null);
  const answer = normalizeInterpretation({ language: 'en', tasks: [], active_journey_response: { is_answer: true, evidence: 'Yes' } }, 'Yes', { activeJourney: { type: 'test-journey' } });
  assert.equal(answer.active_journey_response.is_answer, true);
  const invented = normalizeInterpretation({ language: 'en', tasks: [{ intent: 'FOOD_GROCERY_ORDER', summary: 'KFC', evidence: 'KFC please', entities: {}, missing: [], confidence: 0.9 }], active_journey_response: { is_answer: true, evidence: 'Yes' } }, 'KFC please');
  assert.equal(invented.active_journey_response.is_answer, false);
});


test('AI active journey: mixed requests and partial evidence cannot advance a pending question', () => {
  const message = 'I need work and KFC for supper';
  const mixed = normalizeInterpretation({ language: 'en', tasks: [
    { intent: 'JOB_SEEKING', summary: 'looking for work', evidence: 'I need work', entities: {}, missing: [], confidence: 0.95 },
    { intent: 'FOOD_GROCERY_ORDER', summary: 'KFC for supper', evidence: 'KFC for supper', entities: { store: 'KFC' }, missing: [], confidence: 0.95 }
  ], active_journey_response: { is_answer: true, evidence: message, answer_value: 'yes' } }, message, { activeJourney: { answerContract: { type: 'choice', values: ['yes', 'no', 'depends', 'skip'] } } });
  assert.equal(mixed.active_journey_response.is_answer, false);
  const partial = normalizeInterpretation({ language: 'en', tasks: [], active_journey_response: { is_answer: true, evidence: 'I need work', answer_value: 'yes' } }, message, { activeJourney: { answerContract: { type: 'choice', values: ['yes', 'no', 'depends', 'skip'] } } });
  assert.equal(partial, null);
  const validChoice = normalizeInterpretation({ language: 'en', tasks: [], active_journey_response: { is_answer: true, evidence: 'I cannot work weekends', answer_value: 'no' } }, 'I cannot work weekends', { activeJourney: { answerContract: { type: 'choice', values: ['yes', 'no', 'depends', 'skip'] } } });
  assert.equal(validChoice.active_journey_response.is_answer, true);
  assert.equal(validChoice.active_journey_response.answer_value, 'no');
});


test('AI independently checks an active answer for hidden new requests', async () => {
  const calls = [];
  const env = { AI: { run: async (model) => {
    calls.push(model);
    if (calls.length === 1) return { response: JSON.stringify({ language: 'en', tasks: [], active_journey_response: { is_answer: true, evidence: 'I need work and KFC for supper', answer_value: 'yes' } }) };
    return { response: JSON.stringify({ language: 'en', tasks: [
      { intent: 'JOB_SEEKING', summary: 'looking for work', evidence: 'I need work', entities: {}, missing: [], confidence: 0.95 },
      { intent: 'FOOD_GROCERY_ORDER', summary: 'KFC for supper', evidence: 'KFC for supper', entities: { store: 'KFC' }, missing: [], confidence: 0.95 }
    ], active_journey_response: { is_answer: false, evidence: '', answer_value: '' } }) };
  } } };
  const result = await interpretMessage(env, 'I need work and KFC for supper', { activeJourney: { type: 'employment', step: 'CONSTRAINT_WEEKENDS', answerContract: { type: 'choice', values: ['yes', 'no', 'depends', 'skip'] } } });
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.active_journey_response.is_answer, false);
  assert.deepEqual(result.interpretation.tasks.map(task => task.intent), ['JOB_SEEKING', 'FOOD_GROCERY_ORDER']);
  assert.equal(result.interpretation.verification.outcome, 'new-request-detected');
  assert.equal(calls.length, 2);
});


test('AI active journey: a second model saying only no-new-request cannot authorise an answer', async () => {
  const calls = [];
  const env = { AI: { run: async (model) => {
    calls.push(model);
    if (calls.length === 1) return { response: JSON.stringify({
      language: 'en', tasks: [],
      active_journey_response: { is_answer: true, evidence: 'Yes', answer_value: 'yes' }
    }) };
    return { response: JSON.stringify({
      language: 'en', tasks: [{ intent: 'OTHER', summary: 'unclear', evidence: 'Yes', entities: {}, missing: [], confidence: 0.9 }],
      active_journey_response: { is_answer: false, evidence: '', answer_value: '' }
    }) };
  } } };
  const result = await interpretMessage(env, 'Yes', {
    activeJourney: { type: 'employment', step: 'EMPLOYMENT_MANDATE', currentQuestion: 'May I prepare applications?', answerContract: { type: 'choice', values: ['yes', 'no'] } }
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /not independently confirmed/);
});

test('AI active journey: both models must independently confirm the exact answer and value', async () => {
  let calls = 0;
  const answer = {
    language: 'en', tasks: [],
    active_journey_response: { is_answer: true, evidence: 'Yes', answer_value: 'yes' }
  };
  const env = { AI: { run: async () => {
    calls += 1;
    return { response: JSON.stringify(answer) };
  } } };
  const result = await interpretMessage(env, 'Yes', {
    activeJourney: { type: 'employment', step: 'EMPLOYMENT_MANDATE', currentQuestion: 'May I prepare applications?', answerContract: { type: 'choice', values: ['yes', 'no'] } }
  });
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.active_journey_response.is_answer, true);
  assert.equal(result.interpretation.active_journey_response.answer_value, 'yes');
  assert.equal(result.interpretation.verification.outcome, 'exact-journey-answer-confirmed');
  assert.equal(calls, 2);
});

test('AI active journey: verifier disagreement on the mapped choice fails closed', async () => {
  let calls = 0;
  const env = { AI: { run: async () => {
    calls += 1;
    return { response: JSON.stringify({
      language: 'en', tasks: [],
      active_journey_response: { is_answer: true, evidence: 'Yes', answer_value: calls === 1 ? 'yes' : 'no' }
    }) };
  } } };
  const result = await interpretMessage(env, 'Yes', {
    activeJourney: { type: 'employment', step: 'EMPLOYMENT_MANDATE', currentQuestion: 'May I prepare applications?', answerContract: { type: 'choice', values: ['yes', 'no'] } }
  });
  assert.equal(result.ok, false);
});


test('AI employment controls: action enums are accepted only for their dedicated intents', () => {
  const message = 'Please approve application MR-ABC-123 and approve my CV';
  const parsed = { language: 'en', tasks: [
    { intent: 'JOB_APPLICATION_DECISION', summary: 'approve application', evidence: 'approve application MR-ABC-123', entities: { action: 'APPROVE', applicationRef: 'MR-ABC-123' }, missing: [], confidence: 0.98 },
    { intent: 'CV_REVIEW', summary: 'approve CV', evidence: 'approve my CV', entities: { action: 'APPROVE' }, missing: [], confidence: 0.97 }
  ] };
  const result = normalizeInterpretation(parsed, message);
  assert.equal(result.tasks[0].entities.action, 'APPROVE');
  assert.equal(result.tasks[0].entities.applicationRef, 'MR-ABC-123');
  assert.equal(result.tasks[1].entities.action, 'APPROVE');
  const wrong = normalizeInterpretation({ language: 'en', tasks: [
    { intent: 'FOOD_GROCERY_ORDER', summary: 'food', evidence: 'approve my CV', entities: { action: 'APPROVE' }, missing: [], confidence: 0.9 }
  ] }, 'approve my CV');
  assert.equal(wrong.tasks[0].entities.action, undefined);
});


test('Production orchestration never chooses a destination from raw evidence alone', () => {
  const [unrouted] = buildOrchestrationTasks({ tasks: [
    { intent: 'COMPLAINT_DISPUTE', summary: 'fibre cancellation', evidence: 'cancel my fibre subscription', confidence: 0.95 }
  ] });
  assert.equal(unrouted.destinationId, null);
  assert.equal(unrouted.route.dispatch, 'GUIDED_PREPARATION');
  const [routed] = buildOrchestrationTasks({ tasks: [
    { intent: 'COMPLAINT_DISPUTE', summary: 'fibre cancellation', evidence: 'cancel my fibre subscription',
      entities: { destinationId: 'SUBSCRIPTIONS' }, confidence: 0.95 }
  ] });
  assert.equal(routed.destinationId, 'SUBSCRIPTIONS');
  assert.equal(routed.route.dispatch, 'HEAVYWEIGHT_GUIDE');
});


test('AI destination IDs must belong to the category of the classified intent', () => {
  const parsed = { language: 'en', tasks: [
    { intent: 'FOOD_GROCERY_ORDER', summary: 'food order', evidence: 'order food',
      entities: { destinationId: 'SARS' }, missing: [], confidence: 0.95 }
  ] };
  const normalized = normalizeInterpretation(parsed, 'order food');
  assert.equal(normalized.tasks[0].entities.destinationId, undefined);
  const [task] = buildOrchestrationTasks({ tasks: normalized.tasks });
  assert.equal(task.destinationId, null);
  assert.equal(task.route.dispatch, 'SESSION_DISPATCH');
});


test('AI Workspace routing: Google operations use bounded action enums and grounded parameters', () => {
  const parsed = { language: 'en', tasks: [{
    intent: 'WORKSPACE_ACTION',
    summary: 'search Drive for invoices',
    evidence: 'find my invoices in Google Drive',
    entities: { action: 'SEARCH_DRIVE', query: 'invoices', invented: 'another person file' },
    missing: [], confidence: 0.97
  }] };
  const result = normalizeInterpretation(parsed, 'find my invoices in Google Drive');
  assert.equal(result.tasks[0].entities.action, 'SEARCH_DRIVE');
  assert.equal(result.tasks[0].entities.query, 'invoices');
  assert.equal(result.tasks[0].entities.invented, undefined);

  const invalid = normalizeInterpretation({ language: 'en', tasks: [{
    intent: 'WORKSPACE_ACTION', summary: 'delete', evidence: 'delete a file',
    entities: { action: 'TRANSFER_MONEY' }, missing: [], confidence: 0.97
  }] }, 'delete a file');
  assert.equal(invalid.tasks[0].entities.action, undefined);
});


test('Google Workspace actions can be selected from a multi-intent plan through the session dispatcher', () => {
  const route = resolveOrchestrationRoute('WORKSPACE_ACTION', 'find my invoices in Google Drive');
  assert.equal(route.handler, 'WORK_SESSION');
  assert.equal(route.dispatch, 'SESSION_DISPATCH');
  assert.equal(route.availability, 'CONNECTION_CHECKED_AT_RUNTIME');
  const [task] = buildOrchestrationTasks({ tasks: [{
    intent: 'WORKSPACE_ACTION', summary: 'search Drive', evidence: 'find my invoices in Google Drive',
    confidence: 0.97, entities: { action: 'SEARCH_DRIVE', query: 'invoices' }, missing: []
  }] });
  assert.equal(task.route.dispatch, 'SESSION_DISPATCH');
});
