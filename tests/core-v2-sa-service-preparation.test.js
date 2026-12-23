import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaServicePreparationTaskAdapter } from '../src/core/adapters/saServicePreparationTaskAdapter.js';
import { interruptJourney } from '../src/core/journeys/journeyManager.js';

function taskStore(initial) {
  let record = structuredClone(initial);
  return {
    async get(actorId, taskId) {
      return actorId === record.actorId && taskId === record.taskId ? structuredClone(record) : null;
    },
    async compareAndSwap(actorId, taskId, expectedVersion, expectedStatus, next) {
      if (actorId !== record.actorId || taskId !== record.taskId ||
          record.version !== expectedVersion || record.status !== expectedStatus) return false;
      record = structuredClone(next);
      return true;
    },
    current() { return structuredClone(record); }
  };
}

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
      const value = records.get(actorId + ':' + journeyId);
      return value ? structuredClone(value) : null;
    },
    async compareAndSwap(actorId, journeyId, expectedVersion, next) {
      const key = actorId + ':' + journeyId;
      const current = records.get(key);
      if (!current || current.version !== expectedVersion) return false;
      records.set(key, structuredClone(next));
      return true;
    },
    async listByActor(actorId) {
      return [...records.values()].filter((item) => item.actorId === actorId).map((item) => structuredClone(item));
    }
  };
}

test('duplicate government-service answer synchronises task from persisted journey question', async () => {
  const actorId = 'wa:27820000000';
  const taskId = 'task-gov-1';
  const tasks = taskStore({
    taskId, actorId, capabilityId: 'services.sa_administration',
    intent: 'GOV_APPLICATION', status: 'PLANNED', version: 1,
    entities: [], pendingQuestion: null, confirmedInputs: []
  });
  const journeys = journeyStore();
  const adapter = createSaServicePreparationTaskAdapter({
    taskStore: tasks, journeyStore: journeys
  });
  const started = await adapter.start({ actorId, task: tasks.current(), now: 100 });
  assert.equal(started.ok, true);
  assert.equal(started.outcome, 'SA_SERVICE_INFORMATION_REQUIRED');

  const first = await adapter.advance({
    actorId, journey: started.journey, answer: 'SASSA',
    inboundEventId: 'green-api:event-1', now: 200
  });
  assert.equal(first.ok, true);
  assert.equal(first.outcome, 'SA_SERVICE_INFORMATION_REQUIRED');
  const savedQuestion = first.journey.currentQuestion;

  const replay = await adapter.advance({
    actorId, journey: started.journey, answer: 'different duplicate answer',
    inboundEventId: 'green-api:event-1', now: 300
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.journey.currentQuestion, savedQuestion);
  assert.deepEqual(tasks.current().pendingQuestion, savedQuestion);
});

test('resumes a parked government journey only when no other actor journey is active', async () => {
  const actorId = 'wa:27820000000';
  const taskId = 'task-gov-resume';
  const tasks = taskStore({
    taskId, actorId, capabilityId: 'services.sa_administration',
    intent: 'GOV_APPLICATION', status: 'PLANNED', version: 1,
    entities: [], pendingQuestion: null, confirmedInputs: []
  });
  const journeys = journeyStore();
  const adapter = createSaServicePreparationTaskAdapter({ taskStore: tasks, journeyStore: journeys });
  const started = await adapter.start({ actorId, task: tasks.current(), now: 100 });
  assert.equal(started.ok, true);
  const parked = await interruptJourney(journeys, {
    actorId, journeyId: started.journey.journeyId, interruptingTaskId: 'task-interrupting'
  }, 200);
  assert.equal(parked.ok, true);
  const resumed = await adapter.start({ actorId, task: tasks.current(), now: 300 });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.outcome, 'SA_SERVICE_PREPARATION_RESUMED');
  assert.equal(resumed.journey.status, 'ACTIVE');
  assert.equal(resumed.journey.currentQuestion.questionId, started.journey.currentQuestion.questionId);
});

