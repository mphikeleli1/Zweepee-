import test from "node:test";
import assert from "node:assert/strict";
import { createTask, applyInterpretation, assertNoImplicitApproval, routeInbound, CoreError } from "../src/core/index.js";

test("task state is actor-bound and interpretation must match exact task version", () => {
  const task = createTask({ actorId: "actor-1", capability: "general" });
  assert.throws(() => applyInterpretation(task, { taskId: task.id, stateVersion: 1, intent: "HELP" }, { actorId: "actor-2" }), { code: "TASK_ACTOR_MISMATCH" });
  const next = applyInterpretation(task, { taskId: task.id, stateVersion: 1, intent: "HELP", missingInformation: ["location"] }, { actorId: "actor-1" });
  assert.equal(next.status, "NEEDS_INPUT");
  assert.equal(next.stateVersion, 2);
  const routed = applyInterpretation(task, { taskId: task.id, stateVersion: 1, intent: "FIND_WORK", requestedCapability: "EMPLOYMENT", requestedAction: "SEARCH", missingInformation: ["location"] }, { actorId: "actor-1" });
  assert.equal(routed.capability, "general");
  const validated = applyInterpretation(task, { taskId: task.id, stateVersion: 1, intent: "FIND_WORK", requestedCapability: "EMPLOYMENT", requestedAction: "SEARCH", missingInformation: ["location"] }, { actorId: "actor-1", validatedCapability: "EMPLOYMENT" });
  assert.equal(validated.capability, "EMPLOYMENT");
  assert.throws(() => applyInterpretation(task, { taskId: task.id, stateVersion: 1, intent: "FIND_WORK", requestedCapability: "EMPLOYMENT", requestedAction: "SEARCH" }, { actorId: "actor-1", validatedCapability: "TRAVEL" }), { code: "INTERPRETATION_CAPABILITY_NOT_CORE_VALIDATED" });
  assert.throws(() => applyInterpretation(task, { taskId: task.id, stateVersion: 1, intent: "HELP" }, { actorId: "actor-1" }), { code: "STALE_OR_UNBOUND_INTERPRETATION" });
});

test("free-form text and voice transcript share one interpretation port", async () => {
  const seen = [];
  const ports = { interpret: async (event) => { seen.push(event.kind); return "proposal"; } };
  await routeInbound({ kind: "FREEFORM_TEXT", text: "Find me work" }, ports);
  await routeInbound({ kind: "VOICE_TRANSCRIPT", text: "Find me work" }, ports);
  assert.deepEqual(seen, ["FREEFORM_TEXT", "VOICE_TRANSCRIPT"]);
});

test("unknown or unconnected inbound routes fail closed", () => {
  assert.throws(() => routeInbound({ kind: "IMAGE" }, {}), { code: "MODALITY_ADAPTER_UNAVAILABLE" });
  assert.throws(() => routeInbound({ kind: "FREEFORM_TEXT", text: "help" }, {}), { code: "INTERPRETER_UNAVAILABLE" });
});

test("generic YES cannot be presented as action approval", () => {
  assert.throws(() => assertNoImplicitApproval({ type: "YES" }), { code: "NOT_AN_APPROVAL_EVENT" });
  assert.throws(() => assertNoImplicitApproval({ type: "ACTION_APPROVAL", actorId: "a" }), { code: "INCOMPLETE_APPROVAL_EVIDENCE" });
});

test("voice notes are sent to modality processing before transcription", async () => {
  const { routeInbound } = await import("../src/core/index.js");
  let received;
  const result = await routeInbound({kind:"VOICE_NOTE",media:{id:"media-1"}},{
    handleModality: async (event) => { received=event; return {status:"TRANSCRIPTION_PENDING"}; }
  });
  assert.equal(received.kind,"VOICE_NOTE");
  assert.equal(result.status,"TRANSCRIPTION_PENDING");
});
