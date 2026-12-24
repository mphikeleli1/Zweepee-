import test from "node:test";
import assert from "node:assert/strict";
import { WhatsAppCloudApi } from "../src/providers/whatsappCloudApi.js";

async function sha(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)))
    .map(x=>x.toString(16).padStart(2,"0")).join("");
}

test("WhatsApp media download checks media ownership, type, size and SHA-256",async()=>{
  const bytes=new Uint8Array([1,2,3,4]);
  const hash=await sha(bytes);let calls=0;
  const api=new WhatsAppCloudApi({accessToken:"token",phoneNumberId:"phone-1",graphVersion:"v99.0",
    fetchImpl:async(url,options)=>{
      calls++;
      if(calls===1)return new Response(JSON.stringify({id:"media-1",url:"https://lookaside.fbsbx.com/media",
        file_size:bytes.length,mime_type:"audio/ogg",sha256:hash}),{status:200});
      assert.equal(options.headers.authorization,"Bearer token");
      return new Response(bytes,{status:200,headers:{"content-length":String(bytes.length)}});
    }});
  const result=await api.downloadMedia("media-1");
  assert.deepEqual(Array.from(result.bytes),Array.from(bytes));
  assert.equal(result.mimeType,"audio/ogg");assert.equal(result.sha256,hash);
});

test("WhatsApp media downloader rejects non-Meta download hosts",async()=>{
  let calls=0;
  const api=new WhatsAppCloudApi({accessToken:"token",phoneNumberId:"phone-1",graphVersion:"v99.0",
    fetchImpl:async()=>{calls++;return new Response(JSON.stringify({id:"media-1",url:"https://evil.example/file",
      file_size:3,mime_type:"audio/ogg",sha256:"bad"}),{status:200});}});
  await assert.rejects(()=>api.downloadMedia("media-1"),{code:"WHATSAPP_MEDIA_URL_HOST_REJECTED"});
  assert.equal(calls,1);
});
