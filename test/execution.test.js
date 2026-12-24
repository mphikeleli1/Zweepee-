import test from "node:test";
import assert from "node:assert/strict";
import { executeApprovedAction, reconcileAttempt } from "../src/core/execution.js";
import { hashActionPayload } from "../src/core/d1ExecutionStore.js";

const plan = {
  planId:"plan-1", actorId:"actor-1", taskId:"task-1", action:"PLACE_ORDER",
  target:"merchant-1", payload:{items:[{sku:"A",quantity:1}]},
  payloadHash:"hash-1", stateVersion:4, providerKey:"merchant-api"
};
function harness() {
  const calls=[];
  const store={
    async beginExecution(args){calls.push(["begin",args]);return {attemptId:"attempt-1",planId:"plan-1",
      actorId:"actor-1",taskId:"task-1",providerKey:"merchant-api",action:"PLACE_ORDER",
      target:"merchant-1",payload:{items:[{sku:"A",quantity:1}]},payloadHash:"hash-1",stateVersion:4};},
    async markUncertain(args){calls.push(["uncertain",args]);return {status:"RECONCILING"};},
    async markFailed(args){calls.push(["failed",args]);return {status:"FAILED"};},
    async completeVerified(args){calls.push(["complete",args]);return {status:"COMPLETED",receiptId:"receipt-1"};}
  };
  return {store,calls};
}

test("payload hash is stable across object key order", async()=>{
  assert.equal(await hashActionPayload({b:2,a:1}),await hashActionPayload({a:1,b:2}));
});

test("verified provider receipt is the only completion path",async()=>{
  const {store,calls}=harness();
  const result=await executeApprovedAction({store,plan,approvalId:"approval-1",idempotencyKey:"idem-1",
    adapter:{providerKey:"merchant-api",async execute(){return {status:"succeeded",receipt:{id:"R1"}};},
      async verifyReceipt(){return {verified:true,providerReference:"R1"};},async reconcile(){return {status:"unknown"};}}});
  assert.equal(result.status,"COMPLETED");
  assert.equal(calls.filter(([name])=>name==="complete").length,1);
});

test("provider exception never becomes a success",async()=>{
  const {store,calls}=harness();
  const result=await executeApprovedAction({store,plan,approvalId:"approval-1",idempotencyKey:"idem-2",
    adapter:{providerKey:"merchant-api",async execute(){throw new Error("timeout");},
      async verifyReceipt(){throw new Error("must not run");},async reconcile(){return {status:"unknown"};}}});
  assert.equal(result.status,"RECONCILING");
  assert.equal(calls.filter(([name])=>name==="complete").length,0);
});

test("unverified receipt is held for reconciliation",async()=>{
  const {store,calls}=harness();
  const result=await executeApprovedAction({store,plan,approvalId:"approval-1",idempotencyKey:"idem-3",
    adapter:{providerKey:"merchant-api",async execute(){return {status:"succeeded",receipt:{id:"R2"}};},
      async verifyReceipt(){return {verified:false};},async reconcile(){return {status:"unknown"};}}});
  assert.equal(result.status,"RECONCILING");
  assert.equal(calls.filter(([name])=>name==="complete").length,0);
});

test("reconciliation also requires a verified receipt",async()=>{
  const {store,calls}=harness();
  const result=await reconcileAttempt({store,attempt:{attemptId:"attempt-2",actorId:"actor-1",idempotencyKey:"idem-4"},
    adapter:{async reconcile(){return {status:"succeeded",receipt:{id:"R3"}};},
      async verifyReceipt(){return {verified:false};}}});
  assert.equal(result.status,"RECONCILING");
  assert.equal(calls.filter(([name])=>name==="complete").length,0);
});


test("receipt verifier exception is recoverable, never left STARTED",async()=>{
  const {store,calls}=harness();
  const result=await executeApprovedAction({store,plan,approvalId:"approval-1",idempotencyKey:"idem-5",
    adapter:{providerKey:"merchant-api",async execute(){return {status:"succeeded",receipt:{id:"R4"}};},
      async verifyReceipt(){throw new Error("verification unavailable");},async reconcile(){return {status:"unknown"};}}});
  assert.equal(result.status,"RECONCILING");
  assert.equal(calls.filter(([name])=>name==="uncertain").length,1);
  assert.equal(calls.filter(([name])=>name==="complete").length,0);
});

test("execution uses only the plan material returned by Core, not caller-supplied fields",async()=>{
  const {store,calls}=harness();
  const observed=[];
  const forged={...plan,target:"attacker-target",payload:{items:[{sku:"EVIL",quantity:99}]}};
  await executeApprovedAction({store,plan:forged,approvalId:"approval-1",idempotencyKey:"idem-forged",
    adapter:{providerKey:"merchant-api",async execute(args){observed.push(args);return {status:"failed"};},
      async verifyReceipt(){throw new Error("must not run");},async reconcile(){return {status:"unknown"};}}});
  assert.equal(observed[0].target,"merchant-1");
  assert.deepEqual(observed[0].payload,{items:[{sku:"A",quantity:1}]});
  assert.equal(calls.find(([name])=>name==="begin")[1].expectedProviderKey,"merchant-api");
});

test("Core rejects an execution attempt with no authoritative plan material",async()=>{
  const {store,calls}=harness();
  store.beginExecution=async()=>({attemptId:"attempt-1",providerKey:"merchant-api"});
  const result=await executeApprovedAction({store,plan,approvalId:"approval-1",idempotencyKey:"idem-invalid",
    adapter:{providerKey:"merchant-api",async execute(){throw new Error("must not execute");},
      async verifyReceipt(){throw new Error("must not verify");},async reconcile(){return {status:"unknown"};}}});
  assert.equal(result.status,"RECONCILING");
  assert.equal(calls.filter(([name])=>name==="uncertain").length,1);
});
