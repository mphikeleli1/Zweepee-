import test from 'node:test';
import assert from 'node:assert/strict';
import { createConversationAdapter } from '../src/core/adapters/conversationAdapter.js';

function fixture({ actorId = 'wa:27820000000', intent = 'SMALL_TALK_GREETING' } = {}) {
  let task = { actorId, taskId: 'greeting-1', capabilityId: 'conversation', intent,
    status: 'PLANNED', version: 1, preparedActionRef: null };
  const taskStore = {
    async get(owner, id) { return owner === actorId && id === task.taskId ? structuredClone(task) : null; },
    async compareAndSwap(owner, id, version, status, next) {
      if (owner !== actorId || id !== task.taskId || task.version !== version || task.status !== status) return false;
      task = structuredClone(next); return true;
    }
  };
  return { adapter: createConversationAdapter({ taskStore }), get task() { return task; }, actorId };
}

test('Core conversation adapter prepares a harmless greeting as an actor-owned task', async () => {
  const ctx = fixture();
  const result = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 100 });
  assert.equal(result.ok, true);
  assert.equal(result.task.status, 'PREPARED');
  assert.equal(result.response.kind, 'CORE_GREETING_RESPONSE');
  assert.match(result.response.text, /Hello! I’m mrAI/);
  assert.equal(result.response.readOnly, true);
});

test('Core conversation adapter replays only its own prepared greeting', async () => {
  const ctx = fixture();
  const first = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 100 });
  const replay = await ctx.adapter.reconcile({ actorId: ctx.actorId, taskId: ctx.task.taskId });
  assert.equal(first.ok, true);
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.equal(replay.response.text, first.response.text);
});

test('Core conversation adapter rejects actor mismatch before transition', async () => {
  const ctx = fixture();
  const result = await ctx.adapter.start({ actorId: 'wa:27821111111', task: ctx.task, now: 100 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_CONVERSATION_TASK');
  assert.equal(ctx.task.status, 'PLANNED');
});

test('Core conversation adapter does not claim saved-task resume is supported', async () => {
  const ctx = fixture({ intent: 'RESUME_SAVED_TASK' });
  const result = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 100 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_CONVERSATION_TASK');
  assert.equal(ctx.task.status, 'PLANNED');
});
