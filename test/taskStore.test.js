import test from "node:test";
import assert from "node:assert/strict";
import { D1TaskStore } from "../src/core/d1TaskStore.js";

function makeDb() {
  const row={task_id:"task-1",actor_id:"actor-1",capability:"PERSONAL_ASSISTANCE",
    status:"NEEDS_INPUT",state_version:1,pending_question:null,interpretation_json:null,
    created_at:1,updated_at:1,last_event_id:null};
  const db={
    prepare(sql) {
      let args=[];
      return {bind(...values){args=values;return this;},
        async first(){return sql.includes("SELECT * FROM mrai_tasks")?{...row}:null;},
        async run(){return {meta:{changes:1}};},sql,getArgs(){return args;}};
    },
    async batch(statements) {
      const a=statements[0].getArgs();
      row.capability=a[0]??row.capability;row.status=a[1];row.state_version++;
      row.pending_question=null;row.interpretation_json=a[2];row.updated_at=a[3];row.last_event_id=a[4];
      return [{meta:{changes:1}},{meta:{changes:1}}];
    },row
  };
  return db;
}

test("task interpretation stores all user-derived context in Vault, not plaintext D1",async()=>{
  const db=makeDb();let vaultBytes;
  const vault={async store({data}){vaultBytes=new Uint8Array(data);return {objectId:"vault-context-1"};},
    async read(){return {data:vaultBytes};},async delete(){return {deleted:true};}};
  const store=new D1TaskStore(db,{vault,clock:()=>10,id:()=>"event-1"});
  const proposal={intent:"Find a job",taskDisposition:"CONTINUE",requestedCapability:"EMPLOYMENT",
    requestedAction:"SEARCH",entities:{name:"Alice Example",city:"Johannesburg"},
    missingInformation:["preferred role"],clarificationQuestion:"What role are you looking for?"};
  const updated=await store.applyInterpretation({taskId:"task-1",actorId:"actor-1",expectedVersion:1,proposal,
    validatedCapability:"EMPLOYMENT"});
  assert.equal(db.row.pending_question,null);
  assert.deepEqual(JSON.parse(db.row.interpretation_json),{contextVaultObjectId:"vault-context-1"});
  assert.equal(JSON.stringify(db.row).includes("Alice Example"),false);
  assert.equal(JSON.stringify(db.row).includes("Johannesburg"),false);
  assert.equal(updated.pendingQuestion,"What role are you looking for?");
  assert.deepEqual(updated.lastInterpretation.entities,proposal.entities);
  assert.equal(new TextDecoder().decode(vaultBytes).includes("Alice Example"),true);
});

test("task interpretation fails closed when Vault is unavailable",async()=>{
  const db=makeDb();const store=new D1TaskStore(db);
  await assert.rejects(store.applyInterpretation({taskId:"task-1",actorId:"actor-1",expectedVersion:1,
    proposal:{intent:"Help",entities:{name:"Alice"},missingInformation:[]}}),
    error=>error.code==="TASK_CONTEXT_VAULT_UNAVAILABLE");
  assert.equal(db.row.state_version,1);
  assert.equal(db.row.interpretation_json,null);
});


