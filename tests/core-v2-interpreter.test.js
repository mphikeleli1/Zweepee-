import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretInboundMessage } from '../src/core/interpretation/interpreter.js';
import { createCapabilityRegistry } from '../src/core/planning/capabilityRegistry.js';

function responseFor(message, overrides = {}) {
  return {
    schemaVersion: '2.0',
    interpretationId: 'i-1',
    language: 'en',
    tasks: [{
      taskId: 't-1',
      intent: 'JOB_SEEKING',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities: [],
      missing: [],
      confidence: 0.95
    }],
    journey: { disposition: 'NONE' },
    ...overrides
  };
}

test('routes every free-form message through JSON-mode models and parses Workers AI object responses', async () => {
  let calls = 0;
  const models = [];
  const message = 'Find me a job';
  const env = {
    AI_MODEL: '@cf/meta/llama-3.1-8b-instruct',
    AI: { run: async (model, options) => {
      calls += 1;
      models.push({ model, responseFormat: options.response_format });
      return { response: responseFor(message) };
    } }
  };
  const result = await interpretInboundMessage(env, message);
  assert.equal(result.ok, true);
  assert.equal(calls, 1, 'ordinary grounded intents do not require blanket verification');
  assert.equal(models[0].model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast');
  assert.equal(models[1], undefined, 'ordinary intent stops after the first valid model');
  assert.equal(models.some(({ model }) => model === '@cf/meta/llama-3.1-8b-instruct'), false);
  assert.equal(models.some(({ model }) => model.includes('deepseek-r1-distill-qwen-32b')), false);
  assert.equal(models[0].responseFormat.type, 'json_schema');
  assert.equal(models[0].responseFormat.json_schema.properties.schemaVersion.enum[0], '2.0');
  assert.equal(models.length, 1, 'only the primary model should run for an ordinary intent');
  assert.equal(result.value.tasks[0].intent, 'JOB_SEEKING');
});


test('recognises the exact drone specialist pilot request as a new request during an active Store Manager interview', async () => {
  const message = 'Find me a job as a drone specialist pilot';
  const role = 'drone specialist pilot';
  const start = message.indexOf(role);
  const interpretation = responseFor(message, {
    tasks: [{
      taskId: 'drone-job-request',
      intent: 'JOB_SEEKING',
      evidence: [{ start: 1, end: message.length - 1, text: message }],
      entities: [{
        type: 'role',
        value: role,
        evidence: { start: start + 1, end: start + role.length - 1, text: role }
      }],
      missing: [],
      confidence: 0.95
    }],
    journey: {
      disposition: 'NEW_REQUEST',
      journeyId: 'legacy-store-manager-interview',
      questionId: 'work-history:51',
      stateVersion: 51
    }
  });
  const activeJourney = {
    journeyId: 'legacy-store-manager-interview',
    questionId: 'work-history:51',
    stateVersion: 51,
    question: 'What was your monthly sales cycle as Store Manager?',
    answerContract: { type: 'free_text' },
    answerSchema: { validate: () => true }
  };
  let calls = 0;
  const env = { AI: { run: async () => { calls++; return interpretation; } } };
  const result = await interpretInboundMessage(env, message, { activeJourney });
  assert.equal(result.ok, true);
  assert.equal(calls, 1, 'ordinary new requests do not require blanket verification');
  assert.equal(result.value.tasks[0].intent, 'JOB_SEEKING');
  assert.equal(result.value.tasks[0].entities[0].value, role);
  assert.equal(result.value.tasks[0].entities[0].evidence.start, start);
  assert.equal(result.value.tasks[0].entities[0].evidence.end, start + role.length);
  assert.equal(result.value.tasks[0].evidence[0].start, 0);
  assert.equal(result.value.tasks[0].evidence[0].end, message.length);
  assert.equal(result.value.journey.disposition, 'NEW_REQUEST');
});



test('normalizes omitted active-journey disposition to NEW_REQUEST only when grounded tasks exist', async () => {
  const message = 'Get KFC';
  const activeJourney = {
    journeyId: 'food-location',
    questionId: 'suburb',
    stateVersion: 1,
    question: 'Which suburb and city should I check?',
    answerContract: { type: 'free_text' },
    answerSchema: { validate: () => true }
  };
  const modelOutput = responseFor(message, {
    tasks: [{
      taskId: 'food-request',
      intent: 'FOOD_GROCERY_ORDER',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities: [{
        type: 'store',
        value: 'KFC',
        evidence: { start: 4, end: 7, text: 'KFC' }
      }],
      missing: [],
      confidence: 0.95
    }],
    journey: { disposition: 'NONE' }
  });
  let calls = 0;
  const env = { AI: { run: async () => { calls++; return modelOutput; } } };
  const result = await interpretInboundMessage(env, message, { activeJourney });
  assert.equal(result.ok, true);
  assert.equal(calls, 1, 'ordinary new requests do not require blanket verification');
  assert.equal(result.value.journey.disposition, 'NEW_REQUEST');
  assert.equal(result.value.tasks[0].intent, 'FOOD_GROCERY_ORDER');
  assert.equal(result.value.tasks[0].entities[0].value, 'KFC');
});

test('independent agreement accepts different valid evidence spans for the same grounded intent', async () => {
  const message = 'Find me a job as a drone specialist pilot';
  const first = responseFor(message, {
    journey: { disposition: 'MIXED', journeyId: 'j-1', questionId: 'q-1', stateVersion: 1 },
    tasks: [{
      taskId: 'primary',
      intent: 'JOB_SEEKING',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities: [{
        type: 'role',
        value: 'drone specialist pilot',
        evidence: { start: 19, end: 41, text: 'drone specialist pilot' }
      }],
      missing: [],
      confidence: 0.95
    }]
  });
  const second = responseFor(message, {
    journey: { disposition: 'MIXED', journeyId: 'j-1', questionId: 'q-1', stateVersion: 1 },
    tasks: [{
      taskId: 'verifier',
      intent: 'JOB_SEEKING',
      evidence: [{ start: 0, end: 12, text: 'Find me a job' }],
      entities: [{
        type: 'role',
        value: 'drone specialist pilot',
        evidence: { start: 19, end: 41, text: 'drone specialist pilot' }
      }],
      // Free-text missing descriptions are intentionally not agreement fields.
      missing: ['The employer and experience level are not stated.'],
      confidence: 0.95
    }]
  });
  let calls = 0;
  const env = { AI: { run: async () => calls++ === 0 ? first : second } };
  const result = await interpretInboundMessage(env, message, {
    activeJourney: { journeyId: 'j-1', questionId: 'q-1', stateVersion: 1, answerSchema: { validate: () => true } }
  });
  assert.equal(result.ok, true);
  assert.equal(calls, 2);
});

test('reports schema and entity validation diagnostics without exposing source text', async () => {
  const message = 'Find me a job as a drone specialist pilot';
  const invalidSchema = responseFor(message, { schemaVersion: '1.0' });
  const invalidEntity = responseFor(message, {
    tasks: [{
      taskId: 'bad-entity',
      intent: 'JOB_SEEKING',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities: [{
        type: 'role',
        value: 'drone specialist pilot',
        evidence: { start: 0, end: 5, text: 'wrong' }
      }],
      missing: [],
      confidence: 0.95
    }]
  });
  let calls = 0;
  const env = { AI: { run: async () => calls++ === 0 ? invalidSchema : invalidEntity } };
  const result = await interpretInboundMessage(env, message);
  assert.equal(result.ok, false);
  assert.equal(result.attempts[0].details.expected, '2.0');
  assert.equal(result.attempts[0].details.actual, '1.0');
  assert.equal(result.attempts[1].details.sourceTextMatches, false);
  assert.equal(JSON.stringify(result.attempts).includes(message), false);
});

test('fails closed when independent models disagree on the requested capability', async () => {
  const message = 'Please help me with this';
  const byCall = ['MONEY_PAYMENTS', 'LEGAL_HELP', 'TAX_SARS', 'FOOD_GROCERY_ORDER', 'NSFAS'];
  let calls = 0;
  const env = {
    AI: {
      run: async () => {
        const intent = byCall[calls++];
        return responseFor(message, {
          tasks: [{
            taskId: 'task',
            intent,
            evidence: [{ start: 0, end: message.length, text: message }],
            entities: [],
            missing: [],
            confidence: 0.99
          }]
        });
      }
    }
  };
  const result = await interpretInboundMessage(env, message);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INTERPRETATION_FAILED_CLOSED');
  assert.equal(calls, 2, 'one primary model and one secondary verifier are sufficient');
  assert.ok(result.attempts.some(attempt => attempt.reason === 'INDEPENDENT_AGREEMENT_MISMATCH'));
  assert.ok(result.attempts.some(attempt => attempt.reason === 'INTERPRETATION_NOT_INDEPENDENTLY_CONFIRMED'));
});

test('fails closed when the AI binding is unavailable', async () => {
  const result = await interpretInboundMessage({}, 'Find me a job');
  assert.equal(result.ok, false);
  assert.equal(result.code, 'AI_UNAVAILABLE');
});

test('requires an independent model to agree before advancing an active journey', async () => {
  let calls = 0;
  const message = 'yes';
  const activeJourney = {
    journeyId: 'j-1',
    questionId: 'q-1',
    stateVersion: 3,
    question: 'Are you available for weekends?',
    answerContract: { type: 'choice', values: ['yes', 'no'] },
    answerSchema: { validate: (value) => ['yes', 'no'].includes(value) }
  };
  const answer = {
    schemaVersion: '2.0',
    interpretationId: 'i-answer',
    language: 'en',
    tasks: [],
    journey: {
      disposition: 'ANSWER',
      journeyId: 'j-1',
      questionId: 'q-1',
      stateVersion: 3,
      answer: { value: 'yes', evidence: { start: 0, end: 3, text: 'yes' } }
    }
  };
  const env = { AI: { run: async () => { calls += 1; return answer; } } };
  const result = await interpretInboundMessage(env, message, { activeJourney });
  assert.equal(result.ok, true);
  assert.equal(result.value.journey.disposition, 'ANSWER');
  assert.equal(calls, 2);
});

test('does not advance an active journey when independent models disagree', async () => {
  let calls = 0;
  const message = 'yes';
  const activeJourney = {
    journeyId: 'j-1',
    questionId: 'q-1',
    stateVersion: 3,
    question: 'Are you available for weekends?',
    answerContract: { type: 'choice', values: ['yes', 'no'] },
    answerSchema: { validate: (value) => ['yes', 'no'].includes(value) }
  };
  const answer = {
    schemaVersion: '2.0',
    interpretationId: 'i-answer',
    language: 'en',
    tasks: [],
    journey: {
      disposition: 'ANSWER',
      journeyId: 'j-1',
      questionId: 'q-1',
      stateVersion: 3,
      answer: { value: 'yes', evidence: { start: 0, end: 3, text: 'yes' } }
    }
  };
  const unclear = {
    schemaVersion: '2.0',
    interpretationId: 'i-unclear',
    language: 'en',
    tasks: [],
    journey: {
      disposition: 'UNCLEAR',
      journeyId: 'j-1',
      questionId: 'q-1',
      stateVersion: 3
    }
  };
  const env = { AI: { run: async () => { calls += 1; return calls === 1 ? answer : unclear; } } };
  const result = await interpretInboundMessage(env, message, { activeJourney });
  assert.equal(result.ok, false, 'a disagreement must fail closed rather than return a dispatchable interpretation');
  assert.equal(result.code, 'INTERPRETATION_FAILED_CLOSED');
  assert.equal(result.value, undefined);
  assert.ok(result.attempts.some(attempt => attempt.reason === 'INDEPENDENT_AGREEMENT_MISMATCH'));
});

test('keeps mixed requests separate from the active journey answer', async () => {
  const message = 'yes, and find me a job';
  const env = {
    AI: {
      run: async () => responseFor(message, {
        journey: {
          disposition: 'MIXED',
          journeyId: 'j-1',
          questionId: 'q-1',
          stateVersion: 3
        }
      })
    }
  };
  const activeJourney = {
    journeyId: 'j-1',
    questionId: 'q-1',
    stateVersion: 3,
    answerSchema: { validate: () => true }
  };
  const result = await interpretInboundMessage(env, message, { activeJourney });
  assert.equal(result.ok, true);
  assert.equal(result.value.journey.disposition, 'MIXED');
  assert.equal(result.value.tasks.length, 1);
});


test('normalizes empty NONE during an active journey to UNCLEAR without inventing a task or advancing the journey', async () => {
  const message = 'Get KFC';
  const activeJourney = {
    journeyId: 'food-location',
    questionId: 'suburb',
    stateVersion: 1,
    question: 'Which suburb and city should I check?',
    answerContract: { type: 'free_text' },
    answerSchema: { validate: () => true }
  };
  const modelOutput = responseFor(message, {
    tasks: [],
    journey: { disposition: 'NONE' }
  });
  let calls = 0;
  const env = { AI: { run: async () => { calls++; return modelOutput; } } };
  const result = await interpretInboundMessage(env, message, { activeJourney });

  assert.equal(result.ok, true);
  assert.equal(result.value.journey.disposition, 'UNCLEAR');
  assert.equal(result.value.tasks.length, 0);
  assert.equal(result.value.journey.answer, undefined);
  assert.equal(calls, 1, 'an unclear, non-actionable interpretation must not require task consensus');
});


test('normalizes NONE with active journey references to UNCLEAR and discards unsafe payload', async () => {
  const message = 'Get KFC';
  const activeJourney = {
    journeyId: 'food-location',
    questionId: 'suburb',
    stateVersion: 1,
    question: 'Which suburb and city should I check?',
    answerContract: { type: 'free_text' },
    answerSchema: { validate: () => true }
  };
  const modelOutput = responseFor(message, {
    tasks: [],
    journey: {
      disposition: 'NONE',
      journeyId: 'food-location',
      questionId: 'suburb',
      stateVersion: 1,
      answer: { value: 'Sandton', evidence: { start: 0, end: message.length, text: message } }
    }
  });
  const env = { AI: { run: async () => modelOutput } };
  const result = await interpretInboundMessage(env, message, { activeJourney });

  assert.equal(result.ok, true);
  assert.equal(result.value.journey.disposition, 'UNCLEAR');
  assert.equal(result.value.tasks.length, 0);
  assert.equal(result.value.journey.answer, undefined);
  assert.equal(result.value.journey.journeyId, undefined);
});

test('normalizes NONE with active journey references to UNCLEAR even when tasks are present', async () => {
  const message = 'Get KFC';
  const activeJourney = {
    journeyId: 'food-location',
    questionId: 'suburb',
    stateVersion: 1,
    question: 'Which suburb and city should I check?',
    answerContract: { type: 'free_text' },
    answerSchema: { validate: () => true }
  };
  const modelOutput = responseFor(message, {
    tasks: [{
      taskId: 'task-1',
      intent: 'FOOD_GROCERY_ORDER',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities: [{ type: 'merchant', value: 'KFC', evidence: { start: 4, end: 7, text: 'KFC' } }],
      missing: [],
      confidence: 0.99
    }],
    journey: {
      disposition: 'NONE',
      journeyId: 'stale-journey',
      questionId: 'old-question',
      stateVersion: 99
    }
  });
  const env = { AI: { run: async () => modelOutput } };
  const result = await interpretInboundMessage(env, message, { activeJourney });

  assert.equal(result.ok, true);
  assert.equal(result.value.journey.disposition, 'UNCLEAR');
  assert.equal(result.value.tasks.length, 0);
});


test('records model response shape without logging response content', async () => {
  const message = 'Get KFC';
  let calls = 0;
  const valid = responseFor(message, {
    tasks: [{
      taskId: 'food',
      intent: 'FOOD_GROCERY_ORDER',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities: [{ type: 'store', value: 'KFC', evidence: { start: 4, end: 7, text: 'KFC' } }],
      missing: [],
      confidence: 0.99
    }]
  });
  const env = { AI: { run: async () => {
    calls += 1;
    return calls === 1 ? { response: 'PRIVATE RESPONSE CONTENT' } : valid;
  } } };
  const result = await interpretInboundMessage(env, message);
  assert.equal(result.ok, true);
  const failure = result.attempts.find((attempt) => attempt.reason === 'INTERPRETATION_NOT_OBJECT');
  assert.deepEqual(failure.details.responseShape, {
    type: 'object',
    keys: ['response'],
    response: { type: 'string' }
  });
  assert.equal(JSON.stringify(result.attempts).includes('PRIVATE RESPONSE CONTENT'), false);
});

test('reports exact semantic fields that differ between valid independent models', async () => {
  const message = 'Get KFC';
  const job = responseFor(message, { journey: { disposition: 'MIXED', journeyId: 'j-2', questionId: 'q-2', stateVersion: 2 } });
  const food = responseFor(message, {
    journey: { disposition: 'MIXED', journeyId: 'j-2', questionId: 'q-2', stateVersion: 2 },
    tasks: [{
      taskId: 'food',
      intent: 'FOOD_GROCERY_ORDER',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities: [{ type: 'store', value: 'KFC', evidence: { start: 4, end: 7, text: 'KFC' } }],
      missing: [],
      confidence: 0.99
    }]
  });
  let calls = 0;
  const env = { AI: { run: async () => calls++ === 0 ? job : food } };
  const result = await interpretInboundMessage(env, message, {
    activeJourney: { journeyId: 'j-2', questionId: 'q-2', stateVersion: 2, answerSchema: { validate: () => true } }
  });
  assert.equal(result.ok, false, 'a mismatched secondary interpretation must fail closed');
  const mismatch = result.attempts.find((attempt) => attempt.reason === 'INDEPENDENT_AGREEMENT_MISMATCH');
  assert.ok(mismatch);
  assert.ok(mismatch.details.differingFields.includes('tasks[0].intent'));
  assert.ok(mismatch.details.differingFields.includes('tasks[0].entities(type,value)'));
});


test('normalizes OpenAI-style provider message content before strict validation', async () => {
  const message = 'Find me a job';
  const envelope = responseFor(message);
  const env = { AI: { run: async () => ({ choices: [{ message: { content: JSON.stringify(envelope) } }] }) } };
  const result = await interpretInboundMessage(env, message);
  assert.equal(result.ok, true);
  assert.equal(result.value.tasks[0].intent, 'JOB_SEEKING');
  assert.equal(result.timings[0].outcome, 'validated');
});

test('bounds each model attempt and ignores a late provider promise', async () => {
  const message = 'Find me a job';
  const envelope = responseFor(message);
  let resolveLate;
  let firstSignal;
  let calls = 0;
  const env = { AI: { run: async (_model, _input, options) => {
    calls += 1;
    if (calls === 1) {
      firstSignal = options.signal;
      return new Promise(resolve => { resolveLate = resolve; });
    }
    return envelope;
  } } };
  const result = await interpretInboundMessage(env, message, {}, { gateBudgetMs: 3000, attemptTimeoutMs: 30 });
  assert.equal(result.ok, true);
  assert.equal(calls, 2);
  assert.equal(firstSignal.aborted, true);
  assert.equal(result.timings[0].outcome, 'timeout');
  resolveLate?.(envelope);
  assert.equal(result.value.tasks[0].intent, 'JOB_SEEKING');
});

test('fails closed when the overall gate deadline expires', async () => {
  const env = { AI: { run: async () => new Promise(() => {}) } };
  const result = await interpretInboundMessage(env, 'Find me a job', {}, {
    gateBudgetMs: 1000,
    attemptTimeoutMs: 1000
  });
  assert.equal(result.ok, false);
  assert.equal(result.expired, true);
  assert.equal(result.code, 'GATE_DEADLINE_EXCEEDED');
  assert.equal(result.value, undefined);
});


test('aborts an in-flight model attempt when the ingress abort signal fires', async () => {
  const gateController = new AbortController();
  let attemptSignal;
  const env = { AI: { run: async (_model, _input, options) => {
    attemptSignal = options.signal;
    return new Promise(() => {});
  } } };
  const pending = interpretInboundMessage(env, 'Find me a job', {}, {
    gateBudgetMs: 5000,
    attemptTimeoutMs: 4000,
    signal: gateController.signal
  });
  await Promise.resolve();
  gateController.abort();
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.expired, true);
  assert.equal(result.code, 'GATE_DEADLINE_EXCEEDED');
  assert.equal(attemptSignal.aborted, true);
});

