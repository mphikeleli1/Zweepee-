import test from 'node:test';
import assert from 'node:assert/strict';
import { EmploymentCandidateJourneyCoordinator } from '../src/core/adapters/employmentCandidateJourneyCoordinator.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { buildMessages, interpretMessage, resolveGroundedJourneyOwner } from '../src/intentLayer.js';

function fakeDb(initialState, initialUpdatedAt = 100) {
  let row = { state_json: JSON.stringify(initialState), updated_at: initialUpdatedAt };
  return {
    get row() { return row; },
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              assert.match(sql, /SELECT state_json, updated_at FROM mrai_journey_state/);
              return row ? { ...row } : null;
            },
            async run() {
              assert.match(sql, /UPDATE mrai_journey_state SET state_json/);
              const [stateJson, updatedAt, phone, expectedUpdatedAt, expectedState] = args;
              if (phone !== '27820000000' || !row ||
                  row.updated_at !== expectedUpdatedAt || row.state_json !== expectedState) {
                return { meta: { changes: 0 } };
              }
              row = { state_json: stateJson, updated_at: updatedAt };
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
}

const operation = {
  id: 'op-kfc-1', kind: 'PUBLIC_RESTAURANT_ORDER', brandId: 'kfc',
  area: 'Sandton', stage: 'DISCOVER', status: 'BLOCKED',
  createdAt: 100, expiresAt: 100000, attempts: 0
};

test('blocked operation claim atomically moves BLOCKED to CLAIMED with a lease', async () => {
  const db = fakeDb({ blockedOperations: [operation] });
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  const result = await engine.claimBlockedOperation('+27 82 000 0000', operation.id, 'claim-a', 500);
  assert.equal(result.success, true);
  assert.equal(result.operation.status, 'CLAIMED');
  assert.equal(result.operation.claimToken, 'claim-a');
  assert.equal(result.operation.leaseUntil, 60500);
  assert.equal(result.operation.attempts, 1);
  assert.equal(JSON.parse(db.row.state_json).blockedOperations[0].status, 'CLAIMED');
});


test('retry cooldown prevents repeated browser sessions within fifteen seconds', async () => {
  const recentlyAttempted = { ...operation, lastAttemptAt: 1000 };
  const db = fakeDb({ blockedOperations: [recentlyAttempted] });
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  const result = await engine.claimBlockedOperation('27820000000', operation.id, 'too-soon', 5000);
  assert.equal(result.success, false);
  assert.equal(result.status, 'RATE_LIMITED');
  assert.equal(result.retryAfterMs, 11000);
  assert.equal(JSON.parse(db.row.state_json).blockedOperations[0].status, 'BLOCKED');
});

test('a live claim lease prevents a second retry from starting', async () => {
  const claimed = { ...operation, status: 'CLAIMED', claimToken: 'first', leaseUntil: 9000 };
  const engine = new EmploymentCandidateJourneyCoordinator(fakeDb({ blockedOperations: [claimed] }));
  const result = await engine.claimBlockedOperation('27820000000', operation.id, 'second', 1000);
  assert.equal(result.success, false);
  assert.equal(result.status, 'BUSY');
});

test('an expired blocked operation is retained and is not claimed', async () => {
  const expired = { ...operation, expiresAt: 400 };
  const db = fakeDb({ blockedOperations: [expired] });
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  const result = await engine.claimBlockedOperation('27820000000', operation.id, 'claim-expired', 500);
  assert.equal(result.success, false);
  assert.equal(result.status, 'EXPIRED');
  assert.equal(JSON.parse(db.row.state_json).blockedOperations[0].status, 'BLOCKED');
});

test('compare-and-set conflict prevents a stale snapshot from claiming an operation', async () => {
  const db = fakeDb({ blockedOperations: [operation] });
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  const originalPrepare = db.prepare.bind(db);
  let first = true;
  db.prepare = sql => {
    const statement = originalPrepare(sql);
    if (!sql.startsWith('UPDATE')) return statement;
    return {
      bind(...args) {
        return {
          async run() {
            if (first) {
              first = false;
              db.row.state_json = JSON.stringify({ blockedOperations: [{ ...operation, reason: 'changed concurrently' }] });
              return { meta: { changes: 0 } };
            }
            return statement.bind(...args).run();
          }
        };
      }
    };
  };
  const result = await engine.claimBlockedOperation('27820000000', operation.id, 'claim-stale', 500);
  assert.equal(result.success, false);
  assert.equal(result.status, 'CLAIM_CONFLICT');
});

test('an expired CLAIMED lease can be atomically reclaimed after a crashed read attempt', async () => {
  const abandoned = { ...operation, status: 'CLAIMED', claimToken: 'abandoned', leaseUntil: 4000 };
  const db = fakeDb({ blockedOperations: [abandoned] });
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  const result = await engine.claimBlockedOperation('27820000000', operation.id, 'recovery-owner', 5000);
  assert.equal(result.success, true);
  assert.equal(result.operation.status, 'CLAIMED');
  assert.equal(result.operation.claimToken, 'recovery-owner');
  assert.equal(result.operation.attempts, 1);
});

function makeSessionEngine(adapter, session) {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  engine.commerce.publicClickCollect = { get: () => adapter };
  engine.employmentJourney.claimBlockedOperation = async (_phone, id, token, now) => {
    const current = session.blockedOperations.find(item => item.id === id);
    return {
      success: true, status: 'CLAIMED',
      operation: { ...current, status: 'CLAIMED', claimToken: token, leaseUntil: now + 60000, attempts: Number(current.attempts || 0) + 1 }
    };
  };
  engine.employmentJourney.renewBlockedOperationClaim = async (_phone, id, token, now) => {
    const current = session.blockedOperations.find(item => item.id === id);
    return {
      success: true, status: 'RENEWED',
      operation: { ...current, claimToken: token, leaseUntil: now + 60000 }
    };
  };
  engine.saveSession = async () => {};
  return engine;
}

const blockedOperation = {
  id: 'op-kfc-live', kind: 'PUBLIC_RESTAURANT_ORDER', label: 'KFC in Sandton',
  brandId: 'kfc', brandName: 'KFC', area: 'Sandton',
  stage: 'DISCOVER', status: 'BLOCKED',
  createdAt: Date.now(), expiresAt: Date.now() + 1800000, attempts: 0
};

test('retry resumes the saved KFC discovery and returns verified menu items', async () => {
  const adapter = {
    discover: async ({ area }) => {
      assert.equal(area, 'Sandton');
      return { available: true, channelUrl: 'https://order.kfc.co.za/sandton', branchId: 'kfc-sandton', branch: 'Sandton' };
    },
    fetchCatalog: async ({ channelUrl }) => {
      assert.equal(channelUrl, 'https://order.kfc.co.za/sandton');
      return [{ id: 'zinger', name: 'Zinger Meal', priceCents: 8990 }];
    }
  };
  const session = { blockedOperations: [{ ...blockedOperation }] };
  const engine = makeSessionEngine(adapter, session);
  const result = await engine.resumeBlockedOperation('27820000000', session, blockedOperation.id);
  assert.match(result.text, /KFC — Sandton/);
  assert.match(result.text, /Zinger Meal — R89\.90/);
  assert.equal(session.blockedOperations[0].status, 'DONE');
});

test('failed catalogue retry preserves the exact selected branch for another retry', async () => {
  const adapter = {
    discover: async () => { throw new Error('must not rediscover a selected branch'); },
    fetchCatalog: async ({ channelUrl, area }) => {
      assert.equal(channelUrl, 'https://order.kfc.co.za/sandton');
      assert.equal(area, 'Sandton');
      return [];
    }
  };
  const session = { blockedOperations: [{
    ...blockedOperation, stage: 'CATALOG',
    channelUrl: 'https://order.kfc.co.za/sandton', branchId: 'kfc-sandton',
    branchName: 'Sandton'
  }] };
  const engine = makeSessionEngine(adapter, session);
  const result = await engine.resumeBlockedOperation('27820000000', session, blockedOperation.id);
  assert.match(result.text, /selected branch are saved/);
  assert.equal(session.blockedOperations[0].status, 'BLOCKED');
  assert.equal(session.blockedOperations[0].channelUrl, 'https://order.kfc.co.za/sandton');
});

test('retry restores a missing branch-selection pointer from the saved KFC operation', async () => {
  const savedCandidate = { title: 'KFC Sandton', url: 'https://order.kfc.co.za/sandton' };
  const session = {
    blockedOperations: [{
      ...blockedOperation, stage: 'SELECT_BRANCH',
      candidates: [savedCandidate]
    }]
  };
  const engine = makeSessionEngine({
    discover: async () => { throw new Error('branch selection must not rediscover'); },
    fetchCatalog: async () => { throw new Error('catalogue must wait for the customer choice'); }
  }, session);
  let persisted = 0;
  engine.saveSession = async () => { persisted += 1; };
  const result = await engine.resumeBlockedOperation('27820000000', session, blockedOperation.id);
  assert.match(result.text, /waiting for branch selection/i);
  assert.deepEqual(session.pendingPublicBranchSelection, {
    operationId: blockedOperation.id,
    brandId: 'kfc',
    area: 'Sandton',
    candidates: [savedCandidate],
    createdAt: blockedOperation.createdAt
  });
  assert.equal(persisted, 1);
  assert.equal(session.blockedOperations[0].status, 'BLOCKED');
});

test('retry that discovers candidate branches preserves them for customer selection', async () => {
  const adapter = {
    discover: async () => ({ available: false, code: 'HUMAN_SELECTION_REQUIRED', candidates: [
      { title: 'KFC Sandton', url: 'https://order.kfc.co.za/sandton' }
    ] }),
    fetchCatalog: async () => { throw new Error('catalogue must wait for branch selection'); }
  };
  const session = { blockedOperations: [{ ...blockedOperation }] };
  const engine = makeSessionEngine(adapter, session);
  const result = await engine.resumeBlockedOperation('27820000000', session, blockedOperation.id);
  assert.match(result.text, /Reply with the number/);
  assert.equal(session.blockedOperations[0].stage, 'SELECT_BRANCH');
  assert.equal(session.pendingPublicBranchSelection.operationId, blockedOperation.id);
});

test('deterministic expiry confirmation retains the exact blocked-operation journey owner', async () => {
  const result = await interpretMessage({}, 'yes', {
    activeJourney: {
      type: 'blocked-operation-expiry-confirmation',
      answerContract: { type: 'choice', values: ['yes', 'no'] }
    },
    activeJourneys: [{
      type: 'blocked-operation-expiry-confirmation',
      selector: 'KFC',
      answerContract: { type: 'choice', values: ['yes', 'no'] }
    }]
  });
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.active_journey_response.is_answer, true);
  assert.equal(result.interpretation.active_journey_response.journey_type, 'blocked-operation-expiry-confirmation');
  assert.equal(result.interpretation.active_journey_response.answer_value, 'yes');
});

