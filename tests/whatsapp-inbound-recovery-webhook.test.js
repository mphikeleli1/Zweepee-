import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { UserPassportDO } from '../src/agents/personalAgent.js';
import { WhatsAppTransportAdapter } from '../src/whatsapp/transport.js';

function makeKv() {
  const values = new Map();
  return {
    values,
    async get(key) { return values.has(key) ? values.get(key) : null; },
    async put(key, value) { values.set(key, value); },
    async delete(key) { values.delete(key); }
  };
}

function makeSenderNamespace({ failFirstAcquire = false } = {}) {
  const instances = new Map();
  let shouldFailAcquire = failFirstAcquire;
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
        values.set('vault_security', { pinSalt: '00', pinHash: 'test-fixture-hash', failedAttempts: 0, lockedUntil: 0 });
        values.set('vault_settings', { enabled: true, categories: {} });
        instances.set(id, new UserPassportDO(state, { EXECUTION_DATA_ENCRYPTION_KEY: 'test-personal-vault-encryption-secret-123456789' }));
      }
      const instance = instances.get(id);
      return { fetch: (input, init) => {
        const request = input instanceof Request ? input : new Request(input, init);
        if (shouldFailAcquire && new URL(request.url).pathname.endsWith('/inbound-lock/acquire')) {
          shouldFailAcquire = false;
          return Promise.resolve(Response.json({ success: false, error: 'SIMULATED_INTERRUPTED_REQUEST' }, { status: 503 }));
        }
        return instance.fetch(request);
      }};
    }
  };
}

