import test from "node:test";
import assert from "node:assert/strict";
import { createCore3Scheduler } from "../src/core3/scheduler.js";

function setup(tasks) {
  const calls=[];
  const store={
    listRunnableTasks:async(limit,scope)=>{calls.push(["scan",limit,scope]);return tasks;},
    createApproval:async(_event,taskId,expiresAt)=>{
      calls.push(["approval",taskId,expiresAt]);
      return {approvalId:"approval-1",taskHash:"a".repeat(64),expiresAt};
    },
    markTaskReady:async(_event,taskId,approvalId)=>{
      calls.push(["ready",taskId,approvalId]);
      return {status:"READY"};
    },
    createOperation:async(_event,options)=>{
      calls.push(["operation",options.taskId,options.approvalId]);
      return {operationKey:"b".repeat(64),status:"PREPARED"};
    }
  };
  const executor={dispatchPending:async limit=>({scanned:0,results:[],limit})};
  return {scheduler:createCore3Scheduler({store,executor,now:()=>1000}),calls};
}

test("Core 3 scheduler stages safe tasks and dispatches the durable outbox",async()=>{
  const {scheduler,calls}=setup([{
    provider:"GREEN_API",eventId:"event-1",actorId:"actor-1",taskId:"task-1",
    requiresApproval:false,approvalStatus:"NONE",task:{prepared:{item:"x"}},capabilityId:"commerce.food"
  }]);
  const result=await scheduler.advance({limit:10,actorId:"actor-1",assertOwned:async()=>true});
  assert.equal(result.staged[0].status,"PREPARED");
  assert.deepEqual(calls,[["scan",10,{actorId:"actor-1"}],["ready","task-1",null],["operation","task-1",null]]);
  assert.equal(result.dispatched.limit,10);
  assert.deepEqual(calls[0],["scan",10,{actorId:"actor-1"}]);
});

test("Core 3 scheduler creates exact approval and does not stage protected work",async()=>{
  const {scheduler,calls}=setup([{
    provider:"GREEN_API",eventId:"event-1",actorId:"actor-1",taskId:"task-2",
    requiresApproval:true,approvalStatus:"NONE",taskHash:"a".repeat(64),task:{prepared:{amount:100}},capabilityId:"payments"
  }]);
  const result=await scheduler.advance({limit:10,actorId:"actor-1",assertOwned:async()=>true});
  assert.equal(result.staged[0].status,"AWAITING_APPROVAL");
  assert.equal(result.staged[0].approvalId,"approval-1");
  assert.deepEqual(calls,[["scan",10,{actorId:"actor-1"}],["approval","task-2",901000]]);
});

test("Core 3 scheduler consumes a one-time approval before creating an operation",async()=>{
  const {scheduler,calls}=setup([{
    provider:"GREEN_API",eventId:"event-1",actorId:"actor-1",taskId:"task-3",
    requiresApproval:true,approvalStatus:"CONSUMED",approvalId:"approval-3",taskHash:"a".repeat(64),
    task:{prepared:{recipient:"exact-recipient"}},capabilityId:"payments"
  }]);
  const result=await scheduler.advance({limit:10,actorId:"actor-1",assertOwned:async()=>true});
  assert.equal(result.staged[0].status,"PREPARED");
  assert.deepEqual(calls,[["scan",10,{actorId:"actor-1"}],["ready","task-3","approval-3"],["operation","task-3","approval-3"]]);
});

test("Core 3 scheduler refuses global work without an actor scope",async()=>{
  const {scheduler}=setup([]);
  await assert.rejects(()=>scheduler.advance({limit:5,assertOwned:async()=>true}),/SCOPE_INVALID/);
});

test("Core 3 scheduler can restrict work to one actor and exact inbound event",async()=>{
  const {scheduler,calls}=setup([]);
  await scheduler.advance({limit:7,actorId:"actor-1",provider:"GREEN_API",eventId:"event-1",assertOwned:async()=>true});
  assert.deepEqual(calls,[["scan",7,{actorId:"actor-1",provider:"GREEN_API",eventId:"event-1"}]]);
  await assert.rejects(()=>scheduler.advance({limit:7,eventId:"event-1",assertOwned:async()=>true}),/SCOPE_INVALID/);
});
