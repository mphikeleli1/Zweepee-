import test from "node:test";
import assert from "node:assert/strict";
import { createModalityExtractor } from "../src/ai/modalityExtractor.js";

test("image and document extraction uses Workers AI Markdown conversion",async()=>{
  let received;
  const extract=createModalityExtractor({ai:{async toMarkdown(file){received=file;return {format:"markdown",data:"# Document title\nReference 123"};}}});
  const result=await extract({bytes:new Uint8Array([1,2,3]),mimeType:"application/pdf",name:"contract.pdf"});
  assert.equal(result.text,"# Document title\nReference 123");
  assert.equal(received.name,"contract.pdf");
  assert.equal(received.blob.type,"application/pdf");
});

test("plain text files are decoded without an extra model call",async()=>{
  const extract=createModalityExtractor({ai:null});
  const result=await extract({bytes:new TextEncoder().encode("Hello from a document"),mimeType:"text/plain"});
  assert.equal(result.text,"Hello from a document");
});

test("modality extraction fails closed for unavailable or oversized conversions",async()=>{
  const unavailable=createModalityExtractor({ai:null});
  await assert.rejects(()=>unavailable({bytes:new Uint8Array([1]),mimeType:"application/pdf"}),
    {code:"MODALITY_EXTRACTION_UNAVAILABLE"});
  const extract=createModalityExtractor({ai:{async toMarkdown(){return {format:"error",error:"bad file"};}}});
  await assert.rejects(()=>extract({bytes:new Uint8Array([1]),mimeType:"application/pdf"}),
    {code:"MODALITY_EXTRACTION_FAILED"});
});
