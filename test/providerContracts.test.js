import test from "node:test";
import assert from "node:assert/strict";
import { assertProviderAdapter } from "../src/core/providerContracts.js";

test("provider adapter must expose every Core-owned lifecycle method",()=>{
  assert.throws(()=>assertProviderAdapter({providerKey:"p1",supports:()=>true,prepare:async()=>({})},
    {providerKey:"p1",capability:"food",action:"order"}),{code:"PROVIDER_ADAPTER_CONTRACT_INVALID"});
});

test("provider adapter cannot claim actions outside its declared support",()=>{
  const adapter={providerKey:"p1",prepare(){},execute(){},reconcile(){},verifyReceipt(){},supports:()=>false};
  assert.throws(()=>assertProviderAdapter(adapter,{providerKey:"p1",capability:"food",action:"order"}),
    {code:"PROVIDER_ACTION_NOT_SUPPORTED"});
});
