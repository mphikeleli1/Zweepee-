import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';

test('legacy Rule Book phrase handlers cannot discover or start a destination without Core authorization', () => {
  const engine = Object.create(WhatsAppSessionEngine.prototype);
  const session = {};

  for (const message of [
    'cancel my DSTV',
    'code 14 driver',
    "pay my daughter's school fees via EFT",
    'register my dog with Johannesburg'
  ]) {
    assert.equal(
      engine.processLegacyHeavyweightRuleBookRequest('test-user', message, session, {}),
      null,
      message + ' must not be routed by a legacy phrase matcher'
    );
  }
});

test('legacy guide dispatch rejects an unrecognised Core destination ID', () => {
  const engine = Object.create(WhatsAppSessionEngine.prototype);
  assert.equal(
    engine.processLegacyHeavyweightRuleBookRequest('test-user', 'anything', {}, {}, 'NOT_A_REGISTERED_DESTINATION'),
    null
  );
});

test('an active legacy guide cannot consume an answer without the exact Core interpretation', () => {
  const engine = Object.create(WhatsAppSessionEngine.prototype);
  const session = {
    heavyweightJourney: {
      destinationId: 'NSFAS',
      destinationLabel: 'NSFAS',
      stepIndex: 0,
      answers: {}
    }
  };

  const result = engine.processLegacyHeavyweightRuleBookRequest(
    'test-user', 'yes', session, {}
  );

  assert.match(result.text, /could not reliably interpret/i);
  assert.equal(session.heavyweightJourney.stepIndex, 0);
  assert.deepEqual(session.heavyweightJourney.answers, {});
});