// A shared, stateful D1 substitute: the original webhook and scheduled recovery
// operate on exactly the same durable rows, rather than independent Maps.
function makeRecoveryD1() {
  const events = new Map();
  const actions = new Map();
  const scheduled = new Map();
  const eventKey = (provider, messageId) => [provider, messageId].join(':');
  return {
    events, actions, scheduled,
    prepare(sql) {
      const query = sql.replace(/\s+/g, ' ').trim();
      return {
        bind(...args) {
          return {
            async run() {
              if (query.startsWith('INSERT OR IGNORE INTO whatsapp_inbound_events')) {
                const [provider, messageId, receivedAt, token, updatedAt, payloadJson] = args;
                const key = eventKey(provider, messageId);
                if (events.has(key)) return { success: true, meta: { changes: 0 } };
                events.set(key, { provider, message_id: messageId, received_at: receivedAt,
                  status: 'PROCESSING', processing_token: token, updated_at: updatedAt,
                  payload_json: payloadJson, processing_phase: 'SAFE_PREPARATION',
                  recovery_attempts: 0, recovery_notified_at: null });
                return { success: true, meta: { changes: 1 } };
              }
              if (query.includes("SET status='PROCESSING'") && query.includes("status='RETRYABLE'")) {
                const [token, updatedAt, provider, messageId] = args;
                const row = events.get(eventKey(provider, messageId));
                if (row?.status !== 'RETRYABLE') return { success: true, meta: { changes: 0 } };
                Object.assign(row, { status: 'PROCESSING', processing_token: token,
                  updated_at: updatedAt, last_error: null, processing_phase: 'SAFE_PREPARATION' });
                return { success: true, meta: { changes: 1 } };
              }
              if (query.includes("SET status='UNCERTAIN'") && query.includes("status='PROCESSING'") && query.includes('updated_at < ?')) {
                const [updatedAt, provider, messageId, cutoff] = args;
                const row = events.get(eventKey(provider, messageId));
                if (row?.status === 'PROCESSING' && row.updated_at < cutoff) {
                  Object.assign(row, { status: 'UNCERTAIN', processing_token: null,
                    updated_at: updatedAt, last_error: row.last_error || 'PROCESSING_LEASE_EXPIRED' });
                  return { success: true, meta: { changes: 1 } };
                }
                return { success: true, meta: { changes: 0 } };
              }
              if (query.includes("SET status='COMPLETED'") && query.includes('whatsapp_inbound_events')) {
                const [completedAt, updatedAt, provider, messageId, token] = args;
                const row = events.get(eventKey(provider, messageId));
                if (row?.status === 'PROCESSING' && row.processing_token === token) {
                  Object.assign(row, { status: 'COMPLETED', processing_token: null,
                    completed_at: completedAt, updated_at: updatedAt });
                  return { success: true, meta: { changes: 1 } };
                }
                return { success: true, meta: { changes: 0 } };
              }
              if (query.includes('SET processing_phase=CASE')) {
                const [phase, updatedAt, provider, messageId, token] = args;
                const row = events.get(eventKey(provider, messageId));
                if (row?.status === 'PROCESSING' && row.processing_token === token) {
                  if (row.processing_phase !== 'SIDE_EFFECT') row.processing_phase = phase;
                  row.updated_at = updatedAt;
                  return { success: true, meta: { changes: 1 } };
                }
                return { success: true, meta: { changes: 0 } };
              }
              if (query.includes('SET status=?') && query.includes('last_error=?') && query.includes('whatsapp_inbound_events')) {
                const [status, updatedAt, lastError, provider, messageId, token] = args;
                const row = events.get(eventKey(provider, messageId));
                if (row?.status === 'PROCESSING' && row.processing_token === token) {
                  Object.assign(row, { status, processing_token: null, updated_at: updatedAt, last_error: lastError });
                  return { success: true, meta: { changes: 1 } };
                }
                return { success: true, meta: { changes: 0 } };
              }
              if (query.includes('SET status=\'PROCESSING\'') && query.includes('recovery_attempts=recovery_attempts+1')) {
                const [token, updatedAt, provider, messageId, candidateUpdatedAt] = args;
                const row = events.get(eventKey(provider, messageId));
                if (row && ['PROCESSING','UNCERTAIN','RETRYABLE'].includes(row.status) &&
                    row.updated_at === candidateUpdatedAt && row.recovery_notified_at == null) {
                  Object.assign(row, { status: 'PROCESSING', processing_token: token,
                    updated_at: updatedAt, recovery_attempts: row.recovery_attempts + 1 });
                  return { success: true, meta: { changes: 1 } };
                }
                return { success: true, meta: { changes: 0 } };
              }
              if (query.includes("SET status='UNCERTAIN'") && query.includes('recovery_notified_at=?')) {
                const [updatedAt, notifiedAt, lastError, provider, messageId, token] = args;
                const row = events.get(eventKey(provider, messageId));
                if (row?.status === 'PROCESSING' && row.processing_token === token) {
                  Object.assign(row, { status: 'UNCERTAIN', processing_token: null,
                    updated_at: updatedAt, recovery_notified_at: notifiedAt, last_error: lastError });
                  return { success: true, meta: { changes: 1 } };
                }
                return { success: true, meta: { changes: 0 } };
              }
              if (query.includes("SET status='UNCERTAIN'") && query.includes("last_error='RECOVERY_REPLAY_DID_NOT_COMPLETE'")) {
                const [updatedAt, provider, messageId, token] = args;
                const row = events.get(eventKey(provider, messageId));
                if (row?.status === 'PROCESSING' && row.processing_token === token) {
                  Object.assign(row, { status: 'UNCERTAIN', processing_token: null, updated_at: updatedAt,
                    last_error: 'RECOVERY_REPLAY_DID_NOT_COMPLETE' });
                  return { success: true, meta: { changes: 1 } };
                }
                return { success: true, meta: { changes: 0 } };
              }
              if (query.startsWith('INSERT OR IGNORE INTO scheduled_job_runs')) {
                const [runKey, taskName, scheduledAt, startedAt] = args;
                if (scheduled.has(runKey)) return { success: true, meta: { changes: 0 } };
                scheduled.set(runKey, { run_key: runKey, task_name: taskName, scheduled_at: scheduledAt,
                  status: 'RUNNING', started_at: startedAt });
                return { success: true, meta: { changes: 1 } };
              }
              if (query.startsWith('UPDATE scheduled_job_runs')) {
                const [status, ...rest] = args;
                const runKey = rest[rest.length - 1];
                const row = scheduled.get(runKey);
                if (row) row.status = status;
                return { success: true, meta: { changes: row ? 1 : 0 } };
              }
              if (query.startsWith('INSERT OR IGNORE INTO whatsapp_inbound_actions')) {
                const [provider, messageId, actionKey, actionType, requestHash, token, createdAt, updatedAt,
                  eventProvider, eventId, eventClaimToken] = args;
                const key = [provider, messageId, actionKey].join(':');
                const parent = events.get(eventKey(eventProvider, eventId));
                if (!parent || parent.status !== 'PROCESSING' ||
                    parent.processing_token !== eventClaimToken || actions.has(key)) {
                  return { success: true, meta: { changes: 0 } };
                }
                actions.set(key, { provider, message_id: messageId, action_key: actionKey,
                  action_type: actionType, request_hash: requestHash, status: 'PROCESSING',
                  processing_token: token, created_at: createdAt, updated_at: updatedAt });
                return { success: true, meta: { changes: 1 } };
              }
              if (query.includes("UPDATE whatsapp_inbound_actions SET status='COMPLETED'")) {
                const [providerReference, completedAt, updatedAt, provider, messageId, actionKey, token] = args;
                const row = actions.get([provider, messageId, actionKey].join(':'));
                if (row?.status === 'PROCESSING' && row.processing_token === token) {
                  Object.assign(row, { status: 'COMPLETED', processing_token: null,
                    provider_reference: providerReference, completed_at: completedAt, updated_at: updatedAt });
                  return { success: true, meta: { changes: 1 } };
                }
                return { success: true, meta: { changes: 0 } };
              }
              if (query.includes("UPDATE whatsapp_inbound_actions SET status='UNCERTAIN'")) {
                const [errorCode, updatedAt, provider, messageId, actionKey, token] = args;
                const row = actions.get([provider, messageId, actionKey].join(':'));
                if (row?.status === 'PROCESSING' && row.processing_token === token) {
                  Object.assign(row, { status: 'UNCERTAIN', processing_token: null,
                    error_code: errorCode, updated_at: updatedAt });
                  return { success: true, meta: { changes: 1 } };
                }
                return { success: true, meta: { changes: 0 } };
              }
              if (query.startsWith('DELETE FROM whatsapp_inbound_events')) return { success: true, meta: { changes: 0 } };
              return { success: true, meta: { changes: 0 } };
            },
            async first() {
              if (query.includes('FROM whatsapp_inbound_events') && query.includes('COUNT(*)')) {
                const [provider, messageId] = args;
                return { count: [...actions.values()].filter(row => row.provider === provider && row.message_id === messageId).length };
              }
              if (query.includes('FROM whatsapp_inbound_actions') && query.includes('COUNT(*)')) {
                const [provider, messageId] = args;
                return { count: [...actions.values()].filter(row => row.provider === provider && row.message_id === messageId).length };
              }
              if (query.includes('FROM whatsapp_inbound_actions')) {
                const [provider, messageId, actionKey] = args;
                const row = actions.get([provider, messageId, actionKey].join(':'));
                return row ? { action_type: row.action_type, request_hash: row.request_hash,
                  status: row.status, provider_reference: row.provider_reference,
                  error_code: row.error_code, updated_at: row.updated_at } : null;
              }
              if (query.includes('FROM whatsapp_inbound_events')) {
                const [provider, messageId] = args;
                const row = events.get(eventKey(provider, messageId));
                if (!row) return null;
                if (query.includes('processing_phase')) return { provider: row.provider, message_id: row.message_id,
                  processing_token: row.processing_token, processing_phase: row.processing_phase,
                  recovery_attempts: row.recovery_attempts, payload_json: row.payload_json };
                return { status: row.status, processing_token: row.processing_token };
              }
              return null;
            },
            async all() {
              if (query.includes('FROM whatsapp_inbound_events')) {
                const [cutoff] = args;
                const results = [...events.values()].filter(row =>
                  ['PROCESSING','UNCERTAIN','RETRYABLE'].includes(row.status) &&
                  row.updated_at < cutoff && row.recovery_notified_at == null)
                  .sort((a,b) => a.updated_at - b.updated_at).slice(0,50)
                  .map(row => ({ provider: row.provider, message_id: row.message_id,
                    status: row.status, updated_at: row.updated_at, payload_json: row.payload_json }));
                return { results };
              }
              return { results: [] };
            }
          };
        }
      };
    }
  };
}

