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
  assert.equal((await service.confirmLegacyProviderEvidence(await signedCallback({ providerReference: 'REF|forged' }), SECRET)).status, 'INVALID_CALLBACK');
  assert.equal((await service.confirmLegacyProviderEvidence(await signedCallback({ sourceUrl: 'https://www.sars.gov.za/receipt|forged' }), SECRET)).status, 'INVALID_CALLBACK');
  assert.equal((await service.confirmLegacyProviderEvidence(await signedCallback({ confirmedAt: '2026-12-23T06:00:00.000Z' }), SECRET)).status, 'INVALID_CALLBACK');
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


test('Core D1 compatibility store owns legacy review queue and audited reconciliation', async () => {
  const calls = [];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        return {
          first: async () => {
            calls.push({ kind: 'first', sql, args });
            return { status: 'EXECUTION_UNCERTAIN', updated_at: '2026-12-23T04:50:00.000Z' };
          },
          all: async () => {
            calls.push({ kind: 'all', sql, args });
            return { results: [{ execution_id: 'exec_legacy_123', status: 'EXECUTION_UNCERTAIN' }] };
          },
          run: async () => {
            calls.push({ kind: 'run', sql, args });
            return { meta: { changes: 1 } };
          }
        };
      }};
    },
    async batch(statements) {
      calls.push({ kind: 'batch', statements: statements.length });
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  };
  const store = new D1ExecutionStore(db, 'test-execution-encryption-secret-more-than-32-chars');
  const queue = await store.listOperationalReviewQueue('2026-12-23T04:56:00.000Z');
  assert.equal(queue.legacy[0].execution_id, 'exec_legacy_123');
  assert.equal(calls.filter((call) => call.kind === 'all').length, 2);

  const result = await store.reconcileLegacyExecution({
    executionId: 'exec_legacy_123', resolution: 'COMPLETED', reviewer: 'operator-1',
    evidenceReference: 'provider-record-123', now: '2026-12-23T05:01:00.000Z',
    staleCutoff: '2026-12-23T04:56:00.000Z'
  });
  assert.equal(result.status, 'RESOLVED');
  assert.equal(result.targetState, 'COMPLETED');
  assert.equal(calls.filter((call) => call.kind === 'batch').length, 1);
  assert.equal(calls.find((call) => call.kind === 'batch').statements, 2);
});



test('Core owns universal operational reconciliation and requires an audit row in the same D1 batch', async () => {
  const batches = [];
  const db = {
    prepare(sql) {
      return { bind(...args) { return { sql, args }; } };
    },
    async batch(statements) {
      batches.push(statements);
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  };
  const store = new D1ExecutionStore(db, 'test-execution-encryption-secret-more-than-32-chars');
  const result = await store.reconcileUniversalExecution({
    executionId: 'exec_universal_123', resolution: 'COMPLETED',
    reviewer: 'reviewer-configured', evidenceReference: 'provider-record-456',
    now: '2026-12-23T05:02:00.000Z'
  });
  assert.equal(result.success, true);
  assert.equal(result.targetState, 'SUCCEEDED');
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 2);
  assert.match(batches[0][0].sql, /state='UNKNOWN'/);
  assert.doesNotMatch(batches[0][0].sql, /verified_at/);
  assert.match(batches[0][1].sql, /execution_operations_reconciliation_audit/);
});

test('Core rejects universal reconciliation when its audit insert did not occur', async () => {
  const db = {
    prepare(sql) { return { bind(...args) { return { sql, args }; } }; }; },
    async batch() { return [{ meta: { changes: 1 } }, { meta: { changes: 0 } }]; }
  };
  const store = new D1ExecutionStore(db, 'test-execution-encryption-secret-more-than-32-chars');
  const result = await store.reconcileUniversalExecution({
    executionId: 'exec_universal_123', resolution: 'REJECTED',
    reviewer: 'reviewer-configured', evidenceReference: 'provider-record-456',
    now: '2026-12-23T05:02:00.000Z'
  });
  assert.equal(result.success, false);
  assert.equal(result.status, 'RECONCILIATION_CONFLICT');
});

test('Core service validates universal reconciliation before calling the store', async () => {
  let called = false;
  const service = new ExecutionService({
    registry: new ConnectorRegistry(),
    store: { async reconcileUniversalExecution() { called = true; return { success: true }; } },
    clock: () => '2026-12-23T05:02:00.000Z'
  });
  const result = await service.reconcileUniversalExecution({
    executionId: 'exec_universal_123', resolution: 'COMPLETED',
    reviewer: 'reviewer-configured', evidenceReference: 'bad|evidence'
  });
  assert.equal(result.status, 'INVALID_RECONCILIATION_REQUEST');
  assert.equal(called, false);
});

test('Core records verified legacy completion telemetry without letting telemetry alter callback success', async () => {
  const events = [];
  const service = new ExecutionService({
    registry: new ConnectorRegistry(),
    store: {
      async confirmLegacyProviderEvidence(input) {
        return {
          success: true, status: 'COMPLETED', providerReference: input.providerReference,
          actorId: 'actor-1', destination: 'SARS', action: 'FILE_RETURN'
        };
      }
    },
    clock: () => '2026-12-23T05:01:00.000Z',
    outcomeObserver: { async recordOutcome(actorId, event) { events.push({ actorId, ...event }); } }
  });
  const result = await service.confirmLegacyProviderEvidence(await signedCallback(), SECRET);
  assert.equal(result.status, 'COMPLETED');
  assert.equal(events.length, 1);
  assert.equal(events[0].actorId, 'actor-1');
  assert.equal(events[0].outcome, 'VERIFIED_COMPLETION');
  assert.equal(events[0].verified, true);
});


