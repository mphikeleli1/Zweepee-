import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplicationPackJourneyAdapter } from '../src/core/adapters/applicationPackJourney.js';
import { interruptJourney } from '../src/core/journeys/journeyManager.js';
import { dispatchPlannedTasks } from '../src/core/orchestration/inboundCoordinator.js';

const profile = {
  candidateId: 'candidate-1', fullName: 'Thabo Example', phone: '+27123456789',
  email: 'thabo@example.com', targetRole: 'Store Manager',
  skills: ['stock control'], experience: [{ title: 'Store Manager', description: 'Managed stock control.' }],
  education: [{ qualification: 'Matric' }]
};

function stores() {
  const journeys = new Map();
  const tasks = new Map();
  const journeyStore = {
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
      const key = actorId + ':' + journeyId;
      const current = journeys.get(key);
      if (!current || current.version !== version) return false;
      journeys.set(key, structuredClone(next)); return true;
    },
    async listByActor(actorId) {
      return [...journeys.values()].filter(item => item.actorId === actorId).map(item => structuredClone(item));
    }
  };
  const taskStore = {
    async get(actorId, taskId) {
      const item = tasks.get(actorId + ':' + taskId);
      return item ? structuredClone(item) : null;
    },
    async listByActor(actorId) {
      return [...tasks.values()].filter(item => item.actorId === actorId).map(item => structuredClone(item));
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      const key = actorId + ':' + taskId;
      const current = tasks.get(key);
      if (!current || current.version !== version || current.status !== status) return false;
      tasks.set(key, structuredClone(next)); return true;
    }
  };
  return { journeyStore, taskStore, journeys, tasks };
}

function makeDb({ verified = 1, questions = ['Do you have a valid driver licence?'], documents = [] } = {}) {
  return {
    prepare(sql) {
      assert.match(sql, /FROM employment_vacancies/);
      return { bind(id, now) {
        assert.equal(id, 'vac-1');
        return { async first() {
          return verified ? {
            vacancy_id: 'vac-1', title: 'Store Manager', company_name: 'Example Retail',
            location: 'Sandton', description: 'Manage stock control.',
            requirements: 'Retail experience', application_url: 'https://example.com/apply',
            source_name: 'Verified feed', source_reference: 'feed:vac-1',
            source_verified: verified, expires_at: null,
            raw_json: JSON.stringify({ applicationQuestions: questions, requiredDocuments: documents })
          } : null;
        } };
      } };
    }
  };
}

function plannedTask() {
  return {
    schemaVersion: 1, actorId: 'wa:27820000000', taskId: 'task-application-1',
    intent: 'JOB_SEEKING', capabilityId: 'employment.candidate', status: 'PLANNED',
    version: 1, entities: [{ type: 'vacancy_reference', value: 'vac-1' }],
    pendingQuestion: null, preparedActionRef: null, createdAt: 1, updatedAt: 1
  };
}

