import test from "node:test";
import assert from "node:assert/strict";
import { createDocumentConsentFlow } from "../src/security/documentConsentFlow.js";

test("document consent flow refuses incomplete configuration",()=>{
  assert.throws(()=>createDocumentConsentFlow({}),error=>error.code==="DOCUMENT_CONSENT_FLOW_CONFIGURATION_MISSING");
});

test("document consent flow binds a structured response to actor and identity through Core",async()=>{
  const calls=[];
  const tasks={
    async issueDocumentConsentChallenge(args){calls.push(["issue",args]);return {token:"doc-token",task:{id:"task-1"}};},
    async consumeDocumentConsentChallenge(args){calls.push(["consume",args]);return {decision:args.decision,
      task:{pendingQuestion:"Consent recorded."}};}
  };
  const whatsapp={async sendDocumentConsentFlow(args){calls.push(["send",args]);}};
  const flow=createDocumentConsentFlow({tasks,whatsapp,pepper:"test-pepper",flowId:"flow-1",
    sendReply:async args=>calls.push(["reply",args])});
  await flow.request({actorId:"actor-1",identityId:"identity-1",recipient:"recipient",taskId:"task-1"});
  const event={actorId:"actor-1",identityId:"identity-1",payload:{from:"recipient",
    interaction:{type:"nfm_reply",nfm_reply:{response_json:JSON.stringify({flow_token:"doc-token",consent:"CONSENT"})}}}};
  const result=await flow.handle(event);
  assert.equal(result.status,"DOCUMENT_EXTRACTION_CONSENT_GRANTED");
  assert.equal(calls.find(call=>call[0]==="consume")[1].identityId,"identity-1");
  assert.equal(calls.find(call=>call[0]==="consume")[1].decision,"CONSENT");
});


test("document consent flow does not send a duplicate reply when the follow-up already sent messages",async()=>{
  const calls=[];
  const tasks={
    async consumeDocumentConsentChallenge(){return {decision:"CONSENT",task:{pendingQuestion:"Old prompt"}};}
  };
  const whatsapp={async sendDocumentConsentFlow(){}};
  const flow=createDocumentConsentFlow({tasks,whatsapp,pepper:"test-pepper",flowId:"flow-1",
    sendReply:async args=>calls.push(args),
    onConsent:async()=>({messageAlreadySent:true})});
  const event={actorId:"actor-1",identityId:"identity-1",payload:{from:"recipient",
    interaction:{nfm_reply:{response_json:JSON.stringify({flow_token:"doc-token",consent:"CONSENT"})}}}};
  await flow.handle(event);
  assert.equal(calls.length,0);
});