test('Core owns legacy preparation, binds the payload hash, and normalises the authorised action', async () => {
  const { MemoryExecutionStore } = await import('../src/execution/index.js');
  const store = new MemoryExecutionStore();
  let prepared;
  store.prepareLegacyExecution = async (input) => { prepared = input; return { success: true, ...input }; };
  const service = new ExecutionService({
    registry: new ConnectorRegistry(), store,
    clock: () => '2026-12-23T05:01:00.000Z',
    idFactory: () => 'legacy-core-id'
  });
  const result = await service.prepare({
    actorId: 'actor-1', destination: 'HOME_AFFAIRS', action: 'SUBMIT_OR_LODGE',
    payload: { application: { type: 'ID' } }, summary: 'Prepared application'
  });
  assert.equal(result.success, true);
  assert.equal(prepared.executionId, 'exec_legacy-core-id');
  assert.equal(prepared.action, 'SUBMIT_APPLICATION');
  assert.match(prepared.payloadHash, /^[a-f0-9]{64}$/);
});

test('Core legacy approval uses direct provider first and only falls back to an authorised configured partner', async () => {
  const store = new MemoryExecutionStore();
  const row = {
    execution_id: 'exec_1', actor_id: 'actor-1', destination: 'HOME_AFFAIRS',
    action: 'SUBMIT_APPLICATION', status: 'AWAITING_APPROVAL',
    payload_json: JSON.stringify({ application: { type: 'ID' } }),
    payload_hash: await (async () => {
      const bytes = new TextEncoder().encode(JSON.stringify({ application: { type: 'ID' } }));
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    })(),
    expires_at: '2026-12-23T05:10:00.000Z'
  };
  let claimed = false, completed = false;
  store.getLegacyExecution = async (id, actor) => id === row.execution_id && actor === row.actor_id ? row : null;
  store.claimLegacyExecution = async () => { claimed = true; return true; };
  store.completeLegacyExecution = async () => { completed = true; return true; };
  store.setLegacyExecutionStatus = async () => true;
  const registry = new ConnectorRegistry();
  const partner = {
    destinations: new Set(['HOME_AFFAIRS']),
    async prepare() { return { preview: {}, operation: {} }; },
    async execute() { return { status: 'SUBMITTED', signedReceiptVerified: true, executionId: 'exec_1', providerReference: 'DHA-123' }; },
    async verify() { return { verified: true, evidence: { reference: 'DHA-123', confirmedAt: '2026-12-23T05:00:00.000Z', sourceUrl: 'https://example.gov.za/receipt' } }; }
  };
  let directCalled = false;
  const direct = {
    async prepare() { return { preview: {}, operation: {} }; },
    async execute() { directCalled = true; return { status: 'SUBMITTED', signedReceiptVerified: true, executionId: 'exec_1', providerReference: 'DHA-DIRECT-123' }; },
    async verify() { return { verified: true, evidence: { reference: 'DHA-DIRECT-123', confirmedAt: '2026-12-23T05:00:00.000Z', sourceUrl: 'https://example.gov.za/receipt' } }; }
  };
  registry.register({ provider: 'sa-government-direct-home-affairs', domains: ['applications'], adapter: direct });
  registry.register({ provider: 'sa-government-submissions', domains: ['applications'], adapter: partner });
  const service = new ExecutionService({
    registry, store, clock: () => '2026-12-23T05:01:00.000Z'
  });
  const result = await service.executeApproved('exec_1', {
    approved: true, actorId: 'actor-1', payloadHash: row.payload_hash,
    approvedAt: '2026-12-23T05:01:00.000Z'
  });
  assert.equal(result.status, 'COMPLETED');
  assert.equal(result.providerReference, 'DHA-DIRECT-123');
  assert.equal(directCalled, true);
  assert.equal(claimed, true);
  assert.equal(completed, true);
});

test('Core refuses non-directory portal destinations and records user references as unverified', async () => {
  const store = new MemoryExecutionStore();
  const row = { execution_id: 'exec_2', actor_id: 'actor-2', destination: 'HOME_AFFAIRS' };
  let savedReference = null, handoff = null;
  store.getLegacyExecution = async () => row;
  store.beginLegacyPortalHandoff = async (...args) => { handoff = args; return true; };
  store.recordLegacyUserReference = async (...args) => { savedReference = args; return true; };
  const service = new ExecutionService({ registry: new ConnectorRegistry(), store });
  const rejected = await service.beginPortalHandoff('exec_2', 'actor-2', 'https://attacker.example/collect');
  assert.equal(rejected.status, 'INVALID_PORTAL_URL');
  const accepted = await service.beginPortalHandoff('exec_2', 'actor-2', 'https://myhomeaffairsonline.dha.gov.za/');
  assert.equal(accepted.status, 'AWAITING_USER_PORTAL');
  const report = await service.recordUserReportedSubmission('exec_2', 'actor-2', 'DHA-REF-123');
  assert.equal(report.status, 'USER_REPORTED_SUBMISSION');
  assert.equal(savedReference[2], 'DHA-REF-123');
});
