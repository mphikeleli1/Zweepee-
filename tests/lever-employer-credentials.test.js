import test from 'node:test';
import assert from 'node:assert/strict';
import { LeverApplicationAdapter } from '../src/employment/leverApplicationAdapter.js';

const baseVacancy = {
  application_ref: 'MR-CREDENTIAL-123',
  raw_json: JSON.stringify({
    lever: {
      provider: 'LEVER',
      postingId: 'posting-123',
      jobUrl: 'https://jobs.lever.co/acme/posting-123'
    }
  })
};
const candidate = {
  fullName: 'Test Candidate',
  phone: '+27820001111',
  profile: {
    email: 'candidate@example.com',
    applicationCvDocuments: {
      'MR-CREDENTIAL-123': { objectKey: 'approved/credential-cv.pdf', approved: true, sha256: 'a'.repeat(64), classification: 'CV' }
    }
  }
};

test('Lever API credentials are selected by vacancy employer, without cross-employer fallback', async () => {
  const observed = [];
  const adapter = new LeverApplicationAdapter({
    LEVER_API_KEY: 'legacy-test-key',
    LEVER_EMPLOYER_API_KEYS: JSON.stringify({
      employer_alpha: 'alpha-test-key',
      employer_beta: 'beta-test-key'
    })
  }, async (_url, options) => {
    observed.push(options.headers.Authorization);
    if (options.method === 'GET') {
      return new Response(JSON.stringify({
        data: {
          personalInformation: [
            { name: 'fullName', required: true },
            { name: 'email', required: true }
          ],
          customQuestions: [],
          urls: []
        }
      }), { status: 200 });
    }
    return new Response(JSON.stringify({ data: { applicationId: 'confirmed-test-application' } }), { status: 201 });
  });

  for (const [employerId, expectedKey] of [
    ['employer_alpha', 'alpha-test-key'],
    ['employer_beta', 'beta-test-key']
  ]) {
    const result = await adapter.submitApplication({
      vacancy: { ...baseVacancy, employer_id: employerId },
      candidate
    });
    assert.equal(result.success, true);
    assert.equal(observed.at(-2), 'Basic ' + btoa(expectedKey + ':'));
    assert.equal(observed.at(-1), 'Basic ' + btoa(expectedKey + ':'));
  }

  let calls = 0;
  const missingCredentialAdapter = new LeverApplicationAdapter({
    LEVER_API_KEY: 'legacy-test-key',
    LEVER_EMPLOYER_API_KEYS: JSON.stringify({ employer_alpha: 'alpha-test-key' })
  }, async () => { calls++; throw new Error('should not contact Lever'); });
  const blocked = await missingCredentialAdapter.submitApplication({
    vacancy: { ...baseVacancy, employer_id: 'employer_gamma' },
    candidate
  });
  assert.equal(blocked.success, false);
  assert.equal(blocked.status, 'LEVER_NOT_CONFIGURED_FOR_VACANCY');
  assert.equal(calls, 0);
});
