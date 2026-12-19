import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { processRound2RuleBookRequest } from '../src/whatsapp/round2Handlers.js';
import { hashExecutionPayload } from '../src/lib/executionEngine.js';
import { buildOrchestrationTasks } from '../src/intentLayer.js';

function cacheTask(engine, text, intent) {
  engine._lastAiInterpretation = { text, result: { ok: true, interpretation: {
    tasks: [{ intent, summary: text, evidence: text, entities: {}, missing: [], confidence: 0.98 }],
    active_journey_response: { is_answer: false, is_help_request: false, evidence: '', journey_type: '' },
    clarifying_question: null
  } } };
}
function cacheAnswer(engine, text) {
  engine._lastAiInterpretation = { text, result: { ok: true, interpretation: {
    tasks: [],
    active_journey_response: { is_answer: true, is_help_request: false, evidence: text, journey_type: 'RULEBOOK' },
    clarifying_question: null
  } } };
}


test('one-shot heavyweight dispatch must match the durable active task record', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    pendingOrchestration: {
      activeTaskId: 1,
      tasks: [{
        id: 1,
        status: 'ACTIVE',
        intent: 'COMPLAINT_DISPUTE',
        evidence: 'My landlord is withholding my rental deposit',
        route: { dispatch: 'HEAVYWEIGHT_GUIDE', destinationId: 'RENTAL_HOUSING' }
      }]
    }
  };
  const dispatch = {
    taskId: 1,
    intent: 'COMPLAINT_DISPUTE',
    evidence: 'My landlord is withholding my rental deposit',
    dispatch: 'HEAVYWEIGHT_GUIDE',
    destinationId: 'RENTAL_HOUSING'
  };
  const started = engine.processHeavyweightRuleBookRequest('27820000000', 'Rental housing disputes', session, {}, dispatch);
  assert.equal(started?.type, 'HEAVYWEIGHT_GUIDE');
  assert.equal(session.heavyweightJourney?.destinationId, 'RENTAL_HOUSING');

  const forged = engine.processHeavyweightRuleBookRequest('27820000000', 'Flights and travel', session, {}, {
    ...dispatch, intent: 'TRAVEL_BOOKING', destinationId: 'TRAVEL'
  });
  assert.equal(forged, null, 'a dispatch that does not match the active task record must fail closed');
});

test('housing intake never claims a filing or invented attorney match', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const request = 'My landlord refuses to fix the geyser and wants to keep my deposit';
  cacheTask(engine, request, 'COMPLAINT_DISPUTE');
  const result = engine.processHeavyweightRuleBookRequest('27820000000', request, {}, {});
  assert.ok(result);
  assert.match(result.fetcherOutputOrGap, /not connected/i);
  assert.match(result.finalRenderText, /No external action has been taken/i);
  assert.doesNotMatch(result.finalRenderText, /matched with \d+ verified|complaint.*prepared against landlord/i);
});

test('DHA critical-skills visa uses the validated Home Affairs flow, not the heavyweight text router', () => {
  const request = 'I need a critical skills work visa';
  const [task] = buildOrchestrationTasks({
    tasks: [{ intent: 'GOV_APPLICATION', summary: request, evidence: request, entities: {}, missing: [], confidence: 0.98 }]
  });
  assert.equal(task.route.dispatch, 'HOME_AFFAIRS_FLOW');
  assert.equal(task.route.ruleBookId, 'HOME_AFFAIRS');
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  cacheTask(engine, request, 'GOV_APPLICATION');
  assert.equal(engine.processHeavyweightRuleBookRequest('27820000000', request, {}, {}), null);
});

test('DHA birth-record correction stays on the validated Home Affairs flow', () => {
  const request = 'I need a birth certificate amendment for paternity';
  const [task] = buildOrchestrationTasks({
    tasks: [{ intent: 'GOV_APPLICATION', summary: request, evidence: request, entities: {}, missing: [], confidence: 0.98 }]
  });
  assert.equal(task.route.dispatch, 'HOME_AFFAIRS_FLOW');
  assert.equal(task.route.ruleBookId, 'HOME_AFFAIRS');
});

