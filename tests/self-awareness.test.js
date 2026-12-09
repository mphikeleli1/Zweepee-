import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentSelfAwareness, MRAI_SELF_CAPABILITIES } from '../src/agents/selfAwareness.js';

function fakeDb() {
  const calls = [];
  let row = null;
  return {
    calls,
    prepare(sql) {
      return { bind(...args) {
        return {
          first: async () => row,
          run: async () => {
            calls.push({ sql, args });
            if (sql.includes('INSERT INTO mrai_self_model')) {
              row = { model_json: args[1], updated_at: args[2] };
            }
            return { meta: { changes: 1 } };
          }
        };
      }};
    }
  };
}

test('self-model states identity, real capability limits and current journey without claiming consciousness', () => {
  const engine = new AgentSelfAwareness(null, { clock: () => 123 });
  const model = engine.describeSelf({
    heavyweightJourney: { destinationId: 'HOME_AFFAIRS', stepIndex: 2 },
    pendingOrchestration: { status: 'IN_PROGRESS' }
  });
  assert.equal(model.identity.name, 'mrAI');
  assert.equal(model.currentState.journeyType, 'HOME_AFFAIRS');
  assert.equal(model.currentState.journeyStep, 2);
  assert.equal(model.capabilities.submit.status, 'CONDITIONAL');
  assert.equal(model.capabilities.guaranteeOutcomes.status, 'UNAVAILABLE');
  assert.equal(model.updatedAt, 123);
});

test('reflection never converts an unverified attempt into success', () => {
  const engine = new AgentSelfAwareness(null);
  const attempted = engine.reflect({ outcome: 'COMPLETED', evidence: { providerReference: 'REF-1' } });
  assert.equal(attempted.outcome, 'COMPLETION_NOT_VERIFIED');
  assert.equal(attempted.evidenceReference, null);
  const verified = engine.reflect({
    outcome: 'COMPLETED',
    evidence: { verified: true, providerReference: 'REF-2' }
  });
  assert.equal(verified.outcome, 'VERIFIED_COMPLETION');
  assert.equal(verified.evidenceReference, 'REF-2');
});

test('self-model and bounded reflection history persist durably', async () => {
  const db = fakeDb();
  const engine = new AgentSelfAwareness(db, { clock: () => 456 });
  const saved = await engine.checkpoint('whatsapp-user-1', {
    jobOnboardingActive: true,
    lastExecutionStatus: 'EXECUTION_UNCERTAIN'
  });
  assert.equal(saved.success, true);
  const loaded = await engine.load('whatsapp-user-1');
  assert.equal(loaded.model.currentState.journeyType, 'EMPLOYMENT_ONBOARDING');
  assert.equal(loaded.model.uncertainty.providerOutcomeUncertain, true);
  for (let i = 0; i < 45; i++) {
    await engine.recordReflection('whatsapp-user-1', { outcome: 'OBSERVED', index: i });
  }
  const final = await engine.load('whatsapp-user-1');
  assert.equal(final.model.reflections.length, 40);
  assert.equal(final.model.reflections.at(-1).index, 44);
});

test('capability registry clearly marks unsupported and conditional actions', () => {
  assert.equal(MRAI_SELF_CAPABILITIES.browseExternalPortals.status, 'NOT_UNIVERSAL');
  assert.equal(MRAI_SELF_CAPABILITIES.guaranteeOutcomes.status, 'UNAVAILABLE');
});


test('outcome reflection records verified receipts, failures and uncertainty without candidate content', async () => {
  const db = fakeDb();
  const engine = new AgentSelfAwareness(db, { clock: () => 789 });
  await engine.recordOutcome('27820000000', {
    action: 'EMPLOYMENT_APPLICATION_SUBMISSION',
    destination: 'Example Employer',
    outcome: 'VERIFIED_COMPLETION',
    providerReference: 'lever-receipt-123',
    verified: true,
    status: 'SUBMITTED'
  });
  await engine.recordOutcome('27820000000', {
    action: 'EMPLOYMENT_APPLICATION_SUBMISSION',
    destination: 'Example Employer',
    outcome: 'OUTCOME_UNCERTAIN',
    status: 'SUBMISSION_UNCERTAIN'
  });
  await engine.recordOutcome('27820000000', {
    action: 'EMPLOYMENT_APPLICATION_SUBMISSION',
    destination: 'Example Employer',
    outcome: 'DEFINITE_FAILURE',
    status: 'SUBMISSION_FAILED'
  });
  const model = await engine.load('27820000000');
  assert.deepEqual(model.model.reflections.map((item) => item.outcome), [
    'VERIFIED_COMPLETION', 'OUTCOME_UNCERTAIN', 'DEFINITE_FAILURE'
  ]);
  assert.equal(model.model.reflections[0].evidenceReference, 'lever-receipt-123');
  assert.equal(model.model.reflections[1].evidenceReference, null);
  assert.equal(model.model.reflections[2].evidenceReference, null);
  assert.equal(JSON.stringify(model.model.reflections).includes('candidate@example.com'), false);
});
