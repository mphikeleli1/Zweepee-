import test from "node:test";
import assert from "node:assert/strict";
import { handleWhatsAppWebhook } from "../src/transport/whatsappWebhook.js";

async function signedRequest(payload,secret) {
  const raw=JSON.stringify(payload);
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),
    {name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const signature=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(raw))))
    .map(value=>value.toString(16).padStart(2,"0")).join("");
  return new Request("https://example.test/webhooks/whatsapp",{method:"POST",
    headers:{"x-hub-signature-256":"sha256="+signature},body:raw});
}

test("messages for an unconfigured WhatsApp phone number are ignored",async()=>{
  let actorResolutionCalls=0;
  const request=await signedRequest({object:"whatsapp_business_account",entry:[{changes:[{value:{
    metadata:{phone_number_id:"untrusted-number"},messages:[{id:"message-1",from:"27820000000",
      type:"text",text:{body:"hello"}}]
  }}]}]},"app-secret");
  const response=await handleWhatsAppWebhook(request,{WHATSAPP_APP_SECRET:"app-secret",
    WHATSAPP_PHONE_NUMBER_ID:"configured-number"},{resolveActor:async()=>{actorResolutionCalls++;},
      inboundStore:{},corePorts:{}});
  assert.equal(response.status,200);
  assert.equal(actorResolutionCalls,0);
});
