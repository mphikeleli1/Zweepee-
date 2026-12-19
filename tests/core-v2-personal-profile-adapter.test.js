import test from 'node:test';
import assert from 'node:assert/strict';
import { createPersonalProfileReadAdapter } from '../src/core/adapters/personalProfileReadAdapter.js';

function setup({ profile = null, operation = 'show my profile', actorId = 'wa:27820000000' } = {}) {
  let task = {
    taskId: 'profile-task-1', actorId, capabilityId: 'profile.personal_details',
    intent: 'PROFILE_MANAGEMENT', status: 'PLANNED', version: 1,
    entities: [{ type: 'operation', value: operation }]
  };
  const taskStore = {
    async get(owner, id) { return owner === actorId && id === task.taskId ? structuredClone(task) : null; },
    async compareAndSwap(owner, id, version, status, next) {
      if (owner !== actorId || id !== task.taskId || task.version !== version || task.status !== status) return false;
      task = structuredClone(next); return true;
    }
  };
  const reads = [];
  const env = { USERS_KV: { async get(key) { reads.push(key); return profile === null ? null : JSON.stringify(profile); } } };
  return { adapter: createPersonalProfileReadAdapter({ taskStore, env }), taskStore, env, reads, get task() { return task; }, actorId };
}

test('Core personal-profile adapter prepares an actor-owned read-only view of safe declared fields', async () => {
  const ctx = setup({ profile: {
    name: 'Busani', address: 'Sandton, Johannesburg', preferredLanguage: 'en',
    preferences: 'Keep answers concise', id_number: 'SECRET-ID', contact: 'SECRET-CONTACT',
    jobProfile: { salary: 'SECRET-SALARY' }
  } });
  const result = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 1234 });
  assert.equal(result.ok, true);
  assert.equal(result.task.status, 'PREPARED');
  assert.equal(result.view.readOnly, true);
  assert.match(result.view.text, /Name: Busani/);
  assert.match(result.view.text, /Location: Sandton, Johannesburg/);
  assert.match(result.view.text, /Preferred language: en/);
  assert.match(result.view.text, /Preferences: Keep answers concise/);
  assert.doesNotMatch(result.view.text, /SECRET-ID|SECRET-CONTACT|SECRET-SALARY/);
  assert.deepEqual(ctx.reads, ['users:' + ctx.actorId]);
});

test('Core personal-profile adapter refuses profile writes and unsupported operations', async () => {
  const ctx = setup({ operation: 'change my name' });
  const result = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 1234 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'PERSONAL_PROFILE_OPERATION_NOT_YET_SUPPORTED');
  assert.deepEqual(ctx.reads, []);
  assert.equal(ctx.task.status, 'PLANNED');
});

test('Core personal-profile adapter enforces actor binding before reading the profile', async () => {
  const ctx = setup();
  const result = await ctx.adapter.start({ actorId: 'wa:27821111111', task: ctx.task, now: 1234 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_PERSONAL_PROFILE_TASK');
  assert.deepEqual(ctx.reads, []);
});

test('Core personal-profile adapter replays only its own prepared read view', async () => {
  const ctx = setup({ profile: { name: 'Busani' } });
  const first = await ctx.adapter.start({ actorId: ctx.actorId, task: ctx.task, now: 1234 });
  const replay = await ctx.adapter.reconcile({ actorId: ctx.actorId, taskId: ctx.task.taskId });
  assert.equal(first.ok, true);
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.equal(replay.view.text, first.view.text);
  assert.deepEqual(ctx.reads, ['users:' + ctx.actorId]);
});
