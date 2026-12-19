import test from 'node:test';
import assert from 'node:assert/strict';
import { createClarificationAdapter } from '../src/core/adapters/clarificationAdapter.js';

function fixture({ actorId = 'wa:27820000000', status = 'PLANNED' } = {}) {
  let task = {
    schemaVersion: 1, actorId, taskId: 'clarification-1',
    capabilityId: 'clarification', intent: 'OTHER',
    status, version: 1, preparedActionRef: null
  };
  const taskStore = {
    async get(owner, id) {
      return owner === actorId && id === task.taskId ? structuredClone(task) : null;
    },
    async compareAndSwap(owner, id, version, currentStatus, next) {
      if (owner !== actorId || id !== task.taskId ||
          version !== task.version || currentStatus !== task.status) return false;
      task = structuredClone(next);
      return true;
    }
  };
  return {
    adapter: createClarificationAdapter({ taskStore }),
    get task() { return task; },
    actorId
  };
}

test('Core clarification adapter prepares one safe prompt for a validated OTHER task', async () => {
  const ctx = fixture();
  const result = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 100 });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'CORE_CLARIFICATION_PREPARED');
  assert.equal(result.task.status, 'PREPARED');
  assert.equal(result.response.kind, 'CORE_CLARIFICATION_PROMPT');
  assert.equal(result.response.readOnly, true);
  assert.equal(result.response.nextMessageRequiresFreshInterpretation, true);
  assert.match(result.response.text, /describe it in your own words/i);
});

test('Core clarification adapter reconciles a prepared prompt without creating a second prompt', async () => {
  const ctx = fixture();
  const first = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 100 });
  const replay = await ctx.adapter.reconcile({ actorId: ctx.actorId, taskId: ctx.task.taskId });
  assert.equal(first.ok, true);
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.response, first.response);
  assert.equal(ctx.task.version, 2);
});

test('Core clarification adapter rejects actor mismatch and non-OTHER tasks', async () => {
  const ctx = fixture();
  const mismatch = await ctx.adapter.start({ actorId: 'wa:27821111111', task: ctx.task });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, 'INVALID_CLARIFICATION_TASK');
  assert.equal(ctx.task.status, 'PLANNED');

  const wrongIntent = await ctx.adapter.start({
    actorId: ctx.actorId,
    task: { ...ctx.task, intent: 'JOB_SEEKING' }
  });
  assert.equal(wrongIntent.ok, false);
  assert.equal(wrongIntent.code, 'INVALID_CLARIFICATION_TASK');
  assert.equal(ctx.task.status, 'PLANNED');
});

test('Core clarification adapter fails closed for a task outside the planned state', async () => {
  const ctx = fixture({ status: 'CANCELLED' });
  const result = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'CLARIFICATION_TASK_NOT_STARTABLE');
  assert.equal(ctx.task.status, 'CANCELLED');
});
