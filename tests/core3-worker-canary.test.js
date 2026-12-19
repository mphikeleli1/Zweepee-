import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Core 3 canary gate runs before transcription and legacy processing", async () => {
  const worker = await readFile(new URL("../src/worker.js", import.meta.url), "utf8");
  const gate = worker.indexOf("if (isCore3ActorEnabled(sender, env?.CORE3_CANARY_ACTORS))");
  assert.notEqual(gate, -1);
  assert.ok(gate < worker.indexOf("Acknowledge receipt immediately with WhatsApp's native typing indicator"));
  assert.ok(gate < worker.indexOf("Voice notes: transcribe"));
  assert.ok(gate < worker.indexOf("const sessionEngine = new WhatsAppSessionEngine"));
});

test("Core 3 canary enters Core 3 only for typed Green-API messages and fails closed for other modalities", async () => {
  const worker = await readFile(new URL("../src/worker.js", import.meta.url), "utf8");
  const gate = worker.indexOf("if (isCore3ActorEnabled(sender, env?.CORE3_CANARY_ACTORS))");
  const end = worker.indexOf("Acknowledge receipt immediately", gate);
  assert.ok(gate >= 0 && end > gate);
  const block = worker.slice(gate, end);
  assert.match(block, /providerType !== 'GREEN_API'/);
  assert.match(block, /CORE3_CANARY_MODALITY_NOT_READY/);
  assert.match(block, /createCore3Runtime\(/);
  assert.match(block, /core3\.handleInbound\(/);
  assert.match(block, /plan\.code === 'CAPABILITY_UNAVAILABLE'/);
  assert.match(block, /'JOURNEY_UNCHANGED'/);
  assert.match(block, /'PLANNED','PLAN_ALREADY_RECORDED'/);
  assert.match(block, /I have received and recorded your request/);
  assert.match(block, /that service is not connected to Core 3 yet/);
  assert.match(block, /senderLock:\{token:senderLock\.token,fence:senderLock\.fence\}/);
  assert.match(block, /ownership\?\.status !== 'VERIFIED'/);
  assert.match(block, /return await retryCore3\(code\)/);
  assert.doesNotMatch(block, /CORE3_RUNTIME_NOT_READY/);
});

test("Core 3 canary replies use the encrypted durable outbound ledger before provider send", async () => {
  const worker = await readFile(new URL("../src/worker.js", import.meta.url), "utf8");
  const gate = worker.indexOf("if (isCore3ActorEnabled(sender, env?.CORE3_CANARY_ACTORS))");
  const end = worker.indexOf("Acknowledge receipt immediately", gate);
  const block = worker.slice(gate, end);
  const enqueue = block.indexOf("core3.outbound.enqueue(");
  const quarantine = block.indexOf("core3.outbound.quarantineExpiredClaims(");
  const claim = block.indexOf("core3.outbound.claim(");
  const send = block.indexOf("core3Transport.sendMessage(");
  const sent = block.indexOf("core3.outbound.markSent(");
  assert.ok(enqueue >= 0 && quarantine > enqueue && claim > quarantine && send > claim && sent > send);
  assert.match(block, /core3\.outbound\.markUncertain\(/);
  assert.match(block, /trackInboundTransport\(/);
});

test("Core 3 runtime source contains real line breaks, not escaped newline text", async () => {
  const runtime = await readFile(new URL("../src/core3/runtime.js", import.meta.url), "utf8");
  assert.doesNotMatch(runtime, /\\\\nimport /);
  assert.match(runtime, /import \{ createCore3OutboundStore \}/);
});
