import test from 'node:test';
import assert from 'node:assert/strict';
import { CompilerEngine } from '../src/lib/router.js';

test('compiler preparation never claims an external action was executed', () => {
  const card = CompilerEngine.compileCard(
    'Submit my Home Affairs application',
    'signal',
    ['applicant-provided details'],
    ['HOME_AFFAIRS'],
    'goal_achieved'
  );

  const result = CompilerEngine.executeFourVerbsLoop(card);

  assert.equal(result.preparation.packAssembled, true);
  assert.equal(result.preparation.requiresApproval, true);
  assert.equal(result.tracking.status, 'PREPARATION_READY_NOT_EXECUTED');
  assert.equal(result.tracking.tracked, false);
  assert.equal(result.tracking.externalActionExecuted, false);
  assert.equal(result.tracking.requiresApproval, true);
});
