import test from 'node:test';
import assert from 'node:assert/strict';
import { erasePersonalAccount } from '../src/privacy/accountErasure.js';

function kv(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    async get(key) { return values.has(key) ? values.get(key) : null; },
    async put(key, value) { values.set(key, value); },
    async delete(key) { values.delete(key); },
    async list({ prefix = '', cursor, limit = 1000 } = {}) {
      const keys = [...values.keys()].filter(key => key.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = keys.slice(start, start + limit);
      const next = start + page.length;
      return { keys: page.map(name => ({ name })), list_complete: next >= keys.length, cursor: next < keys.length ? String(next) : undefined };
    }
  };
}

function database() {
  const calls = [];
  const db = {
    calls,
    prepare(sql) {
      return { sql, args: [], bind(...args) { this.args = args; return this; },
        async first() {
          if (this.sql.includes('SELECT candidate_id, profile_json')) {
            return { candidate_id: 'candidate_27820000000', profile_json: JSON.stringify({
              resumeObjectKey: 'legacy-cv-key',
              cvObjectKey: 'candidate-cv/current.pdf',
              applicationCvDocuments: {
                'MR-APP-123': { objectKey: 'candidate-application-cv/candidate_27820000000/MR-APP-123.pdf', approved: true }
              }
            }) };
          }
          if (this.sql.includes('SELECT identity_id FROM employment_candidate_identities')) return { identity_id: 'identity_27820000000' };
          return null;
        },
        async all() {
          if (this.sql.includes('FROM mrai_google_accounts')) return { results: [{ user_id: '27820000000', email: 'person@example.com' }] };
          if (this.sql.includes('FROM employment_candidate_cv_documents')) return { results: [{ document_object_key: 'candidate-cv/old-version.pdf' }] };
          if (this.sql.includes('FROM employment_cv_print_grants')) return { results: [{ document_object_key: 'candidate-cv/printed-copy.pdf' }] };
          return { results: [] };
        },
        async run() { calls.push({ sql: this.sql, args: this.args }); return { success: true }; }
      };
    },
    async batch(statements) { calls.push(...statements.map(s => ({ sql: s.sql, args: s.args }))); return []; }
  };
  return db;
}

