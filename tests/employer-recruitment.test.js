import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEmployerRecruitmentToken, listEmployerApplicants, updateEmployerApplicationStatus, revokeEmployerRecruitmentToken, dispatchCandidateEmploymentNotifications } from '../src/employment/employerRecruitment.js';

test('employer recruitment credentials are issued only to verified employers and stored hashed', async () => {
  let insertArgs;
  const env = {
    EMPLOYER_INTEGRATION_ADMIN_TOKEN: 'a-secure-admin-token-that-is-long-enough',
    DB: { prepare: (sql) => ({ bind: (...args) => ({
      first: async () => sql.includes('api_rate_limit_buckets') ? { hit_count: 1 } : ({ employer_id: 'emp_acme' }),
      run: async () => { if (sql.includes('INSERT INTO employment_employer_access_tokens')) insertArgs = args; return { meta: { changes: 1 } }; }
    }) }) }
  };
  const response = await issueEmployerRecruitmentToken({ request: new Request('https://mrai.test', {
    method: 'POST', headers: { authorization: 'Bearer a-secure-admin-token-that-is-long-enough', 'content-type': 'application/json' },
    body: JSON.stringify({ employerId: 'emp_acme' })
  }), env });
  assert.equal(response.status, 201);
  assert.match(response.body.token, /^mrai_emp_/);
  assert.notEqual(insertArgs[2], response.body.token);
  assert.equal(insertArgs[1], 'emp_acme');
});

test('employer applicant list is scoped to its own employer and excludes unsubmitted applications', async () => {
  const seen = [];
  const token = 'mrai_emp_example-token';
  const digest = async (value) => {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    let binary = ''; for (const byte of new Uint8Array(hash)) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  };
  const env = { DB: { prepare: (sql) => ({ bind: (...args) => ({
    first: async () => sql.includes('api_rate_limit_buckets') ? { hit_count: 1 } : (sql.includes('JOIN employment_employers e') ? { token_id: 'tok_1', employer_id: 'emp_acme', company_name: 'Acme' } : null),
    all: async () => { seen.push({ sql, args }); return { results: [{ application_id: 'app1', application_ref: 'MR-1', status: 'SUBMITTED', vacancy_id: 'v1', vacancy_title: 'Engineer', candidate_name: 'A Person', candidate_phone: '+27820000000', profile_json: '{"email":"a@example.com"}' }] }; },
    run: async () => ({ meta: { changes: 1 } })
  }) }) } };
  const result = await listEmployerApplicants({ request: new Request('https://mrai.test', { headers: { authorization: 'Bearer ' + token } }), env });
  assert.equal(result.status, 200);
  assert.equal(result.body.applicants[0].candidate.email, 'a@example.com');
  assert.match(seen[0].sql, /v\.employer_id = \?/);
  assert.match(seen[0].sql, /a\.submitted_at IS NOT NULL/);
  assert.match(seen[0].sql, /a\.approval_status = 'APPROVED'/);
});

test('employer status changes enforce employer ownership and legal transitions', async () => {
  const statements = [];
  const preparedSql = [];
  const token = 'mrai_emp_example-token';
  const env = { DB: {
    prepare: (sql) => { preparedSql.push(sql); return { bind: (...args) => ({ first: async () => sql.includes('api_rate_limit_buckets') ? { hit_count: 1 } : ({ application_id: 'app1', status: 'SUBMITTED', employer_id: 'emp_acme' }), run: async () => ({ meta: { changes: 1 } }), sql, args }) }; },
    batch: async (items) => { statements.push(...items); return [{ meta: { changes: 1 } }]; }
  } };
  const response = await updateEmployerApplicationStatus({ request: new Request('https://mrai.test', {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ applicationId: 'app1', status: 'INTERVIEW_INVITED', detail: 'Interview invitation sent' })
  }), env });
  assert.equal(response.status, 200);
  assert.equal(statements.length, 4);
  assert.ok(preparedSql.some((sql) => sql.includes('v.employer_id = ?')));
  assert.match(statements[1].sql, /employment_application_events/);
  assert.match(statements[1].sql, /WHERE EXISTS/);
  assert.match(statements[2].sql, /employment_recruitment_audit/);
  assert.match(statements[2].sql, /WHERE EXISTS/);
  assert.match(statements[3].sql, /employment_candidate_notifications/);
  assert.match(statements[3].sql, /application_mandate = 1 AND c\\.consent_revoked_at IS NULL/);

  assert.match(statements[3].sql, /a.status_change_token = \\?/);
  const changeToken = statements[0].args[3];
  assert.ok(changeToken);
  assert.equal(statements[1].args[8], changeToken);
  assert.equal(statements[2].args[9], changeToken);
  assert.equal(statements[3].args[6], changeToken);
});


