import test from "node:test";
import assert from "node:assert/strict";
import { Core3CapabilityRegistry } from "../src/core3/capabilityRegistry.js";
import { createCore3Executor } from "../src/core3/executor.js";

function descriptor(overrides = {}) {
  return {
    id:"orders.create",version:"1.2.3",intents:["FOOD_ORDER"],risk:"HIGH",
    requiresApproval:true,enabled:true,prepareSideEffectFree:true,idempotencyMode:"PROVIDER_KEY",
    health:async()=>({ready:true}),
    authorize:async()=>true,
    policy:async()=>({allowed:true}),
    prepare:async()=>({ok:true,payload:{orderId:"order-1"}}),
    execute:async()=>({ok:true,providerReference:"provider-1"}),
    reconcile:async()=>({status:"UNKNOWN"}),
    ...overrides
  };
}

function setup({ capability = descriptor(), operation = {}, claim = {}, execute, recoveryPending = [] } = {}) {
  const calls = [];
  const store = {
    listPreparedOperations:async()=>[],
    promoteExpiredExecutionLeases:async scope=>{calls.push("promote-expired:"+scope.actorId);return {promoted:2};},
    listRecoveryRequiredOperations:async()=>recoveryPending,
    reconcileCompletedOperation:async()=>{calls.push("reconciled-completed");return {status:"COMPLETED"};},
    requeueOperationAfterConfirmedNoEffect:async()=>{calls.push("requeued");return {status:"PREPARED"};},
    loadOperation:async()=>({operationId:"op-1",operationKey:"a".repeat(64),
      capabilityId:"orders.create",capabilityVersion:"1.2.3",taskHash:"b".repeat(64),
      status:"PREPARED",task:{taskId:"task-1"},request:{orderId:"order-1"},...operation}),
    claimOperation:async()=>{calls.push("claim");return {claimed:true,leaseToken:"lease-1",request:{orderId:"order-1"},attemptCount:1,...claim};},
    completeOperation:async()=>{calls.push("complete");return {status:"COMPLETED",taskState:"COMPLETED"};},
    markOperationUncertain:async()=>{calls.push("uncertain");return {status:"RECOVERY_REQUIRED"};}
  };
  const item = descriptor({...capability,...(execute ? {execute} : {})});
  const registry = new Core3CapabilityRegistry([item]);
  return {executor:createCore3Executor({registry,store}),calls};
}

const identity={provider:"GREEN_API",eventId:"event-1",actorId:"actor-1",operationKey:"a".repeat(64)};

test("Core 3 executor checks exact capability version before claiming",async()=>{
  const {executor,calls}=setup({operation:{capabilityVersion:"9.9.9"}});
  const result=await executor.execute(identity,{assertOwned:async()=>true});
  assert.equal(result.code,"CAPABILITY_VERSION_UNAVAILABLE");
  assert.deepEqual(calls,[]);
});

test("Core 3 executor never claims an unhealthy capability",async()=>{
  const {executor,calls}=setup({capability:{health:async()=>({ready:false,code:"OFFLINE"})}});
  const result=await executor.execute(identity,{assertOwned:async()=>true});
  assert.equal(result.code,"OFFLINE");
  assert.deepEqual(calls,[]);
});

test("Core 3 executor passes stable idempotency identity and persists completion",async()=>{
  let received;
  const {executor,calls}=setup({execute:async context=>{
    received=context;
    return {ok:true,providerReference:"provider-1"};
  }});
  const result=await executor.execute(identity,{assertOwned:async()=>true});
  assert.equal(result.status,"COMPLETED");
  assert.equal(received.idempotencyKey,identity.operationKey);
  assert.equal(received.leaseToken,"lease-1");
  assert.deepEqual(calls,["claim","complete"]);
});

test("Core 3 executor persists uncertainty then propagates sender fence loss",async()=>{
  let checks=0;
  let executed=false;
  const {executor,calls}=setup({execute:async()=>{executed=true;return {ok:true};}});
  await assert.rejects(()=>executor.execute(identity,{assertOwned:async()=>{
    checks++;
    if(checks===3) throw new Error("SENDER_FENCE_LOST");
  }}),/SENDER_FENCE_LOST/);
  assert.equal(executed,false);
  assert.ok(calls.includes("uncertain"));
});

test("Core 3 executor records uncertain provider outcomes and does not retry",async()=>{
  const {executor,calls}=setup({execute:async()=>{throw new Error("network timeout");}});
  const result=await executor.execute(identity,{assertOwned:async()=>true});
  assert.equal(result.status,"RECOVERY_REQUIRED");
  assert.deepEqual(calls,["claim","uncertain"]);
});

test("Core 3 executor returns a completed result without executing twice",async()=>{
  const {executor,calls}=setup({operation:{status:"COMPLETED",result:{ok:true}}});
  const result=await executor.execute(identity,{assertOwned:async()=>true});
  assert.equal(result.status,"COMPLETED");
  assert.equal(result.duplicate,true);
  assert.deepEqual(calls,[]);
});

