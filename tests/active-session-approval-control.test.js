import test from 'node:test';
import assert from 'node:assert/strict';
import { isActiveSessionApprovalControl } from '../src/employment/activeJourneyIntent.js';

test('bare YES and NO are not global approval exemptions', () => {
  assert.equal(isActiveSessionApprovalControl('YES', {}), false);
  assert.equal(isActiveSessionApprovalControl('NO', {}), false);
  assert.equal(isActiveSessionApprovalControl('CANCEL', {}), false);
  assert.equal(isActiveSessionApprovalControl('STOP', {}), false);
});

test('bare approval controls are accepted only for a pending Workspace preview', () => {
  const session = { pendingUniversalExecution: { executionId: 'exec-1', previewVersion: 3 } };
  for (const command of ['YES', 'APPROVE', 'SEND IT', 'NO', 'CANCEL', 'STOP']) {
    assert.equal(isActiveSessionApprovalControl(command, session), true, command);
  }
});

test('explicit task navigation controls remain recognised without a pending approval', () => {
  assert.equal(isActiveSessionApprovalControl('CANCEL TASK', {}), true);
  assert.equal(isActiveSessionApprovalControl('RESUME TASK 2', {}), true);
  assert.equal(isActiveSessionApprovalControl('RESUME TASK', {}), false);
});