function coreRecoveryResponse(options, counter) {
  const message = String(options?.messages?.[1]?.content || 'hello mrAI');
  const system = String(options?.messages?.[0]?.content || '');
  const marker = 'Current active journey context (reference data only): ';
  const offset = system.lastIndexOf(marker);
  const contextLine = offset < 0 ? 'unknown' : system.slice(offset + marker.length).split(String.fromCharCode(10))[0].trim();
  const active = contextLine !== 'null';
  const tasks = active ? [] : [{
    taskId: 'recovery-clarification-task', intent: 'OTHER',
    evidence: [{ start: 0, end: message.length, text: message }],
    entities: [], missing: [], confidence: 0.99
  }];
  return { response: JSON.stringify({
    schemaVersion: '2.0', interpretationId: 'recovery-clarification-' + counter,
    language: 'en', tasks, journey: { disposition: active ? 'UNCLEAR' : 'NONE' }
  }) };
}

test('real Green-API webhook crash is recovered through the actual scheduled handler without a configured webhook token', async () => {
  const db = makeRecoveryD1();
  const usersKv = makeKv();
  const sessionsKv = makeKv();
  const sender = '27820000000';
  const messageId = 'real-webhook-recovery-no-token-1';
  let aiCalls = 0;
  const outbound = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : {};
    outbound.push({ url: String(url), body });
    return Response.json({ idMessage: 'mock-outbound-message' });
  };
  const env = {
    EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-inbound-recovery-encryption-secret',
    DB: db,
    USER_PASSPORT_DO: makeSenderNamespace(),
    USERS_KV: usersKv,
    SESSIONS_KV: sessionsKv,
    CATALOG_CACHE_KV: makeKv(),
    GREEN_API_INSTANCE_ID: 'test-instance',
    GREEN_API_TOKEN: 'test-api-token',
    GREEN_API_URL: 'https://green-api.example',
    // Deliberately no GREEN_API_WEBHOOK_TOKEN: this reproduces legacy live configuration.
    AI: { async run(_model, options) {
      aiCalls++;
      const message = options?.messages?.[1]?.content || 'hello mrAI';
      return coreRecoveryResponse(options, 'test');
    }}
  };
  // This durable row represents a Worker isolate interrupted after the inbound
  // claim committed but before the request could finish. The scheduler must replay
  // it through worker.fetch(), not through a test callback or a duplicate mock.
  const event = {
    provider: 'GREEN_API', message_id: messageId, received_at: Date.now() - 600000,
    status: 'PROCESSING', processing_token: 'original-inbound-claim',
    updated_at: 0,
    payload_json: JSON.stringify({ sender, messageText: 'hello mrAI', buttonPayload: null,
      location: null, receivedAt: Date.now() - 600000, replayableText: true }),
    processing_phase: 'SAFE_PREPARATION', recovery_attempts: 0, recovery_notified_at: null
  };
  db.events.set('GREEN_API:' + messageId, event);
  const scheduledCtx = { waitUntil() {} };

  try {
    await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() + 12345 }, env, scheduledCtx);

    assert.ok(aiCalls >= 1, 'recovery must re-enter the actual webhook and pass through Core intent interpretation');
    const callsAfterRecovery = aiCalls;
    assert.equal(event.status, 'COMPLETED', 'the recovered webhook must persist completion');
    assert.equal(event.recovery_attempts, 1);
    assert.equal(outbound.filter(item => item.url.includes('/sendMessage/')).length, 1,
      'the recovered webhook must produce one normal WhatsApp reply');
    assert.match(outbound.find(item => item.url.includes('/sendMessage/')).body.message, /what would you like me to do|more than one unfinished task/i);

    await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() + 23456 }, env, scheduledCtx);
    assert.equal(aiCalls, callsAfterRecovery, 'a later scheduled pass must not replay the completed event');
    assert.equal(outbound.filter(item => item.url.includes('/sendMessage/')).length, 1,
      'a later scheduled pass must not duplicate the reply');
  } finally {
    globalThis.fetch = originalFetch;
  }
});