test("Core 3 bounded outbox dispatcher processes only listed durable operations",async()=>{
  const {executor}=setup();
  const result=await executor.dispatchPending(5,{actorId:"actor-1",assertOwned:async()=>true});
  assert.equal(result.scanned,0);
  assert.deepEqual(result.results,[]);
});

test("Core 3 leaves unknown provider outcomes in recovery without retrying",async()=>{
  let executed=false;
  const {executor}=setup({
    operation:{status:"RECOVERY_REQUIRED"},
    recoveryPending:[identity],
    capability:{reconcile:async()=>({status:"UNKNOWN"})},
    execute:async()=>{executed=true;return {ok:true};}
  });
  const result=await executor.reconcilePending(5,{actorId:"actor-1",assertOwned:async()=>true});
  assert.equal(result.scanned,1);
  assert.equal(result.results[0].status,"RECOVERY_REQUIRED");
  assert.equal(executed,false);
});

test("Core 3 marks an operation completed only after the provider confirms it",async()=>{
  const {executor,calls}=setup({
    operation:{status:"RECOVERY_REQUIRED"},
    recoveryPending:[identity],
    capability:{reconcile:async()=>({status:"COMPLETED",result:{ok:true,receipt:"R-1"}})}
  });
  const result=await executor.reconcilePending(5,{actorId:"actor-1",assertOwned:async()=>true});
  assert.equal(result.results[0].status,"COMPLETED");
  assert.ok(calls.includes("reconciled-completed"));
  assert.ok(!calls.includes("claim"));
});

test("Core 3 requeues only when the provider confirms no side effect occurred",async()=>{
  const {executor,calls}=setup({
    operation:{status:"RECOVERY_REQUIRED"},
    recoveryPending:[identity],
    capability:{reconcile:async()=>({status:"NOT_EXECUTED",noSideEffectConfirmed:true})}
  });
  const result=await executor.reconcilePending(5,{actorId:"actor-1",assertOwned:async()=>true});
  assert.equal(result.results[0].status,"PREPARED");
  assert.ok(calls.includes("requeued"));
  assert.ok(!calls.includes("claim"));
});

test("Core 3 recovery dispatcher leaves unknown provider outcomes in recovery",async()=>{
  const {executor}=setup();
  const result=await executor.reconcilePending(5,{actorId:"actor-1",assertOwned:async()=>true});
  assert.equal(result.scanned,0);
  assert.deepEqual(result.results,[]);
});

test("Core 3 requeues only after the capability positively confirms no provider effect",async()=>{
  const identity={provider:"GREEN_API",eventId:"event-1",actorId:"actor-1",operationKey:"a".repeat(64)};
  let requeued=0;
  const store={
    listPreparedOperations:async()=>[],
    promoteExpiredExecutionLeases:async()=>({promoted:0}),
    listRecoveryRequiredOperations:async()=>[identity],
    loadOperation:async()=>({operationId:"op-1",operationKey:identity.operationKey,
      capabilityId:"orders.create",capabilityVersion:"1.2.3",taskHash:"b".repeat(64),
      status:"RECOVERY_REQUIRED",task:{taskId:"task-1"},request:{orderId:"order-1"}}),
    claimOperation:async()=>({claimed:false}),
    completeOperation:async()=>({status:"COMPLETED"}),
    markOperationUncertain:async()=>({status:"RECOVERY_REQUIRED"}),
    reconcileCompletedOperation:async()=>({status:"COMPLETED"}),
    requeueOperationAfterConfirmedNoEffect:async()=>{requeued++;return {status:"PREPARED"};}
  };
  const capability=descriptor({
    idempotencyMode:"RECONCILE_BEFORE_RETRY",
    reconcile:async()=>({status:"NOT_EXECUTED",noSideEffectConfirmed:true})
  });
  const registry=new Core3CapabilityRegistry([capability]);
  const executor=createCore3Executor({registry,store});
  const result=await executor.reconcilePending(5,{actorId:"actor-1",assertOwned:async()=>true});
  assert.equal(result.results[0].status,"PREPARED");
  assert.equal(requeued,1);
});

test("Core 3 recovery refuses an unscoped global lease promotion",async()=>{
  const {executor}=setup();
  await assert.rejects(()=>executor.reconcilePending(5),/ACTOR_SCOPE_INVALID/);
});

test("Core 3 recovery promotes crashed expired leases before scanning recoverable operations",async()=>{
  const {executor,calls}=setup();
  const result=await executor.reconcilePending(5,{actorId:"actor-1",assertOwned:async()=>true});
  assert.equal(result.promotedExpiredLeases,2);
  assert.deepEqual(calls,["promote-expired:actor-1"]);
});


test("Core 3 recovery aborts immediately when sender ownership is lost",async()=>{
  const {executor}=setup({operation:{status:"RECOVERY_REQUIRED"},recoveryPending:[identity]});
  let checks=0;
  await assert.rejects(()=>executor.reconcilePending(5,{actorId:"actor-1",assertOwned:async()=>{
    checks++;
    if(checks===2) throw new Error("CORE3_SENDER_LOCK_FENCE_MISMATCH");
  }}),/CORE3_SENDER_LOCK_FENCE_MISMATCH/);
  assert.equal(checks,2);
});
