import test from 'node:test';
import assert from 'node:assert/strict';
import { createWhatsAppCoreBridge } from '../src/core/transport/whatsappCoreBridge.js';

const base = {
  provider: 'GREEN_API',
  eventId: 'provider-event-001',
  actorId: '27821234567',
  receivedAt: 1760000000000
};

test('WhatsApp Core bridge preserves provider identity and sends text to the universal Core gate', async () => {
  let received;
  const bridge = createWhatsAppCoreBridge({
    runtime: {
      async coordinateInboundEnvelope(input) {
        received = input;
        return { ok: true, outcome: 'CORE_ACCEPTED' };
      }
    }
  });
  const result = await bridge.handle({ ...base, messageText: 'Get me KFC' });
  assert.equal(result.ok, true);
  assert.equal(received.envelope.provider, base.provider);
  assert.equal(received.envelope.eventId, base.eventId);
  assert.equal(received.envelope.actorId, base.actorId);
  assert.equal(received.envelope.content.type, 'TEXT');
  assert.equal(received.envelope.content.text, 'Get me KFC');
});

test('WhatsApp Core bridge preserves typed button, location and media references', async () => {
  const received = [];
  const bridge = createWhatsAppCoreBridge({
    runtime: {
      async coordinateInboundEnvelope(input) {
        received.push(input.envelope);
        return { ok: true };
      }
    }
  });
  await bridge.handle({ ...base, eventId: 'button-1', buttonPayload: 'CONFIRM_BASKET' });
  await bridge.handle({ ...base, eventId: 'location-1', location: { latitude: -26.1, longitude: 28.0 } });
  await bridge.handle({
    ...base, eventId: 'audio-1', mediaRef: 'media://opaque/123',
    mediaKind: 'audio', mimeType: 'audio/ogg'
  });
  assert.deepEqual(received.map((item) => item.content.type), ['BUTTON', 'LOCATION', 'AUDIO']);
  assert.equal(received[0].content.buttonId, 'CONFIRM_BASKET');
  assert.equal(received[1].content.latitude, -26.1);
  assert.equal(received[2].content.mediaRef, 'media://opaque/123');
});

test('WhatsApp Core bridge preserves voice transcript modality', async () => {
  let received;
  const bridge = createWhatsAppCoreBridge({
    runtime: { async coordinateInboundEnvelope(input) { received = input; return { ok: true }; } }
  });
  await bridge.handle({
    ...base, messageText: 'Prepare my report', inputModality: 'VOICE_TRANSCRIPT'
  });
  assert.equal(received.envelope.inputModality, 'VOICE_TRANSCRIPT');
  assert.equal(received.envelope.content.text, 'Prepare my report');
});

test('WhatsApp Core bridge checks sender fencing before Core state mutation', async () => {
  let coreCalls = 0;
  const bridge = createWhatsAppCoreBridge({
    runtime: { async coordinateInboundEnvelope() { coreCalls++; return { ok: true }; } },
    async assertWriteOwnership() { throw new Error('fence lost'); }
  });
  const result = await bridge.handle({ ...base, messageText: 'Find me work' });
  assert.equal(result.code, 'WHATSAPP_SENDER_OWNERSHIP_LOST');
  assert.equal(result.retrySafe, true);
  assert.equal(coreCalls, 0);
});

test('WhatsApp Core bridge rejects malformed provider events without invoking Core', async () => {
  let coreCalls = 0;
  const bridge = createWhatsAppCoreBridge({
    runtime: { async coordinateInboundEnvelope() { coreCalls++; return { ok: true }; } }
  });
  const result = await bridge.handle({ ...base, eventId: '', messageText: 'hello' });
  assert.equal(result.ok, false);
  assert.equal(coreCalls, 0);
});


test('WhatsApp Core bridge forwards the existing Worker claim token unchanged', async () => {
  let received;
  const bridge = createWhatsAppCoreBridge({
    runtime: {
      async coordinateInboundEnvelope(input) {
        received = input;
        return { ok: true };
      }
    }
  });
  await bridge.handle({
    ...base,
    messageText: 'I need help',
    workerClaimToken: 'worker_claim_token_123456'
  });
  assert.equal(received.workerClaimToken, 'worker_claim_token_123456');
});
