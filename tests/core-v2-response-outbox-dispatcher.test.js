import test from 'node:test';
import assert from 'node:assert/strict';
import { createResponseOutboxDispatcher } from '../src/core/transport/responseOutboxDispatcher.js';

function fixture({ receipt = { success: true, messageId: 'provider-message-1' }, owner = async () => {} } = {}) {
  const calls = [];
  const item = { outbox_id: 'response-1' };
  const entry = { recipient: '27821234567', response_text: 'Your request is complete.' };
  const outbox = {
    async listPending(actorId, limit) { calls.push(['list', actorId, limit]); return { ok: true, items: [item] }; },
    async claim(id, now) { calls.push(['claim', id, now]); return { ok: true, token: 'claim-token', entry }; },
    async release(id, token, now) { calls.push(['release', id, token, now]); return { ok: true }; },
    async markSent(id, token, messageId, now) { calls.push(['sent', id, token, messageId, now]); return { ok: true }; },
    async markUncertain(id, token, now) { calls.push(['uncertain', id, token, now]); return { ok: true }; }
  };
  const dispatcher = createResponseOutboxDispatcher({
    responseOutbox: outbox,
    assertWriteOwnership: owner,
    async sendMessage(to, payload) { calls.push(['send', to, payload]); return receipt; }
  });
  return { dispatcher, calls };
}

test('dispatcher sends only a persisted response and marks its receipt sent', async () => {
  const { dispatcher, calls } = fixture();
  const result = await dispatcher.deliverPending('actor-1', { now: 500 });
  assert.equal(result.ok, true);
  assert.equal(result.outcomes[0].status, 'SENT');
  assert.equal(calls.filter((call) => call[0] === 'send').length, 1);
  assert.equal(calls.find((call) => call[0] === 'sent')[3], 'provider-message-1');
});

test('ambiguous provider result becomes uncertain and is never retried by dispatcher', async () => {
  const { dispatcher, calls } = fixture({ receipt: null });
  const result = await dispatcher.deliverPending('actor-1', { now: 500 });
  assert.equal(result.ok, false);
  assert.equal(result.outcomes[0].code, 'RESPONSE_DELIVERY_UNCERTAIN');
  assert.equal(calls.filter((call) => call[0] === 'send').length, 1);
  assert.equal(calls.filter((call) => call[0] === 'uncertain').length, 1);
  assert.equal(calls.filter((call) => call[0] === 'sent').length, 0);
});

test('ownership loss after claim but before send safely releases the outbox entry', async () => {
  let checks = 0;
  let sends = 0;
  const { dispatcher, calls } = fixture({
    owner: async () => { checks += 1; if (checks === 2) throw new Error('lost'); }
  });
  const result = await dispatcher.deliverPending('actor-1', { now: 500 });
  assert.equal(result.ok, false);
  assert.equal(sends, 0);
  assert.equal(calls.some((call) => call[0] === 'send'), false);
  assert.equal(calls.filter((call) => call[0] === 'release').length, 1);
  assert.equal(calls.filter((call) => call[0] === 'uncertain').length, 0);
});

test('sender ownership is checked before a provider send', async () => {
  let sends = 0;
  const { dispatcher, calls } = fixture({ owner: async () => { throw new Error('lost'); } });
  const result = await dispatcher.deliverPending('actor-1', { now: 500 });
  assert.equal(result.ok, false);
  assert.equal(sends, 0);
  assert.equal(calls.some((call) => call[0] === 'send'), false);
  assert.equal(calls.some((call) => call[0] === 'claim'), false);
});
