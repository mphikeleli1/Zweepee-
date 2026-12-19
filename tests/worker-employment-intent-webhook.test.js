import test from 'node:test';
import assert from 'node:assert/strict';
import { handleWebhookRequest, getMetaUnsupportedMediaType, buildGoogleConnectionResultMessage } from '../src/worker.js';
import { UserPassportDO } from '../src/agents/personalAgent.js';
import { GoogleWorkspaceOAuth } from '../src/integrations/googleWorkspace.js';
import { ExecutionService } from '../src/execution/index.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { EmploymentJourneyEngine } from '../src/employment/journeyEngine.js';
import { buildOrchestrationTasks, normalizeInterpretation, interpretMessage } from '../src/intentLayer.js';
import { getWorkHistoryQuestions, getWorkHistoryInterviewQuestion } from '../src/employment/jobOnboarding.js';
import { createCoreV2Runtime } from '../src/core/runtime.js';
import { createPreclaimedWhatsAppInboundEventStore } from '../src/core/transport/preclaimedWhatsAppInboundEventStore.js';
import { createWhatsAppCoreInboundEventCallbacks } from '../src/whatsapp/coreInboundEventCallbacks.js';

function makeKv(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    async get(key) { return values.has(key) ? values.get(key) : null; },
    async put(key, value) { values.set(key, value); },
    async delete(key) { values.delete(key); }
  };
}

function makeMemoryConsentDb() {
  return {
    prepare() {
      return { bind() { return { async run() { return { meta: { changes: 1 } }; } }; } };
    }
  };
}

function makeSenderNamespace({ vaultReady = true, db = null, vaultCategories = null } = {}) {
  const instances = new Map();
  return {
    idFromName(name) { return name; },
    get(id) {
      if (!instances.has(id)) {
        const values = new Map();
        let tail = Promise.resolve();
        const state = { storage: {
          async get(key) { return values.get(key); },
          async put(key, value) { values.set(key, value); },
          async delete(key) { values.delete(key); },
          transaction(callback) {
          const next = tail.then(() => callback({
            get: async key => values.get(key),
            put: async (key, value) => values.set(key, value),
            delete: async key => values.delete(key)
          }));
          tail = next.catch(() => {});
          return next;
        }}};
        if (vaultReady) {
          values.set('vault_security', { pinSalt: '00', pinHash: 'test-fixture-hash', failedAttempts: 0, lockedUntil: 0 });
          values.set('vault_settings', { enabled: true, categories: vaultCategories || {
            life_events: true, preferences: true, purchases_and_orders: true, home_and_property: true,
            work_and_career: true, business: true, education_and_skills: true, travel: true,
            family_and_household: true, documents_and_expiries: true, services_and_accounts: true,
            goals_and_opportunities: true, economic_activity: true
          } });
        }
        instances.set(id, new UserPassportDO(state, { EXECUTION_DATA_ENCRYPTION_KEY: 'test-personal-vault-encryption-secret-123456789', DB: db || makeMemoryConsentDb() }));
      }
      const instance = instances.get(id);
      return { fetch: (input, init) => instance.fetch(input instanceof Request ? input : new Request(input, init)) };
    }
  };
}

