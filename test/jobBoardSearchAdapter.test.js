import test from "node:test";
import assert from "node:assert/strict";
import { createJobBoardSearchAdapter } from "../src/providers/jobBoardSearchAdapter.js";

test("Greenhouse job search returns only grounded employer listings matching role and location",async()=>{
  const calls=[];
  const adapter=createJobBoardSearchAdapter({clock:()=>Date.UTC(2026,11,24),fetchImpl:async url=>{
    calls.push(String(url));
    return new Response(JSON.stringify({jobs:[
      {id:123,title:"Drone Pilot",location:{name:"Johannesburg, Gauteng, South Africa"},
        absolute_url:"https://boards.greenhouse.io/example/jobs/123",content:"Operate RPAS aircraft and maintain flight logs."},
      {id:124,title:"Drone Pilot",location:{name:"Perth, Australia"},
        absolute_url:"https://boards.greenhouse.io/example/jobs/124",content:"Operate drones."},
      {id:125,title:"Drone Pilot",location:{name:"Gauteng"},
        absolute_url:"https://malicious.example/jobs/125",content:"Not a trusted employer URL."}
    ]}),{status:200,headers:{"content-type":"application/json"}});
  }});
  const result=await adapter.read({request:{entities:{role:"drone pilot",location:"Gauteng"}},
    configuration:{sources:[{type:"GREENHOUSE",boardToken:"example",company:"Example Employer"}]}});
  assert.equal(calls.length,1);
  assert.equal(result.results.length,1);
  assert.equal(result.results[0].id,"GREENHOUSE:Example Employer:123");
  assert.equal(result.results[0].company,"Example Employer");
  assert.match(result.summary,/boards.greenhouse.io/);
});

test("unconfigured job sources never fabricate vacancies",async()=>{
  let calls=0;
  const adapter=createJobBoardSearchAdapter({fetchImpl:async()=>{calls++;throw new Error("must not call");}});
  const result=await adapter.read({request:{entities:{role:"drone pilot",location:"Gauteng"}},configuration:{sources:[]}});
  assert.equal(calls,0);
  assert.deepEqual(result.results,[]);
  assert.match(result.summary,/not configured/);
});

test("job search asks for the missing role without broadening",async()=>{
  const adapter=createJobBoardSearchAdapter();
  await assert.rejects(adapter.read({request:{entities:{location:"Gauteng"}},configuration:{sources:[]}}),
    error=>error.code==="JOB_SEARCH_ROLE_REQUIRED");
});

test("job search asks for the missing location without broadening",async()=>{
  const adapter=createJobBoardSearchAdapter();
  await assert.rejects(adapter.read({request:{entities:{role:"drone pilot"}},configuration:{sources:[]}}),
    error=>error.code==="JOB_SEARCH_LOCATION_REQUIRED");
});
