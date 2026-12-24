import test from "node:test";
import assert from "node:assert/strict";
import { createActionApprovalProtocolHandler } from "../src/security/actionApprovalProtocolHandler.js";

function makeAdapter() {
  return {providerKey:"provider-1",supports:()=>true,
    async prepare(){return {};},
    async execute(){return {status:"succeeded",receipt:{reference:"R-1"}};},
    async verifyReceipt(){return {verified:true,providerReference:"R-1"};},
    async reconcile(){return {status:"unknown"};}
  };
}
const event=(decision)=>({kind:"PROTOCOL",actorId:"actor-1",identityId:"identity-1",
  payload:{from:"whatsapp-user",interaction:{type:"nfm_reply",nfm_reply:{name:"flow",
    response_json:JSON.stringify({flow_token:"act_secure-token",decision})}}}});

test("decline consumes the exact challenge without executing a provider",async()=>{
  const calls=[];
  const handler=createActionApprovalProtocolHandler({
    challengeStore:{async consume(args){calls.push(["consume",args]);return {status:"DECLINED"};}},
    executionStore:{async getPlan(){throw new Error("must not read or execute");}},
    adapters:{},sendReply:async args=>calls.push(["reply",args])
  });
  const result=await handler(event("DECLINE"));
  assert.equal(result.status,"DECLINED");
  assert.equal(calls.filter(([name])=>name==="consume").length,1);
  assert.equal(calls.filter(([name])=>name==="reply").length,1);
});

test("approval is bound to a live plan and only completes with a verified provider receipt",async()=>{
  const calls=[];
  const plan={planId:"plan-1",actorId:"actor-1",taskId:"task-1",capability:"ACCOMMODATION",
    action:"SEARCH",target:"provider-search",payload:{city:"Durban"},payloadHash:"hash",
    stateVersion:4,providerKey:"provider-1"};
  const executionStore={
    async getPlan(){return plan;},
    async beginExecution(args){calls.push(["begin",args]);return {attemptId:"attempt-1"};},
    async completeVerified(args){calls.push(["complete",args]);return {status:"COMPLETED",receiptId:"receipt-1"};},
    async markUncertain(){throw new Error("must not reconcile a verified result");},
    async markFailed(){throw new Error("must not fail a verified result");}
  };
  const challengeStore={
    async inspect(args){calls.push(["inspect",args]);return {planId:"plan-1"};},
    async consume(args){calls.push(["consume",args]);return {status:"APPROVED",approvalId:"approval-1",planId:"plan-1"};}
  };
  const handler=createActionApprovalProtocolHandler({challengeStore,executionStore,
    adapters:{"provider-1":makeAdapter()},sendReply:async args=>calls.push(["reply",args])});
  const result=await handler(event("APPROVE"));
  assert.equal(result.status,"COMPLETED");
  assert.equal(calls.find(([name])=>name==="begin")[1].approvalId,"approval-1");
  assert.equal(calls.filter(([name])=>name==="complete").length,1);
});

test("an arbitrary text YES is not a structured approval callback",async()=>{
  const handler=createActionApprovalProtocolHandler({challengeStore:{},executionStore:{},adapters:{}});
  await assert.rejects(()=>handler({kind:"FREEFORM_TEXT",actorId:"actor-1",identityId:"identity-1",text:"YES"}),
    {code:"ACTION_APPROVAL_PROTOCOL_INVALID"});
});