test('DHA deceased-estate flow does not claim official forms were generated or lodged', () => {
  const result = processRound2RuleBookRequest('27820000000', "Register my mother's death with Home Affairs and start the estate", {}, {}, null);
  assert.ok(result);
  assert.match(result.fetcherOutputOrGap, /not connected/i);
  assert.match(result.finalRenderText, /No death certificate, estate form, executor appointment or submission has been created or confirmed/i);
});


test('Home Affairs passport requests select the validated Home Affairs flow', () => {
  const request = 'I need to renew my passport';
  const [task] = buildOrchestrationTasks({
    tasks: [{ intent: 'GOV_APPLICATION', summary: request, evidence: request, entities: {}, missing: [], confidence: 0.98 }]
  });
  assert.equal(task.route.dispatch, 'HOME_AFFAIRS_FLOW');
  assert.equal(task.route.ruleBookId, 'HOME_AFFAIRS');
});

test('Housing dispute intake gathers province, facts and evidence without claiming filing', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const request = 'My landlord is withholding my rental deposit';
  cacheTask(engine, request, 'COMPLAINT_DISPUTE');
  const result = engine.processHeavyweightRuleBookRequest('27820000000', request, {}, {});
  assert.match(result.finalRenderText, /province and municipality/i);
  assert.match(result.finalRenderText, /lease, messages, payment proof/i);
  assert.match(result.finalRenderText, /No external action has been taken/i);
});

test('Accommodation booking intake requests dates and budget but never invents availability', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const request = 'I need a hotel booking';
  cacheTask(engine, request, 'TRAVEL_BOOKING');
  const result = engine.processHeavyweightRuleBookRequest('27820000000', request, {}, {});
  assert.match(result.finalRenderText, /check-in and check-out dates/i);
  assert.match(result.finalRenderText, /official provider connection is not live yet/i);
  const { getHeavyweightGuide } = await import('../src/lib/heavyweightGuides.js');
  assert.match(getHeavyweightGuide('ACCOMMODATION_BOOKING').nextStep, /Live property availability and booking are not connected/i);
});


test('public tenders use their distinct Core intent and the existing preparation-only destination', () => {
  const request = 'Help me find government tenders for plumbing';
  const [task] = buildOrchestrationTasks({
    tasks: [{ intent: 'PUBLIC_TENDERS', summary: request, evidence: request, entities: {}, missing: [], confidence: 0.98 }]
  });
  assert.equal(task.route.dispatch, 'HEAVYWEIGHT_GUIDE');
  assert.equal(task.route.destinationId, 'TENDERS');
  assert.equal(task.route.availability, 'PREPARATION_ONLY');
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  cacheTask(engine, request, 'PUBLIC_TENDERS');
  const result = engine.processHeavyweightRuleBookRequest('27820000000', request, {}, {});
  assert.ok(result);
  assert.match(result.finalRenderText, /etenders\.gov\.za/i);
  assert.match(result.finalRenderText, /Tender reference and closing date/i);
});

