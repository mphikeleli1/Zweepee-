import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCore3InboundEvent } from "../src/core3/inboundEvent.js";

const identity={
  provider:"GREEN_API",eventId:"event-1",actorId:"27820000000",claimToken:"claim-1",
  senderLock:{token:"123e4567-e89b-12d3-a456-426614174000",fence:9}
};

test("Core 3 preserves authenticated text and exact sender fence",()=>{
  const event=normalizeCore3InboundEvent({...identity,text:"Find me a job"});
  assert.equal(event.message.kind,"TEXT");
  assert.equal(event.message.text,"Find me a job");
  assert.equal(event.senderLock.fence,9);
});

test("Core 3 refuses media without verifiable provenance",()=>{
  assert.throws(()=>normalizeCore3InboundEvent({...identity,modality:"VOICE",text:"book me a ride"}),/MEDIA_PROVENANCE_REQUIRED/);
});

test("Core 3 accepts voice only with source, method and sufficient confidence",()=>{
  const event=normalizeCore3InboundEvent({...identity,modality:"VOICE",text:"book me a ride",
    provenance:{sourceType:"WHATSAPP_AUDIO",sourceId:"media-1",method:"whisper",confidence:0.92}});
  assert.equal(event.message.kind,"VOICE_TRANSCRIPT");
  assert.equal(event.message.provenance.confidence,0.92);
});

test("Core 3 preserves button IDs as typed input and never turns them into text",()=>{
  const event=normalizeCore3InboundEvent({...identity,button:{id:"approval:abc123",title:"Approve this order"}});
  assert.equal(event.message.kind,"BUTTON");
  assert.equal(event.message.button.id,"approval:abc123");
  assert.equal(event.message.text,undefined);
});

test("Core 3 validates location coordinates instead of interpreting arbitrary text",()=>{
  assert.throws(()=>normalizeCore3InboundEvent({...identity,location:{latitude:91,longitude:0}}),/LOCATION_PROVENANCE_INVALID/);
  const event=normalizeCore3InboundEvent({...identity,location:{latitude:-26.2,longitude:28.0}});
  assert.equal(event.message.kind,"LOCATION");
});
