import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1OrganizationAuthorityStore } from '../src/core/organizations/d1OrganizationAuthorityStore.js';

function fakeDb({ permissions = [], changes = 1, membership = null } = {}) {
  const calls = [];
  return {
    calls,
    async batch(statements) {
      calls.push({ kind: 'batch', sql: statements.map(item => item.sql || ''), values: statements.map(item => item.values || []) });
      return statements.map(() => ({ meta: { changes } }));
    },
    prepare(sql) {
      return {
        bind(...values) {
          return {
            sql,
            async run() { calls.push({ kind: 'run', sql, values }); return { meta: { changes } }; },
            async all() { calls.push({ kind: 'all', sql, values }); return { results: permissions }; },
            async first() { calls.push({ kind: 'first', sql, values }); return membership; }
          };
        }
      };
    }
  };
}

test('organisation creation atomically creates the organisation, owner membership and explicit admin grants', async () => {
  const db = fakeDb();
  const store = createD1OrganizationAuthorityStore(db);
  const result = await store.createOrganization({
    organizationId: 'org-1', organizationType: 'BUSINESS', displayName: 'Example Group',
    ownerActorId: 'actor-owner', membershipId: 'member-owner',
    grantIds: ['g1','g2','g3','g4','g5','g6'], now: 100
  });
  assert.deepEqual(result, { ok: true, organizationId: 'org-1', membershipId: 'member-owner' });
  assert.equal(db.calls[0].kind, 'batch');
  assert.equal(db.calls[0].sql.length, 8);
  assert.match(db.calls[0].sql[0], /core_v2_organizations/);
  assert.match(db.calls[0].sql[1], /relationship, status/);
  assert.equal(db.calls[0].sql.filter(sql => /core_v2_authority_grants/.test(sql)).length, 6);
  assert.equal(db.calls[0].values.some(values => values.includes('project.create')), true);
  assert.match(db.calls[0].sql[7], /core_v2_authority_grants/);
});

test('invalid organisation input and duplicate grant identifiers fail before writes', async () => {
  const db = fakeDb();
  const store = createD1OrganizationAuthorityStore(db);
  const base = {
    organizationId: 'org-1', organizationType: 'BUSINESS', displayName: 'Example',
    ownerActorId: 'owner', membershipId: 'member', grantIds: ['x','x','z','q','w'], now: 1
  };
  assert.deepEqual(await store.createOrganization(base), { ok: false, code: 'INVALID_ORGANIZATION_INPUT' });
  assert.equal(db.calls.length, 0);
});

test('role titles do not grant permissions; only explicit actor-scoped grants authorize', async () => {
  const db = fakeDb();
  const store = createD1OrganizationAuthorityStore(db);
  const denied = await store.authorize({
    actorId: 'manager', organizationId: 'org-1', businessId: 'business-1',
    permissionKey: 'invoice.create', now: 100
  });
  assert.deepEqual(denied, { ok: true, allowed: false, code: 'AUTHORITY_NOT_GRANTED' });
  assert.match(db.calls[0].sql, /m\.actor_id = \?/);
  assert.deepEqual(db.calls[0].values.slice(0, 3), ['org-1', 'manager', 'invoice.create']);
});

test('authority checks enforce grant scope, active membership, validity window and organisation status', async () => {
  const db = fakeDb({ permissions: [{ max_amount_minor: null, currency: null }] });
  const store = createD1OrganizationAuthorityStore(db);
  const result = await store.authorize({
    actorId: 'manager', organizationId: 'org-1', businessId: 'business-2',
    permissionKey: 'stock.update', now: 100
  });
  assert.equal(result.allowed, true);
  assert.match(db.calls[0].sql, /m\.status = 'ACTIVE'/);
  assert.match(db.calls[0].sql, /o\.status = 'ACTIVE'/);
  assert.match(db.calls[0].sql, /g\.valid_from <= \?/);
  assert.match(db.calls[0].sql, /g\.valid_until IS NULL OR g\.valid_until > \?/);
  assert.match(db.calls[0].sql, /g\.business_id IS NULL OR g\.business_id = \?/);
});

test('financial authority respects amount caps and currency', async () => {
  const db = fakeDb({ permissions: [{ max_amount_minor: 500000, currency: 'ZAR' }] });
  const store = createD1OrganizationAuthorityStore(db);
  assert.equal((await store.authorize({
    actorId: 'manager', organizationId: 'org-1', businessId: 'b1',
    permissionKey: 'purchase.approve', now: 100, amountMinor: 250000, currency: 'ZAR'
  })).allowed, true);
  db.calls.length = 0;
  db.prepare = (sql) => ({ bind(...values) {
    return { async all() { db.calls.push({ sql, values }); return { results: [{ max_amount_minor: 500000, currency: 'ZAR' }] }; } };
  }});
  assert.equal((await store.authorize({
    actorId: 'manager', organizationId: 'org-1', businessId: 'b1',
    permissionKey: 'purchase.approve', now: 100, amountMinor: 500001, currency: 'ZAR'
  })).allowed, false);
  assert.equal((await store.authorize({
    actorId: 'manager', organizationId: 'org-1', businessId: 'b1',
    permissionKey: 'purchase.approve', now: 100, amountMinor: 100, currency: 'USD'
  })).allowed, false);
});

test('a manager cannot grant authority without the explicit authority.manage permission', async () => {
  const db = fakeDb();
  const store = createD1OrganizationAuthorityStore(db);
  const result = await store.grantAuthority({
    grantId: 'grant-1', membershipId: 'member-1', organizationId: 'org-1',
    businessId: 'business-1', permissionKey: 'invoice.create',
    validFrom: 100, grantedByActorId: 'manager', now: 100
  });
  assert.deepEqual(result, { ok: false, code: 'AUTHORITY_MANAGEMENT_NOT_AUTHORIZED' });
  assert.equal(db.calls.length, 1);
  assert.equal(db.calls[0].kind, 'all');
});