for (const [request, expected, officialDomain] of [
  ['I need help with my SASSA disability grant review', /grant type|review/i, 'services.sassa.gov.za'],
  ['Help with my SARS VAT return', /VAT|tax/i, 'sars.gov.za'],
  ['My company CIPC annual returns are overdue', /annual returns|beneficial ownership/i, 'cipc.co.za'],
  ['I want to dispute my municipal water bill', /municipality|water/i, 'gov.za'],
  ['Help me find government tenders for plumbing', /tenders|supplier/i, 'etenders.gov.za']
]) {
  test(`heavyweight guide for ${request} includes an official route and safe preparation`, () => {
    const engine = new WhatsAppSessionEngine(null, null, null, null, {});
    const intent = request.includes('SASSA') ? 'SASSA' : request.includes('SARS') ? 'TAX_SARS' : request.includes('CIPC') ? 'BUSINESS_REGISTRATION' : 'GOV_APPLICATION';
    cacheTask(engine, request, intent);
    const result = engine.processHeavyweightRuleBookRequest('27820000000', request, {}, {});
    assert.ok(result);
    assert.match(result.fetcherOutputOrGap, /not connected.*not live/i);
    assert.match(result.finalRenderText, new RegExp(officialDomain.replace('.', '\\.')));
    assert.match(result.finalRenderText, /Preparation checklist/i);
    assert.match(result.finalRenderText, /Do not send|Never share/i);
    assert.match(result.finalRenderText, /No external action has been taken/i);
  });
}


test('SASSA heavyweight journey remembers each answer and advances one question at a time', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {};
  const initial = 'Help me apply for a SASSA disability grant';
  cacheTask(engine, initial, 'SASSA');
  const start = engine.processHeavyweightRuleBookRequest('27820000000', initial, session, {});
  assert.equal(start.type, 'HEAVYWEIGHT_GUIDE');
  assert.match(start.finalRenderText, /Which grant is this about/i);
  assert.equal(session.heavyweightJourney.stepIndex, 0);

  cacheAnswer(engine, 'Disability grant');
  const second = engine.processHeavyweightRuleBookRequest('27820000000', 'Disability grant', session, {});
  assert.match(second.text, /new application, status check, review/i);
  assert.equal(session.heavyweightJourney.answers.grantType, 'Disability grant');
  assert.equal(session.heavyweightJourney.stepIndex, 1);

  cacheAnswer(engine, 'Review');
  const third = engine.processHeavyweightRuleBookRequest('27820000000', 'Review', session, {});
  assert.match(third.text, /Which province/i);
  assert.equal(session.heavyweightJourney.answers.requestType, 'Review');

  cacheAnswer(engine, 'Gauteng');
  const fourth = engine.processHeavyweightRuleBookRequest('27820000000', 'Gauteng', session, {});
  assert.match(fourth.text, /received a SASSA message or decision notice/i);
  cacheAnswer(engine, 'My application was declined; I want the reasons');
  const final = engine.processHeavyweightRuleBookRequest('27820000000', 'My application was declined; I want the reasons', session, {});
  assert.match(final.text, /preparation summary/i);
  assert.match(final.text, /Disability grant/);
  assert.match(final.text, /official starting point/i);
  assert.match(final.text, /No application, payment, booking or submission has been made/i);
  assert.equal(session.heavyweightJourney, null);
});

test('heavyweight journey refuses sensitive identifiers without storing them', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {};
  cacheTask(engine, 'Help with SARS VAT', 'TAX_SARS');
  engine.processHeavyweightRuleBookRequest('27820000000', 'Help with SARS VAT', session, {});
  cacheAnswer(engine, 'My ID number is 9001015009087');
  const response = engine.processHeavyweightRuleBookRequest('27820000000', 'My ID number is 9001015009087', session, {});
  assert.match(response.text, /do not send ID numbers/i);
  assert.deepEqual(session.heavyweightJourney.answers, {});
  assert.equal(session.heavyweightJourney.stepIndex, 0);
});

test('heavyweight journey can be cancelled cleanly', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {};
  cacheTask(engine, 'Help with CIPC annual returns', 'BUSINESS_REGISTRATION');
  engine.processHeavyweightRuleBookRequest('27820000000', 'Help with CIPC annual returns', session, {});
  cacheAnswer(engine, 'CANCEL');
  const response = engine.processHeavyweightRuleBookRequest('27820000000', 'CANCEL', session, {});
  assert.match(response.text, /stopped this preparation journey/i);
  assert.equal(session.heavyweightJourney, null);
});


