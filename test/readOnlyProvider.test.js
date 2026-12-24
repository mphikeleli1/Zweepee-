import test from "node:test";
import assert from "node:assert/strict";
import { prepareProviderAction } from "../src/core/d1CapabilityRegistry.js";

test("read-only provider queries use read port and never require consequential execution",async()=>{
  let reads=0;
  const adapter={providerKey:"jobs",supports:()=>true,async read(){reads++;return {
    summary:"Found one verified vacancy.",results:[{title:"Drone Pilot",url:"https://employer.example/jobs/1"}],
    sourceEvidence:{checkedAt:100}
  };}};
  const result=await prepareProviderAction({registry:{async resolve(){return {
    status:"READY",providerKey:"jobs",executionMode:"READ_ONLY"
  };}},adapters:{jobs:adapter},capability:"EMPLOYMENT",action:"SEARCH",request:{entities:{location:"Gauteng"}}});
  assert.equal(result.status,"READ_ONLY_RESULT");
  assert.equal(result.results.length,1);
  assert.equal(reads,1);
});