const aiOk = (counter) => ({ async run(_model, input) { counter.n++; const message = String(input?.messages?.[1]?.content || 'hello mrAI'); const system = String(input?.messages?.[0]?.content || ''); const marker = 'Current active journey context (reference data only): '; const offset = system.lastIndexOf(marker); const contextJson = offset < 0 ? 'unknown' : system.slice(offset + marker.length).split(String.fromCharCode(10))[0].trim(); const hasActiveJourney = contextJson !== 'null'; const taskList = hasActiveJourney ? [] : [{ taskId:'task-1', intent:'OTHER', evidence:[{ start:0, end:message.length, text:message }], entities:[], missing:[], confidence:0.99 }]; return { response: JSON.stringify({ schemaVersion:'2.0', interpretationId:'recovery-test-' + counter.n, language:'en', tasks:taskList, journey: hasActiveJourney ? { disposition:'UNCLEAR' } : { disposition:'NONE' } }) }; } });
const hook = (id, text='hello mrAI') => new Request('https://w.example/api/v25/webhook/greenapi', { method:'POST', headers:{'Content-Type':'application/json'},
  body: JSON.stringify({ typeWebhook:'incomingMessageReceived', idMessage:id, senderData:{chatId:'27820000000@c.us'}, messageData:{typeMessage:'textMessage',textMessageData:{textMessage:text}} }) });