test('rental housing disputes get a separate multi-step journey from accommodation search', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {};
  const initial = 'My landlord is withholding my rental deposit';
  cacheTask(engine, initial, 'COMPLAINT_DISPUTE');
  const start = engine.processHeavyweightRuleBookRequest('27820000000', initial, session, {});
  assert.equal(start.destination.id, 'RENTAL_HOUSING');
  assert.match(start.finalRenderText, /province and municipality/i);
  assert.equal(session.heavyweightJourney.destinationId, 'RENTAL_HOUSING');

  const answers = ['Gauteng, Johannesburg', 'Tenant', 'Deposit not returned', 'Lease ended last month'];
  for (const answer of answers) { cacheAnswer(engine, answer); engine.processHeavyweightRuleBookRequest('27820000000', answer, session, {}); }
  cacheAnswer(engine, 'I have the lease, bank payment proof and WhatsApp messages');
  const evidencePrompt = engine.processHeavyweightRuleBookRequest('27820000000', 'I have the lease, bank payment proof and WhatsApp messages', session, {});
  assert.match(evidencePrompt.text, /What outcome are you asking for/i);
  cacheAnswer(engine, 'Return my deposit');
  const finish = engine.processHeavyweightRuleBookRequest('27820000000', 'Return my deposit', session, {});
  assert.match(finish.text, /preparation summary/i);
  assert.match(finish.text, /Rental Housing Tribunal process is provincial/i);
  assert.match(finish.text, /No application, payment, booking or submission has been made/i);
  assert.equal(session.heavyweightJourney, null);
});


test('orchestrated heavyweight journey updates task status when preparation finishes', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    activeOrchestrationTaskId: 4,
    pendingOrchestration: {
      activeTaskId: 4,
      status: 'IN_PROGRESS',
      tasks: [
        { id: 4, summary: 'Rental deposit dispute', status: 'ACTIVE' },
        { id: 5, summary: 'Renew passport', status: 'PENDING' }
      ]
    }
  };
  const initial = 'My landlord is withholding my rental deposit';
  cacheTask(engine, initial, 'COMPLAINT_DISPUTE');
  const start = engine.processHeavyweightRuleBookRequest('27820000000', initial, session, {});
  assert.equal(session.heavyweightJourney.orchestrationTaskId, 4);
  assert.equal(session.activeOrchestrationTaskId, undefined);
  const answers = ['Gauteng, Johannesburg', 'Tenant', 'Deposit', 'Last month', 'Lease and payment proof', 'Return my deposit'];
  let result;
  for (const answer of answers) { cacheAnswer(engine, answer); result = engine.processHeavyweightRuleBookRequest('27820000000', answer, session, {}); }
  assert.match(result.text, /preparation summary/i);
  assert.equal(session.pendingOrchestration.tasks[0].status, 'PREPARATION_READY');
  assert.equal(session.pendingOrchestration.tasks[0].preparedAnswers.province, 'Gauteng, Johannesburg');
  assert.equal(session.pendingOrchestration.tasks[0].preparedAnswers.outcome, 'Return my deposit');
  assert.match(session.pendingOrchestration.tasks[0].preparedSummary, /Gauteng, Johannesburg/);
  assert.equal(session.pendingOrchestration.activeTaskId, null);
  assert.equal(session.pendingOrchestration.status, 'IN_PROGRESS');
  assert.equal(session.pendingOrchestration.tasks[1].status, 'PENDING');
});

test('cancelling an orchestrated heavyweight journey pauses its task without losing it', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    heavyweightJourney: { destinationId: 'RENTAL_HOUSING', orchestrationTaskId: 2, stepIndex: 0, answers: {} },
    pendingOrchestration: { activeTaskId: 2, status: 'IN_PROGRESS', tasks: [{ id: 2, status: 'ACTIVE' }] }
  };
  cacheAnswer(engine, 'CANCEL');
  const result = engine.processHeavyweightRuleBookRequest('27820000000', 'CANCEL', session, {});
  assert.match(result.text, /task is paused/i);
  assert.equal(session.pendingOrchestration.tasks[0].status, 'PAUSED');
  assert.equal(session.pendingOrchestration.activeTaskId, null);
  assert.equal(session.heavyweightJourney, null);
});


