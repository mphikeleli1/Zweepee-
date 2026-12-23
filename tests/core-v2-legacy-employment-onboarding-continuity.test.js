import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectLegacyEmploymentOnboardingState } from '../src/core/compatibility/legacyEmploymentOnboarding.js';
import { legacyWhatsAppJourneyIdentity } from '../src/core/compatibility/legacyWhatsAppJourneyIdentity.js';
import { getActiveEmploymentQuestion } from '../src/employment/jobOnboarding.js';

function snapshot(state) {
  return {
    ok: true,
    source: 'job_onboard_kv',
    key: 'job_onboard:27821234567@c.us',
    rawValue: JSON.stringify(state)
  };
}

test('prepares a Core employment journey from the exact active legacy KV interview state', async () => {
  const state = {
    step: 'AWAITING_INTENT',
    data: { name: 'Candidate', existingNote: 'keep this answer' }
  };
  const result = await inspectLegacyEmploymentOnboardingState({
    snapshot: snapshot(state),
    identity: { actorId: 'actor:verified-123', verified: true, provider: 'META_WEBHOOK', channel: 'WHATSAPP', identityVersion: 'v1', senderAddress: '27821234567@c.us' },
    taskId: 'task-123'
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'LEGACY_EMPLOYMENT_IMPORT_PREPARED');
  assert.equal(result.journeyInput.capability, 'employment.candidate');
  assert.equal(result.journeyInput.currentQuestion.questionId, 'employment:AWAITING_INTENT');
  assert.match(result.journeyInput.currentQuestion.text, /kind of work/i);
  assert.deepEqual(result.journeyInput.data.onboardingState, state);
  assert.equal(result.journeyInput.data.legacySource.sourceHash, result.sourceHash);
  assert.equal(result.journeyInput.data.legacySource.verifiedPhone,'27821234567');
  const contextIdentity = legacyWhatsAppJourneyIdentity({type:'employment',step:'AWAITING_INTENT',question:getActiveEmploymentQuestion({step:'AWAITING_INTENT',data:{}})});
  assert.equal(result.journeyInput.journeyId,contextIdentity.journeyId);
  assert.equal(result.journeyInput.currentQuestion.questionId,contextIdentity.questionId);
  assert.equal(result.journeyInput.version,contextIdentity.stateVersion);
  assert.equal(result.writesPerformed, false);
  assert.equal(result.migrationReady, false);
});

test('preserves a role-specific work-history interview without rebuilding its answers', async () => {
  const state = {
    step: 'WORK_HISTORY_INTERVIEW',
    data: {
      targetRole: 'Engineering Manager',
      workHistoryInterview: {
        index: 1,
        questions: [
          { field: 'employerAndTitle', prompt: 'Who employed you?' },
          { field: 'dates', prompt: 'What dates?' }
        ],
        answers: { employerAndTitle: 'Example Engineering' }
      }
    }
  };
  const result = await inspectLegacyEmploymentOnboardingState({
    snapshot: snapshot(state), identity: { actorId: 'actor:verified-123', verified: true, provider: 'META_WEBHOOK', channel: 'WHATSAPP', identityVersion: 'v1', senderAddress:'27821234567@c.us' }, taskId: 'task-456'
  });
  assert.equal(result.ok, true);
  assert.equal(result.journeyInput.currentQuestion.questionId,
    'employment:WORK_HISTORY_INTERVIEW:1:dates');
  assert.deepEqual(
    result.journeyInput.data.onboardingState.data.workHistoryInterview.answers,
    { employerAndTitle: 'Example Engineering' }
  );
});

test('paused, upload-dependent and completed employment states remain with legacy owner', async () => {
  for (const state of [
    { step: 'AWAITING_INTENT', data: {}, isPaused: true },
    { step: 'AWAITING_CV_UPLOAD', data: {} },
    { step: 'AWAITING_CV_CONFIRMATION', data: {} },
    { step: 'COMPLETED', data: {} }
  ]) {
    const result = await inspectLegacyEmploymentOnboardingState({
      snapshot: snapshot(state), identity: { actorId: 'actor:verified-123', verified: true, provider: 'META_WEBHOOK', channel: 'WHATSAPP', identityVersion: 'v1', senderAddress:'27821234567@c.us' }, taskId: 'task-789'
    });
    assert.equal(result.ok, false);
    assert.equal(result.writesPerformed, undefined);
  }
});

test('rejects malformed or unrecognised employment state without exposing a partial import', async () => {
  const malformed = await inspectLegacyEmploymentOnboardingState({
    snapshot: { ok: true, source: 'job_onboard_kv', key: 'job_onboard:27821234567@c.us', rawValue: '{bad json' },
    identity: { actorId: 'actor:verified-123', verified: true, provider: 'META_WEBHOOK', channel: 'WHATSAPP', identityVersion: 'v1', senderAddress:'27821234567@c.us' }, taskId: 'task-999'
  });
  assert.equal(malformed.code, 'LEGACY_EMPLOYMENT_STATE_INVALID');

  const unknown = await inspectLegacyEmploymentOnboardingState({
    snapshot: snapshot({ step: 'UNKNOWN_STEP', data: {} }),
    identity: { actorId: 'actor:verified-123', verified: true, provider: 'META_WEBHOOK', channel: 'WHATSAPP', identityVersion: 'v1', senderAddress:'27821234567@c.us' }, taskId: 'task-999'
  });
  assert.equal(unknown.code, 'LEGACY_EMPLOYMENT_STATE_INVALID');
});


test('rejects an employment snapshot without provider-verified actor identity', async () => {
  const result = await inspectLegacyEmploymentOnboardingState({
    snapshot: snapshot({ step: 'AWAITING_INTENT', data: {} }),
    identity: {
      actorId: 'actor:unverified', verified: false,
      provider: 'META_WEBHOOK', channel: 'WHATSAPP', identityVersion: 'v1',
      senderAddress: '27821234567@c.us'
    },
    taskId: 'task-identity'
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LEGACY_EMPLOYMENT_SNAPSHOT_REQUIRED');
});


test('rejects a KV snapshot whose key does not match the verified WhatsApp sender', async () => {
  const result = await inspectLegacyEmploymentOnboardingState({
    snapshot: snapshot({ step: 'AWAITING_INTENT', data: {} }),
    identity: {
      actorId: 'actor:verified-123', verified: true,
      provider: 'META_WEBHOOK', channel: 'WHATSAPP', identityVersion: 'v1',
      senderAddress: '27829999999@c.us'
    },
    taskId: 'task-key'
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LEGACY_EMPLOYMENT_SNAPSHOT_REQUIRED');
});
