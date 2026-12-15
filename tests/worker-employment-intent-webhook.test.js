import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { buildOrchestrationTasks } from '../src/intentLayer.js';
import { getWorkHistoryQuestions, getWorkHistoryInterviewQuestion } from '../src/employment/jobOnboarding.js';

function makeKv(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    async get(key) { return values.has(key) ? values.get(key) : null; },
    async put(key, value) { values.set(key, value); },
    async delete(key) { values.delete(key); }
  };
}

function makeDb() {
  return {
    prepare(sql) {
      return {
        bind() {
          return {
            async run() {
              return { success: true, meta: { changes: sql.trimStart().startsWith('INSERT OR IGNORE INTO whatsapp_inbound_events') ? 1 : 0 } };
            },
            async first() { return null; },
            async all() { return { results: [] }; }
          };
        }
      };
    }
  };
}

const sender = '27820000000';
const stateKey = `job_onboard:${sender}`;
const originalState = () => ({
  step: 'WORK_HISTORY_INTERVIEW',
  seekerType: 'GENERAL',
  isPaused: false,
  data: {
    targetRole: 'Store Manager',
    workHistoryInterview: {
      index: 56,
      answers: {
        employerAndTitle: 'Bexzone FMCG wholesaler — Store Manager',
        dates: '2019–2022',
        teamAndLeadership: 'Led 9 employees'
      }
    }
  }
});

function task(intent, evidence, summary) {
  return { intent, summary, evidence, entities: {}, missing: [], confidence: 0.96 };
}

async function sendWhatsAppMessage({ text, initialState, initialSession = {}, additionalUserKv = {}, aiResults = [], usersKv: existingUsersKv = null, sessionsKv: existingSessionsKv = null }) {
  const usersKv = existingUsersKv || makeKv({ [stateKey]: JSON.stringify(initialState), ...additionalUserKv });
  const sessionsKv = existingSessionsKv || makeKv({ [`session:${sender}`]: JSON.stringify({ waId: sender, step: 'STATE_IDLE', cart: [], ...initialSession }) });
  const outbound = [];
  let aiCalls = 0;
  const aiInputs = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : {};
    outbound.push({ url: String(url), body });
    return Response.json({ idMessage: 'mock-outbound-message' });
  };
  const env = {
    DB: makeDb(),
    USERS_KV: usersKv,
    SESSIONS_KV: sessionsKv,
    CATALOG_CACHE_KV: makeKv(),
    GREEN_API_WEBHOOK_TOKEN: 'test-webhook-token-long-enough-123456',
    GREEN_API_INSTANCE_ID: 'test-instance',
    GREEN_API_TOKEN: 'test-api-token',
    GREEN_API_URL: 'https://green-api.example',
    AI: {
      run: async (_model, input) => {
        aiInputs.push(input);
        const result = aiResults[Math.min(aiCalls, aiResults.length - 1)];
        aiCalls += 1;
        return { response: JSON.stringify(result || { language: 'en', tasks: [], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: 'Please clarify.' }) };
      }
    }
  };
  const payload = {
    typeWebhook: 'incomingMessageReceived',
    idMessage: `integration-test-${Date.now()}-${Math.random()}`,
    senderData: { chatId: `${sender}@c.us` },
    messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: text } }
  };
  const pending = [];
  const ctx = { waitUntil(promise) { pending.push(promise); } };

  try {
    const response = await worker.fetch(new Request('https://worker.example/api/v25/webhook/greenapi', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-webhook-token-long-enough-123456'
      },
      body: JSON.stringify(payload)
    }), env, ctx);
    await Promise.all(pending);
    return {
      response,
      result: await response.json(),
      savedState: JSON.parse(await usersKv.get(stateKey)),
      userKvValues: Object.fromEntries(usersKv.values),
      sessionKvValues: Object.fromEntries(sessionsKv.values),
      outbound,
      aiCalls,
      aiInputs,
      usersKv,
      sessionsKv
    };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

const noTask = {
  language: 'en',
  tasks: [],
  active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
  clarifying_question: null
};

const completedState = () => ({
  step: 'COMPLETED',
  seekerType: 'GENERAL',
  isPaused: false,
  data: { targetRole: 'Store Manager', experienceAndSkills: 'Retail management' }
});

test('food requests are not routed by a restaurant phrase recogniser', async () => {
  const original = completedState();
  const result = await sendWhatsAppMessage({
    text: 'Get me KFC',
    initialState: original,
    aiResults: [noTask]
  });

  assert.equal(result.response.status, 200);
  assert.ok(result.aiCalls >= 1, 'the universal gate must classify even a recognised restaurant phrase');
  assert.deepEqual(result.savedState, original, 'an unclassified request must not change saved employment state');
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /could not reliably understand|clarify/i);
});

