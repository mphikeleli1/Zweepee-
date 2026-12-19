import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGuidedPublicServiceTaskAdapter,
  resolveGuidedPublicServiceAnswerSchema,
  resolveGuidedFinancialReferralAnswerSchema,
  resolveGuidedEducationApplicationAnswerSchema
} from '../src/core/adapters/guidedPublicServiceTaskAdapter.js';

function makeTaskStore(task) {
  let current = structuredClone(task);
  let failNext = false;
  return {
    async get(actorId, taskId) {
      return actorId === current.actorId && taskId === current.taskId
        ? structuredClone(current) : null;
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      if (failNext) { failNext = false; return false; }
      if (actorId !== current.actorId || taskId !== current.taskId ||
          version !== current.version || status !== current.status) return false;
      current = structuredClone(next);
      return true;
    },
    current: () => structuredClone(current),
    failNextWrite: () => { failNext = true; }
  };
}

function makeJourneyStore() {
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

function tenderTask() {
  return {
    actorId: 'wa:+27000000000',
    taskId: 'tender-task-1',
    intent: 'PUBLIC_TENDERS',
    capabilityId: 'public.procurement',
    status: 'PLANNED',
    version: 1,
    entities: []
  };
}

test('public procurement adapter gathers tender requirements one question at a time and prepares only', async () => {
  const task = tenderTask();
  const taskStore = makeTaskStore(task);
  const journeyStore = makeJourneyStore();
  const adapter = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'public.procurement',
    intentGuideMap: { PUBLIC_TENDERS: 'TENDERS' }
  });

  const started = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  assert.equal(started.ok, true);
  assert.equal(started.outcome, 'PUBLIC_SERVICE_INFORMATION_REQUIRED');
  assert.equal(started.task.status, 'WAITING_FOR_USER_INPUT');
  assert.match(started.journey.currentQuestion.text, /goods or services/);
  assert.equal(started.journey.data.stepIndex, 0);
  assert.equal(resolveGuidedPublicServiceAnswerSchema(started.journey).validate('Office stationery'), true);

  const answers = [
    'Office stationery and cleaning supplies',
    'Gauteng',
    'Yes',
    'I am looking for suitable opportunities'
  ];
  let journey = started.journey;
  for (let index = 0; index < answers.length; index++) {
    const advanced = await adapter.advance({
      actorId: task.actorId, journey, answer: answers[index],
      inboundEventId: 'GREEN_API:tender-answer-' + index, now: 2000 + index
    });
    assert.equal(advanced.ok, true);
    if (index < answers.length - 1) {
      assert.equal(advanced.outcome, 'PUBLIC_SERVICE_INFORMATION_REQUIRED');
      assert.equal(advanced.task.status, 'WAITING_FOR_USER_INPUT');
      assert.ok(advanced.journey.currentQuestion);
      journey = advanced.journey;
    } else {
      assert.equal(advanced.outcome, 'PUBLIC_SERVICE_PREPARATION_READY');
      assert.equal(advanced.task.status, 'PREPARED');
      assert.equal(advanced.preparation.kind, 'GUIDED_PUBLIC_SERVICE_PREPARATION');
      assert.equal(advanced.preparation.guideId, 'TENDERS');
      assert.equal(advanced.preparation.officialUrl, 'https://www.etenders.gov.za/');
      assert.equal(advanced.preparation.answers.category, answers[0]);
      assert.equal(advanced.preparation.answers.province, answers[1]);
      assert.equal(advanced.preparation.preparationOnly, true);
      assert.equal(advanced.preparation.externalSubmissionEnabled, false);
      assert.equal(advanced.preparation.professionalAdviceProvided, false);
    }
  }
});

test('NSFAS uses its own public-service guide and does not claim eligibility or submission', async () => {
  const task = {
    actorId: 'wa:+27000000000', taskId: 'nsfas-task-1',
    intent: 'NSFAS', capabilityId: 'services.sa_administration',
    status: 'PLANNED', version: 1, entities: []
  };
  const adapter = createGuidedPublicServiceTaskAdapter({
    taskStore: makeTaskStore(task), journeyStore: makeJourneyStore(),
    capabilityId: 'services.sa_administration',
    intentGuideMap: { NSFAS: 'NSFAS', SASSA: 'SASSA' }
  });
  const result = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  assert.equal(result.ok, true);
  assert.equal(result.journey.data.guideId, 'NSFAS');
  assert.match(result.journey.currentQuestion.text, /What is happening with your NSFAS/);
  assert.equal(result.task.status, 'WAITING_FOR_USER_INPUT');
});

