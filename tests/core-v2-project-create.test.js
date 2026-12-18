import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1ProjectApplicationService } from '../src/core/projects/d1ProjectApplicationService.js';

const KEY = 'test-only-project-create-encryption-key';

function createDb({ allowCreate = true } = {}) {
  const rows = new Map();
  const calls = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              calls.push({ kind: 'first', sql, values });
              if (sql.includes('FROM core_v2_projects') && sql.includes('owner_actor_id = ?')) {
                const [ownerActorId, projectId] = values;
                return rows.get(projectId)?.owner_actor_id === ownerActorId ? rows.get(projectId) : null;
              }
              return null;
            },
            async all() {
              calls.push({ kind: 'all', sql, values });
              if (sql.includes('FROM core_v2_authority_grants')) {
                return { results: allowCreate && values[2] === 'project.create'
                  ? [{ max_amount_minor: null, currency: null }] : [] };
              }
              return { results: [] };
            },
            async run() {
              calls.push({ kind: 'run', sql, values });
              if (sql.includes('INSERT INTO core_v2_projects')) {
                const [projectId, workspaceId, ownerActorId, status, version,
                  record_json, created_at, updated_at] = values;
                if (rows.has(projectId)) return { meta: { changes: 0 } };
                rows.set(projectId, { project_id: projectId, workspace_id: workspaceId,
                  owner_actor_id: ownerActorId, status, version, record_json, created_at, updated_at });
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            }
          };
        }
      };
    },
    async batch() { return []; }
  };
  return { db, calls };
}

function serviceFor(db) {
  return createD1ProjectApplicationService({
    db, encryptionSecret: KEY,
    resolveWorkspaceAuthorityContext: async ({ actorId, workspaceId }) => ({
      actorId, workspaceId, organizationId: 'org-1', businessId: null
    }),
    now: () => 1234
  });
}

const request = {
  actorId: 'actor-1', workspaceId: 'workspace-1', projectId: 'project-1',
  profileId: 'geology_consultancy_practice', name: 'TerraWorks',
  objective: 'Organise geology consultancy operations'
};

test('project creation requires fresh explicit owner confirmation before authority or persistence', async () => {
  const { db, calls } = createDb();
  const result = await serviceFor(db).createProject(request);
  assert.deepEqual(result, { ok: false, code: 'PROJECT_CREATE_OWNER_CONFIRMATION_REQUIRED' });
  assert.equal(calls.length, 0);
});

test('project creation fails closed without the trusted project.create grant', async () => {
  const { db, calls } = createDb({ allowCreate: false });
  const result = await serviceFor(db).createProject({ ...request, ownerConfirmed: true });
  assert.deepEqual(result, { ok: false, code: 'PROJECT_CREATE_NOT_AUTHORIZED' });
  assert.equal(calls.some((call) => call.kind === 'run' && call.sql.includes('INSERT INTO core_v2_projects')), false);
});

test('confirmed, authorised project creation is encrypted and idempotent', async () => {
  const { db, calls } = createDb();
  const service = serviceFor(db);
  const first = await service.createProject({ ...request, ownerConfirmed: true });
  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  assert.equal(first.project.projectId, request.projectId);
  assert.equal(first.project.ownerActorId, request.actorId);
  assert.equal(first.project.status, 'PROPOSED');
  assert.equal(JSON.stringify(first).includes('fingerprint'), false);

  const second = await service.createProject({ ...request, ownerConfirmed: true });
  assert.equal(second.ok, true);
  assert.equal(second.duplicate, true);
  assert.equal(second.project.projectId, request.projectId);
  assert.equal(calls.filter((call) => call.kind === 'run' && call.sql.includes('INSERT INTO core_v2_projects')).length, 1);
});

test('project ID cannot be rebound to a different confirmed request', async () => {
  const { db } = createDb();
  const service = serviceFor(db);
  await service.createProject({ ...request, ownerConfirmed: true });
  const conflict = await service.createProject({
    ...request, name: 'Different practice', ownerConfirmed: true
  });
  assert.deepEqual(conflict, { ok: false, code: 'PROJECT_ID_REUSED' });
});
