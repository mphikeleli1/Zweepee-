import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareCandidateCv,
  searchCandidateVacancies,
  prepareCandidateApplication,
  EMPLOYMENT_PHASE_1_CAPABILITIES
} from '../src/core/adapters/employmentAdapter.js';

const profile = {
  candidateId: 'candidate-1',
  fullName: 'Thabo Example',
  phone: '+27123456789',
  email: 'thabo@example.com',
  targetRole: 'Store Manager',
  location: 'Sandton',
  professionalSummary: 'Retail operations professional.',
  skills: ['stock control', 'team leadership'],
  experience: [{
    title: 'Store Manager',
    employer: 'Example Wholesaler',
    startDate: '2019',
    endDate: '2022',
    description: 'Managed daily store operations and stock reconciliation.'
  }],
  education: [{ qualification: 'Matric', institution: 'Example School', year: '2015' }],
  salaryExpectation: 'R25,000'
};

test('candidate CV draft reuses existing generator and requires candidate review', () => {
  const result = prepareCandidateCv({ profile });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'CV_DRAFT_PREPARED');
  assert.match(result.cv.text, /Thabo Example/);
  assert.doesNotMatch(result.cv.text, /R25,000/);
  assert.equal(result.candidateApprovalRequired, true);
  assert.equal(result.shared, false);
  assert.equal(result.submitted, false);
});

test('CV preparation refuses a profile without a candidate-declared name', () => {
  assert.deepEqual(prepareCandidateCv({ profile: { targetRole: 'Driver' } }), {
    ok: false, code: 'CANDIDATE_NAME_REQUIRED'
  });
});

test('vacancy search reads only active candidate-facing vacancies and ranks by evidence', async () => {
  let queryText = '';
  let bound;
  const db = {
    prepare(sql) {
      queryText = sql;
      return {
        bind(...values) {
          bound = values;
          return {
            async all() {
              return { results: [{
                vacancy_id: 'vac-1',
                title: 'Store Manager',
                company_name: 'Example Retail',
                location: 'Sandton',
                description: 'Manage stock control and retail operations.',
                application_url: 'https://example.com/apply',
                application_method: 'External application',
                source_name: 'Public vacancy feed',
                source_reference: 'https://example.com/job/1',
                source_verified: 1,
                posted_at: 100,
                expires_at: null
              }] };
            }
          };
        }
      };
    }
  };
  const result = await searchCandidateVacancies({ db, profile, role: 'Store Manager', location: 'Sandton' });
  assert.equal(result.ok, true);
  assert.equal(result.count, 1);
  assert.equal(result.matches[0].vacancy.vacancyId, 'vac-1');
  assert.ok(result.matches[0].fit.score > 0);
  assert.match(queryText, /status = 'ACTIVE'/);
  assert.deepEqual(bound.slice(1, 3), ['%Store Manager%', '%Store Manager%']);
  assert.equal(bound[3], '%Sandton%');
  assert.equal(bound[5], 10);
});

test('vacancy search rejects missing target role and never falls back to employer matching', async () => {
  const result = await searchCandidateVacancies({
    db: { prepare() { throw new Error('must not query'); } },
    profile: { fullName: 'Thabo Example' }
  });
  assert.deepEqual(result, { ok: false, code: 'TARGET_ROLE_REQUIRED' });
  assert.equal(EMPLOYMENT_PHASE_1_CAPABILITIES.includes('vacancy_matching'), true);
  assert.equal(EMPLOYMENT_PHASE_1_CAPABILITIES.includes('employer_candidate_unlock'), false);
});

test('application pack is prepared for candidate review and is never submitted or sent to employers', () => {
  const result = prepareCandidateApplication({
    profile,
    vacancy: {
      vacancyId: 'vac-1',
      title: 'Store Manager',
      companyName: 'Example Retail',
      location: 'Sandton',
      description: 'Manage store operations and stock control.',
      sourceName: 'Public vacancy feed',
      sourceReference: 'https://example.com/job/1',
      applicationUrl: 'https://example.com/apply',
      applicationQuestions: ['Do you have a valid driver licence?']
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'APPLICATION_PACK_PREPARED');
  assert.equal(result.candidateApprovalRequired, true);
  assert.equal(result.submitted, false);
  assert.equal(result.employerContacted, false);
  assert.equal(result.pack.submissionStatus, 'NOT_SUBMITTED');
  assert.equal(result.pack.screeningAnswers[0].answer, null);
});


test('runtime employment adapter binds the request to a trusted actor profile', async () => {
  const calls = [];
  const adapter = (await import('../src/core/adapters/employmentAdapter.js')).createEmploymentCapabilityAdapter({
    db: { prepare() { throw new Error('search is not expected'); } },
    async resolveCandidateProfile(actorId) {
      calls.push(actorId);
      return actorId === 'actor:1' ? profile : null;
    }
  });
  const result = await adapter.prepare({
    actorId: 'actor:1', intent: 'CV_REQUEST', action: 'PREPARE_CV'
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'CV_DRAFT_PREPARED');
  assert.deepEqual(calls, ['actor:1']);

  const missing = await adapter.prepare({
    actorId: 'actor:other', intent: 'CV_REQUEST', action: 'PREPARE_CV'
  });
  assert.deepEqual(missing, { ok: false, code: 'CANDIDATE_PROFILE_NOT_FOUND' });
});

test('runtime employment adapter refuses employer and direct submission actions', async () => {
  const adapter = (await import('../src/core/adapters/employmentAdapter.js')).createEmploymentCapabilityAdapter({
    async resolveCandidateProfile() { return profile; }
  });
  const result = await adapter.prepare({
    actorId: 'actor:1', intent: 'JOB_SEEKING', action: 'UNLOCK_CANDIDATE_FOR_EMPLOYER'
  });
  assert.deepEqual(result, { ok: false, code: 'EMPLOYMENT_ACTION_NOT_ALLOWED_IN_PHASE_1' });
  const submit = await adapter.prepare({
    actorId: 'actor:1', intent: 'JOB_SEEKING', action: 'SUBMIT_APPLICATION'
  });
  assert.deepEqual(submit, { ok: false, code: 'EMPLOYMENT_ACTION_NOT_ALLOWED_IN_PHASE_1' });
});
