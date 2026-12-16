import test from 'node:test';
import assert from 'node:assert/strict';
import { EmploymentJourneyEngine } from '../src/employment/journeyEngine.js';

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
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.claimBlockedOperation('+27 82 000 0000', operation.id, 'claim-a', 500);
  assert.equal(result.success, true);
  assert.equal(result.operation.status, 'CLAIMED');
  assert.equal(result.operation.claimToken, 'claim-a');
  assert.equal(result.operation.leaseUntil, 30500);
  assert.equal(result.operation.attempts, 1);
  assert.equal(JSON.parse(db.row.state_json).blockedOperations[0].status, 'CLAIMED');
});

test('a live claim lease prevents a second retry from starting', async () => {
  const claimed = { ...operation, status: 'CLAIMED', claimToken: 'first', leaseUntil: 9000 };
  const engine = new EmploymentJourneyEngine(fakeDb({ blockedOperations: [claimed] }));
  const result = await engine.claimBlockedOperation('27820000000', operation.id, 'second', 1000);
  assert.equal(result.success, false);
  assert.equal(result.status, 'BUSY');
});

test('an expired blocked operation is retained and is not claimed', async () => {
  const expired = { ...operation, expiresAt: 400 };
  const db = fakeDb({ blockedOperations: [expired] });
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.claimBlockedOperation('27820000000', operation.id, 'claim-expired', 500);
  assert.equal(result.success, false);
  assert.equal(result.status, 'EXPIRED');
  assert.equal(JSON.parse(db.row.state_json).blockedOperations[0].status, 'BLOCKED');
});

test('compare-and-set conflict prevents a stale snapshot from claiming an operation', async () => {
  const db = fakeDb({ blockedOperations: [operation] });
  const engine = new EmploymentJourneyEngine(db);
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
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.claimBlockedOperation('27820000000', operation.id, 'recovery-owner', 5000);
  assert.equal(result.success, true);
  assert.equal(result.operation.status, 'CLAIMED');
  assert.equal(result.operation.claimToken, 'recovery-owner');
  assert.equal(result.operation.attempts, 1);
});