test('an active orchestrated journey cannot be hijacked by an unrelated destination message', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = { heavyweightJourney: { destinationId: 'RENTAL_HOUSING', orchestrationTaskId: 1, stepIndex: 0, answers: {} } };
  cacheTask(engine, 'Help me with my SASSA grant', 'SASSA');
  const result = engine.processHeavyweightRuleBookRequest('27820000000', 'Help me with my SASSA grant', session, {});
  assert.match(result.text, /currently working on Task 1/i);
  assert.match(result.text, /CANCEL/i);
  assert.equal(session.heavyweightJourney.destinationId, 'RENTAL_HOUSING');
});


test('WhatsApp SUBMIT approval fails closed when the destination provider is not connected', async () => {
  const payload = { destinationId: 'SARS', answers: { service: 'VAT return' } };
  const payloadHash = await hashExecutionPayload(payload);
  const row = {
    execution_id: 'exec_whatsapp_test', actor_id: '27820000000',
    destination: 'SARS', action: 'SUBMIT_OR_LODGE',
    status: 'AWAITING_APPROVAL', payload_json: JSON.stringify(payload),
    payload_hash: payloadHash, expires_at: new Date(Date.now() + 60000).toISOString()
  };
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            first: async () => row,
            run: async () => ({ meta: { changes: 1 } })
          };
        }
      };
    }
  };
  let saved = null;
  const kvSessions = {
    get: async () => JSON.stringify({
      waId: '27820000000',
      pendingAgentExecution: {
        executionId: 'exec_whatsapp_test',
        payloadHash,
        destinationId: 'SARS'
      }
    }),
    put: async (_key, value) => { saved = JSON.parse(value); }
  };
  const engine = new WhatsAppSessionEngine(kvSessions, null, null, db, {});
  engine._lastAiInterpretation = {
    text: 'SUBMIT',
    result: { ok: true, interpretation: {
      tasks: [],
      active_journey_response: { is_answer: true, is_help_request: false, journey_type: 'submission-approval', evidence: 'SUBMIT' }
    } }
  };
  const result = await engine.handleIncomingMessage('27820000000', 'SUBMIT');
  assert.match(result.text, /no verified submission connection yet/i);
  assert.match(result.text, /Nothing has been submitted or lodged/i);
  assert.equal(result.execution.status, 'PROVIDER_NOT_CONNECTED');
  assert.ok(saved.pendingAgentExecution);
});


test('flight, hotel and car-hire scenario does not invent availability or prices', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const result = engine.processHeavyweightRuleBookRequest('27820000000', 'I need a flight, hotel, car hire and check-in', {}, {});
  assert.equal(result, null, 'unconfigured travel must not fall through to a fabricated legacy scenario');
});

test('legacy scenario outputs with provider gaps are universally forced to preparation-only', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const cases = [
    ['e-hailing Bolt permit', /R5,000,000|Suzuki Swift|fleet license/i],
    ['cross-border Mukuru remittance', /Tendai Mokoena|R2,050|exchange rate/i],
    ['spaza bulk FMCG consortium', /R5,186|bakkie fleet active|R4,850/i],
    ['KFC and Shoprite in one delivery', /R214|Streetwise 2|PicUp Courier/i]
  ];
  for (const [input] of cases) {
    const result = engine.processHeavyweightRuleBookRequest('27820000000', input, {}, {});
    assert.equal(result, null, 'unclassified raw text must not enter a legacy scenario route: ' + input);
  }
});


