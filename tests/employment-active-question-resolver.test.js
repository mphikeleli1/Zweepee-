import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_EMPLOYMENT_STEPS,
  EDUCATION_UPDATE_QUESTION,
  getActiveEmploymentQuestion,
  getJobSeekerCurrentQuestion,
  getWorkHistoryInterviewQuestion,
  getWorkHistoryQuestions
} from '../src/employment/jobOnboarding.js';

function realisticWorkHistoryState() {
  const state = {
    step: 'WORK_HISTORY_INTERVIEW',
    seekerType: 'GENERAL',
    isPaused: false,
    data: {
      targetRole: 'Store Manager',
      workHistoryInterview: {
        index: 20,
        answers: {
          employerAndTitle: 'Bexzone FMCG wholesaler — Store Manager',
          dates: '2019–2022',
          teamAndLeadership: 'Led 9 employees'
        }
      }
    }
  };
  state.data.workHistoryInterview.questions = getWorkHistoryQuestions(state);
  assert.ok(state.data.workHistoryInterview.questions.length > 20,
    'the realistic Store Manager bank must contain the selected mid-interview question');
  return state;
}

test('every active employment step resolves to its expected display question', () => {
  const failures = [];

  for (const step of ACTIVE_EMPLOYMENT_STEPS) {
    let state = { step, seekerType: 'GENERAL', data: {} };
    let expected;

    if (step === 'WORK_HISTORY_INTERVIEW') {
      state = realisticWorkHistoryState();
      expected = getWorkHistoryInterviewQuestion(state);
    } else if (step === 'EDUCATION_UPDATE') {
      expected = EDUCATION_UPDATE_QUESTION;
    } else if (step === 'CV_REPAIR_TARGET_ROLE') {
      expected = getJobSeekerCurrentQuestion('TARGET_ROLE');
    } else if (step === 'CV_REPAIR_EXPERIENCE_SKILLS') {
      expected = getJobSeekerCurrentQuestion('EXPERIENCE_SKILLS');
    } else {
      expected = getJobSeekerCurrentQuestion(step);
    }

    const actual = getActiveEmploymentQuestion(state);
    if (typeof expected !== 'string' || !expected.trim() || actual !== expected) {
      failures.push({ step, expected, actual });
    }
  }

  assert.equal(ACTIVE_EMPLOYMENT_STEPS.length, 44,
    'the audited inventory currently contains 40 QUESTIONS keys and four special states');
  assert.equal(new Set(ACTIVE_EMPLOYMENT_STEPS).size, ACTIVE_EMPLOYMENT_STEPS.length,
    'the inventory must not contain duplicate steps');
  assert.deepEqual(failures, []);
});

test('the resolver and work-history display helper return identical full prompts for a realistic saved interview', () => {
  const state = realisticWorkHistoryState();
  assert.equal(
    getActiveEmploymentQuestion(state),
    getWorkHistoryInterviewQuestion(state),
    'classifier context must equal the exact question rendered by the work-history display helper'
  );
});

test('special employment steps resolve to their exact display-source constants', () => {
  assert.equal(
    getActiveEmploymentQuestion({ step: 'EDUCATION_UPDATE', data: {} }),
    EDUCATION_UPDATE_QUESTION
  );
  assert.equal(
    getActiveEmploymentQuestion({ step: 'CV_REPAIR_TARGET_ROLE', data: {} }),
    getJobSeekerCurrentQuestion('TARGET_ROLE')
  );
  assert.equal(
    getActiveEmploymentQuestion({ step: 'CV_REPAIR_EXPERIENCE_SKILLS', data: {} }),
    getJobSeekerCurrentQuestion('EXPERIENCE_SKILLS')
  );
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
