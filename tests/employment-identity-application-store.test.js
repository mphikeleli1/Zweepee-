import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareIdentityApplication, listIdentityApplications,
  issueIdentityApplicationApprovalChallenge, consumeIdentityApplicationApproval
} from '../src/employment/identityApplicationStore.js';

function fakeDb() {
  const identities = new Map([['identity_candidate001', { status: 'ACTIVE' }]]);
  const vacancies = new Map([['vacancy_001', { status: 'ACTIVE', source_verified: 1, expires_at: 0 }]]);
  const apps = new Map();
  const approvals = new Map();
  const events = [];
  const statement = (sql, values = []) => ({
    bind(...args) { return statement(sql, args); },
    async first() {
      if (sql.includes('employment_candidate_identities')) return identities.has(values[0]) && identities.get(values[0]).status === 'ACTIVE' ? { identity_id: values[0] } : null;
      if (sql.includes('FROM employment_vacancies')) {
        const v = vacancies.get(values[0]); return v ? { ...v } : null;
      }
      if (sql.includes('FROM employment_identity_applications a')) {
        const a = apps.get(values[0]); const v = a && vacancies.get(a.vacancy_id);
        return a && a.identity_id === values[1] ? { ...a, vacancy_status: v.status, source_verified: v.source_verified, expires_at: v.expires_at } : null;
      }
      if (sql.includes('FROM employment_identity_applications WHERE')) {
        const a = [...apps.values()].find(x => x.identity_id === values[0] && x.vacancy_id === values[1]);
        return a ? { ...a } : null;
      }
      if (sql.includes('FROM employment_identity_application_approvals')) {
        const a = [...approvals.values()].find(x => x.identity_id === values[0] && x.application_id === values[1] && x.challenge_token_sha256 === values[2] && !x.consumed_at && x.expires_at > values[3]);
        return a ? { ...a } : null;
      }
      return null;
    },
    async run() {
      if (sql.includes('INSERT INTO employment_identity_applications')) {
        const [application_id, identity_id, vacancy_id, application_ref, application_pack_json, payload_sha256, created_at, updated_at] = values;
        apps.set(application_id, { application_id, identity_id, vacancy_id, application_ref, status: 'AWAITING_APPROVAL', approval_status: 'PENDING', application_pack_json, payload_sha256, created_at, updated_at });
      } else if (sql.includes('INSERT INTO employment_identity_application_approvals')) {
        const [approval_id, identity_id, application_id, vacancy_id, action, payload_sha256, challenge_token_sha256, issued_at, expires_at] = values;
        approvals.set(approval_id, { approval_id, identity_id, application_id, vacancy_id, action, payload_sha256, challenge_token_sha256, issued_at, expires_at });
      } else if (sql.includes('UPDATE employment_identity_application_approvals SET consumed_at')) {
        const a = approvals.get(values[1]);
        if (!a || a.consumed_at || a.revoked_at || a.expires_at <= values[2]) return { meta: { changes: 0 } };
        a.consumed_at = values[0]; return { meta: { changes: 1 } };
      } else if (sql.includes("UPDATE employment_identity_applications SET status='APPROVED'")) {
        const a = apps.get(values[1]);
        if (!a || a.identity_id !== values[2] || a.status !== 'AWAITING_APPROVAL' || a.approval_status !== 'PENDING' || a.payload_sha256 !== values[3]) return { meta: { changes: 0 } };
        a.status = 'APPROVED'; a.approval_status = 'APPROVED'; a.updated_at = values[0]; return { meta: { changes: 1 } };
      }
      return { meta: { changes: 1 } };
    },
    async all() { return { results: [...apps.values()] }; }
  });
  const db = {
    prepare: (sql) => statement(sql),
    async batch(statements) { return Promise.all(statements.map(s => s.run())); },
    identities, vacancies, apps, approvals, events
  };
  return db;
}

test('phone-less identity can prepare an application against a current verified vacancy', async () => {
  const db = fakeDb();
  const result = await prepareIdentityApplication({
    db, identityId: 'identity_candidate001', vacancyId: 'vacancy_001',
    applicationPack: { candidate: { name: 'Thabo' }, answers: [] }, now: 100
  });
  assert.equal(result.status, 'AWAITING_APPROVAL');
  assert.equal(db.apps.get(result.applicationId).identity_id, 'identity_candidate001');
  assert.equal(db.apps.get(result.applicationId).status, 'AWAITING_APPROVAL');
});

