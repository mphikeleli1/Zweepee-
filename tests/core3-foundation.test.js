import test from "node:test";
import assert from "node:assert/strict";
import { validateInterpretationEnvelope } from "../src/core/interpretation/validator.js";
import { Core3CapabilityRegistry } from "../src/core3/capabilityRegistry.js";
import { createCore3Orchestrator } from "../src/core3/orchestrator.js";
import { validateTaskGraph, sealPlan } from "../src/core3/plan.js";
import { CORE3_INTENT_CAPABILITY, validateCore3IntentManifest, assertCore3CapabilityCoverage } from "../src/core3/intentManifest.js";
import { CORE_INTENTS } from "../src/core/interpretation/schema.js";

const event = {
  provider: "GREEN_API", eventId: "message-1", actorId: "27820000000",
  claimToken: "claim-1", senderLock: { token: "lock-1", fence: 1 },
  message: { kind: "TEXT", text: "hello" }
};

function validatedEnvelope({ tasks, journey = { disposition: "NONE" }, text = "hello" }) {
  const result = validateInterpretationEnvelope({
    schemaVersion: "2.0", interpretationId: "interpretation-1", language: "en",
    tasks: tasks || [{
      taskId: "model-task-1", intent: "OTHER",
      evidence: [{ start: 0, end: text.length, text }],
      entities: [], missing: [], confidence: 0.99
    }],
    journey
  }, text, { entitySchemas: { OTHER: [] } });
  assert.equal(result.ok, true, result.code);
  return result.value;
}

function capability(overrides = {}) {
  return {
    id: "general.other", version: "1.0.0", intents: ["OTHER"],
    risk: "LOW", requiresApproval: false, enabled: true,
    prepareSideEffectFree: true, idempotencyMode: "PROVIDER_KEY",
    health: async () => ({ ready: true }),
    authorize: async () => true,
    policy: async () => ({ allowed: true }),
    prepare: async ({ task }) => ({ ok: true, payload: { intent: task.intent } }),
    execute: async () => { throw new Error("EXECUTION_MUST_NOT_RUN_DURING_PLANNING"); },
    reconcile: async () => ({ status: "UNKNOWN" }),
    ...overrides
  };
}

function setup({ envelope, descriptor = capability(), prepare, savePlan, recordClarification, loadPlan, claim } = {}) {
  const calls = [];
  const registry = new Core3CapabilityRegistry([{
    ...descriptor,
    ...(prepare ? { prepare } : {})
  }]);
  const orchestrator = createCore3Orchestrator({
    interpreter: async () => { calls.push("interpret"); return { ok: true, value: envelope || validatedEnvelope({}) }; },
    registry,
    claims: { assertOwned: async () => { calls.push("claim"); if (claim) await claim(); } },
    senderLocks: { assertOwned: async () => { calls.push("sender-lock"); } },
    journeys: { load: async () => null, findAdvance: async () => null },
    store: {
      loadPlan: async event => { calls.push("load-plan"); return loadPlan ? loadPlan(event) : null; },
      savePlan: async (_event, plan) => { calls.push("persist"); if (savePlan) await savePlan(plan); },
      recordClarification: async (_event, outcome) => { calls.push("clarify"); if (recordClarification) await recordClarification(outcome); }
    }
  });
  return { orchestrator, calls };
}

test("Core 3 planning persists the complete validated plan and never executes", async () => {
  const { orchestrator, calls } = setup({});
  const result = await orchestrator.plan(event);
  assert.equal(result.status, "PLANNED");
  assert.equal(result.taskCount, 1);
  assert.equal(calls.filter(x => x === "claim").length, 2);
  assert.equal(calls.filter(x => x === "sender-lock").length, 2);
  assert.ok(calls.indexOf("persist") > calls.indexOf("interpret"));
});

test("Core 3 rejects an unvalidated interpreter envelope", async () => {
  const { orchestrator, calls } = setup({ envelope: { schemaVersion: "3.0", tasks: [] } });
  const result = await orchestrator.plan(event);
  assert.equal(result.status, "NEEDS_CLARIFICATION");
  assert.ok(calls.includes("clarify"));
  assert.ok(!calls.includes("persist"));
});

test("Core 3 requires actor authorization and policy before preparation", async () => {
  let prepared = false;
  const { orchestrator } = setup({
    descriptor: capability({ authorize: async () => false }),
    prepare: async () => { prepared = true; return { ok: true, payload: {} }; }
  });
  const result = await orchestrator.plan(event);
  assert.equal(result.code, "ACTOR_NOT_AUTHORIZED");
  assert.equal(prepared, false);
});

test("Core 3 prepares every task before persisting; a rejected task prevents the plan", async () => {
  const text = "hello world";
  const envelope = validatedEnvelope({
    text,
    tasks: [
      { taskId: "a", intent: "OTHER", evidence: [{ start: 0, end: 5, text: "hello" }], entities: [], missing: [], confidence: 0.99 },
      { taskId: "b", intent: "OTHER", evidence: [{ start: 6, end: 11, text: "world" }], entities: [], missing: [], confidence: 0.99 }
    ]
  });
  let persistCount = 0;
  let prepareCount = 0;
  const { orchestrator } = setup({
    envelope,
    prepare: async () => {
      prepareCount++;
      return prepareCount === 2 ? { ok: false, code: "MISSING_REQUIRED_DATA" } : { ok: true, payload: { safe: true } };
    },
    savePlan: async () => { persistCount++; }
  });
  const result = await orchestrator.plan({ ...event, message: { kind: "TEXT", text } });
  assert.equal(result.code, "MISSING_REQUIRED_DATA");
  assert.equal(prepareCount, 2);
  assert.equal(persistCount, 0);
});

