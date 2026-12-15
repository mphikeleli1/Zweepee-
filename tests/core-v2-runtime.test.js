import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreV2Runtime } from '../src/core/runtime.js';

test('Core 2.0 runtime composes isolated D1 stores and employment task adapters', () => {
  const db = {
    prepare() { return {}; },
    batch() { return Promise.resolve([]); }
  };
  const runtime = createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } } }
  });
  assert.equal(typeof runtime.coordinateInbound, 'function');
  assert.equal(typeof runtime.journeyStore.listByActor, 'function');
  assert.equal(typeof runtime.taskStore.createBatch, 'function');
  assert.equal(runtime.capabilityRegistry.getByIntent('JOB_SEEKING').capabilityId, 'employment.candidate');
  assert.equal(runtime.capabilityRegistry.getByIntent('CV_REQUEST').capabilityId, 'employment.cv');
});

test('Core 2.0 runtime refuses to start without isolated D1 and AI bindings', () => {
  assert.throws(() => createCoreV2Runtime({ env: {} }), /isolated D1/);
  assert.throws(() => createCoreV2Runtime({
    env: { DB: { prepare() {}, batch() {} } }
  }), /Workers AI/);
});