test('expired blocked-operation confirmation accepts Retry as affirmative only through its scoped alias', async () => {
  let aiCalls = 0;
  const env = { AI: { run: async () => { aiCalls += 1; return { response: 'not-json' }; } } };
  const context = {
    activeJourney: {
      type: 'blocked-operation-expiry-confirmation',
      answerContract: {
        type: 'choice',
        values: ['yes', 'no'],
        aliases: { yes: ['retry', 'try again', 'continue'] }
      }
    }
  };
  const result = await interpretMessage(env, 'Retry', context);
  assert.equal(result.ok, true);
  assert.equal(result.model, 'deterministic-choice');
  assert.equal(result.interpretation.active_journey_response.is_answer, true);
  assert.equal(result.interpretation.active_journey_response.journey_type, 'blocked-operation-expiry-confirmation');
  assert.equal(result.interpretation.active_journey_response.answer_value, 'yes');
  assert.equal(aiCalls, 0);
  const unrelated = await interpretMessage(env, 'yes', {
    activeJourney: { type: 'employment', answerContract: { type: 'choice', values: ['yes', 'no'] } }
  });
  assert.equal(unrelated.interpretation.active_journey_response.answer_value, 'yes');
  const notAliased = await interpretMessage(env, 'Retry', {
    activeJourney: { type: 'employment', answerContract: { type: 'choice', values: ['yes', 'no'] } }
  });
  assert.equal(notAliased.ok, false);
});

