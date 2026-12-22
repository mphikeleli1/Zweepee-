import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCoreInboundEnvelope,
  createWhatsAppCoreInboundEnvelope
} from '../src/core/transport/inboundEnvelope.js';

const base = {
  provider: 'GREEN_API',
  eventId: 'provider-event-123',
  actorId: '27821234567',
  receivedAt: 1797420000000
};

test('normalizes text while retaining stable provider identity', () => {
  const result = createWhatsAppCoreInboundEnvelope({ ...base, messageText: '  Find me a job  ' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.content, { type: 'TEXT', text: 'Find me a job' });
  assert.equal(result.value.eventId, base.eventId);
  assert.equal(result.value.actorId, base.actorId);
  assert.equal(result.value.provider, base.provider);
  assert.equal(result.value.authenticatedRecipientPhone, null);
});

test('preserves whether a message was typed or transcribed from a voice note', () => {
  const typed = createWhatsAppCoreInboundEnvelope({ ...base, messageText: 'Review this report' });
  const voice = createWhatsAppCoreInboundEnvelope({
    ...base, messageText: 'Review this report', inputModality: 'VOICE_TRANSCRIPT'
  });
  assert.equal(typed.value.inputModality, 'TEXT');
  assert.equal(voice.value.inputModality, 'VOICE_TRANSCRIPT');
  assert.equal(voice.value.content.text, 'Review this report');
  const invalid = createWhatsAppCoreInboundEnvelope({
    ...base, messageText: 'Review this report', inputModality: 'UNTRUSTED'
  });
  assert.equal(invalid.code, 'INBOUND_INPUT_MODALITY_INVALID');
});

test('preserves button and location events as typed content rather than flattening them to text', () => {
  const button = createWhatsAppCoreInboundEnvelope({ ...base, buttonPayload: 'confirm-order' });
  assert.deepEqual(button.value.content, { type: 'BUTTON', buttonId: 'confirm-order', title: null });
  const location = createWhatsAppCoreInboundEnvelope({
    ...base, location: { latitude: -26.1, longitude: 28.0, name: 'Home', address: 'Sandton' }
  });
  assert.equal(location.value.content.type, 'LOCATION');
  assert.equal(location.value.content.latitude, -26.1);
  assert.equal(location.value.content.longitude, 28);
});

test('represents voice notes and documents by opaque references, never binary payloads', () => {
  const audio = createWhatsAppCoreInboundEnvelope({
    ...base, mediaRef: 'private-object://audio/abc', mediaKind: 'audio',
    mimeType: 'audio/ogg', durationSeconds: 18
  });
  assert.equal(audio.value.content.type, 'AUDIO');
  assert.equal(audio.value.content.mediaRef, 'private-object://audio/abc');
  assert.equal(Object.hasOwn(audio.value.content, 'bytes'), false);
  const document = createWhatsAppCoreInboundEnvelope({
    ...base, mediaRef: 'private-object://docs/cv', mediaKind: 'document',
    mimeType: 'application/pdf', fileName: 'cv.pdf'
  });
  assert.equal(document.value.content.type, 'DOCUMENT');
  assert.equal(document.value.content.fileName, 'cv.pdf');
});

test('rejects missing or oversized provider identity and malformed typed content', () => {
  assert.equal(createCoreInboundEnvelope({ ...base, eventId: '', content: { type: 'TEXT', text: 'Hi' } }).code,
    'INBOUND_EVENT_ID_INVALID');
  assert.equal(createCoreInboundEnvelope({ ...base, provider: 'UNKNOWN', content: { type: 'TEXT', text: 'Hi' } }).code,
    'INBOUND_PROVIDER_INVALID');
  assert.equal(createCoreInboundEnvelope({ ...base, content: { type: 'LOCATION', latitude: 120, longitude: 0 } }).code,
    'INBOUND_LOCATION_INVALID');
  assert.equal(createCoreInboundEnvelope({ ...base, content: { type: 'TEXT', text: '   ' } }).code,
    'INBOUND_TEXT_INVALID');
});

test('rejects raw media bytes and invalid duration rather than storing unsafe payloads', () => {
  const raw = createCoreInboundEnvelope({
    ...base, content: { type: 'AUDIO', mediaRef: 'x', bytes: 'base64-secret', durationSeconds: -1 }
  });
  assert.equal(raw.code, 'INBOUND_MEDIA_DURATION_INVALID');
  const noRef = createCoreInboundEnvelope({
    ...base, content: { type: 'DOCUMENT', fileName: 'cv.pdf' }
  });
  assert.equal(noRef.code, 'INBOUND_MEDIA_REFERENCE_INVALID');
});

test('retains only a normalized authenticated recipient supplied by the transport boundary', () => {
  const result = createWhatsAppCoreInboundEnvelope({
    ...base, messageText: 'hello', authenticatedRecipientPhone: '27821234567'
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.authenticatedRecipientPhone, '27821234567');
  const invalid = createWhatsAppCoreInboundEnvelope({
    ...base, messageText: 'hello', authenticatedRecipientPhone: 'not-a-phone'
  });
  assert.equal(invalid.code, 'INBOUND_AUTHENTICATED_RECIPIENT_INVALID');
});

test('does not invent an event ID when provider identity is absent', () => {
  const result = createWhatsAppCoreInboundEnvelope({
    ...base, eventId: null, messageText: 'hello'
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INBOUND_EVENT_ID_INVALID');
});