test('candidate application updates are delivered from a retryable WhatsApp outbox', async () => {
  const updates = [];
  const db = { prepare: (sql) => ({ bind: (...args) => ({
    all: async () => ({ results: [{ notification_id: 'n1', application_id: 'a1', candidate_id: 'c1', message_text: 'Your application has an update.', attempts: 0, phone_number: '+27820000000' }] }),
    first: async () => ({ candidate_id: 'c1' }),
    run: async () => { updates.push({ sql, args }); return { meta: { changes: 1 } }; }
  }) }) };
  const result = await dispatchCandidateEmploymentNotifications({
    db,
    env: { GREEN_API_INSTANCE_ID: 'instance', GREEN_API_TOKEN: 'secret', GREEN_API_URL: 'https://api.green-api.com' },
    fetchImpl: async (_url, options) => {
      assert.equal(options.method, 'POST');
      assert.match(options.body, /Your application has an update/);
      return new Response(JSON.stringify({ idMessage: 'green-msg-1' }), { status: 200 });
    }
  });
  assert.deepEqual(result, { sent: 1, failed: 0, skipped: 0 });
  assert.equal(updates.length, 3);
  assert.match(updates[0].sql, /status = 'SENDING'/);
  assert.match(updates[1].sql, /status = 'SENDING'/);
  assert.match(updates[2].sql, /status = 'SENT'/);
});


test('employer admin endpoints reject oversized JSON bodies before parsing', async () => {
  const env = {
    EMPLOYER_INTEGRATION_ADMIN_TOKEN: 'a-secure-admin-token-that-is-long-enough',
    DB: { prepare: () => ({ bind: () => ({ first: async () => ({ hit_count: 1 }) }) }) }
  };
  const response = await issueEmployerRecruitmentToken({ request: new Request('https://mrai.test', {
    method: 'POST',
    headers: { authorization: 'Bearer a-secure-admin-token-that-is-long-enough', 'content-type': 'application/json' },
    body: JSON.stringify({ employerId: 'emp_acme', padding: 'x'.repeat(40 * 1024) })
  }), env });
  assert.equal(response.status, 413);
  assert.equal(response.body.status, 'REQUEST_BODY_TOO_LARGE');
});

test('ambiguous WhatsApp notification send is quarantined instead of retried', async () => {
  const updates = [];
  const db = { prepare: (sql) => ({ bind: (...args) => ({
    all: async () => ({ results: [{ notification_id: 'n2', application_id: 'a2', candidate_id: 'c2', message_text: 'Application update.', attempts: 0, phone_number: '+27820000000' }] }),
    first: async () => ({ candidate_id: 'c2' }),
    run: async () => { updates.push({ sql, args }); return { meta: { changes: 1 } }; }
  }) }) };
  const result = await dispatchCandidateEmploymentNotifications({
    db,
    env: { GREEN_API_INSTANCE_ID: 'instance', GREEN_API_TOKEN: 'secret', GREEN_API_URL: 'https://api.green-api.com' },
    fetchImpl: async () => new Response('provider error', { status: 500 })
  });
  assert.equal(result.failed, 1);
  assert.ok(updates.some((entry) => /status = 'UNCERTAIN'/.test(entry.sql)));
  assert.ok(updates.some((entry) => /SEND_OUTCOME_UNKNOWN/.test(entry.sql)));
});

test('concurrent employer status update returns conflict and does not claim success', async () => {
  const token = 'mrai_emp_example-token';
  const env = { DB: {
    prepare: (sql) => ({ bind: () => ({
      first: async () => sql.includes('api_rate_limit_buckets') ? { hit_count: 1 }
        : sql.includes('JOIN employment_employers e') ? { token_id: 'tok_1', employer_id: 'emp_acme', company_name: 'Acme' }
          : ({ application_id: 'app1', status: 'SUBMITTED', employer_id: 'emp_acme' }),
      run: async () => ({ meta: { changes: 1 } })
    }) }),
    batch: async () => [{ meta: { changes: 0 } }]
  } };
  const response = await updateEmployerApplicationStatus({ request: new Request('https://mrai.test', {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ applicationId: 'app1', status: 'INTERVIEW_INVITED' })
  }), env });
  assert.equal(response.status, 409);
  assert.equal(response.body.status, 'APPLICATION_STATUS_CHANGED_CONCURRENTLY');
});


test('queued candidate notifications are not sent after mandate revocation', async () => {
  const updates = [];
  let permissionChecks = 0;
  const db = { prepare: (sql) => ({ bind: (...args) => ({
    all: async () => ({ results: [{ notification_id: 'n3', application_id: 'a3', candidate_id: 'c3', message_text: 'Application update.', attempts: 0, phone_number: '+27820000000' }] }),
    first: async () => { permissionChecks++; return null; },
    run: async () => { updates.push({ sql, args }); return { meta: { changes: 1 } }; }
  }) }) };
  let sends = 0;
  const result = await dispatchCandidateEmploymentNotifications({
    db,
    env: { GREEN_API_INSTANCE_ID: 'instance', GREEN_API_TOKEN: 'secret', GREEN_API_URL: 'https://api.green-api.com' },
    fetchImpl: async () => { sends++; return new Response(JSON.stringify({ idMessage: 'should-not-send' }), { status: 200 }); }
  });
  assert.deepEqual(result, { sent: 0, failed: 0, skipped: 1 });
  assert.equal(permissionChecks, 1);
  assert.equal(sends, 0);
  assert.ok(updates.some(entry => entry.sql.includes("status = 'CANCELLED'") &&
    entry.args.includes('CANDIDATE_PERMISSION_REVOKED')));
});
