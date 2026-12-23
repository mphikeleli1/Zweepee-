import test from 'node:test';
import assert from 'node:assert/strict';
import { createResponseOutboxDispatcher } from '../src/core/transport/responseOutboxDispatcher.js';

function makeOutbox(entry) {
  const state = { status:'PENDING', token:null, claims:0, sent:0, uncertain:0, released:0 };
  return {
    state,
    async listPending(actorId) {
      assert.equal(actorId, 'actor-1');
      return state.status === 'PENDING' ? { ok:true, items:[{ outbox_id:'outbox-1' }] } : { ok:true, items:[] };
    },
    async claim(id) {
      assert.equal(id, 'outbox-1');
      if (state.status !== 'PENDING') return { ok:false, code:'NOT_CLAIMABLE' };
      state.claims += 1;
      state.status = 'SENDING';
      state.token = 'claim-1';
      return { ok:true, token:state.token, entry };
    },
    async markSent(id, token, messageId) {
      assert.equal(id, 'outbox-1');
      assert.equal(token, 'claim-1');
      state.sent += 1;
      state.status = 'SENT';
      state.messageId = messageId;
      return { ok:true };
    },
    async markUncertain(id, token) {
      assert.equal(id, 'outbox-1');
      assert.equal(token, 'claim-1');
      state.uncertain += 1;
      state.status = 'UNCERTAIN';
      return { ok:true };
    },
    async release() { state.released += 1; return { ok:true }; }
  };
}

test('government portal WhatsApp outbox delivers the private handoff body once and marks it sent', async () => {
  const outbox = makeOutbox({
    recipient:'27820000000',
    response_text:'Your private official portal session is ready. Do not forward its link. mrAI has not submitted your application.'
  });
  const sends = [];
  const dispatcher = createResponseOutboxDispatcher({
    responseOutbox:outbox,
    sendMessage:async (recipient, message) => {
      sends.push({ recipient, message });
      return { success:true, messageId:'wa-message-1' };
    }
  });
  const result = await dispatcher.deliverPending('actor-1', { now:1000 });
  assert.equal(result.ok, true);
  assert.equal(outbox.state.status, 'SENT');
  assert.equal(outbox.state.sent, 1);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].recipient, '27820000000');
  assert.match(sends[0].message.text, /mrAI has not submitted/);
});

test('uncertain WhatsApp handoff delivery is terminal and is never automatically resent', async () => {
  const outbox = makeOutbox({
    recipient:'27820000000',
    response_text:'Private government portal link.'
  });
  let attempts = 0;
  const dispatcher = createResponseOutboxDispatcher({
    responseOutbox:outbox,
    sendMessage:async () => {
      attempts += 1;
      throw new Error('provider timeout after request');
    }
  });
  const first = await dispatcher.deliverPending('actor-1', { now:1000 });
  const second = await dispatcher.deliverPending('actor-1', { now:2000 });
  assert.equal(first.ok, false);
  assert.equal(first.outcomes[0].code, 'RESPONSE_DELIVERY_UNCERTAIN');
  assert.equal(second.ok, true);
  assert.equal(attempts, 1);
  assert.equal(outbox.state.uncertain, 1);
  assert.equal(outbox.state.claims, 1);
});

test('WhatsApp handoff delivery stops if sender ownership is lost before provider send', async () => {
  const outbox = makeOutbox({
    recipient:'27820000000',
    response_text:'Private government portal link.'
  });
  let checks = 0;
  let sends = 0;
  const dispatcher = createResponseOutboxDispatcher({
    responseOutbox:outbox,
    assertWriteOwnership:async () => {
      checks += 1;
      if (checks === 2) throw new Error('sender lock lost');
    },
    sendMessage:async () => { sends += 1; return { success:true }; }
  });
  const result = await dispatcher.deliverPending('actor-1', { now:1000 });
  assert.equal(result.ok, false);
  assert.equal(result.outcomes[0].code, 'SENDER_OWNERSHIP_LOST');
  assert.equal(sends, 0);
  assert.equal(outbox.state.released, 1);
});
