import test from "node:test";
import assert from "node:assert/strict";
import { createCore3Runtime } from "../src/core3/runtime.js";

const capability = {
  id:"clarification",version:"1.0.0",intents:["OTHER"],risk:"LOW",
  requiresApproval:false,enabled:true,prepareSideEffectFree:true,idempotencyMode:"PROVIDER_KEY",
  health:async()=>({ready:true}),authorize:async()=>true,policy:async()=>({allowed:true}),
  prepare:async()=>({ok:true,payload:{}}),execute:async()=>({ok:true}),reconcile:async()=>({status:"UNKNOWN"})
};
const senderLocks = {assertOwned:async()=>true};
const env = {
  DB:{prepare(){return {bind(){return this;},first:async()=>null,run:async()=>({meta:{changes:0}}),all:async()=>({results:[]})};},batch:async()=>[]},
  AI:{run:async()=>({response:{}})},
  EXECUTION_DATA_ENCRYPTION_KEY:"core3-runtime-test-encryption-secret-32",
  CORE3_IDENTITY_HMAC_KEY:"core3-stable-identity-hmac-key-secret-32"
};

test("Core 3 runtime refuses incomplete canonical capability coverage",()=>{
  assert.throws(()=>createCore3Runtime({env,capabilities:[capability],senderLocks}),/CORE3_CAPABILITY_COVERAGE_INCOMPLETE/);
});

test("Core 3 runtime refuses to start without the production encryption key",()=>{
  const invalid={...env}; delete invalid.EXECUTION_DATA_ENCRYPTION_KEY;
  assert.throws(()=>createCore3Runtime({env:invalid,capabilities:[capability],senderLocks}),/CORE3_EXECUTION_DATA_KEY_REQUIRED/);
});

test("Core 3 runtime refuses to start without Workers AI",()=>{
  const invalid={...env,AI:null};
  assert.throws(()=>createCore3Runtime({env:invalid,capabilities:[capability]}),/CORE3_AI_BINDING_REQUIRED/);
});

test("Core 3 runtime refuses to start without the stable identity HMAC key",()=>{
  const invalid={...env}; delete invalid.CORE3_IDENTITY_HMAC_KEY;
  assert.throws(()=>createCore3Runtime({env:invalid,capabilities:[capability],senderLocks}),/CORE3_IDENTITY_HMAC_KEY_REQUIRED/);
});


test("Core 3 permits an explicitly partial canary registry while keeping strict coverage as default",()=>{
  const runtime=createCore3Runtime({env,capabilities:[capability],senderLocks,allowPartialCapabilities:true});
  assert.ok(runtime.registry.resolve("OTHER"));
  assert.equal(runtime.registry.resolve("FOOD_GROCERY_ORDER"),null);
});


test("Core 3 runtime exposes its durable outbound store",()=>{
  const runtime=createCore3Runtime({env,capabilities:[capability],senderLocks,allowPartialCapabilities:true});
  assert.equal(typeof runtime.outbound.enqueue,"function");
  assert.equal(typeof runtime.outbound.claim,"function");
  assert.equal(typeof runtime.outbound.markSent,"function");
});