test('does not resume a parked government journey while another journey is active', async () => {
  const actorId = 'wa:27820000000';
  const taskId = 'task-gov-blocked';
  const tasks = taskStore({
    taskId, actorId, capabilityId: 'services.sa_administration',
    intent: 'GOV_APPLICATION', status: 'PLANNED', version: 1,
    entities: [], pendingQuestion: null, confirmedInputs: []
  });
  const journeys = journeyStore();
  const adapter = createSaServicePreparationTaskAdapter({ taskStore: tasks, journeyStore: journeys });
  const started = await adapter.start({ actorId, task: tasks.current(), now: 100 });
  assert.equal(started.ok, true);
  await interruptJourney(journeys, {
    actorId, journeyId: started.journey.journeyId, interruptingTaskId: 'task-interrupting'
  }, 200);
  await journeys.insert({
    ...started.journey,
    journeyId: 'another-active-journey',
    taskId: 'another-task',
    status: 'ACTIVE',
    version: 1,
    createdAt: 250,
    updatedAt: 250
  });
  const blocked = await adapter.start({ actorId, task: tasks.current(), now: 300 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'SA_SERVICE_ANOTHER_JOURNEY_ACTIVE');
});

test('lists only the authenticated actor saved government applications', async () => {
  const actorId = 'wa:27820000000';
  const listingTask = {
    taskId: 'task-gov-list', actorId, capabilityId: 'services.sa_administration',
    intent: 'GOVERNMENT_APPLICATIONS_LIST', status: 'PLANNED', version: 1,
    entities: [], pendingQuestion: null, confirmedInputs: []
  };
  const tasks = taskStore(listingTask);
  tasks.listByActor = async (requestedActorId) => requestedActorId === actorId ? [
    tasks.current(),
    {
      taskId: 'saved-sassa', actorId, capabilityId: 'services.sa_administration',
      intent: 'SASSA', status: 'WAITING_FOR_USER_INPUT', version: 3,
      entities: [], createdAt: 10, updatedAt: 20
    },
    {
      taskId: 'other-users-tax', actorId: 'wa:27821111111',
      capabilityId: 'services.sa_administration', intent: 'TAX_SARS',
      status: 'PREPARED', version: 2, entities: [], createdAt: 5, updatedAt: 15
    },
    {
      taskId: 'unrelated-capability-task', actorId,
      capabilityId: 'services.sa_administration', intent: 'UNRELATED_INTERNAL_TASK',
      status: 'PREPARED', version: 1, entities: [], createdAt: 6, updatedAt: 16
    },
    {
      taskId: 'old-list-request', actorId,
      capabilityId: 'services.sa_administration', intent: 'GOVERNMENT_APPLICATIONS_LIST',
      status: 'PREPARED', version: 1, entities: [],
      preparedActionRef: { kind: 'SA_GOVERNMENT_APPLICATION_LIST', applications: [] },
      createdAt: 7, updatedAt: 17
    }
  ] : [];
  const journeys = journeyStore();
  const adapter = createSaServicePreparationTaskAdapter({ taskStore: tasks, journeyStore: journeys });
  const result = await adapter.start({ actorId, task: listingTask, now: 100 });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'SA_GOVERNMENT_APPLICATIONS_LISTED');
  assert.deepEqual(result.applications.map((item) => [item.number, item.destination, item.status]), [
    [1, 'SASSA', 'IN_PROGRESS']
  ]);
  assert.equal(tasks.current().status, 'PREPARED');
});