test('account erasure removes profile/session/business keys, CV objects, employment and execution data', async () => {
  const users = kv({
    'users:27820000000': JSON.stringify({ name: 'Test', jobProfile: { resumeObjectKey: 'legacy-cv-key' } }),
    'bizprofile:27820000000': '{}',
    'ledger:27820000000': '{}',
    'job-resumes/abc/old.pdf': 'old',
    'job_onboard:27820000000': JSON.stringify({ step: 'COMPLETED', data: { cvObjectKey: 'candidate-cv/onboarding.pdf' } }),
    'employment_application_pack:27820000000:MR-APP-123': JSON.stringify({ cvStorageKey: 'generated-cv/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', deliveredAt: Date.now() })
  });
  const sessions = kv({ 'session:27820000000': '{}', 'interpretations:27820000000': '[]' });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('27820000000'));
  const ownerHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const resumes = kv({
    ['job-resumes/' + ownerHash + '/one.pdf']: 'one',
    'job-resumes/hash-two/two.pdf': 'two',
    'candidate-cv/current.pdf': 'current',
    'candidate-cv/onboarding.pdf': 'onboarding',
    'candidate-cv/old-version.pdf': 'old-version',
    'candidate-cv/printed-copy.pdf': 'printed-copy',
    'candidate-application-cv/candidate_27820000000/MR-APP-123.pdf': 'approved',
    'candidate-application-cv/candidate_27820000000/orphaned-old-copy.pdf': 'orphaned',
    'generated-cv/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa': 'tailored-pdf',
    'generated-cv-docx/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa': 'tailored-docx'
  });
  const db = database();
  const revoked = [];
  const result = await erasePersonalAccount({
    env: { DB: db, USERS_KV: users, SESSIONS_KV: sessions, RESUMES_KV: resumes, EXECUTION_DATA_ENCRYPTION_KEY: 'test-core-erasure-key-at-least-32-characters-long' },
    waId: '+27 82 000 0000',
    googleOAuth: {
      async revoke(input) { revoked.push(input.email); }
    }
  });
  assert.equal(result.success, true);
  assert.equal(result.googleAccountsRevoked, 1);
  assert.deepEqual(revoked, ['person@example.com']);
  assert.equal(users.values.has('users:27820000000'), false);
  assert.equal(users.values.has('bizprofile:27820000000'), false);
  assert.equal(users.values.has('ledger:27820000000'), false);
  assert.equal(sessions.values.size, 0);
  assert.equal(resumes.values.size, 1);
  assert.equal(resumes.values.has('job-resumes/hash-two/two.pdf'), true, 'another account CV must remain untouched');
  assert.equal(resumes.values.has('candidate-application-cv/candidate_27820000000/orphaned-old-copy.pdf'), false, 'orphaned application CV versions must also be erased');
  assert.equal(users.values.has('job_onboard:27820000000'), false);
  assert.equal(users.values.has('employment_application_pack:27820000000:MR-APP-123'), false);
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM employment_candidates')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM employment_applications')), 'deleting the application row must also delete its frozen approval snapshot and hash');
  const contactDeleteIndex = db.calls.findIndex(x => x.sql.includes('DELETE FROM employment_candidate_contacts'));
  const identityDeleteIndex = db.calls.findIndex(x => x.sql.includes('DELETE FROM employment_candidate_identities'));
  assert.ok(contactDeleteIndex >= 0 && identityDeleteIndex > contactDeleteIndex, 'candidate contact records must be removed before the identity row');
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM employment_candidate_identities')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM employment_candidate_cv_documents')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM employment_cv_print_grants')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM employment_candidate_recovery_credentials')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM employment_assisted_access_grants')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM employment_assisted_sessions')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM employment_candidate_access_events')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM employment_candidate_contacts')), 'candidate phone/email contact records must be erased before the identity');
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM mrai_executions')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM core_v2_inbound_events')), 'Core inbound payloads must be erased');
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM core_v2_approvals')), 'Core approvals must be erased');
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM core_v2_tasks')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM core_v2_journeys')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM core_v2_whatsapp_actor_links')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM core_v2_whatsapp_actor_link_invitations')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM mrai_personal_memories')), 'personal vault facts must be erased');
  assert.ok(db.calls.some(x => x.sql.includes('UPDATE mrai_memory_consents')), 'personal vault consent must be revoked');
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM mrai_google_accounts')));
  assert.ok(db.calls.some(x => x.sql.includes('UPDATE restaurant_orders')));
  assert.ok(db.calls.some(x => x.sql.includes('UPDATE restaurant_menus') && x.sql.includes('PAUSED')));
  assert.ok(db.calls.some(x => x.sql.includes('UPDATE employment_employers')));
  assert.ok(db.calls.some(x => x.sql.includes('UPDATE employment_employer_registration_requests')));
  assert.ok(db.calls.some(x => x.sql.includes('UPDATE employment_employer_access_tokens')));
});

test('account erasure reports unconfirmed Google revocation while deleting local credentials', async () => {
  const db = database();
  const result = await erasePersonalAccount({
    env: { DB: db, USERS_KV: kv(), SESSIONS_KV: kv(), EXECUTION_DATA_ENCRYPTION_KEY: 'test-core-erasure-key-at-least-32-characters-long' },
    waId: '27820000000',
    googleOAuth: {
      async revoke() { throw new Error('Google unavailable'); }
    }
  });
  assert.equal(result.success, true);
  assert.equal(result.status, 'ERASED_GOOGLE_REVOCATION_UNCONFIRMED');
  assert.equal(result.googleRevocationUnconfirmed, 1);
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM mrai_google_accounts')));
});


test('account erasure fails closed when the personal-vault encryption key is unavailable', async () => {
  const db = database();
  const result = await erasePersonalAccount({
    env: { DB: db, USERS_KV: kv(), SESSIONS_KV: kv() },
    waId: '27820000000'
  });
  assert.deepEqual(result, { success: false, status: 'ERASURE_MEMORY_KEY_UNAVAILABLE' });
  assert.equal(db.calls.length, 0, 'no partial deletion may begin without the key needed to erase encrypted memory');
});
