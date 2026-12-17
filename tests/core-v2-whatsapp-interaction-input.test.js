import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCoreInterpretationInput } from '../src/core/transport/whatsappInteractionInput.js';

test('keeps ordinary user text unchanged for Core interpretation', () => {
  assert.equal(buildCoreInterpretationInput({ messageText: 'Find me a drone pilot job' }), 'Find me a drone pilot job');
});

test('converts button taps into interpretation input without granting approval', () => {
  const value = buildCoreInterpretationInput({ buttonPayload: 'confirm-order' });
  assert.match(value, /interactive WhatsApp option/);
  assert.match(value, /not.*permission/i);
});

test('converts location pins into interpretation input without granting approval and preserves captions', () => {
  const value = buildCoreInterpretationInput({ messageText: 'Please use this as my pickup point', location: { latitude: -26.1, longitude: 28.0, address: 'Sandton' } });
  assert.match(value, /Please use this as my pickup point/);
  assert.match(value, /location pin/);
  assert.match(value, /Sandton/);
  assert.match(value, /not approval/i);
});

test('keeps saved Google result selection evidence exact for Core and deterministic index validation', () => {
  assert.equal(buildCoreInterpretationInput({ messageText: '2', storedSelection: { index: 2, source: 'GMAIL' } }), '2');
  assert.equal(buildCoreInterpretationInput({ storedSelection: { index: 0, source: 'GMAIL' } }), '');
});

test('routes document metadata and its caption through Core interpretation input', () => {
  const value = buildCoreInterpretationInput({
    messageText: 'Please add this to my CV',
    media: { kind: 'document', fileName: 'resume.pdf', mimeType: 'application/pdf' }
  });
  assert.match(value, /Please add this to my CV/);
  assert.match(value, /WhatsApp document/);
  assert.match(value, /resume\.pdf/);
  assert.match(value, /application\/pdf/);
  assert.match(value, /not approval/i);
});

test('routes image metadata and caption through Core without losing the user request', () => {
  const value = buildCoreInterpretationInput({
    messageText: 'What is in this picture?',
    media: { kind: 'image', mimeType: 'image/jpeg' }
  });
  assert.match(value, /What is in this picture\?/);
  assert.match(value, /WhatsApp image/);
});

test('preserves audio captions and tells Core when voice transcription failed', () => {
  const value = buildCoreInterpretationInput({
    messageText: 'Please call me tomorrow',
    media: { kind: 'audio', transcriptionFailed: true }
  });
  assert.match(value, /Please call me tomorrow/);
  assert.match(value, /Voice transcription was unavailable/);
  assert.match(value, /do not invent what the audio contained/);
});
