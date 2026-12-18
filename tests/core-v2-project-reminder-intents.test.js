import test from 'node:test';
import assert from 'node:assert/strict';
import { CORE_INTENTS } from '../src/core/interpretation/schema.js';
import { ENTITY_SCHEMAS } from '../src/core/interpretation/entitySchemas.js';
import { buildCoreInterpretationMessages } from '../src/core/interpretation/interpreter.js';
import { DEFAULT_CAPABILITY_REGISTRY } from '../src/core/planning/capabilityRegistry.js';
import { getFeaturesForIntent } from '../src/core/planning/featureCatalog.js';

test('WhatsApp account-link and reminder-status intents are canonical, scoped and capability-mapped', () => {
  for (const intent of [
    'WHATSAPP_ACCOUNT_LINK', 'WHATSAPP_ACCOUNT_UNLINK', 'PROJECT_REMINDER_STATUS'
  ]) {
    assert.ok(CORE_INTENTS.includes(intent));
    assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent(intent)?.capabilityId, 'work.project-management');
    assert.ok(getFeaturesForIntent(intent).some(feature => feature.id === 'work.project_management'));
  }
  assert.deepEqual(ENTITY_SCHEMAS.WHATSAPP_ACCOUNT_LINK,
    ['project_id', 'actor_id', 'invitation_code']);
  assert.deepEqual(ENTITY_SCHEMAS.WHATSAPP_ACCOUNT_UNLINK, []);
  assert.deepEqual(ENTITY_SCHEMAS.PROJECT_REMINDER_STATUS, ['project_id']);
});

test('Core interpretation contract explains exact-code redemption and self-unlink boundaries', () => {
  const messages = buildCoreInterpretationMessages('Link my WhatsApp account', {});
  const system = messages.find(item => item.role === 'system')?.content || '';
  assert.match(system, /WHATSAPP_ACCOUNT_LINK/);
  assert.match(system, /WHATSAPP_ACCOUNT_UNLINK/);
  assert.match(system, /PROJECT_REMINDER_STATUS/);
  assert.match(system, /Never invent actor IDs, project IDs or codes/);
});
