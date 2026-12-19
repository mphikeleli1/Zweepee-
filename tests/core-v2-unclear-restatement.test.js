import test from 'node:test';
import assert from 'node:assert/strict';
import { coordinateInboundMessage } from '../src/core/orchestration/inboundCoordinator.js';
import { DEFAULT_CAPABILITY_REGISTRY } from '../src/core/planning/capabilityRegistry.js';
import { renderWhatsAppCoreOutcome } from '../src/core/transport/whatsappCoreResponse.js';

test('UNCLEAR is a Core-owned restatement outcome and never creates a task', async () => {
  const message = 'Can you sort this out?';
  const aiOutput = {
    schemaVersion: '2.0',
    interpretationId: 'unclear-restatement-test',
    language: 'en',
    tasks: [],
    journey: { disposition: 'UNCLEAR' }
  };
  const env = {
    AI: {
      async run() { return { response: JSON.stringify(aiOutput) }; }
    }
  };
  let createdBatches = 0;
  let completedResult = null;
  const taskStore = {
    async listByActor() { return []; },
    async get() { return null; },
    async createBatch() { createdBatches += 1; return true; }
  };
  const eventStore = {
    async claim() { return { ok: true, claimed: true, token: 'unclear-test-token' }; },
    async complete(input) { completedResult = input.result; return { ok: true }; },
    async markRecoveryRequired() { throw new Error('UNCLEAR must not require recovery'); }
  };
  const result = await coordinateInboundMessage({
    env,
    message,
    actorId: 'wa:test-unclear',
    provider: 'GREEN_API',
    eventId: 'unclear-event-1',
    eventTimestamp: Date.now(),
    journeyStore: { async listByActor() { return []; } },
    taskStore,
    capabilityRegistry: DEFAULT_CAPABILITY_REGISTRY,
    eventStore
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.outcome, 'CLARIFICATION_REQUIRED');
  assert.match(result.message, /describe it in your own words/i);
  assert.match(result.message, /change topics at any time/i);
  assert.equal(createdBatches, 0);
  assert.equal(completedResult.outcome, 'CLARIFICATION_REQUIRED');

  const rendered = renderWhatsAppCoreOutcome(result);
  assert.equal(rendered.handled, true);
  assert.equal(rendered.outcome, 'CLARIFICATION_REQUIRED');
  assert.equal(rendered.text, result.message);
});