test('identity application preparation rejects stale or unverified vacancies and duplicate applications', async () => {
  const db = fakeDb();
  db.vacancies.set('vacancy_001', { status: 'ACTIVE', source_verified: 0, expires_at: 0 });
  assert.equal((await prepareIdentityApplication({ db, identityId: 'identity_candidate001', vacancyId: 'vacancy_001', applicationPack: {}, now: 100 })).status, 'VACANCY_NOT_CURRENT_AND_VERIFIED');
  db.vacancies.set('vacancy_001', { status: 'ACTIVE', source_verified: 1, expires_at: 0 });
  const input = { db, identityId: 'identity_candidate001', vacancyId: 'vacancy_001', applicationPack: { role: 'Driver' }, now: 100 };
  const first = await prepareIdentityApplication(input);
  assert.equal((await prepareIdentityApplication(input)).status, 'APPLICATION_ALREADY_EXISTS');
  assert.equal(first.success, true);
});

test('application approval is bound to identity, exact application and fresh candidate authentication', async () => {
  const db = fakeDb();
  const prepared = await prepareIdentityApplication({ db, identityId: 'identity_candidate001', vacancyId: 'vacancy_001', applicationPack: { role: 'Driver' }, now: 100 });
  const token = 'candidate-controlled-one-time-token-0001';
  const verifier = async ({ applicationId, payloadSha256, action }) => ({
    verified: true, authenticatedAt: 100, applicationId, payloadSha256, action
  });
  assert.equal((await issueIdentityApplicationApprovalChallenge({ db, identityId: 'identity_candidate001', applicationId: prepared.applicationId, challengeToken: token, candidateAuthAssertion: { opaque: 'assertion' }, verifyCandidateAuthentication: async ({ applicationId, payloadSha256, action }) => ({ verified: true, authenticatedAt: 1, applicationId, payloadSha256, action }), now: 100 })).status, 'INVALID_CANDIDATE_AUTHENTICATION');
  assert.equal((await issueIdentityApplicationApprovalChallenge({ db, identityId: 'identity_candidate001', applicationId: prepared.applicationId, challengeToken: token, candidateAuthAssertion: { opaque: 'assertion' }, verifyCandidateAuthentication: async ({ payloadSha256, action }) => ({ verified: true, authenticatedAt: 100, applicationId: 'another-application', payloadSha256, action }), now: 100 })).status, 'INVALID_CANDIDATE_AUTHENTICATION');
  const issued = await issueIdentityApplicationApprovalChallenge({ db, identityId: 'identity_candidate001', applicationId: prepared.applicationId, challengeToken: token, candidateAuthAssertion: { opaque: 'assertion' }, verifyCandidateAuthentication: verifier, now: 100 });
  assert.equal(issued.status, 'CHALLENGE_ISSUED');
  const approved = await consumeIdentityApplicationApproval({ db, identityId: 'identity_candidate001', applicationId: prepared.applicationId, challengeToken: token, now: 101 });
  assert.equal(approved.status, 'APPROVED_NOT_SUBMITTED');
  assert.equal(db.apps.get(prepared.applicationId).status, 'APPROVED');
  assert.equal((await consumeIdentityApplicationApproval({ db, identityId: 'identity_candidate001', applicationId: prepared.applicationId, challengeToken: token, now: 102 })).status, 'APPROVAL_NOT_FOUND_OR_EXPIRED');
});

test('a helper cannot approve by passing a boolean or by changing identity or application reference', async () => {
  const db = fakeDb();
  const prepared = await prepareIdentityApplication({ db, identityId: 'identity_candidate001', vacancyId: 'vacancy_001', applicationPack: { role: 'Driver' }, now: 100 });
  assert.equal((await issueIdentityApplicationApprovalChallenge({ db, identityId: 'identity_candidate001', applicationId: prepared.applicationId, candidateConfirmed: true, now: 100 })).status, 'INVALID_CANDIDATE_AUTHENTICATION');
  const token = 'candidate-controlled-one-time-token-0002';
  await issueIdentityApplicationApprovalChallenge({ db, identityId: 'identity_candidate001', applicationId: prepared.applicationId, challengeToken: token, candidateAuthAssertion: { opaque: 'assertion' }, verifyCandidateAuthentication: async ({ applicationId, payloadSha256, action }) => ({ verified: true, authenticatedAt: 100, applicationId, payloadSha256, action }), now: 100 });
  assert.equal((await consumeIdentityApplicationApproval({ db, identityId: 'identity_other0001', applicationId: prepared.applicationId, challengeToken: token, now: 101 })).status, 'CANDIDATE_NOT_FOUND');
});
