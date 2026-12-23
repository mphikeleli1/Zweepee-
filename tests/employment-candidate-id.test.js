import test from 'node:test';
import assert from 'node:assert/strict';
import { EmploymentCandidateJourneyCoordinator } from '../src/core/adapters/employmentCandidateJourneyCoordinator.js';

test('candidate upsert returns the ID required by the application queue', async () => {
  const candidate = {
    candidate_id: 'candidate_27730000000',
    phone_number: '27730000000',
    application_mandate: 1
  };
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          assert.equal(values.some((value) => value === undefined), false, `undefined D1 bind in: ${sql}`);
          return {
            first: async () => {
              if (sql.includes('SELECT profile_json')) return null;
              if (sql.includes('WHERE phone_number = ?')) return candidate;
              if (sql.includes('WHERE candidate_id = ?')) return candidate;
              return null;
            },
            all: async () => ({ results: [] }),
            run: async () => ({ meta: { changes: 1 } })
          };
        }
      };
    }
  };

  const engine = new EmploymentCandidateJourneyCoordinator(db);
  const saved = await engine.upsertCandidate({
    phone: '+27 73 000 0000',
    name: 'Test Candidate',
    profile: {
      targetRole: 'Store supervisor',
      locationAndTransport: 'Johannesburg, Gauteng',
      applicationMandate: true,
      consentAt: Date.now()
    }
  });

  assert.equal(saved.success, true);
  assert.equal(saved.candidateId, candidate.candidate_id);
  const queued = await engine.queueMatchingApplications(saved.candidateId, {
    targetRole: 'Store supervisor',
    locationAndTransport: 'Johannesburg, Gauteng'
  });
  assert.equal(queued.success, true);
  assert.equal(queued.status, 'NO_MATCHING_VACANCIES');
});
