import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreV2Runtime } from '../src/core/runtime.js';
import { createPreclaimedWhatsAppInboundEventStore } from '../src/core/transport/preclaimedWhatsAppInboundEventStore.js';
import { interpretWhatsAppWithCore } from '../src/core/compatibility/whatsappIntentBridge.js';

function makeDb() {
  return {
    prepare() {
      return {
        bind() {
          return {
            async run() { return { success: true, meta: { changes: 1 } }; },
            async first() { return null; },
            async all() { return { results: [] }; }
          };
        }
      };
    },
    async batch(statements) {
      return statements.map(() => ({ success: true, meta: { changes: 1 } }));
    }
  };
}

test('Worker handoff harness binds the exact bridge envelope to one existing Worker claim', async () => {
  const message = 'Hello mrAI';
  const calls = { bind: [], assert: 0, phase: 0, prepared: 0, complete: 0, recovery: 0, claim: 0, interpreter: 0 };
  const workerIdentity = {
    provider: 'GREEN_API',
    eventId: 'worker-message-001',
    actorId: '27820000000',
    token: 'worker-claim-token-001'
  };
  const eventStore = createPreclaimedWhatsAppInboundEventStore({
    identity: workerIdentity,
    async bindCoreMessageHash(identity) {
      calls.bind.push(identity.messageHash);
      return { ok: true };
    },
    async assertClaimOwnership(identity) {
      calls.assert += 1;
      assert.equal(identity.token, workerIdentity.token);
      return true;
    },
    async markPhase() { calls.phase += 1; return { ok: true }; },
    async recordPreparedResult() { calls.prepared += 1; return { ok: true }; },
    async complete() { calls.complete += 1; return { ok: true }; },
    async markRecoveryRequired() { calls.recovery += 1; return { ok: true }; }
  });

  const bridge = await interpretWhatsAppWithCore({
    AI: {
      async run() {
        calls.interpreter += 1;
        return { response: JSON.stringify({
          schemaVersion: '2.0',
          interpretationId: 'worker-handoff-envelope',
          language: 'en',
          tasks: [],
          journey: { disposition: 'NONE' }
        }) };
      }
    }
  }, message);

  assert.equal(bridge.ok, true);
  assert.ok(bridge.validatedEnvelope);
  const runtime = createCoreV2Runtime({
    env: {
      DB: makeDb(),
      AI: { async run() { throw new Error('A second interpretation is forbidden'); } },
      EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456'
    },
    interpretInbound: async () => {
      throw new Error('The Worker-validated envelope must be reused exactly');
    },
    inboundEventStore: eventStore
  });

  const result = await runtime.coordinateInbound({
    message,
    actorId: workerIdentity.actorId,
    provider: workerIdentity.provider,
    eventId: workerIdentity.eventId,
    eventTimestamp: Date.now(),
    validatedEnvelope: bridge.validatedEnvelope,
    legacyJourneyContextPresent: false
  });

  assert.equal(result.ok, true);
  assert.equal(calls.interpreter, 1);
  assert.equal(calls.bind.length, 1);
  assert.match(calls.bind[0], /^[a-f0-9]{64}$/);
  assert.ok(calls.assert >= 1);
  assert.equal(calls.complete, 1);
  assert.equal(calls.recovery, 0);
});

