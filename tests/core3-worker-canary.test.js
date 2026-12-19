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

test("Core 3 not-ready response releases the inbound claim as retryable, not completed", async () => {
  const worker = await readFile(new URL("../src/worker.js", import.meta.url), "utf8");
  const gate = worker.indexOf("if (isCore3ActorEnabled(sender, env?.CORE3_CANARY_ACTORS))");
  const end = worker.indexOf("const sessionEngine = new WhatsAppSessionEngine", gate);
  assert.ok(gate >= 0 && end > gate);
  const block = worker.slice(gate, end);
  assert.match(block, /failWhatsAppInboundEvent\([\s\S]*?inboundEventClaim\?\.token, true, 'CORE3_RUNTIME_NOT_READY'/);
  assert.doesNotMatch(block, /inboundResponse\(/);
  assert.match(block, /status: 503/);
});
