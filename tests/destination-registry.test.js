import test from 'node:test';
import assert from 'node:assert/strict';
import { getDestination, listDestinations, resolveDestination } from '../src/lib/destinationRegistry.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';

test('destination registry exposes heavyweight South African service domains', () => {
  const ids = new Set(listDestinations().map((item) => item.id));
  for (const id of ['HOME_AFFAIRS', 'ACCOMMODATION', 'SASSA', 'NSFAS', 'SARS', 'CIPC', 'MUNICIPAL', 'TENDERS', 'EMPLOYMENT', 'TRAVEL', 'LEGAL', 'CCMA', 'HEALTH', 'AGRICULTURE']) {
    assert.ok(ids.has(id), `missing destination: ${id}`);
  }
});

test('destination resolver routes known intents deterministically', () => {
  assert.equal(resolveDestination('I need to renew my passport at Home Affairs')?.id, 'HOME_AFFAIRS');
  assert.equal(resolveDestination('My landlord refuses to return my rental deposit')?.id, 'ACCOMMODATION');
  assert.equal(resolveDestination('Help me apply for a SASSA child support grant')?.id, 'SASSA');
  assert.equal(resolveDestination('I need a SARS tax clearance certificate')?.id, 'SARS');
  assert.equal(resolveDestination('Find me a government tender')?.id, 'TENDERS');
});

test('destination metadata never implies an unconnected provider is live', () => {
  const dha = getDestination('HOME_AFFAIRS');
  assert.equal(dha.capability, 'PREPARATION_ONLY');
  assert.equal(dha.providerStatus, 'NOT_CONNECTED');
  const nsfas = getDestination('NSFAS');
  assert.equal(nsfas.capability, 'EXECUTABLE_RULEBOOK');
  assert.equal(nsfas.providerStatus, 'NO_EXTERNAL_SUBMISSION');
  assert.equal(resolveDestination('   '), null);
});

test('central heavyweight gate prevents legacy mock execution claims', () => {
  const engine = new WhatsAppSessionEngine();
  for (const request of [
    'I need a Home Affairs passport renewal',
    'My landlord is withholding my rental deposit',
    'Help me apply for a SASSA child support grant',
    'I need a SARS tax clearance certificate',
    'Find me a government tender'
  ]) {
    const result = engine.processHeavyweightRuleBookRequest('27820000000', request, {}, { name: 'Test' });
    assert.ok(result, request);
    assert.equal(result.sentinelPause, 'Y');
    assert.match(result.finalRenderText, /not live yet/);
    assert.match(result.fetcherOutputOrGap, /not connected/);
    assert.doesNotMatch(result.finalRenderText, /pre-filled|submitted|booked|approved|issued|ready for payment/i);
  }
});
