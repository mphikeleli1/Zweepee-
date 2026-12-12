import test from 'node:test';
import assert from 'node:assert/strict';
import './legacy-session-test-adapter.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';

test('text-only camera requests never fabricate captured or stored evidence', async () => {
  const engine = new WhatsAppSessionEngine();
  engine.inMemorySessions.set('session:27820000000', {
    waId: '27820000000',
    step: 'AWAITING_CAMERA_CAPTURE',
    cart: [],
    selectedStore: null,
    deliveryQuote: null,
    transaction: null
  });

  const result = await engine.handleIncomingMessage('27820000000', 'photo proof');

  assert.match(result.text, /attach the original photo/i);
  assert.doesNotMatch(result.text, /court-ready|hash-stamped|WORM|geo-tagged.*secured/i);
  assert.equal(engine.inMemorySessions.get('session:27820000000').step, 'STATE_IDLE');
});
