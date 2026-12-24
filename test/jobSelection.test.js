import test from "node:test";
import assert from "node:assert/strict";
import { createInterpretationGateway } from "../src/core/interpretationGateway.js";

const task={id:"task-1",actorId:"actor-1",capability:"EMPLOYMENT",status:"NEEDS_INPUT",stateVersion:4,
  pendingQuestion:"Which vacancy would you like to explore?",lastInterpretation:{
    intent:"Search for drone pilot jobs",requestedCapability:"EMPLOYMENT",requestedAction:"SEARCH",
    entities:{role:"drone pilot",location:"Gauteng"},missingInformation:["selectedVacancy"],
    searchResults:[{id:"GREENHOUSE:Employer:123",title:"Drone Pilot",url:"https://boards.greenhouse.io/employer/jobs/123"}]
  }};

test("vacancy selection is resolved only against the exact stored search results",async()=>{
  const gateway=createInterpretationGateway({model:{async interpretStructured(){return {
    intent:"The user selected a listed vacancy",taskDisposition:"CONTINUE",requestedCapability:"EMPLOYMENT",
    requestedAction:"PREPARE_APPLICATION",entities:{selectedVacancyId:"GREENHOUSE:Employer:123"},
    missingInformation:[],clarificationQuestion:null
  };}}});
  const proposal=await gateway({event:{kind:"FREEFORM_TEXT",actorId:"actor-1",text:"1"},task});
  assert.equal(proposal.entities.selectedVacancy.id,"GREENHOUSE:Employer:123");
  assert.equal(proposal.entities.selectedVacancy.url,"https://boards.greenhouse.io/employer/jobs/123");
});

test("invented vacancy identifiers fail closed",async()=>{
  const gateway=createInterpretationGateway({model:{async interpretStructured(){return {
    intent:"The user selected a vacancy",taskDisposition:"CONTINUE",requestedCapability:"EMPLOYMENT",
    requestedAction:"PREPARE_APPLICATION",entities:{selectedVacancyId:"invented-id"},
    missingInformation:[],clarificationQuestion:null
  };}}});
  await assert.rejects(gateway({event:{kind:"FREEFORM_TEXT",actorId:"actor-1",text:"1"},task}),
    error=>error.code==="INTERPRETATION_SELECTION_NOT_IN_RESULTS");
});


test("vacancy selection cannot be carried into a new task",async()=>{
  const gateway=createInterpretationGateway({model:{async interpretStructured(){return {
    intent:"Start a different request",taskDisposition:"NEW_TASK",requestedCapability:"EMPLOYMENT",
    requestedAction:"PREPARE_APPLICATION",entities:{selectedVacancyId:"GREENHOUSE:Employer:123"},
    missingInformation:[],clarificationQuestion:null
  };}}});
  await assert.rejects(gateway({event:{kind:"FREEFORM_TEXT",actorId:"actor-1",text:"apply"},task}),
    error=>error.code==="INTERPRETATION_SELECTION_CANNOT_CROSS_TASKS");
});
