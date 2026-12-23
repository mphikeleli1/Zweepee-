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

test('Core stores Paystack settlement evidence and aggregates account checks under one fence',async()=>{
  const calls=[];
  const db={
    prepare(sql){
      let values=[];
      return {
        bind(...args){values=args;return this;},
        async run(){calls.push({kind:'run',sql,values});return {meta:{changes:1}};},
        async all(){
          calls.push({kind:'all',sql,values});
          return {results:[
            {account_role:'restaurant',state:'SETTLED',scan_complete:1,match_count:1},
            {account_role:'courier',state:'SETTLED',scan_complete:1,match_count:1},
            {account_role:'platform',state:'SETTLED',scan_complete:1,match_count:1}
          ]};
        }
      };
    },
    async batch(statements){
      calls.push({kind:'batch',count:statements.length});
      const results=[];for(const statement of statements)results.push(await statement.run());
      return results;
    }
  };
  let ownershipChecks=0;
  const store=createLegacyFoodOrderStore(createOwnershipGuardedD1(db,async()=>{ownershipChecks++;}));
  const result=await store.recordFoodSettlementReconciliation({
    orderId:'order_123',accountRole:'restaurant',accountCode:'ACCT_ABCDEF',
    accountState:'SETTLED',scanComplete:true,
    matches:[{settlementId:'settlement-1',settlementStatus:'success',transactionStatus:'success',
      transactionId:'123456',transactionReference:'mrai-ref-123',settlementDate:'2026-12-23',currency:'ZAR'}],
    checkedAt:900000,reason:null,transactionId:'123456'
  });
  assert.equal(result.ok,true);
  assert.equal(result.aggregateState,'SETTLED');
  assert.equal(calls[0].kind,'batch');
  assert.equal(calls[0].count,2);
  assert.equal(calls[1].kind,'run');
  assert.equal(calls[2].kind,'run');
  assert.equal(calls[3].kind,'all');
  assert.equal(calls[4].kind,'run');
  assert.equal(ownershipChecks,4);
  assert.match(calls[4].sql,/settlement_reconciliation_state/);
});

test('Core rejects settlement evidence that is not tied to a valid paid transaction reference',async()=>{
  const {db,calls}=makeDb();
  const store=createLegacyFoodOrderStore(db);
  const result=await store.recordFoodSettlementReconciliation({
    orderId:'order_123',accountRole:'platform',accountCode:'none',
    accountState:'UNKNOWN',scanComplete:false,matches:[],checkedAt:900000,
    transactionId:''
  });
  assert.equal(result.code,'LEGACY_FOOD_SETTLEMENT_RECONCILIATION_INVALID');
  assert.equal(calls.length,0);
});
