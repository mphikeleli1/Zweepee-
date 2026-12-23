import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyLegacyContinuityField,
  getLegacyContinuityPolicy,
  LEGACY_CONTINUITY_POLICY_VERSION
} from '../src/core/compatibility/legacyStateContinuityPolicy.js';

test('policy keeps candidate and employer registration ownership separate', () => {
  assert.equal(classifyLegacyContinuityField('employment.candidate', 'employerRegistrationDraft').ok, false);
  assert.equal(
    classifyLegacyContinuityField('employment.employer.review', 'employerRegistrationDraft').action,
    'manual_review'
  );
  assert.equal(
    classifyLegacyContinuityField('employment.candidate', 'pendingApplicationPack').action,
    'revalidate'
  );
});

test('candidate onboarding fields require domain revalidation before transfer', () => {
  for (const field of ['jobOnboardingActive','parkedJobOnboarding','pendingLeverQuestions',
    'pendingApplicationPack','cvAwaiting']) {
    assert.equal(classifyLegacyContinuityField('employment.candidate',field).action,'revalidate',field);
  }
});

test('Google selections and pending executions cannot cross as approved actions', () => {
  for (const field of ['gmailInboxResults', 'selectedGmailMessage', 'pendingUniversalExecution',
    'pendingAgentExecution', 'driveBrowseDraft', 'driveFileResults']) {
    assert.equal(
      classifyLegacyContinuityField('google.workspace', field).action,
      'discard_pending',
      field
    );
  }
  assert.equal(classifyLegacyContinuityField('google.workspace', 'googleDocDraft').action, 'manual_review');
});

test('food prices and order identifiers require revalidation or reconciliation', () => {
  assert.equal(classifyLegacyContinuityField('commerce.food', 'cart').action, 'revalidate');
  assert.equal(classifyLegacyContinuityField('commerce.food', 'deliveryQuote').action, 'revalidate');
  assert.equal(classifyLegacyContinuityField('commerce.food', 'pricing').action, 'revalidate');
  assert.equal(classifyLegacyContinuityField('commerce.food', 'restaurantOrderId').action, 'manual_review');
  assert.equal(classifyLegacyContinuityField('commerce.food', 'transactionId').action, 'manual_review');
});

test('policy is versioned and unknown owners or fields fail closed', () => {
  assert.equal(LEGACY_CONTINUITY_POLICY_VERSION, 1);
  assert.equal(getLegacyContinuityPolicy('commerce.food').policyVersion, 1);
  assert.equal(getLegacyContinuityPolicy('unknown.owner'), null);
  assert.deepEqual(
    classifyLegacyContinuityField('government.guidance', 'unmappedField'),
    { ok: false, code: 'LEGACY_CONTINUITY_FIELD_UNCLASSIFIED' }
  );
});