test('a valid OTHER classification cannot fall through to the legacy KFC route', async () => {
  const original = completedState();
  const userText = 'Get me KFC';
  const result = await sendWhatsAppMessage({
    text: userText,
    initialState: original,
    aiResults: [{
      language: 'en',
      tasks: [{ intent: 'OTHER', summary: 'Unresolved request', evidence: userText, entities: {}, missing: [], confidence: 0.94 }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  assert.equal(result.response.status, 200);
  assert.deepEqual(result.savedState, original);
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /cannot identify the request reliably/i);
  assert.doesNotMatch(replies[0].body.message, /which suburb and city|nearest KFC branch/i);
});

test('a valid OTHER classification cannot fall through to the legacy trades quote route', async () => {
  const original = completedState();
  const userText = 'I need a quote for a plumber';
  const result = await sendWhatsAppMessage({
    text: userText,
    initialState: original,
    aiResults: [{
      language: 'en',
      tasks: [{ intent: 'OTHER', summary: 'Unresolved request', evidence: userText, entities: {}, missing: [], confidence: 0.91 }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  assert.equal(result.response.status, 200);
  assert.deepEqual(result.savedState, original);
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /cannot identify the request reliably/i);
  assert.doesNotMatch(replies[0].body.message, /quote|quotation|invoice/i);
});

test('a vague legal request enters durable destination clarification instead of the generic referral screen', async () => {
  const userText = 'I need help';
  const result = await sendWhatsAppMessage({
    text: userText,
    initialState: completedState(),
    aiResults: [{
      language: 'en',
      tasks: [task('LEGAL_HELP', userText, 'legal help')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });

  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /what kind of help you need/i);
  assert.match(replies[0].body.message, /CCMA and labour disputes/i);
  assert.doesNotMatch(replies[0].body.message, /Professional Service Referral Conduit/i);
  const savedSession = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(savedSession.pendingDestinationClarification?.taskId, 1);
  assert.equal(savedSession.pendingOrchestration?.tasks?.[0]?.intent, 'LEGAL_HELP');
});

test('an unrelated legal request cannot be consumed by a saved food recommendation prompt', async () => {
  const result = await sendWhatsAppMessage({
    text: 'I need help',
    initialState: completedState(),
    initialSession: { foodRecommendationAwaitingFoodType: true, foodRecommendationBudgetCents: 5000 },
    additionalUserKv: { [`users:${sender}`]: JSON.stringify({ name: 'Test User', address: 'Sandton, Johannesburg' }) },
    aiResults: [{
      language: 'en',
      tasks: [task('LEGAL_HELP', 'I need help', 'legal help')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });

  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /legal pathway|what kind of help/i);
  const savedSession = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  const parkedJourneys = savedSession.parkedSessionJourneys || [];
  assert.ok(parkedJourneys.some(journey => journey.fields?.foodRecommendationAwaitingFoodType === true), 'the interrupted food recommendation prompt must be parked');
  assert.ok(parkedJourneys.some(journey => journey.fields?.foodRecommendationBudgetCents === 5000), 'the interrupted food budget must also be preserved');
});

test('an ambiguous business quote request asks a question and cannot start a quote by raw wording', async () => {
  const userText = 'I need a quote for a plumber';
  const result = await sendWhatsAppMessage({
    text: userText,
    initialState: completedState(),
    aiResults: [{
      language: 'en',
      tasks: [task('BUSINESS_HELP', userText, 'business assistance')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: 'Are you looking to hire a plumber, or prepare a quote for your own customer?'
    }]
  });

  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /hire a plumber|prepare a quote/i);
  const savedSession = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(savedSession.flow, undefined);
  assert.equal(savedSession.orchestrationDispatch, undefined);
});

test('a grounded structured trades-quote operation starts the trades quote flow without a phrase trigger', async () => {
  const userText = 'Prepare a quote for my plumber customer';
  const result = await sendWhatsAppMessage({
    additionalUserKv: { [`users:${sender}`]: JSON.stringify({ name: 'Test User', address: 'Sandton, Johannesburg' }) },
    text: userText,
    initialState: completedState(),
    aiResults: [{
      language: 'en',
      tasks: [{
        intent: 'BUSINESS_HELP', summary: 'prepare a trades quotation', evidence: userText,
        entities: { business_operation: 'CREATE_TRADES_QUOTE', trade: 'plumber' },
        missing: [], confidence: 0.97
      }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });

  const savedSession = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(savedSession.flow?.rb, 'TRADES');
  assert.match(result.outbound.filter(item => item.url.includes('/sendMessage/'))[0].body.message, /quote|quotation|business|trade/i);
});

test('a grounded structured general quote operation starts the general quote flow', async () => {
  const userText = 'Prepare a quote for my customer';
  const result = await sendWhatsAppMessage({
    additionalUserKv: { [`users:${sender}`]: JSON.stringify({ name: 'Test User', address: 'Sandton, Johannesburg' }) },
    text: userText,
    initialState: completedState(),
    aiResults: [{
      language: 'en',
      tasks: [{
        intent: 'BUSINESS_HELP', summary: 'prepare a customer quotation', evidence: userText,
        entities: { business_operation: 'CREATE_QUOTE' },
        missing: [], confidence: 0.97
      }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });

  const savedSession = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(savedSession.flow?.rb, 'QUOTE');
});

test('job requests are not routed by a job phrase recogniser', async () => {
  const original = completedState();
  const result = await sendWhatsAppMessage({
    text: 'Find me a job as a drone specialist pilot',
    initialState: original,
    aiResults: [noTask]
  });

  assert.equal(result.response.status, 200);
  assert.ok(result.aiCalls >= 1, 'the universal gate must classify even a recognised job-search phrase');
  assert.deepEqual(result.savedState, original, 'an unclassified request must not change saved employment state');
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /could not reliably understand|clarify/i);
});

test('an incomplete AI task is clarified before any service handler runs', async () => {
  const original = completedState();
  const result = await sendWhatsAppMessage({
    text: 'Get me some food',
    initialState: original,
    aiResults: [{
      language: 'en',
      tasks: [ {
        intent: 'FOOD_GROCERY_ORDER',
        summary: 'food order',
        evidence: 'Get me some food',
        entities: {},
        missing: ['delivery area'],
        confidence: 0.95
      } ],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: 'Which area should I use for delivery?'
    }]
  });

  assert.equal(result.response.status, 200);
  assert.deepEqual(result.savedState, original, 'an incomplete request must not mutate an unrelated saved journey');
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /which area should i use/i);
});

test('the exact work-history question bank survives a role change and resume', async () => {
  const original = {
    step: 'WORK_HISTORY_INTERVIEW',
    seekerType: 'GENERAL',
    isPaused: false,
    data: {
      targetRole: 'Store Manager',
      workHistoryInterview: {
        index: 0,
        answers: {},
        questions: getWorkHistoryQuestions({ data: { targetRole: 'Store Manager' } })
      }
    }
  };
  const originalQuestion = getWorkHistoryInterviewQuestion(original);
  const message = 'Find me a job as a drone specialist pilot';
  const interrupted = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    aiResults: [
      {
        language: 'en',
        tasks: [{
          ...task('JOB_SEEKING', message, 'find drone specialist pilot jobs'),
          entities: { target_role: 'drone specialist pilot' }
        }],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: null
      },
      {
        language: 'en',
        tasks: [{
          ...task('JOB_SEEKING', message, 'find drone specialist pilot jobs'),
          entities: { target_role: 'drone specialist pilot' }
        }],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: null
      }
    ]
  });

  assert.equal(interrupted.savedState.data.targetRole, 'drone specialist pilot');
  assert.deepEqual(interrupted.savedState.data.workHistoryInterview.questions, original.data.workHistoryInterview.questions);

  const resumed = await sendWhatsAppMessage({
    text: 'update my work experience',
    initialState: interrupted.savedState,
    aiResults: [{
      language: 'en',
      tasks: [{
        intent: 'CV_REQUEST',
        summary: 'resume work-history interview',
        evidence: 'update my work experience',
        entities: { operation: 'UPDATE_SECTION', section: 'WORK_EXPERIENCE' },
        missing: [], confidence: 0.96
      }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });

  assert.equal(resumed.savedState.step, 'WORK_HISTORY_INTERVIEW');
  const replies = resumed.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.ok(replies[0].body.message.startsWith(originalQuestion), 'resume must repeat the exact original question, not a role-rebuilt prompt');
});

test('real WhatsApp webhook challenges a false interview-answer classification for an unfamiliar food request', async () => {
  const message = 'Get me kcf';
  const original = originalState();
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    aiResults: [
      {
        language: 'en',
        tasks: [],
        active_journey_response: { is_answer: true, is_help_request: false, evidence: message },
        clarifying_question: null
      },
      noTask,
      {
        verdict: 'UNCLEAR',
        clarifying_question: 'Which store did you mean by “kcf”?',
        tasks: []
      }
    ]
  });

  assert.equal(result.response.status, 200);
  assert.deepEqual(result.savedState, original, 'the exact question index and every saved answer must remain unchanged');
  assert.ok(result.aiCalls >= 3, 'the independent answer challenge must run');
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /which store did you mean/i);
  assert.doesNotMatch(replies[0].body.message, /work experience \(57\/59\)/i);
});

test('real WhatsApp webhook clarifies an ambiguous reply falsely labelled as an interview answer', async () => {
  const message = 'maybe';
  const original = originalState();
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    aiResults: [
      {
        language: 'en',
        tasks: [],
        active_journey_response: { is_answer: true, is_help_request: false, evidence: message },
        clarifying_question: null
      },
      noTask,
      {
        verdict: 'UNCLEAR',
        clarifying_question: 'Are you answering the current question, or asking for something else?',
        tasks: []
      }
    ]
  });

  assert.equal(result.response.status, 200);
  assert.deepEqual(result.savedState, original, 'an ambiguous reply must not change the interview or answers');
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /answering the current question/i);
});

test('real WhatsApp webhook parks a Store Manager interview for a new drone-job request and resumes the same question', async () => {
  const original = originalState();
  const message = 'Find me a job as a drone specialist pilot';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    aiResults: [
      {
        language: 'en',
        tasks: [{
          ...task('JOB_SEEKING', message, 'find drone specialist pilot jobs'),
          entities: { target_role: 'drone specialist pilot' }
        }],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: null
      },
      {
        language: 'en',
        tasks: [{
          ...task('JOB_SEEKING', message, 'find drone specialist pilot jobs'),
          entities: { target_role: 'drone specialist pilot' }
        }],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: null
      }
    ]
  });

  assert.equal(result.response.status, 200);
  assert.equal(result.savedState.step, 'COMPLETED', 'the old interview must be parked, not advanced');
  assert.ok(result.savedState.data.workHistoryInterviewPausedAt);
  assert.equal(result.savedState.data.workHistoryInterview.index, original.data.workHistoryInterview.index);
  assert.deepEqual(result.savedState.data.workHistoryInterview.answers, original.data.workHistoryInterview.answers);
  assert.equal(result.savedState.data.targetRole, 'drone specialist pilot');

  const resume = await sendWhatsAppMessage({
    text: 'update my work experience',
    initialState: result.savedState,
    aiResults: [{
      language: 'en',
      tasks: [{
        intent: 'CV_REQUEST',
        summary: 'update saved work experience',
        evidence: 'update my work experience',
        entities: { operation: 'UPDATE_SECTION', section: 'WORK_EXPERIENCE' },
        missing: [], confidence: 0.96
      }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  assert.equal(resume.response.status, 200);
  assert.equal(resume.savedState.step, 'WORK_HISTORY_INTERVIEW');
  assert.equal(resume.savedState.data.workHistoryInterview.index, original.data.workHistoryInterview.index);
  assert.deepEqual(resume.savedState.data.workHistoryInterview.answers, original.data.workHistoryInterview.answers);
  assert.equal(resume.savedState.data.workHistoryInterviewPausedAt, undefined);
});


test('real WhatsApp webhook preserves application-pack answers when a new request interrupts', async () => {
  const original = originalState();
  const applicationRef = 'APP-INTERRUPT';
  const activeKey = 'employment_application_pack_active:27820000000';
  const recordKey = 'employment_application_pack:27820000000:APP-INTERRUPT';
  const applicationRecord = {
    awaitingQuestionIndex: 2,
    pack: { screeningAnswers: [
      { question: 'Why do you want this role?', answer: 'I have relevant experience.' },
      { question: 'Describe your leadership experience.', answer: 'I led a team of nine.' },
      { question: 'What is your availability?', answer: null }
    ] }
  };
  const message = 'Find me a job as a drone specialist pilot';
  const jobTask = {
    ...task('JOB_SEEKING', message, 'find drone specialist pilot jobs'),
    entities: { target_role: 'drone specialist pilot' }
  };
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    additionalUserKv: {
      [activeKey]: applicationRef,
      [recordKey]: JSON.stringify(applicationRecord)
    },
    aiResults: [
      { language: 'en', tasks: [jobTask], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null },
      { language: 'en', tasks: [jobTask], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null }
    ]
  });

  assert.equal(result.response.status, 200);
  assert.equal(result.savedState.data.workHistoryInterview.index, original.data.workHistoryInterview.index);
  assert.deepEqual(result.savedState.data.workHistoryInterview.answers, original.data.workHistoryInterview.answers);
  assert.deepEqual(JSON.parse(result.userKvValues[recordKey]), applicationRecord,
    'application-pack question index and previously saved answers must remain unchanged');
});

test('real WhatsApp webhook preserves employer-screening index when a new request interrupts', async () => {
  const original = originalState();
  const pendingLeverQuestions = {
    applicationId: 'lever-app-456',
    title: 'Store Manager',
    index: 1,
    questions: [
      { label: 'Why are you interested in this role?' },
      { label: 'Describe your management experience.' },
      { label: 'What is your notice period?' }
    ],
    answers: ['I enjoy retail leadership.']
  };
  const message = 'Find me a job as a drone specialist pilot';
  const jobTask = {
    ...task('JOB_SEEKING', message, 'find drone specialist pilot jobs'),
    entities: { target_role: 'drone specialist pilot' }
  };
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    initialSession: { pendingLeverQuestions },
    aiResults: [
      { language: 'en', tasks: [jobTask], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null },
      { language: 'en', tasks: [jobTask], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null }
    ]
  });

  assert.equal(result.response.status, 200);
  assert.equal(result.savedState.data.workHistoryInterview.index, original.data.workHistoryInterview.index);
  const savedSession = JSON.parse(result.sessionKvValues[`session:${sender}`]);
  const parkedEmployerJourney = (savedSession.parkedSessionJourneys || [])
    .map(journey => journey.fields?.pendingLeverQuestions)
    .find(Boolean);
  assert.deepEqual(parkedEmployerJourney, pendingLeverQuestions,
    'employer-screening index and previously saved answers must remain unchanged in the parked checkpoint');
});

test('real WhatsApp webhook sends an explicitly owned answer only to its application pack journey', async () => {
  const original = originalState();
  const applicationRef = 'APP-OWNED';
  const activeKey = 'employment_application_pack_active:27820000000';
  const recordKey = 'employment_application_pack:27820000000:APP-OWNED';
  const applicationRecord = {
    awaitingQuestionIndex: 1,
    pack: { screeningAnswers: [
      { question: 'Why do you want this role?', answer: null },
      { question: 'Describe your relevant experience.', answer: null }
    ] }
  };
  const message = 'For the application pack: I want this role because I have retail management experience.';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    additionalUserKv: {
      [activeKey]: applicationRef,
      [recordKey]: JSON.stringify(applicationRecord)
    },
    aiResults: [{
      language: 'en',
      tasks: [],
      active_journey_response: {
        is_answer: true,
        is_help_request: false,
        evidence: message,
        journey_type: 'application-pack-screening-questions'
      },
      clarifying_question: null
    }]
  });

  assert.equal(result.response.status, 200);
  assert.equal(result.savedState.data.workHistoryInterview.index, original.data.workHistoryInterview.index,
    'the employment interview must not consume an application-pack answer');
  assert.deepEqual(result.savedState.data.workHistoryInterview.answers, original.data.workHistoryInterview.answers);
  const updatedPack = JSON.parse(result.userKvValues[recordKey]);
  if (updatedPack.pack.screeningAnswers[0].answer !== 'For the application pack: I want this role because I have retail management experience.') {
    assert.fail(JSON.stringify({
      reply: result.outbound.filter(item => item.url.includes('/sendMessage/')).map(item => item.body.message),
      aiCalls: result.aiCalls,
      sessionKv: result.sessionKvValues,
      activeKey: result.userKvValues[activeKey],
      record: result.userKvValues[recordKey]
    }));
  }
  assert.equal(updatedPack.awaitingQuestionIndex, 2);
});

test('real WhatsApp webhook does not advance work history or an application pack on an ambiguous answer', async () => {
  const original = originalState();
  const applicationRef = 'APP-123';
  const activeKey = 'employment_application_pack_active:27820000000';
  const recordKey = 'employment_application_pack:27820000000:APP-123';
  const applicationRecord = {
    awaitingQuestionIndex: 1,
    pack: { screeningAnswers: [
      { question: 'Why do you want this role?', answer: null },
      { question: 'Describe your relevant experience.', answer: null }
    ] }
  };
  const result = await sendWhatsAppMessage({
    text: 'Yes',
    initialState: original,
    additionalUserKv: {
      [activeKey]: applicationRef,
      [recordKey]: JSON.stringify(applicationRecord)
    },
    aiResults: [{
      language: 'en',
      tasks: [],
      active_journey_response: { is_answer: true, is_help_request: false, evidence: 'Yes', answer_value: 'Yes' },
      clarifying_question: null
    }]
  });

  assert.equal(result.response.status, 200);
  assert.deepEqual(result.savedState, original, 'work-history index and answers must remain unchanged');
  assert.deepEqual(JSON.parse(result.userKvValues[recordKey]), applicationRecord, 'application-pack answer index and saved answers must remain unchanged');
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /more than one unfinished task|which task/i);
});


test('low-confidence OTHER cannot start job seeking without an active journey', async () => {
  const original = completedState();
  const message = 'Find me a job as a drone specialist pilot';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    aiResults: [{
      language: 'en',
      tasks: [{ intent: 'OTHER', summary: 'Unresolved request', evidence: message, entities: {}, missing: [], confidence: 0.42 }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  assert.deepEqual(result.savedState, original);
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /cannot identify the request reliably/i);
  assert.doesNotMatch(reply, /what kind of work are you looking for/i);
});

test('low-confidence OTHER cannot hijack an active employment interview', async () => {
  const original = originalState();
  const message = 'Find me a job as a drone specialist pilot';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    aiResults: [{
      language: 'en',
      tasks: [{ intent: 'OTHER', summary: 'Unresolved request', evidence: message, entities: {}, missing: [], confidence: 0.42 }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  assert.deepEqual(result.savedState, original, 'the active interview question and all answers must remain unchanged');
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /cannot identify the request reliably/i);
  assert.doesNotMatch(reply, /drone specialist pilot|job seeker profile/i);
});

test('CV work-history follow-up is parked during a new food request and restored with its prompt', async () => {
  const original = completedState();
  const first = await sendWhatsAppMessage({
    text: 'Get me KFC',
    initialState: original,
    initialSession: { cvAwaiting: true },
    aiResults: [{
      language: 'en',
      tasks: [task('FOOD_GROCERY_ORDER', 'Get me KFC', 'order KFC')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  const parked = JSON.parse(await first.sessionsKv.get(`session:${sender}`));
  assert.equal(parked.cvAwaiting, undefined, 'the CV follow-up must be parked while the food request is handled');
  assert.ok(parked.parkedSessionJourneys?.some(item => item.fields?.cvAwaiting === true));

  const resumed = await sendWhatsAppMessage({
    text: 'resume',
    usersKv: first.usersKv,
    sessionsKv: first.sessionsKv,
    aiResults: [{
      language: 'en',
      tasks: [{ intent: 'JOURNEY_CONTROL', summary: 'resume saved task', evidence: 'resume', entities: { operation: 'RESUME' }, missing: [], confidence: 0.98 }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null
    }]
  });
  const reply = resumed.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.equal(JSON.parse(await resumed.sessionsKv.get(`session:${sender}`)).cvAwaiting, true);
  assert.match(reply, /CV work-history question is restored/i);
  assert.match(reply, /work history and practical skills/i);
});

test('an unfamiliar short reply does not get saved as CV work history', async () => {
  const original = completedState();
  const result = await sendWhatsAppMessage({
    text: 'maybe',
    initialState: original,
    initialSession: { cvAwaiting: true },
    aiResults: [noTask]
  });
  const session = JSON.parse(result.sessionKvValues[`session:${sender}`]);
  assert.equal(session.cvAwaiting, true, 'the unanswered CV prompt must remain open');
  assert.equal(
    Object.values(result.userKvValues).some(value => String(value).includes('"experienceAndSkills":"maybe"')),
    false,
    'an unfamiliar reply must not be written into candidate work-history data'
  );
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /could not reliably understand|cannot identify the request reliably|clarify/i);
});


test('a grounded grocery request mentioning NSFAS cannot start the NSFAS destination flow', async () => {
  const userText = 'Please help me order groceries; NSFAS is written on the bag.';
  const result = await sendWhatsAppMessage({
    text: userText,
    initialState: completedState(),
    aiResults: [{
      language: 'en',
      tasks: [task('FOOD_GROCERY_ORDER', userText, 'Order groceries')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });

  assert.equal(result.response.status, 200);
  const persistedSession = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.notEqual(persistedSession.flow?.rb, 'NSFAS');
  assert.doesNotMatch(JSON.stringify(result.sessionKvValues), /NSFAS Appeal|National Student Financial Aid|school fee exemption/i);
});


test('a grounded health referral mentioning a hotel cannot be rerouted to travel', async () => {
  const userText = 'I need medical advice after my hotel stay';
  const result = await sendWhatsAppMessage({
    text: userText,
    initialState: completedState(),
    additionalUserKv: { [`users:${sender}`]: JSON.stringify({ name: 'Test User', address: 'Sandton, Johannesburg' }) },
    aiResults: [{
      language: 'en',
      tasks: [{
        intent: 'HEALTH_REFERRAL',
        summary: 'wants a healthcare referral',
        evidence: userText,
        entities: {},
        missing: [],
        confidence: 0.97
      }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });

  assert.equal(result.response.status, 200);
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /health|healthcare|medical|professional/i);
  assert.doesNotMatch(replies[0].body.message, /travel-provider search|flights, accommodation|car hire/i);
});

test('health intent retains authority when its text also mentions hotel, KFC, alcohol and municipal words', async () => {
  const userText = 'I need a healthcare referral after my hotel stay; the hotel denied check-in, and KFC, beer, rates and an electricity bill were also mentioned.';
  const interpretation = {
    language: 'en',
    tasks: [{
      intent: 'HEALTH_REFERRAL',
      summary: 'wants a healthcare referral',
      evidence: userText,
      entities: {},
      missing: [],
      confidence: 0.98
    }],
    active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
    clarifying_question: null
  };
  const built = buildOrchestrationTasks(interpretation);
  assert.equal(built.length, 1);
  assert.equal(built[0].intent, 'HEALTH_REFERRAL');
  assert.equal(built[0].route?.destinationId, 'HEALTH');

  const result = await sendWhatsAppMessage({
    text: userText,
    initialState: completedState(),
    additionalUserKv: { [`users:${sender}`]: JSON.stringify({ name: 'Test User', address: 'Sandton, Johannesburg' }) },
    aiResults: [interpretation]
  });
  assert.equal(result.response.status, 200);
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /health|healthcare|medical|professional/i);
  assert.doesNotMatch(replies[0].body.message, /Age Gate Verification Required|travel-provider search|municipal payment gateway|nearest KFC branch/i);
});

test('a grounded travel task remains travel when it mentions a clinic', async () => {
  const userText = 'Please arrange a hotel near the clinic for my trip';
  const result = await sendWhatsAppMessage({
    text: userText,
    initialState: completedState(),
    additionalUserKv: { [`users:${sender}`]: JSON.stringify({ name: 'Test User', address: 'Sandton, Johannesburg' }) },
    aiResults: [{
      language: 'en',
      tasks: [{
        intent: 'TRAVEL_BOOKING',
        summary: 'wants accommodation for a trip',
        evidence: userText,
        entities: {},
        missing: ['travel dates', 'destination'],
        confidence: 0.97
      }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: 'What are your travel dates and destination?'
    }]
  });

  assert.equal(result.response.status, 200);
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /travel dates and destination/i);
  assert.doesNotMatch(replies[0].body.message, /Professional Service Referral Conduit/i);
});


test('real WhatsApp webhook asks a code-owned business-operation clarification when the entity is missing', async () => {
  const userText = 'Make me a quote';
  const result = await sendWhatsAppMessage({
    text: userText,
    initialState: completedState(),
    aiResults: [{
      language: 'en',
      tasks: [task('BUSINESS_HELP', userText, 'make me a quote')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  assert.equal(result.response.status, 200);
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /quote, an invoice, or something else/i);
  const session = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.ok(session.pendingBusinessOperationClarification,
    'the clarification must be saved as a pending journey');
});


test('bare YES is not intercepted by completed employment consent while checkout owns the active journey', async () => {
  const original = completedState();
  const message = 'Yes';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    initialSession: {
      cart: [{ name: 'Chicken meal', priceCents: 10000, quantity: 1 }],
      step: 'STATE_CHECKOUT'
    },
    additionalUserKv: {
      [`job_onboard:${sender}`]: JSON.stringify({
        step: 'COMPLETED',
        data: { applicationMandate: true, targetRole: 'Store Manager' }
      })
    },
    aiResults: [{
      language: 'en',
      tasks: [],
      active_journey_response: {
        is_answer: true,
        is_help_request: false,
        evidence: message,
        answer_value: 'Yes',
        journey_type: 'food-checkout'
      },
      clarifying_question: null
    }]
  });
  assert.equal(result.response.status, 200);
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.doesNotMatch(reply, /job-search permission is already saved/i);
  assert.doesNotMatch(reply, /Which task are you answering/i);
  const session = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.deepEqual(session.cart, [{ name: 'Chicken meal', priceCents: 10000, quantity: 1 }]);
  assert.match(JSON.stringify(result.aiInputs), /food-order-checkout/,
    'the universal intent gate must receive checkout as the active journey when interpreting YES');
});


test('business clarification answer "a quote" is owned and dispatches the validated quote flow', async () => {
  const pending = { taskId: 'business-task-1', evidence: 'Make me a quote', createdAt: Date.now() };
  const message = 'a quote';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    initialSession: { pendingBusinessOperationClarification: pending },
    aiResults: [{
      language: 'en',
      tasks: [],
      active_journey_response: {
        is_answer: true, is_help_request: false, evidence: message,
        answer_value: 'quote', journey_type: 'business-operation-clarification'
      },
      clarifying_question: null
    }]
  });
  assert.equal(result.response.status, 200);
  const session = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(session.pendingBusinessOperationClarification, undefined);
  assert.equal(session.orchestrationDispatch, undefined, 'one-shot dispatch must be consumed by the quote flow');
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.doesNotMatch(reply, /What would you like to prepare: a quote/i);
});

test('business clarification answer "an invoice" clears the question instead of repeating it', async () => {
  const pending = { taskId: 'business-task-2', evidence: 'Help with my business documents', createdAt: Date.now() };
  const message = 'an invoice';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    initialSession: { pendingBusinessOperationClarification: pending },
    aiResults: [{
      language: 'en',
      tasks: [],
      active_journey_response: {
        is_answer: true, is_help_request: false, evidence: message,
        answer_value: 'invoice', journey_type: 'business-operation-clarification'
      },
      clarifying_question: null
    }]
  });
  const session = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(session.pendingBusinessOperationClarification, undefined);
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /Invoice preparation is not connected/i);
  assert.doesNotMatch(reply, /What would you like to prepare: a quote/i);
});

test('business clarification answer "something else" clears the question and asks what the user needs', async () => {
  const pending = { taskId: 'business-task-3', evidence: 'Help with my business', createdAt: Date.now() };
  const message = 'something else';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    initialSession: { pendingBusinessOperationClarification: pending },
    aiResults: [{
      language: 'en',
      tasks: [],
      active_journey_response: {
        is_answer: true, is_help_request: false, evidence: message,
        answer_value: 'other', journey_type: 'business-operation-clarification'
      },
      clarifying_question: null
    }]
  });
  const session = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(session.pendingBusinessOperationClarification, undefined);
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /What would you like to prepare or do for your business/i);
  assert.doesNotMatch(reply, /What would you like to prepare: a quote/i);
});

test('business clarification cancellation clears only its own pending journey', async () => {
  const pending = { taskId: 'cancel-business-task', evidence: 'Make me a quote', createdAt: Date.now() };
  const result = await sendWhatsAppMessage({
    text: 'cancel',
    initialState: completedState(),
    initialSession: { pendingBusinessOperationClarification: pending },
    aiResults: [noTask]
  });
  const session = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(session.pendingBusinessOperationClarification, undefined);
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /Business document preparation cancelled/i);
});

test('an unrelated food request parks the unanswered business clarification without consuming it', async () => {
  const pending = { taskId: 'park-business-task', evidence: 'Help with my business', createdAt: Date.now() };
  const message = 'Get me KFC';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    initialSession: { pendingBusinessOperationClarification: pending },
    aiResults: [{
      language: 'en',
      tasks: [task('FOOD_GROCERY_ORDER', message, 'order KFC')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: message },
      clarifying_question: null
    }]
  });
  const session = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(session.pendingBusinessOperationClarification, undefined,
    'the business clarification should be parked, not left competing with the food task');
  assert.ok(session.parkedSessionJourneys?.some(item =>
    item.fields?.pendingBusinessOperationClarification?.taskId === pending.taskId));
});

test('expired business clarification is removed before a checkout YES is interpreted', async () => {
  const message = 'Yes';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    initialSession: {
      pendingBusinessOperationClarification: {
        taskId: 'stale-business-task', evidence: 'Make me a quote',
        createdAt: Date.now() - 3 * 24 * 60 * 60 * 1000
      },
      cart: [{ name: 'Chicken meal', priceCents: 10000, quantity: 1 }],
      step: 'STATE_AWAITING_APPROVAL',
      deliveryQuote: { providerName: 'test courier', rawQuoteCents: 1000 },
      transactionId: 'food-checkout-1'
    },
    aiResults: [{
      language: 'en',
      tasks: [],
      active_journey_response: {
        is_answer: true, is_help_request: false, evidence: message,
        answer_value: 'yes', journey_type: 'food-order-checkout'
      },
      clarifying_question: null
    }]
  });
  assert.equal(result.response.status, 200);
  const session = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(session.pendingBusinessOperationClarification, undefined);
  assert.deepEqual(session.cart, [{ name: 'Chicken meal', priceCents: 10000, quantity: 1 }]);
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.doesNotMatch(reply, /Which task are you answering|job-search permission is already saved|What would you like to prepare/i);
});


test('D1 round-trip restores business clarification and food recommendation budget after KV loss', async () => {
  let durableStateJson = null;
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              if (sql.includes('INSERT INTO mrai_journey_state')) durableStateJson = args[1];
              return { success: true, meta: { changes: 1 } };
            },
            async first() {
              if (sql.includes('SELECT state_json, updated_at FROM mrai_journey_state')) {
                return durableStateJson ? { state_json: durableStateJson, updated_at: Date.now() } : null;
              }
              return null;
            },
            async all() { return { results: [] }; }
          };
        }
      };
    }
  };
  const pending = {
    taskId: 'durable-business-task',
    evidence: 'Help me with my business',
    createdAt: Date.now()
  };
  const initial = {
    waId: sender,
    step: 'STATE_IDLE',
    cart: [],
    pendingBusinessOperationClarification: pending,
    foodRecommendationBudgetCents: 25000
  };
  const writer = new WhatsAppSessionEngine(makeKv(), makeKv(), makeKv(), db, {});
  await writer.saveSession(sender, initial);
  assert.ok(durableStateJson, 'the active session must be checkpointed to D1');
  const durable = JSON.parse(durableStateJson);
  assert.deepEqual(durable.pendingBusinessOperationClarification, pending);
  assert.equal(durable.foodRecommendationBudgetCents, 25000);

  // Simulate a restart with an empty KV cache. D1 must restore both fields.
  const reader = new WhatsAppSessionEngine(makeKv(), makeKv(), makeKv(), db, {});
  const restored = await reader.getSession(sender);
  assert.deepEqual(restored.pendingBusinessOperationClarification, pending);
  assert.equal(restored.foodRecommendationBudgetCents, 25000);
});

test('exact misspelling "Get khc" during Store Manager interview is clarified without consuming the answer', async () => {
  const message = 'Get khc';
  const original = originalState();
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    aiResults: [{
      language: 'en',
      tasks: [{
        intent: 'FOOD_GROCERY_ORDER',
        summary: 'possible KFC order',
        evidence: 'Get khc',
        entities: { store: 'khc' },
        missing: ['confirm whether khc means KFC'],
        confidence: 0.82
      }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: 'Did you mean KFC by “khc”?'
    }]
  });

  assert.equal(result.response.status, 200);
  assert.deepEqual(result.savedState, original,
    'the exact Store Manager question index and all saved answers must remain unchanged');
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /did you mean kfc/i);
  assert.doesNotMatch(reply, /work experience|work history interview/i, 'the old Store Manager interview prompt must not return');
  assert.equal(result.outbound.filter(item => item.url.includes('/sendMessage/')).length, 1, 'one inbound message must produce one clarification reply');
});

test('real WhatsApp webhook preserves an active restaurant menu journey when intent is ambiguous', async () => {
  const initial = completedState();
  const initialSession = { restaurantMenuStep:'ITEMS', restaurantMenuDraft:{restaurantName:'Busi Kitchen',pickupAddress:'12 Main Road, Sandton'} };
  const result = await sendWhatsAppMessage({text:'maybe that one',initialState:initial,initialSession,aiResults:[{
    language:'en',tasks:[],active_journey_response:{is_answer:false,is_help_request:false,evidence:''},clarifying_question:'Are you answering the menu question?'
  }]});
  const savedSession = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(savedSession.restaurantMenuStep,'ITEMS');
  assert.deepEqual(savedSession.restaurantMenuDraft,initialSession.restaurantMenuDraft);
  assert.equal(savedSession.parkedSessionJourneys?.length || 0,0);
  const replies=result.outbound.filter(item=>item.url.includes('/sendMessage/'));
  assert.equal(replies.length,1);
  assert.match(replies[0].body.message,/answering the menu question/i);
});

test('real WhatsApp webhook parks an active Google Docs draft for a classified new request', async () => {
  const initial=completedState();
  const initialSession={googleDocDraft:{step:'body',title:'Quarterly report',accountEmail:'owner@example.com'}};
  const message='Find me a job as a drone specialist pilot';
  const result=await sendWhatsAppMessage({text:message,initialState:initial,initialSession,aiResults:[{
    language:'en',tasks:[task('JOB_SEEKING',message,'drone specialist pilot jobs')],
    active_journey_response:{is_answer:false,is_help_request:false,evidence:''},clarifying_question:null
  }]});
  const savedSession=JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(savedSession.googleDocDraft,undefined);
  assert.equal(savedSession.parkedSessionJourneys?.length,1);
  assert.deepEqual(savedSession.parkedSessionJourneys[0].fields.googleDocDraft,initialSession.googleDocDraft);
  assert.equal(result.savedState.step,'COMPLETED');
});

test('a new job request parks a pending Google write approval without approving or executing it', async () => {
  const message = 'Find me a job as a drone specialist pilot';
  const original = originalState();
  const approval = {
    service: 'google-drive',
    action: 'CREATE_FILE',
    executionId: 'google-write-approval-keep-001',
    payloadHash: 'payload-hash-001',
    expiresAt: Date.now() + 5 * 60 * 1000
  };
  const jobTask = {
    ...task('JOB_SEEKING', message, 'find drone specialist pilot jobs'),
    entities: { target_role: 'drone specialist pilot' }
  };
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    initialSession: {
      workspaceDraft: { kind: 'google-doc', step: 'REVIEW', documentTitle: 'Client contract' },
      pendingUniversalExecution: approval
    },
    aiResults: [
      { language: 'en', tasks: [jobTask], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null },
      { language: 'en', tasks: [jobTask], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null }
    ]
  });

  assert.equal(result.response.status, 200);
  assert.equal(result.savedState.data.workHistoryInterview.index, original.data.workHistoryInterview.index);
  assert.deepEqual(result.savedState.data.workHistoryInterview.answers, original.data.workHistoryInterview.answers);
  const session = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(session.pendingUniversalExecution, undefined,
    'the approval must be parked outside the active session, not left available to a later YES');
  const parked = session.parkedSessionJourneys || [];
  const checkpoint = parked.find(item => item.fields?.pendingUniversalExecution?.executionId === approval.executionId);
  assert.ok(checkpoint, 'the exact Google approval must remain in a parked checkpoint');
  assert.deepEqual(checkpoint.fields.pendingUniversalExecution, approval);
  assert.deepEqual(checkpoint.fields.workspaceDraft, { kind: 'google-doc', step: 'REVIEW', documentTitle: 'Client contract' });
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.doesNotMatch(replies[0].body.message, /approved|created in google drive|file has been created/i);
});

