import test from 'node:test';
import assert from 'node:assert/strict';
import { EmploymentCandidateJourneyCoordinator } from '../src/core/adapters/employmentCandidateJourneyCoordinator.js';

function journeyDb() {
  let stateJson = null;
  let owner = 'LEGACY';
  return {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              if (sql.includes('INSERT INTO mrai_journey_state')) {
                if (owner !== 'LEGACY') return { success: true, meta: { changes: 0 } };
                stateJson = args[1];
                return { success: true, meta: { changes: 1 } };
              }
              throw new Error('Unexpected SQL: ' + sql);
            },
            async first() {
              if (sql.includes('SELECT state_json')) {
                return stateJson ? { state_json: stateJson, updated_at: Date.now() } : null;
              }
              throw new Error('Unexpected SQL: ' + sql);
            }
          };
        }
      };
    },
    setOwner(value) { owner = value; }
  };
}

test('universal journey checkpoint durably stores parked journeys and active commerce checkout', async () => {
  const db = journeyDb();
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  const session = {
    parkedSessionJourneys: [{
      fields: {
        cart: [{ id: 'item-1', storeId: 'store-1' }],
        deliveryQuote: { quoteId: 'quote-1' },
        transactionId: 'food-tx-1',
        step: 'STATE_AWAITING_APPROVAL'
      },
      taskSummary: 'Find drone pilot jobs'
    }],
    pendingAgentExecution: { approvalId: 'approval-123', status: 'AWAITING_APPROVAL' },
    employerRegistrationDraft: { step: 'REVIEW', draftId: 'employer-123' },
    pendingUniversalExecution: { actionId: 'google-write-123', status: 'AWAITING_APPROVAL' },
    pendingBusinessOperationClarification: { taskId: 'business-task-1', evidence: 'make me a quote', createdAt: 123456 },
    foodRecommendationBudgetCents: 12500,
    cart: [{ id: 'item-2', storeId: 'store-2' }],
    deliveryQuote: { quoteId: 'quote-2' },
    transactionId: 'food-tx-2',
    step: 'STATE_CART_REVIEW'
  };

  const saved = await engine.saveUniversalJourneyState('27820000000', session);
  assert.equal(saved.success, true);
  const restored = await engine.getUniversalJourneyState('27820000000');

  assert.equal(restored.state.parkedSessionJourneys[0].fields.transactionId, 'food-tx-1');
  assert.equal(restored.state.cart[0].id, 'item-2');
  assert.equal(restored.state.deliveryQuote.quoteId, 'quote-2');
  assert.equal(restored.state.transactionId, 'food-tx-2');
  assert.equal(restored.state.step, 'STATE_CART_REVIEW');
  assert.equal(restored.state.pendingAgentExecution.approvalId, 'approval-123');
  assert.equal(restored.state.employerRegistrationDraft.draftId, 'employer-123');
  assert.equal(restored.state.pendingUniversalExecution.actionId, 'google-write-123');
  assert.equal(restored.state.pendingBusinessOperationClarification.taskId, 'business-task-1');
  assert.equal(restored.state.pendingBusinessOperationClarification.evidence, 'make me a quote');
  assert.equal(restored.state.foodRecommendationBudgetCents, 12500);
});

test('universal journey checkpoint clears stale checkout data after a basket is parked', async () => {
  const db = journeyDb();
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  await engine.saveUniversalJourneyState('27820000001', {
    cart: [{ id: 'item-1' }],
    deliveryQuote: { quoteId: 'old-quote' },
    transactionId: 'old-transaction',
    step: 'STATE_AWAITING_APPROVAL'
  });

  await engine.saveUniversalJourneyState('27820000001', {
    parkedSessionJourneys: [{ fields: { cart: [{ id: 'item-1' }], transactionId: 'old-transaction' } }]
  });
  const restored = await engine.getUniversalJourneyState('27820000001');

  assert.equal(restored.state.cart, null);
  assert.equal(restored.state.deliveryQuote, null);
  assert.equal(restored.state.transactionId, null);
  assert.equal(restored.state.step, null);
  assert.equal(restored.state.parkedSessionJourneys[0].fields.transactionId, 'old-transaction');
});


test('legacy checkpoint writes stop after Core owns the journey', async () => {
  const db = journeyDb();
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  db.setOwner('CORE');
  const saved = await engine.saveUniversalJourneyState('27820000002', {
    cart: [{ id: 'must-not-overwrite' }]
  });
  assert.equal(saved.success, false);
  assert.equal(saved.status, 'OWNERSHIP_TRANSFERRED');
});
