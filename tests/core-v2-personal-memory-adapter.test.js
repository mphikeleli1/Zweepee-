import test from 'node:test';
import assert from 'node:assert/strict';
import { createPersonalMemoryReadAdapter } from '../src/core/adapters/personalMemoryReadAdapter.js';

function setup({ memories = [], operation = 'show saved memories', actorId = 'wa:27820000000' } = {}) {
  let task = {
    taskId: 'memory-task-1', actorId, capabilityId: 'memory.personal_vault',
    intent: 'PERSONAL_MEMORY_MANAGEMENT', status: 'PLANNED', version: 1,
    entities: [{ type: 'operation', value: operation }]
  };
  const taskStore = {
    async get(owner, id) { return owner === actorId && id === task.taskId ? structuredClone(task) : null; },
    async compareAndSwap(owner, id, version, status, next) {
      if (owner !== actorId || id !== task.taskId || task.version !== version || task.status !== status) return false;
      task = structuredClone(next); return true;
    }
  };
  const reads = [];
  const memoryStore = { async list(owner, limit) { reads.push({ owner, limit }); return memories; } };
  return { adapter: createPersonalMemoryReadAdapter({ taskStore, memoryStore }), reads, get task() { return task; }, actorId };
}

test('Core personal-memory adapter lists only the actor-owned saved statements', async () => {
  const ctx = setup({ memories: [
    { memoryId: 'SECRET-ID', category: 'CAREER', statement: 'I am exploring store management roles', sourceRef: 'PRIVATE-SOURCE' },
    { memoryId: 'SECRET-ID-2', category: 'PREFERENCE', statement: 'I prefer concise responses', attributes: { hidden: 'PRIVATE-ATTRIBUTE' } }
  ] });
  const result = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 1234 });
  assert.equal(result.ok, true);
  assert.equal(result.task.status, 'PREPARED');
  assert.equal(result.view.readOnly, true);
  assert.match(result.view.text, /exploring store management roles/);
  assert.match(result.view.text, /prefer concise responses/);
  assert.doesNotMatch(result.view.text, /SECRET-ID|PRIVATE-SOURCE|PRIVATE-ATTRIBUTE/);
  assert.deepEqual(ctx.reads, [{ owner: ctx.actorId, limit: 20 }]);
});

test('Core personal-memory adapter refuses writes and consent operations', async () => {
  const ctx = setup({ operation: 'remember that I like coffee' });
  const result = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 1234 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'PERSONAL_MEMORY_OPERATION_NOT_YET_SUPPORTED');
  assert.deepEqual(ctx.reads, []);
  assert.equal(ctx.task.status, 'PLANNED');
});

test('Core personal-memory adapter enforces actor binding before reading', async () => {
  const ctx = setup({ memories: [{ category: 'HOME', statement: 'Private fact' }] });
  const result = await ctx.adapter.start({ actorId: 'wa:27821111111', task: ctx.task, now: 1234 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_PERSONAL_MEMORY_TASK');
  assert.deepEqual(ctx.reads, []);
});

test('Core personal-memory adapter does not expose facts while consent is paused', async () => {
  const ctx = setup({ memories: [] });
  const result = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 1234 });
  assert.equal(result.ok, true);
  assert.match(result.view.text, /not saved any yet, or personal memory is paused/i);
});

test('Core personal-memory adapter replays only its own prepared read view', async () => {
  const ctx = setup({ memories: [{ category: 'PREFERENCE', statement: 'I prefer short replies' }] });
  const first = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 1234 });
  const replay = await ctx.adapter.reconcile({ actorId: ctx.actorId, taskId: ctx.task.taskId });
  assert.equal(first.ok, true);
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.equal(replay.view.text, first.view.text);
  assert.equal(ctx.reads.length, 1);
});