test('a new job request parks an active Rule Book flow without consuming its saved answers', async () => {
  const message = 'Find me a job as a drone specialist pilot';
  const original = originalState();
  const flow = {
    rb: 'QUOTE',
    step: 'CUSTOMER_DETAILS',
    problem: 'Prepare a customer quote',
    answers: { customerName: 'Test Customer', customerPhone: '0820000000' }
  };
  const jobTask = {
    ...task('JOB_SEEKING', message, 'find drone specialist pilot jobs'),
    entities: { target_role: 'drone specialist pilot' }
  };
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    initialSession: { flow },
    aiResults: [
      { language: 'en', tasks: [jobTask], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null },
      { language: 'en', tasks: [jobTask], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null }
    ]
  });

  assert.equal(result.response.status, 200);
  assert.equal(result.savedState.data.workHistoryInterview.index, original.data.workHistoryInterview.index);
  assert.deepEqual(result.savedState.data.workHistoryInterview.answers, original.data.workHistoryInterview.answers);
  const session = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(session.flow, undefined, 'the Rule Book flow must be parked before job onboarding starts');
  const checkpoint = (session.parkedSessionJourneys || []).find(item => item.fields?.flow?.rb === 'QUOTE');
  assert.ok(checkpoint, 'the Rule Book flow must remain resumable');
  assert.deepEqual(checkpoint.fields.flow, flow);
});


