import test from 'node:test';
import assert from 'node:assert/strict';
import { isJobSearchCommand } from '../src/employment/commands.js';

test('job-search command recognises singular and plural natural forms', () => {
  for (const command of ['Find job', 'find jobs', 'Find me a job', 'find me job', 'jobs', 'job seeker', 'looking for work']) {
    assert.equal(isJobSearchCommand(command), true, command);
  }
});

test('job-search command does not swallow unrelated messages', () => {
  for (const message of ['I need help with my CV', 'pause job search', 'what jobs are saved in my profile?']) {
    assert.equal(isJobSearchCommand(message), false, message);
  }
});