test('resumes the exact numbered actor-owned saved government application', async () => {
  const actorId = 'wa:27820000000';
  const records = new Map();
  const store = {
    async get(owner, id) {
      const value = records.get(id);
      return owner === actorId && value?.actorId === owner ? structuredClone(value) : null;
    },
    async compareAndSwap(owner, id, version, status, next) {
      const current = records.get(id);
      if (owner !== actorId || !current || current.version !== version || current.status !== status) return false;
      records.set(id, structuredClone(next));
      return true;
    },
    async listByActor(owner) {
      return owner === actorId ? [...records.values()].filter((item) => item.actorId === owner).map((item) => structuredClone(item)) : [];
    }
  };
  const original = {
    taskId: 'saved-sassa-task', actorId, capabilityId: 'services.sa_administration',
    intent: 'SASSA', status: 'PLANNED', version: 1,
    entities: [{ type: 'destination', value: 'SASSA' }], pendingQuestion: null,
    createdAt: 10, updatedAt: 10
  };
  records.set(original.taskId, structuredClone(original));
  const journeys = journeyStore();
  const adapter = createSaServicePreparationTaskAdapter({ taskStore: store, journeyStore: journeys });
  const started = await adapter.start({ actorId, task: original, now: 100 });
  assert.equal(started.ok, true);
  assert.equal(started.outcome, 'SA_SERVICE_INFORMATION_REQUIRED');
  const parked = await interruptJourney(journeys, {
    actorId, journeyId: started.journey.journeyId, interruptingTaskId: 'task-that-interrupted-sassa'
  }, 200);
  assert.equal(parked.ok, true);

  const request = {
    taskId: 'resume-request', actorId, capabilityId: 'services.sa_administration',
    intent: 'GOVERNMENT_APPLICATION_RESUME', status: 'PLANNED', version: 1,
    entities: [{ type: 'application_number', value: '1' }], pendingQuestion: null,
    createdAt: 30, updatedAt: 30
  };
  records.set(request.taskId, structuredClone(request));
  const result = await adapter.start({ actorId, task: request, now: 300 });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'SA_SERVICE_PREPARATION_RESUMED');
  assert.equal(result.journey.status, 'ACTIVE');
  assert.equal(result.journey.taskId, original.taskId);
  assert.equal(result.resumedTask.taskId, original.taskId);
  assert.equal(records.get(request.taskId).status, 'PREPARED');
  assert.equal(records.get(original.taskId).status, 'WAITING_FOR_USER_INPUT');
  assert.deepEqual(records.get(original.taskId).pendingQuestion, result.journey.currentQuestion);
});


test('resumed government application keeps its original task through preparation and portal handoff readiness', async () => {
  const actorId = 'wa:27820000000';
  const records = new Map();
  const store = {
    async get(owner, id) {
      const value = records.get(id);
      return owner === actorId && value?.actorId === owner ? structuredClone(value) : null;
    },
    async compareAndSwap(owner, id, version, status, next) {
      const current = records.get(id);
      if (owner !== actorId || !current || current.version !== version || current.status !== status) return false;
      records.set(id, structuredClone(next));
      return true;
    },
    async listByActor(owner) {
      return owner === actorId ? [...records.values()].filter((item) => item.actorId === owner).map((item) => structuredClone(item)) : [];
    }
  };
  const original = {
    taskId: 'saved-sassa-continuation', actorId, capabilityId: 'services.sa_administration',
    intent: 'SASSA', status: 'PLANNED', version: 1, entities: [],
    pendingQuestion: null, confirmedInputs: [], createdAt: 10, updatedAt: 10
  };
  records.set(original.taskId, structuredClone(original));
  const journeys = journeyStore();
  const adapter = createSaServicePreparationTaskAdapter({ taskStore: store, journeyStore: journeys });
  const started = await adapter.start({ actorId, task: original, now: 100 });
  const firstAnswer = await adapter.advance({
    actorId, journey: started.journey, answer: 'SASSA',
    inboundEventId: 'resume-continuation:1', now: 110
  });
  assert.equal(firstAnswer.ok, true);
  const parked = await interruptJourney(journeys, {
    actorId, journeyId: firstAnswer.journey.journeyId, interruptingTaskId: 'task-interrupted-again'
  }, 120);
  assert.equal(parked.ok, true);

  const request = {
    taskId: 'resume-sassa-continuation', actorId, capabilityId: 'services.sa_administration',
    intent: 'GOVERNMENT_APPLICATION_RESUME', status: 'PLANNED', version: 1,
    entities: [{ type: 'application_number', value: '1' }], pendingQuestion: null,
    confirmedInputs: [], createdAt: 30, updatedAt: 30
  };
  records.set(request.taskId, structuredClone(request));
  const resumed = await adapter.start({ actorId, task: request, now: 130 });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.resumedTask.taskId, original.taskId);

  let journey = resumed.journey;
  let outcome;
  for (const [index, answer] of ['Older persons', 'New application', 'Gauteng', 'No notice received'].entries()) {
    outcome = await adapter.advance({
      actorId, journey, answer,
      inboundEventId: 'resume-continuation:' + (index + 2),
      now: 140 + index
    });
    assert.equal(outcome.ok, true);
    journey = outcome.journey;
  }
  assert.equal(outcome.outcome, 'SA_SERVICE_PACK_PREPARED');
  assert.equal(outcome.task.taskId, original.taskId);
  assert.equal(outcome.task.status, 'PREPARED');
  assert.equal(outcome.preparation.kind, 'SA_PUBLIC_SERVICE_PREPARATION');
  assert.equal(outcome.preparation.destination, 'SASSA');
  assert.equal(outcome.preparation.submissionStatus, 'NOT_SUBMITTED');
  assert.equal(records.get(original.taskId).preparedActionRef.kind, 'SA_PUBLIC_SERVICE_PREPARATION');
});

