import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_EMPLOYMENT_STEPS,
  getActiveEmploymentQuestion
} from '../src/employment/jobOnboarding.js';

test('every exported active employment step resolves to its actual question', () => {
  const failures = [];

  for (const step of ACTIVE_EMPLOYMENT_STEPS) {
    const state = {
      step,
      seekerType: 'GENERAL',
      data: {
        workHistoryInterview: {
          index: 0,
          questions: [{ key: 'test', prompt: 'What did you personally do?' }]
        }
      }
    };
    const question = getActiveEmploymentQuestion(state);
    if (typeof question !== 'string' || !question.trim()) {
      failures.push({ step, question });
    }
  }

  assert.equal(ACTIVE_EMPLOYMENT_STEPS.length, 44, 'the audited inventory currently contains 40 QUESTIONS keys and four special states');
  assert.equal(new Set(ACTIVE_EMPLOYMENT_STEPS).size, ACTIVE_EMPLOYMENT_STEPS.length, 'the inventory must not contain duplicate steps');
  assert.deepEqual(failures, []);
});

test('invalid work-history index and unmapped employment step produce distinct warnings', () => {
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    assert.equal(getActiveEmploymentQuestion({
      step: 'WORK_HISTORY_INTERVIEW',
      data: { workHistoryInterview: { index: 9, questions: [{ prompt: 'Only question' }] } }
    }), null);
    assert.equal(getActiveEmploymentQuestion({ step: 'NOT_A_REAL_EMPLOYMENT_STEP', data: {} }), null);
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(warnings.length, 2);
  assert.match(warnings[0][0], /WORK_HISTORY_INTERVIEW index out of bounds/);
  assert.match(warnings[1][0], /unmapped active employment step/);
});
