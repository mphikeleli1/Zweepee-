import test from 'node:test';
import assert from 'node:assert/strict';
import { JobSeekerOnboardingEngine } from '../src/employment/jobOnboarding.js';

async function interviewAt(field, nextField, role = 'Store Manager') {
  const engine = new JobSeekerOnboardingEngine();
  await engine.saveOnboardingState('test-candidate', {
    step: 'WORK_HISTORY_INTERVIEW',
    data: {
      targetRole: role,
      workHistoryInterview: {
        index: 0,
        answers: {},
        questions: [
          { field, prompt: 'Test question?' },
          { field: nextField, prompt: 'Next question?' }
        ]
      }
    }
  });
  return engine;
}

test('short classification answers do not create generic example questions', async () => {
  const engine = await interviewAt('workArrangement', 'industryAndEnvironment');
  const result = await engine.handleJobSeekerMessage('test-candidate', 'Permanent');
  assert.match(result.text, /Next question\?/);
  assert.doesNotMatch(result.text, /give one real example/i);
});

test('a broad retail responsibility answer is broken into a guided stock probe', async () => {
  const engine = await interviewAt('teamAndLeadership', 'salesTargets');
  const result = await engine.handleJobSeekerMessage(
    'test-candidate',
    'I supervised stock, checked HR issues and tracked daily sales.'
  );
  assert.match(result.text, /You mentioned stock, HR and sales/i);
  assert.match(result.text, /Starting with stock/i);
  assert.match(result.text, /Reply YES or NO/i);
});
