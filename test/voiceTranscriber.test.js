import test from "node:test";
import assert from "node:assert/strict";
import { createVoiceTranscriber } from "../src/ai/voiceTranscriber.js";

test("voice transcription uses shared Workers AI transcription and returns bounded text",async()=>{
  let received;
  const transcribe=createVoiceTranscriber({ai:{async run(model,input){received={model,input};return {text:"  Find me a job in Durban.  "};}}});
  const text=await transcribe({bytes:new Uint8Array([1,2,3]),mimeType:"audio/ogg"});
  assert.equal(text,"Find me a job in Durban.");
  assert.equal(received.model,"@cf/openai/whisper-large-v3-turbo");
  assert.equal(received.input.task,"transcribe");
  assert.equal(typeof received.input.audio,"string");
});

test("voice transcription rejects missing or oversized audio",async()=>{
  const transcribe=createVoiceTranscriber({ai:{async run(){throw new Error("must not run");}}});
  await assert.rejects(()=>transcribe({bytes:new Uint8Array(),mimeType:"audio/ogg"}),
    {code:"VOICE_AUDIO_BYTES_INVALID"});
  await assert.rejects(()=>transcribe({bytes:new Uint8Array([1]),mimeType:"application/pdf"}),
    {code:"VOICE_AUDIO_MIME_INVALID"});
});
