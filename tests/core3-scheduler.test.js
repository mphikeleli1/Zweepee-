import test from "node:test";
import assert from "node:assert/strict";
import { createCore3Scheduler } from "../src/core3/scheduler.js";

function setup(tasks) {
  const calls=[];
  const store={
    listRunnableTasks:async()=>tasks,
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
  const result=await scheduler.advance(10);
  assert.equal(result.staged[0].status,"PREPARED");
  assert.deepEqual(calls,[["ready","task-1",null],["operation","task-1",null]]);
  assert.equal(result.dispatched.limit,10);
});

test("Core 3 scheduler creates exact approval and does not stage protected work",async()=>{
  const {scheduler,calls}=setup([{
    provider:"GREEN_API",eventId:"event-1",actorId:"actor-1",taskId:"task-2",
    requiresApproval:true,approvalStatus:"NONE",task:{prepared:{amount:100}},capabilityId:"payments"
  }]);
  const result=await scheduler.advance(10);
  assert.equal(result.staged[0].status,"AWAITING_APPROVAL");
  assert.equal(result.staged[0].approvalId,"approval-1");
  assert.deepEqual(calls,[["approval","task-2",901000]]);
});

test("Core 3 scheduler consumes a one-time approval before creating an operation",async()=>{
  const {scheduler,calls}=setup([{
    provider:"GREEN_API",eventId:"event-1",actorId:"actor-1",taskId:"task-3",
    requiresApproval:true,approvalStatus:"CONSUMED",approvalId:"approval-3",
    task:{prepared:{recipient:"exact-recipient"}},capabilityId:"payments"
  }]);
  const result=await scheduler.advance(10);
  assert.equal(result.staged[0].status,"PREPARED");
  assert.deepEqual(calls,[["ready","task-3","approval-3"],["operation","task-3","approval-3"]]);
});
