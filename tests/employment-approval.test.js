import test from 'node:test';
import assert from 'node:assert/strict';
import { JobSeekerOnboardingEngine } from '../src/employment/jobOnboarding.js';
import { EmploymentJourneyEngine } from '../src/employment/journeyEngine.js';
import { hashApprovalPayload } from '../src/lib/approvalLedger.js';

async function approvalPreviewFor(row) {
  const value = {
    candidate: {
      fullName: row.full_name,
      phone: row.phone_number,
      profile: JSON.parse(row.profile_json || '{}')
    },
    vacancy: {
      vacancy_id: row.vacancy_id,
      employer_id: row.employer_id,
      title: row.title,
      company_name: row.company_name,
      location: row.location,
      description: row.description,
      salary_min_cents: row.salary_min_cents,
      salary_max_cents: row.salary_max_cents,
      application_url: row.application_url,
      application_method: row.application_method,
      source_name: row.source_name,
      source_reference: row.source_reference,
      source_verified: row.source_verified,
      posted_at: row.posted_at,
      expires_at: row.expires_at,
      status: row.vacancy_status || row.status,
      raw_json: row.raw_json || '{}'
    }
  };
  return { approval_preview_json: JSON.stringify(value), approval_preview_hash: await hashApprovalPayload(value) };
}
async function approvedSnapshot(fullName, phone, profile = {}, title = 'Cashier', companyName = 'Example') {
  const value = {
    candidate: { fullName, phone, profile },
    vacancy: {
      vacancy_id: 'vacancy_test', employer_id: null, title, company_name: companyName,
      location: 'Soweto', description: null, salary_min_cents: null, salary_max_cents: null,
      application_url: null, application_method: null, source_name: 'TEST',
      source_reference: null, source_verified: 1, posted_at: null, expires_at: null,
      status: 'ACTIVE', raw_json: '{}'
    }
  };
  return { approved_submission_json: JSON.stringify(value), approved_submission_hash: await hashApprovalPayload(value) };
}

test('revoking job-application permission disables mandate and cancels queued work', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          statements.push({ sql, args });
          return {
            first: async () => ({ candidate_id: 'candidate_revoke' }),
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
  assert.ok(statements.some(({sql}) => sql.includes("status IN ('AWAITING_APPROVAL', 'QUEUED', 'AWAITING_CANDIDATE_ANSWERS')") && sql.includes("approval_status='REVOKED'")));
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
            first: async () => sql.includes('SELECT a.application_id, a.status, v.title')
              ? { application_id: 'app_2', status: 'QUEUED', title: 'Cashier', company_name: 'Example Retail' }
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


test('application approval atomically rechecks vacancy freshness and exact action reservation', async () => {
  const approvalRow = {
    application_id: 'app_approval_race', status: 'AWAITING_APPROVAL',
    application_ref: 'MR-RACE', candidate_id: 'candidate_race',
    full_name: 'Candidate', phone_number: '27820000011', profile_json: '{}',
    vacancy_id: 'vacancy_race', employer_id: null, vacancy_status: 'ACTIVE',
    source_verified: 1, expires_at: null, approval_expires_at: Date.now() + 86400000,
    title: 'Driver', company_name: 'Example', application_url: 'https://example.com/apply',
    source_name: 'TEST', raw_json: '{}'
  };
  const preview = await approvalPreviewFor(approvalRow);
  const statements = [];
  let approvalUpdateSql = '';
  let approvalUpdateArgs = [];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        const statement = {
          sql, args,
          first: async () => ({ ...approvalRow, ...preview }),
          run: async () => ({ meta: { changes: 1 } })
        };
        statements.push(statement);
        return statement;
      }};
    },
    async batch(batchStatements) {
      statements.push(...batchStatements);
      if (batchStatements.length === 3) return [{ meta: { changes: 0 } }, { meta: { changes: 0 } }, { meta: { changes: 1 } }];
      if (batchStatements.length === 2) return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
      assert.equal(batchStatements.length, 6);
      approvalUpdateSql = batchStatements[0].sql;
      approvalUpdateArgs = batchStatements[0].args;
      return [
        { meta: { changes: 0 } }, { meta: { changes: 0 } },
        { meta: { changes: 0 } }, { meta: { changes: 1 } },
        { meta: { changes: 1 } }, { meta: { changes: 0 } }
      ];
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.approveApplication('+27820000011', 'MR-RACE');
  assert.ok(approvalUpdateSql.includes('employment_vacancies'));
  assert.ok(approvalUpdateSql.includes('employment_candidates'));
  assert.ok(approvalUpdateSql.includes('c.application_mandate=1'));
  assert.ok(approvalUpdateSql.includes("v.status='ACTIVE'"));
  assert.ok(approvalUpdateSql.includes('v.source_verified=1'));
  assert.ok(approvalUpdateSql.includes('v.expires_at IS NULL OR v.expires_at > ?'));
  assert.ok(approvalUpdateSql.includes('approval_expires_at > ?'));
  assert.ok(approvalUpdateSql.includes('mrai_action_approval_locks'));
  assert.ok(approvalUpdateSql.includes("l.action=?"));
  assert.equal(approvalUpdateArgs.length, 33);
  assert.equal(approvalUpdateArgs[29], 'SUBMIT_JOB_APPLICATION');
  assert.ok(approvalUpdateSql.includes('approval_preview_hash=?'));
  assert.ok(approvalUpdateSql.includes('approved_submission_json=?'));
  assert.ok(approvalUpdateSql.includes('approved_submission_hash=?'));
  assert.ok(approvalUpdateSql.includes('c.profile_json=?'));
  assert.ok(approvalUpdateSql.includes('v.raw_json'));
  assert.ok(approvalUpdateSql.includes('v.employer_id'));
  assert.ok(approvalUpdateSql.includes('v.salary_min_cents'));
  assert.ok(approvalUpdateSql.includes('v.salary_max_cents'));
  assert.ok(approvalUpdateSql.includes('v.source_name'));
  assert.ok(batchStatementsSafe(statements, 'DELETE FROM mrai_action_approval_locks'));
  assert.ok(approvalUpdateSql.includes('v.title=?'));
  assert.ok(approvalUpdateSql.includes('v.company_name=?'));
  assert.ok(approvalUpdateSql.includes('v.application_url'));
  assert.equal(result.success, false);
  assert.equal(result.status, 'NOT_AWAITING_APPROVAL');
});

