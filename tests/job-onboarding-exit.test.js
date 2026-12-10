import test from 'node:test';
import assert from 'node:assert/strict';
import { JobSeekerOnboardingEngine } from '../src/employment/jobOnboarding.js';

test('pause and cancel preserve job profile and allow the user to leave onboarding', async () => {
  const store = new Map();
  const kv = {
    get: async (key) => store.get(key) ?? null,
    put: async (key, value) => { store.set(key, value); },
    delete: async (key) => { store.delete(key); }
  };
  const engine = new JobSeekerOnboardingEngine(kv);
  await engine.saveOnboardingState('27820000000', {
    step: 'TARGET_ROLE', data: { intent: 'retail work', workWeekends: true }
  });

  const paused = await engine.handleJobSeekerMessage('27820000000', 'CANCEL');
  assert.match(paused.text, /saved and paused/i);
  const state = await engine.getOnboardingState('27820000000');
  assert.equal(state.step, 'TARGET_ROLE');
  assert.equal(state.isPaused, true);
  assert.equal(state.data.intent, 'retail work');
  assert.equal(state.data.workWeekends, true);

  const resumed = await engine.handleJobSeekerMessage('27820000000', 'RESUME');
  assert.match(resumed.text, /Which specific job titles/i);
  assert.equal((await engine.getOnboardingState('27820000000')).isPaused, false);
});
