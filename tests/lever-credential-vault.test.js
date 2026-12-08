import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptLeverCredential, decryptLeverCredential, provisionLeverEmployerCredential } from '../src/employment/leverCredentials.js';
import { LeverApplicationAdapter } from '../src/employment/leverApplicationAdapter.js';

const secret = 'test-encryption-secret-with-at-least-32-characters';

test('Lever employer credentials are encrypted at rest and decrypt only with the correct secret', async () => {
  const encrypted = await encryptLeverCredential('employer-private-api-key', secret);
  assert.notEqual(encrypted, 'employer-private-api-key');
  assert.equal(await decryptLeverCredential(encrypted, secret), 'employer-private-api-key');
  await assert.rejects(() => decryptLeverCredential(encrypted, 'wrong-secret-that-is-also-over-32-chars'));
});

test('credential provisioning requires admin auth and a verified active employer', async () => {
  let storedKey = '';
  const env = {
    EMPLOYER_INTEGRATION_ADMIN_TOKEN: 'admin-token-test',
    LEVER_CREDENTIAL_ENCRYPTION_KEY: secret,
    USERS_KV: { put: async (key, value) => { assert.equal(key, 'employment/lever-credentials/lever_acme'); storedKey = value; } },
    DB: { prepare: (sql) => ({
      bind: (id) => ({ first: async () => id === 'lever_acme' ? { employer_id: id } : null })
    }) }
  };
  const unauthorized = await provisionLeverEmployerCredential({
    request: new Request('https://mrai.test/api/v25/employer/lever/credential', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ employerId: 'lever_acme', apiKey: 'employer-api-key-123456' })
    }), env
  });
  assert.equal(unauthorized.status, 401);
  assert.equal(storedKey, '');

  const connected = await provisionLeverEmployerCredential({
    request: new Request('https://mrai.test/api/v25/employer/lever/credential', {
      method: 'POST', headers: {
        authorization: 'Bearer admin-token-test', 'content-type': 'application/json'
      },
      body: JSON.stringify({ employerId: 'lever_acme', apiKey: 'employer-api-key-123456' })
    }), env,
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://api.lever.co/v1/postings?limit=1');
      assert.equal(options.headers.Authorization, 'Basic ' + btoa('employer-api-key-123456:'));
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
  });
  assert.equal(connected.status, 200);
  assert.equal(connected.body.status, 'LEVER_CREDENTIAL_CONNECTED');
  assert.notEqual(storedKey, 'employer-api-key-123456');
  assert.equal(await decryptLeverCredential(storedKey, secret), 'employer-api-key-123456');
});

test('Lever adapter loads encrypted employer key and never falls back across employers', async () => {
  const encrypted = await encryptLeverCredential('employer-alpha-key', secret);
  const seen = [];
  const adapter = new LeverApplicationAdapter({
    LEVER_API_KEY: 'legacy-global-key',
    LEVER_CREDENTIAL_ENCRYPTION_KEY: secret,
    USERS_KV: { get: async (key) => key === 'employment/lever-credentials/employer_alpha' ? encrypted : null }
  }, async (_url, options) => {
    seen.push(options.headers.Authorization);
    if (options.method === 'GET') return new Response(JSON.stringify({ data: {
      personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
      customQuestions: [], urls: []
    }}), { status: 200 });
    return new Response(JSON.stringify({ data: { applicationId: 'app-1' } }), { status: 201 });
  });
  const vacancy = { employer_id: 'employer_alpha', raw_json: JSON.stringify({ lever: {
    provider: 'LEVER', postingId: 'posting-1', jobUrl: 'https://jobs.lever.co/acme/posting-1'
  }}) };
  const result = await adapter.submitApplication({
    vacancy, candidate: { fullName: 'Applicant', phone: '+27820000000', profile: { email: 'a@example.com' } }
  });
  assert.equal(result.success, true);
  assert.equal(seen[0], 'Basic ' + btoa('employer-alpha-key:'));

  const missing = await adapter.submitApplication({
    vacancy: { ...vacancy, employer_id: 'employer_beta' },
    candidate: { fullName: 'Applicant', phone: '+27820000000', profile: { email: 'a@example.com' } }
  });
  assert.equal(missing.status, 'LEVER_NOT_CONFIGURED_FOR_VACANCY');
});
