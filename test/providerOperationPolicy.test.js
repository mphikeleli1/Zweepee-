import test from "node:test";
import assert from "node:assert/strict";
import { assertExecutableProviderConfiguration } from "../src/core/d1ExecutionStore.js";

const valid={operation_class:"APPLICATION_SUBMISSION",readiness:"VERIFIED",
  execution_mode:"CONSEQUENTIAL",verification_expires_at:2000};

test("verified consequential provider configuration is accepted",()=>{
  assert.doesNotThrow(()=>assertExecutableProviderConfiguration(valid,"APPLICATION_SUBMISSION",1000));
});

test("provider configuration must retain its exact operation class",()=>{
  assert.throws(()=>assertExecutableProviderConfiguration({...valid,operation_class:"GENERAL"},
    "APPLICATION_SUBMISSION",1000),{code:"ACTION_OPERATION_CLASS_CHANGED"});
});

test("expired or unverified providers cannot execute",()=>{
  assert.throws(()=>assertExecutableProviderConfiguration({...valid,verification_expires_at:1000},
    "APPLICATION_SUBMISSION",1000),{code:"ACTION_PROVIDER_NOT_VERIFIED"});
  assert.throws(()=>assertExecutableProviderConfiguration({...valid,readiness:"PREPARATION_ONLY"},
    "APPLICATION_SUBMISSION",1000),{code:"ACTION_PROVIDER_NOT_VERIFIED"});
});

test("read-only providers cannot enter consequential execution",()=>{
  assert.throws(()=>assertExecutableProviderConfiguration({...valid,execution_mode:"READ_ONLY"},
    "APPLICATION_SUBMISSION",1000),{code:"ACTION_PROVIDER_NOT_VERIFIED"});
});
