import test from "node:test";
import assert from "node:assert/strict";
import { prepareCore3ActorForInbound } from "../src/core3/actorRecovery.js";

const event={actorId:"27820000000",provider:"GREEN_API",eventId:"event-2"};

test("Core 3 resolves older actor operations under the sender fence before new work",async()=>{
  const calls=[];
  const result=await prepareCore3ActorForInbound({
    event,
    claims:{assertOwned:async()=>calls.push("claim")},
    senderLocks:{assertOwned:async()=>calls.push("fence")},
    executor:{
      reconcilePending:async(limit,scope)=>{calls.push(["reconcile",limit,scope.actorId,typeof scope.assertOwned]);return {scanned:1,results:[]};},
      dispatchPending:async(limit,scope)=>{calls.push(["dispatch",limit,scope.actorId,typeof scope.assertOwned]);return {scanned:1,results:[]};}
    }
  });
  assert.equal(result.ready,true);
  assert.deepEqual(calls,[
    "claim","fence",
    ["reconcile",10,event.actorId,"function"],
    ["dispatch",10,event.actorId,"function"],
    "fence"
  ]);
});

test("Core 3 blocks new requests while a previous provider outcome remains unknown",async()=>{
  let dispatched=false;
  const result=await prepareCore3ActorForInbound({
    event,claims:{assertOwned:async()=>true},senderLocks:{assertOwned:async()=>true},
    executor:{
      reconcilePending:async()=>({scanned:1,results:[{status:"RECOVERY_REQUIRED"}]}),
      dispatchPending:async()=>{dispatched=true;return {scanned:0,results:[]};}
    }
  });
  assert.equal(result.ready,false);
  assert.equal(result.code,"PRIOR_PROVIDER_OUTCOME_UNRESOLVED");
  assert.equal(dispatched,false);
});

test("Core 3 blocks newer work if a recovered operation becomes uncertain again",async()=>{
  const result=await prepareCore3ActorForInbound({
    event,claims:{assertOwned:async()=>true},senderLocks:{assertOwned:async()=>true},
    executor:{
      reconcilePending:async()=>({scanned:1,results:[]}),
      dispatchPending:async()=>({scanned:1,results:[{status:"RECOVERY_REQUIRED"}]})
    }
  });
  assert.equal(result.ready,false);
  assert.equal(result.code,"RETRIED_OPERATION_OUTCOME_UNRESOLVED");
});
