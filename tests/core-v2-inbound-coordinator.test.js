import test from 'node:test';
import assert from 'node:assert/strict';
import { coordinateInboundMessage, dispatchPlannedTasks } from '../src/core/orchestration/inboundCoordinator.js';
import { DEFAULT_CAPABILITY_REGISTRY } from '../src/core/planning/capabilityRegistry.js';
import { createPublicClickCollectTaskAdapter } from '../src/core/adapters/publicClickCollectTaskAdapter.js';
import { interpretInboundMessage } from '../src/core/interpretation/interpreter.js';

function modelEnv(message, disposition = 'NONE') {
  const output = {
    schemaVersion: '2.0',
    interpretationId: 'model-generated-id',
    language: 'en',
    tasks: [{
      taskId: 'model-task-id',
      intent: 'JOB_SEEKING',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities: [],
      missing: [],
      confidence: 0.99
    }],
    journey: { disposition }
  };
  return {
    AI: {
      async run() {
        return { response: JSON.stringify(output) };
      }
    }
  };
}

function memoryEventStore() {
  const records = new Map();
  return {
    records,
    async claim({ provider, eventId, actorId, messageHash, message, eventTimestamp }) {
      const key = provider + ':' + eventId;
      const existing = records.get(key);
      if (existing) {
        if (existing.actorId !== actorId || existing.messageHash !== messageHash) {
          return { ok: false, code: 'INBOUND_EVENT_IDENTITY_CONFLICT' };
        }
        if (existing.status === 'COMPLETED' || existing.status === 'RECOVERY_REQUIRED') {
          return { ok: true, replay: true, result: structuredClone(existing.result), recoveryRequired: existing.status === 'RECOVERY_REQUIRED' };
        }
        return { ok: false, code: 'INBOUND_EVENT_ALREADY_PROCESSING' };
      }
      const token = 'claim-' + eventId;
      records.set(key, { provider, eventId, actorId, messageHash, message, eventTimestamp, token, status: 'PROCESSING', result: null });
      return { ok: true, claimed: true, token };
    },
    async recordPreparedResult({ provider, eventId, actorId, messageHash, token, result }) {
      const row = records.get(provider + ':' + eventId);
      if (!row || row.token !== token || row.actorId !== actorId || row.messageHash !== messageHash ||
          row.status !== 'PROCESSING') return { ok: false, code: 'INBOUND_EVENT_PREPARED_RESULT_NOT_RECORDED' };
      row.result = structuredClone(result);
      return { ok: true };
    },
    async complete({ provider, eventId, actorId, messageHash, token, result }) {
      const row = records.get(provider + ':' + eventId);
      if (!row || row.token !== token || row.actorId !== actorId || row.messageHash !== messageHash) {
        return { ok: false, code: 'INBOUND_EVENT_COMPLETION_NOT_RECORDED' };
      }
      row.status = 'COMPLETED';
      row.result = structuredClone(result);
      return { ok: true };
    },
    async markRecoveryRequired({ provider, eventId, actorId, messageHash, token, result }) {
      const row = records.get(provider + ':' + eventId);
      if (!row || row.token !== token || row.actorId !== actorId || row.messageHash !== messageHash) {
        return { ok: false, code: 'INBOUND_EVENT_RECOVERY_NOT_RECORDED' };
      }
      row.status = 'RECOVERY_REQUIRED';
      row.result = structuredClone(result);
      return { ok: true };
    },
    async reclaimRecovery({ provider, eventId, actorId, messageHash }) {
      const row = records.get(provider + ':' + eventId);
      if (!row || row.status !== 'RECOVERY_REQUIRED' ||
          row.actorId !== actorId || row.messageHash !== messageHash) {
        return { ok: false, code: 'INBOUND_EVENT_RECOVERY_NOT_CLAIMED' };
      }
      row.status = 'PROCESSING';
      row.token = 'reclaimed-' + eventId;
      return { ok: true, claimed: true, token: row.token, previousResult: structuredClone(row.result) };
    }
  };
}

function taskStore() {
  const records = new Map();
  return {
    records,
    async listByActor(actorId) {
      return [...records.values()].filter(item => item.actorId === actorId).map(item => structuredClone(item));
    },
    async get(actorId, taskId) {
      const item = records.get(actorId + ':' + taskId);
      return item ? structuredClone(item) : null;
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      const key = actorId + ':' + taskId, current = records.get(key);
      if (!current || current.version !== version || current.status !== status) return false;
      records.set(key, structuredClone(next)); return true;
    },
    async createBatch(batch) {
      const existing = batch.map((item) => records.get(item.actorId + ':' + item.taskId));
      if (existing.every(Boolean)) {
        return existing.every((item, index) => JSON.stringify(item) === JSON.stringify(batch[index]));
      }
      if (existing.some(Boolean)) return false;
      for (const item of batch) records.set(item.actorId + ':' + item.taskId, structuredClone(item));
      return true;
    }
  };
}

function journeyStore(record, failFirstPark = false) {
  let failPark = failFirstPark;
  return {
    record: structuredClone(record),
    async listByActor(actorId) {
      return this.record.actorId === actorId ? [structuredClone(this.record)] : [];
    },
    async get(actorId, journeyId) {
      return this.record.actorId === actorId && this.record.journeyId === journeyId
        ? structuredClone(this.record) : null;
    },
    async compareAndSwap(actorId, journeyId, expectedVersion, next) {
      if (failPark) {
        failPark = false;
        return false;
      }
      if (this.record.actorId !== actorId || this.record.journeyId !== journeyId ||
          this.record.version !== expectedVersion) return false;
      this.record = structuredClone(next);
      return true;
    }
  };
}

function activeJourney() {
  return {
    schemaVersion: 1,
    actorId: 'wa:1',
    journeyId: 'journey-cv',
    taskId: 'existing-task',
    capability: 'JOB_SEEKING',
    status: 'ACTIVE',
    version: 4,
    currentQuestion: {
      questionId: 'question-4',
      text: 'Which role are you looking for?',
      answerContract: { type: 'text', required: true }
    },
    confirmedAnswers: [{ questionId: 'question-3', value: 'Sandton' }],
    pendingAction: null,
    interruptedByTaskId: null,
    createdAt: 1,
    updatedAt: 2
  };
}