test("provider-required clarification is persisted in Vault and returns task to NEEDS_INPUT",async()=>{
  const row={task_id:"task-2",actor_id:"actor-1",capability:"EMPLOYMENT",
    status:"READY_FOR_VALIDATION",state_version:2,pending_question:null,
    interpretation_json:JSON.stringify({contextVaultObjectId:"old-context"}),
    created_at:1,updated_at:2,last_event_id:null};
  const oldContext={intent:"Find a job",taskDisposition:"CONTINUE",requestedCapability:"EMPLOYMENT",
    requestedAction:"SEARCH",entities:{role:"drone pilot",location:"Gauteng"},missingInformation:[],clarificationQuestion:null,
    searchResults:[{id:"GREENHOUSE:Employer:123",title:"Drone Pilot",displayIndex:1,
      url:"https://boards.greenhouse.io/employer/jobs/123"}],
    searchSourceEvidence:{checkedAt:"2026-12-24T04:00:00.000Z",checkedSources:1,failedSources:0,
      sourceNames:["Employer"]}};
  const objects={"old-context":new TextEncoder().encode(JSON.stringify(oldContext))};
  const db={
    prepare(sql){let args=[];return {bind(...v){args=v;return this;},
      async first(){return sql.includes("SELECT * FROM mrai_tasks")?{...row}:null;},
      async run(){return {meta:{changes:1}};},sql,getArgs(){return args;}};},
    async batch(statements){const q=statements[0],a=q.getArgs();row.status="NEEDS_INPUT";row.state_version++;
      row.pending_question=null;row.interpretation_json=a[0];row.updated_at=a[1];row.last_event_id=a[2];
      return [{meta:{changes:1}},{meta:{changes:1}}];}
  };
  const vault={async read({objectId}){return {data:objects[objectId]};},
    async store({data}){objects["new-context"]=new Uint8Array(data);return {objectId:"new-context"};},
    async delete({objectId}){delete objects[objectId];return {deleted:true};}};
  const store=new D1TaskStore(db,{vault,clock:()=>3,id:()=>"event-2"});
  const waiting=await store.requestInput({taskId:"task-2",actorId:"actor-1",expectedVersion:2,
    field:"location",question:"Which city or area should I search in?"});
  assert.equal(waiting.status,"NEEDS_INPUT");
  assert.equal(waiting.stateVersion,3);
  assert.equal(waiting.pendingQuestion,"Which city or area should I search in?");
  assert.deepEqual(waiting.lastInterpretation.missingInformation,["location"]);
  assert.deepEqual(waiting.lastInterpretation.searchResults,oldContext.searchResults);
  assert.deepEqual(waiting.lastInterpretation.searchSourceEvidence,oldContext.searchSourceEvidence);
  assert.equal(objects["old-context"],undefined);
  assert.equal(row.pending_question,null);
  assert.equal(JSON.stringify(row).includes("Which city"),false);
  assert.equal(JSON.stringify(row).includes("GREENHOUSE:Employer:123"),false);
});


test("application CV is encrypted in Vault and only its reference is retained in D1",async()=>{
  const context={intent:"Prepare application",taskDisposition:"CONTINUE",requestedCapability:"EMPLOYMENT",
    requestedAction:"PREPARE_APPLICATION",entities:{},missingInformation:["applicationDocuments"],
    clarificationQuestion:"Upload your CV.",applicationDraft:{status:"PREPARATION_ONLY",vacancy:{id:"GREENHOUSE:Employer:123"},
      applicantDocuments:[]}};
  const row={task_id:"task-app",actor_id:"actor-1",capability:"EMPLOYMENT",status:"NEEDS_INPUT",
    state_version:4,interpretation_json:JSON.stringify({contextVaultObjectId:"old-context"}),
    created_at:1,updated_at:4,last_event_id:null};
  const objects={"old-context":new TextEncoder().encode(JSON.stringify(context))};
  const db={
    prepare(sql){let args=[];return {bind(...v){args=v;return this;},
      async first(){return sql.includes("SELECT * FROM mrai_tasks")?{...row}:null;},
      async run(){return {meta:{changes:1}};},sql,getArgs(){return args;}};},
    async batch(statements){const a=statements[0].getArgs();row.state_version++;
      row.interpretation_json=a[0];row.updated_at=a[1];row.last_event_id=a[2];
      return [{meta:{changes:1}},{meta:{changes:1}}];}
  };
  let n=0;
  const vault={async read({objectId}){return {data:objects[objectId]};},
    async store({data}){const objectId="new-"+(++n);objects[objectId]=new Uint8Array(data);return {objectId};},
    async delete({objectId}){delete objects[objectId];return {deleted:true};}};
  const store=new D1TaskStore(db,{vault,clock:()=>100,id:()=>"audit-event"});
  const cv=new Uint8Array([37,80,68,70,45,49,46,55]);
  const updated=await store.attachApplicationDocument({taskId:"task-app",actorId:"actor-1",
    expectedVersion:4,bytes:cv,mimeType:"application/pdf"});
  assert.equal(updated.stateVersion,5);
  assert.match(updated.pendingQuestion,/May I extract its relevant details/);
  const attached=updated.lastInterpretation.applicationDraft.applicantDocuments[0];
  assert.equal(attached.byteLength,cv.length);
  assert.equal(attached.contentType,"application/pdf");
  assert.deepEqual(Array.from(objects[attached.vaultObjectId]),Array.from(cv));
  assert.equal(JSON.stringify(row).includes("application/pdf"),false);
  assert.equal(objects["old-context"],undefined);
});