test('temporary grants and bounded financial authority are represented explicitly', async () => {
  const db = fakeDb({ permissions: [{ max_amount_minor: null, currency: null }] });
  const store = createD1OrganizationAuthorityStore(db);
  const result = await store.grantAuthority({
    grantId: 'grant-temp', membershipId: 'member-manager', organizationId: 'org-1',
    businessId: 'branch-1', permissionKey: 'purchase.approve',
    maxAmountMinor: 250000, currency: 'ZAR', validFrom: 100, validUntil: 200,
    grantedByActorId: 'owner', now: 100
  });
  assert.equal(result.ok, true);
  const write = db.calls.find(call => call.kind === 'run');
  assert.match(write.sql, /INSERT INTO core_v2_authority_grants/);
  assert.deepEqual(write.values.slice(1, 7), ['branch-1', 'purchase.approve', 250000, 'ZAR', 100, 200]);
});

test('revocation is scoped to the organisation and requires authority management', async () => {
  const db = fakeDb({ permissions: [{ max_amount_minor: null, currency: null }] });
  const store = createD1OrganizationAuthorityStore(db);
  const result = await store.revokeAuthority({
    grantId: 'grant-1', organizationId: 'org-1', actorId: 'owner', now: 150
  });
  assert.equal(result.ok, true);
  const write = db.calls.find(call => call.kind === 'run');
  assert.match(write.sql, /status = 'REVOKED'/);
  assert.match(write.sql, /organization_id = \?/);
});

test('authority audit stores identifiers and a hash, not raw business details', async () => {
  const db = fakeDb();
  const store = createD1OrganizationAuthorityStore(db);
  const result = await store.recordAudit({
    auditId: 'audit-1', organizationId: 'org-1', businessId: 'b1',
    actorId: 'manager', actionKey: 'invoice.create', targetType: 'INVOICE',
    targetId: 'invoice-9', outcome: 'ALLOWED', detailsHash: 'a'.repeat(64), now: 100
  });
  assert.equal(result.ok, true);
  const write = db.calls[0];
  assert.match(write.sql, /INSERT INTO core_v2_authority_audit/);
  assert.equal(write.values.includes('a'.repeat(64)), true);
  assert.equal(write.values.includes('customer name or invoice contents'), false);
});

test('invalid permissions and unbounded identifiers are rejected', async () => {
  const store = createD1OrganizationAuthorityStore(fakeDb());
  assert.deepEqual(await store.authorize({
    actorId: 'a', organizationId: 'o', permissionKey: '*', now: 1
  }), { ok: false, allowed: false, code: 'INVALID_AUTHORIZATION_REQUEST' });
  assert.deepEqual(await store.authorize({
    actorId: 'a', organizationId: 'o', permissionKey: 'invoice.create', now: -1
  }), { ok: false, allowed: false, code: 'INVALID_AUTHORIZATION_REQUEST' });
});

test('revoking a manager membership also revokes all their active authority grants', async () => {
  const db = fakeDb({
    permissions: [{ max_amount_minor: null, currency: null }],
    membership: { relationship: 'MANAGER', status: 'ACTIVE' }
  });
  const store = createD1OrganizationAuthorityStore(db);
  const result = await store.setMembershipStatus({
    membershipId: 'member-manager', organizationId: 'org-1',
    actorId: 'owner', status: 'REVOKED', now: 200
  });
  assert.deepEqual(result, { ok: true, membershipId: 'member-manager', status: 'REVOKED' });
  const batch = db.calls.find(call => call.kind === 'batch');
  assert.equal(batch.sql.length, 2);
  assert.match(batch.sql[0], /relationship <> 'OWNER'/);
  assert.match(batch.sql[0], /COUNT\(\*\)/);
  assert.ok(batch.sql[1].includes("status IN ('SUSPENDED','REVOKED')"));
});

test('the final active owner cannot suspend or revoke their own membership', async () => {
  const db = fakeDb({
    permissions: [{ max_amount_minor: null, currency: null }],
    membership: { relationship: 'OWNER', status: 'ACTIVE' },
    changes: 0
  });
  const store = createD1OrganizationAuthorityStore(db);
  const result = await store.setMembershipStatus({
    membershipId: 'member-owner', organizationId: 'org-1',
    actorId: 'owner', status: 'REVOKED', now: 200
  });
  assert.deepEqual(result, { ok: false, code: 'MEMBERSHIP_STATUS_CONFLICT' });
  const batch = db.calls.find(call => call.kind === 'batch');
  assert.match(batch.sql[0], /relationship <> 'OWNER'/);
  assert.match(batch.sql[0], /status = 'ACTIVE'/);
});


test('suspending a member also revokes active grants and does not restore them automatically', async () => {
  const db = fakeDb({
    permissions: [{ max_amount_minor: null, currency: null }],
    membership: { relationship: 'EMPLOYEE', status: 'ACTIVE' }
  });
  const store = createD1OrganizationAuthorityStore(db);
  const result = await store.setMembershipStatus({
    membershipId: 'member-admin', organizationId: 'org-1',
    actorId: 'owner', status: 'SUSPENDED', now: 250
  });
  assert.deepEqual(result, { ok: true, membershipId: 'member-admin', status: 'SUSPENDED' });
  const batch = db.calls.find(call => call.kind === 'batch');
  assert.equal(batch.sql.length, 2);
  assert.ok(batch.sql[1].includes("status IN ('SUSPENDED','REVOKED')"));
});
