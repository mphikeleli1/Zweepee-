import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1ProjectApplicationService } from '../src/core/projects/d1ProjectApplicationService.js';

const KEY = 'test-only-project-application-encryption-key';

test('project application service requires a trusted workspace authority resolver', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  assert.throws(() => createD1ProjectApplicationService({
    db,
    encryptionSecret: KEY
  }), /trusted workspace authority resolver/);
});

test('project application service rejects invalid input before reading project state', async () => {
  let reads = 0;
  const db = {
    prepare() {
      return {
        bind() {
          return {
            async first() { reads += 1; return null; },
            async all() { return { results: [] }; }
          };
        }
      };
    },
    batch() { return Promise.resolve([]); }
  };
  const service = createD1ProjectApplicationService({
    db,
    encryptionSecret: KEY,
    resolveWorkspaceAuthorityContext: async () => null,
    now: () => 100
  });
  const result = await service.applyCommand({ actorId: 'actor-1', projectId: '', command: {} });
  assert.deepEqual(result, { ok: false, code: 'PROJECT_APPLICATION_INPUT_INVALID' });
  assert.equal(reads, 0);
});

test('project application service does not expose or mutate a project that cannot be found', async () => {
  let resolverCalls = 0;
  const db = {
    prepare() {
      return {
        bind() {
          return {
            async first() { return null; },
            async all() { return { results: [] }; }
          };
        }
      };
    },
    batch() { return Promise.resolve([]); }
  };
  const service = createD1ProjectApplicationService({
    db,
    encryptionSecret: KEY,
    resolveWorkspaceAuthorityContext: async () => {
      resolverCalls += 1;
      return null;
    },
    now: () => 100
  });
  const result = await service.applyCommand({
    actorId: 'actor-1',
    projectId: 'project-1',
    command: { commandId: 'command-1', expectedVersion: 1, type: 'PROJECT_ACTIVATE' }
  });
  assert.deepEqual(result, { ok: false, code: 'PROJECT_NOT_FOUND' });
  assert.equal(resolverCalls, 0);
});