test("application CV attachment rejects unsupported formats without storing data",async()=>{
  const db=makeDb();let stores=0;
  const vault={async read(){return {data:new TextEncoder().encode(JSON.stringify({missingInformation:[],
    entities:{},applicationDraft:{status:"PREPARATION_ONLY",applicantDocuments:[]}}))};},
    async store(){stores++;return {objectId:"x"};},async delete(){}};
  db.row.status="NEEDS_INPUT";db.row.state_version=1;
  db.row.interpretation_json=JSON.stringify({contextVaultObjectId:"context"});
  const store=new D1TaskStore(db,{vault});
  await assert.rejects(store.attachApplicationDocument({taskId:"task-1",actorId:"actor-1",
    expectedVersion:1,bytes:new Uint8Array([1]),mimeType:"text/plain"}),
    error=>error.code==="APPLICATION_DOCUMENT_TYPE_UNSUPPORTED");
  assert.equal(stores,0);
});


test("application document attachment verifies file signature before Vault storage",async()=>{
  const context={missingInformation:["applicationDocuments"],entities:{},
    applicationDraft:{status:"PREPARATION_ONLY",applicantDocuments:[]}};
  const row={task_id:"task-signature",actor_id:"actor-1",capability:"EMPLOYMENT",status:"NEEDS_INPUT",
    state_version:2,interpretation_json:JSON.stringify({contextVaultObjectId:"context"}),
    created_at:1,updated_at:2,last_event_id:null};
  const db={prepare(sql){let args=[];return {bind(...v){args=v;return this;},
    async first(){return sql.includes("SELECT * FROM mrai_tasks")?{...row}:null;},
    async run(){return {meta:{changes:1}};},sql,getArgs(){return args;}}},
    async batch(){throw new Error("must not update");}};
  let stores=0;
  const vault={async read(){return {data:new TextEncoder().encode(JSON.stringify(context))};},
    async store(){stores++;return {objectId:"stored"};},async delete(){}};
  const store=new D1TaskStore(db,{vault});
  await assert.rejects(store.attachApplicationDocument({taskId:"task-signature",actorId:"actor-1",
    expectedVersion:2,bytes:new Uint8Array([1,2,3,4,5]),mimeType:"application/pdf"}),
    error=>error.code==="APPLICATION_DOCUMENT_SIGNATURE_INVALID");
  assert.equal(stores,0);
});

test("application document cannot be attached when Core is not waiting for that document",async()=>{
  const context={missingInformation:["documentReviewConsent"],entities:{},
    applicationDraft:{status:"PREPARATION_ONLY",applicantDocuments:[]}};
  const row={task_id:"task-consent",actor_id:"actor-1",capability:"EMPLOYMENT",status:"NEEDS_INPUT",
    state_version:2,interpretation_json:JSON.stringify({contextVaultObjectId:"context"}),
    created_at:1,updated_at:2,last_event_id:null};
  const db={prepare(sql){return {bind(){return this;},
    async first(){return sql.includes("SELECT * FROM mrai_tasks")?{...row}:null;},
    async run(){return {meta:{changes:1}};}};},async batch(){throw new Error("must not update");}};
  let stores=0;
  const vault={async read(){return {data:new TextEncoder().encode(JSON.stringify(context))};},
    async store(){stores++;return {objectId:"stored"};},async delete(){}};
  const store=new D1TaskStore(db,{vault});
  await assert.rejects(store.attachApplicationDocument({taskId:"task-consent",actorId:"actor-1",
    expectedVersion:2,bytes:new Uint8Array([37,80,68,70,45]),mimeType:"application/pdf"}),
    error=>error.code==="APPLICATION_DOCUMENT_NOT_REQUESTED");
  assert.equal(stores,0);
});