test('a live claimed lease is not replayed by the session recovery handler', async () => {
  let discoveryCalls = 0;
  const adapter = { discover: async () => { discoveryCalls += 1; return { available: false }; } };
  const session = { blockedOperations: [{
    ...blockedOperation, status: 'CLAIMED', leaseUntil: Date.now() + 20000
  }] };
  const engine = makeSessionEngine(adapter, session);
  const result = await engine.resumeBlockedOperation('27820000000', session, blockedOperation.id);
  assert.match(result.text, /already being retried/);
  assert.equal(discoveryCalls, 0);
});

test('expired retry asks for renewed confirmation and performs no browser work', async () => {
  let discoveryCalls = 0;
  const adapter = { discover: async () => { discoveryCalls += 1; return { available: false }; } };
  const session = { blockedOperations: [{
    ...blockedOperation, expiresAt: Date.now() - 1000
  }] };
  const engine = makeSessionEngine(adapter, session);
  const result = await engine.resumeBlockedOperation('27820000000', session, blockedOperation.id);
  assert.match(result.text, /older than 30 minutes/);
  assert.equal(session.blockedOperations[0].requiresConfirmation, true);
  assert.equal(discoveryCalls, 0);
});

test('lease renewal requires the exact current claim token and extends ownership atomically', async () => {
  const claimed = { ...operation, status: 'CLAIMED', claimToken: 'owner-a', leaseUntil: 9000 };
  const db = fakeDb({ blockedOperations: [claimed] });
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  const wrongOwner = await engine.renewBlockedOperationClaim('27820000000', operation.id, 'owner-b', 1000);
  assert.equal(wrongOwner.success, false);
  assert.equal(wrongOwner.status, 'CLAIM_LOST');
  const renewed = await engine.renewBlockedOperationClaim('27820000000', operation.id, 'owner-a', 1000);
  assert.equal(renewed.success, true);
  assert.equal(renewed.operation.leaseUntil, 61000);
});

