import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplicationPackJourneyAdapter } from '../src/core/adapters/applicationPackJourney.js';
import { interruptJourney } from '../src/core/journeys/journeyManager.js';
import { dispatchPlannedTasks } from '../src/core/orchestration/inboundCoordinator.js';

const profile = {
  candidateId: 'candidate-1', identityId: 'identity-1', profileUpdatedAt: 1,
  fullName: 'Thabo Example', phone: '+27123456789',
  email: 'thabo@example.com', targetRole: 'Store Manager',
  skills: ['stock control'], experience: [{ title: 'Store Manager', description: 'Managed stock control.' }],
  education: [{ qualification: 'Matric' }]
};

function stores() {
  const journeys = new Map();
  const tasks = new Map();
  const documents = new Map();
  const resumesStore = {
    async put(key, value) { documents.set(key, value); },
    async get(key) { return documents.get(key) || null; }
  };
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
  return { journeyStore, taskStore, journeys, tasks, resumesStore, documents };
}

function makeDb({ verified = 1, questions = ['Do you have a valid driver licence?'], documents = [], failDecisionBatch = false } = {}) {
  const applications = new Map();
  const events = [];
  const candidate = { candidate_id:'candidate-1', status:'ACTIVE', application_mandate:1, consent_revoked_at:null, updated_at:1 };
  return {
    applications, events, candidate,
    async batch(statements) {
      if (failDecisionBatch) throw new Error('simulated application audit batch failure');
      const beforeApplications = structuredClone([...applications.entries()]);
      const beforeEvents = structuredClone(events);
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        return results;
      } catch (error) {
        applications.clear();
        for (const [key,value] of beforeApplications) applications.set(key,value);
        events.splice(0,events.length,...beforeEvents);
        throw error;
      }
    },
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (/FROM employment_vacancies/.test(sql)) {
                assert.equal(values[0], 'vac-1');
                return verified ? {
                  vacancy_id: 'vac-1', title: 'Store Manager', company_name: 'Example Retail',
                  location: 'Sandton', description: 'Manage stock control.',
                  requirements: 'Retail experience', application_url: 'https://example.com/apply',
                  source_name: 'Verified feed', source_reference: 'feed:vac-1',
                  source_verified: verified, expires_at: null,
                  raw_json: JSON.stringify({ applicationQuestions: questions, requiredDocuments: documents })
                } : null;
              }
              if (/FROM employment_applications WHERE application_id/.test(sql)) {
                return applications.get(values[0]) || null;
              }
              if (/FROM employment_applications WHERE application_ref/.test(sql)) {
                return [...applications.values()].find(item => item.application_ref === values[0]) || null;
              }
              if (/FROM employment_candidates/.test(sql)) return candidate;
              return null;
            },
            async run() {
              if (/UPDATE employment_applications/.test(sql) && sql.includes("SET status='QUEUED'")) {
                const [snapshotJson,snapshotHash,approvedAt,updatedAt,applicationId,candidateId,vacancyId,profileRevision] = values;
                const row=applications.get(applicationId);
                const ok=!!row && row.candidate_id===candidateId && row.vacancy_id===vacancyId &&
                  row.status==='AWAITING_APPROVAL' && row.approval_status==='PENDING' &&
                  candidate.application_mandate===1 && candidate.consent_revoked_at===null &&
                  candidate.updated_at===profileRevision;
                if(ok) Object.assign(row,{status:'QUEUED',approval_status:'APPROVED',approved_snapshot_json:snapshotJson,
                  approved_snapshot_hash:snapshotHash,approved_at:approvedAt,updated_at:updatedAt});
                return {meta:{changes:ok?1:0}};
              }
              if (/UPDATE employment_applications/.test(sql) && sql.includes("SET status='DECLINED'")) {
                const [updatedAt,applicationId,candidateId,vacancyId]=values;
                const row=applications.get(applicationId);
                const ok=!!row && row.candidate_id===candidateId && row.vacancy_id===vacancyId &&
                  row.status==='AWAITING_APPROVAL' && row.approval_status==='PENDING';
                if(ok) Object.assign(row,{status:'DECLINED',approval_status:'DECLINED',updated_at:updatedAt});
                return {meta:{changes:ok?1:0}};
              }
              if (/INSERT INTO employment_application_events/.test(sql)) {
                const [eventId,eventType,eventDetail,evidenceReference,occurredAt,applicationId,candidateId,vacancyId,updatedAt,status,approvalStatus]=values;
                const row=applications.get(applicationId);
                const ok=!!row && row.candidate_id===candidateId && row.vacancy_id===vacancyId &&
                  row.updated_at===updatedAt && row.status===status && row.approval_status===approvalStatus;
                if(ok) events.push({event_id:eventId,event_type:eventType,event_detail:eventDetail,
                  evidence_reference:evidenceReference,occurred_at:occurredAt,application_id:applicationId});
                return {meta:{changes:ok?1:0}};
              }
              if (/INSERT OR IGNORE INTO employment_applications/.test(sql)) {
                const [applicationId, applicationRef, createdAt, updatedAt,
                  snapshotJson, snapshotVersion, reviewedAt, snapshotSha, vacancyId, candidateId] = values;
                applications.set(applicationId, {
                  application_id: applicationId, application_ref: applicationRef,
                  candidate_id: candidateId, vacancy_id: vacancyId,
                  status: 'AWAITING_APPROVAL', approval_status: 'PENDING',
                  application_pack_json: snapshotJson, application_pack_version: snapshotVersion,
                  application_pack_reviewed_at: reviewedAt, application_pack_sha256: snapshotSha,
                  created_at: createdAt, updated_at: updatedAt
                });
                return { meta: { changes: 1 } };
              }
              if (/UPDATE employment_applications/.test(sql) && sql.includes('application_pack_reviewed_at = ?') && !sql.includes('application_pack_version = ?')) {
                const [snapshotJson, reviewedAt, snapshotSha, updatedAt, applicationId, candidateId, vacancyId, oldSha] = values;
                const row = applications.get(applicationId);
                const changed = row && row.candidate_id === candidateId && row.vacancy_id === vacancyId &&
                  row.application_pack_sha256 === oldSha && row.status === 'AWAITING_APPROVAL' &&
                  row.approval_status === 'PENDING';
                if (changed) Object.assign(row, {
                  application_pack_json: snapshotJson, application_pack_reviewed_at: reviewedAt,
                  application_pack_sha256: snapshotSha, updated_at: updatedAt
                });
                return { meta: { changes: changed ? 1 : 0 } };
              }
              if (/UPDATE employment_applications/.test(sql) && sql.includes('SET application_pack_json = ?') &&
                  sql.includes('application_pack_sha256 = ?') && !sql.includes('application_pack_reviewed_at = ?')) {
                const [snapshotJson, snapshotSha, updatedAt, applicationId, candidateId, vacancyId, oldSha] = values;
                const row = applications.get(applicationId);
                const changed = row && row.candidate_id === candidateId && row.vacancy_id === vacancyId &&
                  row.application_pack_sha256 === oldSha && row.status === 'AWAITING_APPROVAL' &&
                  row.approval_status === 'PENDING';
                if (changed) Object.assign(row,{application_pack_json:snapshotJson,application_pack_sha256:snapshotSha,updated_at:updatedAt});
                return {meta:{changes:changed?1:0}};
              }
              if (/UPDATE employment_applications/.test(sql) && sql.includes('application_pack_json')) {
                const [snapshotJson, snapshotVersion, reviewedAt, snapshotSha, updatedAt, applicationId] = values;
                const row = applications.get(applicationId);
                if (row) Object.assign(row, {
                  application_pack_json: snapshotJson, application_pack_version: snapshotVersion,
                  application_pack_reviewed_at: reviewedAt, application_pack_sha256: snapshotSha,
                  updated_at: updatedAt
                });
                return { meta: { changes: row ? 1 : 0 } };
              }
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
}

