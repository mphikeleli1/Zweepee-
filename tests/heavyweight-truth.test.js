import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { processRound2RuleBookRequest } from '../src/whatsapp/round2Handlers.js';

test('housing intake never claims a filing or invented attorney match', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const result = engine.processHeavyweightRuleBookRequest('27820000000', 'My landlord refuses to fix the geyser and wants to keep my deposit', {}, {});
  assert.ok(result);
  assert.match(result.fetcherOutputOrGap, /not connected/i);
  assert.match(result.finalRenderText, /No complaint has been filed/i);
  assert.doesNotMatch(result.finalRenderText, /matched with \d+ verified|complaint.*prepared against landlord/i);
});

test('DHA critical-skills visa flow does not invent applicant facts or claim submission', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const result = engine.processHeavyweightRuleBookRequest('27820000000', 'I need a critical skills work visa', {}, {});
  assert.ok(result);
  assert.match(result.fetcherOutputOrGap, /not connected/i);
  assert.match(result.finalRenderText, /No visa application or appointment has been submitted or booked/i);
  assert.doesNotMatch(result.finalRenderText, /Software Engineer|NQF Level 8 evaluation pre-filled/i);
});

test('DHA birth-record correction does not claim DNA evidence or a filed amendment', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const result = engine.processHeavyweightRuleBookRequest('27820000000', 'I need a birth certificate amendment for paternity', {}, {});
  assert.ok(result);
  assert.match(result.fetcherOutputOrGap, /not connected/i);
  assert.match(result.finalRenderText, /No DHA form has been lodged/i);
  assert.match(result.finalRenderText, /none is attached or generated/i);
});

test('DHA deceased-estate flow does not claim official forms were generated or lodged', () => {
  const result = processRound2RuleBookRequest('27820000000', "Register my mother's death with Home Affairs and start the estate", {}, {}, null);
  assert.ok(result);
  assert.match(result.fetcherOutputOrGap, /not connected/i);
  assert.match(result.finalRenderText, /No death certificate, estate form, executor appointment or submission has been created or confirmed/i);
});