test('a new Rule Book destination parks standalone progress and explicit continue restores the exact question', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    heavyweightJourney: {
      destinationId: 'RENTAL_HOUSING',
      destinationLabel: 'Rental Housing Tribunal',
      stepIndex: 2,
      answers: { province: 'Gauteng', role: 'Tenant' },
      startedAt: '2026-12-14T10:00:00.000Z'
    }
  };

  cacheTask(engine, 'Help me with my SASSA disability grant', 'SASSA');
  const interrupted = engine.processHeavyweightRuleBookRequest(
    '27820000000', 'Help me with my SASSA disability grant', session, {}
  );
  // The active journey layer parks the old guide but does not execute the new
  // destination; the universal front door owns the SASSA task dispatch.
  assert.equal(interrupted, null);
  assert.equal(session.heavyweightJourney, null);
  assert.equal(session.parkedHeavyweightJourney.destinationId, 'RENTAL_HOUSING');
  assert.equal(session.parkedHeavyweightJourney.stepIndex, 2);
  assert.deepEqual(session.parkedHeavyweightJourney.answers, {
    province: 'Gauteng', role: 'Tenant'
  });

  const resumed = engine.processHeavyweightRuleBookRequest(
    '27820000000', 'continue', session, {}
  );
  assert.equal(session.parkedHeavyweightJourney, undefined);
  assert.equal(session.heavyweightJourney.destinationId, 'RENTAL_HOUSING');
  assert.equal(session.heavyweightJourney.stepIndex, 2);
  assert.deepEqual(session.heavyweightJourney.answers, {
    province: 'Gauteng', role: 'Tenant'
  });
  assert.match(resumed.text, /Your Rental Housing Tribunal preparation is restored/i);
});


test('a classified new intent parks a standalone Rule Book journey instead of consuming it as an answer', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const message = 'Find me a drone specialist pilot job';
  engine._lastAiInterpretation = { text: message, result: { ok: true, interpretation: {
    tasks: [{ intent: 'JOB_SEEKING', confidence: 0.96, evidence: message }],
    active_journey_response: { is_answer: false, is_help_request: false },
    clarifying_question: null
  } } };
  const session = { heavyweightJourney: {
    destinationId: 'RENTAL_HOUSING', destinationLabel: 'Rental Housing Tribunal',
    stepIndex: 2, answers: { province: 'Gauteng', role: 'Tenant' },
    startedAt: '2026-12-14T10:00:00.000Z'
  } };
  engine.processHeavyweightRuleBookRequest('27820000000', message, session, {});
  assert.equal(session.heavyweightJourney, null);
  assert.equal(session.parkedHeavyweightJourney.destinationId, 'RENTAL_HOUSING');
  assert.equal(session.parkedHeavyweightJourney.stepIndex, 2);
  assert.deepEqual(session.parkedHeavyweightJourney.answers, { province: 'Gauteng', role: 'Tenant' });
});

test('an ambiguous message during a Rule Book journey leaves the question and answers untouched', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const message = 'maybe that one';
  engine._lastAiInterpretation = { text: message, result: { ok: true, interpretation: {
    tasks: [{ intent: 'OTHER', confidence: 0.3, evidence: message }],
    active_journey_response: { is_answer: false, is_help_request: false },
    clarifying_question: 'Are you referring to the current housing question?'
  } } };
  const session = { heavyweightJourney: {
    destinationId: 'RENTAL_HOUSING', destinationLabel: 'Rental Housing Tribunal',
    stepIndex: 2, answers: { province: 'Gauteng', role: 'Tenant' }
  } };
  const result = engine.processHeavyweightRuleBookRequest('27820000000', message, session, {});
  assert.match(result.text, /current housing question/i);
  assert.equal(session.heavyweightJourney.stepIndex, 2);
  assert.deepEqual(session.heavyweightJourney.answers, { province: 'Gauteng', role: 'Tenant' });
  assert.equal(session.parkedHeavyweightJourney, undefined);
});