test('application-pack journey persists screening answers, review and safe prepared boundary in D1 journey state', async () => {
  const store = stores();
  store.tasks.set('wa:27820000000:task-application-1', plannedTask());
  const adapter = createApplicationPackJourneyAdapter({
    db: makeDb(), ...store, async resolveCandidateProfile(actorId) {
      assert.equal(actorId, 'wa:27820000000'); return profile;
    }
  });
  const started = await adapter.start({
    actorId: 'wa:27820000000',
    task: plannedTask(),
    now: 100
  });
  assert.equal(started.ok, true);
  assert.equal(started.outcome, 'APPLICATION_PACK_SCREENING_STARTED');
  assert.match(started.journey.currentQuestion.text, /valid driver licence/);
  assert.equal(started.journey.data.pack.submissionStatus, 'NOT_SUBMITTED');
  assert.equal(started.submitted, false);

  const answered = await adapter.advance({
    actorId: 'wa:27820000000', journey: started.journey,
    answer: 'Yes, I hold a valid driver licence.', inboundEventId: 'GREEN_API:event-1', now: 200
  });
  assert.equal(answered.ok, true);
  assert.equal(answered.outcome, 'APPLICATION_PACK_READY_FOR_REVIEW');
  assert.equal(answered.journey.data.pack.screeningAnswers[0].answer, 'Yes, I hold a valid driver licence.');
  assert.equal(answered.journey.data.pack.screeningAnswers[0].status, 'CANDIDATE_SUPPLIED_REVIEW_REQUIRED');

  const reviewed = await adapter.advance({
    actorId: 'wa:27820000000', journey: answered.journey, answer: 'yes', now: 300
  });
  assert.equal(reviewed.ok, true);
  assert.equal(reviewed.outcome, 'APPLICATION_PACK_REVIEWED_NOT_SUBMITTED');
  assert.equal(reviewed.journey.data.reviewedAt, 300);
  assert.match(reviewed.journey.currentQuestion.text, /Nothing has been submitted/);

  const acknowledged = await adapter.advance({
    actorId: 'wa:27820000000', journey: reviewed.journey, answer: 'understood', now: 400
  });
  assert.equal(acknowledged.ok, true);
  assert.equal(acknowledged.outcome, 'APPLICATION_PACK_PREPARED_NOT_SUBMITTED');
  assert.equal(acknowledged.journey.status, 'COMPLETED');
  assert.equal(acknowledged.task.status, 'PREPARED');
  assert.equal(acknowledged.task.preparedActionRef.submissionStatus, 'NOT_SUBMITTED');
  assert.equal(acknowledged.submitted, false);
});

