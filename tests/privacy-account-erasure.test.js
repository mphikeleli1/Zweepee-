import test from 'node:test';
import assert from 'node:assert/strict';
import { erasePersonalAccount, createAccountErasureApproval, isAccountErasureApprovalValid, ACCOUNT_ERASURE_APPROVAL_TTL_MS } from '../src/privacy/accountErasure.js';
import { reserveActionApproval } from '../src/lib/approvalLedger.js';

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
    approvalLock: null,\n    approvalTombstones: new Map(),
    prepare(sql) {
      const statement = {
        sql, args: [],
        bind(...args) { this.args = args; return this; },
        async first() {
          if (this.sql.includes('SELECT candidate_id, profile_json')) {
            return { candidate_id: 'candidate_27820000000', profile_json: JSON.stringify({ resumeObjectKey: 'legacy-cv-key' }) };
          }
          if (this.sql.includes('DELETE FROM mrai_action_approval_locks')) {
            const [userId, approvalId, domain, action, resourceId, now, payloadHash] = this.args;
            const lock = db.approvalLock;
            if (lock && lock.userId === userId && lock.approvalId === approvalId &&
                lock.domain === domain && lock.action === action && lock.resourceId === resourceId &&
                lock.expiresAt > now && (!payloadHash || lock.payloadHash === payloadHash)) {
              db.approvalLock = null;
              return { approval_id: lock.approvalId, domain: lock.domain, action: lock.action,
                resource_id: lock.resourceId, payload_hash: lock.payloadHash, expires_at: lock.expiresAt };
            }
          }
          return null;
        },
        async all() { return { results: [{ user_id: '27820000000', email: 'person@example.com' }] }; },
        async run() {
          if (this.sql.includes('INSERT INTO mrai_action_approval_locks')) {
            const [userId, approvalId, domain, action, resourceId, payloadHash, expiresAt] = this.args;
            db.approvalLock = { userId, approvalId, domain, action, resourceId, payloadHash, expiresAt };
            return { meta: { changes: 1 } };
          }
          calls.push({ sql: this.sql, args: this.args });
          return { success: true, meta: { changes: 1 } };
        }
      };
      return statement;
    },
    async batch(statements) {
      const ledgerOnly = statements.every(statement =>
        statement.sql.includes('mrai_action_approval_locks') ||
        statement.sql.includes('mrai_action_approval_tombstones')
      );
      if (!ledgerOnly) calls.push(...statements.map(statement => ({ sql: statement.sql, args: statement.args })));
      const results = [];
      for (const statement of statements) {
        const { sql, args } = statement;
        let changed = 0;
        if (sql.includes('INSERT INTO mrai_action_approval_locks')) {
          const [userId, approvalId, domain, action, resourceId, payloadHash, expiresAt] = args;
          const existing = db.approvalLock;
          if (!existing || (existing.userId === userId && existing.approvalId === approvalId &&
              existing.domain === domain && existing.action === action &&
              existing.resourceId === resourceId && existing.payloadHash === payloadHash &&
              existing.expiresAt === expiresAt)) {
            db.approvalLock = { userId, approvalId, domain, action, resourceId, payloadHash, expiresAt };
            changed = 1;
          }
        } else if (sql.includes('INSERT INTO mrai_action_approval_tombstones') &&
                   typeof args[0] === 'string') {
          const [terminalState, terminalAt, userId, approvalId, domain, action, resourceId, payloadHash] = args;
          const lock = db.approvalLock;
          if (lock && lock.userId === userId && lock.approvalId === approvalId &&
              lock.domain === domain && lock.action === action &&
              lock.resourceId === resourceId && lock.payloadHash === payloadHash &&
              !db.approvalTombstones.has(approvalId)) {
            db.approvalTombstones.set(approvalId, { userId, approvalId, domain, action, resourceId, payloadHash, terminalState, terminalAt });
            changed = 1;
          }
        } else if (sql.includes('DELETE FROM mrai_action_approval_locks') &&
                   sql.includes('EXISTS (') && sql.includes('mrai_action_approval_tombstones')) {
          const [userId, approvalId, domain, action, resourceId, payloadHash, ...rest] = args;
          const terminalState = rest[rest.length - 2];
          const terminalAt = rest[rest.length - 1];
          const lock = db.approvalLock;
          const tombstone = db.approvalTombstones.get(approvalId);
          if (lock && tombstone && lock.userId === userId && lock.approvalId === approvalId &&
              lock.domain === domain && lock.action === action &&
              lock.resourceId === resourceId && lock.payloadHash === payloadHash &&
              tombstone.terminalState === terminalState && tombstone.terminalAt === terminalAt) {
            db.approvalLock = null;
            changed = 1;
          }
        }
        results.push({ meta: { changes: changed } });
      }
      return results;
    }
  };
  return db;
}