test('one exact Retry contract selects its saved operation among unrelated journeys, but not among two blocked operations', () => {
  const blocked = {
    type: 'blocked-operation-expiry-confirmation',
    selector: 'KFC',
    journeyLabel: 'KFC in Sandton',
    answerContract: { type: 'choice', values: ['yes', 'no'], aliases: { yes: ['retry', 'try again', 'continue'] } }
  };
  const unrelated = { type: 'employment', journeyLabel: 'Employment interview' };
  assert.equal(resolveGroundedJourneyOwner('Retry', blocked.type, [unrelated, blocked]), blocked.type);
  const secondBlocked = {
    ...blocked, selector: 'McDonalds', journeyLabel: 'McDonalds in Rosebank',
    type: 'blocked-operation-recovery',
    answerContract: { type: 'control', values: ['retry', 'try again', 'continue'] }
  };
  assert.equal(resolveGroundedJourneyOwner('Retry', blocked.type, [blocked, secondBlocked]), '');
  assert.equal(resolveGroundedJourneyOwner('KFC', blocked.type, [blocked, secondBlocked]), blocked.type);
});

test('D1 journey checkpoint persists blocked operations and selected branch state', async () => {
  let persisted = null;
  const db = {
    prepare(sql) {
      assert.match(sql, /INSERT INTO mrai_journey_state/);
      return {
        bind(phone, json) {
          assert.equal(phone, '27820000000');
          return { async run() { persisted = JSON.parse(json); return { success: true }; } };
        }
      };
    }
  };
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  const branchSelection = {
    operationId: operation.id, brandId: 'kfc', area: 'Sandton',
    candidates: [{ title: 'KFC Sandton', url: 'https://order.kfc.co.za/sandton' }]
  };
  const result = await engine.saveUniversalJourneyState('27820000000', {
    blockedOperations: [operation],
    pendingPublicBranchSelection: branchSelection
  });
  assert.equal(result.success, true);
  assert.deepEqual(persisted.blockedOperations, [operation]);
  assert.deepEqual(persisted.pendingPublicBranchSelection, branchSelection);
});

