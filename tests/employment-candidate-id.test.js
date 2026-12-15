import test from 'node:test';
import assert from 'node:assert/strict';
import { EmploymentJourneyEngine } from '../src/employment/journeyEngine.js';

test('candidate upsert returns the ID required by the application queue', async () => {
  const candidate = {
    candidate_id: 'candidate_opaque_existing_123',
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
              if (sql.includes('SELECT profile_json') && !sql.includes('candidate_id')) return null;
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

  const engine = new EmploymentJourneyEngine(db);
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


test('new candidate IDs are opaque and never contain the phone number', async () => {
  let insertedCandidateId = null;
  let candidateLookupCount = 0;
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            first: async () => {
              if (sql.includes('SELECT profile_json, application_mandate')) {
                candidateLookupCount += 1;
                return null;
              }
              if (sql.includes('SELECT * FROM employment_candidates')) {
                return { candidate_id: insertedCandidateId, phone_number: '27730000000', application_mandate: 0 };
              }
              return null;
            },
            run: async () => {
              if (sql.includes('INSERT INTO employment_candidates')) insertedCandidateId = values[0];
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const saved = await engine.upsertCandidate({
    phone: '+27 73 000 0000',
    name: 'New Candidate',
    profile: { targetRole: 'Drone pilot', locationAndTransport: 'Johannesburg' }
  });
  assert.equal(saved.success, true);
  assert.equal(candidateLookupCount, 1);
  assert.match(saved.candidateId, /^candidate_[0-9a-f-]{36}$/i);
  assert.equal(saved.candidateId.includes('27730000000'), false);
  assert.equal(saved.candidateId, insertedCandidateId);
});
