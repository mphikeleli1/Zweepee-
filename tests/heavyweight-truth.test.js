import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { processRound2RuleBookRequest } from '../src/whatsapp/round2Handlers.js';

test('housing intake never claims a filing or invented attorney match', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const result = engine.processHeavyweightRuleBookRequest('27820000000', 'My landlord refuses to fix the geyser and wants to keep my deposit', {}, {});
  assert.ok(result);
  assert.match(result.fetcherOutputOrGap, /not connected/i);
  assert.match(result.finalRenderText, /No external action has been taken/i);
  assert.doesNotMatch(result.finalRenderText, /matched with \d+ verified|complaint.*prepared against landlord/i);
});

test('DHA critical-skills visa flow does not invent applicant facts or claim submission', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const result = engine.processHeavyweightRuleBookRequest('27820000000', 'I need a critical skills work visa', {}, {});
  assert.ok(result);
  assert.match(result.fetcherOutputOrGap, /not connected/i);
  assert.match(result.finalRenderText, /No external action has been taken/i);
  assert.doesNotMatch(result.finalRenderText, /Software Engineer|NQF Level 8 evaluation pre-filled/i);
});

test('DHA birth-record correction does not claim DNA evidence or a filed amendment', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const result = engine.processHeavyweightRuleBookRequest('27820000000', 'I need a birth certificate amendment for paternity', {}, {});
  assert.ok(result);
  assert.match(result.fetcherOutputOrGap, /not connected/i);
  assert.match(result.finalRenderText, /No external action has been taken/i);
  assert.doesNotMatch(result.finalRenderText, /DNA test.*completed|amendment.*lodged/i);
});

test('DHA deceased-estate flow does not claim official forms were generated or lodged', () => {
  const result = processRound2RuleBookRequest('27820000000', "Register my mother's death with Home Affairs and start the estate", {}, {}, null);
  assert.ok(result);
  assert.match(result.fetcherOutputOrGap, /not connected/i);
  assert.match(result.finalRenderText, /No death certificate, estate form, executor appointment or submission has been created or confirmed/i);
});


test('Home Affairs intake asks a service-specific question without collecting identity numbers', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const result = engine.processHeavyweightRuleBookRequest('27820000000', 'I need to renew my passport', {}, {});
  assert.match(result.finalRenderText, /passport, smart ID, birth certificate/i);
  assert.match(result.finalRenderText, /town or province/i);
  assert.doesNotMatch(result.finalRenderText, /send.*passport number/i);
});

test('Housing dispute intake gathers province, facts and evidence without claiming filing', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const result = engine.processHeavyweightRuleBookRequest('27820000000', 'My landlord is withholding my rental deposit', {}, {});
  assert.match(result.finalRenderText, /province and municipality/i);
  assert.match(result.finalRenderText, /lease, messages, payment proof/i);
  assert.match(result.finalRenderText, /No external action has been taken/i);
});

test('Accommodation booking intake requests dates and budget but never invents availability', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const result = engine.processHeavyweightRuleBookRequest('27820000000', 'I need a hotel booking', {}, {});
  assert.match(result.finalRenderText, /check-in and check-out dates/i);
  assert.match(result.finalRenderText, /Live property availability and booking are not connected/i);
});


for (const [request, expected, officialDomain] of [
  ['I need help with my SASSA disability grant review', /grant type|review/i, 'services.sassa.gov.za'],
  ['Help with my SARS VAT return', /VAT|tax/i, 'sars.gov.za'],
  ['My company CIPC annual returns are overdue', /annual returns|beneficial ownership/i, 'cipc.co.za'],
  ['I want to dispute my municipal water bill', /municipality|water/i, 'gov.za'],
  ['Help me find government tenders for plumbing', /tenders|supplier/i, 'etenders.gov.za']
]) {
  test(`heavyweight guide for ${request} includes an official route and safe preparation`, () => {
    const engine = new WhatsAppSessionEngine(null, null, null, null, {});
    const result = engine.processHeavyweightRuleBookRequest('27820000000', request, {}, {});
    assert.ok(result);
    assert.match(result.fetcherOutputOrGap, /Provider connection is not live/i);
    assert.match(result.finalRenderText, new RegExp(officialDomain.replace('.', '\\.')));
    assert.match(result.finalRenderText, /Preparation checklist/i);
    assert.match(result.finalRenderText, /Do not send|Never share/i);
    assert.match(result.finalRenderText, /No external action has been taken/i);
  });
}
