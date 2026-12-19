import test from "node:test";
import assert from "node:assert/strict";
import { encryptInboundPayload } from "../src/whatsapp/inboundPayloadCrypto.js";
import { createCore3D1Store } from "../src/core3/d1Store.js";

const secret="core3-inbound-actor-binding-test-secret-32";
function dbWith(row) {
  return {
    prepare(sql) {
      return {
        bind(){return this;},
        async first(){
          if(sql.includes("FROM whatsapp_inbound_events")) return row;
          throw new Error("UNEXPECTED_QUERY");
        }
      };
    },
    batch:async()=>[]
  };
}
const event={provider:"GREEN_API",eventId:"event-1",actorId:"27820000000",claimToken:"claim-1"};

test("Core 3 inbound claim must match the original encrypted sender",async()=>{
  const payload=await encryptInboundPayload({sender:event.actorId,messageText:"hello"},secret);
  const store=createCore3D1Store(dbWith({status:"PROCESSING",processing_token:"claim-1",payload_json:payload}),{encryptionSecret:secret,identitySecret:secret});
  assert.equal(await store.assertOwned(event),true);
});

test("Core 3 rejects a valid claim token paired with another actor",async()=>{
  const payload=await encryptInboundPayload({sender:"27829999999",messageText:"hello"},secret);
  const store=createCore3D1Store(dbWith({status:"PROCESSING",processing_token:"claim-1",payload_json:payload}),{encryptionSecret:secret,identitySecret:secret});
  await assert.rejects(()=>store.assertOwned(event),/ACTOR_BINDING_FAILED/);
});

test("Core 3 rejects legacy inbound claims without encrypted sender provenance",async()=>{
  const store=createCore3D1Store(dbWith({status:"PROCESSING",processing_token:"claim-1",payload_json:null}),{encryptionSecret:secret,identitySecret:secret});
  await assert.rejects(()=>store.assertOwned(event),/ACTOR_BINDING_UNAVAILABLE/);
});