test('pending job matches save the exact preview that is shown for approval', async () => {
  const row = {
    application_id: 'app_preview', application_ref: 'MR-PREVIEW', status: 'AWAITING_APPROVAL',
    approval_expires_at: Date.now() + 86400000, candidate_id: 'candidate_preview',
    full_name: 'Preview Candidate', phone_number: '27820000021',
    profile_json: JSON.stringify({ email: 'preview@example.com', resumeFileName: 'CV.pdf' }),
    vacancy_id: 'vacancy_preview', employer_id: null, vacancy_status: 'ACTIVE',
    source_verified: 1, expires_at: null, title: 'Administrator', company_name: 'Example Ltd',
    location: 'Soweto', source_name: 'TEST', raw_json: '{}'
  };
  let updateSql = '';
  const db = {
    prepare(sql) {
      return { bind() {
        return {
          all: async () => ({ results: [row] }),
          run: async () => { updateSql = sql; return { meta: { changes: 1 } }; }
        };
      }};
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.getPendingApplications('27820000021');
  assert.equal(result.applications.length, 1);
  assert.equal(result.applications[0].full_name, 'Preview Candidate');
  assert.equal(JSON.parse(result.applications[0].profile_json).email, 'preview@example.com');
  assert.ok(updateSql.includes('approval_preview_json=?'));
  assert.ok(updateSql.includes('approval_preview_hash=?'));
  assert.ok(updateSql.includes('c.profile_json=?'));
  assert.ok(updateSql.includes('v.raw_json'));
});

test('approval is refused if candidate data changes after the preview was shown', async () => {
  const original = {
    application_id: 'app_preview_stale', status: 'AWAITING_APPROVAL',
    application_ref: 'MR-PREVIEW-STALE', approval_expires_at: Date.now() + 86400000,
    candidate_id: 'candidate_preview_stale', full_name: 'Candidate',
    phone_number: '27820000022', profile_json: '{}',
    vacancy_id: 'vacancy_preview_stale', employer_id: null, vacancy_status: 'ACTIVE',
    source_verified: 1, expires_at: null, title: 'Cashier', company_name: 'Example',
    source_name: 'TEST', raw_json: '{}'
  };
  const preview = await approvalPreviewFor(original);
  const changed = { ...original, profile_json: JSON.stringify({ email: 'changed@example.com' }), ...preview };
  let approvalReservations = 0;
  const db = {
    prepare(sql) {
      return { bind() {
        return { first: async () => changed, run: async () => ({ meta: { changes: 1 } }) };
      }};
    },
    async batch() { approvalReservations++; return []; }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.approveApplication('27820000022', 'MR-PREVIEW-STALE');
  assert.equal(result.status, 'APPROVAL_PREVIEW_STALE');
  assert.equal(approvalReservations, 0);
});

test('application approval is atomic and cannot be approved twice', async () => {
  const approvalRow = {
    application_id: 'app_once', status: 'AWAITING_APPROVAL',
    application_ref: 'MR-ONCE-12345', candidate_id: 'candidate_27820000004',
    full_name: 'Candidate', phone_number: '27820000004', profile_json: '{}',
    vacancy_id: 'vacancy_once', employer_id: null, vacancy_status: 'ACTIVE',
    source_verified: 1, expires_at: Date.now() + 86400000,
    approval_expires_at: Date.now() + 86400000,
    title: 'Store Assistant', company_name: 'Example Stores',
    application_url: 'https://example.com/apply', source_name: 'TEST', raw_json: '{}'
  };
  const preview = await approvalPreviewFor(approvalRow);
  let updateCount = 0;
  let eventCount = 0;
  const statements = [];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        const statement = {
          sql, args,
          first: async () => ({ ...approvalRow, ...preview }),
          run: async () => {
            if (sql.includes('INSERT INTO employment_application_events')) eventCount++;
            return { meta: { changes: 1 } };
          }
        };
        statements.push(statement);
        return statement;
      }};
    },
    async batch(batchStatements) {
      statements.push(...batchStatements);
      if (batchStatements.length === 3) return [{ meta: { changes: 0 } }, { meta: { changes: 0 } }, { meta: { changes: 1 } }];
      if (batchStatements.length === 2) return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
      assert.equal(batchStatements.length, 6);
      const update = batchStatements[0];
      assert.match(update.sql, /l.action=\\?/);
      updateCount++;
      const approved = updateCount === 1;
      const auditInserted = approved && batchStatements[5].sql.includes('INSERT INTO employment_application_events');
      if (auditInserted) eventCount++;
      return [
        { meta: { changes: approved ? 1 : 0 } },
        { meta: { changes: approved ? 1 : 0 } },
        { meta: { changes: approved ? 1 : 0 } },
        { meta: { changes: approved ? 0 : 1 } },
        { meta: { changes: approved ? 0 : 1 } },
        { meta: { changes: auditInserted ? 1 : 0 } }
      ];
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const first = await engine.approveApplication('27820000004', 'MR-ONCE-12345');
  const second = await engine.approveApplication('27820000004', 'MR-ONCE-12345');
  assert.equal(first.status, 'APPROVED');
  assert.equal(second.status, 'NOT_AWAITING_APPROVAL');
  assert.equal(updateCount, 2);
  assert.equal(eventCount, 1);
  assert.ok(statements.some(entry => entry.sql.includes('INSERT INTO mrai_action_approval_locks')));
  assert.ok(statements.some(entry => entry.sql.includes('INSERT INTO mrai_action_approval_tombstones')));
  assert.ok(statements.some(entry => entry.sql.includes("'CONSUMED'")));
  assert.ok(statements.some(entry => entry.sql.includes("'RELEASED'")));
  const approvalDeletes = statements.filter(entry => entry.sql.includes('DELETE FROM mrai_action_approval_locks'));
  assert.ok(approvalDeletes.length >= 2);
  assert.ok(approvalDeletes.every(entry => entry.sql.includes('mrai_action_approval_tombstones')),
    'both consumed and released approval locks must be guarded by matching tombstones');
  assert.ok(!statements.some((entry) => /UPDATE employment_applications SET status = \\?, last_checked_at/.test(entry.sql)),
    'audit event recording must not overwrite the QUEUED dispatch state');
});

function batchStatementsSafe(statements, prefix) {
  return statements.some(entry => entry.sql.includes(prefix));
}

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
  assert.ok(result.vacancies[0].keywordOverlapScore > 0);
  assert.equal(result.vacancies[0].keywordMatchEvidence.relevantSkillTerms > 0, true);
  assert.match(result.vacancies[0].matchDisclaimer, /not a recommendation|job-suitability assessment/i);
});