test('expired abandoned CLAIMED operation returns to BLOCKED for renewed confirmation', async () => {
  const session = { blockedOperations: [{
    ...blockedOperation, status: 'CLAIMED', claimToken: 'abandoned',
    leaseUntil: Date.now() - 1000, expiresAt: Date.now() - 500
  }] };
  const engine = makeSessionEngine({ discover: async () => { throw new Error('must not run'); } }, session);
  const result = await engine.resumeBlockedOperation('27820000000', session, blockedOperation.id);
  assert.match(result.text, /Do you still want me to retry/);
  assert.equal(session.blockedOperations[0].status, 'BLOCKED');
  assert.equal(session.blockedOperations[0].leaseUntil, null);
  assert.equal(session.blockedOperations[0].requiresConfirmation, true);
});

test('UNCERTAIN operations are never replayed by the retry handler', async () => {
  let discoveryCalls = 0;
  const session = { blockedOperations: [{ ...blockedOperation, status: 'UNCERTAIN' }] };
  const engine = makeSessionEngine({ discover: async () => { discoveryCalls += 1; } }, session);
  const result = await engine.resumeBlockedOperation('27820000000', session, blockedOperation.id);
  assert.match(result.text, /outcome.*uncertain/i);
  assert.equal(discoveryCalls, 0);
});

test('exact Retry control is accepted only inside the matching blocked-operation journey', async () => {
  let aiCalls = 0;
  const env = { AI: { run: async () => { aiCalls += 1; return { response: 'not-json' }; } } };
  const context = {
    activeJourney: {
      type: 'blocked-operation-recovery',
      answerContract: { type: 'control', values: ['retry', 'try again', 'continue'] }
    }
  };
  const result = await interpretMessage(env, 'Retry', context);
  assert.equal(result.ok, true);
  assert.equal(result.model, 'deterministic-control');
  assert.equal(result.interpretation.active_journey_response.is_answer, true);
  assert.equal(result.interpretation.active_journey_response.journey_type, 'blocked-operation-recovery');
  assert.equal(aiCalls, 0);
  const appended = await interpretMessage(env, 'Retry, order McDonalds', context);
  assert.equal(appended.ok, false);
  assert.ok(aiCalls > 0);
});


test('Retry classifier receives a later expired KFC operation even when other journeys precede it', async () => {
  const activeJourneys = Array.from({ length: 5 }, (_, index) => ({
    type: 'unrelated-saved-journey-' + index,
    journeyLabel: 'Unrelated task ' + index,
    currentQuestion: 'x'.repeat(850)
  }));
  activeJourneys.push({
    type: 'blocked-operation-expiry-confirmation',
    selector: 'KFC',
    journeyLabel: 'KFC in Sandton',
    currentQuestion: 'This saved KFC operation expired. Ask whether the user wants to retry this exact saved operation.',
    answerContract: { type: 'choice', values: ['yes', 'no'], aliases: { yes: ['retry', 'try again', 'continue'] } }
  });
  let prompt = '';
  const env = { AI: { run: async (_model, input) => {
    prompt = input.messages[0].content;
    return { response: JSON.stringify({
      language: 'en', tasks: [],
      active_journey_response: {
        is_answer: true, evidence: 'Retry', answer_value: 'yes',
        journey_type: 'blocked-operation-expiry-confirmation'
      },
      clarifying_question: null
    }) };
  } } };
  const context = {
    activeJourney: { type: 'multiple-active-journeys' },
    activeJourneys
  };
  const messages = buildMessages('Retry', context);
  assert.match(messages[0].content, /blocked-operation-expiry-confirmation/);
  assert.match(messages[0].content, /KFC in Sandton/);
  assert.match(messages[0].content, /This saved KFC operation expired/);
  const result = await interpretMessage(env, 'Retry', context);
  assert.match(prompt, /blocked-operation-expiry-confirmation/);
  assert.match(prompt, /KFC in Sandton/);
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.active_journey_response.is_answer, true);
  assert.equal(result.interpretation.active_journey_response.journey_type, 'blocked-operation-expiry-confirmation');
});
