import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareCandidateCv,
  searchCandidateVacancies,
  prepareCandidateApplication,
  EMPLOYMENT_PHASE_1_CAPABILITIES
} from '../src/core/adapters/employmentAdapter.js';
import { createWhatsAppCandidateProfileResolver } from '../src/core/adapters/whatsappCandidateIdentity.js';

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


test('WhatsApp identity resolver uses an active opaque identity-to-candidate link, not phone-as-ID', async () => {
  let sql = '';
  let bound = [];
  const db = {
    prepare(value) {
      sql = value;
      return {
        bind(...values) {
          bound = values;
          return { async first() { return { identity_id: 'identity_opaque_1' }; }, async all() { return { results: [{
            identity_id: 'identity_opaque_1',
            candidate_id: 'candidate_legacy_1',
            full_name: 'Thabo Example',
            phone_number: '27123456789',
            target_role: 'Store Manager',
            location: 'Sandton',
            profile_json: JSON.stringify({ skills: ['stock control'] })
          }] }; } };
        }
      };
    }
  };
  const resolve = createWhatsAppCandidateProfileResolver({ db });
  const resolved = await resolve('27123456789@c.us');
  assert.equal(bound[0], '27123456789');
  assert.match(sql, /employment_candidate_identities/);
  assert.match(sql, /i\.legacy_candidate_id/);
  assert.match(sql, /i\.status = 'ACTIVE'/);
  assert.equal(resolved.identityId, 'identity_opaque_1');
  assert.equal(resolved.candidateId, 'candidate_legacy_1');
  assert.equal(resolved.phone, '+27123456789');
  assert.equal(resolved.targetRole, 'Store Manager');
  assert.equal(await resolve('unknown-actor'), null);
});

test('WhatsApp identity resolver fails closed on duplicate identity mappings and malformed profile data', async () => {
  const rows = [{
    identity_id: 'identity_1', candidate_id: 'candidate_1', full_name: 'A',
    phone_number: '27123456789', target_role: 'Driver', location: 'Joburg',
    profile_json: '{}'
  }];
  const makeDb = (results) => ({ prepare() { return { bind() { return {
    async first() { return { identity_id: 'identity_existing' }; },
    async run() { return { meta: { changes: 0 } }; },
    async all() { return { results }; }
  }; } }; } });
  const resolveAmbiguous = createWhatsAppCandidateProfileResolver({ db: makeDb([rows[0], rows[0]]) });
  await assert.rejects(() => resolveAmbiguous('27123456789'), /AMBIGUOUS/);
  const malformed = createWhatsAppCandidateProfileResolver({
    db: makeDb([{ ...rows[0], profile_json: '[]' }])
  });
  await assert.rejects(() => malformed('27123456789'), /PROFILE_DATA_INVALID/);
});

test('runtime employment adapter can resolve a legacy candidate through its opaque identity link', async () => {
  const db = {
    prepare(sql) {
      if (sql.includes('employment_candidate_identities')) {
        return { bind() { return { async first() { return { identity_id: 'identity_opaque_2' }; }, async all() { return { results: [{
          identity_id: 'identity_opaque_2',
          candidate_id: 'candidate_legacy_2',
          full_name: profile.fullName,
          phone_number: '27123456789',
          target_role: profile.targetRole,
          location: profile.location,
          profile_json: JSON.stringify(profile)
        }] }; } }; } };
      }
      throw new Error('Unexpected vacancy query');
    }
  };
  const adapter = (await import('../src/core/adapters/employmentAdapter.js')).createEmploymentCapabilityAdapter({ db });
  const result = await adapter.prepare({
    actorId: '27123456789@c.us', intent: 'CV_REQUEST', action: 'PREPARE_CV'
  });
  assert.equal(result.ok, true);
  assert.match(result.cv.text, /Thabo Example/);
});


test('WhatsApp onboarding provisions an opaque identity link for a new persisted candidate', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      statements.push(sql);
      return {
        bind() {
          return {
            async first() { return null; },
            async run() { return { meta: { changes: 1 } }; },
            async all() { return { results: [{
              identity_id: 'identity_generated_opaque',
              candidate_id: 'candidate_new_1',
              full_name: 'New Candidate',
              phone_number: '27820000000',
              target_role: 'Driver',
              location: 'Pretoria',
              profile_json: JSON.stringify({ skills: ['driving'] })
            }] }; }
          };
        }
      };
    }
  };
  const resolve = createWhatsAppCandidateProfileResolver({ db });
  const result = await resolve('27820000000@c.us');
  assert.equal(result.identityId, 'identity_generated_opaque');
  assert.equal(result.candidateId, 'candidate_new_1');
  assert.match(statements[1], /INSERT OR IGNORE INTO employment_candidate_identities/);
  assert.match(statements[1], /SELECT 'identity_' \|\| lower\(hex\(randomblob\(16\)\)\)/);
  assert.doesNotMatch(statements[1], /SELECT \?\s*,\s*candidate_id/);
});