test('South African everyday intents map to capabilities and use only the verification each intent requires', async () => {
  const cases = [
    { label: 'KFC food ordering', message: 'Get me KFC', intent: 'FOOD_GROCERY_ORDER', entities: [['store', 'KFC']], capability: 'commerce.food', calls: 1 },
    { label: 'accommodation booking', message: 'Find accommodation in Durban', intent: 'TRAVEL_BOOKING', entities: [['destination', 'Durban']], capability: 'travel.booking', calls: 2 },
    { label: 'bus tickets', message: 'Find me a bus ticket from Johannesburg to Durban', intent: 'TRAVEL_BOOKING', entities: [['origin', 'Johannesburg'], ['destination', 'Durban']], capability: 'travel.booking', calls: 2 },
    { label: 'flights', message: 'Find flights from Johannesburg to Cape Town', intent: 'TRAVEL_BOOKING', entities: [['origin', 'Johannesburg'], ['destination', 'Cape Town']], capability: 'travel.booking', calls: 2 },
    { label: 'email reading', message: 'Check my inbox', intent: 'GOOGLE_GMAIL_READ', entities: [['operation', 'Check']], capability: 'productivity.work_assistant', calls: 1 },
    { label: 'NSFAS', message: 'Check my NSFAS funding status', intent: 'NSFAS', entities: [['service', 'funding status']], capability: 'services.sa_administration', calls: 2 },
    { label: 'SASSA', message: 'Check my SASSA grant status', intent: 'SASSA', entities: [['service', 'grant status']], capability: 'services.sa_administration', calls: 2 },
    { label: 'municipal services', message: 'Help me with my municipal account', intent: 'GOV_APPLICATION', entities: [['destination', 'municipal account']], capability: 'services.sa_administration', calls: 2 },
    { label: 'vague legal help', message: 'I need help', intent: 'LEGAL_HELP', entities: [], capability: 'services.legal_navigation', calls: 2 },
    { label: 'non-labour legal help', message: 'My landlord refuses to repair the leaking roof', intent: 'LEGAL_HELP', entities: [['matter', 'landlord refuses to repair the leaking roof']], capability: 'services.legal_navigation', calls: 2 }
  ];

  const registry = createCapabilityRegistry();
  for (const item of cases) {
    const entities = item.entities.map(([type, value]) => {
      const start = item.message.indexOf(value);
      assert.notEqual(start, -1, item.label + ': test entity must be exact source text');
      return { type, value, evidence: { start, end: start + value.length, text: value } };
    });
    const interpretation = responseFor(item.message, {
      tasks: [{
        taskId: 'everyday-' + item.intent,
        intent: item.intent,
        evidence: [{ start: 0, end: item.message.length, text: item.message }],
        entities,
        missing: [],
        confidence: 0.99
      }]
    });
    const modelIds = [];
    const env = { AI: { run: async model => { modelIds.push(model); return interpretation; } } };
    const result = await interpretInboundMessage(env, item.message);
    assert.equal(result.ok, true, item.label + ': grounded intent should validate');
    assert.equal(result.value.tasks[0].intent, item.intent, item.label + ': wrong canonical intent');
    assert.equal(modelIds.length, item.calls, item.label + ': unexpected secondary-model count');
    if (item.calls === 1) assert.equal(new Set(modelIds).size, 1, item.label + ': ordinary read/order request should remain on the primary-model fast path');
    if (item.calls === 2) assert.equal(new Set(modelIds).size, 2, item.label + ': verification must use a distinct model');
    assert.equal(registry.getByIntent(item.intent)?.capabilityId, item.capability, item.label + ': missing or incorrect capability mapping');
  }
});

