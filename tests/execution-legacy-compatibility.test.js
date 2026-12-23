import test from 'node:test';
import assert from 'node:assert/strict';
import { ConnectorRegistry, ExecutionService, MemoryExecutionStore } from '../src/execution/index.js';
import { D1ExecutionStore } from '../src/execution/d1Store.js';

const SECRET = 'legacy-provider-callback-secret-with-enough-length';

async function signedCallback(overrides = {}) {
  const input = {
    executionId: 'exec_legacy_123',
    providerId: 'SARS_EFILING_PARTNER',
    providerReference: 'SARS-REF-123',
    confirmedAt: '2026-12-23T05:00:00.000Z',
    sourceUrl: 'https://www.sars.gov.za/receipt',
    sentAt: '2026-12-23T05:00:30.000Z',
    ...overrides
  };
  const signed = [
    input.executionId, input.providerId, input.providerReference,
    input.confirmedAt, input.sourceUrl, input.sentAt
  ].join('|');
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signed));
  input.signature = [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return input;
}

function serviceWithStore(store) {
  return new ExecutionService({
    registry: new ConnectorRegistry(),
    store,
    clock: () => '2026-12-23T05:01:00.000Z'
  });
}

test('Core verifies the legacy callback signature before invoking the compatibility store', async () => {
  const calls = [];
  const store = {
    async confirmLegacyProviderEvidence(input, now) {
      calls.push({ input, now });
      return { success: true, status: 'COMPLETED', providerReference: input.providerReference };
    }
  };
  const service = serviceWithStore(store);
  const callback = await signedCallback();
  const result = await service.confirmLegacyProviderEvidence(callback, SECRET);
  assert.equal(result.status, 'COMPLETED');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].input.executionId, 'exec_legacy_123');
  assert.equal(calls[0].now, '2026-12-23T05:01:00.000Z');
});

test('Core rejects stale, malformed, tampered and mismatched legacy callbacks without store writes', async () => {
  const calls = [];
  const service = serviceWithStore({
    async confirmLegacyProviderEvidence(input) {
      calls.push(input);
      return { success: true, status: 'COMPLETED' };
    }
  });
  const valid = await signedCallback();
  assert.equal((await service.confirmLegacyProviderEvidence({ ...valid, signature: '0'.repeat(64) }, SECRET)).status, 'INVALID_CALLBACK_SIGNATURE');
  assert.equal((await service.confirmLegacyProviderEvidence(await signedCallback({ sentAt: '2026-12-23T04:00:00.000Z' }), SECRET)).status, 'INVALID_CALLBACK');
  assert.equal((await service.confirmLegacyProviderEvidence(await signedCallback({ sourceUrl: 'http://sars.example/receipt' }), SECRET)).status, 'INVALID_CALLBACK');
  assert.equal((await service.confirmLegacyProviderEvidence(valid, '')).status, 'CALLBACK_SECRET_NOT_CONFIGURED');
  assert.equal(calls.length, 0);
});

test('Core reports unavailable compatibility storage instead of accepting callback without persistence', async () => {
  const service = serviceWithStore(new MemoryExecutionStore());
  const result = await service.confirmLegacyProviderEvidence(await signedCallback(), SECRET);
  assert.equal(result.status, 'LEGACY_COMPATIBILITY_STORE_UNAVAILABLE');
});

test('D1 compatibility store atomically confirms only matching legacy portal references', async () => {
  const calls = [];
  const row = { status: 'USER_REPORTED_SUBMISSION', user_reported_reference: 'SARS-REF-123' };
  const db = {
    prepare(sql) {
      return { bind(...args) {
        return {
          first: async () => { calls.push({ kind: 'first', sql, args }); return row; },
          run: async () => { calls.push({ kind: 'run', sql, args }); return { meta: { changes: 1 } }; }
        };
      }};
    }
  };
  const store = new D1ExecutionStore(db, 'test-execution-encryption-secret-more-than-32-chars');
  const mismatch = await store.confirmLegacyProviderEvidence({
    executionId: 'exec_legacy_123', providerId: 'SARS_EFILING_PARTNER',
    providerReference: 'WRONG-REF', confirmedAt: '2026-12-23T05:00:00.000Z',
    sourceUrl: 'https://www.sars.gov.za/receipt'
  }, '2026-12-23T05:01:00.000Z');
  assert.equal(mismatch.status, 'PROVIDER_REFERENCE_MISMATCH');
  assert.equal(calls.length, 1);

  const confirmed = await store.confirmLegacyProviderEvidence({
    executionId: 'exec_legacy_123', providerId: 'SARS_EFILING_PARTNER',
    providerReference: 'SARS-REF-123', confirmedAt: '2026-12-23T05:00:00.000Z',
    sourceUrl: 'https://www.sars.gov.za/receipt'
  }, '2026-12-23T05:01:00.000Z');
  assert.equal(confirmed.status, 'COMPLETED');
  assert.equal(calls.filter((call) => call.kind === 'run').length, 1);
  assert.match(calls.find((call) => call.kind === 'run').sql, /WHERE execution_id=\? AND status IN/);
});
