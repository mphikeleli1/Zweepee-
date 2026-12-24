import test from "node:test";
import assert from "node:assert/strict";
import { D1ExecutionStore, hashActionPayload } from "../src/core/d1ExecutionStore.js";

function makeStore(context) {
  let reads=0;
  const db={prepare(){return {bind(){return {async first(){reads++;return {
    interpretation_json:JSON.stringify({contextVaultObjectId:"ctx-1"})
  };}};}};}};
  const vault={async read(){return {data:new TextEncoder().encode(JSON.stringify(context))};}};
  const store=new D1ExecutionStore(db,{vault});
  return {store,reads:()=>reads};
}

test("employment application submission requires a confirmed profile and prepared vacancy",async()=>{
  const profile={fullName:"Test Applicant"};
  const {store}=makeStore({applicantProfile:{...profile,reviewStatus:"CONFIRMED",confirmedForVacancyId:"vacancy-1",confirmedProfileHash:await hashActionPayload(profile)},
    applicationDraft:{status:"PREPARATION_ONLY",vacancy:{id:"vacancy-1"}}});
  await assert.doesNotReject(()=>store.assertApplicationProfileConfirmed({
    actorId:"actor-1",taskId:"task-1",capability:"EMPLOYMENT",action:"SUBMIT_APPLICATION",payload:{vacancyId:"vacancy-1"}
  }));
});

test("declined applicant profile blocks application submission",async()=>{
  const {store}=makeStore({applicantProfile:{reviewStatus:"DECLINED"},
    applicationDraft:{status:"PREPARATION_ONLY",vacancy:{id:"vacancy-1"}}});
  await assert.rejects(()=>store.assertApplicationProfileConfirmed({
    actorId:"actor-1",taskId:"task-1",capability:"EMPLOYMENT",action:"SUBMIT_APPLICATION",payload:{vacancyId:"vacancy-1"}
  }),{code:"APPLICATION_PROFILE_REVIEW_REQUIRED"});
});

test("unconfirmed or missing profile blocks application submission",async()=>{
  for (const profile of [{reviewStatus:"PENDING"},null]) {
    const {store}=makeStore({applicantProfile:profile,
      applicationDraft:{status:"PREPARATION_ONLY",vacancy:{id:"vacancy-1"}}});
    await assert.rejects(()=>store.assertApplicationProfileConfirmed({
      actorId:"actor-1",taskId:"task-1",capability:"EMPLOYMENT",action:"APPLY",payload:{vacancyId:"vacancy-1"}
    }),{code:"APPLICATION_PROFILE_REVIEW_REQUIRED"});
  }
});

test("confirmed profile cannot be reused for a different selected vacancy",async()=>{
  const {store}=makeStore({applicantProfile:{reviewStatus:"CONFIRMED",confirmedForVacancyId:"vacancy-old"},
    applicationDraft:{status:"PREPARATION_ONLY",vacancy:{id:"vacancy-new"}}});
  await assert.rejects(()=>store.assertApplicationProfileConfirmed({
    actorId:"actor-1",taskId:"task-1",capability:"EMPLOYMENT",action:"SUBMIT_APPLICATION",payload:{vacancyId:"vacancy-new"}
  }),{code:"APPLICATION_PROFILE_REVIEW_REQUIRED"});
});

test("non-employment actions do not require an applicant profile",async()=>{
  const {store,reads}=makeStore({});
  await assert.doesNotReject(()=>store.assertApplicationProfileConfirmed({
    actorId:"actor-1",taskId:"task-1",capability:"FOOD",action:"PLACE_ORDER",payload:{}
  }));
  assert.equal(reads(),0);
});
