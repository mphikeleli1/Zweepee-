import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../src/worker.js';

function kv() {
  const values = new Map();
  return {
    async get(key) { return values.get(key) ?? null; },
    async put(key, value) { values.set(key, String(value)); },
    async delete(key) { values.delete(key); },
    async list() { return { keys: [] }; }
  };
}
function db() {
  const sqlSeen = [];
  return {
    sqlSeen,
    prepare(sql) {
      sqlSeen.push(sql);
      return { bind() {
        return {
          async run() { return { meta: { changes: 1 } }; },
          async first() { return null; },
          async all() { return { results: [] }; }
        };
      }};
    },
    async batch(statements) { return statements.map(() => ({ meta: { changes: 1 } })); }
  };
}

test('review probe: real signed WhatsApp webhook bypasses Core 2.0 for deterministic job request', async () => {
  const secret = 'review-probe-meta-app-secret';
  const payload = {
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'messages', value: { messages: [{
      from: '27820000000', id: 'wamid.review-probe-001',
      timestamp: String(Math.floor(Date.now() / 1000)),
      type: 'text', text: { body: 'Find me a job' }
    }] } }] }]
  };
  const raw = JSON.stringify(payload);
  const signature = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
  const database = db();
  let aiCalls = 0;
  const env = {
    DB: database, META_APP_SECRET: secret,
    AI: { async run() { aiCalls++; throw new Error('AI should be called for every free-form request'); } },
    USERS_KV: kv(), SESSIONS_KV: kv(), CATALOG_CACHE_KV: kv()
  };
  const request = new Request('https://mrai.test/api/v25/webhook/whatsapp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
    body: raw
  });
  const response = await worker.fetch(request, env, { waitUntil() {} });
  assert.equal(response.status, 200);
  assert.equal(aiCalls, 0, 'deterministic employment intent bypassed AI');
  assert.equal(database.sqlSeen.some(sql => /core_v2_(?:inbound_events|journeys|tasks)/.test(sql)), false,
    'production webhook did not use Core 2.0 persistence');
});