function setup() {
  const db = makeRecoveryD1(); const ai = { n: 0 }; const sent = [];
  const sessions = makeKv(); const get = sessions.get; let failNext = true;
  sessions.get = async k => { if (failNext) { failNext = false; throw new Error('SIMULATED_KV_OUTAGE'); } return get(k); };
  const env = { EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-inbound-recovery-encryption-secret', DB: db, USER_PASSPORT_DO: makeSenderNamespace(), USERS_KV: makeKv(), SESSIONS_KV: sessions, CATALOG_CACHE_KV: makeKv(),
    GREEN_API_INSTANCE_ID: 'i', GREEN_API_TOKEN: 't', GREEN_API_URL: 'https://g.example', AI: aiOk(ai) };
  return { db, ai, sent, env };
}
test('REAL: interrupted-before-side-effect webhook -> 503 RETRYABLE -> scheduled recovery replays via worker.fetch exactly once', async () => {
  const { db, ai, env } = setup(); const sent = []; const of = globalThis.fetch;
  globalThis.fetch = async (u, i = {}) => { sent.push({ u: String(u), b: i.body ? JSON.parse(i.body) : {} }); return Response.json({ idMessage: 'm' }); };
  const replies = () => sent.filter(x => x.u.includes('/sendMessage/'));
  try {
    const first = await worker.fetch(hook('rec-1'), env, { waitUntil() {} });
    const row = db.events.get('GREEN_API:rec-1');
    assert.equal(first.status, 503);
    assert.equal(row.status, 'RETRYABLE'); assert.equal(row.processing_phase, 'SAFE_PREPARATION');
    assert.equal(replies().length, 0, 'no reply may be sent before the interruption');
    assert.equal(ai.n, 0, 'interrupted before classification');
    row.updated_at = Date.now() - 10 * 60 * 1000; // age past recovery threshold
    await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, env, { waitUntil() {} });
    assert.equal(row.status, 'COMPLETED'); assert.equal(row.recovery_attempts, 1);
    assert.ok(ai.n >= 1, 'replay re-entered the real webhook and passed through Core intent interpretation');
    assert.equal(replies().length, 1);
    const after = ai.n;
    await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() + 1 }, env, { waitUntil() {} });
    assert.equal(ai.n, after, 'completed event never reprocessed'); assert.equal(replies().length, 1);
    const dup = await worker.fetch(hook('rec-1'), env, { waitUntil() {} });
    assert.equal(dup.status, 200); assert.equal(ai.n, after); assert.equal(replies().length, 1);
  } finally { globalThis.fetch = of; }
});
test('REAL: stale event whose phase is SIDE_EFFECT is never replayed; user told once; row UNCERTAIN', async () => {
  const { db, ai, env } = setup(); const sent = []; const of = globalThis.fetch;
  globalThis.fetch = async (u, i = {}) => { sent.push({ u: String(u), b: i.body ? JSON.parse(i.body) : {} }); return Response.json({ idMessage: 'm' }); };
  db.events.set('GREEN_API:rec-2', { provider: 'GREEN_API', message_id: 'rec-2', received_at: Date.now() - 600000, status: 'PROCESSING', processing_token: 'orig',
    updated_at: 0, payload_json: JSON.stringify({ sender: '27820000000', messageText: 'send invoice', receivedAt: Date.now() - 600000, replayableText: true }),
    processing_phase: 'SIDE_EFFECT', recovery_attempts: 0, recovery_notified_at: null });
  try {
    for (let i = 0; i < 2; i++) await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() + i }, env, { waitUntil() {} });
    const row = db.events.get('GREEN_API:rec-2');
    assert.equal(ai.n, 0, 'unsafe event must not re-enter the webhook');
    assert.equal(row.status, 'UNCERTAIN');
    const msgs = sent.filter(x => x.u.includes('/sendMessage/'));
    assert.equal(msgs.length, 1, 'exactly one recovery notice across two passes');
  } finally { globalThis.fetch = of; }
});

