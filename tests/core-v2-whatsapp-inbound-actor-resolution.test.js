import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1WhatsAppActorLinkStore } from '../src/core/identity/d1WhatsAppActorLinkStore.js';

function fakeDb(event, linkedActor = null, metaProof = null) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              calls.push({ sql, args });
              if (sql.includes('SELECT actor_id, identity_verified')) return event;
              if (sql.includes('FROM core_v2_whatsapp_actor_links')) return linkedActor ? { actor_id: linkedActor } : null;
              if (sql.includes("provider='META_WEBHOOK'")) return metaProof;
              return null;
            }
          };
        }
      };
    },
    async batch() { return []; }
  };
}

test('a signed Meta inbound event resolves to its canonical phone actor', async () => {
  const db = fakeDb({ actor_id: '27820000000', identity_verified: 1, received_at: 1700000000000 });
  const store = createD1WhatsAppActorLinkStore(db);
  const result = await store.resolveActorForInbound({
    provider: 'META_WEBHOOK',
    messageId: 'meta-event-1',
    processingToken: 'worker_claim_token_123456',
    senderAddress: '27820000000',
    now: 1700000000000
  });
  assert.equal(result.ok, true);
  assert.equal(result.actorId, '27820000000');
  assert.equal(result.canonicalPhoneActor, true);
  assert.equal(result.linked, false);
  assert.equal(result.verified, true);
  assert.equal(result.channel, 'WHATSAPP');
  assert.equal(result.identityVersion, '1700000000000');
  assert.equal(result.address, '27820000000@c.us');
  assert.equal(db.calls.length, 1);
});

test('a Green-API inbound event resolves to the canonical phone actor without a prior link', async () => {
  const db = fakeDb({ actor_id: '27820000000', identity_verified: 1, received_at: 1700000000000 });
  const store = createD1WhatsAppActorLinkStore(db);
  const result = await store.resolveActorForInbound({
    provider: 'GREEN_API',
    messageId: 'green-event-1',
    processingToken: 'worker_claim_token_123456',
    senderAddress: '27820000000@c.us',
    now: 1700000000000
  });
  assert.equal(result.ok, true);
  assert.equal(result.actorId, '27820000000');
  assert.equal(result.canonicalPhoneActor, true);
  assert.equal(result.linked, false);
  assert.equal(result.verified, true);
  assert.equal(result.identityVersion, '1700000000000');
  assert.equal(result.address, '27820000000@c.us');
  assert.equal(db.calls.length, 2);
});


test('a verified Green-API sender inherits only its matching explicit actor link', async () => {
  const db = fakeDb({ actor_id: '27820000000', identity_verified: 1, received_at: 1700000000000 }, 'actor:linked-7');
  const store = createD1WhatsAppActorLinkStore(db);
  const result = await store.resolveActorForInbound({
    provider: 'GREEN_API',
    messageId: 'green-linked-event',
    processingToken: 'worker_claim_token_123456',
    senderAddress: '27820000000@c.us',
    now: 1700000000000
  });
  assert.equal(result.ok, true);
  assert.equal(result.actorId, 'actor:linked-7');
  assert.equal(result.linked, true);
  assert.equal(result.canonicalPhoneActor, false);
});

test('a verified Meta canonical actor resolves only from its own completed fenced event', async () => {
  const db = fakeDb(null, null, {
    verified_sender: '27820000000',
    proof_received_at: 1700000000000
  });
  const store = createD1WhatsAppActorLinkStore(db);
  const result = await store.resolveRecipient({
    actorId: '27820000000',
    now: 1700000000100
  });

  assert.deepEqual(result, {
    ok: true,
    actorId: '27820000000',
    provider: 'META_WEBHOOK',
    channel: 'WHATSAPP',
    verified: true,
    active: true,
    identityVersion: '1700000000000',
    address: '27820000000@c.us'
  });
  assert.equal(db.calls.length, 2);
  assert.match(db.calls[1].sql, /core_actor_id=\? AND actor_id=\?/);
});

test('unverified or mismatched inbound sender proof is rejected for both providers', async () => {
  for (const provider of ['GREEN_API', 'META_WEBHOOK']) {
    const db = fakeDb({ actor_id: '27820000000', identity_verified: 0 });
    const store = createD1WhatsAppActorLinkStore(db);
    const result = await store.resolveActorForInbound({
      provider,
      messageId: 'event-1',
      processingToken: 'worker_claim_token_123456',
      senderAddress: '27820000000',
      now: 1700000000000
    });
    assert.equal(result.code, 'WHATSAPP_INBOUND_IDENTITY_NOT_VERIFIED');
  }
});