test('public-service adapter reconciles a completed journey if task preparation write fails', async () => {
  const task = tenderTask();
  const taskStore = makeTaskStore(task);
  const journeyStore = makeJourneyStore();
  const adapter = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'public.procurement',
    intentGuideMap: { PUBLIC_TENDERS: 'TENDERS' }
  });
  const started = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  let journey = started.journey;
  const answers = ['Agricultural equipment', 'Limpopo', 'Not yet', 'Find opportunities'];
  for (let index = 0; index < answers.length - 1; index++) {
    const result = await adapter.advance({
      actorId: task.actorId, journey, answer: answers[index],
      inboundEventId: 'GREEN_API:recover-' + index, now: 2000 + index
    });
    assert.equal(result.ok, true);
    journey = result.journey;
  }
  taskStore.failNextWrite();
  const final = await adapter.advance({
    actorId: task.actorId, journey, answer: answers[3],
    inboundEventId: 'GREEN_API:recover-final', now: 3000
  });
  assert.equal(final.ok, false);
  assert.equal(final.code, 'PUBLIC_SERVICE_PREPARATION_STATE_SYNC_PENDING');
  assert.equal(taskStore.current().status, 'WAITING_FOR_USER_INPUT');

  const recovered = await adapter.reconcile({
    actorId: task.actorId, journeyId: journey.journeyId, now: 4000
  });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.task.status, 'PREPARED');
  assert.equal(recovered.preparation.externalSubmissionEnabled, false);
  assert.equal((await journeyStore.get(task.actorId, journey.journeyId)).status, 'COMPLETED');
});

test('public-service adapter does not create a journey for a cancelled task', async () => {
  const task = { ...tenderTask(), status: 'CANCELLED', version: 2 };
  const journeys = makeJourneyStore();
  const adapter = createGuidedPublicServiceTaskAdapter({
    taskStore: makeTaskStore(task), journeyStore: journeys,
    capabilityId: 'public.procurement', intentGuideMap: { PUBLIC_TENDERS: 'TENDERS' }
  });
  const result = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'PUBLIC_SERVICE_TASK_NOT_STARTABLE');
  assert.equal(await journeys.get(task.actorId, 'guided-public-service-' + task.taskId), null);
});