test('Google account status is routed only after universal intent classification', async () => {
  const message = 'Please show my connected Google accounts';
  const result = await sendWhatsAppMessage({text:message,initialState:completedState(),aiResults:[{
    language:'en',tasks:[task('GOOGLE_ACCOUNT_STATUS',message,'check connected Google accounts')],
    active_journey_response:{is_answer:false,is_help_request:false,evidence:''},clarifying_question:null
  }]});
  assert.equal(result.response.status,200);
  assert.match(result.outbound.find(item=>item.url.includes('/sendMessage/'))?.body.message||'',/Google account linking is not configured yet/);
  assert.ok(result.aiCalls>=1,'Google status must pass through the universal classifier');
  assert.match(result.outbound.find(item=>item.url.includes('/sendMessage/'))?.body.message||'',/Google account linking is not configured|connected Google account/i);
});

test('Google connect natural language is not a phrase bypass when the universal gate says OTHER', async () => {
  const message='Connect my Google account';
  const result=await sendWhatsAppMessage({text:message,initialState:completedState(),aiResults:[{
    language:'en',tasks:[{...task('OTHER',message,'unclear request'),confidence:0.95}],
    active_journey_response:{is_answer:false,is_help_request:false,evidence:''},clarifying_question:null
  }]});
  assert.equal(result.response.status,200);
  assert.notEqual(result.result.handled,'google-connect');
  assert.ok(result.aiCalls>=1);
  assert.match(result.outbound.find(item=>item.url.includes('/sendMessage/'))?.body.message||'',/cannot identify the request reliably|clarify/i);
});

