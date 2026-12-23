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
  const manager = new IdempotencyManager(makeDb({ status:'PROCESSING', lock_token:'claim-A', updated_at:Date.now() }));
  assert.equal(await manager.assertOwned('paystack_CHARGE_123', 'claim-A'), true);
});

test('D1 idempotency ownership assertion rejects a completed or replaced claim', async () => {
  const completed = new IdempotencyManager(makeDb({ status:'COMPLETED', lock_token:null, updated_at:Date.now() }));
  await assert.rejects(
    completed.assertOwned('paystack_CHARGE_123', 'claim-A'),
    error => error.code === 'IDEMPOTENCY_OWNERSHIP_LOST'
  );

  const replaced = new IdempotencyManager(makeDb({ status:'PROCESSING', lock_token:'claim-B', updated_at:Date.now() }));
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

test('D1 idempotency ownership assertion rejects an expired non-renewed claim', async () => {
  const manager = new IdempotencyManager(makeDb({
    status:'PROCESSING',lock_token:'claim-A',updated_at:Date.now()-120001
  }));
  await assert.rejects(
    manager.assertOwned('food_recovery_order_1','claim-A'),
    error => error.code === 'IDEMPOTENCY_OWNERSHIP_LOST'
  );
});

test('abandon stops local renewal but preserves the durable processing claim', async () => {
  const row = {status:'PROCESSING',lock_token:'claim-A',updated_at:Date.now()};
  const manager = new IdempotencyManager(makeDb(row));
  manager.claimTokens.set('food_recovery_order_1','claim-A');
  manager.leaseLost.set('food_recovery_order_1',()=>false);
  assert.equal(await manager.abandon('food_recovery_order_1','claim-A'),true);
  assert.equal(manager.claimTokens.has('food_recovery_order_1'),false);
  assert.equal(row.status,'PROCESSING');
});

function makeAtomicD1() {
  const rows = new Map();
  return {
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async run() {
          if (sql.includes('INSERT INTO idempotency_events')) {
            const [key,status,updatedAt,dataJson,token] = args;
            if (rows.has(key)) return {meta:{changes:0}};
            rows.set(key,{status,updated_at:updatedAt,data_json:dataJson,lock_token:token});
            return {meta:{changes:1}};
          }
          if (sql.includes("SET status='COMPLETED'")) {
            const [updatedAt,dataJson,key,token] = args;
            const row=rows.get(key);
            if (!row||row.status!=='PROCESSING'||row.lock_token!==token) return {meta:{changes:0}};
            Object.assign(row,{status:'COMPLETED',updated_at:updatedAt,data_json:dataJson,lock_token:null});
            return {meta:{changes:1}};
          }
          return {meta:{changes:0}};
        },
        async first() {
          const key=args[0];
          const row=rows.get(key);
          return row ? {...row} : null;
        }
      };
    }
  };
}

test('two concurrent recovery workers cannot own the same D1 claim', async () => {
  const db=makeAtomicD1();
  const first=new IdempotencyManager(db);
  const second=new IdempotencyManager(db);
  const a=await first.checkAndLock('food_operator_recovery_order_1_tx_1');
  const b=await second.checkAndLock('food_operator_recovery_order_1_tx_1');
  assert.equal(a.isDuplicate,false);
  assert.equal(b.isDuplicate,true);
  assert.equal(await first.assertOwned('food_operator_recovery_order_1_tx_1',a.record.ownerToken),true);
  await first.complete('food_operator_recovery_order_1_tx_1',{settled:true});
  const c=await second.checkAndLock('food_operator_recovery_order_1_tx_1');
  assert.equal(c.isDuplicate,true);
});