async function reserveErasure(db, waId) {
  const approval = await createAccountErasureApproval(waId);
  const reserved = await reserveActionApproval(db, {
    userId: waId, approvalId: approval.approvalId, domain: 'PRIVACY',
    action: 'ERASE_PERSONAL_ACCOUNT', resourceId: approval.actorId,
    payloadHash: approval.payloadHash, expiresAt: approval.expiresAt
  });
  assert.equal(reserved, true);
  return approval;
}

test('account erasure confirmation is action-bound, actor-bound, versioned and expires after ten minutes', async () => {
  const now = 1_800_000_000_000;
  const approval = await createAccountErasureApproval('27820000000', now);
  assert.equal(approval.action, 'ERASE_PERSONAL_ACCOUNT');
  assert.equal(approval.scopeVersion, 1);
  assert.equal(approval.expiresAt, now + ACCOUNT_ERASURE_APPROVAL_TTL_MS);
  assert.equal(await isAccountErasureApprovalValid(approval, now, '27820000000'), true);
  assert.equal(await isAccountErasureApprovalValid(approval, approval.expiresAt, '27820000000'), false);
  assert.equal(await isAccountErasureApprovalValid(approval, now, '27820000001'), false);
  assert.equal(await isAccountErasureApprovalValid({ ...approval, action: 'SUBMIT_JOB_APPLICATION' }, now), false);
  assert.equal(await isAccountErasureApprovalValid({ ...approval, expiresAt: now + ACCOUNT_ERASURE_APPROVAL_TTL_MS + 1 }, now), false);
  assert.equal(await isAccountErasureApprovalValid(true, now), false);
});

test('account erasure refuses a mismatched central action approval before deleting anything', async () => {
  const db = database();
  const approval = await createAccountErasureApproval('27820000000');
  await reserveActionApproval(db, {
    userId: '27820000000', approvalId: approval.approvalId, domain: 'PRIVACY',
    action: 'SUBMIT_JOB_APPLICATION', resourceId: approval.actorId,
    payloadHash: approval.payloadHash, expiresAt: approval.expiresAt
  });
  const result = await erasePersonalAccount({
    env: { DB: db, USERS_KV: kv(), SESSIONS_KV: kv() },
    waId: '27820000000', approval
  });
  assert.equal(result.success, false);
  assert.equal(result.status, 'ERASURE_APPROVAL_NOT_FOUND');
  assert.equal(db.calls.length, 0);
});

test('account erasure removes profile/session/business keys, CV objects, employment and execution data', async () => {
  const users = kv({
    'users:27820000000': JSON.stringify({ name: 'Test', jobProfile: { resumeObjectKey: 'legacy-cv-key' } }),
    'bizprofile:27820000000': '{}',
    'ledger:27820000000': '{}',
    'job-resumes/abc/old.pdf': 'old'
  });
  const sessions = kv({ 'session:27820000000': '{}', 'interpretations:27820000000': '[]' });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('27820000000'));
  const ownerHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const resumes = kv({ ['job-resumes/' + ownerHash + '/one.pdf']: 'one', 'job-resumes/hash-two/two.pdf': 'two' });
  const db = database();
  const approval = await reserveErasure(db, '27820000000');
  const revoked = [];
  const result = await erasePersonalAccount({
    env: { DB: db, USERS_KV: users, SESSIONS_KV: sessions, RESUMES_KV: resumes },
    waId: '27820000000',
    approval,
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
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM employment_candidates')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM mrai_executions')));
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM mrai_google_accounts')));
  assert.ok(db.calls.some(x => x.sql.includes('UPDATE restaurant_orders')));
  assert.ok(db.calls.some(x => x.sql.includes('UPDATE restaurant_menus') && x.sql.includes('PAUSED')));
  assert.equal(db.calls.some(x => x.sql.includes('DELETE FROM mrai_action_approval_locks')), false,
    'account erasure must not bulk-delete a different approval reserved after the erasure approval was consumed');
  assert.ok(db.calls.some(x => x.sql.includes('UPDATE employment_employers')));
  assert.ok(db.calls.some(x => x.sql.includes('UPDATE employment_employer_registration_requests')));
  assert.ok(db.calls.some(x => x.sql.includes('UPDATE employment_employer_access_tokens')));
});

test('account erasure reports unconfirmed Google revocation while deleting local credentials', async () => {
  const db = database();
  const approval = await reserveErasure(db, '27820000000');
  const result = await erasePersonalAccount({
    env: { DB: db, USERS_KV: kv(), SESSIONS_KV: kv() },
    waId: '27820000000',
    approval,
    googleOAuth: {
      async revoke() { throw new Error('Google unavailable'); }
    }
  });
  assert.equal(result.success, true);
  assert.equal(result.status, 'ERASED_GOOGLE_REVOCATION_UNCONFIRMED');
  assert.equal(result.googleRevocationUnconfirmed, 1);
  assert.ok(db.calls.some(x => x.sql.includes('DELETE FROM mrai_google_accounts')));
});