async function senderLockRequest(stub, path, token) {
  const response = await stub.fetch(`https://user-passport-do/inbound-lock/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token })
  });
  let body = null;
  try { body = await response.json(); } catch (_) {}
  return { response, body };
}

function makeDb() {
  const inboundActions = new Map();
  const inboundEvents = new Map();
  const inboundRejections = new Map();
  const journeyStates = new Map();
  const memoryRows = new Map();
  return {
    inboundActions,
    inboundEvents,
    inboundRejections,
    journeyStates,
    memoryRows,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              const query = sql.trimStart();
              if (query.startsWith('INSERT INTO mrai_personal_memories')) {
                const [ownerKey, memoryId, payloadCiphertext, createdAt, updatedAt] = args;
                memoryRows.set(ownerKey + ':' + memoryId, { owner_key: ownerKey, memory_id: memoryId, payload_ciphertext: payloadCiphertext, created_at: createdAt, updated_at: updatedAt });
                return { success: true, meta: { changes: 1 } };
              }
              if (query.startsWith('INSERT INTO mrai_journey_state')) {
                const [phone, state_json, updated_at] = args;
                journeyStates.set(phone, { state_json, updated_at });
                return { success: true, meta: { changes: 1 } };
              }
              if (query.startsWith('UPDATE mrai_journey_state SET state_json')) {
                const [state_json, updated_at, phone, expectedUpdatedAt, expectedState] = args;
                const current = journeyStates.get(phone);
                if (!current || current.updated_at !== expectedUpdatedAt || current.state_json !== expectedState) {
                  return { success: true, meta: { changes: 0 } };
                }
                journeyStates.set(phone, { state_json, updated_at });
                return { success: true, meta: { changes: 1 } };
              }
              if (query.startsWith('INSERT OR IGNORE INTO whatsapp_inbound_events')) {
                const [provider, messageId, receivedAt, token, updatedAt, payloadJson, actorId] = args;
                const key = provider + ':' + messageId;
                if (inboundEvents.has(key)) return { success: true, meta: { changes: 0 } };
                inboundEvents.set(key, { provider, message_id: messageId, received_at: receivedAt,
                  status: 'PROCESSING', processing_token: token, updated_at: updatedAt,
                  payload_json: payloadJson, actor_id: actorId, processing_phase: 'SAFE_PREPARATION' });
                return { success: true, meta: { changes: 1 } };
              }
              if (query.startsWith('UPDATE whatsapp_inbound_events') && query.includes('SET core_message_hash =')) {
                const [messageHash, coreUpdatedAt, provider, messageId, actorId, token, expectedHash] = args;
                const row = inboundEvents.get(provider + ':' + messageId);
                if (!row || row.actor_id !== actorId || row.status !== 'PROCESSING' ||
                    row.processing_token !== token ||
                    (row.core_message_hash != null && row.core_message_hash !== expectedHash)) {
                  return { success: true, meta: { changes: 0 } };
                }
                row.core_message_hash = messageHash;
                row.core_updated_at = coreUpdatedAt;
                return { success: true, meta: { changes: 1 } };
              }
              if (query.startsWith("UPDATE whatsapp_inbound_events SET status='COMPLETED'")) {
                const [completedAt, updatedAt, provider, messageId, token, actionProvider, actionMessageId] = args;
                const row = inboundEvents.get(provider + ':' + messageId);
                const unresolved = [...inboundActions.values()].some(action =>
                  action.provider === actionProvider && action.messageId === actionMessageId &&
                  ['PROCESSING', 'UNCERTAIN'].includes(action.status)
                );
                if (!row || row.status !== 'PROCESSING' || row.processing_token !== token || unresolved) {
                  return { success: true, meta: { changes: 0 } };
                }
                Object.assign(row, { status: 'COMPLETED', processing_token: null, completed_at: completedAt, updated_at: updatedAt });
                return { success: true, meta: { changes: 1 } };
              }
              if (query.startsWith('UPDATE whatsapp_inbound_events') && query.includes("SET status = 'COMPLETED'")) {
                const [resultCiphertext, completedAt, updatedAt, coreUpdatedAt, provider, messageId,
                  actorId, messageHash, token, actionProvider, actionMessageId] = args;
                const row = inboundEvents.get(provider + ':' + messageId);
                const unresolved = [...inboundActions.values()].some(action =>
                  action.provider === actionProvider && action.messageId === actionMessageId &&
                  ['PROCESSING', 'UNCERTAIN'].includes(action.status)
                );
                if (!row || row.actor_id !== actorId || row.core_message_hash !== messageHash ||
                    row.status !== 'PROCESSING' || row.processing_token !== token || unresolved) {
                  return { success: true, meta: { changes: 0 } };
                }
                Object.assign(row, { status: 'COMPLETED', core_result_json: resultCiphertext,
                  core_prepared_result_json: null, processing_token: null, completed_at: completedAt,
                  updated_at: updatedAt, core_updated_at: coreUpdatedAt });
                return { success: true, meta: { changes: 1 } };
              }
              if (query.startsWith('UPDATE whatsapp_inbound_events') && query.includes('SET processing_phase=CASE')) {
                const [phase, timestamp, provider, messageId, token] = args;
                const row = inboundEvents.get(provider + ':' + messageId);
                if (!row || row.status !== 'PROCESSING' || row.processing_token !== token) {
                  return { success: true, meta: { changes: 0 } };
                }
                if (row.processing_phase !== 'SIDE_EFFECT') row.processing_phase = phase;
                row.updated_at = timestamp;
                return { success: true, meta: { changes: 1 } };
              }
              if (query.startsWith('UPDATE whatsapp_inbound_events') && query.includes('SET processing_phase = CASE')) {
                const [phase, phaseAgain, phaseValue, sideEffectPhase, sideEffectAt, timestamp,
                  coreUpdatedAt, provider, messageId, actorId, messageHash, token] = args;
                const row = inboundEvents.get(provider + ':' + messageId);
                if (!row || row.actor_id !== actorId || row.core_message_hash !== messageHash ||
                    row.status !== 'PROCESSING' || row.processing_token !== token) {
                  return { success: true, meta: { changes: 0 } };
                }
                if (row.processing_phase !== 'SIDE_EFFECT') row.processing_phase = phaseValue;
                if (sideEffectPhase === 'SIDE_EFFECT' && row.side_effect_started_at == null) {
                  row.side_effect_started_at = sideEffectAt;
                }
                row.updated_at = timestamp;
                row.core_updated_at = coreUpdatedAt;
                return { success: true, meta: { changes: 1 } };
              }
              if (query.startsWith('INSERT OR IGNORE INTO whatsapp_inbound_rejections')) {
                const [provider, fingerprint, reason, eventType, createdAt] = args;
                const key = provider + ':' + fingerprint;
                if (inboundRejections.has(key)) return { success: true, meta: { changes: 0 } };
                inboundRejections.set(key, { provider, fingerprint, reason, eventType, createdAt });
                return { success: true, meta: { changes: 1 } };
              }
              if (query.startsWith('INSERT OR IGNORE INTO whatsapp_inbound_actions')) {
                const [provider, messageId, actionKey, actionType, requestHash, token, createdAt, updatedAt,
                  eventProvider, eventId, eventClaimToken] = args;
                const key = [provider, messageId, actionKey].join(':');
                const parent = inboundEvents.get(eventProvider + ':' + eventId);
                if (!parent || parent.status !== 'PROCESSING' ||
                    parent.processing_token !== eventClaimToken || inboundActions.has(key)) {
                  return { success: true, meta: { changes: 0 } };
                }
                inboundActions.set(key, { provider, messageId, actionKey, actionType, requestHash, status: 'PROCESSING', processing_token: token, created_at: createdAt, updated_at: updatedAt });
                return { success: true, meta: { changes: 1 } };
              }
              if (query.includes("UPDATE whatsapp_inbound_actions SET status='COMPLETED'")) {
                const [providerReference, completedAt, updatedAt, provider, messageId, actionKey, token] = args;
                const key = [provider, messageId, actionKey].join(':');
                const row = inboundActions.get(key);
                if (row?.status === 'PROCESSING' && row.processing_token === token) {
                  Object.assign(row, { status: 'COMPLETED', processing_token: null, provider_reference: providerReference, completed_at: completedAt, updated_at: updatedAt });
                  return { success: true, meta: { changes: 1 } };
                }
                return { success: true, meta: { changes: 0 } };
              }
              if (query.includes("UPDATE whatsapp_inbound_actions SET status='UNCERTAIN'")) {
                const [errorCode, updatedAt, provider, messageId, actionKey, token] = args;
                const key = [provider, messageId, actionKey].join(':');
                const row = inboundActions.get(key);
                if (row?.status === 'PROCESSING' && row.processing_token === token) {
                  Object.assign(row, { status: 'UNCERTAIN', processing_token: null, error_code: errorCode, updated_at: updatedAt });
                  return { success: true, meta: { changes: 1 } };
                }
                return { success: true, meta: { changes: 0 } };
              }
              return { success: true, meta: { changes: 0 } };
            },
            async first() {
              const query = sql.trimStart();
              if (query.startsWith('SELECT revoked_at FROM mrai_memory_consents')) {
                return { revoked_at: null };
              }
              if (query.includes('FROM mrai_journey_state')) {
                return journeyStates.get(args[0]) || null;
              }
              if (query.includes('FROM whatsapp_inbound_events') &&
                  query.includes('SELECT actor_id, core_message_hash, status, processing_token')) {
                const row = inboundEvents.get(args[0] + ':' + args[1]);
                return row ? {
                  actor_id: row.actor_id,
                  core_message_hash: row.core_message_hash ?? null,
                  status: row.status,
                  processing_token: row.processing_token
                } : null;
              }
              if (query.includes('FROM whatsapp_inbound_events') && query.includes('SELECT status, processing_token')) {
                const row = inboundEvents.get(args[0] + ':' + args[1]);
                return row ? { status: row.status, processing_token: row.processing_token } : null;
              }
              if (query.includes('FROM whatsapp_inbound_actions') && query.includes('COUNT(*) AS total')) {
                const [provider, messageId] = args;
                return { total: [...inboundActions.values()].filter(row =>
                  row.provider === provider && row.messageId === messageId &&
                  ['PROCESSING', 'UNCERTAIN'].includes(row.status)
                ).length };
              }
              if (query.includes('FROM whatsapp_inbound_actions') && query.includes('COUNT(*)')) {
                const [provider, messageId] = args;
                return { count: [...inboundActions.values()].filter(row => row.provider === provider && row.messageId === messageId).length };
              }
              if (query.includes('FROM whatsapp_inbound_actions')) {
                const [provider, messageId, actionKey] = args;
                const row = inboundActions.get([provider, messageId, actionKey].join(':'));
                return row ? { action_type: row.actionType, request_hash: row.requestHash, status: row.status, provider_reference: row.provider_reference, error_code: row.error_code, updated_at: row.updated_at } : null;
              }
              return null;
            },
            async all() { return { results: [] }; }
          };
        }
      };
    },
    async batch(statements) {
      return statements.map(() => ({ success: true, meta: { changes: 1 } }));
    }
  };
}
const sender = '27820000000';
const stateKey = `job_onboard:${sender}`;
const originalState = () => {
  const state = {
    step: 'WORK_HISTORY_INTERVIEW',
    seekerType: 'GENERAL',
    isPaused: false,
    data: {
      targetRole: 'Store Manager',
      workHistoryInterview: {
        index: 20,
        answers: {
          employerAndTitle: 'Bexzone FMCG wholesaler — Store Manager',
          dates: '2019–2022',
          teamAndLeadership: 'Led 9 employees'
        }
      }
    }
  };
  state.data.workHistoryInterview.questions = getWorkHistoryQuestions(state);
  if (state.data.workHistoryInterview.index >= state.data.workHistoryInterview.questions.length) {
    throw new Error('Store Manager interview fixture index is outside the generated question bank');
  }
  return state;
};

function coreEnvelope(message, intent, entities = {}, disposition = 'NONE') {
  const sourceSpan = (value) => {
    const start = message.indexOf(value);
    assert.notEqual(start, -1, 'Core test entity must be an exact source span');
    return { start, end: start + value.length, text: value };
  };
  return {
    schemaVersion: '2.0',
    interpretationId: 'worker-core-test',
    language: 'en',
    tasks: [{
      taskId: 'worker-task-1',
      intent,
      evidence: [sourceSpan(message)],
      entities: Object.entries(entities).map(([type, value]) => ({
        type, value, evidence: sourceSpan(value)
      })),
      missing: [],
      confidence: 0.99
    }],
    journey: { disposition }
  };
}

function task(intent, evidence, summary) {
  return { intent, summary, evidence, entities: {}, missing: [], confidence: 0.96 };
}

async function sendWhatsAppMessage({ text, initialState, initialSession = {}, additionalUserKv = {}, aiResults = [], usersKv: existingUsersKv = null, sessionsKv: existingSessionsKv = null, senderNamespace = null, beforeAI = null, messageId = null, googleEnabled = false, captureClassifierContext = false, omitMessageId = false, db: existingDb = null, browserBinding = null, useCoreInterpreter = false, classifierResult = null, coordinateCoreInboundForTest = null, coreV2ExecutionActors = undefined }) {
  const usersKv = existingUsersKv || makeKv({ [stateKey]: JSON.stringify(initialState), ...additionalUserKv });
  const sessionsKv = existingSessionsKv || makeKv({ [`session:${sender}`]: JSON.stringify({ waId: sender, step: 'STATE_IDLE', cart: [], ...initialSession }) });
  const outbound = [];
  let aiCalls = 0;
  const aiInputs = [];
  const classifierContexts = [];
  const classifierResults = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : {};
    outbound.push({ url: String(url), body });
    return Response.json({ idMessage: 'mock-outbound-message' });
  };
  const env = {
    DB: existingDb || makeDb(),
    USER_PASSPORT_DO: senderNamespace || makeSenderNamespace(),
    USERS_KV: usersKv,
    SESSIONS_KV: sessionsKv,
    CATALOG_CACHE_KV: makeKv(),
    GREEN_API_WEBHOOK_TOKEN: 'test-webhook-token-long-enough-123456',
    GREEN_API_INSTANCE_ID: 'test-instance',
    GREEN_API_TOKEN: 'test-api-token',
    GREEN_API_URL: 'https://green-api.example',
    ...(coreV2ExecutionActors !== undefined ? { CORE_V2_EXECUTION_ACTORS: coreV2ExecutionActors } : {}),
    EXECUTION_DATA_ENCRYPTION_KEY: 'test-execution-data-encryption-key-123456789',
    ...(browserBinding ? { BROWSER: browserBinding } : {}),
    ...(googleEnabled ? {
      GOOGLE_CLIENT_ID: 'test-client-id',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
      GOOGLE_OAUTH_REDIRECT_URI: 'https://worker.example/google/callback',
      GOOGLE_TOKEN_ENCRYPTION_KEY: 'test-google-token-encryption-key',
      EXECUTION_DATA_ENCRYPTION_KEY: 'test-execution-data-encryption-key'
    } : {}),
    AI: {
      run: async (_model, input) => {
        if (beforeAI) await beforeAI();
        aiInputs.push(input);
        const result = aiResults[Math.min(aiCalls, aiResults.length - 1)];
        aiCalls += 1;
        return { response: JSON.stringify(result || { language: 'en', tasks: [], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: 'Please clarify.' }) };
      }
    }
  };
  const payload = {
    typeWebhook: 'incomingMessageReceived',
    ...(omitMessageId ? {} : { idMessage: messageId || `integration-test-${Date.now()}-${Math.random()}` }),
    senderData: { chatId: `${sender}@c.us` },
    messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: text } }
  };
  const pending = [];
  const ctx = { waitUntil(promise) { pending.push(promise); } };

  try {
    const request = new Request('https://worker.example/api/v25/webhook/greenapi', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-webhook-token-long-enough-123456'
      },
      body: JSON.stringify(payload)
    });
    // This suite exercises the mature legacy WhatsApp handlers with their original
    // deterministic contract. Core's production gate is covered by its own bridge
    // tests; inject the legacy interpreter here so these handler tests stay focused.
    const deps = useCoreInterpreter ? {} : {
      interpretMessage: async (...args) => {
        if (captureClassifierContext) classifierContexts.push(args[2]);
        const result = classifierResult || await interpretMessage(...args);
        if (captureClassifierContext) classifierResults.push(result);
        return result;
      }
    };
    if (typeof coordinateCoreInboundForTest === 'function') {
      deps.coordinateCoreInboundForTest = coordinateCoreInboundForTest;
    }
    const response = await handleWebhookRequest(request, env, ctx, deps);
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
      classifierContexts,
      classifierResults,
      usersKv,
      sessionsKv,
      db: env.DB
    };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('new WhatsApp users must set and confirm a vault PIN before any AI or service journey starts', async () => {
  const senderNamespace = makeSenderNamespace({ vaultReady: false });
  const first = await sendWhatsAppMessage({ text: 'Hello', initialState: {}, senderNamespace });
  assert.equal(first.aiCalls, 0);
  assert.equal(first.response.status, 200);
  assert.equal(first.result.success, true);
  assert.equal(first.result.processed, 1);
  assert.match(String(first.outbound.at(-1)?.body?.message || ''), /I AGREE or NOT NOW/i);

  const consent = await sendWhatsAppMessage({ text: 'I AGREE', initialState: {}, senderNamespace });
  assert.equal(consent.aiCalls, 0);
  assert.match(String(consent.outbound.at(-1)?.body?.message || ''), /choose a private 6-digit PIN/i);

  const created = await sendWhatsAppMessage({ text: '482719', initialState: {}, senderNamespace });
  assert.equal(created.aiCalls, 0);
  assert.equal(created.result.processed, 1);
  assert.match(String(created.outbound.at(-1)?.body?.message || ''), /confirm/i);

  const confirmed = await sendWhatsAppMessage({ text: '482719', initialState: {}, senderNamespace });
  assert.equal(confirmed.aiCalls, 0);
  assert.equal(confirmed.result.processed, 1);
  assert.match(String(confirmed.outbound.at(-1)?.body?.message || ''), /private vault is ready/i);

  const next = await sendWhatsAppMessage({ text: 'Find me a job', initialState: {}, senderNamespace });
  assert.ok(next.aiCalls > 0, 'ordinary requests resume after PIN setup');
});
test('a paused vault category is not saved even when the person shares a clear fact', async () => {
  const db = makeDb();
  const senderNamespace = makeSenderNamespace({ vaultReady: true, db, vaultCategories: { home_and_property: false } });
  const message = 'I moved into a new apartment';
  const span = value => {
    const start = message.indexOf(value);
    assert.notEqual(start, -1);
    return { start, end: start + value.length, text: value };
  };
  const result = await sendWhatsAppMessage({
    text: message, initialState: {}, senderNamespace, db, useCoreInterpreter: true,
    aiResults: [{
      schemaVersion: '2.0', interpretationId: 'worker-paused-memory', language: 'en',
      tasks: [{
        taskId: 'paused-memory-1', intent: 'PERSONAL_MEMORY', evidence: [span(message)],
        entities: [
          { type: 'subject', value: 'I', evidence: span('I') },
          { type: 'category', value: 'HOME', evidence: span('apartment') }
        ],
        missing: [], confidence: 0.96
      }],
      journey: { disposition: 'NONE' }
    }]
  });
  assert.equal(result.response.status, 200);
  assert.equal(db.memoryRows.size, 0);
  assert.match(String(result.outbound.at(-1)?.body?.message || ''), /switched off in your private vault/i);
});

test('a clear personal life event is saved to the encrypted user-owned memory vault', async () => {
  const db = makeDb();
  const senderNamespace = makeSenderNamespace({ vaultReady: true, db });
  const message = 'I moved into a new apartment';
  const span = value => {
    const start = message.indexOf(value);
    assert.notEqual(start, -1);
    return { start, end: start + value.length, text: value };
  };
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: {},
    senderNamespace,
    db,
    useCoreInterpreter: true,
    aiResults: [{
      schemaVersion: '2.0',
      interpretationId: 'worker-personal-memory',
      language: 'en',
      tasks: [{
        taskId: 'personal-memory-1',
        intent: 'PERSONAL_MEMORY',
        evidence: [span(message)],
        entities: [
          { type: 'subject', value: 'I', evidence: span('I') },
          { type: 'category', value: 'HOME', evidence: span('apartment') }
        ],
        missing: [],
        confidence: 0.96
      }],
      journey: { disposition: 'NONE' }
    }]
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.result.success, true);
  assert.equal(db.memoryRows.size, 1, JSON.stringify({ aiCalls: result.aiCalls, response: result.result, outbound: result.outbound }));
  const memory = [...db.memoryRows.values()][0];
  assert.match(memory.payload_ciphertext, /^mem:v1:/);
  assert.equal(memory.payload_ciphertext.includes('new apartment'), false);
  assert.match(result.outbound.at(-1)?.body?.message || '', /remember that/i);
});

test('a user-declared rent payment is saved as structured economic evidence, not provider-verified proof', async () => {
  const db = makeDb();
  const senderNamespace = makeSenderNamespace({ vaultReady: true, db });
  const message = 'I paid R6,500 rent';
  const span = value => {
    const start = message.indexOf(value);
    assert.notEqual(start, -1);
    return { start, end: start + value.length, text: value };
  };
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: {},
    senderNamespace,
    db,
    useCoreInterpreter: true,
    aiResults: [{
      schemaVersion: '2.0',
      interpretationId: 'worker-economic-memory',
      language: 'en',
      tasks: [{
        taskId: 'economic-memory-1',
        intent: 'PERSONAL_MEMORY',
        evidence: [span(message)],
        entities: [
          { type: 'subject', value: 'I', evidence: span('I') },
          { type: 'category', value: 'ECONOMIC_ACTIVITY', evidence: span('rent') },
          { type: 'event_type', value: 'rent', evidence: span('rent') },
          { type: 'amount', value: 'R6,500', evidence: span('R6,500') }
        ],
        missing: [],
        confidence: 0.97
      }],
      journey: { disposition: 'NONE' }
    }]
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.result.success, true);
  assert.equal(db.memoryRows.size, 1, JSON.stringify({ aiCalls: result.aiCalls, response: result.result, outbound: result.outbound }));
  assert.match(String(result.outbound.at(-1)?.body?.message || ''), /not been independently verified/i);
  const memory = [...db.memoryRows.values()][0];
  assert.match(memory.payload_ciphertext, /^mem:v1:/);
  assert.equal(memory.payload_ciphertext.includes('6500'), false);
});

test('Google connection confirmation reports every selected service and any missing grants', () => {
  const allGranted = buildGoogleConnectionResultMessage({
    email: 'owner@example.com',
    requestedCapabilities: ['gmail', 'calendar', 'drive'],
    grantedCapabilities: ['gmail', 'calendar', 'drive']
  });
  assert.match(allGranted, /Gmail, Google Calendar, Google Drive and Docs connected/);
  assert.match(allGranted, /Only these services were requested/);

  const partialGrant = buildGoogleConnectionResultMessage({
    email: 'owner@example.com',
    requestedCapabilities: ['gmail', 'calendar'],
    grantedCapabilities: ['gmail']
  });
  assert.match(partialGrant, /Google granted: Gmail/);
  assert.match(partialGrant, /Not granted: Google Calendar/);
  assert.doesNotMatch(partialGrant, /Google Calendar connected/);

  const identityOnly = buildGoogleConnectionResultMessage({
    email: 'owner@example.com',
    requestedCapabilities: [],
    grantedCapabilities: []
  });
  assert.match(identityOnly, /No Google service permissions were requested/);
});

test('Meta WhatsApp media types are surfaced for Core and unsupported modalities fail closed', () => {
  for (const type of ['audio', 'document', 'image', 'video', 'sticker']) {
    assert.equal(getMetaUnsupportedMediaType({ type, [type]: { id: 'media-1' } }), type);
  }
  for (const type of ['text', 'interactive', 'location', 'button']) {
    assert.equal(getMetaUnsupportedMediaType({ type }), null);
  }
  assert.equal(getMetaUnsupportedMediaType(null), null);
  assert.equal(getMetaUnsupportedMediaType({ type: 'x'.repeat(50) }), 'unknown');
});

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

test('inbound WhatsApp messages without provider IDs are quarantined once and acknowledged without blocking the queue', async () => {
  const original = completedState();
  const db = makeDb();
  const first = await sendWhatsAppMessage({
    text: 'Get me KFC',
    initialState: original,
    aiResults: [noTask],
    omitMessageId: true,
    db
  });

  assert.equal(first.response.status, 200);
  assert.equal(first.result.rejected, 1);
  assert.equal(first.aiCalls, 0, 'malformed inbound messages must never reach the classifier');
  assert.deepEqual(first.savedState, original, 'malformed inbound messages must not mutate employment state');
  assert.equal(first.outbound.filter(item => item.url.includes('/sendMessage/')).length, 0);
  assert.equal(db.inboundRejections.size, 1);
  const [record] = db.inboundRejections.values();
  assert.equal(record.provider, 'GREEN_API');
  assert.equal(record.reason, 'MISSING_PROVIDER_MESSAGE_ID');
  assert.equal(record.eventType, 'incomingMessageReceived');
  assert.equal(record.fingerprint.length, 64);
  assert.equal(JSON.stringify(record).includes('Get me KFC'), false, 'quarantine must not persist message content');

  const retry = await sendWhatsAppMessage({
    text: 'Get me KFC',
    initialState: original,
    aiResults: [noTask],
    omitMessageId: true,
    db
  });
  assert.equal(retry.response.status, 200);
  assert.equal(retry.result.rejected, 1);
  assert.equal(db.inboundRejections.size, 1, 'provider retries must hit the same unique quarantine fingerprint');
  assert.equal(retry.aiCalls, 0);
});

test('inbound quarantine failure returns retryable 503 and never processes the message', async () => {
  const original = completedState();
  const unavailableDb = {
    prepare() {
      throw new Error('SIMULATED_D1_OUTAGE');
    }
  };
  const result = await sendWhatsAppMessage({
    text: 'Get me KFC',
    initialState: original,
    aiResults: [noTask],
    omitMessageId: true,
    db: unavailableDb
  });

  assert.equal(result.response.status, 503);
  assert.equal(result.result.error, 'INBOUND_QUARANTINE_UNAVAILABLE');
  assert.equal(result.aiCalls, 0, 'a malformed event must not reach the classifier if quarantine persistence fails');
  assert.deepEqual(result.savedState, original, 'a malformed event must not mutate state when D1 is unavailable');
  assert.equal(result.outbound.filter(item => item.url.includes('/sendMessage/')).length, 0);
});

test('signed Meta messages without provider IDs are quarantined and acknowledged idempotently', async () => {
  const db = makeDb();
  const secret = 'meta-test-secret-for-inbound-quarantine';
  const sender = '27820000000';
  const rawBody = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ value: { messages: [{
      from: sender,
      type: 'text',
      text: { body: 'Get me KFC' }
    }] } }] }]
  });
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signatureBytes = new Uint8Array(await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(rawBody)
  ));
  const signature = 'sha256=' + Array.from(signatureBytes, byte => byte.toString(16).padStart(2, '0')).join('');
  let aiCalls = 0;
  const env = {
    DB: db,
    USER_PASSPORT_DO: makeSenderNamespace(),
    USERS_KV: makeKv(),
    SESSIONS_KV: makeKv(),
    CATALOG_CACHE_KV: makeKv(),
    META_APP_SECRET: secret,
    AI: { async run() { aiCalls++; throw new Error('Classifier must not run for quarantined Meta messages'); } }
  };
  const request = () => new Request('https://worker.example/api/v25/webhook/whatsapp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signature },
    body: rawBody
  });

  const first = await handleWebhookRequest(request(), env, { waitUntil() {} });
  assert.equal(first.status, 200);
  assert.equal((await first.json()).rejected, 1);
  assert.equal(aiCalls, 0);
  assert.equal(db.inboundRejections.size, 1);
  assert.equal([...db.inboundRejections.values()][0].provider, 'META_WEBHOOK');

  const duplicate = await handleWebhookRequest(request(), env, { waitUntil() {} });
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).rejected, 1);
  assert.equal(db.inboundRejections.size, 1, 'Meta redelivery must reuse the durable quarantine fingerprint');
  assert.equal(aiCalls, 0);
});

test('blank and overlong Green-API provider IDs are quarantined instead of entering deduplication retry loops', async () => {
  const original = completedState();
  const db = makeDb();
  for (const messageId of ['   ', 'x'.repeat(257)]) {
    const result = await sendWhatsAppMessage({
      text: 'Get me KFC',
      initialState: original,
      aiResults: [noTask],
      messageId,
      db
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.result.rejected, 1);
    assert.equal(result.aiCalls, 0);
    assert.deepEqual(result.savedState, original);
  }
  assert.equal(db.inboundRejections.size, 2);
  assert.deepEqual([...db.inboundRejections.values()].map(x => x.reason), [
    'MISSING_PROVIDER_MESSAGE_ID', 'INVALID_PROVIDER_MESSAGE_ID'
  ]);
});

test('Meta messages without sender identities are quarantined before session handling', async () => {
  const db = makeDb();
  const secret = 'meta-test-secret-for-inbound-quarantine';
  const rawBody = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ value: { messages: [
      { id: 'meta-no-sender-1', type: 'text', text: { body: 'Get me KFC' } },
      { id: 'meta-invalid-sender-2', from: 'x'.repeat(129), type: 'text', text: { body: 'Get me KFC' } }
    ] } }] }]
  });
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signatureBytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
  const signature = 'sha256=' + Array.from(signatureBytes, byte => byte.toString(16).padStart(2, '0')).join('');
  let aiCalls = 0;
  const env = {
    DB: db,
    USER_PASSPORT_DO: makeSenderNamespace(),
    USERS_KV: makeKv(),
    SESSIONS_KV: makeKv(),
    CATALOG_CACHE_KV: makeKv(),
    META_APP_SECRET: secret,
    AI: { async run() { aiCalls++; throw new Error('AI must not run for a Meta event without sender identity'); } }
  };
  const request = () => new Request('https://worker.example/api/v25/webhook/whatsapp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signature },
    body: rawBody
  });
  const first = await handleWebhookRequest(request(), env, { waitUntil() {} });
  assert.equal(first.status, 200);
  assert.equal((await first.json()).rejected, 2);
  assert.equal(aiCalls, 0);
  assert.deepEqual([...db.inboundRejections.values()].map(x => x.reason), ['MISSING_SENDER_ID', 'INVALID_SENDER_ID']);
  const retry = await handleWebhookRequest(request(), env, { waitUntil() {} });
  assert.equal(retry.status, 200);
  assert.equal(db.inboundRejections.size, 2);
  assert.equal(aiCalls, 0);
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

test('a new job request refreshes the role on an already completed candidate profile', async () => {
  const originalUpsert = EmploymentJourneyEngine.prototype.upsertCandidate;
  const originalFind = EmploymentJourneyEngine.prototype.findMatchingVacancies;
  let upsertedProfile = null;
  let searchedProfile = null;
  EmploymentJourneyEngine.prototype.upsertCandidate = async function ({ profile }) {
    upsertedProfile = structuredClone(profile);
    return { success: true, authorised: false, candidateId: 'candidate-test' };
  };
  EmploymentJourneyEngine.prototype.findMatchingVacancies = async function (profile) {
    searchedProfile = structuredClone(profile);
    return { success: true, vacancies: [] };
  };
  try {
    const message = 'Find me a job as a drone specialist pilot';
    const jobTask = {
      ...task('JOB_SEEKING', message, 'find drone specialist pilot jobs'),
      entities: { target_role: 'drone specialist pilot' }
    };
    const result = await sendWhatsAppMessage({
      text: message,
      initialState: completedState(),
      aiResults: [
        { language: 'en', tasks: [jobTask], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null },
        { language: 'en', tasks: [jobTask], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null }
      ]
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.savedState.data.targetRole, 'drone specialist pilot');
    assert.equal(upsertedProfile.targetRole, 'drone specialist pilot');
    assert.equal(searchedProfile.targetRole, 'drone specialist pilot');
  } finally {
    EmploymentJourneyEngine.prototype.upsertCandidate = originalUpsert;
    EmploymentJourneyEngine.prototype.findMatchingVacancies = originalFind;
  }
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
    initialSession: { jobOnboardingActive: true },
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

test('a CV regeneration request interrupts and preserves an active work-history interview', async () => {
  const message = 'Regenerate my CV';
  const original = originalState();
  original.data.workHistoryInterview.questions = getWorkHistoryQuestions(original);
  const expectedInterview = structuredClone(original.data.workHistoryInterview);
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    initialSession: { jobOnboardingActive: true },
    additionalUserKv: {
      [`users:${sender}`]: JSON.stringify({
        name: 'Test User',
        address: 'Sandton, Johannesburg',
        jobProfile: {
          targetRole: 'Store Manager',
          experienceAndSkills: 'Store management, stock control and sales monitoring'
        }
      })
    },
    aiResults: [{
      language: 'en',
      tasks: [{
        ...task('CV_REQUEST', message, 'regenerate the candidate CV'),
        entities: { operation: 'REGENERATE_DRAFT', section: 'WHOLE_CV' }
      }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });

  assert.equal(result.response.status, 200);
  assert.equal(result.savedState.step, 'COMPLETED', 'the interview is checkpointed out of the active step while CV work runs');
  assert.ok(result.savedState.data.workHistoryInterviewPausedAt, 'the pause timestamp must be recorded');
  assert.equal(JSON.parse(result.sessionKvValues[`session:${sender}`] || '{}').jobOnboardingActive, false,
    'the stale WhatsApp interview flag must be cleared');
  assert.deepEqual(
    result.savedState.data.workHistoryInterview,
    expectedInterview,
    'CV regeneration must preserve the exact interview question bank, index and saved answers'
  );
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.match(replies[0].body.message, /CV|curriculum vitae/i);
  assert.doesNotMatch(replies[0].body.message, /work experience \(57\//i);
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

test('a legitimate work-history answer receives the exact active interview question in classifier context', async () => {
  const original = originalState();
  original.data.workHistoryInterview.questions = getWorkHistoryQuestions(original);
  original.data.workHistoryInterview.index = 0;
  const currentQuestion = getWorkHistoryInterviewQuestion(original);
  const currentItem = original.data.workHistoryInterview.questions[0];
  const answer = 'I personally monitored daily sales and stock performance.';
  const result = await sendWhatsAppMessage({
    text: answer,
    initialState: original,
    aiResults: [
      {
        language: 'en', tasks: [],
        active_journey_response: { is_answer: true, is_help_request: false, evidence: answer },
        clarifying_question: null
      },
      {
        language: 'en', tasks: [],
        active_journey_response: { is_answer: true, is_help_request: false, evidence: answer },
        clarifying_question: null
      },
      { verdict: 'ANSWER', tasks: [] }
    ]
  });

  assert.equal(result.response.status, 200);
  const escapedQuestion = JSON.stringify(currentQuestion).slice(1, -1);
  assert.ok(result.aiInputs.some(input => JSON.stringify(input).includes(escapedQuestion)),
    'the classifier must receive the exact question currently shown to the candidate');
  assert.equal(result.savedState.data.workHistoryInterview.index, original.data.workHistoryInterview.index + 1,
    'a legitimate answer should advance the interview exactly once');
  assert.equal(result.savedState.data.workHistoryInterview.answers[currentItem.field], answer);
});

test('real WhatsApp webhook parks a Store Manager interview for a new drone-job request and resumes the same question', async () => {
  const original = originalState();
  const message = 'Find me a job as a drone specialist pilot';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    captureClassifierContext: true,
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
  const expectedClassifierQuestion = getWorkHistoryInterviewQuestion(original);
  const capturedContext = result.classifierContexts[0];
  assert.ok(capturedContext, 'the Worker must call the injected classifier');
  const capturedEmploymentJourney = capturedContext.activeJourneys?.find(journey => journey.type === 'employment');
  assert.equal(
    capturedEmploymentJourney?.currentQuestion,
    expectedClassifierQuestion,
    `Worker → interpretMessage context mismatch. Captured context: ${JSON.stringify(capturedContext, null, 2)}`
  );
  if (capturedContext.activeJourney?.type === 'employment') {
    assert.equal(capturedContext.activeJourney.currentQuestion, expectedClassifierQuestion,
      `singular activeJourney mismatch. Captured context: ${JSON.stringify(capturedContext, null, 2)}`);
  }
  const escapedClassifierQuestion = JSON.stringify(expectedClassifierQuestion).slice(1, -1);
  const aiInputStrings = [];
  const collectStrings = value => {
    if (typeof value === 'string') aiInputStrings.push(value);
    else if (Array.isArray(value)) value.forEach(collectStrings);
    else if (value && typeof value === 'object') Object.values(value).forEach(collectStrings);
  };
  result.aiInputs.forEach(collectStrings);
  assert.ok(aiInputStrings.some(value => value.includes(escapedClassifierQuestion)),
    `interpretMessage → env.AI.run prompt must include the current question. Captured context: ${JSON.stringify(capturedContext, null, 2)}. AI input strings: ${JSON.stringify(aiInputStrings.map(value => value.slice(0, 2000)), null, 2)}`);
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
  assert.ok(
    resume.outbound.some(item => item.url.includes('/sendMessage/') &&
      String(item.body?.message || '').includes(expectedClassifierQuestion)),
    'the resumed WhatsApp message must display the same saved work-history question'
  );
});


test('Worker sends a KFC typo request through Core without resuming the employment interview', async () => {
  const result = await sendWhatsAppMessage({
    text: 'Get khc',
    initialState: completedState(),
    additionalUserKv: { [`users:${sender}`]: JSON.stringify({ name: 'Busani' }) },
    aiResults: [coreEnvelope('Get khc', 'FOOD_GROCERY_ORDER', { store: 'khc' })],
    useCoreInterpreter: true
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.savedState.step, 'COMPLETED');
  assert.equal(result.savedState.data.targetRole, 'Store Manager');
  assert.ok(result.outbound.some(item => item.url.includes('/sendMessage/')),
    'the Core-classified food request must receive a WhatsApp response: ' + JSON.stringify({ webhook: result.result, outbound: result.outbound }));
  assert.ok(!result.outbound.some(item => /work history|store manager interview/i.test(String(item.body?.message || ''))),
    'the food request must not bleed into the saved employment interview');
});

test('real WhatsApp webhook restores a Worker-checkpointed work-history interview on plain continue without losing progress', async () => {
  const original = originalState();
  original.data.workHistoryInterview.questions = getWorkHistoryQuestions(original);
  original.data.workHistoryInterview.index = Math.min(1, original.data.workHistoryInterview.questions.length - 1);
  const expectedInterview = structuredClone(original.data.workHistoryInterview);
  const message = 'Find me a job as a drone specialist pilot';
  const parked = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    initialSession: { jobOnboardingActive: true, parkedJobOnboarding: false },
    aiResults: [
      {
        language: 'en',
        tasks: [{ ...task('JOB_SEEKING', message, 'find drone specialist pilot jobs'), entities: { target_role: 'drone specialist pilot' } }],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: null
      },
      {
        language: 'en',
        tasks: [{ ...task('JOB_SEEKING', message, 'find drone specialist pilot jobs'), entities: { target_role: 'drone specialist pilot' } }],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: null
      }
    ]
  });

  assert.equal(parked.response.status, 200);
  assert.equal(parked.savedState.step, 'COMPLETED');
  assert.ok(parked.savedState.data.workHistoryInterviewPausedAt);
  assert.deepEqual(parked.savedState.data.workHistoryInterview, expectedInterview);
  const parkedSession = JSON.parse(parked.sessionKvValues[`session:${sender}`]);
  assert.equal(parkedSession.jobOnboardingActive, false);
  assert.equal(parkedSession.parkedJobOnboarding, false);

  const resumed = await sendWhatsAppMessage({
    text: 'continue',
    initialState: parked.savedState,
    usersKv: parked.usersKv,
    sessionsKv: parked.sessionsKv,
    aiResults: [coreEnvelope('continue', 'JOB_SEEKING', { operation: 'continue' })],
    useCoreInterpreter: true
  });
  assert.equal(resumed.response.status, 200);
  assert.equal(resumed.savedState.step, 'WORK_HISTORY_INTERVIEW');
  assert.equal(resumed.savedState.isPaused, false);
  assert.equal(resumed.savedState.data.workHistoryInterview.index, expectedInterview.index);
  assert.deepEqual(resumed.savedState.data.workHistoryInterview.answers, expectedInterview.answers);
  assert.deepEqual(resumed.savedState.data.workHistoryInterview.questions, expectedInterview.questions);
  assert.equal(resumed.savedState.data.workHistoryInterviewPausedAt, undefined);
  const resumeReply = resumed.outbound.find(item => item.url.includes('/sendMessage/'));
  assert.ok(resumeReply);
  assert.ok(resumeReply.body.message.startsWith(getWorkHistoryInterviewQuestion(resumed.savedState)));

  const secondContinue = await sendWhatsAppMessage({
    text: 'continue',
    initialState: resumed.savedState,
    usersKv: resumed.usersKv,
    sessionsKv: resumed.sessionsKv,
    aiResults: [coreEnvelope('continue', 'JOB_SEEKING', { operation: 'continue' }, 'NEW_REQUEST')],
    useCoreInterpreter: true
  });
  assert.equal(secondContinue.response.status, 200);
  assert.equal(secondContinue.savedState.step, 'WORK_HISTORY_INTERVIEW');
  assert.equal(secondContinue.savedState.data.workHistoryInterview.index, expectedInterview.index);
  assert.deepEqual(secondContinue.savedState.data.workHistoryInterview.answers, expectedInterview.answers);
  assert.deepEqual(secondContinue.savedState.data.workHistoryInterview.questions, expectedInterview.questions);
  assert.equal(secondContinue.savedState.data.workHistoryInterviewPausedAt, undefined);
});

test('plain continue during an active work-history interview repeats the current question without changing answers or index', async () => {
  const original = originalState();
  original.data.workHistoryInterview.questions = getWorkHistoryQuestions(original);
  original.data.workHistoryInterview.index = Math.min(1, original.data.workHistoryInterview.questions.length - 1);
  const expectedInterview = structuredClone(original.data.workHistoryInterview);
  const result = await sendWhatsAppMessage({
    text: 'continue',
    initialState: original,
    initialSession: { jobOnboardingActive: true, parkedJobOnboarding: false },
    aiResults: [coreEnvelope('continue', 'JOB_SEEKING', { operation: 'continue' }, 'NEW_REQUEST')],
    useCoreInterpreter: true
  });

  assert.equal(result.response.status, 200);
  assert.equal(result.savedState.step, 'WORK_HISTORY_INTERVIEW');
  assert.deepEqual(result.savedState.data.workHistoryInterview, expectedInterview);
  assert.equal(result.savedState.data.workHistoryInterviewPausedAt, undefined);
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'));
  assert.ok(reply);
  assert.ok(reply.body.message.startsWith(getWorkHistoryInterviewQuestion(result.savedState)));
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
  assert.match(reply, /cannot identify the request reliably|could not reliably understand that request/i);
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
  assert.match(reply, /cannot identify the request reliably|could not reliably understand that request/i);
  assert.doesNotMatch(reply, /drone specialist pilot|job seeker profile/i);
});

test('an active CV follow-up is parked during a new food request and restored with its prompt', async () => {
  const original = completedState();
  const foodRequest = 'Order from Mzansi Grill';
  const first = await sendWhatsAppMessage({
    text: foodRequest,
    initialState: original,
    initialSession: { cvAwaiting: true },
    useCoreInterpreter: true,
    aiResults: [{
      schemaVersion: '2.0',
      interpretationId: 'test-food-request',
      language: 'en',
      tasks: [{
        taskId: 'food-task',
        intent: 'FOOD_GROCERY_ORDER',
        evidence: [{ start: 0, end: foodRequest.length, text: foodRequest }],
        entities: [{
          type: 'store', value: 'Mzansi Grill',
          evidence: { start: foodRequest.indexOf('Mzansi Grill'), end: foodRequest.indexOf('Mzansi Grill') + 'Mzansi Grill'.length, text: 'Mzansi Grill' }
        }],
        missing: [],
        confidence: 0.96
      }],
      journey: { disposition: 'NEW_REQUEST' }
    }]
  });
  const parked = JSON.parse(await first.sessionsKv.get(`session:${sender}`));
  assert.equal(parked.cvAwaiting ?? undefined, undefined, 'the CV follow-up must be parked while the food request is handled');
  assert.ok(parked.parkedSessionJourneys?.some(item => item.fields?.cvAwaiting === true));

  const resumeText = 'resume';
  const resumed = await sendWhatsAppMessage({
    text: resumeText,
    usersKv: first.usersKv,
    sessionsKv: first.sessionsKv,
    useCoreInterpreter: true,
    aiResults: [{
      schemaVersion: '2.0',
      interpretationId: 'test-resume-saved-task',
      language: 'en',
      tasks: [{
        taskId: 'resume-task',
        intent: 'RESUME_SAVED_TASK',
        evidence: [{ start: 0, end: resumeText.length, text: resumeText }],
        entities: [],
        missing: [],
        confidence: 0.96
      }],
      journey: { disposition: 'NONE' }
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
  assert.equal(session.pendingBusinessOperationClarification ?? undefined, undefined);
  assert.equal(session.orchestrationDispatch ?? undefined, undefined, 'one-shot dispatch must be consumed by the quote flow');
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
    captureClassifierContext: true,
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
  assert.equal(session.pendingBusinessOperationClarification ?? undefined, undefined);
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.equal(session.flow?.problem, 'INVOICE', `invoice choice must create an invoice Rule Book checkpoint; saved session=${JSON.stringify(session)}; reply=${reply}; classifier=${JSON.stringify(result.classifierResults)}; workerResult=${JSON.stringify(result.result)}; outbound=${JSON.stringify(result.outbound)}`);
  assert.ok(reply.length > 0, 'invoice Rule Book must return its next question');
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
  assert.equal(session.pendingBusinessOperationClarification ?? undefined, undefined);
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
  assert.equal(session.pendingBusinessOperationClarification ?? undefined, undefined);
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
  assert.equal(session.pendingBusinessOperationClarification ?? undefined, undefined,
    'the business clarification should be parked, not left competing with the food task');
  assert.ok(session.parkedSessionJourneys?.some(item =>
    item.fields?.pendingBusinessOperationClarification?.taskId === pending.taskId));
});

test('expired business clarification is cleaned after Core classification before a checkout YES is handled', async () => {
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
  assert.equal(session.pendingBusinessOperationClarification, undefined,
    'stale business clarification must be cleaned up after successful Core classification');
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

test('real WhatsApp webhook parks and restores commerce and Google Workspace journeys without losing state', async () => {
  const original = completedState();
  const message = 'Find me a job as a drone specialist pilot';
  const jobTask = {
    ...task('JOB_SEEKING', message, 'find drone specialist pilot jobs'),
    entities: { target_role: 'drone specialist pilot' }
  };
  const active = {
    restaurantMenuStep: 'ITEMS',
    restaurantMenuDraft: { restaurantName: 'Busi Kitchen', items: [{ name: 'Chips', price: 25 }] },
    driveManagementDraft: { step: 'select', accountEmail: 'owner@example.com' },
    driveFileResults: { email: 'owner@example.com', files: [{ id: 'file-1', name: 'Budget.docx' }] },
    googleDocDraft: { step: 'body', title: 'Quarterly report', accountEmail: 'owner@example.com' },
    universalEmailDraft: { step: 'body', to: 'supplier@example.com', subject: 'Invoice query' },
    gmailInboxResults: { email: 'owner@example.com', messages: [{ id: 'msg-1', subject: 'Invoice' }] },
    cart: [{ itemId: 'chips', quantity: 1 }],
    deliveryQuote: { courier: 'test-courier', totalCents: 5000 },
    pricing: { subtotalCents: 2500, totalCents: 7500 },
    transactionId: 'TX-INTERRUPT-1',
    restaurantOrderId: 'ORDER-INTERRUPT-1',
    activeAddress: '12 Main Road, Sandton',
    step: 'STATE_CHECKOUT'
  };
  const first = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    initialSession: active,
    aiResults: [
      { language: 'en', tasks: [jobTask], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null },
      { language: 'en', tasks: [jobTask], active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null }
    ]
  });
  assert.equal(first.response.status, 200);
  const parkedSession = JSON.parse(first.sessionKvValues[`session:${sender}`]);
  const checkpoint = (parkedSession.parkedSessionJourneys || []).find(item =>
    item.fields?.restaurantMenuStep === 'ITEMS' && item.fields?.gmailInboxResults
  );
  assert.ok(checkpoint, 'the webhook must checkpoint all active journeys before routing the new job task');
  for (const key of Object.keys(active)) {
    assert.deepEqual(checkpoint.fields[key], active[key], key + ' must be preserved in the parked checkpoint');
  }

  const resumed = await sendWhatsAppMessage({
    text: 'continue',
    initialState: original,
    initialSession: parkedSession,
    classifierResult: {
      ok: true,
      interpretation: {
        language: 'en',
        tasks: [task('RESUME_SAVED_TASK', 'continue', 'resume saved task')],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: null
      }
    }
  });
  assert.equal(resumed.response.status, 200);
  const restored = JSON.parse(resumed.sessionKvValues[`session:${sender}`]);
  for (const key of Object.keys(active)) {
    assert.deepEqual(restored[key], active[key], key + ' must be restored exactly');
  }
  assert.equal(restored.parkedSessionJourneys?.length || 0, 0, 'the restored checkpoint must be removed only after restoration');
});

test('Google account status cannot bypass the universal intent gate', async () => {
  const message = 'Google status';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    aiResults: [{
      language: 'en', tasks: [],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  assert.ok(result.aiCalls >= 1, 'Google status must pass through universal classification');
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /cannot identify the request reliably|could not reliably understand that request/i);
  assert.doesNotMatch(reply, /Google account linking is not configured yet|connected Google account/i);
});

test('grounded Google account status task reaches the approved status handler', async () => {
  const message = 'Check my Google accounts';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    aiResults: [{
      language: 'en', tasks: [task('GOOGLE_ACCOUNT_STATUS', message, 'check connected Google accounts')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  assert.ok(result.aiCalls >= 1);
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /Google account linking is not configured yet/i);
});

test('Google account connection cannot bypass the universal intent gate', async () => {
  const message = 'Connect my Google account';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    aiResults: [{
      language: 'en', tasks: [],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  assert.ok(result.aiCalls >= 1, 'Google connection must pass through universal classification');
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /cannot identify the request reliably|could not reliably understand that request/i);
  assert.doesNotMatch(reply, /Connect your Google account|Google connection is not configured/i);
});

test('grounded Google account connection task reaches the OAuth handoff handler', async () => {
  const message = 'Connect my Google account for Gmail';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    aiResults: [{
      language: 'en', tasks: [{...task('GOOGLE_ACCOUNT_CONNECT', message, 'connect Google account'),entities:{capability:'Gmail'}}],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  assert.ok(result.aiCalls >= 1);
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /Google connection is not configured yet/i);
});

test('generic Google connection asks which service before requesting permissions', async () => {
  const message = 'Connect my Google account';
  const result = await sendWhatsAppMessage({
    text:message,
    initialState:completedState(),
    aiResults:[{
      language:'en',tasks:[task('GOOGLE_ACCOUNT_CONNECT',message,'connect Google account')],
      active_journey_response:{is_answer:false,is_help_request:false,evidence:''},
      clarifying_question:null
    }]
  });
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply,/Gmail, Drive\/Docs, Calendar, or all supported Google Workspace services/i);
  assert.doesNotMatch(reply,/accounts.google.com|authorization code/i);
});

test('Google Workspace service choice survives a WhatsApp follow-up and clears after selection', async () => {
  const message = 'Connect my Google account';
  const first = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    aiResults: [{
      language: 'en',
      tasks: [task('GOOGLE_ACCOUNT_CONNECT', message, 'connect Google account')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  const savedAfterQuestion = JSON.parse(first.sessionKvValues[`session:${sender}`]);
  assert.equal(savedAfterQuestion.pendingGoogleCapabilitySelection, true,
    'the service-selection question must be durable across WhatsApp turns');

  const followUp = 'Drive and Docs';
  const second = await sendWhatsAppMessage({
    text: followUp,
    initialState: completedState(),
    sessionsKv: first.sessionsKv,
    aiResults: [{
      language: 'en',
      tasks: [{
        ...task('GOOGLE_ACCOUNT_CONNECT', followUp, 'connect Google Drive and Docs'),
        entities: { capability: 'Drive and Docs' }
      }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  assert.match(JSON.stringify(second.aiInputs), /Google Workspace service selection/,
    'Core interpretation must receive the pending service-selection context');
  const savedAfterSelection = JSON.parse(second.sessionKvValues[`session:${sender}`]);
  assert.equal(savedAfterSelection.pendingGoogleCapabilitySelection, undefined,
    'the pending selection must clear once the user has selected services');
  const reply = second.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /Google connection is not configured yet/i);
});

test('an unrelated request does not consume a pending Google service choice', async () => {
  const first = await sendWhatsAppMessage({
    text: 'Connect my Google account',
    initialState: completedState(),
    aiResults: [{
      language: 'en',
      tasks: [task('GOOGLE_ACCOUNT_CONNECT', 'Connect my Google account', 'connect Google account')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  const second = await sendWhatsAppMessage({
    text: 'What is the weather like?',
    initialState: completedState(),
    sessionsKv: first.sessionsKv,
    aiResults: [{
      language: 'en',
      tasks: [task('SMALL_TALK_GREETING', 'What is the weather like?', 'answer unrelated question')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  const saved = JSON.parse(second.sessionKvValues[`session:${sender}`]);
  assert.equal(saved.pendingGoogleCapabilitySelection, true,
    'an unrelated request must not silently cancel the Google service selection');
  assert.match(JSON.stringify(second.aiInputs), /Google Workspace service selection/,
    'the pending choice remains available for the user to resume later');
});

test('unvalidated Google Drive request cannot fall through to a legacy raw-text handler', async () => {
  const original = completedState();
  const message = 'Show my Drive files';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    aiResults: [{
      language: 'en',
      tasks: [task('SMALL_TALK_GREETING', message, 'small talk classification')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: 'I could not reliably classify that request. Please clarify.'
    }]
  });
  assert.equal(result.response.status, 200);
  assert.deepEqual(result.savedState, original, 'an unvalidated Google request must not mutate the active profile');
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.equal(replies.length, 1);
  assert.doesNotMatch(replies[0].body.message, /Google Drive is not configured|Google Drive —|No Drive files matched/i);
  assert.doesNotMatch(replies[0].body.message, /Drive files|folder|connected Google account/i);
});

test('grounded structured Google Drive LIST intent reaches the Drive handler', async () => {
  const message = 'Show my Drive files';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    aiResults: [{
      language: 'en',
      tasks: [{
        intent: 'GOOGLE_DRIVE', summary: 'list Google Drive files', evidence: message,
        entities: { operation: 'LIST' }, missing: [], confidence: 0.97
      }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /Google Drive is not configured|Connect your Google account/i);
});

test('Google Drive SEARCH without a grounded query is clarified before access', async () => {
  const message = 'Search Google Drive';
  const result = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    aiResults: [{
      language: 'en',
      tasks: [{
        intent: 'GOOGLE_DRIVE', summary: 'search Google Drive', evidence: message,
        entities: { operation: 'SEARCH' }, missing: [], confidence: 0.97
      }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /search query|what should I search|clarify/i);
  assert.doesNotMatch(reply, /Google Drive is not configured/i);
});

test('numbered Drive selection uses stored results and never starts a new search', async () => {
  const originalGet = GoogleWorkspaceOAuth.prototype.getDriveFile;
  const originalList = GoogleWorkspaceOAuth.prototype.listDriveFiles;
  let getCalls = 0;
  let listCalls = 0;
  GoogleWorkspaceOAuth.prototype.getDriveFile = async ({ fileId }) => {
    getCalls += 1;
    assert.equal(fileId, 'file-1');
    return { name: 'Client contract', mimeType: 'text/plain', content: 'Saved contract text' };
  };
  GoogleWorkspaceOAuth.prototype.listDriveFiles = async () => {
    listCalls += 1;
    return { files: [] };
  };
  try {
    const result = await sendWhatsAppMessage({
      text: '1',
      initialState: completedState(),
      googleEnabled: true,
      initialSession: {
        driveFileResults: { email: 'connected@example.com', files: [{ id: 'file-1', name: 'Client contract', mimeType: 'text/plain' }] }
      },
      aiResults: [{
        language: 'en',
        tasks: [],
        active_journey_response: {
          is_answer: true, is_help_request: false, evidence: '1',
          answer_value: '1', journey_type: 'google-drive-file-selection'
        },
        clarifying_question: null
      }]
    });
    const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
    assert.match(reply, /Client contract/);
    assert.equal(getCalls, 1, 'the selected saved file is retrieved');
    assert.equal(listCalls, 0, 'a numbered selection must not start another Drive search');
  } finally {
    GoogleWorkspaceOAuth.prototype.getDriveFile = originalGet;
    GoogleWorkspaceOAuth.prototype.listDriveFiles = originalList;
  }
});

test('Google intent normalization rejects unsupported operation enums and requires SEARCH query', () => {
  const message = 'Search Google Drive';
  const result = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'GOOGLE_DRIVE', summary: 'search Drive', evidence: message,
      entities: { operation: 'SEARCH', query: '' }, missing: [], confidence: 0.9
    }]
  }, message);
  assert.equal(result.tasks[0].entities.operation, 'SEARCH');
  assert.ok(result.tasks[0].missing.includes('search query'));

  const invalid = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'GOOGLE_DRIVE', summary: 'delete Drive file', evidence: message,
      entities: { operation: 'DELETE_FILE' }, missing: [], confidence: 0.9
    }]
  }, message);
  assert.equal(invalid.tasks[0].entities.operation, undefined);
  assert.ok(invalid.tasks[0].missing.includes('Drive operation'));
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
  assert.doesNotMatch(reply, /work experience\s*\(57\//i, 'the old Store Manager question must not be repeated as the answer to the KFC request');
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




test('sender lease expires after 90 seconds when the request dies', async () => {
  const namespace = makeSenderNamespace();
  const stub = namespace.get(namespace.idFromName('whatsapp:27820000000'));
  const ownerA = '11111111-1111-4111-8111-111111111111';
  const ownerB = '22222222-2222-4222-8222-222222222222';
  const realNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const first = await senderLockRequest(stub, 'acquire', ownerA);
    assert.equal(first.response.status, 200);
    assert.equal(first.body.status, 'ACQUIRED');
    assert.equal(first.body.fence, 1);
    now += 90_001;
    const recovered = await senderLockRequest(stub, 'acquire', ownerB);
    assert.equal(recovered.response.status, 200);
    assert.equal(recovered.body.status, 'ACQUIRED');
    assert.equal(recovered.body.fence, 2);
  } finally {
    Date.now = realNow;
  }
});

test('live sender lease renews before expiry and blocks a second request', async () => {
  const namespace = makeSenderNamespace();
  const stub = namespace.get(namespace.idFromName('whatsapp:27820000001'));
  const ownerA = '33333333-3333-4333-8333-333333333333';
  const ownerB = '44444444-4444-4444-8444-444444444444';
  const realNow = Date.now;
  let now = 2_000_000;
  Date.now = () => now;
  try {
    const first = await senderLockRequest(stub, 'acquire', ownerA);
    assert.equal(first.response.status, 200);
    now += 60_000;
    const renewed = await senderLockRequest(stub, 'renew', ownerA);
    assert.equal(renewed.response.status, 200);
    assert.equal(renewed.body.fence, first.body.fence);
    now += 40_000;
    const blocked = await senderLockRequest(stub, 'acquire', ownerB);
    assert.equal(blocked.response.status, 409);
    const verified = await senderLockRequest(stub, 'verify', ownerA);
    assert.equal(verified.response.status, 200);
    assert.equal(verified.body.fence, first.body.fence);
    now += 50_001;
    const recovered = await senderLockRequest(stub, 'acquire', ownerB);
    assert.equal(recovered.response.status, 200);
    assert.equal(recovered.body.fence, first.body.fence + 1);
  } finally {
    Date.now = realNow;
  }
});

test('sender lease rejects non-owner release and preserves the current owner', async () => {
  const namespace = makeSenderNamespace();
  const stub = namespace.get(namespace.idFromName('whatsapp:27820000002'));
  const owner = '55555555-5555-4555-8555-555555555555';
  const intruder = '66666666-6666-4666-8666-666666666666';
  const acquired = await senderLockRequest(stub, 'acquire', owner);
  assert.equal(acquired.response.status, 200);
  const rejected = await senderLockRequest(stub, 'release', intruder);
  assert.equal(rejected.response.status, 409);
  const verified = await senderLockRequest(stub, 'verify', owner);
  assert.equal(verified.response.status, 200);
  assert.equal(verified.body.fence, acquired.body.fence);
  const released = await senderLockRequest(stub, 'release', owner);
  assert.equal(released.response.status, 200);
  assert.equal(released.body.status, 'RELEASED');
  const nextOwner = await senderLockRequest(stub, 'acquire', intruder);
  assert.equal(nextOwner.response.status, 200);
  assert.equal(nextOwner.body.fence, acquired.body.fence + 1, 'fencing counter must not reset after release');
});

test('concurrent real WhatsApp webhook requests for one sender cannot process against the same session snapshot', async () => {
  const namespace = makeSenderNamespace();
  const original = originalState();
  const sharedUsersKv = makeKv({ [stateKey]: JSON.stringify(original) });
  const sharedSessionsKv = makeKv({ [`session:${sender}`]: JSON.stringify({ waId: sender, step: 'STATE_IDLE', cart: [] }) });
  let markStarted;
  let releaseFirst;
  const started = new Promise(resolve => { markStarted = resolve; });
  const blocked = new Promise(resolve => { releaseFirst = resolve; });
  let firstAiCall = true;
  const first = sendWhatsAppMessage({
    text: 'Find me a job as a drone specialist pilot',
    initialState: original,
    senderNamespace: namespace,
    usersKv: sharedUsersKv,
    sessionsKv: sharedSessionsKv,
    beforeAI: async () => {
      if (firstAiCall) { firstAiCall = false; markStarted(); await blocked; }
    },
    aiResults: [{
      language: 'en',
      tasks: [{ ...task('JOB_SEEKING', 'Find me a job as a drone specialist pilot', 'drone pilot jobs'), entities: { target_role: 'drone specialist pilot' } }],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }]
  });
  await started;
  const second = await sendWhatsAppMessage({
    text: 'Get me KFC',
    initialState: original,
    senderNamespace: namespace,
    usersKv: sharedUsersKv,
    sessionsKv: sharedSessionsKv,
    aiResults: [noTask]
  });
  assert.equal(second.response.status, 503, 'the second request must be asked to retry, not run concurrently');
  assert.deepEqual(second.savedState, original, 'the rejected concurrent request must not mutate the saved journey');
  releaseFirst();
  const firstResult = await first;
  assert.equal(firstResult.response.status, 200);
  assert.equal(firstResult.savedState.data.targetRole, 'drone specialist pilot');
});


test('raw Google phrases classified as non-Google tasks cannot invoke Workspace handlers', async () => {
  const originals = {
    listAccounts: GoogleWorkspaceOAuth.prototype.listAccounts,
    listDriveFiles: GoogleWorkspaceOAuth.prototype.listDriveFiles,
    listDriveFolders: GoogleWorkspaceOAuth.prototype.listDriveFolders,
    getDriveFile: GoogleWorkspaceOAuth.prototype.getDriveFile,
    listGmailMessages: GoogleWorkspaceOAuth.prototype.listGmailMessages,
    listCalendarEvents: GoogleWorkspaceOAuth.prototype.listCalendarEvents,
    prepare: ExecutionService.prototype.prepare
  };
  const calls = [];
  GoogleWorkspaceOAuth.prototype.listAccounts = async () => { calls.push('listAccounts'); return [{ email: 'connected@example.com' }]; };
  GoogleWorkspaceOAuth.prototype.listDriveFiles = async () => { calls.push('listDriveFiles'); return { files: [] }; };
  GoogleWorkspaceOAuth.prototype.listDriveFolders = async () => { calls.push('listDriveFolders'); return { folders: [] }; };
  GoogleWorkspaceOAuth.prototype.getDriveFile = async () => { calls.push('getDriveFile'); return { name: 'test.txt' }; };
  GoogleWorkspaceOAuth.prototype.listGmailMessages = async () => { calls.push('listGmailMessages'); return { messages: [] }; };
  GoogleWorkspaceOAuth.prototype.listCalendarEvents = async () => { calls.push('listCalendarEvents'); return { events: [] }; };
  ExecutionService.prototype.prepare = async () => { calls.push('prepare'); return { id: 'test-execution', previewVersion: 1 }; };
  try {
    const phrases = [
      'Show my Drive files',
      'Create a Google Doc called Q4 Plan',
      'Check my inbox',
      'Check my calendar'
    ];
    for (const message of phrases) {
      const result = await sendWhatsAppMessage({
        text: message,
        initialState: completedState(),
        googleEnabled: true,
        aiResults: [{
          language: 'en',
          tasks: [task('SMALL_TALK_GREETING', message, 'non-Google classification')],
          active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
          clarifying_question: null
        }]
      });
      assert.equal(result.response.status, 200);
    }
    assert.deepEqual(calls, [], 'non-Google classifications must not call any Google Workspace client method');
  } finally {
    Object.assign(GoogleWorkspaceOAuth.prototype, {
      listAccounts: originals.listAccounts,
      listDriveFiles: originals.listDriveFiles,
      listDriveFolders: originals.listDriveFolders,
      getDriveFile: originals.getDriveFile,
      listGmailMessages: originals.listGmailMessages,
      listCalendarEvents: originals.listCalendarEvents
    });
    ExecutionService.prototype.prepare = originals.prepare;
  }
});

test('grounded structured Google Drive LIST intent calls the Drive client through the webhook', async () => {
  const originalAccounts = GoogleWorkspaceOAuth.prototype.listAccounts;
  const originalList = GoogleWorkspaceOAuth.prototype.listDriveFiles;
  let listCalls = 0;
  GoogleWorkspaceOAuth.prototype.listAccounts = async () => [{ email: 'connected@example.com' }];
  GoogleWorkspaceOAuth.prototype.listDriveFiles = async () => {
    listCalls += 1;
    return { files: [{ id: 'file-1', name: 'Client contract', mimeType: 'text/plain' }] };
  };
  try {
    const message = 'Show my Drive files';
    const result = await sendWhatsAppMessage({
      text: message, initialState: completedState(), googleEnabled: true,
      aiResults: [{
        language: 'en',
        tasks: [{
          intent: 'GOOGLE_DRIVE', summary: 'list Google Drive files', evidence: message,
          entities: { operation: 'LIST' }, missing: [], confidence: 0.97
        }],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: null
      }]
    });
    assert.equal(result.response.status, 200);
    assert.equal(listCalls, 1, 'a grounded structured task must invoke the Drive list handler once');
    const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
    assert.match(reply, /Client contract/);
  } finally {
    GoogleWorkspaceOAuth.prototype.listAccounts = originalAccounts;
    GoogleWorkspaceOAuth.prototype.listDriveFiles = originalList;
  }
});

test('grounded Google Gmail LIST intent calls the Gmail client through the webhook', async () => {
  const originalAccounts = GoogleWorkspaceOAuth.prototype.listAccounts;
  const originalList = GoogleWorkspaceOAuth.prototype.listGmailMessages;
  let listCalls = 0;
  GoogleWorkspaceOAuth.prototype.listAccounts = async () => [{ email: 'connected@example.com' }];
  GoogleWorkspaceOAuth.prototype.listGmailMessages = async () => {
    listCalls += 1;
    return { messages: [{ id: 'mail-1', subject: 'Invoice', from: 'supplier@example.com', date: 'today', snippet: 'Invoice attached' }] };
  };
  try {
    const message = 'Check my inbox';
    const result = await sendWhatsAppMessage({
      text: message, initialState: completedState(), googleEnabled: true,
      aiResults: [{
        language: 'en',
        tasks: [{
          intent: 'GOOGLE_GMAIL_READ', summary: 'list inbox', evidence: message,
          entities: { operation: 'LIST' }, missing: [], confidence: 0.97
        }],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: null
      }]
    });
    assert.equal(result.response.status, 200);
    assert.equal(listCalls, 1);
    const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
    assert.match(reply, /Invoice/);
  } finally {
    GoogleWorkspaceOAuth.prototype.listAccounts = originalAccounts;
    GoogleWorkspaceOAuth.prototype.listGmailMessages = originalList;
  }
});

test('grounded Google Calendar LIST intent calls the Calendar client through the webhook', async () => {
  const originalAccounts = GoogleWorkspaceOAuth.prototype.listAccounts;
  const originalList = GoogleWorkspaceOAuth.prototype.listCalendarEvents;
  let listCalls = 0;
  GoogleWorkspaceOAuth.prototype.listAccounts = async () => [{ email: 'connected@example.com' }];
  GoogleWorkspaceOAuth.prototype.listCalendarEvents = async () => {
    listCalls += 1;
    return { events: [{ id: 'event-1', summary: 'Project review', start: '2026-12-16T09:00:00+02:00', end: '2026-12-16T10:00:00+02:00' }] };
  };
  try {
    const message = 'Check my calendar';
    const result = await sendWhatsAppMessage({
      text: message, initialState: completedState(), googleEnabled: true,
      aiResults: [{
        language: 'en',
        tasks: [{
          intent: 'GOOGLE_CALENDAR', summary: 'list upcoming calendar events', evidence: message,
          entities: { operation: 'LIST' }, missing: [], confidence: 0.97
        }],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: null
      }]
    });
    assert.equal(result.response.status, 200);
    assert.equal(listCalls, 1);
    const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
    assert.match(reply, /Project review/);
  } finally {
    GoogleWorkspaceOAuth.prototype.listAccounts = originalAccounts;
    GoogleWorkspaceOAuth.prototype.listCalendarEvents = originalList;
  }
});

test('grounded Google Docs create intent prepares the structured title for approval', async () => {
  const originalAccounts = GoogleWorkspaceOAuth.prototype.listAccounts;
  const originalPrepare = ExecutionService.prototype.prepare;
  let preparedInput = null;
  GoogleWorkspaceOAuth.prototype.listAccounts = async () => [{ email: 'connected@example.com' }];
  ExecutionService.prototype.prepare = async input => {
    preparedInput = input;
    return { id: 'docs-execution-1', previewVersion: 3 };
  };
  try {
    const message = 'Create a Google Doc called Q4 Plan';
    const result = await sendWhatsAppMessage({
      text: message, initialState: completedState(), googleEnabled: true,
      aiResults: [{
        language: 'en',
        tasks: [{
          intent: 'GOOGLE_DOCS_CREATE', summary: 'create a Google Doc',
          evidence: message, entities: { title: 'Q4 Plan' }, missing: [], confidence: 0.97
        }],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: null
      }]
    });
    assert.equal(result.response.status, 200);
    assert.equal(preparedInput?.action, 'docs.create');
    assert.equal(preparedInput?.input?.title, 'Q4 Plan');
    const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
    assert.match(reply, /Q4 Plan/);
    assert.match(reply, /Reply YES to create/i);
  } finally {
    GoogleWorkspaceOAuth.prototype.listAccounts = originalAccounts;
    ExecutionService.prototype.prepare = originalPrepare;
  }
});



test('real WhatsApp webhook refuses a second message while the first sender request is active', async () => {
  const senderNamespace = makeSenderNamespace();
  let enteredResolve;
  let releaseResolve;
  const entered = new Promise(resolve => { enteredResolve = resolve; });
  const release = new Promise(resolve => { releaseResolve = resolve; });

  const firstRequest = sendWhatsAppMessage({
    text: 'Hello',
    initialState: completedState(),
    senderNamespace,
    beforeAI: async () => { enteredResolve(); await release; },
    aiResults: [noTask]
  });

  try {
    await entered;
    const secondRequest = await sendWhatsAppMessage({
      text: 'Please help',
      initialState: completedState(),
      senderNamespace,
      aiResults: [noTask]
    });
    assert.equal(secondRequest.response.status, 503);
    assert.equal(secondRequest.result.error, 'SENDER_SESSION_BUSY');
  } finally {
    releaseResolve();
  }

  const firstResult = await firstRequest;
  assert.equal(firstResult.response.status, 200);
});


test('real WhatsApp webhook restores a blocked KFC request from D1 and Retry resumes its saved Sandton operation', async () => {
  const db = makeDb();
  const first = await sendWhatsAppMessage({
    text: 'Get me KFC',
    initialState: completedState(),
    aiResults: [{
      language: 'en',
      tasks: [task('FOOD_GROCERY_ORDER', 'Get me KFC', 'get KFC')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }],
    db
  });
  assert.equal(first.response.status, 200);
  assert.match(first.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '', /Which suburb and city/i);

  const second = await sendWhatsAppMessage({
    text: 'Sandton',
    initialState: completedState(),
    usersKv: first.usersKv,
    sessionsKv: first.sessionsKv,
    aiResults: [{
      language: 'en',
      tasks: [],
      active_journey_response: {
        is_answer: true, is_help_request: false, evidence: 'Sandton',
        answer_value: 'Sandton', journey_type: 'restaurant-area-selection'
      },
      clarifying_question: null
    }, { verdict: 'ANSWER', clarifying_question: '', tasks: [] }],
    captureClassifierContext: true,
    db
  });
  assert.equal(second.response.status, 200);
  const blocked = JSON.parse(db.journeyStates.get(sender)?.state_json || '{}').blockedOperations || [];
  assert.equal(blocked.length, 1, 'the KFC request must be durably checkpointed before recovery; D1=' + JSON.stringify([...db.journeyStates.entries()]) + '; reply=' + JSON.stringify(second.outbound) + '; context=' + JSON.stringify(second.classifierContexts) + '; classified=' + JSON.stringify(second.classifierResults));
  assert.equal(blocked[0].brandId, 'kfc');
  assert.equal(blocked[0].area, 'sandton');
  assert.equal(blocked[0].status, 'BLOCKED');
  assert.match(second.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '', /KFC/i);

  // Drop the session KV cache to model a fresh Worker isolate. The retry must
  // recover the saved operation from D1 and use its original brand and area.
  const retry = await sendWhatsAppMessage({
    text: 'Retry',
    initialState: completedState(),
    usersKv: second.usersKv,
    sessionsKv: makeKv(),
    aiResults: [{
      language: 'en',
      tasks: [],
      active_journey_response: {
        is_answer: true, is_help_request: false, evidence: 'Retry',
        answer_value: 'retry', journey_type: 'blocked-operation-recovery'
      },
      clarifying_question: null
    }, { verdict: 'ANSWER', clarifying_question: '', tasks: [] }],
    captureClassifierContext: true,
    db
  });
  assert.equal(retry.response.status, 200);
  const reply = retry.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(reply, /KFC/i);
  assert.match(reply, /KFC in sandton/i);
  assert.doesNotMatch(reply, /Which suburb and city/i);
  const afterRetry = JSON.parse(db.journeyStates.get(sender)?.state_json || '{}').blockedOperations || [];
  assert.equal(afterRetry.length, 1);
  assert.equal(afterRetry[0].attempts, 1, 'the saved retry must be atomically claimed exactly once');
  assert.equal(afterRetry[0].status, 'BLOCKED', 'a still-unavailable read-only catalogue remains retryable');
});


test('real WhatsApp webhook retries a restored KFC request through branch selection to a verified menu', async () => {
  const db = makeDb();
  const first = await sendWhatsAppMessage({
    text: 'Get me KFC',
    initialState: completedState(),
    aiResults: [{
      language: 'en',
      tasks: [task('FOOD_GROCERY_ORDER', 'Get me KFC', 'get KFC')],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }],
    db
  });
  assert.equal(first.response.status, 200);

  const area = await sendWhatsAppMessage({
    text: 'Sandton',
    initialState: completedState(),
    usersKv: first.usersKv,
    sessionsKv: first.sessionsKv,
    aiResults: [{
      language: 'en', tasks: [],
      active_journey_response: {
        is_answer: true, is_help_request: false, evidence: 'Sandton',
        answer_value: 'Sandton', journey_type: 'restaurant-area-selection'
      },
      clarifying_question: null
    }, { verdict: 'ANSWER', clarifying_question: '', tasks: [] }],
    db
  });
  assert.equal(area.response.status, 200);

  const browserCalls = [];
  const browserBinding = {
    async acquire() { return { sessionId: 'webhook-success-test' }; },
    async script(code, options) {
      browserCalls.push({ code, options });
      const result = code.includes('www.google.com/search')
        ? {
            candidates: [{ title: 'KFC Sandton ordering page', url: 'https://order.kfc.co.za/sandton' }],
            checkedAt: Date.now()
          }
        : {
            ok: true, currency: 'ZAR', checkedAt: Date.now(),
            items: [{ id: 'zinger-meal', name: 'Zinger Meal', priceCents: 8990, available: true, category: 'Chicken' }],
            evidence: { finalUrl: 'https://order.kfc.co.za/sandton', title: 'KFC Sandton', collectionVisible: true }
          };
      return Response.json({ success: true, result });
    },
    async closeSession() {}
  };

  const retry = await sendWhatsAppMessage({
    text: 'Retry',
    initialState: completedState(),
    usersKv: area.usersKv,
    sessionsKv: makeKv(),
    aiResults: [{
      language: 'en', tasks: [],
      active_journey_response: {
        is_answer: true, is_help_request: false, evidence: 'Retry',
        answer_value: 'retry', journey_type: 'blocked-operation-recovery'
      },
      clarifying_question: null
    }, { verdict: 'ANSWER', clarifying_question: '', tasks: [] }],
    captureClassifierContext: true,
    browserBinding,
    db
  });
  assert.equal(retry.response.status, 200);
  const branchReply = retry.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(branchReply, /ordering-page candidates/i);
  assert.match(branchReply, /KFC Sandton ordering page/i);
  assert.equal(browserCalls.length, 1, 'Retry should run only the discovery browser session');

  const selected = await sendWhatsAppMessage({
    text: '1',
    initialState: completedState(),
    usersKv: retry.usersKv,
    sessionsKv: retry.sessionsKv,
    aiResults: [{
      language: 'en', tasks: [],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }, { verdict: 'ANSWER', clarifying_question: '', tasks: [] }, {
      language: 'en', tasks: [],
      active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
      clarifying_question: null
    }],
    captureClassifierContext: true,
    browserBinding,
    db
  });
  assert.equal(selected.response.status, 200);
  assert.equal(selected.aiCalls, 0, 'a numbered branch choice must use its deterministic journey contract, not depend on model availability');
  const menuReply = selected.outbound.find(item => item.url.includes('/sendMessage/'))?.body.message || '';
  assert.match(menuReply, /KFC — sandton/i, 'AI calls=' + selected.aiCalls + '; classifier=' + JSON.stringify(selected.classifierResults));
  assert.match(menuReply, /Zinger Meal — R89\.90/);
  assert.match(menuReply, /ask for approval before any order/i);
  assert.equal(browserCalls.length, 2, 'branch selection should run one catalogue browser session');
  const saved = JSON.parse(db.journeyStates.get(sender)?.state_json || '{}');
  assert.equal(saved.blockedOperations?.[0]?.status, 'DONE');
  assert.equal(saved.blockedOperations?.[0]?.channelUrl, 'https://order.kfc.co.za/sandton');
  assert.equal(saved.pendingPublicBranchSelection ?? undefined, undefined);
});


test('real Worker claim hands a genuinely disabled Core marketplace capability back without a second claim', async () => {
  const message = 'I want to sell a used phone';
  const db = makeDb();
  const coreCalls = { bind: 0, complete: 0, recovery: 0, prepared: 0, interpreter: 0 };
  let coreResult = null;

  const result = await sendWhatsAppMessage({
    text: message,
    initialState: completedState(),
    aiResults: [coreEnvelope(message, 'SELL_ITEM')],
    messageId: 'worker-core-marketplace-handoff-001',
    db,
    useCoreInterpreter: true,
    coordinateCoreInboundForTest: async ({
      env, message: exactMessage, validatedEnvelope, actorId, provider, eventId,
      eventClaim, legacyJourneyContextPresent, assertSenderLockOwnership
    }) => {
      assert.equal(exactMessage, message);
      assert.ok(validatedEnvelope);
      assert.equal(legacyJourneyContextPresent, false);
      assert.ok(eventClaim?.token, 'the real Worker claim token must be passed into Core');
      const callbacks = createWhatsAppCoreInboundEventCallbacks({
        db: env.DB,
        encryptionSecret: env.EXECUTION_DATA_ENCRYPTION_KEY
      });
      const eventStore = createPreclaimedWhatsAppInboundEventStore({
        identity: { provider, eventId, actorId, token: eventClaim.token },
        async bindCoreMessageHash(identity) {
          coreCalls.bind += 1;
          return callbacks.bindCoreMessageHash(identity);
        },
        assertClaimOwnership: callbacks.assertClaimOwnership,
        markPhase: callbacks.markPhase,
        async recordPreparedResult(input) {
          coreCalls.prepared += 1;
          return callbacks.recordPreparedResult(input);
        },
        async complete(input) {
          coreCalls.complete += 1;
          return callbacks.complete(input);
        },
        async markRecoveryRequired(input) {
          coreCalls.recovery += 1;
          return callbacks.markRecoveryRequired(input);
        }
      });
      const runtime = createCoreV2Runtime({
        env,
        assertWriteOwnership: assertSenderLockOwnership,
        inboundEventStore: eventStore,
        interpretInbound: async () => {
          coreCalls.interpreter += 1;
          throw new Error('The real Worker-validated envelope must be reused without reinterpretation');
        }
      });
      coreResult = await runtime.coordinateInbound({
        message: exactMessage,
        actorId,
        provider,
        eventId,
        eventTimestamp: Date.now(),
        validatedEnvelope,
        legacyJourneyContextPresent
      });
      assert.equal(coreResult.code, 'CAPABILITY_UNAVAILABLE');
      assert.equal(coreResult.intent, 'SELL_ITEM');
      assert.equal(coreResult.handoffToWorker, true);
      return coreResult;
    }
  });

  assert.equal(result.response.status, 200);
  assert.equal(coreCalls.bind, 1, 'Core must bind to the already claimed Worker event');
  assert.equal(coreCalls.complete, 0, 'Core must not complete a request handed back to Worker');
  assert.equal(coreCalls.recovery, 0, 'Core must not quarantine a request handed back to Worker');
  assert.equal(coreCalls.prepared, 0, 'an unsupported capability must not create a Core task');
  assert.equal(coreCalls.interpreter, 0, 'the Worker bridge envelope must be reused exactly');
  assert.equal(coreResult.handoffToWorker, true);

  const inbound = db.inboundEvents.get('GREEN_API:worker-core-marketplace-handoff-001');
  assert.equal(inbound.status, 'COMPLETED', 'the existing Worker route must perform the final acknowledgement');
  assert.ok(inbound.core_message_hash, 'Core hash must be attached to the original Worker event');
  assert.equal(inbound.core_result_json, undefined);
  assert.ok(result.outbound.length > 0, 'the established NSFAS Rule Book must continue handling the same request');
});


test('real Worker handoff preserves an active work-history journey while routing a new drone-pilot request', async () => {
  const message = 'Find me a job as a drone specialist pilot';
  const original = originalState();
  original.data.workHistoryInterview.questions = getWorkHistoryQuestions(original);
  original.data.workHistoryInterview.index = Math.min(1, original.data.workHistoryInterview.questions.length - 1);
  const expectedInterview = structuredClone(original.data.workHistoryInterview);
  const db = makeDb();
  const coreCalls = { bind: 0, complete: 0, recovery: 0, prepared: 0 };
  let coreResult = null;

  const result = await sendWhatsAppMessage({
    text: message,
    initialState: original,
    initialSession: { jobOnboardingActive: true, parkedJobOnboarding: false },
    aiResults: [coreEnvelope(message, 'JOB_SEEKING', { role: 'drone specialist pilot' })],
    messageId: 'worker-core-active-journey-001',
    db,
    useCoreInterpreter: true,
    coordinateCoreInboundForTest: async ({
      env, message: exactMessage, validatedEnvelope, actorId, provider, eventId,
      eventClaim, legacyJourneyContextPresent, assertSenderLockOwnership
    }) => {
      assert.equal(exactMessage, message);
      assert.ok(validatedEnvelope);
      assert.equal(legacyJourneyContextPresent, true,
        'the Worker must pass its complete active legacy journey inventory');
      assert.ok(eventClaim?.token);
      const callbacks = createWhatsAppCoreInboundEventCallbacks({
        db: env.DB,
        encryptionSecret: env.EXECUTION_DATA_ENCRYPTION_KEY
      });
      const eventStore = createPreclaimedWhatsAppInboundEventStore({
        identity: { provider, eventId, actorId, token: eventClaim.token },
        async bindCoreMessageHash(identity) {
          coreCalls.bind += 1;
          return callbacks.bindCoreMessageHash(identity);
        },
        assertClaimOwnership: callbacks.assertClaimOwnership,
        markPhase: callbacks.markPhase,
        async recordPreparedResult(input) {
          coreCalls.prepared += 1;
          return callbacks.recordPreparedResult(input);
        },
        async complete(input) {
          coreCalls.complete += 1;
          return callbacks.complete(input);
        },
        async markRecoveryRequired(input) {
          coreCalls.recovery += 1;
          return callbacks.markRecoveryRequired(input);
        }
      });
      const runtime = createCoreV2Runtime({
        env,
        assertWriteOwnership: assertSenderLockOwnership,
        inboundEventStore: eventStore,
        interpretInbound: async () => {
          throw new Error('The Worker-validated envelope must not be interpreted twice');
        }
      });
      coreResult = await runtime.coordinateInbound({
        message: exactMessage,
        actorId,
        provider,
        eventId,
        eventTimestamp: Date.now(),
        validatedEnvelope,
        legacyJourneyContextPresent
      });
      assert.equal(coreResult.code, 'PREVALIDATED_ENVELOPE_JOURNEY_CONTEXT_UNSUPPORTED');
      assert.equal(coreResult.handoffToWorker, true);
      return coreResult;
    }
  });

  assert.equal(result.response.status, 200);
  assert.equal(coreCalls.bind, 1);
  assert.equal(coreCalls.complete, 0, 'Core must not complete while a legacy journey is active');
  assert.equal(coreCalls.recovery, 0);
  assert.equal(coreCalls.prepared, 0);
  assert.equal(result.savedState.step, 'COMPLETED');
  assert.equal(result.savedState.data.targetRole, 'drone specialist pilot');
  assert.ok(result.savedState.data.workHistoryInterviewPausedAt);
  assert.deepEqual(result.savedState.data.workHistoryInterview, expectedInterview);
  assert.ok(result.outbound.some(item => item.url.includes('/sendMessage/')));
  const replies = result.outbound.filter(item => item.url.includes('/sendMessage/'));
  assert.ok(!replies.some(item => /sales cycle|store manager interview/i.test(String(item.body?.message || ''))),
    'the new drone-pilot request must not be consumed as an answer to the old interview');
  const inbound = db.inboundEvents.get('GREEN_API:worker-core-active-journey-001');
  assert.equal(inbound.status, 'COMPLETED', 'the Worker remains responsible for final acknowledgement');
});


test('Core interpretation failure never lets an active legacy journey consume a new request', async () => {
  const original = originalState();
  const result = await sendWhatsAppMessage({
    text: 'Get khc',
    initialState: original,
    useCoreInterpreter: true,
    aiResults: [{ notAValidCoreEnvelope: true }, { stillNotAValidCoreEnvelope: true }]
  });

  assert.equal(result.response.status, 200);
  assert.equal(result.result.processed, 1);
  assert.equal(result.aiCalls >= 1, true, 'the Core interpreter must be called');
  assert.deepEqual(result.savedState, original, 'failed interpretation must not advance or rewrite the active employment journey');
  assert.equal(result.outbound.filter(item => item.url.includes('/sendMessage/')).length, 1);
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body?.message;
  assert.match(String(reply || ''), /could not reliably understand/i);
  assert.match(String(reply || ''), /nothing has been started or changed/i);
});


test('unavailable universal intent gate fails closed before any legacy journey can advance', async () => {
  const original = originalState();
  const result = await sendWhatsAppMessage({
    text: 'Get khc',
    initialState: original,
    useCoreInterpreter: true,
    aiResults: [{ notAValidCoreEnvelope: true }]
  });

  assert.equal(result.response.status, 200);
  assert.equal(result.result.success, true);
  assert.equal(result.result.processed, 1);
  assert.deepEqual(result.savedState, original);
  assert.equal(result.outbound.filter(item => item.url.includes('/sendMessage/')).length, 1);
  const reply = result.outbound.find(item => item.url.includes('/sendMessage/'))?.body?.message || '';
  assert.match(reply, /could not reliably understand that request/i);
  assert.match(reply, /nothing has been started or changed/i);
  assert.ok(result.aiCalls >= 1, 'the intent gate may try its configured model fallbacks');
});


test('real WhatsApp webhook applies the Core execution actor allowlist before the production handoff', async () => {
  const cases = [
    { label: 'unset flag', flag: undefined, expectedCoreProbe: 0 },
    { label: 'sender explicitly allowed', flag: sender, expectedCoreProbe: 1 },
    { label: 'different sender allowed', flag: '27829999999', expectedCoreProbe: 0 }
  ];

  for (const scenario of cases) {
    const db = makeDb();
    let coreSchemaProbeCount = 0;
    const prepare = db.prepare.bind(db);
    db.prepare = (sql) => {
      if (String(sql).includes('SELECT core_message_hash, core_prepared_result_json, core_result_json, core_updated_at')) {
        coreSchemaProbeCount += 1;
      }
      return prepare(sql);
    };

    const message = 'Find me a job as a drone specialist pilot';
    const result = await sendWhatsAppMessage({
      text: message,
      initialState: originalState(),
      initialSession: { jobOnboardingActive: true, parkedJobOnboarding: false },
      aiResults: [coreEnvelope(message, 'JOB_SEEKING', { role: 'drone specialist pilot' })],
      messageId: `core-v2-rollout-${scenario.label.replace(/\s+/g, '-')}`,
      db,
      useCoreInterpreter: true,
      coreV2ExecutionActors: scenario.flag
    });

    assert.equal(result.response.status, 200, scenario.label);
    assert.equal(coreSchemaProbeCount, scenario.expectedCoreProbe,
      `${scenario.label}: only an explicitly allowed sender may enter the real production Core coordinator`);
    assert.equal(result.savedState.data.targetRole, 'drone specialist pilot',
      `${scenario.label}: the preserved legacy employment flow must still handle this parity-pending intent`);
  }
});
