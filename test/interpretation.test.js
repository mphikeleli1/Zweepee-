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
