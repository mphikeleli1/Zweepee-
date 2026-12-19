import test from "node:test";
import assert from "node:assert/strict";
import { createCore3SenderLockPort } from "../src/core3/senderLockPort.js";

function namespace(response) {
  const calls=[];
  return {
    calls,
    value:{
      idFromName:name=>name,
      get:id=>({fetch:async(url,init)=>{
        calls.push({id,url,body:JSON.parse(init.body)});
        return response;
      }})
    }
  };
}
const event={actorId:"27820000000",senderLock:{token:"123e4567-e89b-12d3-a456-426614174000",fence:7}};

test("Core 3 verifies the exact sender token and monotonic fence",async()=>{
  const ns=namespace({ok:true,json:async()=>({success:true,status:"VERIFIED",fence:7})});
  assert.equal(await createCore3SenderLockPort(ns.value).assertOwned(event),true);
  assert.deepEqual(ns.calls[0],{
    id:"whatsapp:27820000000",
    url:"https://user-passport-do/inbound-lock/verify",
    body:{token:event.senderLock.token}
  });
});

test("Core 3 rejects stale sender fences",async()=>{
  const ns=namespace({ok:true,json:async()=>({success:true,status:"VERIFIED",fence:6})});
  await assert.rejects(()=>createCore3SenderLockPort(ns.value).assertOwned(event),/FENCE_MISMATCH/);
});

test("Core 3 rejects expired or unowned sender leases",async()=>{
  const ns=namespace({ok:false,status:409,json:async()=>({})});
  await assert.rejects(()=>createCore3SenderLockPort(ns.value).assertOwned(event),/NOT_OWNED/);
});
