import test from 'node:test';
import assert from 'node:assert/strict';
import { JobSeekerOnboardingEngine } from '../src/employment/jobOnboarding.js';
import { EmploymentJourneyEngine } from '../src/employment/journeyEngine.js';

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
              if (sql.includes('SELECT a.application_id, a.status, c.candidate_id')) {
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