test('shared session gate parks a restaurant setup before a separate classified request', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const message = 'Find me a drone specialist pilot job';
  const session = {
    restaurantMenuStep: 'NAME',
    restaurantMenuDraft: { restaurantName: 'My Restaurant' }
  };
  engine.getSession = async () => session;
  engine.saveSession = async () => {};
  engine._lastAiInterpretation = { text: message, result: { ok: true, interpretation: {
    tasks: [{ intent: 'JOB_SEEKING', confidence: 0.96, evidence: message, summary: 'Find a drone specialist pilot job' }],
    active_journey_response: { is_answer: false, is_help_request: false }
  } } };
  try { await engine.handleIncomingMessage('27820000000', message); } catch {}
  assert.equal(session.restaurantMenuStep, undefined);
  assert.equal(session.restaurantMenuDraft, undefined);
  assert.equal(session.parkedSessionJourneys.length, 1);
  assert.equal(session.parkedSessionJourneys[0].fields.restaurantMenuStep, 'NAME');
  assert.deepEqual(session.parkedSessionJourneys[0].fields.restaurantMenuDraft, { restaurantName: 'My Restaurant' });
});

test('explicit resume restores the saved session journey without treating the command as an answer', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    parkedSessionJourneys: [{
      fields: {
        restaurantMenuStep: 'ITEMS',
        restaurantMenuDraft: { restaurantName: 'My Restaurant', pickupAddress: '1 Main Road' }
      },
      pausedAt: Date.now()
    }]
  };
  engine.getSession = async () => session;
  engine.saveSession = async () => {};
  const resumeText = 'continue previous task';
  engine._lastAiInterpretation = { text: resumeText, result: { ok: true, interpretation: {
    tasks: [{ intent: 'RESUME_SAVED_TASK', confidence: 0.96, evidence: resumeText, summary: 'resume saved task' }],
    active_journey_response: { is_answer: false, is_help_request: false }
  } } };
  const result = await engine.handleIncomingMessage('27820000000', resumeText);
  assert.equal(session.restaurantMenuStep, 'ITEMS');
  assert.equal(session.restaurantMenuDraft.restaurantName, 'My Restaurant');
  assert.equal(session.parkedSessionJourneys.length, 0);
  assert.match(result.text, /previous task has been restored/i);
});


test('resuming with multiple saved session journeys asks for a choice without changing either checkpoint', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    parkedSessionJourneys: [
      { fields: { restaurantMenuStep: 'ITEMS', restaurantMenuDraft: { restaurantName: 'First Restaurant' } }, pausedAt: 100, taskSummary: 'Food order at First Restaurant' },
      { fields: { googleDocDraft: { step: 'body', title: 'Second document' } }, pausedAt: 200, taskSummary: 'Google document: Second document' }
    ]
  };
  engine.getSession = async () => session;
  engine.saveSession = async () => {};
  const resumeText = 'resume previous task';
  cacheTask(engine, resumeText, 'RESUME_SAVED_TASK');
  const result = await engine.handleIncomingMessage('27820000000', resumeText);
  assert.match(result.text, /more than one saved task/i);
  assert.match(result.text, /1\. Food order at First Restaurant/);
  assert.match(result.text, /2\. Google document: Second document/);
  assert.equal(session.parkedSessionJourneys.length, 2);
  assert.equal(session.restaurantMenuStep, undefined);
  assert.equal(session.googleDocDraft, undefined);
  assert.equal(session.pendingSessionJourneySelection.choices.length, 2);
});

