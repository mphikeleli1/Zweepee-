import test from "node:test";
import assert from "node:assert/strict";
import {
  createCore3EmploymentJourneyAdapter,
  createCore3JourneyAdapterResolver
} from "../src/core3/journeyAdapters/employment.js";

function employmentJourney() {
  return {
    schemaVersion:3, actorId:"actor-1", journeyId:"employment-task-1", taskId:"task-1",
    status:"ACTIVE", version:1,
    question:{
      id:"employment:CORE_AWAITING_NAME",
      prompt:"What name should appear on your CV?",
      answerSchema:{type:"string",minLength:1,maxLength:1000}
    },
    data:{
      adapter:"employment.job_seeker_onboarding",
      onboardingState:{step:"CORE_AWAITING_NAME",data:{targetRole:"Store Manager"}}
    },
    answers:{}, createdAt:100, updatedAt:100
  };
}

test("Core3 employment adapter reuses the existing onboarding state machine and returns durable state", async () => {
  const adapter=createCore3EmploymentJourneyAdapter();
  const current=employmentJourney();
  assert.equal(adapter.matches(current),true);
  const transition=await adapter.prepareAnswer({
    actorId:"actor-1",journey:current,answer:"Busani"
  });
  assert.equal(transition.ok,true);
  assert.equal(transition.accepted,true);
  assert.equal(transition.complete,false);
  assert.equal(transition.nextData.adapter,"employment.job_seeker_onboarding");
  assert.equal(transition.nextData.onboardingState.data.name,"Busani");
  assert.equal(transition.nextQuestion.id,"employment:AWAITING_CV");
  assert.equal(transition.nextQuestion.answerSchema.type,"string");
});

test("Core3 employment adapter rejects an actor mismatch and unrelated journeys", async () => {
  const adapter=createCore3EmploymentJourneyAdapter();
  const current=employmentJourney();
  assert.equal(adapter.matches({...current,data:{adapter:"other"}}),false);
  const result=await adapter.prepareAnswer({
    actorId:"actor-2",journey:current,answer:"Busani"
  });
  assert.equal(result.ok,false);
  assert.equal(result.code,"EMPLOYMENT_ACTOR_MISMATCH");
});

test("Core3 journey adapter resolver refuses ambiguous ownership", () => {
  const adapter=createCore3EmploymentJourneyAdapter();
  const resolver=createCore3JourneyAdapterResolver([adapter]);
  assert.equal(resolver.resolve(employmentJourney()),adapter);
  assert.equal(resolver.resolve({...employmentJourney(),data:{adapter:"other"}}),null);
  assert.throws(
    () => createCore3JourneyAdapterResolver([adapter,adapter]).resolve(employmentJourney()),
    /AMBIGUOUS/
  );
});
