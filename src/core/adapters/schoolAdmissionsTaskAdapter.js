/**
 * School admissions preparation for South African public schools.
 *
 * Learner names, identity numbers and documents are deliberately not collected
 * in the generic journey. A minimal guardian/learner profile and application
 * draft are persisted only through the dedicated encrypted education store.
 * This adapter does not log in to provincial portals or submit applications.
 */
import { createJourney, getJourney, advanceJourney } from '../journeys/journeyManager.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';

const ADAPTER = 'core.education.school-admissions.v1';
const PROVINCES = Object.freeze([
  'Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo',
  'Mpumalanga', 'Northern Cape', 'North West', 'Western Cape'
]);
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const clean = (value, max = 160) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const normalize = (value) => clean(value, 240).toLowerCase().replace(/\s+/g, ' ');
const QUESTION_STEPS = Object.freeze([
  { key: 'learnerLabel', question: 'To keep children separate without collecting a child’s name here, give this learner a simple label such as Child 1 or Child 2. Reuse the same label for this learner in future.' },
  { key: 'province', question: 'Which province must the public school be in? Reply with the province name.' },
  { key: 'academicYear', question: 'Which school year are you applying for? Enter the year, for example 2027.' },
  { key: 'grade', question: 'Which grade does the learner need: Grade R or Grade 1–12? Enter the grade only.' },
  { key: 'alreadyApplied', question: 'Have you already submitted an application for this learner for that school year? Reply YES or NO. This determines which official process applies.' },
  { key: 'area', question: 'Which suburb or town should we use to identify the relevant schools or education district? Do not send a street address.' },
  { key: 'school', question: 'Which school would you like to apply to? If you do not know yet, reply NOT SURE. We will not claim that a school has space or is accepting applications.' },
  { key: 'authority', question: "Before creating the learner's encrypted draft, confirm your authority by replying exactly: I confirm I am the parent or legal guardian and authorised to manage this learner's school application." }
]);
const PROVINCE_LOOKUP = new Map(PROVINCES.map((province) => [normalize(province), province]));

function questionAt(index) {
  const step = QUESTION_STEPS[index];
  return step ? {
    questionId: 'school-admissions:' + step.key,
    text: step.question,
    answerContract: { type: 'free_text', maxLength: 240 }
  } : null;
}

export function resolveSchoolAdmissionsAnswerSchema(journey) {
  if (journey?.capability !== 'education.applications' ||
      journey.data?.adapter !== ADAPTER || !journey.currentQuestion) return null;
  const index = Number(journey.data.stepIndex);
  const step = QUESTION_STEPS[index];
  if (!step || journey.currentQuestion.questionId !== 'school-admissions:' + step.key) return null;
  return {
    contract: journey.currentQuestion.answerContract,
    validate(answer) {
      if (typeof answer !== 'string' || !answer.trim() || answer.trim().length > 240) return false;
      const value = answer.trim();
      switch (step.key) {
        case 'learnerLabel':
          return /^[a-zA-Z0-9][a-zA-Z0-9 -]{0,47}$/.test(value);
        case 'province':
          return PROVINCE_LOOKUP.has(normalize(value));
        case 'academicYear': {
          const year = Number(value);
          return /^\\d{4}$/.test(value) && Number.isInteger(year) && year >= 2026 && year <= 2200;
        }
        case 'grade': {
          const grade = normalize(value).replace(/^grade\\s*/, '');
          return grade === 'r' || (/^\\d{1,2}$/.test(grade) && Number(grade) >= 1 && Number(grade) <= 12);
        }
        case 'alreadyApplied':
          return ['yes', 'no'].includes(normalize(value));
        case 'area':
          return value.length >= 2;
        case 'school':
          return value.length >= 2;
        case 'authority':
          return normalize(value) === "i confirm i am the parent or legal guardian and authorised to manage this learner's school application.";
        default:
          return false;
      }
    }
  };
}