test('public-service adapter rejects cross-capability and unsupported task execution', async () => {
  const task = tenderTask();
  const adapter = createGuidedPublicServiceTaskAdapter({
    taskStore: makeTaskStore(task), journeyStore: makeJourneyStore(),
    capabilityId: 'public.procurement', intentGuideMap: { PUBLIC_TENDERS: 'TENDERS' }
  });
  const rejected = await adapter.start({
    actorId: task.actorId,
    task: { ...task, intent: 'NSFAS', capabilityId: 'public.procurement' }
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, 'INVALID_GUIDED_PUBLIC_SERVICE_TASK');
});


test('insurance navigation prepares a source-backed financial-services referral without advice or transactions', async () => {
  const task = { actorId: 'wa:+27000000000', taskId: 'insurance-task-1', intent: 'INSURANCE', capabilityId: 'services.insurance_navigation', status: 'PLANNED', version: 1, entities: [] };
  const taskStore = makeTaskStore(task), journeyStore = makeJourneyStore();
  const adapter = createGuidedPublicServiceTaskAdapter({ taskStore, journeyStore, capabilityId: 'services.insurance_navigation', intentGuideMap: { INSURANCE: 'FINANCIAL_REFERRALS' }, adapterId: 'core.guided-financial-referral.v1', preparationKind: 'GUIDED_FINANCIAL_REFERRAL_PREPARATION' });
  const started = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  assert.equal(started.ok, true); assert.equal(started.task.status, 'WAITING_FOR_USER_INPUT');
  assert.match(started.journey.currentQuestion.text, /insurance, funeral cover, credit/i);
  assert.equal(resolveGuidedFinancialReferralAnswerSchema(started.journey).validate('Insurance policy complaint'), true);
  assert.equal(resolveGuidedPublicServiceAnswerSchema(started.journey), null);
  const answers = ['Insurance policy complaint','Example Insurer public brand name','FSP 12345','Prepare a complaint pack','I contacted the provider and received a written response','A complaint evidence pack'];
  let journey = started.journey, result;
  for (let index = 0; index < answers.length; index++) {
    result = await adapter.advance({ actorId: task.actorId, journey, answer: answers[index], inboundEventId: 'GREEN_API:insurance-answer-' + index, now: 2000 + index });
    assert.equal(result.ok, true);
    if (index < answers.length - 1) { assert.equal(result.task.status, 'WAITING_FOR_USER_INPUT'); journey = result.journey; }
  }
  assert.equal(result.outcome, 'PUBLIC_SERVICE_PREPARATION_READY'); assert.equal(result.task.status, 'PREPARED');
  assert.equal(result.preparation.kind, 'GUIDED_FINANCIAL_REFERRAL_PREPARATION');
  assert.equal(result.preparation.adapter, 'core.guided-financial-referral.v1');
  assert.equal(result.preparation.officialUrl, 'https://www.fsca.co.za/');
  assert.equal(result.preparation.preparationOnly, true); assert.equal(result.preparation.externalSubmissionEnabled, false);
  assert.equal(result.preparation.professionalAdviceProvided, false); assert.match(result.preparation.nextStep, /FSCA official channels/i);
});


test('education applications prepare a distinct school, university and TVET pathway without submitting or deciding admission', async () => {
  const task = { actorId: 'wa:+27000000000', taskId: 'education-task-1', intent: 'EDUCATION_APPLICATION', capabilityId: 'education.applications', status: 'PLANNED', version: 1, entities: [] };
  const taskStore = makeTaskStore(task), journeyStore = makeJourneyStore();
  const adapter = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'education.applications',
    intentGuideMap: { EDUCATION_APPLICATION: 'EDUCATION_APPLICATIONS' },
    adapterId: 'core.guided-education-application.v1',
    preparationKind: 'GUIDED_EDUCATION_APPLICATION_PREPARATION'
  });
  const started = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  assert.equal(started.ok, true);
  assert.equal(started.task.status, 'WAITING_FOR_USER_INPUT');
  assert.match(started.journey.currentQuestion.text, /school place, university, TVET college/i);
  assert.equal(resolveGuidedEducationApplicationAnswerSchema(started.journey).validate('University degree'), true);
  assert.equal(resolveGuidedPublicServiceAnswerSchema(started.journey), null);
  const answers = ['University degree','Already matriculated','University of Johannesburg','BCom','Gauteng','2027 first semester; not yet applied','Final matric results and proof of residence'];
  let journey = started.journey, result;
  for (let index = 0; index < answers.length; index++) {
    result = await adapter.advance({ actorId: task.actorId, journey, answer: answers[index], inboundEventId: 'GREEN_API:education-answer-' + index, now: 2000 + index });
    assert.equal(result.ok, true);
    if (index < answers.length - 1) { assert.equal(result.task.status, 'WAITING_FOR_USER_INPUT'); journey = result.journey; }
  }
  assert.equal(result.outcome, 'PUBLIC_SERVICE_PREPARATION_READY');
  assert.equal(result.task.status, 'PREPARED');
  assert.equal(result.preparation.kind, 'GUIDED_EDUCATION_APPLICATION_PREPARATION');
  assert.equal(result.preparation.adapter, 'core.guided-education-application.v1');
  assert.equal(result.preparation.guideId, 'EDUCATION_APPLICATIONS');
  assert.equal(result.preparation.officialUrl, 'https://www.education.gov.za/FurtherStudies/Howtoapply.aspx');
  assert.equal(result.preparation.preparationOnly, true);
  assert.equal(result.preparation.externalSubmissionEnabled, false);
  assert.equal(result.preparation.professionalAdviceProvided, false);
  assert.match(result.preparation.nextStep, /TVET applicants should confirm the route directly with the college/i);
  assert.match(result.preparation.nextStep, /some KwaZulu-Natal institutions use the Central Applications Office/i);
});


