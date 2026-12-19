import test from "node:test";
import assert from "node:assert/strict";
import { handleCore3ApprovalButton } from "../src/core3/approvalButton.js";

const event={
  provider:"GREEN_API",eventId:"button-event-2",actorId:"27820000000",
  message:{kind:"BUTTON",button:{id:"mrai:approve:123e4567-e89b-12d3-a456-426614174000",title:"Approve"}}
};

test("exact approval button consumes once and schedules only its original task event",async()=>{
  const calls=[];
  const result=await handleCore3ApprovalButton({
    event,
    claims:{assertOwned:async()=>calls.push("claim")},
    senderLocks:{assertOwned:async()=>calls.push("fence")},
    store:{consumeApprovalFromButton:async input=>{
      calls.push(["consume",input]);
      return {status:"CONSUMED",provider:"GREEN_API",eventId:"original-event-1",duplicate:false};
    }},
    scheduler:{advance:async input=>{calls.push(["schedule",input]);return {scanned:1};}}
  });
  assert.equal(result.handled,true);
  assert.deepEqual(calls,[
    "claim","fence",
    ["consume",{provider:"GREEN_API",eventId:"button-event-2",actorId:"27820000000",
      buttonId:event.message.button.id}],
    "fence",
    ["schedule",{limit:25,actorId:"27820000000",provider:"GREEN_API",eventId:"original-event-1"}]
  ]);
});

test("plain YES and unrelated buttons cannot approve a task",async()=>{
  let consumed=false;
  const dependencies={
    event:{...event,message:{kind:"BUTTON",button:{id:"YES",title:"Yes"}}},
    claims:{assertOwned:async()=>true},senderLocks:{assertOwned:async()=>true},
    store:{consumeApprovalFromButton:async()=>{consumed=true;}},
    scheduler:{advance:async()=>({})}
  };
  assert.deepEqual(await handleCore3ApprovalButton(dependencies),{handled:false});
  assert.equal(consumed,false);
});

test("non-button messages cannot enter approval consumption",async()=>{
  const result=await handleCore3ApprovalButton({
    event:{...event,message:{kind:"TEXT",text:"yes"}},
    claims:{assertOwned:async()=>true},senderLocks:{assertOwned:async()=>true},
    store:{consumeApprovalFromButton:async()=>{throw new Error("must not run");}},
    scheduler:{advance:async()=>({})}
  });
  assert.equal(result.handled,false);
});
