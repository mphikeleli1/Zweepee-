import { classifyActiveJourneyMessage, getPendingApplicationPackQuestionContext, getActiveCvReviewQueueContext, getSessionStateJourneyContext, hasActiveSessionJourney, shouldUseJobSearchFailureFallback } from '../src/employment/activeJourneyIntent.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const approvedSnapshotFor = (vacancyId, candidateId = 'candidate_test') => ({
  packVersion: 'test-v1', candidateProfile: { fullName: 'Candidate', email: 'candidate@example.com', jobTitle: 'Frozen approved profile', applicationCvDocuments: { 'MR-TEST': { objectKey: 'approved/cv.pdf', approved: true } } },
  candidateId, applicationRef: 'MR-TEST',
  vacancySnapshot: { id: vacancyId, title: 'Test role', company: 'Test employer' },
  vacancyRawJson: '{}', cvObjectKey: 'approved/cv.pdf', screeningAnswers: [], approvedAt: 1234567890
});
const snapshotJsonFor = (vacancyId, vacancyOverrides = {}) => {
  const snapshot = approvedSnapshotFor(vacancyId);
  snapshot.vacancySnapshot = { ...snapshot.vacancySnapshot, ...vacancyOverrides };
  return JSON.stringify(snapshot);
};
const snapshotHashFor = (vacancyId, vacancyOverrides = {}) => createHash('sha256').update(snapshotJsonFor(vacancyId, vacancyOverrides)).digest('hex');
import { JobSeekerOnboardingEngine } from '../src/employment/jobOnboarding.js';
import { EmploymentJourneyEngine } from '../src/employment/journeyEngine.js';
import { LeverApplicationAdapter, buildApplicationPayload } from '../src/employment/leverApplicationAdapter.js';

test('approved cover letter is mapped into matching Lever text fields', () => {
  const payload = buildApplicationPayload({
    personalInformation: [],
    customQuestions: [{
      id: 'custom-1',
      fields: [
        { id: 'cover-letter', name: 'cover_letter', text: 'Cover letter', type: 'textarea', required: true },
        { id: 'why-role', name: 'why_role', text: 'Why do you want this role?', type: 'text', required: true }
      ]
    }],
    urls: []
  }, {
    fullName: 'Candidate', phone: '27820000000',
    profile: {
      email: 'candidate@example.com',
      applicationCoverLetter: 'I am applying because my experience matches this role.',
      leverAnswers: { 'Why do you want this role?': 'My experience matches the role requirements.' }
    }
  });
  assert.equal(payload.missing, undefined);
  assert.equal(payload.customQuestions[0].fields[0].value, 'I am applying because my experience matches this role.');
  assert.equal(payload.customQuestions[0].fields[1].value, 'My experience matches the role requirements.');
});

