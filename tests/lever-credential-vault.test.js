import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptLeverCredential, decryptLeverCredential, provisionLeverEmployerCredential, reviewLeverEmployerVerification, listPendingEmployerIntegrations, submitEmployerRegistration, listPendingEmployerRegistrations, reviewEmployerRegistration, linkEmployerVacancySource } from '../src/employment/leverCredentials.js';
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
  const vacancy = { application_ref: 'MR-VAULT-123', employer_id: 'employer_alpha', raw_json: JSON.stringify({ lever: {
    provider: 'LEVER', postingId: 'posting-1', jobUrl: 'https://jobs.lever.co/acme/posting-1'
  }}) };
  const result = await adapter.submitApplication({
    vacancy, candidate: {
      fullName: 'Applicant', phone: '+27820000000',
      profile: {
        email: 'a@example.com',
        applicationCvDocuments: {
          'MR-VAULT-123': { objectKey: 'approved/vault-cv.pdf', approved: true, sha256: 'a'.repeat(64), classification: 'CV' }
        }
      }
    }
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
        first: async () => ({ employer_id: args[0], active: 1, company_verified_at: 100, representative_verified_at: 101 }),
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

test('employer registration accepts complete details but does not mark the company verified', async () => {
  const writes = [];
  const env = {
    DB: { prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => sql.includes('api_rate_limit_buckets') ? { hit_count: 1 } : null,
        run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; },
        all: async () => ({ results: [] })
      })
    }) }
  };
  const response = await submitEmployerRegistration({
    request: new Request('https://mrai.test/api/v25/employer/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.10' },
      body: JSON.stringify({
        companyName: 'Acme Engineering (Pty) Ltd',
        registrationNumber: '2024/123456/07',
        contactName: 'Thabo Mokoena',
        contactEmail: 'thabo@acme.example',
        contactPhone: '+27821234567',
        websiteUrl: 'https://acme.example',
        companyDescription: 'Engineering and maintenance services'
      })
    }),
    env
  });
  assert.equal(response.status, 202);
  assert.equal(response.body.status, 'EMPLOYER_REGISTRATION_RECEIVED');
  const insert = writes.find((entry) => entry.sql?.includes('INSERT INTO employment_employer_registration_requests'));
  assert.ok(insert);
  assert.equal(insert.args[8] > 0, true);
  assert.equal(insert.args[9] > 0, true);
  assert.equal(writes.filter((entry) => entry.sql?.includes('api_rate_limit_buckets')).length, 0);
});

test('employer registration rejects unsafe websites and malformed contact details', async () => {
  const env = { USERS_KV: { get: async () => null, put: async () => { throw new Error('must not rate-limit invalid input'); } }, DB: { prepare: () => { throw new Error('must not write invalid input'); } } };
  const invalid = await submitEmployerRegistration({
    request: new Request('https://mrai.test/api/v25/employer/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        companyName: 'Acme', contactName: 'Thabo', contactEmail: 'not-an-email',
        contactPhone: '123', websiteUrl: 'http://insecure.example'
      })
    }), env
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.status, 'INVALID_EMPLOYER_DETAILS');
});