test('a validated Google connect request reaches OAuth handling after the universal gate', async () => {
  const message='Please link my work Google account';
  const result=await sendWhatsAppMessage({text:message,initialState:completedState(),aiResults:[{
    language:'en',tasks:[task('GOOGLE_ACCOUNT_CONNECT',message,'connect Google account')],
    active_journey_response:{is_answer:false,is_help_request:false,evidence:''},clarifying_question:null
  }]});
  assert.equal(result.response.status,200);
  assert.match(result.outbound.find(item=>item.url.includes('/sendMessage/'))?.body.message||'',/Google connection is not configured yet/);
  assert.ok(result.aiCalls>=1);
  assert.match(result.outbound.find(item=>item.url.includes('/sendMessage/'))?.body.message||'',/Google connection is not configured|secure Google sign-in link/i);
});

test('real WhatsApp webhook parks Gmail inbox results and selected message for a new job request', async () => {
  const initial=completedState();
  const inbox={email:'owner@example.com',messages:[{id:'gmail-message-77',threadId:'gmail-thread-77',subject:'Invoice'}]};
  const selected={id:'gmail-message-77',threadId:'gmail-thread-77',senderAddress:'accounts@example.com',subject:'Invoice',email:'owner@example.com'};
  const message='Find me a job as a drone specialist pilot';
  const result=await sendWhatsAppMessage({text:message,initialState:initial,initialSession:{gmailInboxResults:inbox,selectedGmailMessage:selected},aiResults:[{
    language:'en',tasks:[task('JOB_SEEKING',message,'drone specialist pilot jobs')],
    active_journey_response:{is_answer:false,is_help_request:false,evidence:''},clarifying_question:null
  }]});
  const savedSession=JSON.parse(result.sessionKvValues[`session:${sender}`]||'{}');
  assert.equal(savedSession.gmailInboxResults,undefined);
  assert.equal(savedSession.selectedGmailMessage,undefined);
  const checkpoint=(savedSession.parkedSessionJourneys||[]).find(item=>item.fields?.gmailInboxResults?.messages?.[0]?.id==='gmail-message-77');
  assert.ok(checkpoint,'Gmail inbox and selected-message state must be parked, not discarded');
  assert.deepEqual(checkpoint.fields.selectedGmailMessage,selected);
});