test('application-pack start fails closed for unverified or stale vacancies', async () => {
  const store = stores();
  store.tasks.set('wa:27820000000:task-application-1', plannedTask());
  const adapter = createApplicationPackJourneyAdapter({
    db: makeDb({ verified: 0 }), ...store,
    async resolveCandidateProfile() { return profile; }
  });
  const result = await adapter.start({ actorId: 'wa:27820000000', task: plannedTask(), now: 100 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'APPLICATION_VACANCY_NOT_CURRENT_AND_VERIFIED');
  assert.equal(store.journeys.size, 0);
});

test('application-pack answer schema is tied to this adapter and exact stage contract', async () => {
  const { resolveApplicationPackAnswerSchema } = await import('../src/core/adapters/applicationPackJourney.js');
  const schema = resolveApplicationPackAnswerSchema({
    capability: 'employment.candidate',
    data: { adapter: 'employment.application_pack', pack: {} },
    currentQuestion: { answerContract: { type: 'choice', values: ['yes', 'no'] } }
  });
  assert.equal(schema.validate('yes'), true);
  assert.equal(schema.validate('YES'), true);
  assert.equal(schema.validate('maybe'), false);
  assert.equal(resolveApplicationPackAnswerSchema({
    capability: 'employment.candidate', data: { adapter: 'other' }, currentQuestion: {}
  }), null);
});

test('application pack refreshes candidate-owned documents before accepting review', async () => {
  const store = stores();
  store.tasks.set('wa:27820000000:task-application-1', plannedTask());
  let profileReads = 0;
  const adapter = createApplicationPackJourneyAdapter({
    db: makeDb({ questions: [], documents: ['Matric certificate'] }),
    ...store,
    async resolveCandidateProfile() {
      profileReads++;
      return profileReads === 1 ? profile : {
        ...profile,
        documents: [{
          objectKey: 'candidate-docs/matric.pdf',
          fileName: 'matric.pdf',
          contentType: 'application/pdf',
          classification: 'QUALIFICATION',
          classificationConfirmed: true
        }]
      };
    }
  });
  const started = await adapter.start({
    actorId: 'wa:27820000000', task: plannedTask(), now: 100
  });
  assert.equal(started.ok, true);
  assert.equal(started.journey.data.pack.readyForSubmission, false);
  const reviewed = await adapter.advance({
    actorId: 'wa:27820000000', journey: started.journey, answer: 'yes', now: 200
  });
  assert.equal(reviewed.ok, true);
  assert.equal(reviewed.outcome, 'APPLICATION_PACK_REVIEWED_NOT_SUBMITTED');
  assert.equal(reviewed.journey.data.pack.readyForSubmission, true);
  assert.equal(reviewed.journey.data.pack.documentChecklist[0].status, 'AVAILABLE_CANDIDATE_DOCUMENT');
  assert.equal(profileReads, 2);
});

test('application answer correction is vacancy-bound, replay-safe and resumes the original review journey', async () => {
  const store = stores();
  const originalTask = plannedTask();
  store.tasks.set('wa:27820000000:task-application-1', originalTask);
  const adapter = createApplicationPackJourneyAdapter({
    db: makeDb(), ...store, async resolveCandidateProfile() { return profile; }
  });
  const started = await adapter.start({
    actorId: 'wa:27820000000', task: originalTask, now: 100
  });
  const answered = await adapter.advance({
    actorId: 'wa:27820000000', journey: started.journey,
    answer: 'Yes, I hold a valid driver licence.', inboundEventId: 'event:screening-1', now: 200
  });
  const parked = await interruptJourney(store.journeyStore, {
    actorId: 'wa:27820000000',
    journeyId: answered.journey.journeyId,
    interruptingTaskId: 'task-correction-1',
    expectedVersion: answered.journey.version
  }, 250);
  assert.equal(parked.ok, true);

  const correctionTask = {
    schemaVersion: 1, actorId: 'wa:27820000000', taskId: 'task-correction-1',
    intent: 'APPLICATION_ANSWER_CORRECTION', capabilityId: 'employment.candidate',
    status: 'PLANNED', version: 1, interruptedJourneyId: parked.journey.journeyId,
    entities: [
      { type: 'vacancy_reference', value: 'vac-1' },
      { type: 'question_number', value: '1' }
    ],
    pendingQuestion: null, preparedActionRef: null, createdAt: 2, updatedAt: 2
  };
  store.tasks.set('wa:27820000000:task-correction-1', correctionTask);
  const correctionStarted = await adapter.start({
    actorId: 'wa:27820000000', task: correctionTask, now: 260
  });
  assert.equal(correctionStarted.ok, true);
  assert.equal(correctionStarted.outcome, 'APPLICATION_CORRECTION_ANSWER_REQUESTED');

  const corrected = await adapter.advance({
    actorId: 'wa:27820000000', journey: correctionStarted.journey,
    answer: 'No, I do not hold a valid driver licence.',
    inboundEventId: 'event:correction-1', now: 300
  });
  assert.equal(corrected.ok, true);
  assert.equal(corrected.outcome, 'APPLICATION_ANSWER_CORRECTION_SAVED');
  assert.equal(corrected.task.status, 'PREPARED');

  const target = await store.journeyStore.get('wa:27820000000', parked.journey.journeyId);
  assert.equal(target.status, 'PARKED');
  assert.equal(target.data.pack.screeningAnswers[0].answer, 'No, I do not hold a valid driver licence.');
  assert.equal(target.data.pack.screeningAnswers[0].answerHistory.length, 1);

  const replay = await adapter.advance({
    actorId: 'wa:27820000000',
    journey: corrected.journey,
    answer: 'No, I do not hold a valid driver licence.',
    inboundEventId: 'event:correction-1',
    now: 350
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  const targetAfterReplay = await store.journeyStore.get('wa:27820000000', parked.journey.journeyId);
  assert.equal(targetAfterReplay.data.pack.screeningAnswers[0].answerHistory.length, 1);

  const dispatched = await dispatchPlannedTasks({
    actorId: 'wa:27820000000',
    taskStore: store.taskStore,
    taskAdapters: {},
    journeyStore: store.journeyStore,
    now: () => 400
  });
  assert.equal(dispatched.ok, true);
  assert.equal(dispatched.resumedJourney.status, 'ACTIVE');
  assert.equal(dispatched.resumedJourney.currentQuestion.questionId, 'application:review');
});