test('pending employer registrations require operator authorisation and expose only review fields', async () => {
  let sql = '';
  const env = {
    EMPLOYER_INTEGRATION_ADMIN_TOKEN: 'admin-token-test',
    DB: { prepare: (query) => { sql = query; return { bind: () => ({ all: async () => ({ results: [{ request_id: 'r1', company_name: 'Acme' }] }) }) }; } }
  };
  const denied = await listPendingEmployerRegistrations({
    request: new Request('https://mrai.test/api/v25/employer/registrations/pending'), env
  });
  assert.equal(denied.status, 401);
  const allowed = await listPendingEmployerRegistrations({
    request: new Request('https://mrai.test/api/v25/employer/registrations/pending', {
      headers: { authorization: 'Bearer admin-token-test' }
    }), env
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.registrations[0].company_name, 'Acme');
  assert.match(sql, /status = 'PENDING_REVIEW'/);
  assert.doesNotMatch(sql, /api_key|credential/i);
});

test('employer registration approval verifies company and representative separately without granting ATS access', async () => {
  const requestId = 'employer_reg_12345678-1234-1234-1234-123456789abc';
  const batches = [];
  const registration = {
    request_id: requestId, company_name: 'Acme Engineering (Pty) Ltd',
    registration_number: '2024/123456/07', contact_name: 'Thabo Mokoena',
    contact_email: 'thabo@acme.example', contact_phone: '+27821234567',
    website_url: 'https://acme.example', company_description: 'Engineering services'
  };
  const env = {
    EMPLOYER_INTEGRATION_ADMIN_TOKEN: 'admin-token-test',
    EMPLOYER_INTEGRATION_ADMIN_ID: 'reviewer-1',
    DB: {
      prepare: (sql) => ({ bind: (...args) => ({ first: async () => registration, sql, args }) }),
      batch: async (statements) => { batches.push(statements); return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }, { meta: { changes: 1 } }]; }
    }
  };
  const makeRequest = (body) => new Request('https://mrai.test/api/v25/employer/registrations/review', {
    method: 'POST',
    headers: { authorization: 'Bearer admin-token-test', 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const missingEvidence = await reviewEmployerRegistration({
    request: makeRequest({ requestId, action: 'approve' }), env
  });
  assert.equal(missingEvidence.status, 400);
  assert.equal(batches.length, 0);

  const approved = await reviewEmployerRegistration({
    request: makeRequest({
      requestId, action: 'approve',
      companyVerificationMethod: 'company_registry',
      companyEvidenceReference: 'CIPC verification record 2026-123',
      representativeVerificationMethod: 'direct_confirmation',
      representativeEvidenceReference: 'signed authority letter 2026-456'
    }), env
  });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.status, 'EMPLOYER_REGISTERED_AND_IDENTITY_VERIFIED');
  assert.equal(approved.body.integrationStatus, 'NOT_CONNECTED');
  assert.equal(batches.length, 1);
  assert.match(batches[0][0].sql, /UPDATE employment_employer_registration_requests/);
  assert.match(batches[0][0].sql, /review_token = \?/);
  assert.match(batches[0][1].sql, /INSERT INTO employment_employers/);
  assert.match(batches[0][1].sql, /review_token = \?/);
  assert.match(batches[0][2].sql, /review_token = \?/);
  assert.match(batches[0][1].sql, /company_verified_at/);
  assert.match(batches[0][1].sql, /representative_verified_at/);
  assert.doesNotMatch(batches[0][1].sql, /integration_verified_at/);
});


test('concurrent employer registration review cannot report a losing decision as successful', async () => {
  const requestId = 'employer_reg_12345678-1234-1234-1234-123456789abc';
  let statements = [];
  const env = {
    EMPLOYER_INTEGRATION_ADMIN_TOKEN: 'admin-token-test',
    DB: {
      prepare: (sql) => ({ bind: (...args) => ({ first: async () => ({ request_id: requestId }), sql, args }) }),
      batch: async (items) => { statements = items; return [{ meta: { changes: 0 } }, { meta: { changes: 0 } }]; }
    }
  };
  const response = await reviewEmployerRegistration({
    request: new Request('https://mrai.test/api/v25/employer/registrations/review', {
      method: 'POST',
      headers: { authorization: 'Bearer admin-token-test', 'content-type': 'application/json' },
      body: JSON.stringify({ requestId, action: 'reject', reviewNotes: 'Duplicate registration' })
    }), env
  });
  assert.equal(response.status, 409);
  assert.equal(response.body.status, 'EMPLOYER_REGISTRATION_REVIEWED_CONCURRENTLY');
  assert.match(statements[0].sql, /WHERE request_id = \? AND status = 'PENDING_REVIEW'/);
  assert.match(statements[1].sql, /status = 'REJECTED' AND review_token = \?/);
});

test('Lever public-board ownership can only be linked to an employer with both identity checks complete', async () => {
  const batches = [];
  let employerLookup = null;
  const env = {
    EMPLOYER_INTEGRATION_ADMIN_TOKEN: 'admin-token-test',
    EMPLOYER_INTEGRATION_ADMIN_ID: 'reviewer-1',
    DB: {
      prepare: (sql) => ({
        bind: (...args) => ({
          first: async () => sql.includes('SELECT employer_id, company_name') ? employerLookup : null,
          sql, args
        })
      }),
      batch: async (statements) => { batches.push(statements); return []; }
    }
  };
  const makeRequest = (body) => new Request('https://mrai.test/api/v25/employer/vacancy-source/link', {
    method: 'POST',
    headers: { authorization: 'Bearer admin-token-test', 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const body = {
    action: 'link', provider: 'LEVER', sourceAccountId: 'acme-za',
    employerId: 'registered_company1',
    verificationMethod: 'lever_admin_confirmation',
    evidenceReference: 'Lever admin confirmation ref 2026-01'
  };
  const unverified = await linkEmployerVacancySource({ request: makeRequest(body), env });
  assert.equal(unverified.status, 409);
  assert.equal(unverified.body.status, 'EMPLOYER_IDENTITY_NOT_VERIFIED');
  assert.equal(batches.length, 0);

  employerLookup = { employer_id: body.employerId, company_name: 'Acme Engineering (Pty) Ltd' };
  const linked = await linkEmployerVacancySource({ request: makeRequest(body), env });
  assert.equal(linked.status, 200);
  assert.equal(linked.body.status, 'VACANCY_SOURCE_LINKED');
  assert.equal(linked.body.employerId, body.employerId);
  assert.equal(batches.length, 1);
  assert.match(batches[0][0].sql, /ON CONFLICT\(provider, source_account_id\) DO UPDATE/);
  assert.match(batches[0][1].sql, /'LINKED'/);
});

test('Lever public-board ownership links can be revoked with an audit event', async () => {
  const batches = [];
  const env = {
    EMPLOYER_INTEGRATION_ADMIN_TOKEN: 'admin-token-test',
    DB: {
      prepare: (sql) => ({ bind: (...args) => ({ first: async () => ({ source_link_id: 'source-link-1', employer_id: 'employer-1' }), sql, args }) }),
      batch: async (statements) => { batches.push(statements); return []; }
    }
  };
  const result = await linkEmployerVacancySource({
    request: new Request('https://mrai.test/api/v25/employer/vacancy-source/link', {
      method: 'POST',
      headers: { authorization: 'Bearer admin-token-test', 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'revoke', provider: 'LEVER', sourceAccountId: 'acme-za' })
    }), env
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.status, 'VACANCY_SOURCE_LINK_REVOKED');
  assert.match(batches[0][0].sql, /SET active = 0/);
  assert.match(batches[0][1].sql, /'REVOKED'/);
});

test('ATS authorisation is blocked until company and representative identities are verified', async () => {
  const env = {
    EMPLOYER_INTEGRATION_ADMIN_TOKEN: 'admin-token-test',
    DB: { prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => ({ employer_id: args[0], active: 1, company_verified_at: null, representative_verified_at: null }),
        run: async () => ({ meta: { changes: 1 } })
      })
    }) }
  };
  const result = await reviewLeverEmployerVerification({
    request: new Request('https://mrai.test/api/v25/employer/integrations/verification', {
      method: 'POST',
      headers: { authorization: 'Bearer admin-token-test', 'content-type': 'application/json' },
      body: JSON.stringify({
        employerId: 'registered_unverified', action: 'verify',
        verificationMethod: 'direct_confirmation',
        evidenceReference: 'ATS access confirmation reference 2026'
      })
    }), env
  });
  assert.equal(result.status, 409);
  assert.equal(result.body.status, 'COMPANY_AND_REPRESENTATIVE_VERIFICATION_REQUIRED');
});


test('employer registration rejects oversized streamed JSON before processing', async () => {
  const response = await submitEmployerRegistration({
    request: new Request('https://mrai.test/api/v25/employer/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ companyName: 'Example Ltd', companyDescription: 'x'.repeat(40 * 1024) })
    }),
    env: {
      DB: { prepare: () => ({ bind: () => ({ first: async () => null, run: async () => ({ meta: { changes: 0 } }) }) }) },
      USERS_KV: { put: async () => {} }
    }
  });
  assert.equal(response.status, 413);
  assert.equal(response.body.status, 'REQUEST_BODY_TOO_LARGE');
});