export function createSchoolAdmissionsTaskAdapter({ taskStore, journeyStore, educationStore, now = () => Date.now() } = {}) {
  if (!taskStore || !journeyStore) throw new TypeError('Core task and journey stores are required');
  const supportedIntents = educationStore ? Object.freeze(['EDUCATION_APPLICATION']) : Object.freeze([]);

  async function syncQuestion(actorId, taskId, question, timestamp) {
    const found = await getTask(taskStore, actorId, taskId);
    if (!found.ok) return found;
    if (found.task.status === 'WAITING_FOR_USER_INPUT' &&
        JSON.stringify(found.task.pendingQuestion) === JSON.stringify(question)) {
      return { ok: true, task: found.task, replay: true };
    }
    if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) return fail('SCHOOL_ADMISSIONS_TASK_STATE_CONFLICT');
    return transitionTask(taskStore, {
      actorId, taskId, expectedVersion: found.task.version,
      nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
    }, timestamp);
  }

  async function prepare(actorId, task, data, timestamp) {
    const province = PROVINCE_LOOKUP.get(normalize(data.answers.province));
    if (!province) return fail('SCHOOL_ADMISSIONS_PROVINCE_NOT_RECOGNISED');
    const year = Number(data.answers.academicYear);
    if (!Number.isInteger(year) || year < 2026 || year > 2200) return fail('SCHOOL_ADMISSIONS_YEAR_INVALID');
    const gradeText = normalize(data.answers.grade).replace(/^grade\s*/, '');
    const grade = gradeText === 'r' ? 'R' : Number(gradeText);
    if (!(grade === 'R' || (Number.isInteger(grade) && grade >= 1 && grade <= 12))) {
      return fail('SCHOOL_ADMISSIONS_GRADE_INVALID');
    }
    const alreadyApplied = normalize(data.answers.alreadyApplied);
    if (!['yes', 'no'].includes(alreadyApplied)) return fail('SCHOOL_ADMISSIONS_PRIOR_APPLICATION_ANSWER_INVALID');
    const area = clean(data.answers.area, 100);
    const preferredSchool = clean(data.answers.school, 160);
    if (!area || !preferredSchool) return fail('SCHOOL_ADMISSIONS_LOCATION_OR_SCHOOL_MISSING');
    const authorityStatement = "i confirm i am the parent or legal guardian and authorised to manage this learner's school application.";
    if (normalize(data.answers.authority) !== authorityStatement) {
      return fail('GUARDIAN_AUTHORITY_CONFIRMATION_REQUIRED');
    }

    const learnerLabel = clean(data.answers.learnerLabel, 48);
    if (!learnerLabel || !/^[a-zA-Z0-9 -]+$/.test(learnerLabel)) return fail('SCHOOL_ADMISSIONS_LEARNER_LABEL_INVALID');
    const learnerSlug = learnerLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36);
    if (!learnerSlug) return fail('SCHOOL_ADMISSIONS_LEARNER_LABEL_INVALID');
    const learnerProfileId = 'school-learner-' + learnerSlug;
    const guardianProfileId = 'school-guardian-' + actorId.slice(-32);
    const existingGuardian = await educationStore.getProfile(actorId, guardianProfileId);
    if (!existingGuardian) {
      const guardian = await educationStore.createProfile(actorId, {
        profileId: guardianProfileId, profileType: 'PARENT_GUARDIAN',
        displayName: 'Parent or guardian profile', createdAt: timestamp
      });
      if (!guardian.ok) return guardian;
    } else if (existingGuardian.profileType !== 'PARENT_GUARDIAN' || existingGuardian.actorId !== actorId) {
      return fail('SCHOOL_ADMISSIONS_GUARDIAN_PROFILE_CONFLICT');
    }
    const existingLearner = await educationStore.getProfile(actorId, learnerProfileId);
    if (!existingLearner) {
      const learner = await educationStore.createProfile(actorId, {
        profileId: learnerProfileId, profileType: 'LEARNER',
        displayName: learnerLabel,
        guardianProfileId, guardianAuthorityConfirmed: true,
        guardianConsentAt: timestamp, createdAt: timestamp
      });
      if (!learner.ok) return learner;
    } else if (existingLearner.profileType !== 'LEARNER' || existingLearner.guardianProfileId !== guardianProfileId) {
      return fail('SCHOOL_ADMISSIONS_LEARNER_PROFILE_CONFLICT');
    }
    const applicationId = 'school-application-' + task.taskId;
    let application = await educationStore.getApplication(actorId, applicationId);
    if (!application) {
      const created = await educationStore.createApplication(actorId, {
        applicationId, ownerActorId: actorId, subjectProfileId: learnerProfileId,
        providerId: province === 'Gauteng' ? 'GAUTENG_DEPARTMENT_OF_EDUCATION' : 'PROVINCIAL_EDUCATION_DEPARTMENT',
        institutionId: normalize(preferredSchool) === 'not sure' ? 'SCHOOL_NOT_SELECTED' : preferredSchool,
        applicationType: alreadyApplied === 'yes' ? 'EXISTING_APPLICATION_FOLLOW_UP' : 'PUBLIC_SCHOOL_ADMISSION',
        academicYear: year, createdAt: timestamp
      });
      if (!created.ok) return created;
      application = created.application;
    }

    const isGautengLateWindow = province === 'Gauteng' && year === 2027 &&
      (grade === 1 || grade === 8) && alreadyApplied === 'no' &&
      timestamp >= Date.parse('2026-12-17T00:00:00+02:00') &&
      timestamp <= Date.parse('2027-01-31T23:59:59+02:00');
    const isGautengExisting = province === 'Gauteng' && year === 2027 && alreadyApplied === 'yes';
    const guidance = isGautengLateWindow
      ? {
          route: 'GDE_2027_LATE_APPLICATION_WINDOW',
          officialUrl: 'https://www.gdeadmissions.gov.za/',
          exploreSchoolsUrl: 'https://www.gdeadmissions.gov.za/explore-schools/',
          admissionsCalendarUrl: 'https://www.gdeadmissions.gov.za/admissions-phases/',
          nationalAdmissionsGuidanceUrl: 'https://www.education.gov.za/Informationfor/Parents/SchoolAdmissions/tabid/597/Default.aspx',
          deadline: '2027-01-31',
          support: { phone: '0800 000 789', whatsapp: '060 891 0361', email: 'gdeinfo@gauteng.gov.za' },
          requiredDocuments: [
            'Parent or guardian identity document or passport',
            'Learner birth certificate or passport',
            'Permanent residence or study permit, where applicable',
            'Proof of home address',
            'Proof of work address',
            ...(grade === 8 ? ['Most recent Grade 7 school report'] : []),
            ...(grade === 1 ? ['Clinic card or immunisation report'] : [])
          ],
          restrictions: [
            'This late window is only for new Grade 1 and Grade 8 applications for the 2027 school year.',
            'Only schools with available space are shown by the official portal.',
            'A late applicant may select ONE school only.',
            'Once submitted, placement at that school is final; the late process does not allow declining the placement or lodging an objection or appeal.'
          ],
          nextStep: 'Review the official portal carefully. Do not submit until you understand that only one available school may be selected and the placement is final.'
        }
      : isGautengExisting
        ? {
            route: 'GDE_EXISTING_2027_APPLICATION',
            officialUrl: 'https://www.gdeadmissions.gov.za/',
            exploreSchoolsUrl: 'https://www.gdeadmissions.gov.za/explore-schools/',
            admissionsCalendarUrl: 'https://www.gdeadmissions.gov.za/admissions-phases/',
            nationalAdmissionsGuidanceUrl: 'https://www.education.gov.za/Informationfor/Parents/SchoolAdmissions/tabid/597/Default.aspx',
            restrictions: [
              'Do not create a second late application for a learner who already applied in the main 2027 cycle.',
              'Use the existing application account to check status, outstanding documents, placement or transfer offers.',
              'The incomplete-application correction window reported for December 8–15, 2026 has closed.'
            ],
            nextStep: 'Sign in to the existing GDE admissions account and follow the current status shown there. Contact GDE for case-specific assistance.'
          }
        : {
            route: 'PROVINCIAL_PROCESS_REQUIRES_CURRENT_VERIFICATION',
            officialUrl: 'https://www.education.gov.za/AboutUs/ProvincialDepartments.aspx',
            nationalAdmissionsGuidanceUrl: 'https://www.education.gov.za/Informationfor/Parents/SchoolAdmissions/tabid/597/Default.aspx',
            districtDirectoryUrl: 'https://www.education.gov.za/Informationfor/EducationDistricts.aspx',
            restrictions: [
              'The current application window, grade coverage, school availability and submission rules must be checked with the relevant provincial education department.',
              'The preferred school has not been independently verified for public status, grade offering, capacity or application availability.'
            ],
            nextStep: 'Identify the responsible provincial education district and verify its current official admissions process before submitting.'
          };

    const prepared = {
      kind: 'PUBLIC_SCHOOL_ADMISSIONS_PREPARATION',
      applicationId,
      learnerProfileId,
      province,
      academicYear: year,
      grade,
      area,
      preferredSchool: normalize(preferredSchool) === 'not sure' ? null : preferredSchool,
      guidance,
      status: 'DRAFT_NOT_SUBMITTED',
      sensitiveDocumentsCollected: false,
      providerSubmission: 'NOT_CONNECTED'
    };
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED',
      patch: {
        preparedActionRef: { kind: prepared.kind, applicationId, guidance },
        confirmedInputs: [
          { key: 'province', value: province },
          { key: 'academicYear', value: year },
          { key: 'grade', value: grade },
          { key: 'area', value: area },
          { key: 'preferredSchool', value: preferredSchool }
        ]
      }
    }, timestamp);
    return saved.ok
      ? { ok: true, outcome: 'SCHOOL_ADMISSIONS_DRAFT_PREPARED', task: saved.task, preparation: prepared }
      : fail('SCHOOL_ADMISSIONS_TASK_SYNC_PENDING', { reason: saved.code, retrySafe: true });
  }

  return Object.freeze({
    capabilityId: 'education.applications',
    supportedIntents,

    async start({ actorId, task, now: suppliedNow } = {}) {
      const timestamp = Number.isSafeInteger(suppliedNow) ? suppliedNow : now();
      if (!educationStore) return fail('EDUCATION_ENCRYPTED_STORE_NOT_CONFIGURED');
      const storageReady = await educationStore.healthCheck?.();
      if (!storageReady?.ok) return fail('EDUCATION_ENCRYPTED_STORE_NOT_READY', { reason: storageReady?.code || 'EDUCATION_SCHEMA_NOT_READY' });
      if (!actorId || task?.actorId !== actorId || task.capabilityId !== this.capabilityId ||
          !this.supportedIntents.includes(task.intent)) return fail('INVALID_SCHOOL_ADMISSIONS_TASK');
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.status === 'PREPARED') return { ok: true, outcome: 'SCHOOL_ADMISSIONS_DRAFT_ALREADY_PREPARED', task: found.task, replay: true };
      const journeyId = 'school-admissions-' + task.taskId;
      const existing = await getJourney(journeyStore, actorId, journeyId);
      if (existing.ok) {
        if (existing.journey.taskId !== task.taskId || existing.journey.capability !== this.capabilityId ||
            existing.journey.data?.adapter !== ADAPTER) return fail('SCHOOL_ADMISSIONS_JOURNEY_IDENTITY_CONFLICT');
        if (existing.journey.status === 'ACTIVE') {
          const synced = await syncQuestion(actorId, task.taskId, existing.journey.currentQuestion, timestamp);
          return synced.ok ? { ok: true, outcome: 'SCHOOL_ADMISSIONS_RESUMED', task: synced.task, journey: existing.journey, replay: true }
            : fail('SCHOOL_ADMISSIONS_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
        }
        return fail('SCHOOL_ADMISSIONS_JOURNEY_NOT_ACTIVE');
      }
      const question = questionAt(0);
      const created = await createJourney(journeyStore, {
        actorId, journeyId, taskId: task.taskId, capability: this.capabilityId,
        currentQuestion: question,
        data: { adapter: ADAPTER, stepIndex: 0, answers: {} }
      }, timestamp);
      if (!created.ok) return created;
      const synced = await syncQuestion(actorId, task.taskId, question, timestamp);
      return synced.ok ? { ok: true, outcome: 'SCHOOL_ADMISSIONS_INFORMATION_REQUIRED', task: synced.task, journey: created.journey }
        : fail('SCHOOL_ADMISSIONS_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
    },

    async advance({ actorId, journey, answer, inboundEventId, now: suppliedNow } = {}) {
      const timestamp = Number.isSafeInteger(suppliedNow) ? suppliedNow : now();
      if (!educationStore || !journey || journey.capability !== this.capabilityId ||
          journey.data?.adapter !== ADAPTER || journey.status !== 'ACTIVE') return fail('SCHOOL_ADMISSIONS_JOURNEY_NOT_OWNED');
      const schema = resolveSchoolAdmissionsAnswerSchema(journey);
      if (!schema || !schema.validate(answer)) return fail('SCHOOL_ADMISSIONS_ANSWER_REJECTED');
      const task = await getTask(taskStore, actorId, journey.taskId);
      if (!task.ok) return task;
      const index = Number(journey.data.stepIndex);
      const answers = { ...journey.data.answers, [QUESTION_STEPS[index].key]: String(answer).trim() };
      const nextQuestion = questionAt(index + 1);
      const advanced = await advanceJourney(journeyStore, {
        actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
        questionId: journey.currentQuestion.questionId, answer: String(answer).trim(),
        inboundEventId, validateAnswer: schema.validate, nextQuestion,
        nextData: { adapter: ADAPTER, stepIndex: index + 1, answers }
      }, timestamp);
      if (!advanced.ok) return advanced;
      if (nextQuestion) {
        const synced = await syncQuestion(actorId, journey.taskId, nextQuestion, timestamp);
        return synced.ok ? { ok: true, outcome: 'SCHOOL_ADMISSIONS_INFORMATION_REQUIRED', task: synced.task, journey: advanced.journey }
          : fail('SCHOOL_ADMISSIONS_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      return prepare(actorId, task.task, { ...journey.data, answers }, timestamp);
    },

    async reconcile({ actorId, journeyId, now: suppliedNow } = {}) {
      const timestamp = Number.isSafeInteger(suppliedNow) ? suppliedNow : now();
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (journey.capability !== this.capabilityId || journey.data?.adapter !== ADAPTER) return fail('SCHOOL_ADMISSIONS_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      if (journey.status === 'ACTIVE') {
        const synced = await syncQuestion(actorId, journey.taskId, journey.currentQuestion, timestamp);
        return synced.ok ? { ok: true, outcome: 'SCHOOL_ADMISSIONS_TASK_STATE_RECONCILED', task: synced.task }
          : fail('SCHOOL_ADMISSIONS_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      if (journey.status !== 'COMPLETED') return fail('SCHOOL_ADMISSIONS_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      const task = await getTask(taskStore, actorId, journey.taskId);
      if (!task.ok) return task;
      if (task.task.status === 'PREPARED') return { ok: true, outcome: 'SCHOOL_ADMISSIONS_DRAFT_ALREADY_PREPARED', task: task.task, replay: true };
      if (task.task.status === 'WAITING_FOR_USER_INPUT') {
        // Profile/application writes are actor-scoped and idempotently re-read
        // by their stable IDs before creation, so a task-state failure can resume.
        return prepare(actorId, task.task, journey.data, timestamp);
      }
      return fail('SCHOOL_ADMISSIONS_RECONCILIATION_REQUIRES_MANUAL_REVIEW');
    }
  });
}