test("Core 3 rejects capability ambiguity and missing authorization ports", () => {
  assert.throws(() => new Core3CapabilityRegistry([capability(), {
    ...capability(), id: "other.capability"
  }]), /INTENT_HAS_MULTIPLE_CAPABILITY_OWNERS/);
  assert.throws(() => new Core3CapabilityRegistry([capability({ health: undefined })]), /CAPABILITY_HEALTH_CHECK_REQUIRED/);
  assert.throws(() => new Core3CapabilityRegistry([capability({ authorize: undefined })]), /CAPABILITY_AUTHORIZATION_REQUIRED/);
  assert.throws(() => new Core3CapabilityRegistry([capability({ prepareSideEffectFree: false })]), /CAPABILITY_PREPARE_MUST_BE_SIDE_EFFECT_FREE/);
  assert.throws(() => new Core3CapabilityRegistry([capability({ idempotencyMode: undefined })]), /CAPABILITY_IDEMPOTENCY_CONTRACT_REQUIRED/);
  assert.throws(() => new Core3CapabilityRegistry([capability({
    idempotencyMode: "RECONCILE_BEFORE_RETRY", reconcile: undefined
  })]), /CAPABILITY_RECONCILIATION_REQUIRED/);
  assert.doesNotThrow(() => new Core3CapabilityRegistry([capability({
    idempotencyMode: "PROVIDER_KEY", reconcile: undefined
  })]));
});

test("task dependency validation rejects unknown nodes and cycles", () => {
  assert.throws(() => validateTaskGraph([
    { taskId: "a", dependsOn: ["missing"] }
  ]), /UNKNOWN_OR_SELF_TASK_DEPENDENCY/);
  assert.throws(() => validateTaskGraph([
    { taskId: "a", dependsOn: ["b"] },
    { taskId: "b", dependsOn: ["a"] }
  ]), /CYCLIC_TASK_DEPENDENCY/);
  assert.equal(validateTaskGraph([
    { taskId: "a", dependsOn: [] },
    { taskId: "b", dependsOn: ["a"] }
  ]), true);
});

test("plan sealing is deterministic and rejects non-JSON payloads", async () => {
  const a = await sealPlan({ b: 2, a: 1 });
  const b = await sealPlan({ a: 1, b: 2 });
  assert.equal(a.hash, b.hash);
  await assert.rejects(() => sealPlan({ bad: undefined }), /NON_SERIALIZABLE_PLAN_VALUE/);
});

test("Core 3 resumes a recorded plan without interpreting the duplicate again", async () => {
  let interpreted = 0;
  const registry = new Core3CapabilityRegistry([capability()]);
  const orchestrator = createCore3Orchestrator({
    interpreter: async () => { interpreted++; return { ok: true, value: validatedEnvelope({}) }; },
    registry,
    claims: { assertOwned: async () => true },
    journeys: { load: async () => null, findAdvance: async () => null },
    store: {
      loadPlan: async () => ({ planHash: "a".repeat(64), taskCount: 1 }),
      savePlan: async () => { throw new Error("MUST_NOT_OVERWRITE_EXISTING_PLAN"); },
      recordClarification: async () => {}
    }
  });
  const result = await orchestrator.plan(event);
  assert.equal(result.status, "PLAN_ALREADY_RECORDED");
  assert.equal(interpreted, 0);
});

test("Core 3 rejects an interpretation validated against different source text", async () => {
  const { orchestrator } = setup({ envelope: validatedEnvelope({}) });
  const result = await orchestrator.plan({
    ...event, message: { kind: "TEXT", text: "different inbound text" }
  });
  assert.equal(result.code, "INTERPRETATION_SOURCE_MISMATCH");
});

test("Core 3 fails closed on button and location until typed evidence adapters exist", async () => {
  const { orchestrator } = setup({});
  const button = await orchestrator.plan({
    ...event, message: { kind: "BUTTON", button: { id: "choice-1", title: "Confirm" } }
  });
  assert.equal(button.code, "TYPED_MODALITY_ADAPTER_NOT_REGISTERED");
  const location = await orchestrator.plan({
    ...event, eventId: "message-location",
    message: { kind: "LOCATION", location: { latitude: -26.2, longitude: 28.0 } }
  });
  assert.equal(location.code, "TYPED_MODALITY_ADAPTER_NOT_REGISTERED");
});

test("Core 3 blocks unhealthy capabilities before authorization or preparation", async () => {
  let authorized = false;
  let prepared = false;
  const { orchestrator } = setup({
    descriptor: capability({
      health: async () => ({ ready: false, code: "PROVIDER_OFFLINE" }),
      authorize: async () => { authorized = true; return true; }
    }),
    prepare: async () => { prepared = true; return { ok: true, payload: {} }; }
  });
  const result = await orchestrator.plan(event);
  assert.equal(result.code, "PROVIDER_OFFLINE");
  assert.equal(authorized, false);
  assert.equal(prepared, false);
});

test("Core 3 Google intents retain the existing productivity capability identity", () => {
  const googleIntents = CORE_INTENTS.filter(intent => intent.startsWith("GOOGLE_"));
  assert.ok(googleIntents.length > 0);
  for (const intent of googleIntents) {
    assert.equal(CORE3_INTENT_CAPABILITY[intent], "productivity.work_assistant", intent);
  }
});

test("Core 3 intent manifest covers every canonical service intent and runtime rejects partial registries", () => {
  assert.equal(validateCore3IntentManifest(), true);
  assert.deepEqual(Object.keys(CORE3_INTENT_CAPABILITY).sort(), [...CORE_INTENTS].sort());
  const partial = new Core3CapabilityRegistry([capability()]);
  assert.throws(() => assertCore3CapabilityCoverage(partial), /CORE3_CAPABILITY_COVERAGE_INCOMPLETE/);
});
