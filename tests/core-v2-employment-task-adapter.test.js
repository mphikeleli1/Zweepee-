import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmploymentTaskAdapter } from '../src/core/adapters/employmentTaskAdapter.js';

function journeyStore() {
  const records = new Map();
  return {
    async insert(record) {
      const key = record.actorId + ':' + record.journeyId;
      if (records.has(key)) return false;
      records.set(key, structuredClone(record));
      return true;
    },
    async get(actorId, journeyId) {
      const record = records.get(actorId + ':' + journeyId);
      return record ? structuredClone(record) : null;
    },
    async compareAndSwap(actorId, journeyId, version, next) {
      const key = actorId + ':' + journeyId;
      const current = records.get(key);
      if (!current || current.version !== version) return false;
      records.set(key, structuredClone(next));
      return true;
    }
  };
}

function taskStore() {
  const records = new Map();
  return {
    records,
    seed(record) { records.set(record.actorId + ':' + record.taskId, structuredClone(record)); },
    async get(actorId, taskId) {
      const record = records.get(actorId + ':' + taskId);
      return record ? structuredClone(record) : null;
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      const key = actorId + ':' + taskId;
      const current = records.get(key);
      if (!current || current.version !== version || current.status !== status) return false;
      records.set(key, structuredClone(next));
      return true;
    }
  };
}

function noCandidateDb() {
  const statements = [];
  return {
    statements,
    prepare(sql) {
      statements.push(sql);
      return {
        bind() {
          return {
            async first() { return null; },
            async run() { return { meta: { changes: 0 } }; },
            async all() { return { results: [] }; }
          };
        }
      };
    }
  };
}

function plannedTask(overrides = {}) {
  return {
    schemaVersion: 1,
    taskId: 'task-job-1',
    actorId: '27820000000@c.us',
    interpretationId: 'interpretation-1',
    inboundEventId: 'event-1',
    order: 0,
    intent: 'JOB_SEEKING',
    capabilityId: 'employment.candidate',
    availability: 'PREPARATION_ONLY',
    requiresApproval: true,
    featureIds: [],
    evidence: [{ start: 0, end: 28, text: 'Find me a job as a drone pilot' }],
    entities: [{ type: 'role', value: 'drone pilot', evidence: { start: 18, end: 28, text: 'drone pilot' } }],
    missing: [],
    status: 'PLANNED',
    version: 1,
    pendingQuestion: null,
    confirmedInputs: [],
    preparedActionRef: null,
    approvalId: null,
    executionId: null,
    providerReceipt: null,
    completionEvidence: null,
    failureCode: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  };
}

test('employment task adapter starts a durable candidate journey and links the exact task', async () => {
  const db = noCandidateDb();
  const journeys = journeyStore();
  const tasks = taskStore();
  tasks.seed(plannedTask());
  const adapter = createEmploymentTaskAdapter({ db, journeyStore: journeys, taskStore: tasks });
  const result = await adapter.start({ actorId: '27820000000@c.us', task: plannedTask() });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'EMPLOYMENT_ONBOARDING_STARTED');
  assert.equal(result.journey.taskId, 'task-job-1');
  assert.equal(result.journey.data.onboardingState.data.targetRole, 'drone pilot');
  assert.equal(result.task.status, 'WAITING_FOR_USER_INPUT');
  assert.equal(result.task.pendingQuestion.questionId, 'employment:CORE_AWAITING_NAME');
});

test('employment task adapter advances the exact active journey and refreshes its pending question', async () => {
  const db = noCandidateDb();
  const journeys = journeyStore();
  const tasks = taskStore();
  tasks.seed(plannedTask());
  const adapter = createEmploymentTaskAdapter({ db, journeyStore: journeys, taskStore: tasks });
  const started = await adapter.start({ actorId: '27820000000@c.us', task: plannedTask() });
  const advanced = await adapter.advance({
    actorId: '27820000000@c.us',
    journey: started.journey,
    answer: 'Thabo Example',
    evidence: { start: 0, end: 12, text: 'Thabo Example' },
    now: 10
  });
  assert.equal(advanced.ok, true);
  assert.equal(advanced.outcome, 'EMPLOYMENT_QUESTION_ADVANCED');
  assert.equal(advanced.journey.version, 2);
  assert.equal(advanced.journey.currentQuestion.questionId, 'employment:AWAITING_CV');
  assert.equal(advanced.task.status, 'WAITING_FOR_USER_INPUT');
  assert.equal(advanced.task.pendingQuestion.questionId, 'employment:AWAITING_CV');
});

test('employment task adapter refuses to start a task owned by another actor', async () => {
  const adapter = createEmploymentTaskAdapter({
    db: noCandidateDb(), journeyStore: journeyStore(), taskStore: taskStore()
  });
  const result = await adapter.start({
    actorId: 'actor:other',
    task: plannedTask()
  });
  assert.deepEqual(result, { ok: false, code: 'INVALID_EMPLOYMENT_TASK' });
});


test('duplicate task dispatch adopts the existing deterministic journey after a crash', async () => {
  const db = noCandidateDb();
  const journeys = journeyStore();
  const tasks = taskStore();
  tasks.seed(plannedTask());
  const adapter = createEmploymentTaskAdapter({ db, journeyStore: journeys, taskStore: tasks });
  const first = await adapter.start({ actorId: plannedTask().actorId, task: plannedTask() });
  assert.equal(first.ok, true);
  const key = plannedTask().actorId + ':' + plannedTask().taskId;
  tasks.records.set(key, { ...tasks.records.get(key), status: 'PLANNED', version: 1, pendingQuestion: null });
  const replay = await adapter.start({ actorId: plannedTask().actorId, task: plannedTask() });
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.equal(replay.journey.journeyId, first.journey.journeyId);
  assert.equal(tasks.records.get(key).status, 'WAITING_FOR_USER_INPUT');
});

test('transient deterministic journey lookup failures remain retryable', async () => {
  const journeys = journeyStore();
  journeys.get = async () => { throw new Error('temporary D1 failure'); };
  const tasks = taskStore();
  tasks.seed(plannedTask());
  const adapter = createEmploymentTaskAdapter({ db: noCandidateDb(), journeyStore: journeys, taskStore: tasks });
  const result = await adapter.start({ actorId: plannedTask().actorId, task: plannedTask() });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'EMPLOYMENT_JOURNEY_LOOKUP_PENDING');
  assert.equal(result.retrySafe, true);
  assert.equal(tasks.records.get(plannedTask().actorId + ':' + plannedTask().taskId).status, 'PLANNED');
});