test('real webhook renews the sender lease during long processing so a second request cannot take over', async () => {
  const db = makeRecoveryD1();
  const sender = '27820000001';
  const usersKv = makeKv();
  const sessionsKv = makeKv();
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  const originalSetInterval = globalThis.setInterval;
  const originalClearInterval = globalThis.clearInterval;
  let now = originalNow();
  let heartbeat = null;
  let aiEnteredResolve;
  let releaseAi;
  const aiEntered = new Promise(resolve => { aiEnteredResolve = resolve; });
  const aiGate = new Promise(resolve => { releaseAi = resolve; });
  const outbound = [];
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : {};
    outbound.push({ url: String(url), body });
    return Response.json({ idMessage: 'mock-outbound-message' });
  };
  Date.now = () => now;
  globalThis.setInterval = (callback, delay) => {
    if (delay === 30000) heartbeat = callback;
    return { fakeInterval: delay };
  };
  globalThis.clearInterval = () => {};
  const env = {
    EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-inbound-recovery-encryption-secret',
    DB: db,
    USER_PASSPORT_DO: makeSenderNamespace(),
    USERS_KV: usersKv,
    SESSIONS_KV: sessionsKv,
    CATALOG_CACHE_KV: makeKv(),
    GREEN_API_WEBHOOK_TOKEN: 'test-webhook-token-long-enough-123456',
    GREEN_API_INSTANCE_ID: 'test-instance',
    GREEN_API_TOKEN: 'test-api-token',
    GREEN_API_URL: 'https://green-api.example',
    AI: { async run(_model, options) {
      aiEnteredResolve();
      await aiGate;
      const message = options?.messages?.[1]?.content || 'hello mrAI';
      return coreRecoveryResponse(options, 'test');
    }}
  };
  const makeRequest = id => new Request('https://worker.example/api/v25/webhook/greenapi', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-webhook-token-long-enough-123456' },
    body: JSON.stringify({
      typeWebhook: 'incomingMessageReceived', idMessage: id,
      senderData: { chatId: sender + '@c.us' },
      messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: 'hello mrAI' } }
    })
  });
  const ctx = { waitUntil() {} };

  try {
    const firstPromise = worker.fetch(makeRequest('long-live-request-1'), env, ctx);
    await aiEntered;
    assert.equal(typeof heartbeat, 'function', 'the live webhook must install its 30-second lease heartbeat');

    // Move beyond the original 90-second lease in three 40-second intervals.
    // Renew after each interval; without the Worker's heartbeat, the lease expires.
    for (let i = 0; i < 3; i++) {
      now += 40000;
      await heartbeat();
    }

    const second = await worker.fetch(makeRequest('long-live-request-2'), env, ctx);
    assert.equal(second.status, 503, 'a second real webhook from the same sender must remain blocked after 120 seconds');
    assert.match(await second.text(), /SENDER_SESSION_BUSY/);

    releaseAi();
    const first = await firstPromise;
    assert.equal(first.status, 200);
    assert.equal(db.events.get('GREEN_API:long-live-request-1')?.status, 'COMPLETED');
    assert.equal(db.events.has('GREEN_API:long-live-request-2'), false,
      'the blocked request must be rejected before it claims an inbound event');
  } finally {
    releaseAi?.();
    Date.now = originalNow;
    globalThis.setInterval = originalSetInterval;
    globalThis.clearInterval = originalClearInterval;
    globalThis.fetch = originalFetch;
  }
});


