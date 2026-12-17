import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeLegacyState, decodeLegacyState } from '../src/privacy/legacyStateCrypto.js';
import { EmploymentJourneyEngine } from '../src/employment/journeyEngine.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';

const secret = 'legacy-state-test-key-at-least-32-characters';

test('legacy state envelope encrypts at rest and binds purpose, actor, and record', async () => {
  const value = { cvAwaiting: true, draft: 'private candidate detail' };
  const options = { secret, purpose: 'test-purpose', actorId: 'actor-1', recordId: 'record-1' };
  const encrypted = await encodeLegacyState(value, options);
  assert.match(encrypted, /^enc:v1:/);
  assert.equal(encrypted.includes('private candidate detail'), false);
  assert.deepEqual((await decodeLegacyState(encrypted, options)).value, value);
  await assert.rejects(() => decodeLegacyState(encrypted, { ...options, actorId: 'actor-2' }), /DECRYPTION_FAILED/);
  await assert.rejects(() => decodeLegacyState(encrypted, { ...options, purpose: 'other-purpose' }), /DECRYPTION_FAILED/);
  await assert.rejects(() => decodeLegacyState(encrypted, { ...options, recordId: 'other-record' }), /DECRYPTION_FAILED/);
  const tampered = encrypted.slice(0, -2) + (encrypted.endsWith('aa') ? 'bb' : 'aa');
  await assert.rejects(() => decodeLegacyState(tampered, options), /DECRYPTION_FAILED/);
});

test('legacy JSON remains readable only during migration mode; required mode rejects downgrade', async () => {
  const legacy = JSON.stringify({ step: 'WORK_HISTORY', cvAwaiting: true });
  const decoded = await decodeLegacyState(legacy, { secret, purpose: 'p', actorId: 'a', recordId: 'r' });
  assert.equal(decoded.legacy, true);
  assert.equal(decoded.value.cvAwaiting, true);
  await assert.rejects(() => decodeLegacyState(legacy, {
    secret, purpose: 'p', actorId: 'a', recordId: 'r', required: true
  }), /PLAINTEXT_BLOCKED/);
  await assert.rejects(() => encodeLegacyState({ ok: true }, {
    required: true, purpose: 'p', actorId: 'a', recordId: 'r'
  }), /KEY_REQUIRED/);
});

test('WhatsApp session KV stores an encrypted snapshot and restores it', async () => {
  const values = new Map();
  const kv = {
    async get(key) { return values.get(key) ?? null; },
    async put(key, value) { values.set(key, value); }
  };
  const env = { LEGACY_STATE_ENCRYPTION_KEY: secret };
  const first = new WhatsAppSessionEngine(kv, null, null, null, env);
  const session = { waId: '27820000000', cvAwaiting: true, pendingApplicationPack: { candidateName: 'Private Name' } };
  await first.saveSession('27820000000', session);
  const raw = values.get('session:27820000000');
  assert.match(raw, /^enc:v1:/);
  assert.equal(raw.includes('Private Name'), false);
  const restarted = new WhatsAppSessionEngine(kv, null, null, null, env);
  const restored = await restarted.getSession('27820000000');
  assert.equal(restored.cvAwaiting, true);
  assert.deepEqual(restored.pendingApplicationPack, session.pendingApplicationPack);
});

test('employment journey D1 checkpoint is encrypted and restores through the journey API', async () => {
  let row = null;
  const db = {
    prepare(sql) {
      return { bind(...args) {
        return {
          async run() {
            if (/INSERT INTO mrai_journey_state/i.test(sql)) {
              row = { state_json: args[1], updated_at: args[2] };
              return { success: true, meta: { changes: 1 } };
            }
            return { success: true, meta: { changes: 1 } };
          },
          async first() {
            return /SELECT state_json, updated_at FROM mrai_journey_state/i.test(sql) ? row : null;
          }
        };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db, { stateEncryptionSecret: secret });
  const state = { cvAwaiting: true, pendingApplicationPack: { candidateName: 'Private Name' } };
  const saved = await engine.saveUniversalJourneyState('27820000001', state);
  assert.equal(saved.success, true);
  assert.match(row.state_json, /^enc:v1:/);
  assert.equal(row.state_json.includes('Private Name'), false);
  const restored = await engine.getUniversalJourneyState('27820000001');
  assert.equal(restored.state.cvAwaiting, true);
  assert.deepEqual(restored.state.pendingApplicationPack, state.pendingApplicationPack);
});

test('encrypted records fail closed when key is wrong or missing', async () => {
  const encrypted = await encodeLegacyState({ secret: 'value' }, {
    secret, purpose: 'p', actorId: 'a', recordId: 'r'
  });
  await assert.rejects(() => decodeLegacyState(encrypted, {
    secret: 'wrong-key-that-is-long-enough-for-testing', purpose: 'p', actorId: 'a', recordId: 'r'
  }), /DECRYPTION_FAILED/);
  await assert.rejects(() => decodeLegacyState(encrypted, {
    purpose: 'p', actorId: 'a', recordId: 'r'
  }), /KEY_MISSING_OR_WEAK/);
});
