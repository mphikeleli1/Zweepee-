import test from 'node:test';
import assert from 'node:assert/strict';
import { createBusinessTradesQuoteJourneyAdapter } from '../src/core/adapters/businessTradesQuoteJourney.js';

function stores(task) {
  const taskRecords = new Map([[task.taskId, structuredClone(task)]]);
  const journeyRecords = new Map();
  const taskStore = {
    async get(actorId, taskId) {
      const value = taskRecords.get(taskId);
      return value && value.actorId === actorId ? structuredClone(value) : null;
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      const current = taskRecords.get(taskId);
      if (!current || current.actorId !== actorId || current.version !== version || current.status !== status) return false;
      taskRecords.set(taskId, structuredClone(next));
      return true;
    }
  };
  const journeyStore = {
    async get(actorId, journeyId) {
      const value = journeyRecords.get(journeyId);
      return value && value.actorId === actorId ? structuredClone(value) : null;
    },
    async insert(value) {
      if (journeyRecords.has(value.journeyId)) return false;
      journeyRecords.set(value.journeyId, structuredClone(value));
      return true;
    },
    async compareAndSwap(actorId, journeyId, version, next) {
      const current = journeyRecords.get(journeyId);
      if (!current || current.actorId !== actorId || current.version !== version) return false;
      journeyRecords.set(journeyId, structuredClone(next));
      return true;
    }
  };
  return { taskStore, journeyStore, taskRecords, journeyRecords };
}

function quoteTask(overrides = {}) {
  return {
    taskId: 'trade-quote-task-1',
    actorId: 'actor-1',
    capabilityId: 'business.administration',
    intent: 'BUSINESS_HELP',
    status: 'PLANNED',
    version: 1,
    entities: [
      { type: 'business_operation', value: 'CREATE_TRADES_QUOTE' },
      { type: 'trade', value: 'plumber' }
    ],
    evidence: [{ text: 'Prepare a plumber quote for a geyser repair' }],
    ...overrides
  };
}

test('Core owns the trades quote journey and prepares an unsent draft using deterministic Rule Book validation', async () => {
  const task = quoteTask();
  const { taskStore, journeyStore, taskRecords } = stores(task);
  const readAdapter = {
    async start() { return { ok: false, code: 'READ_ONLY_ADAPTER_SHOULD_NOT_START' }; },
    async advance() { return { ok: false, code: 'READ_ONLY_ADAPTER_HAS_NO_ANSWER_STEP' }; },
    async reconcile() { return { ok: false, code: 'READ_ONLY_ADAPTER_SHOULD_NOT_RECONCILE' }; }
  };
  const adapter = createBusinessTradesQuoteJourneyAdapter({ taskStore, journeyStore, readAdapter });
  let state = await adapter.start({ actorId: task.actorId, task });
  assert.equal(state.ok, true);
  assert.equal(state.outcome, 'BUSINESS_TRADES_QUOTE_INFORMATION_REQUIRED');
  assert.equal(state.journey.currentQuestion.text, 'What is your business name (as it should appear on the quote)?');

  const answers = [
    'Acme Plumbing',
    'no',
    'Jane Doe',
    'replace leaking kitchen tap',
    'Sandton',
    'Tap 1 x R500\nLabour 2 x R300',
    '7',
    'skip'
  ];
  for (let index = 0; index < answers.length; index += 1) {
    state = await adapter.advance({
      actorId: task.actorId,
      journey: state.journey,
      answer: answers[index],
      inboundEventId: 'trade-quote-answer-' + index
    });
    assert.equal(state.ok, true);
    if (index < answers.length - 1) {
      assert.equal(state.outcome, 'BUSINESS_TRADES_QUOTE_INFORMATION_REQUIRED');
    }
  }
  assert.equal(state.outcome, 'BUSINESS_TRADES_QUOTE_DRAFT_READY');
  assert.match(state.draft, /QUOTATION \(DRAFT, not sent\)/);
  assert.match(state.draft, /R1 100\.00/);
  assert.equal(state.task.status, 'PREPARED');
  assert.equal(state.task.preparedActionRef.sent, false);
  assert.equal(state.task.preparedActionRef.externalAction, false);
  assert.equal(taskRecords.get(task.taskId).status, 'PREPARED');

  const replay = await adapter.reconcile({ actorId: task.actorId, taskId: task.taskId });
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.equal(replay.draft, state.draft);
});

test('free-text operation wording cannot select the trades quote journey without the validated operation enum', async () => {
  const task = quoteTask({
    taskId: 'trade-quote-task-2',
    entities: [
      { type: 'operation', value: 'please prepare a quote for my plumbing customer' },
      { type: 'trade', value: 'plumber' }
    ]
  });
  const { taskStore, journeyStore } = stores(task);
  let delegated = 0;
  const readAdapter = {
    async start() { delegated += 1; return { ok: false, code: 'READ_OPERATION_NOT_SUPPORTED' }; },
    async advance() { return { ok: false }; },
    async reconcile() { return { ok: false }; }
  };
  const adapter = createBusinessTradesQuoteJourneyAdapter({ taskStore, journeyStore, readAdapter });
  const result = await adapter.start({ actorId: task.actorId, task });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'READ_OPERATION_NOT_SUPPORTED');
  assert.equal(delegated, 1);
  assert.equal(journeyStore.insert && (await journeyStore.get(task.actorId, 'business-trades-quote-' + task.taskId)), null);
});

test('consumer trades hiring cannot enter the business-owned quote journey', async () => {
  const task = quoteTask({
    taskId: 'trade-hire-task',
    capabilityId: 'commerce.trades',
    intent: 'TRADES_HIRE'
  });
  const { taskStore, journeyStore } = stores(task);
  const readAdapter = {
    async start() { return { ok: false, code: 'BUSINESS_TASK_REQUIRED' }; },
    async advance() { return { ok: false }; },
    async reconcile() { return { ok: false }; }
  };
  const adapter = createBusinessTradesQuoteJourneyAdapter({ taskStore, journeyStore, readAdapter });
  const result = await adapter.start({ actorId: task.actorId, task });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'BUSINESS_TASK_REQUIRED');
  assert.equal(await journeyStore.get(task.actorId, 'business-trades-quote-' + task.taskId), null);
});