test('real WhatsApp webhook parks an active Google Drive management journey for a new request', async () => {
  const initial=completedState();
  const draft={step:'query',mode:'rename',accountEmail:'owner@example.com'};
  const results={email:'owner@example.com',files:[{id:'drive-file-9',name:'Budget.docx'}]};
  const message='Find me a job as a drone specialist pilot';
  const result=await sendWhatsAppMessage({text:message,initialState:initial,initialSession:{driveManagementDraft:draft,driveFileResults:results},aiResults:[{
    language:'en',tasks:[task('JOB_SEEKING',message,'drone specialist pilot jobs')],
    active_journey_response:{is_answer:false,is_help_request:false,evidence:''},clarifying_question:null
  }]});
  const savedSession=JSON.parse(result.sessionKvValues[`session:${sender}`]||'{}');
  assert.equal(savedSession.driveManagementDraft,undefined);
  assert.equal(savedSession.driveFileResults,undefined);
  const checkpoint=(savedSession.parkedSessionJourneys||[]).find(item=>item.fields?.driveManagementDraft?.step==='query');
  assert.ok(checkpoint,'Drive draft and result selection must remain resumable');
  assert.deepEqual(checkpoint.fields.driveFileResults,results);
});

test('real WhatsApp webhook parks an active heavyweight destination guide for a new request', async () => {
  const initial=completedState();
  const journey={destinationId:'NSFAS',destinationLabel:'NSFAS',stepIndex:2,answers:{studentNumber:'candidate-declared'}};
  const message='Find me a job as a drone specialist pilot';
  const result=await sendWhatsAppMessage({text:message,initialState:initial,initialSession:{heavyweightJourney:journey},aiResults:[{
    language:'en',tasks:[task('JOB_SEEKING',message,'drone specialist pilot jobs')],
    active_journey_response:{is_answer:false,is_help_request:false,evidence:''},clarifying_question:null
  }]});
  const savedSession=JSON.parse(result.sessionKvValues[`session:${sender}`]||'{}');
  assert.equal(savedSession.heavyweightJourney,undefined);
  const checkpoint=(savedSession.parkedSessionJourneys||[]).find(item=>item.fields?.heavyweightJourney?.destinationId==='NSFAS');
  assert.ok(checkpoint,'the destination guide must be preserved before employment routing');
  assert.deepEqual(checkpoint.fields.heavyweightJourney,journey);
});


