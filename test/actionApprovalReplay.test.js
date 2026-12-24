import test from "node:test";
import assert from "node:assert/strict";
import { createActionApprovalProtocolHandler } from "../src/security/actionApprovalProtocolHandler.js";

test("replayed approval callback never invokes provider execution twice",async()=>{
  let executions=0,replies=0;
  const adapter={
    providerKey:"p1",supports:()=>true,
    async prepare(){return {};},
    async execute(){executions++;return {status:"succeeded",receipt:{id:"r1"}};},
    async verifyReceipt(){return {verified:true,providerReference:"r1"};},
    async reconcile(){return {status:"unknown"};}
  };
  const handler=createActionApprovalProtocolHandler({
    challengeStore:{
      async inspect(){return {planId:"plan-1",replayed:true};},
      async consume(){return {status:"APPROVED",approvalId:"approval-1",planId:"plan-1",replayed:true};}
    },
    executionStore:{async getPlan(){return {planId:"plan-1",capability:"FOOD",action:"ORDER",providerKey:"p1"};},
      async getApprovalState(){return {status:"CONSUMED",attemptId:"attempt-1",attemptStatus:"SUCCEEDED"};}},
    adapters:{p1:adapter},
    sendReply:async()=>{replies++;}
  });
  const responseJson=JSON.stringify({flow_token:"act_token",decision:"APPROVE"});
  const event={
    kind:"PROTOCOL",actorId:"a1",identityId:"i1",
    payload:{
      from:"wa-user",
      interaction:{type:"nfm_reply",nfm_reply:{name:"flow",response_json:responseJson}}
    }
  };
  const result=await handler(event);
  assert.equal(result.status,"APPROVAL_ALREADY_RECEIVED");
  assert.equal(executions,0);
  assert.equal(replies,1);
});


test("approval cannot be granted for a task that is no longer the active conversation task",async()=>{
  const {store,db,challenge}=harness();
  db.activeTaskId="another-task";
  await assert.rejects(store.consume({token:challenge.token,actorId:"actor-1",identityId:"identity-1",decision:"APPROVE"}),
    error=>error.code==="ACTION_APPROVAL_ATOMIC_COMMIT_FAILED");
  assert.equal(db.approvals.length,0);
  assert.equal(db.consents.length,0);
});
