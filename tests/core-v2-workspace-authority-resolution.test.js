import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1OrganizationAuthorityStore } from '../src/core/organizations/d1OrganizationAuthorityStore.js';

function createDb({ organizationStatus = 'ACTIVE', membershipStatus = 'ACTIVE', organizationId = 'org-1' } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              calls.push({ sql, values });
              if (!sql.includes('FROM core_v2_organizations') ||
                  !sql.includes('JOIN core_v2_memberships')) return null;
              if (values[0] !== organizationId || values[1] !== 'actor-1' ||
                  organizationStatus !== 'ACTIVE' || membershipStatus !== 'ACTIVE') return null;
              return { organization_id: organizationId };
            }
          };
        }
      };
    },
    batch() { return Promise.resolve([]); }
  };
}

test('workspace authority resolves only an active organisation with active actor membership', async () => {
  const db = createDb();
  const store = createD1OrganizationAuthorityStore(db);
  const result = await store.resolveWorkspaceAuthorityContext({
    actorId: 'actor-1', workspaceId: 'org-1'
  });
  assert.deepEqual(result, {
    actorId: 'actor-1', workspaceId: 'org-1',
    organizationId: 'org-1', businessId: null
  });
  assert.equal(db.calls.length, 1);
});

test('workspace authority rejects a non-member or suspended organisation', async () => {
  for (const options of [
    { membershipStatus: 'SUSPENDED' },
    { organizationStatus: 'SUSPENDED' }
  ]) {
    const db = createDb(options);
    const result = await createD1OrganizationAuthorityStore(db)
      .resolveWorkspaceAuthorityContext({ actorId: 'actor-1', workspaceId: 'org-1' });
    assert.equal(result, null);
  }
});

test('workspace authority rejects invalid or mismatched workspace claims before lookup', async () => {
  const db = createDb();
  const store = createD1OrganizationAuthorityStore(db);
  assert.equal(await store.resolveWorkspaceAuthorityContext({
    actorId: '', workspaceId: 'org-1'
  }), null);
  assert.equal(await store.resolveWorkspaceAuthorityContext({
    actorId: 'actor-1', workspaceId: 'different-org'
  }), null);
  assert.equal(db.calls.length, 1);
});

test('workspace authority fails closed when the membership store is unavailable', async () => {
  const db = { prepare() { throw new Error('database unavailable'); }, batch() { return Promise.resolve([]); } };
  const result = await createD1OrganizationAuthorityStore(db)
    .resolveWorkspaceAuthorityContext({ actorId: 'actor-1', workspaceId: 'org-1' });
  assert.equal(result, null);
});
