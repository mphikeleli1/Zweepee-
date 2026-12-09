import test from 'node:test';
import assert from 'node:assert/strict';
import { IdempotencyManager } from '../src/lib/idempotency.js';

function makeDb() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              if (sql.includes('INSERT INTO idempotency_events')) {
                const [key, updatedAt, token] = args;
                if (rows.has(key)) return { meta: { changes: 0 } };
                rows.set(key, { idempotency_key: key, status: 'PROCESSING', updated_at: updatedAt, data_json: null, lock_token: token });
                return { meta: { changes: 1 } };
              }
              if (sql.startsWith('UPDATE idempotency_events') && sql.includes("SET status='PROCESSING'")) {
                const [updatedAt, token, key, oldUpdatedAt, oldToken] = args;
                const row = rows.get(key);
                if (!row || row.status !== 'PROCESSING' || row.updated_at !== oldUpdatedAt || row.lock_token !== oldToken) return { meta: { changes: 0 } };
                Object.assign(row, { updated_at: updatedAt, lock_token: token, data_json: null });
                return { meta: { changes: 1 } };
              }
              if (sql.startsWith('UPDATE idempotency_events') && sql.includes("SET status='COMPLETED'")) {
                const [updatedAt, data, key, token] = args;
                const row = rows.get(key);
                if (!row || row.status !== 'PROCESSING' || row.lock_token !== token) return { meta: { changes: 0 } };
                Object.assign(row, { status: 'COMPLETED', updated_at: updatedAt, data_json: data, lock_token: null });
                return { meta: { changes: 1 } };
              }
              if (sql.startsWith('DELETE FROM idempotency_events')) {
                const [key, token] = args;
                const row = rows.get(key);
                if (!row || row.status !== 'PROCESSING' || row.lock_token !== token) return { meta: { changes: 0 } };
                rows.delete(key);
                return { meta: { changes: 1 } };
              }
              throw new Error('Unexpected SQL: ' + sql);
            },
            async first() {
              if (sql.startsWith('SELECT status')) {
                return rows.get(args[0]) || null;
              }
              throw new Error('Unexpected SELECT: ' + sql);
            }
          };
        }
      };
    }
  };
}

test('a stale payment claim can be reclaimed with a new owner token', async () => {
  const db = makeDb();
  const firstManager = new IdempotencyManager(db);
  const first = await firstManager.checkAndLock('payment-event-1');
  assert.equal(first.isDuplicate, false);

  const row = db.rows.get('payment-event-1');
  row.updated_at = Date.now() - 180000;

  const secondManager = new IdempotencyManager(db);
  const second = await secondManager.checkAndLock('payment-event-1');
  assert.equal(second.isDuplicate, false);
  assert.notEqual(second.record.ownerToken, first.record.ownerToken);

  await assert.rejects(
    firstManager.complete('payment-event-1', { paid: true }),
    error => error?.code === 'IDEMPOTENCY_OWNERSHIP_LOST'
  );
  assert.equal(await firstManager.release('payment-event-1'), false);
  assert.equal(db.rows.get('payment-event-1').lock_token, second.record.ownerToken);

  await secondManager.complete('payment-event-1', { paid: true });
  assert.equal(db.rows.get('payment-event-1').status, 'COMPLETED');
  assert.equal(db.rows.get('payment-event-1').lock_token, null);
});

test('a completed payment event cannot be reclaimed', async () => {
  const db = makeDb();
  const manager = new IdempotencyManager(db);
  const claim = await manager.checkAndLock('payment-event-2');
  await manager.complete('payment-event-2', { paid: true });
  const duplicate = await manager.checkAndLock('payment-event-2');
  assert.equal(duplicate.isDuplicate, true);
  assert.equal(duplicate.record.status, 'COMPLETED');
  assert.equal(claim.isDuplicate, false);
});