function plannedTask(taskId = 'task-application-1') {
  return {
    schemaVersion: 1, actorId: 'wa:27820000000', taskId,
    intent: 'JOB_SEEKING', capabilityId: 'employment.candidate', status: 'PLANNED',
    version: 1, entities: [{ type: 'vacancy_reference', value: 'vac-1' }],
    pendingQuestion: null, preparedActionRef: null, createdAt: 1, updatedAt: 1
  };
}

test('application-pack journey persists screening answers, review and safe prepared boundary in D1 journey state', async () => {
  const store = stores();
  store.tasks.set('wa:27820000000:task-application-1', plannedTask());
  const db = makeDb();
  const adapter = createApplicationPackJourneyAdapter({
    deliverApplicationPack: async ({ idempotencyKey }) => ({ success: true, receiptId: 'receipt:' + idempotencyKey }),
    deliverApplicationPack: async ({ idempotencyKey }) => ({ success: true, receiptId: 'receipt:' + idempotencyKey }),
    db, ...store,
    async resolveCandidateProfile(actorId) {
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
  assert.equal(reviewed.outcome, 'APPLICATION_PACK_DELIVERED_AWAITING_CANDIDATE_CV_APPROVAL');
  assert.equal(reviewed.journey.data.reviewedAt, null);
  assert.equal(reviewed.journey.data.stage, 'AWAITING_CANDIDATE_CV_APPROVAL');
  const applicationRow = [...db.applications.values()][0];
  assert.equal(applicationRow.application_pack_version, 'core2-application-pack-v1');
  assert.equal(applicationRow.application_pack_reviewed_at, null);
  const snapshot = JSON.parse(applicationRow.application_pack_json);
  assert.equal(snapshot.reviewedAt, null);
  assert.equal(snapshot.pack.screeningAnswers[0].answer, 'Yes, I hold a valid driver licence.');
  assert.equal(snapshot.profileSnapshot.leverAnswers['Do you have a valid driver licence?'], 'Yes, I hold a valid driver licence.');
  assert.equal(snapshot.generatedArtifacts.length, 2);
  assert.equal(store.documents.size, 2);
  for (const artifact of snapshot.generatedArtifacts) {
    const base64 = await store.resumesStore.get(artifact.objectKey);
    assert.ok(base64);
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hex = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    assert.equal(hex, artifact.sha256);
  }
  assert.match(reviewed.journey.currentQuestion.text, new RegExp('CV APPROVED ' + reviewed.journey.data.applicationRef));
  assert.equal(reviewed.journey.data.applicationRef.startsWith('MR-'), true);

  const wrongCvApproval = await adapter.advance({
    actorId:'wa:27820000000',journey:reviewed.journey,answer:'yes',now:350
  });
  assert.equal(wrongCvApproval.ok,false);
  assert.equal(wrongCvApproval.code,'EXACT_APPLICATION_CV_APPROVAL_REQUIRED');

  const packReviewTooEarly = await adapter.advance({
    actorId:'wa:27820000000',journey:reviewed.journey,
    answer:'PACK REVIEWED '+reviewed.journey.data.applicationRef,now:355
  });
  assert.equal(packReviewTooEarly.ok,false);
  assert.equal(packReviewTooEarly.code,'EXACT_APPLICATION_CV_APPROVAL_REQUIRED');

  const cvApproved = await adapter.advance({
    actorId:'wa:27820000000',journey:reviewed.journey,
    answer:'CV APPROVED '+reviewed.journey.data.applicationRef,now:360
  });
  assert.equal(cvApproved.ok,true);
  assert.equal(cvApproved.outcome,'APPLICATION_CV_APPROVED_AWAITING_PACK_REVIEW');
  const cvSnapshot = JSON.parse([...db.applications.values()][0].application_pack_json);
  assert.equal(cvSnapshot.cvApproval.approved,true);
  assert.equal(cvSnapshot.cvApproval.sha256,cvSnapshot.generatedArtifacts.find(item=>item.classification==='CV').sha256);

  const notReviewed = await adapter.advance({
    actorId: 'wa:27820000000', journey: cvApproved.journey, answer: 'yes', now: 370
  });
  assert.equal(notReviewed.ok, false);
  assert.equal(notReviewed.code, 'APPLICATION_PACK_REVIEW_CONFIRMATION_REQUIRED');

  const confirmed = await adapter.advance({
    actorId: 'wa:27820000000', journey: cvApproved.journey,
    answer: 'PACK REVIEWED ' + reviewed.journey.data.applicationRef, now: 375
  });
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.outcome, 'APPLICATION_PACK_REVIEW_CONFIRMED_AWAITING_EXPLICIT_APPROVAL');
  assert.equal(confirmed.journey.data.reviewedAt, 375);
  assert.equal([...db.applications.values()][0].application_pack_reviewed_at, 375);
  const confirmedSnapshot = JSON.parse([...db.applications.values()][0].application_pack_json);
  assert.equal(confirmedSnapshot.reviewedAt, 375);
  assert.match(confirmed.journey.currentQuestion.text, new RegExp('APPROVE ' + confirmed.journey.data.applicationRef));

  const bareYes = await adapter.advance({
    actorId: 'wa:27820000000', journey: confirmed.journey, answer: 'yes', now: 390
  });
  assert.equal(bareYes.ok, false);
  assert.equal(bareYes.code, 'EXACT_APPLICATION_APPROVAL_REQUIRED');

  const approved = await adapter.advance({
    actorId: 'wa:27820000000', journey: confirmed.journey,
    answer: 'APPROVE ' + confirmed.journey.data.applicationRef, now: 400
  });
  assert.equal(approved.ok, true);
  assert.equal(approved.outcome, 'APPLICATION_APPROVED_AND_QUEUED');
  assert.equal(approved.journey.status, 'COMPLETED');
  assert.equal(approved.task.status, 'PREPARED');
  assert.equal(approved.task.preparedActionRef.kind, 'APPLICATION_APPROVED_FOR_SUBMISSION');
  assert.equal(approved.task.preparedActionRef.submissionStatus, 'QUEUED');
  assert.equal(approved.submitted, false);
  assert.equal(applicationRow.status,'QUEUED');
  assert.equal(applicationRow.approval_status,'APPROVED');
  const approvedSnapshot=JSON.parse(applicationRow.approved_snapshot_json);
  assert.equal(approvedSnapshot.candidateId,applicationRow.candidate_id);
  assert.equal(approvedSnapshot.applicationRef,applicationRow.application_ref);
  assert.equal(approvedSnapshot.cvObjectKey,cvSnapshot.cvApproval.objectKey);
  assert.equal(approvedSnapshot.cvSha256,cvSnapshot.cvApproval.sha256);
  assert.match(applicationRow.approved_snapshot_hash,/^[a-f0-9]{64}$/);
  assert.equal(db.events.filter(event=>event.event_type==='APPROVED_BY_CANDIDATE').length,1);
});

test('Core refuses application-specific CV approval if the stored PDF changed after delivery', async () => {
  const store = stores();
  store.tasks.set('wa:27820000000:task-application-1',plannedTask());
  const db = makeDb({questions:[]});
  const adapter = createApplicationPackJourneyAdapter({
    deliverApplicationPack:async ({idempotencyKey})=>({success:true,receiptId:'receipt:'+idempotencyKey}),
    db,...store,async resolveCandidateProfile(){return profile;}
  });
  const started = await adapter.start({actorId:'wa:27820000000',task:plannedTask(),now:100});
  const delivered = await adapter.advance({actorId:'wa:27820000000',journey:started.journey,answer:'yes',now:200});
  assert.equal(delivered.journey.data.stage,'AWAITING_CANDIDATE_CV_APPROVAL');
  const key = delivered.journey.data.applicationIdentity.cvObjectKey;
  const original = await store.resumesStore.get(key);
  const binary = atob(original);
  const changed = (binary[0] === 'X' ? 'Y' : 'X') + binary.slice(1);
  store.documents.set(key,btoa(changed));
  const approval = await adapter.advance({
    actorId:'wa:27820000000',journey:delivered.journey,
    answer:'CV APPROVED '+delivered.journey.data.applicationRef,now:250
  });
  assert.equal(approval.ok,false);
  assert.equal(approval.code,'APPLICATION_CV_ARTIFACT_HASH_MISMATCH');
  const saved = JSON.parse([...db.applications.values()][0].application_pack_json);
  assert.equal(saved.cvApproval,undefined);
});

test('candidate can explicitly decline the application at the separate CV approval step', async () => {
  const store = stores();
  store.tasks.set('wa:27820000000:task-application-1',plannedTask());
  const db = makeDb({questions:[]});
  const adapter = createApplicationPackJourneyAdapter({
    deliverApplicationPack:async ({idempotencyKey})=>({success:true,receiptId:'receipt:'+idempotencyKey}),
    db,...store,
    async resolveCandidateProfile(){return profile;}
  });
  const started = await adapter.start({actorId:'wa:27820000000',task:plannedTask(),now:100});
  const delivered = await adapter.advance({actorId:'wa:27820000000',journey:started.journey,answer:'yes',now:200});
  const declined = await adapter.advance({
    actorId:'wa:27820000000',journey:delivered.journey,
    answer:'DECLINE CV '+delivered.journey.data.applicationRef,now:250
  });
  assert.equal(declined.ok,true);
  assert.equal(declined.outcome,'APPLICATION_DECLINED');
  assert.equal(declined.task.status,'CANCELLED');
  assert.equal([...db.applications.values()][0].status,'DECLINED');
  assert.equal([...db.applications.values()][0].approval_status,'DECLINED');
  assert.equal(db.events.filter(event=>event.event_type==='DECLINED_BY_CANDIDATE').length,1);
});

test('Core rejects CV approval when the candidate profile changed after pack generation', async () => {
  const store = stores();
  store.tasks.set('wa:27820000000:task-application-1',plannedTask());
  const db = makeDb({questions:[]});
  let currentProfile = {...profile};
  const adapter = createApplicationPackJourneyAdapter({
    deliverApplicationPack:async ({idempotencyKey})=>({success:true,receiptId:'receipt:'+idempotencyKey}),
    db,...store,async resolveCandidateProfile(){return currentProfile;}
  });
  const started = await adapter.start({actorId:'wa:27820000000',task:plannedTask(),now:100});
  const delivered = await adapter.advance({actorId:'wa:27820000000',journey:started.journey,answer:'yes',now:200});
  currentProfile = {...profile,profileUpdatedAt:2};
  const approval = await adapter.advance({
    actorId:'wa:27820000000',journey:delivered.journey,
    answer:'CV APPROVED '+delivered.journey.data.applicationRef,now:250
  });
  assert.equal(approval.ok,false);
  assert.equal(approval.code,'APPLICATION_CV_APPROVAL_PROFILE_SUPERSEDED');
  const saved = JSON.parse([...db.applications.values()][0].application_pack_json);
  assert.equal(saved.cvApproval,undefined);
});

test('Core rejects application approval if candidate profile changes after the tailored CV was approved', async () => {
  const store = stores();
  store.tasks.set('wa:27820000000:task-application-1',plannedTask());
  const db = makeDb({questions:[]});
  let currentProfile = {...profile};
  const adapter = createApplicationPackJourneyAdapter({
    deliverApplicationPack:async ({idempotencyKey})=>({success:true,receiptId:'receipt:'+idempotencyKey}),
    db,...store,
    async resolveCandidateProfile(){return currentProfile;}
  });
  const started = await adapter.start({actorId:'wa:27820000000',task:plannedTask(),now:100});
  const delivered = await adapter.advance({actorId:'wa:27820000000',journey:started.journey,answer:'yes',now:200});
  const cvApproved = await adapter.advance({
    actorId:'wa:27820000000',journey:delivered.journey,
    answer:'CV APPROVED '+delivered.journey.data.applicationRef,now:250
  });
  assert.equal(cvApproved.ok,true);
  const reviewed = await adapter.advance({
    actorId:'wa:27820000000',journey:cvApproved.journey,
    answer:'PACK REVIEWED '+cvApproved.journey.data.applicationRef,now:300
  });
  assert.equal(reviewed.ok,true);
  currentProfile = {...profile,profileUpdatedAt:2};
  const approval = await adapter.advance({
    actorId:'wa:27820000000',journey:reviewed.journey,
    answer:'APPROVE '+reviewed.journey.data.applicationRef,now:350
  });
  assert.equal(approval.ok,false);
  assert.equal(approval.code,'APPLICATION_APPROVAL_PROFILE_SUPERSEDED');
  const applicationRow=[...db.applications.values()][0];
  assert.equal(applicationRow.status,'AWAITING_APPROVAL');
  assert.equal(applicationRow.approval_status,'PENDING');
  assert.equal(applicationRow.approved_snapshot_json,undefined);
  assert.equal(db.events.filter(event=>event.event_type==='APPROVED_BY_CANDIDATE').length,0);
});

test('application-pack start fails closed for unverified or stale vacancies', async () => {
  const store = stores();
  store.tasks.set('wa:27820000000:task-application-1', plannedTask());
  const adapter = createApplicationPackJourneyAdapter({
    deliverApplicationPack: async ({ idempotencyKey }) => ({ success: true, receiptId: 'receipt:' + idempotencyKey }),
    db: makeDb({ verified: 0 }), ...store,
    async resolveCandidateProfile() { return profile; }
  });
  const result = await adapter.start({ actorId: 'wa:27820000000', task: plannedTask(), now: 100 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'APPLICATION_VACANCY_NOT_CURRENT_AND_VERIFIED');
  assert.equal(store.journeys.size, 0);
});

test('application pack cannot request approval when candidate document delivery is unavailable', async () => {
  const store = stores();
  const task = plannedTask();
  store.tasks.set('wa:27820000000:task-application-1', task);
  const db = makeDb({ questions: [] });
  const adapter = createApplicationPackJourneyAdapter({
    db, ...store,
    async resolveCandidateProfile() { return profile; }
  });
  const started = await adapter.start({ actorId: 'wa:27820000000', task, now: 100 });
  assert.equal(started.ok, true);
  const review = await adapter.advance({
    actorId: 'wa:27820000000', journey: started.journey, answer: 'yes', now: 200
  });
  assert.equal(review.ok, false);
  assert.equal(review.code, 'APPLICATION_PACK_DELIVERY_UNAVAILABLE');
  assert.equal(store.journeys.size, 1);
  assert.equal(db.applications.size, 0);
  assert.equal(review.journey, undefined);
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
    deliverApplicationPack: async ({ idempotencyKey }) => ({ success: true, receiptId: 'receipt:' + idempotencyKey }),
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
  assert.equal(reviewed.outcome, 'APPLICATION_PACK_DELIVERED_AWAITING_CANDIDATE_CV_APPROVAL');
  assert.equal(reviewed.journey.data.pack.readyForSubmission, true);
  assert.equal(reviewed.journey.data.pack.documentChecklist[0].status, 'AVAILABLE_CANDIDATE_DOCUMENT');
  assert.equal(profileReads, 2);
});

test('application answer correction is vacancy-bound, replay-safe and resumes the original review journey', async () => {
  const store = stores();
  const originalTask = plannedTask();
  store.tasks.set('wa:27820000000:task-application-1', originalTask);
  const adapter = createApplicationPackJourneyAdapter({
    deliverApplicationPack: async ({ idempotencyKey }) => ({ success: true, receiptId: 'receipt:' + idempotencyKey }),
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

test('candidate can reapply to the same vacancy with a fresh application reference after declining', async () => {
  const store = stores();
  const db = makeDb({ questions: [] });
  store.tasks.set('wa:27820000000:task-application-1', plannedTask());
  const adapter = createApplicationPackJourneyAdapter({
    deliverApplicationPack: async ({ idempotencyKey }) => ({ success: true, receiptId: 'receipt:' + idempotencyKey }),
    db, ...store,
    async resolveCandidateProfile() { return profile; }
  });
  const firstStart = await adapter.start({
    actorId: 'wa:27820000000', task: plannedTask(), now: 100
  });
  const firstReview = await adapter.advance({
    actorId: 'wa:27820000000', journey: firstStart.journey, answer: 'yes', now: 200
  });
  const firstRef = firstReview.journey.data.applicationRef;
  const firstCvApproved = await adapter.advance({
    actorId:'wa:27820000000',journey:firstReview.journey,answer:'CV APPROVED '+firstRef,now:225
  });
  const firstConfirmed = await adapter.advance({
    actorId: 'wa:27820000000', journey: firstCvApproved.journey,
    answer: 'PACK REVIEWED ' + firstRef, now: 250
  });
  assert.equal(firstConfirmed.ok, true, JSON.stringify(firstConfirmed));
  const declined = await adapter.advance({
    actorId: 'wa:27820000000', journey: firstConfirmed.journey,
    answer: 'DECLINE ' + firstRef, now: 300
  });
  assert.equal(declined.ok, true);
  assert.equal(declined.task.status, 'CANCELLED');

  const secondTask = plannedTask('task-application-2');
  store.tasks.set('wa:27820000000:task-application-2', secondTask);
  const secondStart = await adapter.start({
    actorId: 'wa:27820000000', task: secondTask, now: 400
  });
  const secondReview = await adapter.advance({
    actorId: 'wa:27820000000', journey: secondStart.journey, answer: 'yes', now: 500
  });
  assert.equal(db.applications.size, 2);
  const secondCvApproved = await adapter.advance({
    actorId:'wa:27820000000',journey:secondReview.journey,
    answer:'CV APPROVED '+secondReview.journey.data.applicationRef,now:525
  });
  const secondConfirmed = await adapter.advance({
    actorId: 'wa:27820000000', journey: secondCvApproved.journey,
    answer: 'PACK REVIEWED ' + secondReview.journey.data.applicationRef, now: 550
  });
  assert.notEqual(secondConfirmed.journey.data.applicationRef, firstRef);
  assert.notEqual(secondConfirmed.journey.data.applicationId, firstConfirmed.journey.data.applicationId);
});

test('application is not queued when its action-specific approval audit is unavailable', async () => {
  const store = stores();
  const task = plannedTask();
  store.tasks.set('wa:27820000000:' + task.taskId, task);
  const adapter = createApplicationPackJourneyAdapter({
    deliverApplicationPack: async ({ idempotencyKey }) => ({ success: true, receiptId: 'receipt:' + idempotencyKey }),
    db: makeDb({ questions: [], failDecisionBatch: true }), ...store,
    async resolveCandidateProfile() { return profile; }
  });
  const started = await adapter.start({ actorId: 'wa:27820000000', task, now: 100 });
  const reviewed = await adapter.advance({
    actorId: 'wa:27820000000', journey: started.journey, answer: 'yes', now: 200
  });
  const cvApproved = await adapter.advance({
    actorId:'wa:27820000000',journey:reviewed.journey,
    answer:'CV APPROVED '+reviewed.journey.data.applicationRef,now:225
  });
  const confirmed = await adapter.advance({
    actorId: 'wa:27820000000', journey: cvApproved.journey,
    answer: 'PACK REVIEWED ' + reviewed.journey.data.applicationRef, now: 250
  });
  assert.equal(confirmed.ok, true, JSON.stringify(confirmed));
  const approval = await adapter.advance({
    actorId: 'wa:27820000000', journey: confirmed.journey,
    answer: 'APPROVE ' + confirmed.journey.data.applicationRef, now: 300
  });
  assert.equal(approval.ok, false);
  assert.equal(approval.code, 'APPLICATION_DECISION_AUDIT_PENDING');
  const latest = await store.journeyStore.get('wa:27820000000', confirmed.journey.journeyId);
  assert.equal(latest.status, 'ACTIVE');
  assert.equal(latest.data.stage, 'AWAITING_APPLICATION_APPROVAL');
  const currentTask = await store.taskStore.get('wa:27820000000', task.taskId);
  assert.equal(currentTask.status, 'WAITING_FOR_USER_INPUT');
});

test('replayed question-selection event cannot be mistaken for the replacement answer', async () => {
  const store = stores();
  const originalTask = plannedTask();
  store.tasks.set('wa:27820000000:task-application-1', originalTask);
  const adapter = createApplicationPackJourneyAdapter({
    deliverApplicationPack: async ({ idempotencyKey }) => ({ success: true, receiptId: 'receipt:' + idempotencyKey }),
    db: makeDb(), ...store, async resolveCandidateProfile() { return profile; }
  });
  const started = await adapter.start({ actorId: 'wa:27820000000', task: originalTask, now: 100 });
  const answered = await adapter.advance({
    actorId: 'wa:27820000000', journey: started.journey,
    answer: 'Yes, I hold a valid driver licence.', inboundEventId: 'event:screen-1', now: 200
  });
  const parked = await interruptJourney(store.journeyStore, {
    actorId: 'wa:27820000000', journeyId: answered.journey.journeyId,
    interruptingTaskId: 'task-correction-select', expectedVersion: answered.journey.version
  }, 250);
  const correctionTask = {
    schemaVersion: 1, actorId: 'wa:27820000000', taskId: 'task-correction-select',
    intent: 'APPLICATION_ANSWER_CORRECTION', capabilityId: 'employment.candidate',
    status: 'PLANNED', version: 1, interruptedJourneyId: parked.journey.journeyId,
    inboundEventId: 'event:correction-select',
    entities: [{ type: 'vacancy_reference', value: 'vac-1' }],
    pendingQuestion: null, preparedActionRef: null, createdAt: 3, updatedAt: 3
  };
  store.tasks.set('wa:27820000000:task-correction-select', correctionTask);
  const correctionStarted = await adapter.start({
    actorId: 'wa:27820000000', task: correctionTask, now: 260
  });
  assert.equal(correctionStarted.journey.currentQuestion.questionId, 'application-correction:target');
  const selected = await adapter.advance({
    actorId: 'wa:27820000000', journey: correctionStarted.journey,
    answer: '1', inboundEventId: 'event:correction-select', now: 270
  });
  assert.equal(selected.outcome, 'APPLICATION_CORRECTION_TARGET_SELECTED');
  assert.equal(selected.journey.data.stage, 'REPLACEMENT');

  const replay = await adapter.advance({
    actorId: 'wa:27820000000', journey: selected.journey,
    answer: '1', inboundEventId: 'event:correction-select', now: 280
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.equal(replay.journey.currentQuestion.questionId, 'application-correction:answer');

  const replaced = await adapter.advance({
    actorId: 'wa:27820000000', journey: replay.journey,
    answer: 'No, I do not hold a valid driver licence.',
    inboundEventId: 'event:correction-replacement', now: 290
  });
  assert.equal(replaced.ok, true);
  const target = await store.journeyStore.get('wa:27820000000', parked.journey.journeyId);
  assert.equal(target.data.pack.screeningAnswers[0].answer, 'No, I do not hold a valid driver licence.');
});

test('replayed screening answer cannot be applied to the next employer question', async () => {
  const store = stores();
  const task = plannedTask();
  store.tasks.set('wa:27820000000:' + task.taskId, task);
  const adapter = createApplicationPackJourneyAdapter({
    deliverApplicationPack: async ({ idempotencyKey }) => ({ success: true, receiptId: 'receipt:' + idempotencyKey }),
    db: makeDb({ questions: [
      'Do you have a valid driver licence?',
      'Can you work weekends?'
    ] }),
    ...store,
    async resolveCandidateProfile() { return profile; }
  });
  const started = await adapter.start({ actorId: 'wa:27820000000', task, now: 100 });
  const first = await adapter.advance({
    actorId: 'wa:27820000000', journey: started.journey,
    answer: 'Yes, I hold a valid driver licence.', inboundEventId: 'event:screening-replay', now: 200
  });
  assert.equal(first.journey.currentQuestion.text, 'Can you work weekends?');
  const replay = await adapter.advance({
    actorId: 'wa:27820000000', journey: first.journey,
    answer: 'Yes, I hold a valid driver licence.', inboundEventId: 'event:screening-replay', now: 300
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.equal(replay.journey.data.pack.screeningAnswers[0].answer, 'Yes, I hold a valid driver licence.');
  assert.equal(replay.journey.data.pack.screeningAnswers[1].answer, null);
  assert.equal(replay.task.pendingQuestion.text, 'Can you work weekends?');
});


test('application-pack recovery repairs a stale task from the durable active journey without replaying an answer', async () => {
  const store = stores();
  const task = plannedTask();
  store.tasks.set('wa:27820000000:' + task.taskId, task);
  const adapter = createApplicationPackJourneyAdapter({
    db: makeDb({ questions: ['Do you have a valid driver licence?', 'Can you work weekends?'] }),
    ...store,
    async resolveCandidateProfile() { return profile; }
  });
  const started = await adapter.start({ actorId: 'wa:27820000000', task, now: 100 });
  assert.equal(started.ok, true);
  const durableJourney = await store.journeyStore.get('wa:27820000000', started.journey.journeyId);
  store.tasks.set('wa:27820000000:' + task.taskId, task);
  const recovered = await adapter.reconcile({
    actorId: 'wa:27820000000', journeyId: durableJourney.journeyId, now: 200
  });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.outcome, 'APPLICATION_TASK_QUESTION_RECONCILED');
  assert.equal(recovered.task.status, 'WAITING_FOR_USER_INPUT');
  assert.equal(recovered.task.pendingQuestion.questionId, durableJourney.currentQuestion.questionId);
  assert.equal((await store.journeyStore.get('wa:27820000000', durableJourney.journeyId)).version, durableJourney.version);
});
