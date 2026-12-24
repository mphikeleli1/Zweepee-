import test from "node:test";
import assert from "node:assert/strict";
import { prepareInterpretedAction } from "../src/core/actionPlanning.js";

const previousTask={id:"t1",actorId:"a1",stateVersion:3,status:"NEEDS_INPUT"};
const readyTask={...previousTask,stateVersion:4,status:"READY_FOR_VALIDATION"};
const proposal={taskId:"t1",stateVersion:3,intent:"search accommodation",requestedCapability:"ACCOMMODATION",
  requestedAction:"SEARCH",entities:{city:"Durban"},missingInformation:[]};

test("action planning refuses to create a plan without a bound WhatsApp identity",async()=>{
  await assert.rejects(()=>prepareInterpretedAction({proposal,previousTask,readyTask,
    registry:{},executionStore:{}}),{code:"ACTION_PLANNING_DEPENDENCY_MISSING"});
});

test("unconfigured capability is reported without creating a plan",async()=>{
  let saved=0;
  const result=await prepareInterpretedAction({proposal,previousTask,readyTask,identityId:"i1",
    registry:{async resolve(){return {status:"NOT_CONFIGURED"};}},adapters:{},
    executionStore:{async savePlan(){saved++;}}});
  assert.equal(result.status,"NOT_CONFIGURED");assert.equal(saved,0);
});

test("prepared provider action becomes an immutable hashed review plan",async()=>{
  let saved;
  const adapter={providerKey:"provider-1",supports:()=>true,async prepare(){return {
    capability:"ACCOMMODATION",action:"SEARCH",target:"provider-search",payload:{city:"Durban"},summary:"Search accommodation in Durban."
  };},async execute(){return {status:"uncertain"};},async reconcile(){return {status:"unknown"};},
    async verifyReceipt(){return {verified:false};}};
  const result=await prepareInterpretedAction({proposal,previousTask,readyTask,identityId:"i1",
    registry:{async resolve(){return {status:"READY",providerKey:"provider-1",capability:{operation_class:"GENERAL"}};}},adapters:{"provider-1":adapter},
    executionStore:{async savePlan(value){saved=value;return {planId:"p1",...value};}}});
  assert.equal(result.status,"REVIEW_REQUIRED");assert.equal(saved.identityId,"i1");assert.equal(saved.payload.city,"Durban");
  assert.match(saved.payloadHash,/^[a-f0-9]{64}$/);assert.equal(result.plan.payload,undefined);
});

test("stale proposal cannot prepare a provider action",async()=>{
  await assert.rejects(()=>prepareInterpretedAction({proposal:{...proposal,stateVersion:2},previousTask,readyTask,identityId:"i1",
    registry:{},executionStore:{}}),{code:"ACTION_PROPOSAL_TASK_BINDING_INVALID"});
});

test("unclassified consequential provider cannot prepare an action",async()=>{
  let prepared=0,saved=0;
  const adapter={providerKey:"provider-1",supports:()=>true,async prepare(){prepared++;return {
    capability:"ACCOMMODATION",action:"SEARCH",target:"t",payload:{},summary:"Prepared."
  };},async execute(){},async reconcile(){},async verifyReceipt(){}};
  const result=await prepareInterpretedAction({proposal,previousTask,readyTask,identityId:"i1",
    registry:{async resolve(){return {status:"READY",providerKey:"provider-1",
      capability:{operation_class:"UNCLASSIFIED"}};}},adapters:{"provider-1":adapter},
    executionStore:{async savePlan(){saved++;}}});
  assert.equal(result.status,"PREPARATION_ONLY");
  assert.equal(prepared,0);
  assert.equal(saved,0);
});
