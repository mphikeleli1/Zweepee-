import test from "node:test";
import assert from "node:assert/strict";
import { createInterpretationGateway, validateInterpretation } from "../src/core/interpretationGateway.js";

test("interpretation is bound to trusted task id and state version",async()=>{
  const gateway=createInterpretationGateway({model:{async interpretStructured(){return {
    intent:"find accommodation",taskDisposition:"CONTINUE",requestedCapability:"ACCOMMODATION",requestedAction:"SEARCH",
    entities:{city:"Durban"},missingInformation:["dates"],clarificationQuestion:"What dates do you need?"
  };}}});
  const result=await gateway({event:{kind:"FREEFORM_TEXT",actorId:"a1",text:"Find me a place in Durban"},
    task:{id:"t1",actorId:"a1",stateVersion:7,capability:"general",status:"NEEDS_INPUT"}});
  assert.equal(result.taskId,"t1");assert.equal(result.stateVersion,7);
  assert.equal(result.requestedCapability,"ACCOMMODATION");assert.equal(result.requestedAction,"SEARCH");
});

test("interpretation rejects model-generated approval or execution fields",()=>{
  assert.throws(()=>validateInterpretation({intent:"buy",taskDisposition:"CONTINUE",entities:{},missingInformation:[],
    clarificationQuestion:null,approved:true},{taskId:"t1",stateVersion:1}),{code:"INTERPRETATION_EXTRA_FIELDS"});
});

test("interpretation rejects malformed capability/action labels",()=>{
  assert.throws(()=>validateInterpretation({intent:"buy",taskDisposition:"CONTINUE",requestedCapability:"food delivery",
    requestedAction:"ORDER",entities:{},missingInformation:[],clarificationQuestion:null},
    {taskId:"t1",stateVersion:1}),{code:"INTERPRETATION_CAPABILITY_INVALID"});
});

test("interpretation requires capability and action together",()=>{
  assert.throws(()=>validateInterpretation({intent:"buy",taskDisposition:"CONTINUE",requestedCapability:"FOOD_DELIVERY",
    entities:{},missingInformation:[],clarificationQuestion:null},{taskId:"t1",stateVersion:1}),
    {code:"INTERPRETATION_CAPABILITY_ACTION_PAIR_REQUIRED"});
});

test("interpretation rejects missing clarification question",()=>{
  assert.throws(()=>validateInterpretation({intent:"find job",taskDisposition:"CONTINUE",entities:{},missingInformation:["location"],
    clarificationQuestion:null},{taskId:"t1",stateVersion:1}),{code:"INTERPRETATION_QUESTION_REQUIRED"});
});

test("interpretation rejects cross-task identity from the event",async()=>{
  const gateway=createInterpretationGateway({model:{async interpretStructured(){return {
    intent:"help",taskDisposition:"CONTINUE",entities:{},missingInformation:[],clarificationQuestion:null
  };}}});
  await assert.rejects(()=>gateway({event:{kind:"FREEFORM_TEXT",actorId:"other",text:"help"},
    task:{id:"t1",actorId:"a1",stateVersion:1}}),{code:"INTERPRETATION_ACTOR_OR_TASK_MISMATCH"});
});

test("interpretation distinguishes a new request from a continuation",()=>{
  const result=validateInterpretation({intent:"book a bus ticket",taskDisposition:"NEW_TASK",
    requestedCapability:"TRAVEL",requestedAction:"SEARCH_BUSES",entities:{},missingInformation:[],
    clarificationQuestion:null},{taskId:"t1",stateVersion:2});
  assert.equal(result.taskDisposition,"NEW_TASK");
  assert.throws(()=>validateInterpretation({intent:"help",taskDisposition:"APPROVE",
    entities:{},missingInformation:[],clarificationQuestion:null},{taskId:"t1",stateVersion:1}),
    {code:"INTERPRETATION_TASK_DISPOSITION_INVALID"});
});

test("a new task is re-interpreted without access to the previous task or profile context",async()=>{
  const calls=[];
  const model={async interpretStructured(request) {
    calls.push(request);
    if(calls.length===1)return {
      intent:"start a different request",taskDisposition:"NEW_TASK",requestedCapability:"TRAVEL",
      requestedAction:"SEARCH_BUSES",entities:{city:"OLD_TASK_CITY"},missingInformation:[],clarificationQuestion:null
    };
    return {
      intent:"find accommodation",taskDisposition:"NEW_TASK",requestedCapability:"ACCOMMODATION",
      requestedAction:"SEARCH",entities:{city:"Cape Town"},missingInformation:[],clarificationQuestion:null
    };
  }};
  const gateway=createInterpretationGateway({model});
  const result=await gateway({
    event:{kind:"FREEFORM_TEXT",actorId:"a1",text:"Find accommodation in Cape Town"},
    task:{id:"t1",actorId:"a1",stateVersion:9,capability:"EMPLOYMENT",status:"NEEDS_INPUT",
      pendingQuestion:"Which job?",lastInterpretation:{intent:"find a job",entities:{city:"OLD_TASK_CITY"},
        searchResults:[{id:"old-vacancy"}],applicantProfile:{fullName:"Old task person"}}},
    profile:{oldTaskProfile:"must not cross"},context:{oldTaskContext:"must not cross"}
  });
  assert.equal(calls.length,2);
  assert.equal(calls[1].input.task.lastInterpretation,null);
  assert.equal(calls[1].input.task.capability,"PERSONAL_ASSISTANCE");
  assert.deepEqual(calls[1].input.profile,{});
  assert.deepEqual(calls[1].input.context,{});
  assert.equal(JSON.stringify(calls[1].input).includes("OLD_TASK_CITY"),false);
  assert.equal(JSON.stringify(calls[1].input).includes("Old task person"),false);
  assert.equal(result.taskDisposition,"NEW_TASK");
  assert.equal(result.requestedCapability,"ACCOMMODATION");
  assert.deepEqual(result.entities,{city:"Cape Town"});
});