test('Worker handoff returns a legacy active journey without completing or quarantining the preclaim', async () => {
  const message = 'Find me a job as a drone specialist pilot';
  const calls = { bind: 0, complete: 0, recovery: 0, interpreter: 0 };
  const workerIdentity = {
    provider: 'GREEN_API',
    eventId: 'worker-message-legacy-journey',
    actorId: '27820000000',
    token: 'worker-claim-token-legacy'
  };
  const eventStore = createPreclaimedWhatsAppInboundEventStore({
    identity: workerIdentity,
    async bindCoreMessageHash() { calls.bind += 1; return { ok: true }; },
    async assertClaimOwnership() { return true; },
    async markPhase() { return { ok: true }; },
    async recordPreparedResult() { return { ok: true }; },
    async complete() { calls.complete += 1; return { ok: true }; },
    async markRecoveryRequired() { calls.recovery += 1; return { ok: true }; }
  });

  const bridge = await interpretWhatsAppWithCore({
    AI: {
      async run() {
        calls.interpreter += 1;
        return { response: JSON.stringify({
          schemaVersion: '2.0',
          interpretationId: 'legacy-journey-rejection',
          language: 'en',
          tasks: [],
          journey: { disposition: 'NONE' }
        }) };
      }
    }
  }, message);
  assert.equal(bridge.ok, true);

  const runtime = createCoreV2Runtime({
    env: {
      DB: makeDb(),
      AI: { async run() { throw new Error('A second interpretation is forbidden'); } },
      EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456'
    },
    interpretInbound: async () => {
      throw new Error('The Worker-validated envelope must be reused exactly');
    },
    inboundEventStore: eventStore
  });

  const result = await runtime.coordinateInbound({
    message,
    actorId: workerIdentity.actorId,
    provider: workerIdentity.provider,
    eventId: workerIdentity.eventId,
    eventTimestamp: Date.now(),
    validatedEnvelope: bridge.validatedEnvelope,
    legacyJourneyContextPresent: true
  });

  assert.equal(result.ok, false);
  assert.equal(result.code, 'PREVALIDATED_ENVELOPE_JOURNEY_CONTEXT_UNSUPPORTED');
  assert.equal(calls.interpreter, 1);
  // Binding the normalized hash is part of attaching Core to the existing Worker claim;
  // rejection must prevent completion/execution, not this identity-binding step.
  assert.equal(result.handoffToWorker, true);
  assert.equal(calls.bind, 1);
  assert.equal(calls.complete, 0);
  assert.equal(calls.recovery, 0);
});

test('Worker handoff does not consume an intent whose Core capability is disabled', async () => {
  const message = 'Help me compare insurance options';
  const calls = { bind: 0, complete: 0, recovery: [], prepared: 0, interpreter: 0 };
  const workerIdentity = {
    provider: 'GREEN_API',
    eventId: 'worker-message-unsupported-capability',
    actorId: '27820000000',
    token: 'worker-claim-token-unsupported'
  };
  const eventStore = createPreclaimedWhatsAppInboundEventStore({
    identity: workerIdentity,
    async bindCoreMessageHash() { calls.bind += 1; return { ok: true }; },
    async assertClaimOwnership() { return true; },
    async markPhase() { return { ok: true }; },
    async recordPreparedResult() { calls.prepared += 1; return { ok: true }; },
    async complete() { calls.complete += 1; return { ok: true }; },
    async markRecoveryRequired(input) { calls.recovery.push(input.result); return { ok: true }; }
  });
  const bridge = await interpretWhatsAppWithCore({
    AI: {
      async run() {
        calls.interpreter += 1;
        return { response: JSON.stringify({
          schemaVersion: '2.0',
          interpretationId: 'unsupported-capability-envelope',
          language: 'en',
          tasks: [{
            taskId: 'nsfas-task-1',
            intent: 'INSURANCE',
            evidence: [{ start: 0, end: message.length, text: message }],
            entities: [],
            missing: [],
            confidence: 0.99
          }],
          journey: { disposition: 'NONE' }
        }) };
      }
    }
  }, message);
  assert.equal(bridge.ok, true);

  const runtime = createCoreV2Runtime({
    env: {
      DB: makeDb(),
      AI: { async run() { throw new Error('A second interpretation is forbidden'); } },
      EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456'
    },
    interpretInbound: async () => {
      throw new Error('The Worker-validated envelope must be reused exactly');
    },
    inboundEventStore: eventStore
  });
  const result = await runtime.coordinateInbound({
    message,
    actorId: workerIdentity.actorId,
    provider: workerIdentity.provider,
    eventId: workerIdentity.eventId,
    eventTimestamp: Date.now(),
    validatedEnvelope: bridge.validatedEnvelope,
    legacyJourneyContextPresent: false
  });

  assert.equal(result.ok, false);
  assert.equal(result.code, 'CAPABILITY_UNAVAILABLE');
  assert.equal(result.intent, 'INSURANCE');
  // The bridge may make multiple model attempts to obtain one validated envelope.
  // The runtime interpreter is a separate throwing callback, so CAPABILITY_UNAVAILABLE
  // proves the exact bridge envelope was reused rather than interpreted again.
  assert.ok(calls.interpreter >= 1);
  assert.equal(result.handoffToWorker, true);
  assert.equal(calls.bind, 1);
  assert.equal(calls.complete, 0);
  assert.equal(calls.recovery.length, 0);
  assert.equal(calls.prepared, 0);
});
