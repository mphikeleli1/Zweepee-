import test from 'node:test';
import assert from 'node:assert/strict';
import { IdempotencyManager } from '../src/lib/idempotency.js';

function makeDb(row, onRead = null) {
  return {
    prepare(sql) {
      return {
        bind(key) {
          return {
            async first() {
              onRead?.(sql, key);
              return row;
            }
          };
        }
      };
    }
  };
}

test('D1 idempotency ownership assertion accepts only the active matching claim', async () => {
  const manager = new IdempotencyManager(makeDb({ status:'PROCESSING', lock_token:'claim-A' }));
  assert.equal(await manager.assertOwned('paystack_CHARGE_123', 'claim-A'), true);
});

test('D1 idempotency ownership assertion rejects a completed or replaced claim', async () => {
  const completed = new IdempotencyManager(makeDb({ status:'COMPLETED', lock_token:null }));
  await assert.rejects(
    completed.assertOwned('paystack_CHARGE_123', 'claim-A'),
    error => error.code === 'IDEMPOTENCY_OWNERSHIP_LOST'
  );

  const replaced = new IdempotencyManager(makeDb({ status:'PROCESSING', lock_token:'claim-B' }));
  await assert.rejects(
    replaced.assertOwned('paystack_CHARGE_123', 'claim-A'),
    error => error.code === 'IDEMPOTENCY_OWNERSHIP_LOST'
  );
});

test('D1 idempotency ownership assertion fails closed without a D1 claim token', async () => {
  const manager = new IdempotencyManager(null, null);
  await assert.rejects(
    manager.assertOwned('paystack_CHARGE_123'),
    error => error.code === 'IDEMPOTENCY_OWNERSHIP_UNAVAILABLE'
  );
});
