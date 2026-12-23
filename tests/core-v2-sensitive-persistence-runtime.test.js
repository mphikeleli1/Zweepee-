import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreV2Runtime } from '../src/core/runtime.js';

function baseEnv(overrides = {}) {
  return {
    CORE_DB: {
      prepare() { return { bind() { return { async first() { return null; }, async all() { return { results: [] }; }, async run() { return { meta: { changes: 0 }; } }; } }; } },
      async batch() { return []; }
    },
    CORE_DB_ISOLATION_CONFIRMED: 'true',
    AI: { async run() { return { response: '{}' }; } },
    ...overrides
  };
}

test('sensitive persistence migration is disabled unless the operator flag is explicitly enabled', async () => {
  const runtime = createCoreV2Runtime({ env: baseEnv() });
  assert.deepEqual(await runtime.migrateSensitivePersistenceBatch(), {
    ok: false, code: 'CORE_RECORD_MIGRATION_NOT_ENABLED'
  });
});

test('sensitive persistence migration requires the configured server-side key ring', async () => {
  const runtime = createCoreV2Runtime({
    env: baseEnv({ CORE_RECORD_MIGRATION_ENABLED: 'true' }),
    assertWriteOwnership: async () => {}
  });
  assert.deepEqual(await runtime.migrateSensitivePersistenceBatch(), {
    ok: false, code: 'CORE_RECORD_ENCRYPTION_KEY_REQUIRED'
  });
});

test('sensitive persistence migration requires the Core ownership fence', async () => {
  const runtime = createCoreV2Runtime({
    env: baseEnv({
      CORE_RECORD_MIGRATION_ENABLED: 'true',
      CORE_RECORD_ENCRYPTION_KEY: 'test-secret-value-that-is-at-least-32-chars',
      CORE_RECORD_ENCRYPTION_KEY_VERSION: 'test-v1'
    })
  });
  assert.deepEqual(await runtime.migrateSensitivePersistenceBatch(), {
    ok: false, code: 'CORE_RECORD_MIGRATION_OWNERSHIP_FENCE_REQUIRED'
  });
});

test('sensitive persistence migration rejects unbounded batch sizes', async () => {
  const runtime = createCoreV2Runtime({
    env: baseEnv({
      CORE_RECORD_MIGRATION_ENABLED: 'true',
      CORE_RECORD_ENCRYPTION_KEY: 'test-secret-value-that-is-at-least-32-chars',
      CORE_RECORD_ENCRYPTION_KEY_VERSION: 'test-v1'
    }),
    assertWriteOwnership: async () => {}
  });
  assert.deepEqual(await runtime.migrateSensitivePersistenceBatch({ limit: 1000 }), {
    ok: false, code: 'CORE_RECORD_MIGRATION_BATCH_LIMIT_INVALID'
  });
});
