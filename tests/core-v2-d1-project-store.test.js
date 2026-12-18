import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1ProjectStore } from '../src/core/projects/d1ProjectStore.js';
import { createProjectRecord, applyProjectCommand } from '../src/core/projects/projectDomain.js';
import { encryptCoreRecord } from '../src/core/persistence/encryptedRecord.js';

const KEY = 'test-only-core-record-encryption-key-123456';
const makeProject = (overrides = {}) => createProjectRecord({
  projectId: 'project-1', workspaceId: 'workspace-1', ownerActorId: 'actor-1',
  profileId: 'geology_geoscience_practice', name: 'Exploration programme',
  objective: 'Coordinate the exploration work', now: 100, ...overrides
}).project;
const rowFor = async (record) => ({
  project_id: record.projectId, workspace_id: record.workspaceId,
  owner_actor_id: record.ownerActorId, status: record.status, version: record.version,
  record_json: await encryptCoreRecord(record, KEY, {
    table: 'core_v2_projects', actorId: record.ownerActorId,
    recordId: record.projectId, version: record.version, status: record.status
  }),
  created_at: record.createdAt, updated_at: record.updatedAt
});
function fakeDb({ changes = 1, row = null, rows = [] } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return { bind(...values) {
        return {
          async run() { calls.push({ sql, values }); return { meta: { changes } }; },
          async first() { calls.push({ sql, values }); return row; },
          async all() { calls.push({ sql, values }); return { results: rows }; }
        };
      }};
    }
  };
}

test('D1 project store inserts only encrypted, valid owner-scoped project records', async () => {
  const db = fakeDb();
  const store = createD1ProjectStore(db, { encryptionSecret: KEY });
  assert.equal(await store.insert(makeProject()), true);
  assert.match(db.calls[0].sql, /INSERT INTO core_v2_projects/);
  assert.ok(db.calls[0].values[5].startsWith('core:v2:'));
  assert.notEqual(db.calls[0].values[5], JSON.stringify(makeProject()));
  assert.equal(await createD1ProjectStore(fakeDb({ changes: 0 }), { encryptionSecret: KEY }).insert(makeProject()), false);
});

test('D1 project store reads only the matching owner and authenticated row identity', async () => {
  const project = makeProject();
  const row = await rowFor(project);
  assert.deepEqual(await createD1ProjectStore(fakeDb({ row }), { encryptionSecret: KEY }).get('actor-1', 'project-1'), project);
  const wrongOwner = await createD1ProjectStore(fakeDb({ row: { ...row, owner_actor_id: 'actor-2' } }), { encryptionSecret: KEY }).get('actor-1', 'project-1');
  assert.equal(wrongOwner, null);
  const tampered = await createD1ProjectStore(fakeDb({ row: { ...row, version: 2 } }), { encryptionSecret: KEY }).get('actor-1', 'project-1');
  assert.equal(tampered, null);
});

test('D1 project list filters corrupt and unauthenticated records', async () => {
  const project = makeProject();
  const row = await rowFor(project);
  const records = await createD1ProjectStore(fakeDb({ rows: [row, { ...row, project_id: 'tampered' }] }), { encryptionSecret: KEY }).listByOwner('actor-1');
  assert.deepEqual(records, [project]);
});

test('D1 project compare-and-swap requires the exact owner, project and next version', async () => {
  const project = makeProject();
  const changed = await applyProjectCommand({
    project,
    command: { commandId: 'activate-1', expectedVersion: 1, type: 'PROJECT_ACTIVATE' },
    context: { actorId: 'actor-1', authorize: async () => true }, now: 200
  });
  assert.equal(changed.ok, true);
  const db = fakeDb({ changes: 1 });
  const store = createD1ProjectStore(db, { encryptionSecret: KEY });
  assert.equal(await store.compareAndSwap('actor-1', 'project-1', 1, changed.project), true);
  assert.match(db.calls[0].sql, /version = \?/);
  assert.deepEqual(db.calls[0].values.slice(-3), ['actor-1', 'project-1', 1]);
  assert.equal(await store.compareAndSwap('actor-2', 'project-1', 1, changed.project), false);
  assert.equal(await store.compareAndSwap('actor-1', 'project-1', 2, changed.project), false);
});

test('D1 project store requires a strong encryption key', () => {
  assert.throws(() => createD1ProjectStore(fakeDb(), { encryptionSecret: 'short' }), /encryption key/);
});
