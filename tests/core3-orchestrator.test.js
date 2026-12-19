import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { createCore3Runtime } from '../src/core3/orchestrator.js';

if (!globalThis.crypto) globalThis.crypto = webcrypto;

function harness({ proposal, handler, capability = {}, approval = { ok: true } } = {}) {
  const calls = [];
  const saved = [];
  const ledger = {
    async claim() { return { ok: true, token: 'claim-1' }; },
    async savePlan(_identity, plan) { saved.push(plan); return { ok: true, planId: 'plan-1' }; },
    async finish(_identity, result) { calls.push(['finish', result]); return { ok: true }; }
  };
  const taskHandler = handler || {
    async prepare() { calls.push(['prepare']); return { ok: true, value: { normalized: true } }; },
    async execute(args) { calls.push(['execute', args.idempotencyKey]); return { ok: true, value: 'done' }; }
  };
  const registry = {
    getByIntent() { return { capabilityId: 'test.capability', availability: 'LIVE_VERIFIED', schemaVersion: '1',
      supportedIntents: ['TEST_ACTION'], requiresApproval: capability.requiresApproval ?? false,
      validateTask(entities) { return { ok: true, value: entities }; } }; },
    getHandler() { return taskHandler; }
  };
  const runtime = createCore3Runtime({
    interpreter: { async interpret() { return { ok: true, value: proposal }; } },
    registry, ledger,
    approvals: { async consumeExactBatch(args) { calls.push(['approvalBatch', args]); return approval; } },
    clock: () => 1234
  });
  return { runtime, calls, saved };
}

const proposal = { tasks: [{ intent: 'TEST_ACTION', evidence: 'do it',
  confidence: 0.99, entities: { target: 'thing' } }], journey: { disposition: 'NONE' } };
const event = { actorId: 'actor-1', provider: 'TEST', eventId: 'event-1',
  receivedAt: 1000, message: { kind: 'TEXT', text: 'please do it now' } };

test('Core 3 validates and persists the whole plan before deterministic execution', async () => {
  const h = harness({ proposal });
  const result = await h.runtime.handle(event);
  assert.equal(result.ok, true);
  assert.equal(result.tasks[0].status, 'COMPLETED');
  assert.equal(h.saved.length, 1);
  assert.deepEqual(h.calls.map(x => x[0]), ['prepare', 'execute', 'finish']);
});

test('Core 3 rejects invented evidence before any handler runs', async () => {
  const h = harness({ proposal: { ...proposal, tasks: [{ ...proposal.tasks[0], evidence: 'not in message' }] } });
  const result = await h.runtime.handle(event);
  assert.equal(result.code, 'TASK_EVIDENCE_OR_CONFIDENCE_INVALID');
  assert.equal(h.calls.some(x => x[0] === 'execute'), false);
});

test('Core 3 requires an exact task-bound approval before protected execution', async () => {
  const h = harness({ proposal, capability: { requiresApproval: true } });
  const result = await h.runtime.handle(event);
  assert.equal(result.tasks[0].status, 'AWAITING_EXACT_APPROVAL');
  assert.equal(h.calls.some(x => x[0] === 'execute'), false);
  assert.equal(h.calls.some(x => x[0] === 'approvalBatch'), false);
});

test('Core 3 rejects a mixed new task and active-journey answer', async () => {
  const mixed = { ...proposal, journey: { disposition: 'ANSWER', answer: 'yes' } };
  const h = harness({ proposal: mixed });
  const result = await h.runtime.handle(event);
  assert.equal(result.code, 'JOURNEY_ANSWER_MUST_NOT_MIX_WITH_NEW_TASKS');
  assert.equal(h.calls.some(x => x[0] === 'execute'), false);
});

test('Core 3 blocks every task until all protected tasks have exact approvals', async () => {
  const twoTasks = { journey: { disposition: 'NONE' }, tasks: [
    { intent: 'TEST_ACTION', evidence: 'do it', confidence: 0.99, entities: { target: 'one' } },
    { intent: 'TEST_ACTION', evidence: 'now', confidence: 0.99, entities: { target: 'two' } }
  ] };
  const h = harness({ proposal: twoTasks, capability: { requiresApproval: true } });
  const result = await h.runtime.handle(event);
  assert.equal(result.outcome, 'AWAITING_APPROVAL');
  assert.equal(result.tasks[0].status, 'AWAITING_EXACT_APPROVAL');
  assert.equal(result.tasks[1].status, 'AWAITING_EXACT_APPROVAL');
  assert.equal(h.calls.some(x => x[0] === 'execute'), false);
  assert.equal(h.calls.some(x => x[0] === 'approvalBatch'), false);
});
