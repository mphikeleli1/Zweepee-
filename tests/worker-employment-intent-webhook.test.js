import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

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

test('real Green-API Worker webhook clarifies unknown store request without advancing work-history interview', async () => {
  const sender = '27820000000';
  const key = `job_onboard:${sender}`;
  const originalState = {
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
  };
  const usersKv = makeKv({ [key]: JSON.stringify(originalState) });
  const sessionsKv = makeKv();
  const outbound = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : {};
    outbound.push({ url: String(url), body });
    return Response.json({ idMessage: 'mock-outbound-message' });
  };

  const aiResult = {
    language: 'en',
    tasks: [],
    active_journey_response: {
      is_answer: false,
      is_help_request: false,
      evidence: 'Get me kcf',
      answer_value: ''
    },
    clarifying_question: 'Do you mean a food order from a particular store? I do not recognise “kcf”. Which store did you mean?'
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
    AI: { run: async () => ({ response: JSON.stringify(aiResult) }) }
  };
  const payload = {
    typeWebhook: 'incomingMessageReceived',
    idMessage: 'integration-test-kcf-001',
    senderData: { chatId: `${sender}@c.us` },
    messageData: {
      typeMessage: 'textMessage',
      textMessageData: { textMessage: 'Get me kcf' }
    }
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

    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.success, true);
    assert.ok(result.screenResponse || outbound.length > 0, 'the Worker should produce a WhatsApp response');

    const savedState = JSON.parse(await usersKv.get(key));
    assert.deepEqual(savedState, originalState, 'the interview step, question index and every answer must remain unchanged');

    const textMessages = outbound.filter(item => item.url.includes('/sendMessage/'));
    assert.equal(textMessages.length, 1, 'the Worker should send one clarification, not execute an order');
    assert.match(textMessages[0].body.message, /kcf/i);
    assert.match(textMessages[0].body.message, /which store|store did you mean/i);
    assert.doesNotMatch(textMessages[0].body.message, /KFC order|your order has been placed/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