test("applicant profile review challenge is task and identity bound, expires, and is single use",async()=>{
  const row={task_id:"review-task",actor_id:"review-actor",capability:"EMPLOYMENT",status:"NEEDS_INPUT",state_version:4,interpretation_json:JSON.stringify({contextVaultObjectId:"ctx-1"}),created_at:1,updated_at:4,last_event_id:null};
  const objects={"ctx-1":new TextEncoder().encode(JSON.stringify({entities:{},missingInformation:["applicantProfileReview"],documentReviewConsent:"CONSENT",applicationDraft:{status:"PREPARATION_ONLY"},applicantProfile:{fullName:"Example Person",email:"person@example.com",phone:null,location:"Johannesburg",professionalSummary:"Pilot",workExperience:[],qualifications:[],skills:[]}}))};
  let next=0;
  const vault={async read({objectId}){if(!objects[objectId])throw new Error("missing object");return {data:objects[objectId]};},async store({data}){const objectId="ctx-"+(++next+1);objects[objectId]=new Uint8Array(data);return {objectId};},async delete({objectId}){delete objects[objectId];}};
  const db={prepare(sql){let args=[];return {bind(...values){args=values;return this;},async first(){return sql.includes("SELECT * FROM mrai_tasks")?{...row}:null;},async all(){return {results:sql.includes("SELECT task_id FROM mrai_tasks")?[{task_id:row.task_id}]:[]};},async run(){return {meta:{changes:1}};},getArgs(){return args;}};},async batch(statements){const args=statements[0].getArgs();row.interpretation_json=args[0];row.updated_at=args[1];row.last_event_id=args[2];row.state_version++;return [{meta:{changes:1}},{meta:{changes:1}}];}};
  let now=1000;
  const store=new D1TaskStore(db,{vault,clock:()=>now,id:()=>"audit-"+(++next)});
  const issued=await store.issueApplicantProfileReview({taskId:row.task_id,actorId:row.actor_id,identityId:"identity-1",pepper:"review-pepper",ttlMs:5000});
  assert.match(issued.token,/^prf_/);
  assert.equal(issued.task.stateVersion,5);
  await assert.rejects(store.consumeApplicantProfileReview({token:issued.token,actorId:row.actor_id,identityId:"identity-other",pepper:"review-pepper",decision:"CONFIRM"}),error=>error.code==="APPLICANT_PROFILE_REVIEW_CHALLENGE_INVALID_EXPIRED_OR_USED");
  const confirmed=await store.consumeApplicantProfileReview({token:issued.token,actorId:row.actor_id,identityId:"identity-1",pepper:"review-pepper",decision:"CONFIRM"});
  assert.equal(confirmed.task.lastInterpretation.applicantProfile.reviewStatus,"CONFIRMED");
  assert.equal(confirmed.task.stateVersion,6);
  await assert.rejects(store.consumeApplicantProfileReview({token:issued.token,actorId:row.actor_id,identityId:"identity-1",pepper:"review-pepper",decision:"CONFIRM"}),error=>error.code==="APPLICANT_PROFILE_REVIEW_CHALLENGE_INVALID_EXPIRED_OR_USED");
});


test("applicant profile review challenge rejects expiry and stale task versions",async()=>{
  const row={task_id:"review-task",actor_id:"review-actor",capability:"EMPLOYMENT",status:"NEEDS_INPUT",state_version:4,interpretation_json:JSON.stringify({contextVaultObjectId:"ctx-1"}),created_at:1,updated_at:4,last_event_id:null};
  const objects={"ctx-1":new TextEncoder().encode(JSON.stringify({entities:{},missingInformation:["applicantProfileReview"],documentReviewConsent:"CONSENT",applicationDraft:{status:"PREPARATION_ONLY"},applicantProfile:{fullName:"Example Person",workExperience:[],qualifications:[],skills:[]}}))};
  let n=0,now=1000;
  const vault={async read({objectId}){return {data:objects[objectId]};},async store({data}){const objectId="ctx-"+(++n+1);objects[objectId]=new Uint8Array(data);return {objectId};},async delete({objectId}){delete objects[objectId];}};
  const db={prepare(sql){let args=[];return {bind(...values){args=values;return this;},async first(){return sql.includes("SELECT * FROM mrai_tasks")?{...row}:null;},async all(){return {results:[{task_id:row.task_id}]};},async run(){return {meta:{changes:1}};},getArgs(){return args;}};},async batch(statements){const a=statements[0].getArgs();row.interpretation_json=a[0];row.updated_at=a[1];row.last_event_id=a[2];row.state_version++;return [{meta:{changes:1}},{meta:{changes:1}}];}};
  const store=new D1TaskStore(db,{vault,clock:()=>now,id:()=>"audit-"+(++n)});
  const expired=await store.issueApplicantProfileReview({taskId:row.task_id,actorId:row.actor_id,identityId:"identity-1",pepper:"review-pepper",ttlMs:10});
  now=1010;
  await assert.rejects(store.consumeApplicantProfileReview({token:expired.token,actorId:row.actor_id,identityId:"identity-1",pepper:"review-pepper",decision:"CONFIRM"}),error=>error.code==="APPLICANT_PROFILE_REVIEW_CHALLENGE_INVALID_EXPIRED_OR_USED");
  now=2000;
  const stale=await store.issueApplicantProfileReview({taskId:row.task_id,actorId:row.actor_id,identityId:"identity-1",pepper:"review-pepper",ttlMs:1000});
  row.state_version++;
  await assert.rejects(store.consumeApplicantProfileReview({token:stale.token,actorId:row.actor_id,identityId:"identity-1",pepper:"review-pepper",decision:"DECLINE"}),error=>error.code==="APPLICANT_PROFILE_REVIEW_CHALLENGE_INVALID_EXPIRED_OR_USED");
});


