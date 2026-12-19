import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1ProjectWorkspaceAuthority } from '../src/core/projects/d1ProjectWorkspaceAuthority.js';

function fakeDb({ permission = true, business = true, binding = null, workspaceOwned = true } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              calls.push({ sql, values, kind: 'first' });
              if (sql.includes('FROM core_v2_projects')) return workspaceOwned
                ? { project_count: 2, owner_count: 1, owner_actor_id: 'actor-1' }
                : { project_count: 1, owner_count: 2, owner_actor_id: 'someone-else' };
              if (sql.includes('FROM core_v2_businesses')) return business ? { business_id: values[0] } : null;
              if (sql.includes('FROM core_v2_project_workspace_authority')) {
                if (!binding) return null;
                return { workspace_id: values[1], organization_id: 'org-1', business_id: null };
              }
              if (sql.includes('FROM core_v2_authority_grants')) {
                return permission ? { max_amount_minor: null, currency: null } : null;
              }
              return null;
            },
            async all() { return { results: permission ? [{ max_amount_minor: null, currency: null }] : [] }; },
            async run() { calls.push({ sql, values, kind: 'run' }); return { meta: { changes: 1 } }; }
          };
        }
      };
    },
    async batch() { return []; }
  };
}

test('workspace binding requires organisation.manage authority and is insert-only', async () => {
  const deniedDb = fakeDb({ permission: false });
  const denied = await createD1ProjectWorkspaceAuthority(deniedDb).bindWorkspace({
    actorId: 'actor-1', workspaceId: 'workspace-1', organizationId: 'org-1', now: 100
  });
  assert.equal(denied.code, 'PROJECT_WORKSPACE_BINDING_NOT_AUTHORIZED');
  assert.equal(deniedDb.calls.some((call) => call.kind === 'run'), false);

  const db = fakeDb();
  const bound = await createD1ProjectWorkspaceAuthority(db).bindWorkspace({
    actorId: 'actor-1', workspaceId: 'workspace-1', organizationId: 'org-1', now: 100
  });
  assert.equal(bound.ok, true);
  assert.equal(db.calls.some((call) => call.kind === 'run'), true);
  assert.match(db.calls.find((call) => call.kind === 'run').sql, /INSERT INTO core_v2_project_workspace_authority/);
});

test('business-scoped workspace binding rejects a business outside the organisation', async () => {
  const db = fakeDb({ business: false });
  const result = await createD1ProjectWorkspaceAuthority(db).bindWorkspace({
    actorId: 'actor-1', workspaceId: 'workspace-1', organizationId: 'org-1',
    businessId: 'business-9', now: 100
  });
  assert.equal(result.code, 'PROJECT_WORKSPACE_BUSINESS_INVALID');
  assert.equal(db.calls.some((call) => call.kind === 'run'), false);
});

test('workspace resolution requires an active organisation member and returns only stored binding', async () => {
  const db = fakeDb({ binding: true });
  const resolver = createD1ProjectWorkspaceAuthority(db);
  const result = await resolver.resolveWorkspaceAuthorityContext({
    actorId: 'actor-1', workspaceId: 'workspace-1'
  });
  assert.deepEqual(result, {
    actorId: 'actor-1', workspaceId: 'workspace-1',
    organizationId: 'org-1', businessId: null
  });
  const query = db.calls.find((call) => call.sql.includes('FROM core_v2_project_workspace_authority'));
  assert.match(query.sql, /JOIN core_v2_memberships/);
  assert.match(query.sql, /m.status = 'ACTIVE'/);
  assert.match(query.sql, /o.status = 'ACTIVE'/);
});

test('invalid IDs fail closed without querying D1', async () => {
  const db = fakeDb();
  const resolver = createD1ProjectWorkspaceAuthority(db);
  assert.equal(await resolver.resolveWorkspaceAuthorityContext({
    actorId: 'actor-1', workspaceId: 'x'.repeat(129)
  }), null);
  assert.equal(db.calls.length, 0);
});


test('workspace binding rejects an unknown workspace or one shared with another owner', async () => {
  const db = fakeDb({ workspaceOwned: false });
  const result = await createD1ProjectWorkspaceAuthority(db).bindWorkspace({
    actorId: 'actor-1', workspaceId: 'workspace-1', organizationId: 'org-1', now: 100
  });
  assert.equal(result.code, 'PROJECT_WORKSPACE_OWNER_MISMATCH');
  assert.equal(db.calls.some((call) => call.kind === 'run'), false);
});
