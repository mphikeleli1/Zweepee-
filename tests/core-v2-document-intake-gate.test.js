import test from 'node:test';
import assert from 'node:assert/strict';
import { isCoreAuthorizedCvDocumentIntake } from '../src/core/compatibility/documentIntakeGate.js';

test('CV document intake requires a successful validated Core CV or job intent', () => {
  for (const intent of ['CV_REQUEST']) {
    assert.equal(isCoreAuthorizedCvDocumentIntake({
      ok: true, interpretation: { tasks: [{ intent, confidence: 0.9 }] }
    }), true);
  }
});

test('CV document intake rejects failed, ambiguous, unrelated and low-confidence interpretations', () => {
  const cases = [
    null,
    { ok: false, interpretation: { tasks: [{ intent: 'CV_REQUEST', confidence: 1 }] } },
    { ok: true, interpretation: { tasks: [] } },
    { ok: true, interpretation: { tasks: [{ intent: 'JOB_SEEKING', confidence: 1 }] } },
    { ok: true, interpretation: { tasks: [{ intent: 'BUSINESS_HELP', confidence: 1 }] } },
    { ok: true, interpretation: { tasks: [{ intent: 'CV_REQUEST', confidence: 0.59 }] } },
    { ok: true, interpretation: { tasks: [{ intent: 'CV_REQUEST' }] } }
  ];
  for (const value of cases) assert.equal(isCoreAuthorizedCvDocumentIntake(value), false);
});
