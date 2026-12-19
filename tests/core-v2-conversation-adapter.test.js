import test from 'node:test';
import assert from 'node:assert/strict';
import { createConversationAdapter } from '../src/core/adapters/conversationAdapter.js';

function fixture({ actorId = 'wa:27820000000', intent = 'SMALL_TALK_GREETING', parked = [] } = {}) {
  let task = { actorId, taskId: 'conversation-1', capabilityId: 'conversation', intent,
    status: 'PLANNED', version: 1, preparedActionRef: null };
  const journeys = structuredClone(parked);
  const taskStore = {
    async get(owner, id) { return owner === actorId && id === task.taskId ? structuredClone(task) : null; },
    async compareAndSwap(owner, id, version, status, next) {
      if (owner !== actorId || id !== task.taskId || task.version !== version || task.status !== status) return false;
      task = structuredClone(next); return true;
    }
  };
  const journeyStore = {
    async listByActor(owner) { return owner === actorId ? structuredClone(journeys) : []; },
    async get(owner, id) { return owner === actorId ? structuredClone(journeys.find((item) => item.journeyId === id) || null) : null; },
    async compareAndSwap(owner, id, version, next) {
      const index = journeys.findIndex((item) => item.actorId === owner && item.journeyId === id && item.version === version);
      if (index < 0) return false;
      journeys[index] = structuredClone(next); return true;
    }
  };
  return { adapter: createConversationAdapter({ taskStore, journeyStore }), get task() { return task; }, journeys, actorId };
}

const parkedJourney = (overrides = {}) => ({
  schemaVersion: 1, journeyId: 'journey-1', actorId: 'wa:27820000000', taskId: 'original-task',
  capability: 'commerce.food', status: 'PARKED', version: 2,
  currentQuestion: { questionId: 'q-2', text: 'Which restaurant?', answerContract: { type: 'text' } },
  data: { restaurant: 'KFC' }, confirmedAnswers: [], interruptedByTaskId: 'interrupting-task', ...overrides
});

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

test('explicit Core resume restores the one actor-owned parked journey and preserves its question', async () => {
  const ctx = fixture({ intent: 'RESUME_SAVED_TASK', parked: [parkedJourney()] });
  const result = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 200 });
  assert.equal(result.ok, true);
  assert.equal(result.response.kind, 'CORE_SAVED_JOURNEY_RESUME');
  assert.equal(result.response.journeyId, 'journey-1');
  assert.equal(result.response.question, 'Which restaurant?');
  assert.equal(ctx.journeys[0].status, 'ACTIVE');
  assert.equal(ctx.journeys[0].currentQuestion.questionId, 'q-2');
  assert.equal(ctx.journeys[0].lastResumedByTaskId, ctx.task.taskId);
  assert.equal(ctx.task.status, 'PREPARED');
});

test('Core resume fails closed when more than one saved journey needs a choice', async () => {
  const second = parkedJourney({ journeyId: 'journey-2', capability: 'education.applications' });
  const ctx = fixture({ intent: 'RESUME_SAVED_TASK', parked: [parkedJourney(), second] });
  const result = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 200 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'MULTIPLE_SAVED_JOURNEYS_REQUIRE_SELECTION');
  assert.equal(ctx.task.status, 'PLANNED');
  assert.deepEqual(ctx.journeys.map((item) => item.status), ['PARKED', 'PARKED']);
});

test('Core resume retry reconciles a journey resumed before task preparation was persisted', async () => {
  const ctx = fixture({ intent: 'RESUME_SAVED_TASK', parked: [parkedJourney()] });
  const journey = ctx.journeys[0];
  journey.status = 'ACTIVE';
  journey.interruptedByTaskId = null;
  journey.lastResumedByTaskId = ctx.task.taskId;
  journey.version += 1;
  const result = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 300 });
  assert.equal(result.ok, true);
  assert.equal(result.response.kind, 'CORE_SAVED_JOURNEY_RESUME');
  assert.equal(ctx.task.status, 'PREPARED');
});

test('Core resume does not restore legacy session checkpoints or accept an unowned task', async () => {
  const ctx = fixture({ intent: 'RESUME_SAVED_TASK', parked: [parkedJourney()] });
  const result = await ctx.adapter.start({ actorId: 'wa:27821111111', task: ctx.task, now: 100 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_CONVERSATION_TASK');
  assert.equal(ctx.journeys[0].status, 'PARKED');
});
