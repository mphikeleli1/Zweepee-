import test from 'node:test';
import assert from 'node:assert/strict';
import { EmploymentJourneyEngine } from '../src/employment/journeyEngine.js';

function identityDb() {
  const rows = new Map([[
    'identity_candidate001',
    { identity_id: 'identity_candidate001', status: 'ACTIVE', full_name: 'Nomsa', profile_json: JSON.stringify({ targetRole: 'Teacher', locationAndTransport: 'Soweto', skills: ['lesson planning'] }) }
  ]]);
  const calls = [];
  return {
    rows, calls,
    prepare(sql) {
      return { bind(...values) {
        calls.push({ sql, values });
        return {
          first: async () => {
            const row = rows.get(values[0]);
            return row?.status === 'ACTIVE' ? { ...row } : null;
          },
          run: async () => {
            if (sql.includes('UPDATE employment_candidate_identities')) {
              const row = rows.get(values[3]);
              if (!row || row.status !== 'ACTIVE') return { meta: { changes: 0 } };
              row.full_name = values[0];
              row.profile_json = values[1];
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
        };
      }};
    }
  };
}

test('identity-owned employment profile saves without a phone and preserves existing evidence', async () => {
  const db = identityDb();
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.saveCandidateIdentityProfile('identity_candidate001', {
    fullName: 'Nomsa Dlamini',
    profile: { targetRole: 'Senior Teacher', locationAndTransport: '', qualifications: ['BEd'] }
  });
  assert.equal(result.success, true);
  assert.equal(result.fullName, 'Nomsa Dlamini');
  assert.equal(result.profile.targetRole, 'Senior Teacher');
  assert.equal(result.profile.locationAndTransport, 'Soweto');
  assert.deepEqual(result.profile.skills, ['lesson planning']);
  assert.deepEqual(result.profile.qualifications, ['BEd']);
  assert.equal(db.calls.some(call => call.values.some(value => String(value).includes('phone'))), false);
});

test('identity-owned profile rejects unknown, inactive and malformed identities', async () => {
  const db = identityDb();
  const engine = new EmploymentJourneyEngine(db);
  assert.equal((await engine.saveCandidateIdentityProfile('identity_missing001', { profile: {} })).status, 'CANDIDATE_NOT_FOUND');
  assert.equal((await engine.saveCandidateIdentityProfile('27820000000', { profile: {} })).status, 'INVALID_PROFILE');
  assert.equal((await engine.saveCandidateIdentityProfile('identity_candidate001', { profile: [] })).status, 'INVALID_PROFILE');
});

test('identity-owned matching reads the candidate profile without requiring a contact', async () => {
  const db = identityDb();
  const engine = new EmploymentJourneyEngine(db);
  let received;
  engine.findMatchingVacancies = async (profile, options) => {
    received = { profile, options };
    return { success: true, status: 'MATCHES_FOUND', vacancies: [{ vacancyId: 'vacancy_1' }] };
  };
  const result = await engine.findMatchingVacanciesForIdentity('identity_candidate001', { limit: 7 });
  assert.equal(result.success, true);
  assert.equal(result.identityId, 'identity_candidate001');
  assert.equal(result.vacancies[0].vacancyId, 'vacancy_1');
  assert.equal(received.profile.targetRole, 'Teacher');
  assert.equal(received.options.limit, 7);
});
