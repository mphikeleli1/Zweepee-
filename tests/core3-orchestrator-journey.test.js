import test from "node:test";
import assert from "node:assert/strict";
import { createCore3Orchestrator } from "../src/core3/orchestrator.js";
import { validateInterpretationEnvelope } from "../src/core/interpretation/validator.js";

function fixture({ journeyAdapters, replayedAdvance = null } = {}) {
  const event = {
    provider:"GREEN_API",eventId:"evt-1",actorId:"actor-1",claimToken:"claim-1",
    senderLock:{token:"lock-1",fence:1},message:{kind:"TEXT",text:"Busani"}
  };
  const record = {
    schemaVersion:3,actorId:"actor-1",journeyId:"journey-1",taskId:"task-1",
    status:"ACTIVE",version:4,question:{id:"name",prompt:"Your name?",answerSchema:{type:"string",minLength:1,maxLength:160}},
    createdAt:1,updatedAt:1
  };
  const summary = {
    journeyId:"journey-1",taskId:"task-1",questionId:"name",stateVersion:4,
    question:"Your name?",answerContract:record.question.answerSchema,
    answerSchema:{validate:value=>typeof value==="string" && value.length>0}
  };
  const calls = { advances:[],clarifications:[] };
  const orchestrator=createCore3Orchestrator({
    interpreter:async(_event,activeJourney)=>validateInterpretationEnvelope({
      schemaVersion:"2.0",interpretationId:"interpretation-1",language:"en",tasks:[],
      journey:{disposition:"ANSWER",journeyId:"journey-1",questionId:"name",stateVersion:4,
        answer:{value:"Busani",evidence:{start:0,end:6,text:"Busani"}}}
    },_event.message.text,{activeJourney}),
    registry:{resolve:()=>null},
    claims:{assertOwned:async()=>true},
    senderLocks:{assertOwned:async()=>true},
    journeys:{
      load:async()=>summary,
      findAdvance:async()=>replayedAdvance,
      get:async()=>record,
      advance:async(input)=>{calls.advances.push(input);return {status:"ACTIVE",version:5,questionId:"location"};}
    },
    journeyAdapters,
    store:{
      loadPlan:async()=>null,
      savePlan:async()=>{},
      recordClarification:async(_event,result)=>calls.clarifications.push(result)
    }
  });
  return {event,orchestrator,calls};
}

test("Core 3 advances a validated journey answer through its deterministic adapter and event-fenced CAS",async()=>{
  let received;
  const {event,orchestrator,calls}=fixture({journeyAdapters:{
    resolve:async()=>({prepareAnswer:async(input)=>{
      received=input;
      return {ok:true,accepted:true,complete:false,
        nextData:{adapter:"employment-onboarding-v1",state:{name:"Busani"}},
        nextQuestion:{id:"location",prompt:"Where are you based?",answerSchema:{type:"string",maxLength:160}}};
    }})
  }});
  const result=await orchestrator.plan(event);
  assert.equal(result.status,"JOURNEY_ADVANCED");
  assert.equal(received.answer,"Busani");
  assert.equal(calls.advances.length,1);
  assert.equal(calls.advances[0].inboundEventId,"evt-1");
  assert.equal(calls.advances[0].expectedVersion,4);
  assert.equal(calls.advances[0].questionId,"name");
  assert.equal(calls.advances[0].response,"Where are you based?");
  assert.deepEqual(calls.advances[0].nextData,{adapter:"employment-onboarding-v1",state:{name:"Busani"}});
  assert.equal(calls.clarifications.length,0);
});

test("Core 3 fails closed when no journey adapter is registered",async()=>{
  const {event,orchestrator,calls}=fixture();
  const result=await orchestrator.plan(event);
  assert.equal(result.status,"NEEDS_CLARIFICATION");
  assert.equal(result.code,"JOURNEY_ADAPTER_NOT_REGISTERED");
  assert.equal(calls.advances.length,0);
  assert.equal(calls.clarifications[0].code,"JOURNEY_ADAPTER_NOT_REGISTERED");
});


test("Core 3 returns the persisted journey response on replay without reinterpreting or advancing again",async()=>{
  const replayedAdvance={
    status:"JOURNEY_ADVANCED",journeyId:"journey-1",version:5,
    questionId:"location",response:"Where are you based?",replay:true
  };
  const {event,orchestrator,calls}=fixture({replayedAdvance});
  const result=await orchestrator.plan(event);
  assert.deepEqual(result,replayedAdvance);
  assert.equal(calls.advances.length,0);
  assert.equal(calls.clarifications.length,0);
});