test('revoking job-application permission disables mandate and cancels queued work', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return {
        all: async () => sql.includes("status='SUBMITTING'")
          ? ({ results: [{ application_id: 'app_inflight_revoke' }] })
          : ({ results: [] }),
        bind(...args) {
          statements.push({ sql, args });
          return {
            first: async () => ({ candidate_id: 'candidate_revoke' }),
            all: async () => ({ results: [{ application_id: 'app_inflight_revoke' }] }),
            run: async () => ({ meta: { changes: 1 } })
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.revokeCandidateMandate('27820000015');
  assert.equal(result.success, true);
  assert.equal(result.status, 'MANDATE_REVOKED');
  assert.ok(statements.some(({sql}) => sql.includes('application_mandate=0') && sql.includes('consent_revoked_at') && sql.includes('profile_json')));
  assert.ok(statements.some(({sql}) => sql.includes("status='CANCELLED'") && sql.includes("status='QUEUED'")));
  assert.ok(statements.some(({sql}) => sql.includes("status IN ('AWAITING_APPROVAL', 'QUEUED', 'AWAITING_CANDIDATE_ANSWERS', 'AWAITING_CANDIDATE_EXTERNAL_SUBMISSION')") && sql.includes("approval_status='REVOKED'")));
  assert.ok(statements.some(({sql}) => sql.includes("UPDATE employment_candidate_notifications SET status='CANCELLED'") &&
    sql.includes("WHERE candidate_id=? AND status='QUEUED'")));
  assert.ok(statements.some(({sql,args}) => sql.includes('SELECT application_id FROM employment_applications') && sql.includes("status='SUBMITTING'")));
  assert.ok(statements.some(({sql,args}) => sql.includes('INSERT INTO employment_application_events') && args.includes('MANDATE_REVOKED_DURING_SUBMISSION')));
  assert.equal(result.submissionsAlreadyInFlight, 1);
});

test('CV review metadata is durably patched without replacing the candidate profile', async () => {
  let stored = { targetRole: 'Store supervisor', locationAndTransport: 'Sandton', documents: [{ objectKey: 'existing-document' }] };
  const statements = [];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        statements.push({ sql, args });
        return {
          first: async () => ({ candidate_id: 'candidate_27820000016', profile_json: JSON.stringify(stored) }),
          run: async () => { stored = JSON.parse(args[0]); return { meta: { changes: 1 } }; }
        };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.updateCandidateProfile('27820000016', {
    cvObjectKey: 'candidate-cv/draft-1', cvFileName: 'mrAI-CV.pdf',
    cvGeneratedAt: 123, cvApproval: 'PENDING_REVIEW', cvApprovedAt: null
  });
  assert.equal(result.success, true);
  assert.equal(stored.targetRole, 'Store supervisor');
  assert.equal(stored.documents[0].objectKey, 'existing-document');
  assert.equal(stored.cvObjectKey, 'candidate-cv/draft-1');
  assert.equal(stored.cvApproval, 'PENDING_REVIEW');
});

test('application-specific approved CV metadata is merged without erasing prior approvals', async () => {
  let stored = {
    applicationCvDocuments: {
      'MR-OLD-111': { objectKey: 'old.pdf', approved: true }
    },
    targetRole: 'Administrator'
  };
  const db = {
    prepare() {
      return { bind(...args) {
        return {
          first: async () => ({ candidate_id: 'candidate_cv_map', profile_json: JSON.stringify(stored) }),
          run: async () => { stored = JSON.parse(args[0]); return { meta: { changes: 1 } }; }
        };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.updateCandidateProfile('27820000016', {
    applicationCvDocuments: {
      'MR-NEW-222': { objectKey: 'new.pdf', approved: true }
    }
  });
  assert.equal(result.success, true);
  assert.equal(stored.targetRole, 'Administrator');
  assert.equal(stored.applicationCvDocuments['MR-OLD-111'].objectKey, 'old.pdf');
  assert.equal(stored.applicationCvDocuments['MR-NEW-222'].objectKey, 'new.pdf');
});

test('corrupt job onboarding state is discarded instead of trapping WhatsApp messages', async () => {
  let deleted = null;
  const kv = {
    get: async () => '{not-json',
    delete: async (key) => { deleted = key; }
  };
  const engine = new JobSeekerOnboardingEngine(kv);
  const state = await engine.getOnboardingState('27820000016');
  assert.equal(state.step, 'AWAITING_INTENT');
  assert.deepEqual(state.data, {});
  assert.equal(deleted, 'job_onboard:27820000016');
});

test('job-search consent does not authorise automatic CV sharing or blanket applications', async () => {
  const engine = new JobSeekerOnboardingEngine(null);
  await engine.saveOnboardingState('27820000000', {
    step: 'EMPLOYMENT_MANDATE',
    data: { targetRole: 'Administrator', locationAndTransport: 'Soweto' }
  });
  const result = await engine.handleJobSeekerMessage('27820000000', 'YES');
  assert.equal(result.completed, true);
  assert.equal(result.candidateProfile.applicationMandate, true);
  assert.equal(result.candidateProfile.employerOutreachConsent, false);
  assert.match(result.text, /separate YES/i);
});

test('declining job-search consent keeps the CV private', async () => {
  const engine = new JobSeekerOnboardingEngine(null);
  await engine.saveOnboardingState('27820000001', {
    step: 'EMPLOYMENT_MANDATE',
    data: { targetRole: 'Cashier', locationAndTransport: 'Tembisa' }
  });
  const result = await engine.handleJobSeekerMessage('27820000001', 'NO');
  assert.equal(result.completed, true);
  assert.equal(result.candidateProfile.applicationMandate, false);
  assert.equal(result.candidateProfile.employerOutreachConsent, false);
});

test('application approval is bound to the candidate and rejects stale vacancies', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          statements.push({ sql, args });
          return {
            first: async () => {
              if (sql.includes('SELECT a.application_id, a.status') && sql.includes('v.status AS vacancy_status')) {
                return { application_id: 'app_1', status: 'AWAITING_APPROVAL', candidate_id: 'candidate_27820000002', vacancy_status: 'CLOSED', source_verified: 1, expires_at: null };
              }
              if (sql.includes('SELECT application_id FROM employment_applications')) return { application_id: 'app_1' };
              return null;
            },
            run: async () => ({ meta: { changes: 1 } }),
            all: async () => ({ results: [] })
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.approveApplication('27820000002', 'MR-TEST-12345');
  assert.equal(result.success, false);
  assert.equal(result.status, 'VACANCY_STALE');
  assert.ok(statements.some((s) => s.sql.includes("status='EXPIRED'")));
});

test('employer replies are not routed when multiple applications share the employer contact', async () => {
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            all: async () => sql.includes('FROM employment_outreach')
              ? { results: [] }
              : { results: [
                  { application_id: 'app_1', application_ref: 'MR-ONE-11111', full_name: 'Candidate One' },
                  { application_id: 'app_2', application_ref: 'MR-TWO-22222', full_name: 'Candidate Two' }
                ] }
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.captureEmployerReply('27840001111', 'Please call me about the role.');
  assert.equal(result.success, false);
  assert.equal(result.status, 'AMBIGUOUS_EMPLOYER_THREAD');
});


test('candidate-reported external application is tracked without claiming provider verification', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          statements.push({ sql, args });
          return {
            first: async () => sql.includes('SELECT a.application_id, a.status, a.approval_status')
              ? { application_id: 'app_2', status: 'AWAITING_CANDIDATE_EXTERNAL_SUBMISSION', approval_status: 'APPROVED', title: 'Cashier', company_name: 'Example Retail' }
              : sql.includes('SELECT application_id FROM employment_applications')
                ? { application_id: 'app_2' } : null,
            run: async () => ({ meta: { changes: 1 } }),
            all: async () => ({ results: [] })
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.recordCandidateReportedApplication('27820000003', 'MR-TEST-67890');
  assert.equal(result.success, true);
  assert.equal(result.status, 'CANDIDATE_REPORTED_SUBMITTED');
  assert.equal(result.title, 'Cashier');
  assert.ok(statements.some((entry) => entry.sql.includes("status='CANDIDATE_REPORTED_SUBMITTED'")));
  assert.ok(statements.some((entry) => entry.sql.includes('INSERT INTO employment_application_events') && entry.args.some((value) => String(value).includes('Provider submission was not independently verified.'))));
});


test('application approval atomically rechecks vacancy freshness after reading it', async () => {
  let approvalUpdateSql = '';
  let approvalUpdateArgs = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => ({
              application_id: 'app_approval_race',
              vacancy_id: 'vac_race',
              status: 'AWAITING_APPROVAL',
              application_ref: 'MR-RACE',
              candidate_id: 'candidate_race',
              vacancy_status: 'ACTIVE',
              source_verified: 1,
              expires_at: null,
              title: 'Driver',
              company_name: 'Example',
              application_url: 'https://example.com/apply'
            }),
            run: async () => {
              if (sql.includes("SET status='QUEUED', approval_status='APPROVED'")) {
                approvalUpdateSql = sql;
                approvalUpdateArgs = args;
                // The vacancy may close after the initial SELECT. Atomic EXISTS rejects it.
                return { meta: { changes: 0 } };
              }
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.approveApplication('+27820000011', 'MR-RACE', { ...approvedSnapshotFor('vac_race', 'candidate_race'), applicationRef: 'MR-RACE' });
  assert.ok(approvalUpdateSql.includes('employment_vacancies'));
  assert.ok(approvalUpdateSql.includes('employment_candidates'));
  assert.ok(approvalUpdateSql.includes('c.phone_number=?'));
  assert.ok(approvalUpdateSql.includes('application_mandate=1'), 'the candidate must still have job-search permission');
  assert.ok(approvalUpdateSql.includes('consent_revoked_at IS NULL'), 'revocation must win any approval race');
  assert.ok(approvalUpdateSql.includes("v.status='ACTIVE'"));
  assert.ok(approvalUpdateSql.includes('v.source_verified=1'));
  assert.ok(approvalUpdateSql.includes('v.expires_at IS NULL OR v.expires_at > ?'));
  assert.equal(approvalUpdateArgs.length, 8);
  assert.ok(approvalUpdateSql.includes("v.source_name NOT LIKE 'Lever public job board — %' AND v.source_name NOT LIKE 'Greenhouse public job board — %'"));
  assert.equal(result.success, false);
  assert.equal(result.status, 'NOT_AWAITING_APPROVAL');
});

test('application approval is atomic and cannot be approved twice', async () => {
  let updateCount = 0;
  let eventCount = 0;
  const statements = [];
  const db = {
    prepare(sql) {
      statements.push({ sql });
      return {
        bind() {
          return {
            first: async () => ({
              application_id: 'app_once', vacancy_id: 'vac_once', status: 'AWAITING_APPROVAL',
              application_ref: 'MR-ONCE-12345', candidate_id: 'candidate_27820000004',
              vacancy_status: 'ACTIVE', source_verified: 1, expires_at: Date.now() + 86400000,
              title: 'Store Assistant', company_name: 'Example Stores',
              application_url: 'https://example.com/apply'
            }),
            run: async () => {
              if (sql.includes("SET status='QUEUED'")) {
                updateCount++;
                return { meta: { changes: updateCount === 1 ? 1 : 0 } };
              }
              if (sql.includes('INSERT INTO employment_application_events')) eventCount++;
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const first = await engine.approveApplication('27820000004', 'MR-ONCE-12345', { ...approvedSnapshotFor('vac_once', 'candidate_27820000004'), applicationRef: 'MR-ONCE-12345' });
  const second = await engine.approveApplication('27820000004', 'MR-ONCE-12345', { ...approvedSnapshotFor('vac_once', 'candidate_27820000004'), applicationRef: 'MR-ONCE-12345' });
  assert.equal(first.status, 'APPROVED');
  assert.equal(second.status, 'NOT_AWAITING_APPROVAL');
  assert.equal(updateCount, 2);
  assert.equal(eventCount, 1);
  assert.ok(!statements.some((entry) => /UPDATE employment_applications SET status = \?, last_checked_at/.test(entry.sql)),
    'audit event recording must not overwrite the QUEUED dispatch state');
});


test('job vacancy aggregator starts empty and rejects unsourced sample records', async () => {
  const { SAJobAggregator } = await import('../src/employment/jobAggregator.js');
  const aggregator = new SAJobAggregator();
  assert.equal(aggregator.externalVacancies.size, 0);
  const rejected = aggregator.ingestExternalVacancy({
    title: 'Store Assistant',
    company: 'Example Retail',
    location: 'Soweto',
    source: 'PNet'
  });
  assert.equal(rejected.success, false);
  assert.equal(rejected.status, 'REJECTED_INCOMPLETE_SOURCE');
  assert.equal(aggregator.externalVacancies.size, 0);
  const accepted = aggregator.ingestExternalVacancy({
    vacancyId: 'vac_test_verified',
    title: 'Store Assistant',
    company: 'Example Retail',
    location: 'Soweto',
    source: 'PNet',
    sourceReference: 'https://example.com/vacancy/123',
    verifiedSource: true
  });
  assert.equal(accepted.success, true);
  assert.equal(accepted.vacancy.sourceVerified, true);
  assert.equal(accepted.vacancy.salaryCents, null);
  assert.equal(aggregator.externalVacancies.size, 1);
});

test('employer application answers are stored in the correct candidate profile field map', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          statements.push({ sql, args });
          return {
            first: async () => ({ candidate_id: 'candidate_27820000005', profile_json: JSON.stringify({ targetRole: 'Administrator', leverAnswers: { existing: 'kept' } }) }),
            run: async () => ({ meta: { changes: 1 } })
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.saveCandidateApplicationAnswer('27820000005', {
    kind: 'custom', fieldId: 'work-authorisation'
  }, 'Yes');
  assert.equal(result.success, true);
  const update = statements.find((entry) => entry.sql.includes('UPDATE employment_candidates SET profile_json'));
  const saved = JSON.parse(update.args[0]);
  assert.equal(saved.leverAnswers.existing, 'kept');
  assert.equal(saved.leverAnswers['work-authorisation'], 'Yes');
});


test('vacancy matching recognises common South African job-title equivalents and uses candidate skills', async () => {
  const rows = [
    { vacancy_id: 'v1', title: 'Retail Assistant', company_name: 'Shop A', location: 'Soweto, Gauteng', description: 'Customer service and till experience', posted_at: Date.now() },
    { vacancy_id: 'v2', title: 'Code 14 Truck Driver', company_name: 'Fleet B', location: 'Johannesburg', description: 'Long distance driving', posted_at: Date.now() },
    { vacancy_id: 'v3', title: 'Software Engineer', company_name: 'Tech C', location: 'Cape Town', description: 'JavaScript', posted_at: Date.now() }
  ];
  const db = {
    prepare() {
      return { bind() { return { all: async () => ({ results: rows }) }; } };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.findMatchingVacancies({
    targetRole: 'Shop Assistant',
    locationAndTransport: 'Soweto; taxi',
    experienceAndSkills: 'I worked as a cashier and helped customers'
  });
  assert.equal(result.success, true);
  assert.equal(result.vacancies.length, 1);
  assert.equal(result.vacancies[0].vacancy_id, 'v1');
  assert.ok(result.vacancies[0].matchScore > 0);
  assert.equal(result.vacancies[0].matchEvidence.relevantSkillTerms > 0, true);
});


test('matching cannot reopen a cancelled, revoked or invalidated candidate application', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return { bind(...args) { statements.push({ sql, args }); return { all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 0 } }) }; } };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  // Exercise the actual queue SQL via a candidate with an active mandate and
  // one matching vacancy; the conflict must be a no-op for every old attempt.
  engine.findMatchingVacancies = async () => ({ vacancies: [{ vacancy_id: 'vac_reused' }] });
  const candidate = { candidate_id: 'candidate_reuse', application_mandate: 1 };
  const originalPrepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    const statement = originalPrepare(sql);
    if (sql.includes('SELECT * FROM employment_candidates')) {
      return { bind: () => ({ first: async () => candidate }) };
    }
    return statement;
  };
  await engine.queueMatchingApplications('candidate_reuse', { targetRole: 'Cashier' });
  const insert = statements.find(({ sql }) => sql.includes('INSERT INTO employment_applications'));
  assert.ok(insert);
  assert.ok(insert.sql.includes('NOT EXISTS'));
  assert.ok(insert.sql.includes('prior.candidate_id = c.candidate_id AND prior.vacancy_id = ?'));
  assert.ok(!insert.sql.includes("status IN ('CANCELLED', 'DECLINED')"));
});

test('dispatcher quarantines an approved application when its frozen snapshot digest is altered', async () => {
  let adapterCalls = 0;
  let status = 'QUEUED';
  let approvalStatus = 'APPROVED';
  const events = [];
  const db = {
    prepare(sql) {
      return {
        all: async () => ({ results: [] }),
        bind(...args) {
          return {
            first: async () => ({ application_id: 'app_tampered' }),
            all: async () => sql.includes("a.status = 'QUEUED'") && status === 'QUEUED' ? { results: [{
              application_id: 'app_tampered', application_ref: 'MR-TEST',
              candidate_id: 'candidate_test', vacancy_id: 'vac_tampered',
              approved_snapshot_json: snapshotJsonFor('vac_tampered'),
              approved_snapshot_hash: 'tampered-digest',
              full_name: 'Candidate', phone_number: '27820000018',
              profile_json: '{}', title: 'Test role', company_name: 'Test employer'
            }] } : { results: [] },
            run: async () => {
              if (sql.includes("SET status='CANCELLED', approval_status='INVALID'")) {
                status = 'CANCELLED'; approvalStatus = 'INVALID';
              }
              if (sql.includes('INSERT INTO employment_application_events')) events.push(args);
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db, {
    application: { submitApplication: async () => { adapterCalls++; return { success: true, submitted: true }; } }
  });
  const result = await engine.dispatchQueuedWork({ limit: 1 });
  assert.equal(adapterCalls, 0);
  assert.equal(result.invalidApprovalsQuarantined, 1);
  assert.equal(status, 'CANCELLED');
  assert.equal(approvalStatus, 'INVALID');
  assert.equal(events.length, 1);
  assert.equal(events[0][2], 'APPROVED_SNAPSHOT_INVALIDATED');
  assert.match(events[0][3], /No application was sent/);
  const next = await engine.dispatchQueuedWork({ limit: 1 });
  assert.equal(next.invalidApprovalsQuarantined || 0, 0);
  assert.equal(adapterCalls, 0);
});

test('dispatcher quarantines approved applications with a missing snapshot instead of retrying', async () => {
  let status = 'QUEUED';
  let eventCount = 0;
  const db = {
    prepare(sql) {
      return {
        all: async () => ({ results: [] }),
        bind() {
          return {
            first: async () => ({ application_id: 'app_missing_snapshot' }),
            all: async () => sql.includes("a.status = 'QUEUED'") && status === 'QUEUED' ? { results: [{
              application_id: 'app_missing_snapshot', application_ref: 'MR-MISSING',
              candidate_id: 'candidate_missing', vacancy_id: 'vac_missing',
              approved_snapshot_json: null, approved_snapshot_hash: null,
              full_name: 'Candidate', phone_number: '27820000019',
              profile_json: '{}', title: 'Test role', company_name: 'Test employer'
            }] } : { results: [] },
            run: async () => {
              if (sql.includes("SET status='CANCELLED', approval_status='INVALID'")) status = 'CANCELLED';
              if (sql.includes('INSERT INTO employment_application_events')) eventCount++;
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db, {
    application: { submitApplication: async () => { throw new Error('must not submit'); } }
  });
  const result = await engine.dispatchQueuedWork({ limit: 1 });
  assert.equal(result.invalidApprovalsQuarantined, 1);
  assert.equal(status, 'CANCELLED');
  assert.equal(eventCount, 1);
});

test('late provider confirmation resolves an uncertain submission without a duplicate attempt', async () => {
  let status = 'QUEUED';
  let adapterCalls = 0;
  let submittedPayload = null;
  const db = {
    prepare(sql) {
      return {
        all: async () => ({ results: [] }),
        bind(...args) {
          return {
            all: async () => {
              if (sql.includes('FROM employment_applications a') && sql.includes("a.status = 'QUEUED'")) {
                return { results: status === 'QUEUED' ? [{
                  application_id: 'app_race', candidate_id: 'candidate_test', vacancy_id: 'vac_race', application_ref: 'MR-TEST', approved_snapshot_json: snapshotJsonFor('vac_race'), approved_snapshot_hash: snapshotHashFor('vac_race'),
                  full_name: 'Candidate', phone_number: '27820000006',
                  profile_json: JSON.stringify({ jobTitle: 'Changed after approval' }), title: 'Cashier', company_name: 'Example',
                  application_mandate: 1
                }] : [] };
              }
              return { results: [] };
            },
            first: async () => sql.includes('SELECT application_id FROM employment_applications')
              ? { application_id: 'app_race' }
              : sql.includes('FROM employment_candidates') && sql.includes('application_mandate=1') ? { candidate_id: 'candidate_test' } : null,
            run: async () => {
              if (sql.includes("SET status='SUBMITTING'")) {
                if (status !== 'QUEUED') return { meta: { changes: 0 } };
                status = 'SUBMITTING';
                return { meta: { changes: 1 } };
              }
              if (sql.includes("SET status='SUBMITTED'")) {
                assert.ok(sql.includes("status IN ('SUBMITTING', 'SUBMISSION_UNCERTAIN')"));
                if (!['SUBMITTING', 'SUBMISSION_UNCERTAIN'].includes(status)) return { meta: { changes: 0 } };
                status = 'SUBMITTED';
              }
              if (sql.includes("SET status='SUBMISSION_UNCERTAIN'")) status = 'SUBMISSION_UNCERTAIN';
              if (sql.includes("SET status='SUBMISSION_FAILED'")) status = 'SUBMISSION_FAILED';
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const reflections = [];
  const engine = new EmploymentJourneyEngine(db, {
    application: {
      submitApplication: async (payload) => {
        submittedPayload = payload;
        adapterCalls++;
        // Simulate stale-submission reconciliation while the provider call is still in flight.
        status = 'SUBMISSION_UNCERTAIN';
        return { success: true, submitted: true, reference: 'provider-123', channel: 'TEST' };
      }
    },
    selfAwareness: { recordOutcome: async (actorId, event) => reflections.push({ actorId, ...event }) }
  });
  await Promise.all([
    engine.dispatchQueuedWork({ limit: 1 }),
    engine.dispatchQueuedWork({ limit: 1 })
  ]);
  assert.equal(adapterCalls, 1);
  assert.equal(submittedPayload.candidate.profile.jobTitle, 'Frozen approved profile');
  assert.notEqual(submittedPayload.candidate.profile.jobTitle, 'Changed after approval');
  assert.equal(submittedPayload.vacancy.title, 'Test role');
  assert.equal(status, 'SUBMITTED');
  assert.equal(reflections.length, 1);
  assert.equal(reflections[0].actorId, '27820000006');
  assert.equal(reflections[0].outcome, 'VERIFIED_COMPLETION');
  assert.equal(reflections[0].providerReference, 'provider-123');
  assert.equal(reflections[0].verified, true);
});

test('an unexpected adapter exception is marked uncertain and is never left queued for retry', async () => {
  let status = 'QUEUED';
  const db = {
    prepare(sql) {
      return {
        all: async () => ({ results: [] }),
        bind() {
          return {
            all: async () => {
              if (sql.includes('FROM employment_applications a') && sql.includes("a.status = 'QUEUED'")) {
                return { results: status === 'QUEUED' ? [{
                  application_id: 'app_unknown', candidate_id: 'candidate_test', vacancy_id: 'vac_unknown', application_ref: 'MR-TEST', approved_snapshot_json: snapshotJsonFor('vac_unknown'), approved_snapshot_hash: snapshotHashFor('vac_unknown'),
                  full_name: 'Candidate', phone_number: '27820000007',
                  profile_json: '{}', title: 'Driver', company_name: 'Example'
                }] : [] };
              }
              return { results: [] };
            },
            first: async () => sql.includes('SELECT application_id FROM employment_applications')
              ? { application_id: 'app_unknown' }
              : sql.includes('FROM employment_candidates') && sql.includes('application_mandate=1') ? { candidate_id: 'candidate_test' } : null,
            run: async () => {
              if (sql.includes("SET status='SUBMITTING'")) {
                if (status !== 'QUEUED') return { meta: { changes: 0 } };
                status = 'SUBMITTING';
              }
              if (sql.includes("SET status='SUBMISSION_UNCERTAIN'")) status = 'SUBMISSION_UNCERTAIN';
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const reflections = [];
  const engine = new EmploymentJourneyEngine(db, {
    application: { submitApplication: async () => { throw new Error('network reset'); } },
    selfAwareness: { recordOutcome: async (actorId, event) => reflections.push({ actorId, ...event }) }
  });
  const result = await engine.dispatchQueuedWork({ limit: 1 });
  assert.equal(result.submissionUncertain, 1);
  assert.equal(status, 'SUBMISSION_UNCERTAIN');
  assert.equal(reflections.length, 1);
  assert.equal(reflections[0].outcome, 'OUTCOME_UNCERTAIN');
  assert.equal(reflections[0].verified, false);
  assert.equal(reflections[0].providerReference, null);
});


test('unfinished Lever questions survive a fresh journey engine and WhatsApp session', async () => {
  let storedProfile = { targetRole: 'Administrator' };
  const db = {
    prepare(sql) {
      return { bind(...args) {
        return {
          first: async () => ({ candidate_id: 'candidate_27820000009', profile_json: JSON.stringify(storedProfile) }),
          run: async () => {
            if (sql.includes('UPDATE employment_candidates SET profile_json')) storedProfile = JSON.parse(args[0]);
            return { meta: { changes: 1 } };
          }
        };
      } };
    }
  };
  const firstEngine = new EmploymentJourneyEngine(db);
  const pending = {
    applicationId: 'app_resume_1', applicationRef: 'MR-RESUME-1',
    title: 'Administrator', companyName: 'Example Ltd', applicationUrl: 'https://jobs.lever.co/example',
    questions: [{ fieldId: 'q1', label: 'Why this role?', kind: 'custom' }, { fieldId: 'q2', label: 'When can you start?', kind: 'custom' }],
    index: 1
  };
  assert.equal((await firstEngine.savePendingLeverQuestions('27820000009', pending)).success, true);

  const newSessionEngine = new EmploymentJourneyEngine(db);
  const restored = await newSessionEngine.getPendingLeverQuestions('27820000009');
  assert.equal(restored.success, true);
  assert.equal(restored.pending.applicationId, 'app_resume_1');
  assert.equal(restored.pending.index, 1);
  assert.equal(restored.pending.questions[1].label, 'When can you start?');

  await newSessionEngine.clearPendingLeverQuestions('27820000009', 'app_resume_1');
  assert.equal((await newSessionEngine.getPendingLeverQuestions('27820000009')).pending, null);
});

test('Lever missing answers pause an approved application outside the dispatch queue', async () => {
  let status = 'QUEUED';
  let adapterCalls = 0;
  let candidateNoticeSql = '';
  const db = {
    prepare(sql) {
      return {
        all: async () => ({ results: [] }),
        bind() {
        return {
          all: async () => sql.includes("a.status = 'QUEUED'") && status === 'QUEUED'
            ? { results: [{ application_id: 'app_answers', candidate_id: 'candidate_test', vacancy_id: 'vac_answers', application_ref: 'MR-TEST', approved_snapshot_json: snapshotJsonFor('vac_answers'), approved_snapshot_hash: snapshotHashFor('vac_answers'), full_name: 'Candidate', phone_number: '27820000010', profile_json: '{}', title: 'Administrator', company_name: 'Example Ltd' }] }
            : { results: [] },
          first: async () => ({ application_id: 'app_answers' }),
          run: async () => {
            if (sql.includes('INSERT INTO employment_candidate_notifications')) candidateNoticeSql = sql;
            if (sql.includes("SET status='SUBMITTING'")) {
              if (status !== 'QUEUED') return { meta: { changes: 0 } };
              status = 'SUBMITTING';
            } else if (sql.includes("SET status='AWAITING_CANDIDATE_ANSWERS'")) status = 'AWAITING_CANDIDATE_ANSWERS';
            else if (sql.includes("SET status='SUBMITTED'")) status = 'SUBMITTED';
            return { meta: { changes: 1 } };
          }
        };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db, {
    application: { submitApplication: async () => {
      adapterCalls++;
      if (adapterCalls === 1) return {
        success: false, status: 'LEVER_REQUIRED_ANSWERS_MISSING',
        missing: ['Why this role?'],
        missingFields: [{ kind: 'custom', fieldId: 'q1', label: 'Why this role?', required: true }]
      };
      return { success: true, submitted: true, reference: 'lever-confirmed-10', channel: 'LEVER_API' };
    } }
  });
  const paused = await engine.dispatchQueuedWork({ limit: 1, notifyCandidate: true });
  assert.equal(paused.lastApplicationStatus, 'LEVER_REQUIRED_ANSWERS_MISSING');
  assert.equal(paused.missingQuestions[0].label, 'Why this role?');
  assert.equal(paused.applicationsAwaitingCandidateAnswers, 1);
  assert.equal(status, 'AWAITING_CANDIDATE_ANSWERS');

  // A later cron/manual dispatch must not keep retrying the same unanswered form.
  const nextDispatch = await engine.dispatchQueuedWork({ limit: 1 });
  assert.equal(nextDispatch.applicationsSubmitted, 0);
  assert.equal(status, 'AWAITING_CANDIDATE_ANSWERS');
  assert.equal(adapterCalls, 1);
});

test('candidate answers resume only their approved application after every required field is answered', async () => {
  let storedProfile = {
    leverPendingApplications: {
      app_answer_resume: {
        applicationId: 'app_answer_resume',
        questions: [
          { kind: 'custom', fieldId: 'q1', fieldName: 'work_history', label: 'Work history' },
          { kind: 'personal', fieldId: 'email', fieldName: 'email', label: 'Email address' }
        ]
      }
    }
  };
  let applicationUpdateSql = '';
  let applicationUpdateArgs = [];
  let frozenSnapshot = approvedSnapshotFor('vac_resume', 'candidate_resume');
  let snapshotHash = createHash('sha256').update(JSON.stringify(frozenSnapshot)).digest('hex');
  let snapshotWrites = 0;
  let auditEvents = 0;
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => sql.includes('SELECT candidate_id, profile_json')
              ? { candidate_id: 'candidate_resume', profile_json: JSON.stringify(storedProfile), application_mandate: 1, consent_revoked_at: null }
              : sql.includes('SELECT approved_snapshot_json, approved_snapshot_hash')
                ? { approved_snapshot_json: JSON.stringify(frozenSnapshot), approved_snapshot_hash: snapshotHash }
                : sql.includes('SELECT application_id FROM employment_applications')
                  ? { application_id: 'app_answer_resume' } : null,
            run: async () => {
              if (sql.includes('UPDATE employment_candidates SET profile_json')) {
                storedProfile = JSON.parse(args[0]);
              }
              if (sql.includes('SET approved_snapshot_json=?')) {
                frozenSnapshot = JSON.parse(args[0]);
                snapshotHash = args[1];
                snapshotWrites++;
              }
              if (sql.includes("SET status='QUEUED'") && sql.includes("status='AWAITING_CANDIDATE_ANSWERS'")) {
                applicationUpdateSql = sql;
                applicationUpdateArgs = args;
              }
              if (sql.includes('INSERT INTO employment_application_events')) auditEvents++;
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const first = await engine.saveCandidateApplicationAnswer('27820000012', {
    applicationId: 'app_answer_resume', kind: 'custom', fieldId: 'q1',
    fieldName: 'work_history', label: 'Work history'
  }, 'Two years in retail');
  assert.equal(first.status, 'ANSWERS_SAVED_MORE_REQUIRED');
  assert.equal(applicationUpdateSql, '');

  const second = await engine.saveCandidateApplicationAnswer('27820000012', {
    applicationId: 'app_answer_resume', kind: 'personal', fieldId: 'email',
    fieldName: 'email', label: 'Email address'
  }, 'candidate@example.com');
  assert.equal(second.status, 'APPLICATION_RESUMED');
  assert.ok(applicationUpdateSql.includes('employment_candidates'));
  assert.ok(applicationUpdateSql.includes('employment_vacancies'));
  assert.ok(applicationUpdateSql.includes("c.phone_number=?"));
  assert.ok(applicationUpdateSql.includes("c.application_mandate=1"), "revocation must prevent an approved application from resuming");
  assert.ok(applicationUpdateSql.includes("v.status='ACTIVE'"));
  assert.ok(applicationUpdateSql.includes('v.source_verified=1'));
  assert.equal(applicationUpdateArgs.length, 4);
  assert.equal(storedProfile.leverPendingApplications.app_answer_resume, undefined);
  assert.equal(snapshotWrites, 2);
  assert.equal(frozenSnapshot.candidateProfile.leverAnswers.work_history, 'Two years in retail');
  assert.equal(frozenSnapshot.candidateProfile.leverPersonalInformation.email, 'candidate@example.com');
  assert.equal(auditEvents, 3);
});

test('candidate cannot add employer-form answers after revoking application permission', async () => {
  let profileWrites = 0;
  const db = {
    prepare(sql) {
      return { bind() {
        return {
          first: async () => ({
            candidate_id: 'candidate_revoked_answer',
            profile_json: JSON.stringify({ leverPendingApplications: { app_revoked: { applicationId: 'app_revoked', questions: [{ kind: 'custom', fieldId: 'q1' }] } } }),
            application_mandate: 0,
            consent_revoked_at: 123456
          }),
          run: async () => { if (sql.includes('UPDATE employment_candidates SET profile_json')) profileWrites++; return { meta: { changes: 1 } }; }
        };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.saveCandidateApplicationAnswer('27820000021', {
    applicationId: 'app_revoked', kind: 'custom', fieldId: 'q1'
  }, 'Answer');
  assert.equal(result.success, false);
  assert.equal(result.status, 'APPLICATION_PERMISSION_REVOKED');
  assert.equal(profileWrites, 0);
});

test('Lever answers persist by field ID, field name and exact question label across candidate reloads', async () => {
  const statements = [];
  let storedProfile = {
    targetRole: 'Administrator',
    leverAnswers: { existing: 'kept' }
  };
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          statements.push({ sql, args });
          return {
            first: async () => ({ candidate_id: 'candidate_27820000007', profile_json: JSON.stringify(storedProfile) }),
            run: async () => {
              if (sql.includes('UPDATE employment_candidates SET profile_json')) {
                storedProfile = JSON.parse(args[0]);
              }
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const saved = await engine.saveCandidateApplicationAnswer('27820000007', {
    kind: 'custom',
    fieldId: 'field-one',
    fieldName: 'work_authorisation',
    label: 'Are you legally authorised to work in South Africa?'
  }, 'Yes');
  assert.equal(saved.success, true);

  // A fresh engine instance simulates a new WhatsApp session/process.
  const reloaded = new EmploymentJourneyEngine(db);
  const loaded = await reloaded.getCandidateApplicationAnswers('27820000007');
  assert.equal(loaded.answers['field-one'], 'Yes');
  assert.equal(loaded.answers.work_authorisation, 'Yes');
  assert.equal(loaded.answers['Are you legally authorised to work in South Africa?'], 'Yes');
  assert.equal(loaded.answers.existing, 'kept');
});


test('candidate profile refresh does not erase durable Lever answers', async () => {
  const statements = [];
  const saved = {
    targetRole: 'Administrator',
    skills: ['Excel', 'Payroll'],
    pendingDocuments: [{ objectKey: 'private/cv-1.pdf', fileName: 'CV.pdf', classification: 'CV' }],
    documents: [{ objectKey: 'private/degree.pdf', fileName: 'Degree.pdf', classification: 'QUALIFICATION' }],
    leverAnswers: { 'Are you authorised?': 'Yes' },
    leverPersonalInformation: { email: 'candidate@example.com' },
    leverUrls: { portfolio: 'https://example.com/work' }
  };
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          statements.push({ sql, args });
          return {
            first: async () => sql.includes('SELECT profile_json, application_mandate')
              ? { profile_json: JSON.stringify(saved), application_mandate: 1, employer_outreach_consent: 1, consent_version: 'v1', consent_at: 12345, consent_revoked_at: null }
              : { candidate_id: 'candidate_27820000008' },
            run: async () => ({ meta: { changes: 1 } })
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.upsertCandidate({
    phone: '27820000008',
    name: 'Candidate',
    profile: {
      targetRole: 'Administrator',
      locationAndTransport: 'Soweto'
    }
  });
  assert.equal(result.success, true);
  const insert = statements.find((entry) => entry.sql.includes('INSERT INTO employment_candidates'));
  const profile = JSON.parse(insert.args[5]);
  assert.equal(profile.leverAnswers['Are you authorised?'], 'Yes');
  assert.equal(profile.leverPersonalInformation.email, 'candidate@example.com');
  assert.equal(profile.leverUrls.portfolio, 'https://example.com/work');
  assert.deepEqual(profile.skills, ['Excel', 'Payroll']);
  assert.equal(profile.pendingDocuments[0].objectKey, 'private/cv-1.pdf');
  assert.equal(profile.documents[0].objectKey, 'private/degree.pdf');
  assert.equal(insert.args[6], 1, 'existing employer outreach consent must survive a profile refresh');
  assert.equal(insert.args[7], 1, 'existing application mandate must survive a profile refresh');
  assert.equal(insert.args[8], 'v1');
  assert.equal(insert.args[9], 12345);
});


test('universal destination journey state survives a fresh engine and explicit clearing', async () => {
  let stored = null;
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => sql.includes('SELECT state_json, updated_at FROM mrai_journey_state')
              ? (stored ? { state_json: stored.state_json, updated_at: stored.updated_at } : null)
              : null,
            run: async () => {
              if (sql.includes('INSERT INTO mrai_journey_state')) {
                stored = { phone_number: args[0], state_json: args[1], updated_at: args[2] };
              }
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const firstEngine = new EmploymentJourneyEngine(db);
  const journey = {
    destinationId: 'HOME_AFFAIRS',
    stepIndex: 2,
    answers: { service: 'Passport', province: 'Gauteng' },
    startedAt: '2026-12-09T08:00:00.000Z'
  };
  await firstEngine.saveUniversalJourneyState('27820000001', {
    heavyweightJourney: journey,
    pendingOrchestration: { activeTaskId: 7, tasks: [{ id: 7, status: 'ACTIVE' }] },
    activeOrchestrationTaskId: 7,
    flow: { rb: 'NSFAS', i: 2, answers: { institution: 'Example University' } },
    parkedFlow: { rb: 'QUOTE', i: 1, answers: { customer: 'Client' } },
    jobOnboardingActive: true,
    parkedJobOnboarding: false
  });

  const freshEngine = new EmploymentJourneyEngine(db);
  const restored = await freshEngine.getUniversalJourneyState('27820000001');
  assert.equal(restored.status, 'RESTORED');
  assert.deepEqual(restored.state.heavyweightJourney, journey);
  assert.equal(restored.state.pendingOrchestration.tasks[0].status, 'ACTIVE');
  assert.equal(restored.state.activeOrchestrationTaskId, 7);
  assert.equal(restored.state.flow.answers.institution, 'Example University');
  assert.equal(restored.state.parkedFlow.rb, 'QUOTE');
  assert.equal(restored.state.jobOnboardingActive, true);

  await freshEngine.saveUniversalJourneyState('27820000001', {
    heavyweightJourney: null,
    pendingOrchestration: null,
    activeOrchestrationTaskId: null
  });
  const cleared = await firstEngine.getUniversalJourneyState('27820000001');
  assert.equal(cleared.state.heavyweightJourney, null);
  assert.equal(cleared.state.pendingOrchestration, null);
  assert.equal(cleared.state.activeOrchestrationTaskId, null);
});

test('stale SUBMITTING applications become visible uncertainty and are never queued for automatic replay', async () => {
  const stale = [{ application_id: 'app_crashed', updated_at: 1000 }];
  const statements = [];
  let state = 'SUBMITTING';
  const db = {
    prepare(sql) {
      return { bind(...args) {
        statements.push({ sql, args });
        return {
          all: async () => sql.includes("status='SUBMITTING'")
            ? { results: stale } : { results: [] },
          first: async () => sql.includes('SELECT application_id FROM employment_applications')
            ? { application_id: 'app_crashed' } : null,
          run: async () => {
            if (sql.includes("SET status='SUBMISSION_UNCERTAIN'")) {
              if (state !== 'SUBMITTING') return { meta: { changes: 0 } };
              state = 'SUBMISSION_UNCERTAIN';
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 1 } };
          }
        };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.reconcileStaleSubmissions({ staleAfterMs: 60 * 1000 });
  assert.deepEqual(result, { success: true, reconciled: 1 });
  assert.equal(state, 'SUBMISSION_UNCERTAIN');
  assert.ok(statements.some(entry => entry.sql.includes('INSERT INTO employment_application_events') &&
    entry.args.some(value => String(value).includes('worker stopped while this application was SUBMITTING'))));
  assert.ok(statements.some(entry => entry.sql.includes('INSERT INTO employment_candidate_notifications') &&
    entry.args.some(value => String(value).includes('Please do not apply again yet'))));
});

test('application dispatcher rechecks vacancy status and expires a vacancy that closes before claim', async () => {
  let adapterCalls = 0;
  let claimSql = '';
  let claimArgs = [];
  let expirySql = '';
  let eventWrites = 0;
  const db = {
    prepare(sql) {
      return {
        all: async () => ({ results: [] }),
        bind(...args) {
          return {
            all: async () => sql.includes("a.status = 'QUEUED'") ? { results: [{
              application_id: 'app_stale_race', candidate_id: 'candidate_test', vacancy_id: 'vac_stale', application_ref: 'MR-TEST', approved_snapshot_json: snapshotJsonFor('vac_stale'), approved_snapshot_hash: snapshotHashFor('vac_stale'),
              full_name: 'Candidate', phone_number: '27820000011',
              profile_json: '{}', title: 'Cashier', company_name: 'Example'
            }] } : { results: [] },
            first: async () => ({ application_id: 'app_stale_race' }),
            run: async () => {
              if (sql.includes("SET status='SUBMITTING'")) {
                claimSql = sql;
                claimArgs = args;
                // Simulate the vacancy being closed after selection but before claim.
                return { meta: { changes: 0 } };
              }
              if (sql.includes("SET status='EXPIRED'")) {
                expirySql = sql;
                return { meta: { changes: 1 } };
              }
              if (sql.includes('INSERT INTO employment_application_events')) eventWrites++;
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db, {
    application: { submitApplication: async () => {
      adapterCalls++;
      return { success: true, submitted: true, reference: 'must-not-submit' };
    } }
  });
  const result = await engine.dispatchQueuedWork({ limit: 1 });
  assert.match(claimSql, /employment_vacancies/);
  assert.ok(claimSql.includes("v.status='ACTIVE'"));
  assert.ok(claimSql.includes('v.source_verified=1'));
  assert.ok(claimSql.includes('v.expires_at IS NULL OR v.expires_at > ?'));
  assert.equal(claimArgs.length, 4, 'the atomic claim must bind vacancy expiry and public-source freshness checks');
  assert.ok(claimSql.includes("v.source_name NOT LIKE 'Lever public job board — %' AND v.source_name NOT LIKE 'Greenhouse public job board — %'"));
  assert.ok(expirySql.includes('COALESCE(v.source_verified, 0) <> 1'));
  assert.equal(adapterCalls, 0, 'a vacancy closed or expired before claim must never reach the external adapter');
  assert.equal(result.applicationsExpired, 1);
  assert.equal(eventWrites, 1, 'the stale application must have an audit event');
});


test('stale onboarding consent cannot restore a revoked application mandate, but fresh YES can', async () => {
  let existing = {
    profile_json: JSON.stringify({ targetRole: 'Cashier', locationAndTransport: 'Soweto' }),
    application_mandate: 0,
    employer_outreach_consent: 0,
    consent_version: 'employment-search-and-prepare-v2',
    consent_at: 1000,
    consent_revoked_at: 2000
  };
  const inserts = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => {
              if (sql.includes('SELECT profile_json, application_mandate')) return existing;
              if (sql.includes('SELECT * FROM employment_candidates')) return { ...existing };
              return null;
            },
            run: async () => {
              if (sql.includes('INSERT INTO employment_candidates')) {
                inserts.push(args);
                existing = {
                  ...existing,
                  employer_outreach_consent: args[6],
                  application_mandate: args[7],
                  consent_version: args[8],
                  consent_at: args[9],
                  consent_revoked_at: args[10]
                };
              }
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const stale = await engine.upsertCandidate({
    phone: '27820000017', name: 'Candidate',
    profile: {
      targetRole: 'Cashier', locationAndTransport: 'Soweto',
      applicationMandate: true, employerOutreachConsent: true,
      consentAt: 1500, consentVersion: 'employment-search-and-prepare-v2'
    }
  });
  assert.equal(stale.authorised, false);
  assert.equal(inserts[0][6], 0, 'stale consent must not restore employer outreach permission');
  assert.equal(inserts[0][7], 0, 'stale consent must not restore application mandate');
  assert.equal(inserts[0][10], 2000, 'revocation timestamp must remain durable');

  const fresh = await engine.upsertCandidate({
    phone: '27820000017', name: 'Candidate',
    profile: {
      targetRole: 'Cashier', locationAndTransport: 'Soweto',
      applicationMandate: true, employerOutreachConsent: false,
      consentAt: 3000, consentVersion: 'employment-search-and-prepare-v2'
    }
  });
  assert.equal(fresh.authorised, true);
  assert.equal(inserts[1][7], 1, 'a newly timestamped explicit YES may restore the mandate');
  assert.equal(inserts[1][10], null, 'fresh explicit consent clears the prior revocation marker');
});


test('employment onboarding skips fields already present in the saved profile', async () => {
  const onboarding = new JobSeekerOnboardingEngine(null);
  await onboarding.saveOnboardingState('27820000031', {
    step: 'CONSTRAINT_WEEKENDS',
    seekerType: 'GENERAL',
    data: { targetRole: 'Store supervisor', qualification: 'BCom', languages: 'English', locationAndTransport: 'Sandton', workType: 'Permanent' }
  });
  const result = await onboarding.handleJobSeekerMessage('27820000031', 'YES');
  assert.match(result.text, /work experience and practical skills/i);
  const state = await onboarding.getOnboardingState('27820000031');
  assert.equal(state.step, 'EXPERIENCE_SKILLS');
  assert.equal(state.data.targetRole, 'Store supervisor');
  assert.equal(state.data.workWeekends, true);
});


test('returning candidate can recover from an already-persisted CV-first step', async () => {
  const { getReturningCandidateStep } = await import('../src/employment/jobOnboarding.js');
  assert.equal(getReturningCandidateStep({ step: 'AWAITING_CV', data: { targetRole: 'Store supervisor', experienceAndSkills: 'Retail management' } }), 'COMPLETED');
  assert.equal(getReturningCandidateStep({ step: 'AWAITING_CV', data: { targetRole: 'Store supervisor' } }), 'EXPERIENCE_SKILLS');
  assert.equal(getReturningCandidateStep({ step: 'AWAITING_CV', data: {} }), 'TARGET_ROLE');
});

test('CV-first onboarding is reserved for new candidates without an existing mrAI CV', async () => {
  const { shouldAskForExistingCv } = await import('../src/employment/jobOnboarding.js');
  assert.equal(shouldAskForExistingCv({}), true);
  assert.equal(shouldAskForExistingCv({ hasDurableCandidate: true, state: { data: {} } }), false);
  for (const cvApproval of ['PENDING_REVIEW', 'APPROVED', 'CHANGES_REQUESTED']) {
    assert.equal(shouldAskForExistingCv({ state: { data: { cvApproval } } }), false);
  }
});

test('job seeker is asked about an existing CV before experience questions', async () => {
  const onboarding = new JobSeekerOnboardingEngine(null);
  await onboarding.saveOnboardingState('27820000041', { step: 'AWAITING_INTENT', data: {} });
  const start = await onboarding.handleJobSeekerMessage('27820000041', "I'm looking for a job");
  assert.match(start.text, /already have a CV/i);
  let state = await onboarding.getOnboardingState('27820000041');
  assert.equal(state.step, 'AWAITING_CV');

  const yes = await onboarding.handleJobSeekerMessage('27820000041', 'YES');
  assert.match(yes.text, /upload your existing CV/i);
  state = await onboarding.getOnboardingState('27820000041');
  assert.equal(state.step, 'AWAITING_CV_UPLOAD');

  state.step = 'AWAITING_CV_CONFIRMATION';
  state.data.pendingCvDocument = { fileName: 'existing-cv.pdf', extractedTextAvailable: true };
  await onboarding.saveOnboardingState('27820000041', state);
  const confirmed = await onboarding.handleJobSeekerMessage('27820000041', 'CV');
  assert.match(confirmed.text, /weekends or public holidays/i);
  state = await onboarding.getOnboardingState('27820000041');
  assert.equal(state.data.hasExistingCv, true);
  assert.equal(state.data.cvDocumentConfirmed, true);
  assert.equal(state.step, 'CONSTRAINT_WEEKENDS');
});

test('job seeker who has no CV proceeds without being asked to upload one', async () => {
  const onboarding = new JobSeekerOnboardingEngine(null);
  await onboarding.saveOnboardingState('27820000042', { step: 'AWAITING_INTENT', data: {}, seekerType: 'GENERAL' });
  await onboarding.handleJobSeekerMessage('27820000042', "I'm looking for a job");
  const next = await onboarding.handleJobSeekerMessage('27820000042', 'NO');
  assert.match(next.text, /weekends or public holidays/i);
  const state = await onboarding.getOnboardingState('27820000042');
  assert.equal(state.data.hasExistingCv, false);
  assert.equal(state.step, 'CONSTRAINT_WEEKENDS');
});


test('deterministic job-search shortcut accepts common apostrophe and spelling variants only', async () => {
  const { isDeterministicJobSearchRequest, getJobSearchTargetRole } = await import('../src/employment/jobOnboarding.js');
  assert.equal(isDeterministicJobSearchRequest("I'm looking for a job"), true);
  assert.equal(isDeterministicJobSearchRequest("Im looking for a job"), true);
  assert.equal(isDeterministicJobSearchRequest("I’m looking for a job!"), true);
  assert.equal(isDeterministicJobSearchRequest("Find me a job"), true);
  assert.equal(isDeterministicJobSearchRequest("Find me a job as a drone. specialist pilot"), true);
  assert.equal(getJobSearchTargetRole("Find me a job as a drone. specialist pilot"), "drone specialist pilot");
  assert.equal(isDeterministicJobSearchRequest("I'm looking for a job and find me a plumber"), false);
  assert.equal(isDeterministicJobSearchRequest("Find me a plumber"), false);
});


test('candidate cannot report an external application before approving that exact vacancy', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        statements.push({ sql, args });
        return {
          first: async () => sql.includes('SELECT a.application_id, a.status, a.approval_status')
            ? { application_id: 'app_pending', status: 'AWAITING_APPROVAL', approval_status: 'PENDING', title: 'Cashier', company_name: 'Example Retail' }
            : null,
          run: async () => ({ meta: { changes: 1 } })
        };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.recordCandidateReportedApplication('27820000012', 'MR-PENDING-123');
  assert.equal(result.success, false);
  assert.equal(result.status, 'NOT_REPORTABLE');
  assert.ok(!statements.some(entry => entry.sql.includes("SET status='CANDIDATE_REPORTED_SUBMITTED'")));
});

test('candidate-reported external submission transition is atomic and requires APPROVED queue state', async () => {
  let updateSql = '';
  const db = {
    prepare(sql) {
      return { bind() {
        return {
          first: async () => sql.includes('SELECT a.application_id, a.status, a.approval_status')
            ? { application_id: 'app_external', status: 'AWAITING_CANDIDATE_EXTERNAL_SUBMISSION', approval_status: 'APPROVED', title: 'Driver', company_name: 'Example Fleet' }
            : { application_id: 'app_external' },
          run: async () => {
            if (sql.includes("SET status='CANDIDATE_REPORTED_SUBMITTED'")) {
              updateSql = sql;
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 1 } };
          }
        };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.recordCandidateReportedApplication('27820000013', 'MR-APPROVED-456');
  assert.equal(result.status, 'CANDIDATE_REPORTED_SUBMITTED');
  assert.ok(updateSql.includes("status='AWAITING_CANDIDATE_EXTERNAL_SUBMISSION'"));
  assert.ok(updateSql.includes("approval_status='APPROVED'"));
});

test('public vacancy without employer-authorised ATS credentials uses external application handoff', async () => {
  const adapter = new LeverApplicationAdapter({});
  const result = await adapter.submitApplication({
    vacancy: {
      application_method: 'LEVER_API',
      application_url: 'https://jobs.lever.co/example/123/apply',
      raw_json: JSON.stringify({ lever: { provider: 'LEVER', postingId: '123', jobUrl: 'https://jobs.lever.co/example/123' } })
    },
    candidate: { fullName: 'Candidate', phone: '27820000014', profile: { email: 'candidate@example.com' } }
  });
  assert.equal(result.success, false);
  assert.equal(result.status, 'EXTERNAL_APPLICATION_REQUIRED');
  assert.equal(result.externalUrl, 'https://jobs.lever.co/example/123/apply');
});

test('vacancy discovery excludes public Lever jobs whose source has not refreshed within the freshness window', async () => {
  let query = '';
  let args = [];
  const db = {
    prepare(sql) {
      query = sql;
      return { bind(...values) {
        args = values;
        return { all: async () => ({ results: [] }) };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.findMatchingVacancies({
    targetRole: 'Administrator',
    locationAndTransport: 'Johannesburg'
  });
  assert.equal(result.success, true);
  assert.ok(query.includes("source_name NOT LIKE 'Lever public job board — %' AND source_name NOT LIKE 'Greenhouse public job board — %'"));
  assert.ok(query.includes('OR updated_at > ?'));
  assert.equal(args.length, 4);
  assert.ok(args[1] < args[0]);
  assert.equal(args[2], 'johannesburg');
  assert.equal(args[3], 'johannesburg');
});

test('a stale public Lever listing is rejected at application approval even without a closing date', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        statements.push({ sql, args });
        return {
          first: async () => sql.includes('v.source_name, v.updated_at')
            ? {
                application_id: 'app_stale_lever',
                status: 'AWAITING_APPROVAL',
                application_ref: 'MR-STALE-LEVER',
                candidate_id: 'candidate_stale',
                vacancy_status: 'ACTIVE',
                source_verified: 1,
                expires_at: null,
                source_name: 'Lever public job board — example',
                updated_at: Date.now() - 72 * 60 * 60 * 1000,
                title: 'Administrator',
                company_name: 'Example',
                application_url: 'https://jobs.lever.co/example/123/apply'
              }
            : null,
          run: async () => ({ meta: { changes: 1 } })
        };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.approveApplication('27820000015', 'MR-STALE-LEVER');
  assert.equal(result.success, false);
  assert.equal(result.status, 'VACANCY_STALE');
  assert.ok(statements.some(item => item.sql.includes("status='EXPIRED'")));
});

test('approved application without ATS access is handed to the candidate instead of falsely marked failed', async () => {
  let status = 'QUEUED';
  const statements = [];
  const db = {
    prepare(sql) {
      return {
        all: async () => ({ results: [] }),
        bind(...args) {
          statements.push({ sql, args });
          return {
            first: async () => sql.includes('SELECT application_id FROM employment_applications')
              ? { application_id: 'app_external_handoff' }
              : sql.includes('FROM employment_candidates') && sql.includes('application_mandate=1') ? { candidate_id: 'candidate_test' } : null,
            all: async () => {
              if (sql.includes('SELECT candidate_id, profile_json FROM employment_candidates')) return { results: [] };
              if (sql.includes("a.status = 'QUEUED'")) return { results: status === 'QUEUED' ? [{
                application_id: 'app_external_handoff', application_ref: 'MR-TEST',
                candidate_id: 'candidate_test', vacancy_id: 'vac_external', approved_snapshot_json: snapshotJsonFor('vac_external', { applicationUrl: 'https://jobs.lever.co/example/123/apply' }), approved_snapshot_hash: snapshotHashFor('vac_external', { applicationUrl: 'https://jobs.lever.co/example/123/apply' }), full_name: 'Candidate',
                phone_number: '27820000016', profile_json: JSON.stringify({ email: 'candidate@example.com' }),
                title: 'Administrator', company_name: 'Example Employer',
                application_url: 'https://jobs.lever.co/example/123/apply',
                raw_json: '{}', source_name: 'Lever public job board — example',
                application_method: 'LEVER_API', source_verified: 1,
                expires_at: null, updated_at: Date.now()
              }] : [] };
              return { results: [] };
            },
            run: async () => {
              if (sql.includes("SET status='SUBMITTING'")) {
                if (status !== 'QUEUED') return { meta: { changes: 0 } };
                status = 'SUBMITTING';
                return { meta: { changes: 1 } };
              }
              if (sql.includes("SET status='AWAITING_CANDIDATE_EXTERNAL_SUBMISSION'")) {
                status = 'AWAITING_CANDIDATE_EXTERNAL_SUBMISSION';
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db, { application: new LeverApplicationAdapter({}) });
  const result = await engine.dispatchQueuedWork({ limit: 1, notifyCandidate: true });
  assert.equal(status, 'AWAITING_CANDIDATE_EXTERNAL_SUBMISSION');
  assert.equal(result.applicationsAwaitingExternalAction, 1);
  assert.ok(statements.some(item => item.sql.includes("notification_type") && item.args.some(value => String(value).includes('jobs.lever.co/example/123/apply'))));
  assert.ok(statements.some(item => item.sql.includes('INSERT INTO employment_application_events') && item.args.includes('EXTERNAL_APPLICATION_ACTION_REQUIRED')));
});

test('candidate can report interview, rejection, offer or withdrawal only for a submitted application', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          statements.push({ sql, args });
          return {
            first: async () => sql.includes('SELECT a.application_id, a.status, v.title')
              ? { application_id: 'app_outcome', status: 'SUBMITTED', title: 'Administrator', company_name: 'Example' }
              : { application_id: 'app_outcome' },
            run: async () => ({ meta: { changes: 1 } })
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.recordCandidateReportedOutcome('27820000017', 'MR-OUTCOME-1', 'INTERVIEW');
  assert.equal(result.success, true);
  assert.equal(result.outcome, 'INTERVIEW_INVITATION');
  assert.equal(result.verified, false);
  assert.ok(statements.some(item => item.sql.includes('UPDATE employment_applications SET outcome=?')));
  assert.ok(statements.some(item => item.sql.includes('INSERT INTO employment_application_events') &&
    item.args.some(value => String(value).includes('not been independently verified'))));
});

test('candidate cannot report an interview or offer before an application is submitted', async () => {
  let updateAttempted = false;
  const db = {
    prepare(sql) {
      return { bind() {
        return {
          first: async () => sql.includes('SELECT a.application_id, a.status, v.title')
            ? { application_id: 'app_not_submitted', status: 'AWAITING_APPROVAL', title: 'Driver', company_name: 'Example' }
            : { application_id: 'app_not_submitted' },
          run: async () => { updateAttempted = true; return { meta: { changes: 1 } }; }
        };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.recordCandidateReportedOutcome('27820000018', 'MR-NOT-SUBMITTED', 'OFFER');
  assert.equal(result.success, false);
  assert.equal(result.status, 'APPLICATION_NOT_SUBMITTED');
  assert.equal(updateAttempted, false);
});


test('stale public Greenhouse listings are hidden from pending application approval', async () => {
  let query = '';
  let args = [];
  const db = {
    prepare(sql) {
      query = sql;
      return { bind(...values) {
        args = values;
        return { all: async () => ({ results: [] }) };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.getPendingApplications('27820000019');
  assert.equal(result.success, true);
  assert.ok(query.includes("v.source_name NOT LIKE 'Lever public job board — %'"));
  assert.ok(query.includes("v.source_name NOT LIKE 'Greenhouse public job board — %'"));
  assert.ok(query.includes('OR v.updated_at > ?'));
  assert.equal(args.length, 4);
});

test('a stale public Greenhouse listing is rejected at application approval', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        statements.push({ sql, args });
        return {
          first: async () => sql.includes('v.source_name, v.updated_at')
            ? {
                application_id: 'app_stale_greenhouse',
                status: 'AWAITING_APPROVAL',
                application_ref: 'MR-STALE-GREENHOUSE',
                candidate_id: 'candidate_stale_greenhouse',
                vacancy_status: 'ACTIVE',
                source_verified: 1,
                expires_at: null,
                source_name: 'Greenhouse public job board — example',
                updated_at: Date.now() - 72 * 60 * 60 * 1000,
                title: 'Administrator',
                company_name: 'Example',
                application_url: 'https://boards.greenhouse.io/example/jobs/123'
              }
            : null,
          run: async () => ({ meta: { changes: 1 } })
        };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.approveApplication('27820000020', 'MR-STALE-GREENHOUSE');
  assert.equal(result.success, false);
  assert.equal(result.status, 'VACANCY_STALE');
  assert.ok(statements.some(item => item.sql.includes("status='EXPIRED'")));
});


test('candidate disclosure history returns only recorded disclosure manifests for their own number', async () => {
  const calls = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          calls.push({ sql, args });
          return {
            first: async () => ({ candidate_id: 'candidate_owner' }),
            all: async () => ({ results: [{
              application_ref: 'MR-APP-123', status: 'SUBMITTED', submitted_at: 1234,
              provider_reference: 'lever-123', title: 'Warehouse Manager',
              company_name: 'Example Logistics',
              event_detail: JSON.stringify({ provider: 'LEVER', destination: 'https://jobs.example.com',
                fields: { personalInformation: ['fullName', 'email'], screeningQuestions: ['Are you authorised?'], profileLinks: [] },
                documents: ['CV'] }),
              evidence_reference: 'lever-123', occurred_at: 1234
            }, {
              application_ref: 'MR-APP-EXTERNAL', status: 'CANDIDATE_REPORTED_SUBMITTED',
              submitted_at: 2345, provider_reference: null, title: 'Retail Assistant',
              company_name: 'Another Employer', event_detail: null,
              evidence_reference: null, occurred_at: null
            }] })
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.getApplicationDisclosure('27820000015');
  assert.equal(result.success, true);
  assert.equal(result.disclosures.length, 2);
  assert.equal(result.disclosures[0].manifest.provider, 'LEVER');
  assert.equal(result.disclosures[1].manifest, null);
  assert.equal(result.disclosures[1].status, 'CANDIDATE_REPORTED_SUBMITTED');
  assert.deepEqual(result.disclosures[0].manifest.fields.personalInformation, ['fullName', 'email']);
  assert.ok(calls.some(call => call.sql.includes('e.event_type = \'CANDIDATE_DATA_SHARED\'') &&
    call.args[0] === 'candidate_owner' && call.args[1] === '' && call.args[2] === ''));
});


test('application disclosure lookup stops when the WhatsApp number has no candidate identity', async () => {
  let prepared = 0;
  const db = {
    prepare() {
      prepared += 1;
      return { bind: () => ({ first: async () => null }) };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.getApplicationDisclosure('27829999999');
  assert.equal(result.success, false);
  assert.equal(result.status, 'CANDIDATE_NOT_FOUND');
  assert.deepEqual(result.disclosures, []);
  assert.equal(prepared, 1, 'must not query application records for an unknown sender');
});


test('candidate journey flags a submission stuck beyond fifteen minutes without retrying it', async () => {
  const staleAt = Date.now() - 16 * 60 * 1000;
  const recentAt = Date.now() - 2 * 60 * 1000;
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            first: async () => ({ candidate_id: 'candidate_owner' }),
            all: async () => ({
              results: sql.includes('employment_applications')
                ? [
                    { application_id: 'a1', application_ref: 'MR-OLD', status: 'SUBMITTING', updated_at: staleAt },
                    { application_id: 'a2', application_ref: 'MR-NEW', status: 'SUBMITTING', updated_at: recentAt }
                  ]
                : []
            })
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.getCandidateJourney('27820000015');
  assert.equal(result.success, true);
  assert.equal(result.applications[0].submissionDelayed, true);
  assert.equal(result.applications[1].submissionDelayed, false);
});


test('declining an application cannot overwrite a concurrent candidate approval', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          statements.push({ sql, args });
          return {
            first: async () => ({ application_id: 'app_race', status: 'AWAITING_APPROVAL' }),
            run: async () => ({ meta: { changes: 0 } })
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.declineApplication('27820000015', 'MR-RACE');
  assert.deepEqual(result, { success: false, status: 'APPLICATION_STATE_CHANGED' });
  const update = statements.find(entry => entry.sql.includes("SET status='DECLINED'"));
  assert.ok(update.sql.includes("status='AWAITING_APPROVAL' AND approval_status='PENDING'"));
  assert.equal(statements.some(entry => entry.sql.includes('INSERT INTO employment_application_events')), false);
});


test('candidate can reapply to a declined vacancy with a new reference and no reused approval', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        statements.push({sql,args});
        return {
          first: async () => sql.includes('SELECT a.candidate_id')
            ? {
                candidate_id: 'candidate_27820000015', vacancy_id: 'vacancy-1',
                application_mandate: 1, vacancy_status: 'ACTIVE', source_verified: 1,
                expires_at: null, source_name: 'Verified source', updated_at: Date.now(),
                title: 'Electrician', company_name: 'Example Employer'
              } : null,
          run: async () => ({meta:{changes:1}})
        };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.reapplyToVacancy('27820000015', 'MR-OLD-REF');
  assert.equal(result.success, true);
  assert.equal(result.status, 'REAPPLICATION_CREATED');
  assert.notEqual(result.applicationRef, 'MR-OLD-REF');
  const insert = statements.find(item => item.sql.includes('INSERT INTO employment_applications'));
  assert.ok(insert.sql.includes("'AWAITING_APPROVAL', 'PENDING'"));
  assert.ok(insert.sql.includes('NOT EXISTS'));
  assert.ok(insert.sql.includes('application_mandate=1 AND c.consent_revoked_at IS NULL'));
  assert.equal(insert.args[2], 'vacancy-1');
});

test('reapplication refuses to create a duplicate while another attempt is active', async () => {
  const db = {
    prepare(sql) {
      return { bind() { return {
        first: async () => ({
          candidate_id: 'candidate_27820000015', vacancy_id: 'vacancy-1',
          application_mandate: 1, vacancy_status: 'ACTIVE', source_verified: 1,
          expires_at: null, source_name: 'Verified source', updated_at: Date.now(),
          title: 'Electrician', company_name: 'Example Employer'
        }),
        run: async () => ({meta:{changes:0}})
      };}};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.reapplyToVacancy('27820000015', 'MR-OLD-REF');
  assert.deepEqual(result, {success:false,status:'APPLICATION_ALREADY_IN_PROGRESS'});
});


test('dispatcher stops an approved application if mandate is revoked after claim but before provider handoff', async () => {
  let status = 'QUEUED';
  let adapterCalls = 0;
  const events = [];
  const db = {
    prepare(sql) {
      return {
        all: async () => sql.includes("a.status = 'QUEUED'") && status === 'QUEUED'
          ? { results: [{
              application_id: 'app_revoke_handoff', application_ref: 'MR-TEST',
              candidate_id: 'candidate_test', vacancy_id: 'vac_revoke_handoff',
              approved_snapshot_json: snapshotJsonFor('vac_revoke_handoff'),
              approved_snapshot_hash: snapshotHashFor('vac_revoke_handoff'),
              full_name: 'Candidate', phone_number: '27820000020',
              profile_json: '{}', title: 'Test role', company_name: 'Test employer'
            }] }
          : { results: [] },
        bind(...args) {
          return {
            all: async () => sql.includes("a.status = 'QUEUED'") && status === 'QUEUED'
              ? { results: [{
                  application_id: 'app_revoke_handoff', application_ref: 'MR-TEST',
                  candidate_id: 'candidate_test', vacancy_id: 'vac_revoke_handoff',
                  approved_snapshot_json: snapshotJsonFor('vac_revoke_handoff'),
                  approved_snapshot_hash: snapshotHashFor('vac_revoke_handoff'),
                  full_name: 'Candidate', phone_number: '27820000020',
                  profile_json: '{}', title: 'Test role', company_name: 'Test employer'
                }] }
              : { results: [] },
            first: async () => sql.includes('SELECT application_id FROM employment_applications') ? { application_id: 'app_revoke_handoff' } : null,
            run: async () => {
              if (sql.includes("SET status='SUBMITTING'")) {
                if (status !== 'QUEUED') return { meta: { changes: 0 } };
                status = 'SUBMITTING';
              }
              if (sql.includes("SET status='CANCELLED', approval_status='REVOKED'")) {
                status = 'CANCELLED';
              }
              if (sql.includes('employment_application_events')) events.push(args);
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db, {
    application: { submitApplication: async () => { adapterCalls++; return { success: true, submitted: true }; } }
  });
  const result = await engine.dispatchQueuedWork({ limit: 1 });
  assert.equal(adapterCalls, 0);
  assert.equal(status, 'CANCELLED');
  assert.equal(result.applicationsCancelledAfterClaim, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0][2], 'MANDATE_REVOKED_BEFORE_PROVIDER_HANDOFF');
  assert.match(events[0][3], /No application request was sent/);
});


test('active employer question accepts only a validated answer with no separate task', () => {
  assert.equal(classifyActiveJourneyMessage({
    tasks: [],
    active_journey_response: { is_answer: true, is_help_request: false }
  }), 'ANSWER');
  assert.equal(classifyActiveJourneyMessage({
    tasks: [],
    active_journey_response: { is_answer: false, is_help_request: true }
  }), 'HELP');
  assert.equal(classifyActiveJourneyMessage({
    tasks: [{ intent: 'JOB_SEEKING', confidence: 0.97 }],
    active_journey_response: { is_answer: false, is_help_request: false }
  }), 'INTERRUPT');
  assert.equal(classifyActiveJourneyMessage({
    tasks: [{ intent: 'OTHER', confidence: 0.91 }],
    active_journey_response: { is_answer: false, is_help_request: false }
  }), 'CLARIFY');
  assert.equal(classifyActiveJourneyMessage(null), 'UNCLASSIFIED');
});

test('an answer mixed with a separate task cannot advance an employer question', () => {
  assert.equal(classifyActiveJourneyMessage({
    tasks: [{ intent: 'JOB_SEEKING', confidence: 0.88 }],
    active_journey_response: { is_answer: true, is_help_request: false }
  }), 'INTERRUPT');
});


test('pending application-pack screening question is exposed to the intent front door', () => {
  const context = getPendingApplicationPackQuestionContext({
    awaitingQuestionIndex: 2,
    pack: { screeningAnswers: [
      { question: 'Why this role?' },
      { question: 'Describe your engineering experience.' }
    ] }
  }, 'abc123');
  assert.deepEqual(context, {
    applicationRef: 'ABC123',
    mode: 'screening',
    currentQuestion: 'Describe your engineering experience.',
    step: 1
  });
});

test('pending application-pack correction exposes the exact question being corrected', () => {
  const context = getPendingApplicationPackQuestionContext({
    awaitingCorrectionIndex: 1,
    awaitingQuestionIndex: 2,
    pack: { screeningAnswers: [{ question: 'Why this role?' }, { question: 'Describe your experience.' }] }
  }, 'ref-2');
  assert.equal(context.mode, 'correction');
  assert.equal(context.currentQuestion, 'Why this role?');
  assert.equal(context.step, 0);
});

test('job-search failure fallback does not swallow a separately classified task', () => {
  assert.equal(shouldUseJobSearchFailureFallback(true, null, [
    { intent: 'JOB_SEEKING', confidence: 0.96 }
  ]), false);
  assert.equal(shouldUseJobSearchFailureFallback(true, null, [
    { intent: 'OTHER', confidence: 0.92 }
  ]), true);
  assert.equal(shouldUseJobSearchFailureFallback(true, 'Already handled', []), false);
});


test('active CV review queue exposes its exact current clarification to the intent gate', () => {
  assert.deepEqual(getActiveCvReviewQueueContext({
    status: 'ACTIVE', items: ['GROSS_MARGIN_SCOPE_CLARIFICATION', 'HR_SCOPE_CLARIFICATION'], index: 1
  }, 'How many people reported directly to you?'), {
    type: 'employment-cv-review-clarification',
    currentQuestion: 'How many people reported directly to you?',
    step: 1,
    awaitingEdit: false
  });
  assert.equal(getActiveCvReviewQueueContext({ status: 'COMPLETE', items: ['A'], index: 0 }, 'Question'), null);
  assert.equal(getActiveCvReviewQueueContext({ status: 'ACTIVE', items: ['A'], index: 2 }, 'Question'), null);
});

test('CV review edit mode is represented as an active answer step', () => {
  const context = getActiveCvReviewQueueContext({
    status: 'ACTIVE', items: ['GROSS_MARGIN_SCOPE_CLARIFICATION'], index: 0, awaitingEdit: true
  }, 'Type the exact correction');
  assert.equal(context.awaitingEdit, true);
  assert.equal(context.currentQuestion, 'Type the exact correction');
});


test('commerce checkout approval is exposed as an active WhatsApp session journey', () => {
  assert.deepEqual(getSessionStateJourneyContext({
    step: 'STATE_AWAITING_APPROVAL',
    cart: [{ id: 'item_1' }],
    transactionId: 'food-tx-1'
  }), {
    type: 'whatsapp-session-step',
    step: 'STATE_AWAITING_APPROVAL',
    currentQuestion: 'A specific checkout preview is waiting for explicit approval. A new natural-language task is not approval.',
    hasCart: true,
    hasPendingOrder: false
  });
  assert.equal(getSessionStateJourneyContext({ step: 'STATE_IDLE', cart: [] }), null);
});

test('business-agent setup and pending message composition are exposed as active journeys', () => {
  assert.deepEqual(getSessionStateJourneyContext({ businessStep: 'AWAITING_BIZ_SERVICES' }), {
    type: 'business-agent-setup',
    step: 'AWAITING_BIZ_SERVICES',
    currentQuestion: 'What main products or services does the business offer?'
  });
  assert.deepEqual(getSessionStateJourneyContext({ pendingCompositeText: 'saved draft' }), {
    type: 'pending-message-composition',
    step: 'awaiting-continuation',
    currentQuestion: 'A saved message composition is awaiting its next step.'
  });
});


test('delivery address step supplies the exact expected answer to intent discovery', () => {
  const context = getSessionStateJourneyContext({ step: 'AWAITING_NEW_ADDRESS' });
  assert.equal(context.currentQuestion, 'Please provide the full delivery address, including street or building, suburb and city.');
});

test('idle session defaults and empty checkpoint fields are not active journeys', () => {
  const fields = ['step', 'cart', 'activeAddress', 'deliveryQuote', 'pricing', 'transactionId'];
  assert.equal(hasActiveSessionJourney({
    step: 'STATE_IDLE', cart: [], activeAddress: null, deliveryQuote: null,
    pricing: null, transactionId: null
  }, fields), false);
  assert.equal(hasActiveSessionJourney({
    step: 'STATE_AWAITING_APPROVAL', cart: [{ id: 'item' }], transactionId: 'tx-1'
  }, fields), true);
});
