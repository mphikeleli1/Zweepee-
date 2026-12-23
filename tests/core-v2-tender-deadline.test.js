import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTenderDeadline } from '../src/core/procurement/tenderDeadline.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-23T12:00:00.000Z');

test('marks a source deadline already passed without treating it as live', () => {
  assert.equal(assessTenderDeadline('2026-12-23T11:59:59.000Z', NOW).state,
    'SOURCE_DEADLINE_PASSED');
});

test('flags a source deadline within seven days', () => {
  assert.equal(assessTenderDeadline(new Date(NOW + 3 * DAY).toISOString(), NOW).state,
    'SOURCE_DEADLINE_WITHIN_SEVEN_DAYS');
});

test('does not flag a deadline more than seven days away', () => {
  assert.equal(assessTenderDeadline(new Date(NOW + 8 * DAY).toISOString(), NOW).state,
    'SOURCE_DEADLINE_MORE_THAN_SEVEN_DAYS');
});

test('missing and invalid source deadlines remain unconfirmed', () => {
  assert.equal(assessTenderDeadline(null, NOW).state, 'DEADLINE_NOT_CONFIRMED');
  assert.equal(assessTenderDeadline('not-a-date', NOW).state, 'DEADLINE_NOT_CONFIRMED');
});