test('Core-authorised numbered selection restores only the chosen saved session journey', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    pendingSessionJourneySelection: { createdAt: 300, choices: [
      { value: '1', index: 0, pausedAt: 100, taskSummary: 'Food order at First Restaurant' },
      { value: '2', index: 1, pausedAt: 200, taskSummary: 'Google document: Second document' }
    ] },
    parkedSessionJourneys: [
      { fields: { restaurantMenuStep: 'ITEMS', restaurantMenuDraft: { restaurantName: 'First Restaurant' } }, pausedAt: 100, taskSummary: 'Food order at First Restaurant' },
      { fields: { googleDocDraft: { step: 'body', title: 'Second document' } }, pausedAt: 200, taskSummary: 'Google document: Second document' }
    ]
  };
  engine.getSession = async () => session;
  engine.saveSession = async () => {};
  const choiceText = '2';
  engine._lastAiInterpretation = { text: choiceText, result: { ok: true, interpretation: {
    tasks: [],
    active_journey_response: { is_answer: true, is_help_request: false, evidence: choiceText,
      answer_value: '2', journey_type: 'saved-session-resume-selection' },
    clarifying_question: null
  } } };
  const result = await engine.handleIncomingMessage('27820000000', choiceText);
  assert.match(result.text, /previous task has been restored/i);
  assert.equal(session.googleDocDraft.title, 'Second document');
  assert.equal(session.restaurantMenuStep, undefined);
  assert.equal(session.parkedSessionJourneys.length, 1);
  assert.equal(session.parkedSessionJourneys[0].taskSummary, 'Food order at First Restaurant');
  assert.equal(session.pendingSessionJourneySelection, undefined);
});

test('raw resume wording cannot restore a saved journey without Core authorization', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    parkedSessionJourneys: [{
      fields: { restaurantMenuStep: 'ITEMS', restaurantMenuDraft: { restaurantName: 'My Restaurant' } },
      pausedAt: Date.now()
    }]
  };
  engine.getSession = async () => session;
  engine.saveSession = async () => {};
  const result = await engine.handleIncomingMessage('27820000000', 'continue previous task');
  assert.equal(session.restaurantMenuStep, undefined);
  assert.equal(session.parkedSessionJourneys.length, 1);
  assert.equal(session.parkedSessionJourneys[0].fields.restaurantMenuStep, 'ITEMS');
});

test('resuming an older session journey checkpoints the currently active journey instead of overwriting it', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    restaurantMenuStep: 'ADDRESS',
    restaurantMenuDraft: { restaurantName: 'Current Restaurant' },
    parkedSessionJourneys: [{
      fields: {
        googleDocDraft: { step: 'body', title: 'Old document' }
      },
      pausedAt: Date.now()
    }]
  };
  engine.getSession = async () => session;
  engine.saveSession = async () => {};
  const resumeText = 'resume previous task';
  engine._lastAiInterpretation = { text: resumeText, result: { ok: true, interpretation: {
    tasks: [{ intent: 'RESUME_SAVED_TASK', confidence: 0.96, evidence: resumeText, summary: 'resume saved task' }],
    active_journey_response: { is_answer: false, is_help_request: false }
  } } };
  const result = await engine.handleIncomingMessage('27820000000', resumeText);
  assert.equal(session.googleDocDraft.step, 'body');
  assert.equal(session.restaurantMenuStep, undefined);
  assert.equal(session.parkedSessionJourneys.length, 1);
  assert.equal(session.parkedSessionJourneys[0].fields.restaurantMenuStep, 'ADDRESS');
  assert.equal(session.parkedSessionJourneys[0].fields.restaurantMenuDraft.restaurantName, 'Current Restaurant');
  assert.match(result.text, /previous task has been restored/i);
});


test('ambiguous text cannot be consumed by an active restaurant setup step', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const message = 'maybe that one';
  const session = {
    restaurantMenuStep: 'NAME',
    restaurantMenuDraft: {}
  };
  engine.getSession = async () => session;
  engine.saveSession = async () => {};
  engine._lastAiInterpretation = { text: message, result: { ok: true, interpretation: {
    tasks: [{ intent: 'OTHER', confidence: 0.92, evidence: message }],
    active_journey_response: { is_answer: false, is_help_request: false },
    clarifying_question: 'Are you answering with the restaurant name?'
  } } };
  const result = await engine.handleIncomingMessage('27820000000', message);
  assert.equal(session.restaurantMenuStep, 'NAME');
  assert.deepEqual(session.restaurantMenuDraft, {});
  assert.match(result.text, /restaurant name/i);
});
