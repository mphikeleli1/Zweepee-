import test from "node:test";
import assert from "node:assert/strict";
import { createCore3Runtime } from "../src/core3/runtime.js";
import { CORE3_INTENT_CAPABILITY } from "../src/core3/intentManifest.js";

const capability = {
  id:"clarification",version:"1.0.0",intents:["OTHER"],risk:"LOW",
  requiresApproval:false,enabled:true,prepareSideEffectFree:true,idempotencyMode:"PROVIDER_KEY",
  health:async()=>({ready:true}),authorize:async()=>true,policy:async()=>({allowed:true}),
  prepare:async()=>({ok:true,payload:{}}),execute:async()=>({ok:true}),reconcile:async()=>({status:"UNKNOWN"})
};
const senderLocks = {assertOwned:async()=>true};
const fullCapabilities = (() => { const grouped = new Map(); for (const [intent,id] of Object.entries(CORE3_INTENT_CAPABILITY)) { if (!grouped.has(id)) grouped.set(id,[]); grouped.get(id).push(intent); } return [...grouped].map(([id,intents]) => ({...capability,id,intents})); })();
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
  assert.throws(()=>createCore3Runtime({env:invalid,capabilities:fullCapabilities,senderLocks}),/CORE3_EXECUTION_DATA_KEY_REQUIRED/);
});

test("Core 3 runtime refuses to start without Workers AI",()=>{
  const invalid={...env,AI:null};
  assert.throws(()=>createCore3Runtime({env:invalid,capabilities:fullCapabilities}),/CORE3_AI_BINDING_REQUIRED/);
});

test("Core 3 runtime refuses to start without the stable identity HMAC key",()=>{
  const invalid={...env}; delete invalid.CORE3_IDENTITY_HMAC_KEY;
  assert.throws(()=>createCore3Runtime({env:invalid,capabilities:[capability],senderLocks}),/CORE3_IDENTITY_HMAC_KEY_REQUIRED/);
});


test("Core 3 never permits partial capability startup, even when legacy flag is supplied",()=>{
  assert.throws(()=>createCore3Runtime({env,capabilities:fullCapabilities,senderLocks,allowPartialCapabilities:true}),/CORE3_PARTIAL_CAPABILITIES_DISABLED/);
});

test("Core 3 runtime exposes its durable outbound store only with complete registered coverage",()=>{
  const runtime=createCore3Runtime({env,capabilities:fullCapabilities,senderLocks});
  assert.ok(runtime.registry.resolve("OTHER"));
  assert.equal(typeof runtime.outbound.enqueue,"function");
  assert.equal(typeof runtime.outbound.claim,"function");
  assert.equal(typeof runtime.outbound.markSent,"function");
});