test('routes additional public-service destinations through the same Core preparation journey', async () => {
  const actorId = 'wa:27820000000';
  const task = {
    taskId: 'task-agriculture', actorId, capabilityId: 'services.sa_administration',
    intent: 'GOV_APPLICATION', status: 'PLANNED', version: 1,
    entities: [{ type: 'destination', value: 'agricultural support' }],
    pendingQuestion: null, confirmedInputs: []
  };
  const tasks = taskStore(task);
  const journeys = journeyStore();
  const adapter = createSaServicePreparationTaskAdapter({ taskStore: tasks, journeyStore: journeys });
  const result = await adapter.start({ actorId, task, now: 100 });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'SA_SERVICE_INFORMATION_REQUIRED');
  assert.equal(result.journey.capability, 'services.sa_administration');
  assert.match(result.journey.currentQuestion.text, /farming activity/i);
  assert.equal(tasks.current().status, 'WAITING_FOR_USER_INPUT');
});

test('routes rental housing and legal support through the shared public-service preparation adapter', async () => {
  const actorId = 'wa:27820000000';
  for (const [destination, expectedQuestion] of [
    ['rental dispute', /province and municipality/i],
    ['legal aid', /matter is about/i]
  ]) {
    const task = {
      taskId: 'task-public-' + destination.replace(/[^a-z]+/gi, '-'),
      actorId, capabilityId: 'services.sa_administration',
      intent: 'GOV_APPLICATION', status: 'PLANNED', version: 1,
      entities: [{ type: 'destination', value: destination }],
      pendingQuestion: null, confirmedInputs: []
    };
    const tasks = taskStore(task);
    const journeys = journeyStore();
    const adapter = createSaServicePreparationTaskAdapter({ taskStore: tasks, journeyStore: journeys });
    const result = await adapter.start({ actorId, task, now: 100 });
    assert.equal(result.ok, true);
    assert.equal(result.outcome, 'SA_SERVICE_INFORMATION_REQUIRED');
    assert.equal(result.journey.capability, 'services.sa_administration');
    assert.match(result.journey.currentQuestion.text, expectedQuestion);
  }
});

test('routes licensing, business regulation, tenders and health navigation through shared Core preparation', async () => {
  const actorId = 'wa:27820000000';
  for (const [destination, expectedQuestion] of [
    ['driving licence', /licence or approval/i],
    ['business approval', /CIDB grading/i],
    ['public tenders', /goods or services/i],
    ['health regulator', /what do you need help with/i]
  ]) {
    const task = {
      taskId: 'task-guide-' + destination.replace(/[^a-z]+/gi, '-'),
      actorId, capabilityId: 'services.sa_administration',
      intent: 'GOV_APPLICATION', status: 'PLANNED', version: 1,
      entities: [{ type: 'destination', value: destination }],
      pendingQuestion: null, confirmedInputs: []
    };
    const tasks = taskStore(task);
    const journeys = journeyStore();
    const adapter = createSaServicePreparationTaskAdapter({ taskStore: tasks, journeyStore: journeys });
    const result = await adapter.start({ actorId, task, now: 100 });
    assert.equal(result.ok, true);
    assert.equal(result.outcome, 'SA_SERVICE_INFORMATION_REQUIRED');
    assert.equal(result.journey.capability, 'services.sa_administration');
    assert.match(result.journey.currentQuestion.text, expectedQuestion);
  }
});
