import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createCore3OutboundStore } from "../src/core3/outboundStore.js";
import { encryptInboundPayload } from "../src/whatsapp/inboundPayloadCrypto.js";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const encryptionSecret = "outbound-test-encryption-secret-at-least-32";
const identitySecret = "outbound-test-identity-hmac-secret-at-least-32";

async function actorDigest(actorId) {
  const key = await crypto.subtle.importKey("raw",new TextEncoder().encode(identitySecret),
    {name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(actorId)));
  return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
}

async function payloadHash(payload) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(payload))));
  return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
}

test("Core 3 outbound store persists an encrypted reply, claims it once, and records provider acceptance",async()=>{
  const actorId="27820000000", eventId="green-event-1", recipient="27820000000";
  const message={text:"Your request is ready."};
  const payload={recipient,message};
  const digest=await actorDigest(actorId);
  const encrypted=await encryptInboundPayload(payload,encryptionSecret);
  const hash=await payloadHash(payload);
  let outboundRow=null;
  const db={
    prepare(sql){
      let args=[];
      return {
        bind(...values){args=values;return this;},
        async run(){
          if(sql.includes("INSERT OR IGNORE INTO core_v3_outbound_messages")){
            outboundRow={actor_id:args[2],payload_hash:args[3],payload_json:args[4],status:"PENDING"};
            return {meta:{changes:1}};
          }
          if(sql.includes("SET status='SENDING'")){
            if(outboundRow?.status==="PENDING" && outboundRow.actor_id===args[5]){
              outboundRow.status="SENDING";outboundRow.lease_token=args[0];
              outboundRow.lease_expires_at=args[1];return {meta:{changes:1}};
            }
            return {meta:{changes:0}};
          }
          if(sql.includes("SET status='SENT'")){
            if(outboundRow?.status==="SENDING" && outboundRow.lease_token===args[6]){
              outboundRow.status="SENT";outboundRow.provider_message_id=args[0];return {meta:{changes:1}};
            }
            return {meta:{changes:0}};
          }
          return {meta:{changes:0}};
        },
        async first(){
          if(sql.includes("SELECT actor_id,payload_hash,status")){
            return outboundRow && {actor_id:outboundRow.actor_id,payload_hash:outboundRow.payload_hash,status:outboundRow.status};
          }
          if(sql.includes("SELECT payload_json,lease_token,lease_expires_at")){
            return outboundRow && {payload_json:outboundRow.payload_json,lease_token:outboundRow.lease_token,lease_expires_at:outboundRow.lease_expires_at};
          }
          return null;
        }
      };
    },
    async batch(){return [];}
  };
  const store=createCore3OutboundStore(db,{encryptionSecret,identitySecret,now:()=>1000});
  const queued=await store.enqueue({provider:"GREEN_API",eventId,actorId,recipient,message});
  assert.equal(queued.status,"PENDING");
  assert.equal(queued.replay,false);
  assert.equal(outboundRow.payload_json.startsWith("enc:v1:"),true);
  assert.equal(outboundRow.payload_hash,hash);
  assert.equal(outboundRow.actor_id,digest);

  const claimed=await store.claim({provider:"GREEN_API",eventId,actorId});
  assert.equal(claimed.claimed,true);
  assert.equal(claimed.recipient,recipient);
  assert.deepEqual(claimed.message,message);
  const sent=await store.markSent({provider:"GREEN_API",eventId,actorId,token:claimed.token,providerMessageId:"provider-msg-1"});
  assert.equal(sent.status,"SENT");
  assert.equal(outboundRow.status,"SENT");
  assert.equal(outboundRow.provider_message_id,"provider-msg-1");
});

test("Core 3 outbound store rejects invalid providers and weak encryption keys",async()=>{
  const db={prepare(){return {bind(){return this;},run:async()=>({meta:{changes:0}}),first:async()=>null};},batch:async()=>[]};
  assert.throws(()=>createCore3OutboundStore(db,{encryptionSecret:"short",identitySecret}),/CORE3_OUTBOUND_ENCRYPTION_KEY_REQUIRED/);
  const store=createCore3OutboundStore(db,{encryptionSecret,identitySecret});
  await assert.rejects(()=>store.enqueue({provider:"UNKNOWN",eventId:"e",actorId:"a",recipient:"1",message:{text:"hi"}}),/CORE3_OUTBOUND_ENQUEUE_INPUT_INVALID/);
});
