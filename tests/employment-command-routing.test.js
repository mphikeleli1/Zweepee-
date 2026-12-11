import test from 'node:test';
import assert from 'node:assert/strict';
import { isJobSearchCommand } from '../src/employment/commands.js';

test('natural job-search requests reuse the saved candidate profile', () => {
  for (const command of [
    'Find job', 'find jobs', 'Find me a job', 'find me job', 'jobs',
    'job seeker', 'looking for work', 'I need work', 'I need a job',
    'need work', 'find me work', 'help me find work', 'help me find a job',
    "I'm looking for work", 'I am looking for work', 'I need work!'
  ]) assert.equal(isJobSearchCommand(command), true, command);
});

test('unrelated messages do not start a job search', () => {
  for (const message of ['I need help with my CV', 'pause job search', 'what jobs are saved in my profile?']) {
    assert.equal(isJobSearchCommand(message), false, message);
  }
});
