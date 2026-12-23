import test from 'node:test';
import assert from 'node:assert/strict';
import { EmploymentCandidateJourneyCoordinator } from '../src/core/adapters/employmentCandidateJourneyCoordinator.js';

function durableJourneyDb() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              assert.match(sql, /SELECT state_json, updated_at FROM mrai_journey_state/);
              return rows.get(args[0]) || null;
            },
            async run() {
              if (sql.includes('INSERT INTO mrai_journey_state')) {
                const [phone, state_json, updated_at] = args;
                rows.set(phone, { state_json, updated_at });
                return { meta: { changes: 1 } };
              }
              if (sql.includes('UPDATE mrai_journey_state SET state_json')) {
                const [state_json, updated_at, phone, expectedUpdatedAt, expectedState] = args;
                const current = rows.get(phone);
                if (!current || current.updated_at !== expectedUpdatedAt || current.state_json !== expectedState) {
                  return { meta: { changes: 0 } };
                }
                rows.set(phone, { state_json, updated_at });
                return { meta: { changes: 1 } };
              }
              throw new Error('Unexpected D1 statement: ' + sql);
            }
          };
        }
      };
    }
  };
}

const phone = '+27 82 000 0000';
const blocked = {
  id: 'op-kfc-sandton',
  kind: 'PUBLIC_RESTAURANT_ORDER',
  brandId: 'kfc',
  brandName: 'KFC',
  label: 'KFC in Sandton',
  area: 'Sandton',
  stage: 'DISCOVER',
  status: 'BLOCKED',
  createdAt: 100,
  expiresAt: Date.now() + 30 * 60 * 1000,
  attempts: 0
};

test('blocked operation survives a fresh engine instance through the D1 checkpoint', async () => {
  const db = durableJourneyDb();
  const firstProcess = new EmploymentCandidateJourneyCoordinator(db);
  const saved = await firstProcess.saveUniversalJourneyState(phone, {
    blockedOperations: [blocked]
  });
  assert.equal(saved.success, true);
  assert.ok(db.rows.has('27820000000'));

  // Simulate a later inbound WhatsApp message handled by a fresh Worker isolate.
  const secondProcess = new EmploymentCandidateJourneyCoordinator(db);
  const restored = await secondProcess.getUniversalJourneyState(phone);
  assert.equal(restored.status, 'RESTORED');
  assert.deepEqual(restored.state.blockedOperations, [blocked]);
  assert.equal(restored.state.blockedOperations[0].area, 'Sandton');
});

test('Retry fails closed when the D1 journey row is missing', async () => {
  const db = durableJourneyDb();
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  const restored = await engine.getUniversalJourneyState(phone);
  assert.equal(restored.status, 'EMPTY');
  const claim = await engine.claimBlockedOperation(phone, blocked.id, 'claim-without-row', Date.now());
  assert.equal(claim.success, false);
  assert.equal(claim.status, 'NOT_FOUND');
});

test('a D1-backed retry claim is visible to a second Worker isolate', async () => {
  const db = durableJourneyDb();
  const writer = new EmploymentCandidateJourneyCoordinator(db);
  await writer.saveUniversalJourneyState(phone, { blockedOperations: [blocked] });

  const firstRetry = new EmploymentCandidateJourneyCoordinator(db);
  const firstClaim = await firstRetry.claimBlockedOperation(phone, blocked.id, 'claim-one', Date.now());
  assert.equal(firstClaim.success, true);

  const secondRetry = new EmploymentCandidateJourneyCoordinator(db);
  const secondClaim = await secondRetry.claimBlockedOperation(phone, blocked.id, 'claim-two', Date.now() + 1);
  assert.equal(secondClaim.success, false);
  assert.equal(secondClaim.status, 'BUSY');

  const restored = await secondRetry.getUniversalJourneyState(phone);
  assert.equal(restored.state.blockedOperations[0].status, 'CLAIMED');
  assert.equal(restored.state.blockedOperations[0].claimToken, 'claim-one');
});