test('real WhatsApp webhook pauses a Store Manager interview before an early Google status response', async () => {
  const original = originalState();
  const message = 'Check which Google account is connected';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    aiResults: [{
      language: 'en',
      tasks: [task('GOOGLE_ACCOUNT_STATUS', message, 'check connected Google account')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });

  assert.equal(result.response.status, 200);
  assert.equal(result.savedState.isPaused, true, 'Google status must pause employment state before its early return');
  assert.equal(result.savedState.step, original.step);
  assert.equal(result.savedState.data.workHistoryInterview.index, original.data.workHistoryInterview.index);
  assert.deepEqual(result.savedState.data.workHistoryInterview.answers, original.data.workHistoryInterview.answers);
  assert.equal(result.savedState.data.pausedForUniversalTask.intent, 'GOOGLE_ACCOUNT_STATUS');
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);

  const resumed = await sendWhatsAppMessage({
    text: 'resume job search',
    initialState: result.savedState,
    usersKv: result.usersKv,
    sessionsKv: result.sessionsKv,
    aiResults: [{
      ...noTask,
      tasks: [{ ...task('JOB_SEEKING', 'resume job search', 'resume the saved job-search interview'), entities: { operation: 'RESUME' } }]
    }]
  });
  assert.equal(resumed.response.status, 200);
  assert.equal(resumed.savedState.isPaused, false, 'explicit resume must reopen the saved employment interview');
  assert.equal(resumed.savedState.step, original.step);
  assert.equal(resumed.savedState.data.workHistoryInterview.index, original.data.workHistoryInterview.index);
  assert.deepEqual(resumed.savedState.data.workHistoryInterview.answers, original.data.workHistoryInterview.answers);
});