test('REAL Meta signed webhook recovery re-enters the authenticated webhook and completes exactly once', async () => {
  const db = makeRecoveryD1();
  const sender = '27820000002';
  const messageId = 'meta-recovery-signed-1';
  const appSecret = 'test-meta-app-secret-with-sufficient-entropy';
  const ai = { calls: 0 };
  const sent = [];
  const originalSend = WhatsAppTransportAdapter.prototype.sendTextMessage;
  const originalInteractiveSend = WhatsAppTransportAdapter.prototype.sendInteractiveMessage;
  WhatsAppTransportAdapter.prototype.sendTextMessage = async function (to, text) {
    sent.push({ to, text });
    return { success: true, to, type: 'TEXT', body: text };
  };
  WhatsAppTransportAdapter.prototype.sendInteractiveMessage = async function (to, payload) {
    sent.push({ to, text: payload?.text || '', payload });
    return { success: true, to, type: payload?.type || 'INTERACTIVE', payload };
  };
  const env = {
    EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-inbound-recovery-encryption-secret',
    DB: db,
    USER_PASSPORT_DO: makeSenderNamespace(),
    USERS_KV: makeKv(),
    SESSIONS_KV: makeKv(),
    CATALOG_CACHE_KV: makeKv(),
    META_APP_SECRET: appSecret,
    AI: { async run(_model, options) {
      ai.calls++;
      const message = options?.messages?.[1]?.content || 'hello mrAI';
      return coreRecoveryResponse(options, 'test');
    }}
  };
  const metaBody = {
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ value: { messages: [{
      id: messageId, from: sender, type: 'text', text: { body: 'hello mrAI' }
    }] } }] }]
  };
  const raw = JSON.stringify(metaBody);
  const badSignatureRequest = new Request('https://worker.example/api/v25/webhook/whatsapp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': 'sha256=' + '0'.repeat(64) },
    body: JSON.stringify({ ...metaBody, entry: [{ changes: [{ value: { messages: [{
      id: 'meta-invalid-signature', from: sender, type: 'text', text: { body: 'must not process' }
    }] } }] }] })
  });
  const event = {
    provider: 'META_WEBHOOK', message_id: messageId, received_at: Date.now() - 600000,
    status: 'PROCESSING', processing_token: 'original-meta-claim', updated_at: 0,
    payload_json: JSON.stringify({ sender, messageText: 'hello mrAI', buttonPayload: null,
      location: null, receivedAt: Date.now() - 600000, replayableText: true }),
    processing_phase: 'SAFE_PREPARATION', recovery_attempts: 0, recovery_notified_at: null
  };
  db.events.set('META_WEBHOOK:' + messageId, event);

  try {
    const rejected = await worker.fetch(badSignatureRequest, env, { waitUntil() {} });
    assert.equal(rejected.status, 401, 'unsigned or incorrectly signed Meta requests must be rejected');
    assert.equal(db.events.has('META_WEBHOOK:meta-invalid-signature'), false,
      'signature rejection must happen before durable event claim');

    await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() + 12345 }, env, { waitUntil() {} });

    assert.equal(event.status, 'COMPLETED', 'scheduler replay must pass Meta HMAC verification and complete through worker.fetch');
    assert.equal(event.recovery_attempts, 1);
    assert.ok(ai.calls >= 1, 'the recovered Meta webhook must pass through Core intent interpretation');
    assert.equal(sent.length, 1, 'signed recovery must send exactly one normal Meta WhatsApp reply');
    assert.equal(sent[0].to, sender);
    assert.match(sent[0].text, /what would you like me to do|more than one unfinished task/i);

    const callsAfterRecovery = ai.calls;
    await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() + 23456 }, env, { waitUntil() {} });
    assert.equal(ai.calls, callsAfterRecovery, 'completed Meta event must not be replayed again');
    assert.equal(sent.length, 1, 'completed Meta event must not send a duplicate reply');
  } finally {
    WhatsAppTransportAdapter.prototype.sendTextMessage = originalSend;
    WhatsAppTransportAdapter.prototype.sendInteractiveMessage = originalInteractiveSend;
  }
});


