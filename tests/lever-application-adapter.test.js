import test from 'node:test';
import assert from 'node:assert/strict';
import { LeverApplicationAdapter } from '../src/employment/leverApplicationAdapter.js';

const vacancy = {
  raw_json: JSON.stringify({
    lever: {
      provider: 'LEVER',
      postingId: 'posting-123',
      jobUrl: 'https://jobs.lever.co/acme/posting-123'
    }
  })
};
const candidate = {
  fullName: 'A Person',
  phone: '+27123456789',
  profile: {
    email: 'person@example.com',
    leverAnswers: { 'work-history': 'Retail assistant for two years' }
  }
};

test('Lever adapter submits only with configured employer credentials and provider receipt', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (options.method === 'GET') {
      return new Response(JSON.stringify({
        data: {
          personalInformation: [
            { name: 'fullName', required: true },
            { name: 'email', required: true },
            { name: 'phone', required: false }
          ],
          customQuestions: [{
            id: 'question-set',
            fields: [{ id: 'work-history', text: 'Work history', required: true }]
          }],
          urls: []
        }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ data: { applicationId: 'lever-app-456' } }), {
      status: 201, headers: { 'Content-Type': 'application/json' }
    });
  };
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, fetchImpl);
  const result = await adapter.submitApplication({ vacancy, candidate });

  assert.equal(result.success, true);
  assert.equal(result.submitted, true);
  assert.equal(result.reference, 'lever-app-456');
  assert.equal(result.channel, 'LEVER_API');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.method, 'POST');
  assert.equal(calls[1].options.headers.Authorization, 'Basic ' + btoa('employer-secret:'));
  const payload = JSON.parse(calls[1].options.body);
  assert.equal(payload.personalInformation.find((x) => x.name === 'email').value, 'person@example.com');
  assert.equal(payload.customQuestions[0].fields[0].value, 'Retail assistant for two years');
  assert.equal(payload.consent.marketing, false);
});

test('Lever adapter fails closed when the vacancy is not a verified Lever posting', async () => {
  let calls = 0;
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async () => {
    calls++;
    throw new Error('must not call');
  });
  const result = await adapter.submitApplication({
    vacancy: { raw_json: '{}' },
    candidate
  });
  assert.equal(result.status, 'LEVER_NOT_CONFIGURED_FOR_VACANCY');
  assert.equal(calls, 0);
});

test('Lever adapter does not submit when required employer form answers are missing', async () => {
  let posts = 0;
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async (_url, options) => {
    if (options.method === 'POST') posts++;
    return new Response(JSON.stringify({
      data: {
        personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
        customQuestions: [{
          id: 'question-set',
          fields: [{ id: 'missing-answer', text: 'Work authorisation', required: true }]
        }],
        urls: []
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const result = await adapter.submitApplication({ vacancy, candidate });
  assert.equal(result.status, 'LEVER_REQUIRED_ANSWERS_MISSING');
  assert.deepEqual(result.missing, ['Work authorisation']);
  assert.equal(posts, 0);
});

test('Lever adapter marks ambiguous network outcome uncertain to prevent automatic duplicate retry', async () => {
  let calls = 0;
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async (_url, options) => {
    calls++;
    if (options.method === 'GET') {
      return new Response(JSON.stringify({
        data: {
          personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
          customQuestions: [],
          urls: []
        }
      }), { status: 200 });
    }
    throw new Error('connection lost after request');
  });
  const result = await adapter.submitApplication({ vacancy, candidate });
  assert.equal(result.uncertain, true);
  assert.equal(result.status, 'LEVER_SUBMISSION_UNCERTAIN');
  assert.equal(calls, 2);
});
