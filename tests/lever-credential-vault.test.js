import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptLeverCredential, decryptLeverCredential, provisionLeverEmployerCredential, reviewLeverEmployerVerification, listPendingEmployerIntegrations } from '../src/employment/leverCredentials.js';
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

test('employer integration verification is admin-only, evidence-backed and revocable', async () => {
  const updates = [];
  const audit = [];
  const env = {
    EMPLOYER_INTEGRATION_ADMIN_TOKEN: 'admin-token-test',
    EMPLOYER_INTEGRATION_ADMIN_ID: 'reviewer-1',
    USERS_KV: { delete: async (key) => updates.push(['delete', key]) },
    DB: { prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => ({ employer_id: args[0], active: 1 }),
        run: async () => { if (sql.includes('INSERT INTO employment_employer_verification_audit')) audit.push(args); else updates.push(args); return { meta: { changes: 1 } }; }
      })
    }) }
  };
  const makeRequest = (body, auth = true) => new Request('https://mrai.test/api/v25/employer/integrations/verification', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(auth ? { authorization: 'Bearer admin-token-test' } : {}) },
    body: JSON.stringify(body)
  });
  const denied = await reviewLeverEmployerVerification({
    request: makeRequest({ employerId: 'lever_acme', action: 'verify' }, false), env
  });
  assert.equal(denied.status, 401);

  const noEvidence = await reviewLeverEmployerVerification({
    request: makeRequest({ employerId: 'lever_acme', action: 'verify' }), env
  });
  assert.equal(noEvidence.status, 400);

  const verified = await reviewLeverEmployerVerification({
    request: makeRequest({
      employerId: 'lever_acme', action: 'verify',
      verificationMethod: 'domain_control',
      evidenceReference: 'https://evidence.example.com/ticket/123'
    }), env
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.status, 'EMPLOYER_INTEGRATION_VERIFIED');
  assert.equal(audit.length, 1);
  assert.equal(audit[0][2], 'verify');

  const revoked = await reviewLeverEmployerVerification({
    request: makeRequest({ employerId: 'lever_acme', action: 'revoke' }), env
  });
  assert.equal(revoked.status, 200);
  assert.equal(revoked.body.status, 'EMPLOYER_INTEGRATION_VERIFICATION_REVOKED');
  assert.ok(updates.some((entry) => Array.isArray(entry) && entry[0] === 'delete' && entry[1] === 'employment/lever-credentials/lever_acme'));
  assert.equal(audit.length, 2);
});

test('pending employer integration queue is protected and excludes verified or inactive employers', async () => {
  let sqlSeen = '';
  let boundLimit = 0;
  const env = {
    EMPLOYER_INTEGRATION_ADMIN_TOKEN: 'admin-token-test',
    DB: { prepare: (sql) => {
      sqlSeen = sql;
      return { bind: (limit) => {
        boundLimit = limit;
        return { all: async () => ({ results: [{ employer_id: 'lever_acme', company_name: 'Acme Ltd', integration_verified_at: null }] }) };
      } };
    } }
  };
  const unauthorized = await listPendingEmployerIntegrations({
    request: new Request('https://mrai.test/api/v25/employer/integrations/pending'),
    env
  });
  assert.equal(unauthorized.status, 401);
  const result = await listPendingEmployerIntegrations({
    request: new Request('https://mrai.test/api/v25/employer/integrations/pending', {
      headers: { authorization: 'Bearer admin-token-test' }
    }),
    env, limit: 500
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.employers.length, 1);
  assert.equal(boundLimit, 100);
  assert.match(sqlSeen, /active = 1 AND integration_verified_at IS NULL/);
  assert.doesNotMatch(sqlSeen, /api_key|credential_ciphertext/i);
});
