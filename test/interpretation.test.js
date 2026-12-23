import test from "node:test";
import assert from "node:assert/strict";
import { createInterpretationGateway, validateInterpretation } from "../src/core/interpretationGateway.js";

test("interpretation is bound to trusted task id and state version",async()=>{
  const gateway=createInterpretationGateway({model:{async interpretStructured(){return {
    intent:"find accommodation",entities:{city:"Durban"},missingInformation:["dates"],
    clarificationQuestion:"What dates do you need?"
  };}}});
  const result=await gateway({event:{kind:"FREEFORM_TEXT",actorId:"a1",text:"Find me a place in Durban"},
    task:{id:"t1",actorId:"a1",stateVersion:7,capability:"general",status:"NEEDS_INPUT"}});
  assert.equal(result.taskId,"t1");assert.equal(result.stateVersion,7);
});

test("interpretation rejects model-generated approval or execution fields",()=>{
  assert.throws(()=>validateInterpretation({intent:"buy",entities:{},missingInformation:[],
    clarificationQuestion:null,approved:true},{taskId:"t1",stateVersion:1}),{code:"INTERPRETATION_EXTRA_FIELDS"});
});

test("interpretation rejects missing clarification question",()=>{
  assert.throws(()=>validateInterpretation({intent:"find job",entities:{},missingInformation:["location"],
    clarificationQuestion:null},{taskId:"t1",stateVersion:1}),{code:"INTERPRETATION_QUESTION_REQUIRED"});
});

test("interpretation rejects cross-task identity from the event",async()=>{
  const gateway=createInterpretationGateway({model:{async interpretStructured(){return {
    intent:"help",entities:{},missingInformation:[],clarificationQuestion:null
  };}}});
  await assert.rejects(()=>gateway({event:{kind:"FREEFORM_TEXT",actorId:"other",text:"help"},
    task:{id:"t1",actorId:"a1",stateVersion:1}}),{code:"INTERPRETATION_ACTOR_OR_TASK_MISMATCH"});
});