const base = {
  actorId: 'wa:1',
  provider: 'GREEN_API',
  eventId: 'provider-message-123',
  eventTimestamp: 1000,
  capabilityRegistry: DEFAULT_CAPABILITY_REGISTRY,
  get eventStore() { return memoryEventStore(); }
};

test('creates deterministic tasks through the universal gate with no active journey', async () => {
  const message = 'Find me a job as a drone pilot';
  const tasks = taskStore();
  const result = await coordinateInboundMessage({
    ...base, env: modelEnv(message), message,
    journeyStore: { async listByActor() { return []; } },
    taskStore: tasks
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'TASKS_CREATED');
  assert.equal(result.tasks.length, 1);
  assert.match(result.tasks[0].taskId, /^task-[a-f0-9]{40}-0$/);
  assert.equal(result.tasks[0].inboundEventId, base.provider + ':' + base.eventId);
});

test('reuses the exact Core-validated envelope without a second interpretation', async () => {
  const message = 'Find me a job as a drone specialist pilot';
  let modelCalls = 0;
  const env = {
    AI: {
      async run() {
        modelCalls += 1;
        return { response: JSON.stringify({
          schemaVersion: '2.0',
          interpretationId: 'prevalidated-worker-envelope',
          language: 'en',
          tasks: [{
            taskId: 'validated-job-task',
            intent: 'JOB_SEEKING',
            evidence: [{ start: 0, end: message.length, text: message }],
            entities: [{
              type: 'role',
              value: 'drone specialist pilot',
              evidence: {
                start: message.indexOf('drone specialist pilot'),
                end: message.length,
                text: 'drone specialist pilot'
              }
            }],
            missing: [],
            confidence: 0.99
          }],
          journey: { disposition: 'NONE' }
        }) };
      }
    }
  };
  const interpreted = await interpretInboundMessage(env, message, {});
  assert.equal(interpreted.ok, true);
  const modelCallsAfterBridgeValidation = modelCalls;
  const tasks = taskStore();
  const events = memoryEventStore();
  const result = await coordinateInboundMessage({
    ...base,
    env,
    message,
    validatedEnvelope: interpreted.value,
    eventStore: events,
    journeyStore: { async listByActor() { return []; } },
    taskStore: tasks
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.outcome, 'TASKS_CREATED');
  assert.equal(modelCalls, modelCallsAfterBridgeValidation);
  assert.equal(result.tasks[0].intent, 'JOB_SEEKING');
  assert.equal(result.tasks[0].entities[0].value, 'drone specialist pilot');
  assert.equal(events.records.get(base.provider + ':' + base.eventId).status, 'COMPLETED');
});

test('rejects a prevalidated envelope when a legacy journey context is present', async () => {
  const message = 'Find me a job as a drone specialist pilot';
  const env = modelEnv(message);
  const interpreted = await interpretInboundMessage(env, message, {});
  assert.equal(interpreted.ok, true);
  const result = await coordinateInboundMessage({
    ...base,
    env,
    message,
    validatedEnvelope: interpreted.value,
    legacyJourneyContextPresent: true,
    journeyStore: journeyStore([]),
    taskStore: taskStore()
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'PREVALIDATED_ENVELOPE_JOURNEY_CONTEXT_UNSUPPORTED');
  assert.equal(result.handoffToWorker, true);
});

test('rejects a prevalidated envelope when Core has an active journey', async () => {
  const message = 'Find me a job as a drone specialist pilot';
  const env = modelEnv(message);
  const interpreted = await interpretInboundMessage(env, message, {});
  assert.equal(interpreted.ok, true);
  const result = await coordinateInboundMessage({
    ...base,
    env,
    message,
    validatedEnvelope: interpreted.value,
    journeyStore: journeyStore(activeJourney()),
    taskStore: taskStore(),
    resolveAnswerSchema: () => ({ validate: value => typeof value === 'string' })
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'PREVALIDATED_ENVELOPE_JOURNEY_CONTEXT_UNSUPPORTED');
  assert.equal(result.handoffToWorker, undefined,
    'a Core-owned active journey must not be handed to legacy Worker handlers');
  assert.equal(result.retrySafe, true);
});

test('parks the exact active journey only after new tasks are durably created', async () => {
  const message = 'Find me a job as a drone pilot';
  const journeys = journeyStore(activeJourney());
  const tasks = taskStore();
  const result = await coordinateInboundMessage({
    ...base, env: modelEnv(message, 'NEW_REQUEST'), message,
    journeyStore: journeys, taskStore: tasks,
    resolveAnswerSchema: () => ({ validate: (value) => typeof value === 'string' })
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'TASKS_CREATED_JOURNEY_PARKED');
  assert.equal(journeys.record.status, 'PARKED');
  assert.equal(journeys.record.interruptedByTaskId, result.tasks[0].taskId);
  assert.equal(journeys.record.currentQuestion.questionId, 'question-4');
  assert.deepEqual(journeys.record.confirmedAnswers, [{ questionId: 'question-3', value: 'Sandton' }]);
});

test('recovers safely when tasks persist but journey parking initially fails', async () => {
  const message = 'Find me a job as a drone pilot';
  const journeys = journeyStore(activeJourney(), true);
  const tasks = taskStore();
  const input = {
    ...base, env: modelEnv(message, 'NEW_REQUEST'), message,
    journeyStore: journeys, taskStore: tasks,
    resolveAnswerSchema: () => ({ validate: (value) => typeof value === 'string' })
  };
  const first = await coordinateInboundMessage(input);
  assert.equal(first.code, 'TASKS_PERSISTED_JOURNEY_PARK_PENDING');
  assert.equal(first.retrySafe, true);
  assert.equal(tasks.records.size, 1);
  assert.equal(journeys.record.status, 'ACTIVE');

  const retry = await coordinateInboundMessage(input);
  assert.equal(retry.ok, false);
  assert.equal(retry.code, 'TASKS_PERSISTED_JOURNEY_PARK_PENDING');
  assert.equal(retry.replayed, true);
  assert.equal(tasks.records.size, 1);
  assert.equal(journeys.record.status, 'ACTIVE');
});


test('replayed inbound event reuses the exact persisted task identities', async () => {
  const message = 'Find me a job as a drone pilot';
  const tasks = taskStore();
  const input = {
    ...base, env: modelEnv(message), message,
    journeyStore: { async listByActor() { return []; } },
    taskStore: tasks
  };
  const first = await coordinateInboundMessage(input);
  const replay = await coordinateInboundMessage(input);
  assert.equal(first.ok, true);
  assert.equal(replay.ok, true);
  assert.equal(replay.tasks[0].taskId, first.tasks[0].taskId);
  assert.equal(tasks.records.size, 1);
});

test('same inbound event identity with changed message content fails closed', async () => {
  const tasks = taskStore();
  const journeyStoreStub = { async listByActor() { return []; } };
  const firstMessage = 'Find me a job as a drone pilot';
  const events = memoryEventStore();
  const first = await coordinateInboundMessage({
    ...base, eventStore: events, env: modelEnv(firstMessage), message: firstMessage,
    journeyStore: journeyStoreStub, taskStore: tasks
  });
  const changedMessage = 'Find me a job as a store manager';
  const changed = await coordinateInboundMessage({
    ...base, eventStore: events, env: modelEnv(changedMessage), message: changedMessage,
    journeyStore: journeyStoreStub, taskStore: tasks
  });
  assert.equal(first.ok, true);
  assert.equal(changed.ok, false);
  assert.equal(changed.code, 'INBOUND_EVENT_IDENTITY_CONFLICT');
  assert.equal(tasks.records.size, 1);
});


test('dispatches the first persisted task only through its registered typed adapter', async () => {
  const message = 'Find me a job as a drone pilot';
  const tasks = taskStore();
  const calls = [];
  const result = await coordinateInboundMessage({
    ...base, env: modelEnv(message), message,
    journeyStore: { async listByActor() { return []; } },
    taskStore: tasks,
    taskAdapters: {
      'employment.candidate': {
        supportedIntents: ['JOB_SEEKING'],
        async start(input) {
          calls.push(input);
          const key = input.actorId + ':' + input.task.taskId;
          const saved = tasks.records.get(key);
          tasks.records.set(key, { ...saved, status: 'WAITING_FOR_USER_INPUT', version: saved.version + 1 });
          return { ok: true, outcome: 'EMPLOYMENT_ONBOARDING_STARTED', journeyId: 'journey-1' };
        }
      }
    },
    adapterContext: { marker: 'trusted-runtime-context' }
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'EMPLOYMENT_ONBOARDING_STARTED');
  assert.equal(result.startedTask.journeyId, 'journey-1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].actorId, base.actorId);
  assert.equal(calls[0].task.taskId, result.tasks[0].taskId);
  assert.equal(calls[0].marker, 'trusted-runtime-context');
});

test('dispatch rejects an adapter whose allowlist excludes the persisted task intent', async () => {
  const tasks = taskStore();
  const message = 'Find me a job as a drone pilot';
  const created = await coordinateInboundMessage({
    ...base, env: modelEnv(message), message,
    journeyStore: { async listByActor() { return []; } },
    taskStore: tasks,
    taskAdapters: {
      'employment.candidate': {
        supportedIntents: ['APPLICATION_ANSWER_CORRECTION'],
        async start() { throw new Error('must not execute'); }
      }
    }
  });
  assert.equal(created.ok, false);
  assert.equal(created.code, 'CAPABILITY_INTENT_UNSUPPORTED');
  assert.equal(tasks.records.size, 0);
});

test('routes a validated answer only to the adapter owning the exact active journey', async () => {
  const message = 'Thabo Example';
  const active = activeJourney();
  active.capability = 'employment.candidate';
  const calls = [];
  const result = await coordinateInboundMessage({
    ...base,
    env: {
      AI: {
        async run() {
          const output = {
            schemaVersion: '2.0',
            interpretationId: 'answer-interpretation',
            language: 'en',
            tasks: [],
            journey: {
              disposition: 'ANSWER',
              journeyId: active.journeyId,
              questionId: active.currentQuestion.questionId,
              stateVersion: active.version,
              answer: { value: message, evidence: { start: 0, end: message.length, text: message } }
            }
          };
          return { response: JSON.stringify(output) };
        }
      }
    },
    message,
    journeyStore: journeyStore(active),
    taskStore: taskStore(),
    resolveAnswerSchema: () => ({ validate: (value) => typeof value === 'string' }),
    journeyAdapters: {
      'employment.candidate': {
        async advance(input) {
          calls.push(input);
          return { ok: true, outcome: 'EMPLOYMENT_QUESTION_ADVANCED', journeyId: input.journey.journeyId };
        }
      }
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'EMPLOYMENT_QUESTION_ADVANCED');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].actorId, base.actorId);
  assert.equal(calls[0].journey.journeyId, active.journeyId);
  assert.equal(calls[0].answer, message);
  assert.equal(calls[0].expectedVersion, active.version);
  assert.equal(calls[0].inboundEventId, base.provider + ':' + base.eventId);
});

test('does not claim adapter success when the registered task adapter fails', async () => {
  const message = 'Find me a job as a drone pilot';
  const result = await coordinateInboundMessage({
    ...base, env: modelEnv(message), message,
    journeyStore: { async listByActor() { return []; } },
    taskStore: taskStore(),
    taskAdapters: {
      'employment.candidate': {
        supportedIntents: ['JOB_SEEKING'],
        async start() { return { ok: false, code: 'CANDIDATE_PROFILE_LOOKUP_FAILED' }; }
      }
    }
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'TASK_ADAPTER_START_PENDING');
  assert.equal(result.retrySafe, false);
});


test('a duplicate answer event cannot advance a later onboarding question twice', async () => {
  const message = 'Thabo Example';
  const active = activeJourney();
  active.capability = 'employment.candidate';
  const events = memoryEventStore();
  const calls = [];
  const input = {
    ...base,
    eventStore: events,
    env: {
      AI: {
        async run() {
          const output = {
            schemaVersion: '2.0',
            interpretationId: 'same-answer-event',
            language: 'en',
            tasks: [],
            journey: {
              disposition: 'ANSWER',
              journeyId: active.journeyId,
              questionId: active.currentQuestion.questionId,
              stateVersion: active.version,
              answer: { value: message, evidence: { start: 0, end: message.length, text: message } }
            }
          };
          return { response: JSON.stringify(output) };
        }
      }
    },
    message,
    journeyStore: journeyStore(active),
    taskStore: taskStore(),
    resolveAnswerSchema: () => ({ validate: (value) => typeof value === 'string' }),
    journeyAdapters: {
      'employment.candidate': {
        async advance() {
          calls.push('advanced');
          return { ok: true, outcome: 'EMPLOYMENT_QUESTION_ADVANCED' };
        }
      }
    }
  };
  const first = await coordinateInboundMessage(input);
  const replay = await coordinateInboundMessage(input);
  assert.equal(first.ok, true);
  assert.equal(replay.ok, true);
  assert.equal(replay.replayed, true);
  assert.equal(calls.length, 1);
});


test('recovery-required inbound events resume deterministic orchestration without a second AI interpretation', async () => {
  const message = 'Find me a job as a drone pilot';
  const journeys = journeyStore(activeJourney(), true);
  const tasks = taskStore();
  const events = memoryEventStore();
  let modelCalls = 0;
  const env = modelEnv(message, 'NEW_REQUEST');
  const originalRun = env.AI.run;
  env.AI.run = async (...args) => { modelCalls += 1; return originalRun(...args); };
  const input = {
    ...base,
    eventStore: events,
    env,
    message,
    journeyStore: journeys,
    taskStore: tasks,
    resolveAnswerSchema: () => ({ validate: (value) => typeof value === 'string' })
  };
  const first = await coordinateInboundMessage(input);
  assert.equal(first.code, 'TASKS_PERSISTED_JOURNEY_PARK_PENDING');
  assert.equal(first.retrySafe, true);
  assert.equal(modelCalls, 2);

  input.recoverInboundEvent = async ({ previousResult, actorId }) => {
    assert.equal(previousResult.code, 'TASKS_PERSISTED_JOURNEY_PARK_PENDING');
    assert.equal(actorId, base.actorId);
    return { ok: true, outcome: 'INBOUND_EVENT_RECOVERED', taskId: previousResult.taskIds[0] };
  };
  const recovered = await coordinateInboundMessage(input);
  assert.equal(recovered.ok, true);
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.outcome, 'INBOUND_EVENT_RECOVERED');
  assert.equal(modelCalls, 2);
  const replay = await coordinateInboundMessage(input);
  assert.equal(replay.replayed, true);
  assert.equal(replay.outcome, 'INBOUND_EVENT_RECOVERED');
  assert.equal(modelCalls, 2);
});


test('expired initial event claim re-enters the universal gate with the persisted original payload', async () => {
  let recoveredCalls = 0;
  let completed = null;
  const message = 'Find me a job as a drone pilot';
  const result = await coordinateInboundMessage({
    ...base,
    eventStore: {
      async claim() {
        return {
          ok: true, claimed: true, recovery: true, staleInitial: true,
          token: 'stale-claim', previousResult: null, message, eventTimestamp: base.eventTimestamp
        };
      },
      async complete(input) { completed = input; return { ok: true }; },
      async markRecoveryRequired() { return { ok: true }; }
    },
    env: modelEnv(message),
    message,
    journeyStore: { async listByActor() { return []; } },
    taskStore: taskStore(),
    async recoverInboundEvent(input) {
      recoveredCalls += 1;
      assert.equal(input.previousResult, null);
      assert.equal(input.provider, base.provider);
      return { ok: true, outcome: 'INBOUND_EVENT_NO_DURABLE_EFFECT' };
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.recovered, true);
  assert.equal(result.outcome, 'TASKS_CREATED');
  assert.equal(recoveredCalls, 1);
  assert.equal(completed.token, 'stale-claim');
});


test('delayed answer sent before the current question was issued is clarified, never applied', async () => {
  const active = activeJourney();
  active.capability = 'employment.candidate';
  active.updatedAt = 2000000;
  let adapterCalls = 0;
  const result = await coordinateInboundMessage({
    ...base,
    message: 'Old answer',
    env: {
      AI: {
        async run() {
          return { response: JSON.stringify({
            schemaVersion: '2.0',
            interpretationId: 'delayed-answer',
            language: 'en',
            tasks: [],
            journey: {
              disposition: 'ANSWER',
              journeyId: active.journeyId,
              questionId: active.currentQuestion.questionId,
              stateVersion: active.version,
              answer: { value: 'Old answer', evidence: { start: 0, end: 10, text: 'Old answer' } }
            }
          }) };
        }
      }
    },
    journeyStore: journeyStore(active),
    taskStore: taskStore(),
    resolveAnswerSchema: () => ({ validate: () => true }),
    journeyAdapters: {
      'employment.candidate': {
        async advance() { adapterCalls += 1; return { ok: true }; }
      }
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'STALE_MESSAGE_CLARIFICATION_REQUIRED');
  assert.match(result.message, /current question/i);
  assert.equal(adapterCalls, 0);
});


test('temporary universal-gate failure preserves the original inbound payload for retry', async () => {
  const events = memoryEventStore();
  const message = 'I need a CV';
  const result = await coordinateInboundMessage({
    ...base,
    eventStore: events,
    env: { AI: { async run() { throw new Error('temporary AI outage'); } } },
    message,
    journeyStore: { async listByActor() { return []; } },
    taskStore: taskStore()
  });
  assert.equal(result.ok, false);
  assert.equal(result.retrySafe, true);
  const stored = events.records.get(base.provider + ':' + base.eventId);
  assert.equal(stored.status, 'RECOVERY_REQUIRED');
  assert.equal(stored.message, message);
  assert.equal(stored.eventTimestamp, base.eventTimestamp);
});


test('concurrent answer version conflict returns the latest question instead of silently dropping the answer', async () => {
  const active = activeJourney();
  active.capability = 'employment.candidate';
  const latest = structuredClone(active);
  latest.version += 1;
  latest.currentQuestion = {
    questionId: 'question-5',
    text: 'What type of work arrangement do you want?',
    answerContract: { type: 'free_text' }
  };
  const store = {
    async listByActor() { return [structuredClone(active)]; },
    async get() { return structuredClone(latest); }
  };
  const message = 'Permanent';
  const result = await coordinateInboundMessage({
    ...base,
    message,
    env: {
      AI: {
        async run() {
          return { response: JSON.stringify({
            schemaVersion: '2.0',
            interpretationId: 'concurrent-answer',
            language: 'en',
            tasks: [],
            journey: {
              disposition: 'ANSWER',
              journeyId: active.journeyId,
              questionId: active.currentQuestion.questionId,
              stateVersion: active.version,
              answer: { value: message, evidence: { start: 0, end: message.length, text: message } }
            }
          }) };
        }
      }
    },
    journeyStore: store,
    taskStore: taskStore(),
    resolveAnswerSchema: () => ({ validate: () => true }),
    journeyAdapters: {
      'employment.candidate': {
        async advance() { return { ok: false, code: 'JOURNEY_QUESTION_VERSION_MISMATCH' }; }
      }
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'ANSWER_ARRIVED_AFTER_QUESTION_CHANGED');
  assert.equal(result.currentQuestion.questionId, 'question-5');
  assert.match(result.message, /question has moved on/i);
});


test('a write-ahead validated answer is recovered without a second AI interpretation', async () => {
  const preparedAnswer = {
    code: 'VALIDATED_JOURNEY_ANSWER',
    journeyId: 'journey-cv',
    questionId: 'question-4',
    expectedJourneyVersion: 4,
    answer: 'Thabo Example',
    evidence: { start: 0, end: 12, text: 'Thabo Example' },
    inboundEventId: base.provider + ':' + base.eventId
  };
  let completed = null;
  const result = await coordinateInboundMessage({
    ...base,
    eventStore: {
      async claim() {
        return {
          ok: true, claimed: true, recovery: true,
          token: 'recovery-token', previousResult: preparedAnswer
        };
      },
      async complete(input) { completed = input; return { ok: true }; },
      async markRecoveryRequired() { return { ok: true }; }
    },
    env: { AI: { async run() { throw new Error('Must not reinterpret a validated answer'); } } },
    message: 'Thabo Example',
    journeyStore: { async listByActor() { return []; } },
    taskStore: taskStore(),
    async recoverInboundEvent(input) {
      assert.deepEqual(input.previousResult, preparedAnswer);
      return { ok: true, outcome: 'INBOUND_EVENT_ANSWER_RECOVERED' };
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.recovered, true);
  assert.equal(result.outcome, 'INBOUND_EVENT_ANSWER_RECOVERED');
  assert.equal(completed.token, 'recovery-token');
});


test('repeated recovery attempts retain the original durable failure payload', async () => {
  const events = memoryEventStore();
  const message = 'Find me a job as a drone pilot';
  const journeys = { async listByActor() { throw new Error('temporary D1 read failure'); } };
  const input = {
    ...base,
    eventStore: events,
    env: modelEnv(message),
    message,
    journeyStore: journeys,
    taskStore: taskStore()
  };
  const first = await coordinateInboundMessage(input);
  assert.equal(first.code, 'JOURNEY_PERSISTENCE_FAILED');
  assert.equal(first.retrySafe, true);

  const seen = [];
  input.recoverInboundEvent = async ({ previousResult }) => {
    seen.push(structuredClone(previousResult));
    if (seen.length === 1) return { ok: false, code: 'PROFILE_RECONCILIATION_PENDING', retrySafe: true };
    return { ok: true, outcome: 'ORIGINAL_EVENT_RECOVERED' };
  };
  const second = await coordinateInboundMessage(input);
  assert.equal(second.code, 'PROFILE_RECONCILIATION_PENDING');
  assert.equal(second.retrySafe, true);

  const third = await coordinateInboundMessage(input);
  assert.equal(third.ok, true);
  assert.equal(third.outcome, 'ORIGINAL_EVENT_RECOVERED');
  assert.deepEqual(seen, [first, first]);
});


test('multi-task plans are durably queued and dispatched one user journey at a time', async () => {
  const message = 'Find me a job and prepare my CV';
  const env = modelEnv(message);
  const originalRun = env.AI.run;
  env.AI.run = async () => {
    const parsed = JSON.parse((await originalRun()).response);
    parsed.tasks.push({ ...parsed.tasks[0], taskId: 'second-model-task', intent: 'CV_REQUEST' });
    return { response: JSON.stringify(parsed) };
  };
  const tasks = taskStore();
  const started = [];
  const adapters = {
    'employment.candidate': { supportedIntents: ['JOB_SEEKING'], async start({ actorId, task }) {
      started.push(task.taskId);
      const key = actorId + ':' + task.taskId;
      const saved = tasks.records.get(key);
      tasks.records.set(key, { ...saved, status: 'WAITING_FOR_USER_INPUT', version: saved.version + 1 });
      return { ok: true, outcome: 'EMPLOYMENT_ONBOARDING_STARTED' };
    } },
    'employment.cv': { supportedIntents: ['CV_REQUEST'], async start({ actorId, task }) {
      started.push(task.taskId);
      const key = actorId + ':' + task.taskId;
      const saved = tasks.records.get(key);
      tasks.records.set(key, { ...saved, status: 'PREPARED', version: saved.version + 1 });
      return { ok: true, outcome: 'CV_DRAFT_PREPARED' };
    } }
  };
  const result = await coordinateInboundMessage({
    ...base, env, message,
    journeyStore: { async listByActor() { return []; } },
    taskStore: tasks, taskAdapters: adapters
  });
  assert.equal(result.ok, true);
  assert.deepEqual(started, [result.tasks[0].taskId]);
  assert.equal(tasks.records.get(base.actorId + ':' + result.tasks[1].taskId).status, 'PLANNED');
  assert.deepEqual(result.queuedTaskIds, [result.tasks[1].taskId]);

  const firstKey = base.actorId + ':' + result.tasks[0].taskId;
  const first = tasks.records.get(firstKey);
  tasks.records.set(firstKey, { ...first, status: 'PREPARED', version: first.version + 1 });
  const dispatched = await dispatchPlannedTasks({ actorId: base.actorId, taskStore: tasks, taskAdapters: adapters });
  assert.equal(dispatched.ok, true);
  assert.deepEqual(started, [result.tasks[0].taskId, result.tasks[1].taskId]);
  assert.equal(tasks.records.get(base.actorId + ':' + result.tasks[1].taskId).status, 'PREPARED');
  assert.deepEqual(dispatched.queuedTaskIds, []);
});

test('transient active-journey read failure leaves the inbound event recoverable', async () => {
  const events = memoryEventStore();
  const message = 'Find me a job as a drone pilot';
  const result = await coordinateInboundMessage({
    ...base,
    eventStore: events,
    env: modelEnv(message),
    message,
    journeyStore: { async listByActor() { throw new Error('temporary D1 read failure'); } },
    taskStore: taskStore()
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'JOURNEY_PERSISTENCE_FAILED');
  assert.equal(result.retrySafe, true);
  assert.equal(events.records.get(base.provider + ':' + base.eventId).status, 'RECOVERY_REQUIRED');
});


test('an answer received even one second before the current question was issued is stale', async () => {
  const message = 'Thabo Example';
  const active = activeJourney();
  active.capability = 'employment.candidate';
  active.questionIssuedAt = 2_000_000;
  let advances = 0;
  const result = await coordinateInboundMessage({
    ...base,
    eventTimestamp: 1999,
    env: {
      AI: {
        async run() {
          return { response: JSON.stringify({
            schemaVersion: '2.0', interpretationId: 'stale-answer', language: 'en', tasks: [],
            journey: {
              disposition: 'ANSWER', journeyId: active.journeyId,
              questionId: active.currentQuestion.questionId, stateVersion: active.version,
              answer: { value: message, evidence: { start: 0, end: message.length, text: message } }
            }
          }) };
        }
      }
    },
    message,
    journeyStore: journeyStore(active),
    taskStore: taskStore(),
    resolveAnswerSchema: () => ({ validate: value => typeof value === 'string' }),
    journeyAdapters: { 'employment.candidate': { async advance() { advances += 1; return { ok: true }; } } }
  });
  assert.equal(result.outcome, 'STALE_MESSAGE_CLARIFICATION_REQUIRED');
  assert.equal(advances, 0);
});


test('completing an active journey automatically starts the next durable queued task', async () => {
  const message = 'Thabo Example';
  const active = activeJourney();
  active.capability = 'employment.candidate';
  const tasks = taskStore();
  tasks.records.set(base.actorId + ':queued-cv-task', {
    schemaVersion: 1, taskId: 'queued-cv-task', actorId: base.actorId,
    capabilityId: 'employment.cv', intent: 'CV_REQUEST', status: 'PLANNED',
    version: 1, order: 1, createdAt: 1000
  });
  let followOnStarts = 0;
  const result = await coordinateInboundMessage({
    ...base,
    env: { AI: { async run() { return { response: JSON.stringify({
      schemaVersion: '2.0', interpretationId: 'final-answer', language: 'en', tasks: [],
      journey: { disposition: 'ANSWER', journeyId: active.journeyId,
        questionId: active.currentQuestion.questionId, stateVersion: active.version,
        answer: { value: message, evidence: { start: 0, end: message.length, text: message } } }
    }) }; } } },
    message,
    journeyStore: journeyStore(active),
    taskStore: tasks,
    resolveAnswerSchema: () => ({ validate: value => typeof value === 'string' }),
    journeyAdapters: { 'employment.candidate': { async advance() {
      return { ok: true, outcome: 'CANDIDATE_PROFILE_SAVED', journey: { status: 'COMPLETED' } };
    } } },
    taskAdapters: { 'employment.cv': { supportedIntents: ['CV_REQUEST'], async start({ actorId, task }) {
      followOnStarts += 1;
      const key = actorId + ':' + task.taskId;
      const saved = tasks.records.get(key);
      tasks.records.set(key, { ...saved, status: 'PREPARED', version: saved.version + 1 });
      return { ok: true, outcome: 'CV_DRAFT_PREPARED' };
    } } }
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'CANDIDATE_PROFILE_SAVED');
  assert.equal(followOnStarts, 1);
  assert.equal(tasks.records.get(base.actorId + ':queued-cv-task').status, 'PREPARED');
  assert.equal(result.followOnDispatch.startedTasks[0].taskId, 'queued-cv-task');
});


test('drained queued task batch resumes the exact parked journey owner', async () => {
  const tasks = taskStore();
  const parked = {
    schemaVersion: 1, actorId: base.actorId, journeyId: 'journey-parked', taskId: 'original-task',
    capability: 'employment.candidate', status: 'PARKED', version: 3,
    currentQuestion: { questionId: 'q-resume', text: 'Continue here?', answerContract: { type: 'text' } },
    data: {}, confirmedAnswers: [], interruptedByTaskId: 'batch-task-1',
    createdAt: 1, updatedAt: 2
  };
  const journeys = {
    record: structuredClone(parked),
    async listByActor(actorId) { return actorId === base.actorId ? [structuredClone(this.record)] : []; },
    async get(actorId, journeyId) { return actorId === base.actorId && journeyId === this.record.journeyId ? structuredClone(this.record) : null; },
    async compareAndSwap(actorId, journeyId, expectedVersion, next) {
      if (actorId !== base.actorId || journeyId !== this.record.journeyId || expectedVersion !== this.record.version) return false;
      this.record = structuredClone(next); return true;
    }
  };
  for (const [taskId, order] of [['batch-task-1', 0], ['batch-task-2', 1]]) {
    tasks.records.set(base.actorId + ':' + taskId, {
      taskId, actorId: base.actorId, capabilityId: 'employment.candidate', intent: 'JOB_SEEKING',
      status: 'PREPARED', version: 2, order, createdAt: 100,
      interruptedJourneyId: 'journey-parked'
    });
  }
  const result = await dispatchPlannedTasks({
    actorId: base.actorId, taskStore: tasks, taskAdapters: {}, journeyStore: journeys
  });
  assert.equal(result.ok, true);
  assert.equal(result.resumedJourney.journeyId, 'journey-parked');
  assert.equal(result.resumedJourney.status, 'ACTIVE');
  assert.equal(result.resumedJourney.interruptedByTaskId, null);
  assert.equal(journeys.record.status, 'ACTIVE');
});

test('Core universal inbound gate dispatches retail through verified open-world discovery and live catalogue', async () => {
  const message = 'Get me an independent pharmacy in Sandton for collection';
  const span = (value) => {
    const start = message.indexOf(value);
    return { start, end: start + value.length, text: value };
  };
  const env = {
    CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.com/api',
    CLICK_COLLECT_AUTOMATION_TOKEN: 'test',
    AI: {
      async run() {
        return { response: JSON.stringify({
          schemaVersion: '2.0', interpretationId: 'retail-discovery-test', language: 'en',
          tasks: [{
            taskId: 'model-retail-task', intent: 'RETAIL_SHOPPING',
            evidence: [{ start: 0, end: message.length, text: message }],
            entities: [
              { type: 'store', value: 'independent pharmacy', evidence: span('independent pharmacy') },
              { type: 'collection_location', value: 'Sandton', evidence: span('Sandton') }
            ],
            missing: [], confidence: 0.99
          }],
          journey: { disposition: 'NONE' }
        }) };
      }
    }
  };
  const journeys = new Map();
  const journeyStore = {
    async listByActor(actorId) {
      return [...journeys.values()].filter(item => item.actorId === actorId).map(item => structuredClone(item));
    },
    async insert(record) {
      const key = record.actorId + ':' + record.journeyId;
      if (journeys.has(key)) return false;
      journeys.set(key, structuredClone(record)); return true;
    },
    async get(actorId, journeyId) {
      const item = journeys.get(actorId + ':' + journeyId);
      return item ? structuredClone(item) : null;
    },
    async compareAndSwap(actorId, journeyId, version, next) {
      const key = actorId + ':' + journeyId, current = journeys.get(key);
      if (!current || current.version !== version) return false;
      journeys.set(key, structuredClone(next)); return true;
    }
  };
  const tasks = taskStore();
  const adapter = createPublicClickCollectTaskAdapter({
    taskStore: tasks, journeyStore, capabilityId: 'commerce.retail',
    supportedIntents: ['RETAIL_SHOPPING'], env,
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      if (body.operation === 'catalog') {
        return new Response(JSON.stringify({
          ok: true, currency: 'ZAR', checkedAt: Date.now(),
          items: [{ id: 'item-1', name: 'Household item', priceCents: 1999, available: true }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        ok: true, businessVerified: true, identityEvidenceId: 'retail-evidence-1',
        businessId: 'retail-1', businessName: 'Independent Pharmacy',
        category: 'Pharmacy', area: 'Sandton', branch: 'Sandton',
        channelUrl: 'https://independent-pharmacy.co.za/order',
        verifiedHost: 'independent-pharmacy.co.za', channelType: 'WEB',
        fulfilment: 'CLICK_AND_COLLECT'
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
  });
  const result = await coordinateInboundMessage({
    ...base, eventStore: memoryEventStore(), env, message,
    journeyStore, taskStore: tasks,
    taskAdapters: { 'commerce.retail': adapter },
    journeyAdapters: { 'commerce.retail': adapter }
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'VERIFIED_MERCHANT_CHANNEL_PREPARED');
  assert.equal(result.startedTask.task.status, 'PREPARED');
  assert.equal(result.startedTask.discovery.identityEvidenceId, 'retail-evidence-1');
  assert.equal(result.startedTask.discovery.catalogue[0].priceCents, 1999);
  assert.equal(result.startedTask.orderSubmissionEnabled, false);
});


test('dispatcher refuses an altered task-list snapshot before any adapter can execute', async () => {
  const tasks = taskStore();
  const message = 'Find me a job as a drone pilot';
  const created = await coordinateInboundMessage({
    ...base, env: modelEnv(message), message,
    journeyStore: { async listByActor() { return []; } },
    taskStore: tasks
  });
  assert.equal(created.ok, true);
  const originalList = tasks.listByActor.bind(tasks);
  tasks.listByActor = async (actorId) => {
    const rows = await originalList(actorId);
    return rows.map((row) => ({ ...row, capabilityId: 'business.administration', intent: 'BUSINESS_HELP' }));
  };
  let executions = 0;
  const dispatched = await dispatchPlannedTasks({
    actorId: base.actorId,
    taskStore: tasks,
    taskAdapters: {
      'business.administration': {
        supportedIntents: ['BUSINESS_HELP'],
        async start() { executions += 1; return { ok: true, outcome: 'SHOULD_NOT_RUN' }; }
      },
      'employment.candidate': {
        supportedIntents: ['JOB_SEEKING'],
        async start() { executions += 1; return { ok: true, outcome: 'SHOULD_NOT_RUN' }; }
      }
    }
  });
  assert.equal(dispatched.ok, false);
  assert.equal(dispatched.code, 'TASK_DISPATCH_RECORD_MISMATCH');
  assert.equal(executions, 0);
});

test('dispatcher rejects a task-list row belonging to another actor', async () => {
  let executions = 0;
  const store = {
    async listByActor() {
      return [{
        actorId: 'other-owner', taskId: 'foreign-task',
        capabilityId: 'employment.candidate', intent: 'JOB_SEEKING',
        status: 'PLANNED', version: 1, createdAt: 1, order: 0
      }];
    },
    async get() { return null; }
  };
  const result = await dispatchPlannedTasks({
    actorId: base.actorId, taskStore: store,
    taskAdapters: {
      'employment.candidate': {
        supportedIntents: ['JOB_SEEKING'],
        async start() { executions += 1; return { ok: true }; }
      }
    }
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'TASK_DISPATCH_RECORD_IDENTITY_INVALID');
  assert.equal(executions, 0);
});


test('selects the exact matching journey when multiple Core journeys are active', async () => {
  const first = activeJourney();
  first.journeyId = 'journey-first';
  first.currentQuestion.questionId = 'question-first';
  first.currentQuestion.text = 'Which store role are you seeking?';
  const second = activeJourney();
  second.journeyId = 'journey-second';
  second.capability = 'employment.candidate';
  second.currentQuestion.questionId = 'question-second';
  second.currentQuestion.text = 'Which city should we search in?';
  const message = 'Sandton';
  const calls = [];
  const journeys = {
    async listByActor(actorId) {
      return actorId === base.actorId ? [structuredClone(first), structuredClone(second)] : [];
    },
    async get(actorId, journeyId) {
      return actorId === base.actorId && journeyId === second.journeyId ? structuredClone(second) : null;
    }
  };
  const result = await coordinateInboundMessage({
    ...base,
    env: {
      AI: {
        async run() {
          return { response: JSON.stringify({
            schemaVersion: '2.0',
            interpretationId: 'select-second-active-journey',
            language: 'en',
            tasks: [],
            journey: {
              disposition: 'ANSWER',
              journeyId: second.journeyId,
              questionId: second.currentQuestion.questionId,
              stateVersion: second.version,
              answer: { value: message, evidence: { start: 0, end: message.length, text: message } }
            }
          }) };
        }
      }
    },
    message,
    journeyStore: journeys,
    taskStore: taskStore(),
    resolveAnswerSchema: () => ({ validate: (value) => typeof value === 'string' }),
    journeyAdapters: {
      'employment.candidate': {
        async advance(input) {
          calls.push(input);
          return { ok: true, outcome: 'EXACT_JOURNEY_ADVANCED' };
        }
      }
    }
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.outcome, 'EXACT_JOURNEY_ADVANCED');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].journey.journeyId, second.journeyId);
  assert.equal(calls[0].expectedVersion, second.version);
  assert.equal(calls[0].answer, message);
});


test('a new request is not arbitrarily attached to or used to park one of multiple active journeys', async () => {
  const first = activeJourney();
  first.journeyId = 'journey-first-independent';
  const second = activeJourney();
  second.journeyId = 'journey-second-independent';
  const message = 'Find me a job as a drone pilot';
  const tasks = taskStore();
  const journeys = {
    async listByActor(actorId) {
      return actorId === base.actorId ? [structuredClone(first), structuredClone(second)] : [];
    }
  };
  const result = await coordinateInboundMessage({
    ...base,
    env: modelEnv(message, 'NEW_REQUEST'),
    message,
    journeyStore: journeys,
    taskStore: tasks,
    resolveAnswerSchema: () => ({ validate: (value) => typeof value === 'string' })
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.outcome, 'TASKS_CREATED');
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].interruptedJourneyId, null);
  const remaining = await journeys.listByActor(base.actorId);
  assert.deepEqual(remaining.map((item) => item.status), ['ACTIVE', 'ACTIVE']);
});


test('passes the current Worker recovery claim token into the recovery callback', async () => {
  let receivedIdentity = null;
  let completedToken = null;
  const store = {
    async claim() {
      return {
        ok: true, recovery: true, token: 'worker-recovery-token',
        previousResult: { recoveryPayload: { code: 'TASK_ADAPTER_START_PENDING', taskId: 'task-1' } }
      };
    },
    async complete(input) { completedToken = input.token; return { ok: true }; },
    async markRecoveryRequired() { throw new Error('unexpected pending recovery'); }
  };
  const result = await coordinateInboundMessage({
    ...base,
    eventStore: store,
    message: 'Continue my saved task',
    eventTimestamp: 1000,
    actorId: base.actorId,
    journeyStore: { async listByActor() { return []; } },
    taskStore: taskStore(),
    recoverInboundEvent: async (input) => {
      receivedIdentity = input;
      return { ok: true, outcome: 'RECOVERED' };
    }
  });
  assert.equal(result.ok, true);
  assert.equal(receivedIdentity.eventClaimToken, 'worker-recovery-token');
  assert.equal(receivedIdentity.provider, base.provider);
  assert.equal(receivedIdentity.eventId, base.eventId);
  assert.equal(completedToken, 'worker-recovery-token');
});

test('passes the Worker-owned reclaimed token into replay recovery callback', async () => {
  let receivedIdentity = null;
  let completedToken = null;
  const store = {
    async claim() {
      return {
        ok: true, replay: true, recoveryRequired: true,
        result: { recoveryPayload: { code: 'TASK_ADAPTER_START_PENDING', taskId: 'task-1' } }
      };
    },
    async reclaimRecovery() {
      return {
        ok: true, claimed: true, token: 'worker-reclaimed-token',
        previousResult: { recoveryPayload: { code: 'TASK_ADAPTER_START_PENDING', taskId: 'task-1' } }
      };
    },
    async complete(input) { completedToken = input.token; return { ok: true }; },
    async markRecoveryRequired() { throw new Error('unexpected pending recovery'); }
  };
  const result = await coordinateInboundMessage({
    ...base,
    eventStore: store,
    message: 'Continue my saved task',
    eventTimestamp: 1000,
    actorId: base.actorId,
    journeyStore: { async listByActor() { return []; } },
    taskStore: taskStore(),
    recoverInboundEvent: async (input) => {
      receivedIdentity = input;
      return { ok: true, outcome: 'RECOVERED' };
    }
  });
  assert.equal(result.ok, true);
  assert.equal(receivedIdentity.eventClaimToken, 'worker-reclaimed-token');
  assert.equal(completedToken, 'worker-reclaimed-token');
});
