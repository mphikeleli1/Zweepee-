import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretInboundMessage } from '../src/core/interpretation/interpreter.js';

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

test('routes every free-form message through the approved fast model despite a stale large-model override', async () => {
  let calls = 0;
  const models = [];
  const message = 'Find me a job';
  const env = {
    AI_MODEL: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    AI: { run: async (model, options) => {
      calls += 1;
      models.push({ model, responseFormat: options.response_format });
      return { response: responseFor(message) };
    } }
  };
  const result = await interpretInboundMessage(env, message);
  assert.equal(result.ok, true);
  assert.equal(calls, 1);
  assert.equal(models.length, 1);
  assert.equal(models[0].model, '@cf/zai-org/glm-4.7-flash');
  assert.equal(models.some(({ model }) => model === '@cf/meta/llama-3.3-70b-instruct-fp8-fast'), false);
  assert.equal(models[0].responseFormat, undefined);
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
  assert.equal(calls, 1, 'one bounded interpretation is the only model call');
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
  assert.equal(calls, 1, 'new request uses the same single bounded interpretation');
  assert.equal(result.value.journey.disposition, 'NEW_REQUEST');
  assert.equal(result.value.tasks[0].intent, 'FOOD_GROCERY_ORDER');
  assert.equal(result.value.tasks[0].entities[0].value, 'KFC');
});

test('single bounded interpretation accepts grounded evidence spans for the requested intent', async () => {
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
  let calls = 0;
  const result = await interpretInboundMessage({ AI: { run: async () => { calls++; return first; } } }, message);
  assert.equal(result.ok, true);
  assert.equal(calls, 1);
  assert.equal(result.value.tasks[0].intent, 'JOB_SEEKING');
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
  let schemaCalls = 0;
  const schemaResult = await interpretInboundMessage({
    AI: { run: async () => { schemaCalls++; return invalidSchema; } }
  }, message);
  assert.equal(schemaResult.ok, false);
  assert.equal(schemaCalls, 1);
  assert.equal(schemaResult.attempts[0].details.expected, '2.0');
  assert.equal(schemaResult.attempts[0].details.actual, '1.0');
  assert.equal(JSON.stringify(schemaResult.attempts).includes(message), false);

  let entityCalls = 0;
  const entityResult = await interpretInboundMessage({
    AI: { run: async () => { entityCalls++; return invalidEntity; } }
  }, message);
  assert.equal(entityResult.ok, false);
  assert.equal(entityCalls, 1);
  assert.equal(entityResult.attempts[0].details.sourceTextMatches, false);
  assert.equal(JSON.stringify(entityResult.attempts).includes(message), false);
});

test('uses one bounded model response without independent capability consensus', async () => {
  const message = 'Please help me with this';
  let calls = 0;
  const result = await interpretInboundMessage({
    AI: { run: async () => {
      calls++;
      return responseFor(message, {
        tasks: [{
          taskId: 'task',
          intent: 'JOB_SEEKING',
          evidence: [{ start: 0, end: message.length, text: message }],
          entities: [],
          missing: [],
          confidence: 0.99
        }]
      });
    } }
  }, message);
  assert.equal(result.ok, true);
  assert.equal(result.value.tasks[0].intent, 'JOB_SEEKING');
  assert.equal(calls, 1);
});

test('fails closed when the AI binding is unavailable', async () => {
  const result = await interpretInboundMessage({}, 'Find me a job');
  assert.equal(result.ok, false);
  assert.equal(result.code, 'AI_UNAVAILABLE');
});

test('validates exact active-journey ownership and answer contract in one model call', async () => {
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
  assert.equal(calls, 1);
});

test('does not advance an active journey when the single interpretation is unclear', async () => {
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
  const result = await interpretInboundMessage({
    AI: { run: async () => { calls++; return unclear; } }
  }, message, { activeJourney });
  assert.equal(result.ok, true);
  assert.equal(result.value.journey.disposition, 'UNCLEAR');
  assert.equal(calls, 1);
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


test('records safe response-shape diagnostics when the single model response is unusable', async () => {
  const secret = 'PRIVATE RESPONSE CONTENT';
  const result = await interpretInboundMessage({
    AI: { run: async () => ({ response: secret }) }
  }, 'Get KFC');
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INTERPRETATION_NOT_OBJECT');
  assert.deepEqual(result.attempts[0].details.responseShape, {
    type: 'object',
    keys: ['response'],
    response: { type: 'string' }
  });
  assert.equal(JSON.stringify(result.attempts).includes(secret), false);
});

test('does not make a second model call after a valid interpretation', async () => {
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
  const result = await interpretInboundMessage({
    AI: { run: async () => { calls++; return valid; } }
  }, message);
  assert.equal(result.ok, true);
  assert.equal(result.value.tasks[0].intent, 'FOOD_GROCERY_ORDER');
  assert.equal(calls, 1);
});

for (const [message, workAction] of [
  ['Turn on WhatsApp reminders for my professional work', 'ENABLE_REMINDERS'],
  ['Stop sending me professional work reminders', 'DISABLE_REMINDERS'],
  ['Show me my current reminder plan', 'SHOW_REMINDER_PLAN']
]) {
  test('validates natural-language professional reminder command: ' + workAction, async () => {
    const interpretation = responseFor(message, {
      tasks: [{
        taskId: 'reminder-command-' + workAction.toLowerCase(),
        intent: 'WORK_ASSISTANT',
        workAction,
        evidence: [{ start: 0, end: message.length, text: message }],
        entities: [],
        missing: [],
        confidence: 0.96
      }],
      journey: { disposition: 'NONE' }
    });
    const env = { AI: { run: async () => ({ response: interpretation }) } };
    const result = await interpretInboundMessage(env, message);
    assert.equal(result.ok, true);
    assert.equal(result.value.tasks[0].intent, 'WORK_ASSISTANT');
    assert.equal(result.value.tasks[0].workAction, workAction);
  });
}

test('validates voice-note capture only as a grounded professional work action', async () => {
  const message = 'Remember this for the site: groundwater appeared at 4.2 metres.';
  const interpretation = responseFor(message, {
    tasks: [{
      taskId: 'voice-note-capture',
      intent: 'WORK_ASSISTANT',
      workAction: 'CAPTURE_VOICE_NOTE',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities: [],
      missing: [],
      confidence: 0.96
    }],
    journey: { disposition: 'NONE' }
  });
  const env = { AI: { run: async () => ({ response: interpretation }) } };
  const result = await interpretInboundMessage(env, message, {
    professionalWorkContext: { inputModality: 'VOICE_TRANSCRIPT' }
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.tasks[0].workAction, 'CAPTURE_VOICE_NOTE');
});