test("declining an applicant profile permanently marks it unusable for this application task",async()=>{
  const row={task_id:"decline-task",actor_id:"decline-actor",capability:"EMPLOYMENT",status:"NEEDS_INPUT",
    state_version:2,interpretation_json:JSON.stringify({contextVaultObjectId:"decline-ctx"}),
    created_at:1,updated_at:2,last_event_id:null};
  const objects={"decline-ctx":new TextEncoder().encode(JSON.stringify({
    entities:{},missingInformation:["applicantProfileReview"],documentReviewConsent:"CONSENT",
    applicationDraft:{status:"PREPARATION_ONLY"},
    applicantProfile:{fullName:"Example Person",email:null,phone:null,location:null,
      professionalSummary:null,workExperience:[],qualifications:[],skills:[]}
  }))};
  let n=0,now=100;
  const vault={
    async read({objectId}){return {data:objects[objectId]};},
    async store({data}){const objectId="decline-ctx-"+(++n);objects[objectId]=new Uint8Array(data);return {objectId};},
    async delete({objectId}){delete objects[objectId];}
  };
  const db={
    prepare(sql){let args=[];return {bind(...values){args=values;return this;},
      async first(){return sql.includes("SELECT * FROM mrai_tasks")?{...row}:null;},
      async all(){return {results:sql.includes("SELECT task_id FROM mrai_tasks")?[{task_id:row.task_id}]:[]};},
      async run(){return {meta:{changes:1}};},getArgs(){return args;}};},
    async batch(statements){const a=statements[0].getArgs();row.interpretation_json=a[0];
      row.updated_at=a[1];row.last_event_id=a[2];row.state_version++;
      return [{meta:{changes:1}},{meta:{changes:1}}];}
  };
  const store=new D1TaskStore(db,{vault,clock:()=>now,id:()=> "decline-audit-"+(++n)});
  const issued=await store.issueApplicantProfileReview({taskId:row.task_id,actorId:row.actor_id,
    identityId:"identity-decline",pepper:"review-pepper"});
  const declined=await store.consumeApplicantProfileReview({token:issued.token,actorId:row.actor_id,
    identityId:"identity-decline",pepper:"review-pepper",decision:"DECLINE"});
  assert.equal(declined.task.lastInterpretation.applicantProfile.reviewStatus,"DECLINED");
  assert.equal(declined.task.lastInterpretation.missingInformation.length,0);
  assert.match(declined.task.pendingQuestion,/will not be used/);
  assert.equal(declined.task.lastInterpretation.applicantProfileReviewChallenge,null);
});

test("an interpreter cannot persist an unregistered capability as task authority",async()=>{
  const db=makeDb();
  const vault={async store(){return {objectId:"context"};},async read(){return {data:new TextEncoder().encode(JSON.stringify({
    intent:"Find travel",taskDisposition:"CONTINUE",requestedCapability:"TRAVEL",requestedAction:"SEARCH_BUSES",
    entities:{},missingInformation:[],clarificationQuestion:null}))};},async delete(){}};
  const store=new D1TaskStore(db,{vault});
  const proposal={intent:"Find travel",taskDisposition:"CONTINUE",requestedCapability:"TRAVEL",
    requestedAction:"SEARCH_BUSES",entities:{},missingInformation:[],clarificationQuestion:null};
  const updated=await store.applyInterpretation({taskId:"task-1",actorId:"actor-1",
    expectedVersion:1,proposal,validatedCapability:null});
  assert.equal(updated.capability,"PERSONAL_ASSISTANCE");
  assert.equal(updated.lastInterpretation.requestedCapability,"TRAVEL");
  assert.equal(db.row.capability,"PERSONAL_ASSISTANCE");
});

test("Core rejects a mismatched capability validation result",async()=>{
  const db=makeDb();
  const vault={async store(){return {objectId:"context"};},async read(){return {data:new TextEncoder().encode("{}")};},async delete(){}};
  const store=new D1TaskStore(db,{vault});
  const proposal={intent:"Find travel",taskDisposition:"CONTINUE",requestedCapability:"TRAVEL",
    requestedAction:"SEARCH_BUSES",entities:{},missingInformation:[],clarificationQuestion:null};
  await assert.rejects(store.applyInterpretation({taskId:"task-1",actorId:"actor-1",
    expectedVersion:1,proposal,validatedCapability:"EMPLOYMENT"}),
    error=>error.code==="INTERPRETATION_CAPABILITY_NOT_CORE_VALIDATED");
});