test('LEGAL_HELP requires independent verification before safe legal-navigation routing', async () => {
  const message = 'Please help me with an unfair dismissal at work';
  const legal = responseFor(message, {
    tasks: [{
      taskId: 'legal-help',
      intent: 'LEGAL_HELP',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities: [],
      missing: [],
      confidence: 0.99
    }]
  });
  const modelIds = [];
  const env = { AI: { run: async (model) => { modelIds.push(model); return legal; } } };
  const result = await interpretInboundMessage(env, message);
  assert.equal(result.ok, true);
  assert.equal(modelIds.length, 2, 'LEGAL_HELP must receive one primary and one secondary model call');
  assert.notEqual(modelIds[0], modelIds[1], 'the verifier must be a different model, not a repeated call to the primary');
  assert.equal(result.value.tasks[0].intent, 'LEGAL_HELP');

  const capability = createCapabilityRegistry().getByIntent('LEGAL_HELP');
  assert.equal(capability.capabilityId, 'services.legal_navigation');
  assert.equal(capability.availability, 'PREPARATION_ONLY');
  // PREPARATION_ONLY and requiresApproval are registry defaults, not proof of
  // enforcement. The Worker integration test below checks that no legal action
  // or execution record is created without a separate action-specific approval.
});

test('LEGAL_HELP disagreement between independent models fails closed', async () => {
  const message = 'Please help me with an unfair dismissal at work';
  const legal = responseFor(message, {
    tasks: [{
      taskId: 'legal-help',
      intent: 'LEGAL_HELP',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities: [],
      missing: [],
      confidence: 0.99
    }]
  });
  const unrelated = responseFor(message, {
    tasks: [{
      taskId: 'other-help',
      intent: 'COMPLAINT_DISPUTE',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities: [],
      missing: [],
      confidence: 0.99
    }]
  });
  let calls = 0;
  const env = { AI: { run: async () => calls++ === 0 ? legal : unrelated } };
  const result = await interpretInboundMessage(env, message);
  assert.equal(calls, 2, 'the legal request must be independently checked');
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INTERPRETATION_FAILED_CLOSED');
  assert.equal(result.value, undefined);
  assert.ok(result.attempts.some(attempt => attempt.reason === 'INDEPENDENT_AGREEMENT_MISMATCH'));
  assert.ok(result.attempts.some(attempt => attempt.reason === 'INTERPRETATION_NOT_INDEPENDENTLY_CONFIRMED'));
});