test('generic government requests identify the service without requiring the user to know the department', async () => {
  const task = { actorId: 'wa:+27000000000', taskId: 'gov-task-1', intent: 'GOV_APPLICATION', capabilityId: 'services.sa_administration', status: 'PLANNED', version: 1, entities: [] };
  const adapter = createGuidedPublicServiceTaskAdapter({
    taskStore: makeTaskStore(task), journeyStore: makeJourneyStore(),
    capabilityId: 'services.sa_administration',
    intentGuideMap: { GOV_APPLICATION: 'GOVERNMENT_NAVIGATION', PUBLIC_SERVICE_GOVERNMENT: 'GOVERNMENT_NAVIGATION' }
  });
  const started = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  assert.equal(started.ok, true);
  assert.match(started.journey.currentQuestion.text, /do not need to know the department/i);
  const answers = ['My municipal water bill is wrong and I need it corrected', 'Johannesburg, Gauteng', 'A correction', 'I have not contacted the municipality yet'];
  let journey = started.journey, result;
  for (let index = 0; index < answers.length; index++) {
    result = await adapter.advance({ actorId: task.actorId, journey, answer: answers[index], inboundEventId: 'GREEN_API:gov-answer-' + index, now: 2000 + index });
    assert.equal(result.ok, true);
    if (index < answers.length - 1) journey = result.journey;
  }
  assert.equal(result.task.status, 'PREPARED');
  assert.equal(result.preparation.guideId, 'GOVERNMENT_NAVIGATION');
  assert.equal(result.preparation.destinationResolution.status, 'SUGGESTED');
  assert.equal(result.preparation.suggestedDestination.id, 'MUNICIPAL');
  assert.equal(result.preparation.officialUrl, 'https://www.gov.za/about-government/government-system/local-government');
  assert.match(result.preparation.nextStep, /Suggested official route: Municipal services and bills/i);
  assert.equal(result.preparation.externalSubmissionEnabled, false);
});

test('generic government routing fails safely when more than one department matches', async () => {
  const task = { actorId: 'wa:+27000000000', taskId: 'gov-ambiguous-1', intent: 'PUBLIC_SERVICE_GOVERNMENT', capabilityId: 'services.sa_administration', status: 'PLANNED', version: 1, entities: [] };
  const adapter = createGuidedPublicServiceTaskAdapter({
    taskStore: makeTaskStore(task), journeyStore: makeJourneyStore(),
    capabilityId: 'services.sa_administration',
    intentGuideMap: { GOV_APPLICATION: 'GOVERNMENT_NAVIGATION', PUBLIC_SERVICE_GOVERNMENT: 'GOVERNMENT_NAVIGATION' }
  });
  const started = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  const answers = ['I need help with a birth certificate and water bill', 'Johannesburg', 'Information', 'No'];
  let journey = started.journey, result;
  for (let index = 0; index < answers.length; index++) {
    result = await adapter.advance({ actorId: task.actorId, journey, answer: answers[index], inboundEventId: 'GREEN_API:gov-ambiguous-' + index, now: 2000 + index });
    assert.equal(result.ok, true);
    if (index < answers.length - 1) journey = result.journey;
  }
  assert.equal(result.preparation.destinationResolution.status, 'AMBIGUOUS');
  assert.equal(result.preparation.suggestedDestination, null);
  assert.match(result.preparation.nextStep, /More than one government destination may fit/i);
  assert.equal(result.preparation.officialUrl, 'https://www.gov.za/services');
});

test('generic government requests with no known destination use the official government directory', async () => {
  const task = { actorId: 'wa:+27000000000', taskId: 'gov-general-1', intent: 'GOV_APPLICATION', capabilityId: 'services.sa_administration', status: 'PLANNED', version: 1, entities: [] };
  const adapter = createGuidedPublicServiceTaskAdapter({
    taskStore: makeTaskStore(task), journeyStore: makeJourneyStore(),
    capabilityId: 'services.sa_administration',
    intentGuideMap: { GOV_APPLICATION: 'GOVERNMENT_NAVIGATION' }
  });
  const started = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  const answers = ['I need help with an unfamiliar national department service', 'National', 'Information', 'No'];
  let journey = started.journey, result;
  for (let index = 0; index < answers.length; index++) {
    result = await adapter.advance({ actorId: task.actorId, journey, answer: answers[index], inboundEventId: 'GREEN_API:gov-general-' + index, now: 2000 + index });
    assert.equal(result.ok, true);
    if (index < answers.length - 1) journey = result.journey;
  }
  assert.equal(result.preparation.destinationResolution.status, 'GENERAL_DIRECTORY');
  assert.equal(result.preparation.officialUrl, 'https://www.gov.za/services');
  assert.equal(result.preparation.suggestedDestination, null);
});