test('application dispatcher atomically claims a row so concurrent dispatchers cannot double-submit', async () => {
  let status = 'QUEUED';
  let adapterCalls = 0;
  let receivedCandidate = null;
  let receivedVacancy = null;
  const snapshot = await approvedSnapshot('Candidate', '27820000006', { email: 'approved@example.com' });
  const db = {
    prepare(sql) {
      return {
        all: async () => ({ results: [] }),
        bind(...args) {
          return {
            all: async () => {
              if (sql.includes('FROM employment_applications a') && sql.includes("a.status = 'QUEUED'")) {
                return { results: status === 'QUEUED' ? [{
                  application_id: 'app_race', candidate_id: 'candidate_1',
                  full_name: 'Candidate', phone_number: '27820000006',
                  profile_json: '{"email":"changed-after-approval@example.com"}',
                  vacancy_id: 'vacancy_test', employer_id: null, status: 'ACTIVE', source_verified: 1,
                  title: 'Cashier', company_name: 'Example', location: 'Soweto', description: null,
                  salary_min_cents: null, salary_max_cents: null, application_url: null,
                  application_method: null, source_name: 'TEST', source_reference: null,
                  posted_at: null, expires_at: null, raw_json: '{}',
                  ...snapshot, application_mandate: 1
                }] : [] };
              }
              return { results: [] };
            },
            first: async () => sql.includes('SELECT application_id FROM employment_applications')
              ? { application_id: 'app_race' } : null,
            run: async () => {
              if (sql.includes("SET status='SUBMITTING'")) {
                if (status !== 'QUEUED') return { meta: { changes: 0 } };
                status = 'SUBMITTING';
                return { meta: { changes: 1 } };
              }
              if (sql.includes("SET status='SUBMITTED'")) status = 'SUBMITTED';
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
      submitApplication: async ({ candidate, vacancy }) => {
        adapterCalls++;
        receivedCandidate = candidate;
        receivedVacancy = vacancy;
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
  assert.equal(receivedCandidate.profile.email, 'approved@example.com');
  assert.equal(receivedVacancy.title, 'Cashier');
  assert.equal(status, 'SUBMITTED');
  assert.equal(reflections.length, 1);
  assert.equal(reflections[0].actorId, '27820000006');
  assert.equal(reflections[0].outcome, 'VERIFIED_COMPLETION');
  assert.equal(reflections[0].providerReference, 'provider-123');
  assert.equal(reflections[0].verified, true);
});

test('an unexpected adapter exception is marked uncertain and is never left queued for retry', async () => {
  let status = 'QUEUED';
  const snapshot = await approvedSnapshot('Candidate', '27820000007', {}, 'Driver');
  const db = {
    prepare(sql) {
      return {
        all: async () => ({ results: [] }),
        bind() {
          return {
            all: async () => {
              if (sql.includes('FROM employment_applications a') && sql.includes("a.status = 'QUEUED'")) {
                return { results: status === 'QUEUED' ? [{
                  application_id: 'app_unknown', candidate_id: 'candidate_2',
                  full_name: 'Candidate', phone_number: '27820000007',
                  profile_json: '{}', vacancy_id: 'vacancy_test', employer_id: null, status: 'ACTIVE', source_verified: 1,
                  title: 'Driver', company_name: 'Example', location: 'Soweto', description: null,
                  salary_min_cents: null, salary_max_cents: null, application_url: null,
                  application_method: null, source_name: 'TEST', source_reference: null,
                  posted_at: null, expires_at: null, raw_json: '{}', ...snapshot
                }] : [] };
              }
              return { results: [] };
            },
            first: async () => sql.includes('SELECT application_id FROM employment_applications')
              ? { application_id: 'app_unknown' } : null,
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
  const snapshot = await approvedSnapshot('Candidate', '27820000010', {}, 'Administrator', 'Example Ltd');
  let adapterCalls = 0;
  let candidateNoticeSql = '';
  const db = {
    prepare(sql) {
      return {
        all: async () => ({ results: [] }),
        bind() {
        return {
          all: async () => sql.includes("a.status = 'QUEUED'") && status === 'QUEUED'
            ? { results: [{ application_id: 'app_answers', candidate_id: 'candidate_10', full_name: 'Candidate', phone_number: '27820000010', profile_json: '{}', vacancy_id: 'vacancy_test', employer_id: null, status: 'ACTIVE', source_verified: 1,
              title: 'Administrator', company_name: 'Example Ltd', location: 'Soweto', description: null,
              salary_min_cents: null, salary_max_cents: null, application_url: null,
              application_method: null, source_name: 'TEST', source_reference: null,
              posted_at: null, expires_at: null, raw_json: '{}', ...snapshot }] }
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
  let auditEvents = 0;
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => sql.includes('SELECT candidate_id, profile_json')
              ? { candidate_id: 'candidate_resume', profile_json: JSON.stringify(storedProfile) }
              : sql.includes('SELECT application_id FROM employment_applications')
                ? { application_id: 'app_answer_resume' } : null,
            run: async () => {
              if (sql.includes('UPDATE employment_candidates SET profile_json')) {
                storedProfile = JSON.parse(args[0]);
              }
              if (sql.includes("SET status='AWAITING_APPROVAL'") && sql.includes("status='AWAITING_CANDIDATE_ANSWERS'")) {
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
  assert.equal(second.status, 'AWAITING_FRESH_APPROVAL');
  assert.ok(applicationUpdateSql.includes('employment_candidates'));
  assert.ok(applicationUpdateSql.includes('employment_vacancies'));
  assert.ok(applicationUpdateSql.includes("c.application_mandate=1"));
  assert.ok(applicationUpdateSql.includes("v.status='ACTIVE'"));
  assert.ok(applicationUpdateSql.includes('v.source_verified=1'));
  assert.ok(applicationUpdateSql.includes("approval_status='PENDING'"));
  assert.ok(applicationUpdateSql.includes('approved_submission_json=NULL'));
  assert.equal(applicationUpdateArgs.length, 5);
  assert.equal(storedProfile.leverPendingApplications.app_answer_resume, undefined);
  assert.equal(auditEvents, 1);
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
    parkedJobOnboarding: false,
    pendingAccountErasure: { action: 'ERASE_PERSONAL_ACCOUNT', scopeVersion: 1, requestedAt: 1000, expiresAt: 601000 }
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
  assert.equal(restored.state.pendingAccountErasure.action, 'ERASE_PERSONAL_ACCOUNT');

  await freshEngine.saveUniversalJourneyState('27820000001', {
    heavyweightJourney: null,
    pendingOrchestration: null,
    activeOrchestrationTaskId: null,
    pendingAccountErasure: null
  });
  const cleared = await firstEngine.getUniversalJourneyState('27820000001');
  assert.equal(cleared.state.heavyweightJourney, null);
  assert.equal(cleared.state.pendingOrchestration, null);
  assert.equal(cleared.state.activeOrchestrationTaskId, null);
  assert.equal(cleared.state.pendingAccountErasure, null);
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
});

test('application dispatcher rechecks vacancy status and expires a vacancy that closes before claim', async () => {
  const snapshot = await approvedSnapshot('Candidate', '27820000011', {}, 'Cashier', 'Example');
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
              application_id: 'app_stale_race', candidate_id: 'candidate_stale',
              full_name: 'Candidate', phone_number: '27820000011', profile_json: '{}',
              vacancy_id: 'vacancy_test', employer_id: null, status: 'ACTIVE', source_verified: 1,
              title: 'Cashier', company_name: 'Example', location: 'Soweto', description: null,
              salary_min_cents: null, salary_max_cents: null, application_url: null,
              application_method: null, source_name: 'TEST', source_reference: null,
              posted_at: null, expires_at: null, raw_json: '{}', ...snapshot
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
  assert.equal(claimArgs.length, 17, 'the atomic claim must bind expiry and every approved vacancy field');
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


test('job application approval expires after 24 hours and cannot enter the submission queue', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          statements.push({ sql, args });
          return {
            first: async () => sql.includes('v.status AS vacancy_status')
              ? {
                  application_id: 'app_expired', status: 'AWAITING_APPROVAL',
                  application_ref: 'MR-EXPIRED', candidate_id: 'candidate_expired',
                  vacancy_status: 'ACTIVE', source_verified: 1,
                  expires_at: Date.now() + 86400000,
                  approval_expires_at: Date.now() - 1,
                  title: 'Cashier', company_name: 'Example Retail',
                  application_url: 'https://example.com/apply'
                }
              : sql.includes('SELECT application_id FROM employment_applications')
                ? { application_id: 'app_expired' } : null,
            run: async () => ({ meta: { changes: 1 } })
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.approveApplication('27820000022', 'MR-EXPIRED');
  assert.equal(result.success, false);
  assert.equal(result.status, 'APPROVAL_EXPIRED');
  assert.ok(statements.some(({sql}) =>
    sql.includes("status='EXPIRED'") && sql.includes('approval_expires_at <= ?')
  ));
  assert.ok(statements.some(({sql,args}) =>
    sql.includes('INSERT INTO employment_application_events') &&
    args.some(value => String(value).includes('Candidate approval window expired'))
  ));
});
