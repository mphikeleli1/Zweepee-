import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretInboundMessage, buildCoreInterpretationMessages } from '../src/core/interpretation/interpreter.js';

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
  assert.equal(calls, 2);
  assert.equal(models[0].model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast');
  assert.equal(models[1].model, '@cf/zai-org/glm-4.7-flash');
  assert.equal(models.some(({ model }) => model === '@cf/meta/llama-3.1-8b-instruct'), false);
  assert.equal(models.some(({ model }) => model.includes('deepseek-r1-distill-qwen-32b')), false);
  assert.equal(models[0].responseFormat.type, 'json_schema');
  assert.equal(models[0].responseFormat.json_schema.properties.schemaVersion.enum[0], '2.0');
  assert.equal(models[1].responseFormat, undefined);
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
  assert.equal(calls, 2, 'independent confirmation must still be required');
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
  assert.equal(calls, 2, 'new request must still receive independent confirmation');
  assert.equal(result.value.journey.disposition, 'NEW_REQUEST');
  assert.equal(result.value.tasks[0].intent, 'FOOD_GROCERY_ORDER');
  assert.equal(result.value.tasks[0].entities[0].value, 'KFC');
});

test('independent agreement accepts different valid evidence spans for the same grounded intent', async () => {
  const message = 'Find me a job as a drone specialist pilot';
  const first = responseFor(message, {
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
  const result = await interpretInboundMessage(env, message);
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
  const byCall = ['JOB_SEEKING', 'LEGAL_HELP', 'TAX_SARS', 'FOOD_GROCERY_ORDER', 'NSFAS'];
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
  assert.equal(calls, 4, 'the default rotation contains four non-retired models');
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
  assert.equal(result.ok, true);
  assert.equal(result.value.journey.disposition, 'UNCLEAR');
  assert.notEqual(result.value.journey.disposition, 'ANSWER');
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
  const job = responseFor(message);
  const food = responseFor(message, {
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
  const result = await interpretInboundMessage(env, message);
  assert.equal(result.ok, true);
  const mismatch = result.attempts.find((attempt) => attempt.reason === 'INDEPENDENT_AGREEMENT_MISMATCH');
  assert.ok(mismatch);
  assert.ok(mismatch.details.differingFields.includes('tasks[0].intent'));
  assert.ok(mismatch.details.differingFields.includes('tasks[0].entities(type,value)'));
});


test('selects exactly one matching journey from multiple active candidates and validates its answer schema', async () => {
  const message = 'Sandton';
  const candidates = [
    {
      journeyId: 'food-journey', questionId: 'suburb', stateVersion: 3,
      capability: 'commerce.food', question: 'Which suburb?', answerContract: { type: 'free_text' },
      answerSchema: { validate: (value) => value === 'Sandton' }
    },
    {
      journeyId: 'employment-journey', questionId: 'preferred-location', stateVersion: 8,
      capability: 'employment.candidate', question: 'Where are you based?', answerContract: { type: 'free_text' },
      answerSchema: { validate: (value) => value === 'Sandton' }
    }
  ];
  const output = responseFor(message, {
    tasks: [],
    journey: {
      disposition: 'ANSWER',
      journeyId: 'employment-journey',
      questionId: 'preferred-location',
      stateVersion: 8,
      answer: { value: 'Sandton', evidence: { start: 0, end: message.length, text: message } }
    }
  });
  const env = { AI: { run: async () => output } };
  const result = await interpretInboundMessage(env, message, { activeJourneys: candidates });
  assert.equal(result.ok, true);
  assert.equal(result.value.journey.disposition, 'ANSWER');
  assert.equal(result.value.journey.journeyId, 'employment-journey');
});

test('rejects an answer that does not identify exactly one active journey candidate', async () => {
  const message = 'Yes';
  const candidates = [
    { journeyId: 'one', questionId: 'q1', stateVersion: 1, answerSchema: { validate: () => true } },
    { journeyId: 'two', questionId: 'q2', stateVersion: 2, answerSchema: { validate: () => true } }
  ];
  const output = responseFor(message, {
    tasks: [],
    journey: {
      disposition: 'ANSWER',
      journeyId: 'unknown',
      questionId: 'q',
      stateVersion: 99,
      answer: { value: 'Yes', evidence: { start: 0, end: message.length, text: message } }
    }
  });
  const env = { AI: { run: async () => output } };
  const result = await interpretInboundMessage(env, message, { activeJourneys: candidates });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INTERPRETATION_FAILED_CLOSED');
  assert.ok(result.attempts.some((attempt) => attempt.reason === 'ACTIVE_JOURNEY_REFERENCE_MISMATCH'));
});


test('universal interpreter prompt explicitly routes professional practice setup through project management', async () => {
  const message = 'Set up my geology consultancy TerraWorks as an independent geologist';
  const entities = [
    ['operation', 'Set up'],
    ['profession', 'geologist'],
    ['practice_model', 'independent geologist'],
    ['practice_name', 'TerraWorks']
  ].map(([type, value]) => {
    const start = message.indexOf(value);
    return { type, value, evidence: { start, end: start + value.length, text: value } };
  });
  const modelResponse = responseFor(message, {
    tasks: [{
      taskId: 'practice-setup',
      intent: 'PROJECT_MANAGEMENT',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities,
      missing: [],
      confidence: 0.99
    }]
  });
  const systemPrompts = [];
  const env = { AI: { run: async (_model, options) => {
    systemPrompts.push(options.messages[0].content);
    return modelResponse;
  } } };
  const result = await interpretInboundMessage(env, message);
  assert.equal(result.ok, true);
  assert.equal(result.value.tasks[0].intent, 'PROJECT_MANAGEMENT');
  assert.match(systemPrompts[0], /professional practice, laboratory, consultancy, clinic, firm, department or operational workspace/);
  assert.match(systemPrompts[0], /practice_model as the exact stated practice or organisation model/);
  assert.equal(systemPrompts[0].includes('Never invent a profession'), true);
});


test('universal interpreter enforces mrAI plain-language rules', () => {
  const system = buildCoreInterpretationMessages('Set up my practice')[0].content;
  assert.match(system, /mrAI speaks human, thinks deeply and works precisely/);
  assert.match(system, /natural, everyday language that is easy to understand/);
  assert.match(system, /Never use technical jargon/);
  assert.match(system, /Ask only one clear question at a time/);
  assert.match(system, /Every message a person sees or hears must use plain, everyday language/);
  assert.match(system, /whole platform, every profession, service, feature and channel/);
  assert.match(system, /Never show internal intent names/);
});