test('REAL: an inbound request whose sender lease was taken over cannot send a stale reply', async () => {
  const db = makeRecoveryD1();
  const nowReal = Date.now;
  const originalFetch = globalThis.fetch;
  let now = nowReal();
  let aiCalls = 0;
  let enterFirstAi;
  let releaseFirstAi;
  const firstAiEntered = new Promise(resolve => { enterFirstAi = resolve; });
  const firstAiGate = new Promise(resolve => { releaseFirstAi = resolve; });
  const outbound = [];
  Date.now = () => now;
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : {};
    outbound.push({ url: String(url), body });
    return Response.json({ idMessage: 'stale-lease-outbound-' + outbound.length });
  };
  const env = {
    EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-inbound-recovery-encryption-secret',
    DB: db,
    USER_PASSPORT_DO: makeSenderNamespace(),
    USERS_KV: makeKv(),
    SESSIONS_KV: makeKv(),
    CATALOG_CACHE_KV: makeKv(),
    GREEN_API_INSTANCE_ID: 'i',
    GREEN_API_TOKEN: 't',
    GREEN_API_URL: 'https://g.example',
    AI: { async run(_model, options) {
      aiCalls++;
      if (aiCalls === 1) {
        enterFirstAi();
        await firstAiGate;
      }
      const message = options?.messages?.[1]?.content || 'hello mrAI';
      return coreRecoveryResponse(options, 'test');
    }}
  };

  try {
    const firstPromise = worker.fetch(hook('stale-lease-first'), env, { waitUntil() {} });
    await firstAiEntered;

    // Simulate the first Worker becoming unresponsive long enough for its
    // 90-second lease to expire. Do not run its heartbeat renewal.
    now += 100000;
    const second = await worker.fetch(hook('stale-lease-second'), env, { waitUntil() {} });
    assert.equal(second.status, 200);
    assert.equal(outbound.filter(item => item.url.includes('/sendMessage/')).length, 1,
      'the new lease owner should send its reply');

    // The old Worker resumes after another request has acquired a higher fence.
    releaseFirstAi();
    await firstPromise;
    assert.equal(outbound.filter(item => item.url.includes('/sendMessage/')).length, 1,
      'the former lease owner must not send after ownership has changed');
    const staleEvent = db.events.get('GREEN_API:stale-lease-first');
    assert.equal(staleEvent?.processing_phase, 'SAFE_PREPARATION',
      'a request that lost sender ownership must not be recorded as having entered session mutation');
  } finally {
    releaseFirstAi?.();
    Date.now = nowReal;
    globalThis.fetch = originalFetch;
  }
});