test('raw Google Workspace phrases cannot open Docs or Drive workflows without a validated workspace intent', async () => {
  const messages = [
    'create a Google Doc',
    'create document',
    'create calendar event',
    'check my calendar',
    'check my inbox',
    'send an email',
    'archive this email',
    'delete this email',
    'reply to this email',
    'create a file in my Google Drive',
    'edit a file in my Google Drive',
    'rename a file in my Google Drive',
    'show files in a folder in my Google Drive',
    'create a folder in my Google Drive',
    'share a file in my Google Drive',
    'move a file in my Google Drive',
    'trash a file in my Google Drive'
  ];
  for (const message of messages) {
    const result = await sendWhatsAppMessage({
      text: message,
      initialState: completedState(),
      initialSession: /archive|trash|delete|reply/i.test(message) ? { selectedGmailMessage: { id:'msg-raw', email:'owner@example.com', senderAddress:'accounts@example.com', threadId:'thread-raw', rfc822MessageId:'<raw@example.com>' } } : {},
      aiResults: [{
        language: 'en',
        tasks: [task('OTHER', message, 'unclassified request')],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: 'What would you like me to do?'
      }]
    });
    const saved = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
    for (const field of ['googleDocDraft', 'workspaceDraft', 'universalEmailDraft', 'gmailInboxResults', 'pendingUniversalExecution', 'driveWriteDraft', 'driveManagementDraft', 'driveBrowseDraft', 'driveFolderDraft']) {
      assert.equal(saved[field], undefined, `${message} must not open ${field}`);
    }
    if (/archive|trash|delete|reply/i.test(message)) {
      const savedSession = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
      assert.equal(savedSession.selectedGmailMessage?.id, 'msg-raw',
        `${message} is classified OTHER, so it must leave the selected Gmail message active and untouched`);
      assert.equal((savedSession.parkedSessionJourneys || []).some(item =>
        item.fields?.selectedGmailMessage?.id === 'msg-raw'), false,
        'an unclassified request must not interrupt or park the active Gmail journey');
    }
    const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
    assert.equal(replies.length, 1, `${message} should receive one safe response`);
    assert.doesNotMatch(replies[0].body.message || '', /Google (?:Docs|Drive) is not configured|What should the (?:Google Doc|file|folder) be called|Which Drive/i,
      `${message} must not reach a Google workflow entry point`);
  }
});


test('a validated Google Workspace operation reaches its deterministic handler', async () => {
  const message = 'Create a Google Doc';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    aiResults: [{
      language: 'en',
      tasks: [{
        ...task('GOOGLE_WORKSPACE_ACTION', message, 'create a Google Doc'),
        entities: { workspace_operation: 'DOCS_CREATE' }
      }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /Google Docs is not configured|What should the Google Doc be called/i,
    'validated structured intent should enter the Docs handler, not generic fallback');
});


test('real WhatsApp webhook does not restore a parked session journey from an OTHER classification', async () => {
  const original = completedState();
  const parked = { restaurantMenuStep: 'ITEMS', restaurantMenuDraft: { restaurantName: 'Busi Kitchen' } };
  const result = await sendWhatsAppMessage({
    text: 'continue', initialState: original,
    initialSession: { parkedSessionJourneys: [{ fields: parked, pausedAt: Date.now(), taskSummary: 'restaurant menu setup' }] },
    aiResults: [{
      language: 'en', tasks: [task('OTHER', 'continue', 'unclear')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: 'Which task would you like to continue?'
    }]
  });
  const saved = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(saved.restaurantMenuStep, undefined);
  assert.equal(saved.parkedSessionJourneys.length, 1);
  assert.equal(saved.parkedSessionJourneys[0].fields.restaurantMenuStep, 'ITEMS');
  assert.equal(result.outbound.filter(item => item.url.includes('/sendMessage/')).length, 1);
});

test('real WhatsApp webhook restores a parked session journey only from a validated JOURNEY_CONTROL RESUME', async () => {
  const original = completedState();
  const parked = { restaurantMenuStep: 'ITEMS', restaurantMenuDraft: { restaurantName: 'Busi Kitchen' } };
  const result = await sendWhatsAppMessage({
    text: 'continue', initialState: original,
    initialSession: { parkedSessionJourneys: [{ fields: parked, pausedAt: Date.now(), taskSummary: 'restaurant menu setup' }] },
    aiResults: [{
      language: 'en',
      tasks: [{ intent: 'JOURNEY_CONTROL', summary: 'resume saved task', evidence: 'continue', entities: { operation: 'RESUME' }, missing: [], confidence: 0.98 }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null
    }]
  });
  const saved = JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}');
  assert.equal(saved.restaurantMenuStep, 'ITEMS');
  assert.deepEqual(saved.restaurantMenuDraft, parked.restaurantMenuDraft);
  assert.equal(saved.parkedSessionJourneys?.length || 0, 0);
  assert.match(result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '', /previous task has been restored/i);
});
