import test from 'node:test';
import assert from 'node:assert/strict';
import { createLegacyFoodOrderStore } from '../src/core/compatibility/legacyFoodOrderStore.js';
import { createOwnershipGuardedD1 } from '../src/core/transport/ownershipGuardedDatabase.js';

function makeDb() {
  const calls=[];
  const db={
    prepare(sql) {
      let values=[];
      return {
        bind(...args){values=args;return this;},
        async run(){calls.push({kind:'run',sql,values});return {meta:{changes:1}};}
      };
    },
    async batch(statements) {
      calls.push({kind:'batch',count:statements.length});
      const results=[];
      for(const statement of statements)results.push(await statement.run());
      return results;
    }
  };
  return {db,calls};
}

test('Core quarantines all stale food notice claims in one ownership-guarded D1 batch',async()=>{
  const {db,calls}=makeDb();
  let ownershipChecks=0;
  const guarded=createOwnershipGuardedD1(db,async()=>{ownershipChecks++;});
  const store=createLegacyFoodOrderStore(guarded);
  const result=await store.quarantineStaleNoticeClaims({now:900000,staleBefore:600000});
  assert.equal(result.ok,true);
  assert.equal(result.updated,8);
  assert.equal(calls[0].kind,'batch');
  assert.equal(calls[0].count,8);
  assert.equal(ownershipChecks,1);
  assert.equal(calls.filter(x=>x.kind==='run').length,8);
  assert.ok(calls.every(x=>x.kind!=='run'||x.sql.includes("SET ")||x.sql.includes("SET\n")));
});

test('Core records restaurant notification outbox linkage under the same ownership fence',async()=>{
  const {db,calls}=makeDb();
  let ownershipChecks=0;
  const store=createLegacyFoodOrderStore(createOwnershipGuardedD1(db,async()=>{ownershipChecks++;}));
  const result=await store.recordCoreNotificationQueued({orderId:'order_123',outboxId:'outbox-123',now:1234});
  assert.equal(result.ok,true);
  assert.equal(ownershipChecks,1);
  assert.equal(calls.length,1);
  assert.match(calls[0].sql,/core_notification_queued_at/);
  assert.deepEqual(calls[0].values,[1234,'outbox-123','order_123']);
});

test('Core rejects malformed stale-notice recovery windows',async()=>{
  const {db,calls}=makeDb();
  const store=createLegacyFoodOrderStore(db);
  const result=await store.quarantineStaleNoticeClaims({now:10,staleBefore:11});
  assert.equal(result.code,'LEGACY_FOOD_NOTICE_RECOVERY_INVALID');
  assert.equal(calls.length,0);
});

test('Core resolves an uncertain restaurant notification with audit in one fenced batch',async()=>{
  const {db,calls}=makeDb();
  let ownershipChecks=0;
  const store=createLegacyFoodOrderStore(createOwnershipGuardedD1(db,async()=>{ownershipChecks++;}));
  const result=await store.resolveRestaurantNotification({
    reconciliationId:'recon_123456',orderId:'order_123',resolution:'REJECTED',
    reviewer:'operator-1',evidenceReference:'provider-ticket-123',now:900000,staleBefore:600000
  });
  assert.equal(result.ok,true);
  assert.equal(result.changes,1);
  assert.equal(result.auditChanges,1);
  assert.equal(ownershipChecks,1);
  assert.equal(calls[0].kind,'batch');
  assert.equal(calls[0].count,2);
  assert.match(calls[1].sql,/operations_reconciliation_audit/);
  assert.deepEqual(calls[1].values,['recon_123456','REJECTED','operator-1','provider-ticket-123',900000,'order_123',600000]);
});

test('Core refuses operator notification resolution without sufficient evidence',async()=>{
  const {db,calls}=makeDb();
  const store=createLegacyFoodOrderStore(db);
  const result=await store.resolveRestaurantNotification({
    reconciliationId:'recon_123456',orderId:'order_123',resolution:'SENT',
    reviewer:'x',evidenceReference:'short',now:900000,staleBefore:600000
  });
  assert.equal(result.code,'LEGACY_FOOD_NOTIFICATION_RESOLUTION_INVALID');
  assert.equal(calls.length,0);
});
