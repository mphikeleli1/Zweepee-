#!/usr/bin/env node
/**
 * Core 3.0 source-boundary release gate.
 * This is intentionally fail-closed until the production Worker has one
 * Core 3 entry point and all natural-language dispatch bypasses are removed.
 *
 * Run: node scripts/audit-core3-boundary.mjs
 * Enforce: node scripts/audit-core3-boundary.mjs --enforce
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = async relative => {
  try { return await readFile(path.join(ROOT, relative), "utf8"); }
  catch (_) { return ""; }
};
const count = (source, pattern) => [...source.matchAll(pattern)].length;

export async function collectCore3BoundaryAudit() {
  const [worker, session, round2, regression, router, core3, runtime, d1Store, journeyStore, executor, manifest, senderLock, inboundEvent, scheduler, approvalButton, actorRecovery] = await Promise.all([
    read("src/worker.js"),
    read("src/whatsapp/sessionEngine.js"),
    read("src/whatsapp/round2Handlers.js"),
    read("src/whatsapp/regressionHandlers.js"),
    read("src/lib/router.js"),
    read("src/core3/orchestrator.js"),
    read("src/core3/runtime.js"),
    read("src/core3/d1Store.js"),
    read("src/core3/d1JourneyStore.js"),
    read("src/core3/executor.js"),
    read("src/core3/intentManifest.js"),
    read("src/core3/senderLockPort.js"),
    read("src/core3/inboundEvent.js"),
    read("src/core3/scheduler.js"),
    read("src/core3/approvalButton.js"),
    read("src/core3/actorRecovery.js")
  ]);

  const requiredCore3Markers = {
    workerImportsCore3Runtime: /from ['"]\.\/core3\/runtime\.js['"]/.test(worker),
    workerCreatesCore3Runtime: worker.includes("createCore3Runtime("),
    workerInvokesCore3ForInbound: /core3Runtime\.handleInbound\(/.test(worker),
    workerImportsExactActorRolloutGate: worker.includes("isCore3ActorEnabled") && worker.includes("./core3/rollout.js"),
    workerBlocksCanaryBeforeLegacySession: worker.indexOf("if (isCore3ActorEnabled(sender, env?.CORE3_CANARY_ACTORS))") >= 0 &&
      worker.indexOf("if (isCore3ActorEnabled(sender, env?.CORE3_CANARY_ACTORS))") < worker.indexOf("const sessionEngine = new WhatsAppSessionEngine"),
    workerCanaryFailsClosedUntilRuntimeWired: worker.includes("CORE3_RUNTIME_NOT_READY"),
    workerCanaryGatePrecedesTypingAndMediaWork: worker.indexOf("if (isCore3ActorEnabled(sender, env?.CORE3_CANARY_ACTORS))") >= 0 &&
      worker.indexOf("if (isCore3ActorEnabled(sender, env?.CORE3_CANARY_ACTORS))") < worker.indexOf("Acknowledge receipt immediately with WhatsApp's native typing indicator") &&
      worker.indexOf("if (isCore3ActorEnabled(sender, env?.CORE3_CANARY_ACTORS))") < worker.indexOf("Voice notes: transcribe"),
    workerCanary503PreservesRetryableInboundClaim: (() => {
      const gate = worker.indexOf("if (isCore3ActorEnabled(sender, env?.CORE3_CANARY_ACTORS))");
      const end = worker.indexOf("const sessionEngine = new WhatsAppSessionEngine", gate);
      const block = gate >= 0 && end > gate ? worker.slice(gate, end) : "";
      return block.includes("failWhatsAppInboundEvent(") &&
        block.includes("inboundEventClaim?.token, true, 'CORE3_RUNTIME_NOT_READY'") &&
        !block.includes("inboundResponse(");
    })(),
    workerHasNoCore2InterpretationBridge: !worker.includes("interpretWhatsAppWithCore"),
    core3RequiresValidatedEnvelope: core3.includes("isValidatedInterpretation"),
    core3RequiresClaimOwnership: core3.includes("claims.assertOwned(event)"),
    core3RequiresCapabilityAuthorization: core3.includes("capability.authorize"),
    core3RequiresPolicyDecision: core3.includes("capability.policy"),
    core3PersistsWholePlanBeforeExecution: core3.includes("store.savePlan(event"),
    runtimeRequiresCompleteIntentCoverage: runtime.includes("assertCore3CapabilityCoverage(registry)"),
    runtimeUsesExistingSenderLock: runtime.includes("createCore3SenderLockPort(env.USER_PASSPORT_DO)"),
    senderLockChecksDurableFence: senderLock.includes("grant?.fence !== fence"),
    senderLockMatchesExistingVerifyContract: senderLock.includes('grant?.status !== "VERIFIED"') &&
      !senderLock.includes("grant?.success"),
    inboundNormalizerPreservesTypedModalities: ["VOICE_TRANSCRIPT","IMAGE_TEXT","DOCUMENT_TEXT","BUTTON","LOCATION"].every(kind => inboundEvent.includes(kind)),
    inboundNormalizerRequiresMediaProvenance: inboundEvent.includes("CORE3_MEDIA_PROVENANCE_REQUIRED"),
    runtimeUsesProductionEncryptionKey: runtime.includes("env.EXECUTION_DATA_ENCRYPTION_KEY"),
    runtimeRequiresStableIdentityHmacKey: runtime.includes("env.CORE3_IDENTITY_HMAC_KEY"),
    d1EncryptsDurablePlans: d1Store.includes("encryptInboundPayload(durablePlan, encryptionSecret)"),
    d1BindsApprovalToTaskHash: d1Store.includes("a.task_hash=?"),
    d1BindsClaimToEncryptedActor: d1Store.includes("CORE3_INBOUND_ACTOR_BINDING_FAILED"),
    d1UsesFencedOperationLeases: d1Store.includes("lease_expires_at>?"),
    d1PromotesExpiredExecutionLeases: d1Store.includes("EXECUTION_LEASE_EXPIRED"),
    executorPromotesExpiredLeasesBeforeRecovery: executor.includes("store.promoteExpiredExecutionLeases(scope)"),
    executorHasDurableOutboxDispatcher: /async dispatchPending\(/.test(executor),
    executorRequiresActorScopedRecovery: executor.includes("CORE3_OPERATION_RECOVERY_LIMIT_OR_ACTOR_SCOPE_INVALID"),
    executorRequiresSenderFenceForExecution: executor.includes("CORE3_EXECUTION_SENDER_FENCE_REQUIRED") && executor.includes("await assertOwned();\n        const result = await capability.execute"),
    d1LeasePromotionRequiresSenderFence: d1Store.includes("CORE3_RECOVERY_ACTOR_SCOPE_AND_FENCE_REQUIRED"),
    d1RebuildsOperationRequestFromSealedTask: d1Store.includes("CORE3_OPERATION_REQUEST_MUST_COME_FROM_SEALED_TASK"),
    journeyUsesVersionCompareAndSwap: journeyStore.includes("expectedVersion") && journeyStore.includes("CORE3_JOURNEY_CONCURRENT_ADVANCE"),
    executorPinsCapabilityVersion: executor.includes("capability.version !== operation.capabilityVersion"),
    executorNeverInterpretsMessages: !executor.includes("interpretInboundMessage"),
    executorHasSingleRecoveryImplementation: count(executor,/async reconcilePending\(/g) === 1,
    executorRequiresExplicitNoSideEffectProof: executor.includes("outcome.noSideEffectConfirmed === true"),
    schedulerRequiresExactApprovalForProtectedTasks: scheduler.includes("item.requiresApproval && item.approvalStatus!==\"CONSUMED\""),
    schedulerUsesDurableOutbox: scheduler.includes("executor.dispatchPending"),
    schedulerScopesLiveRequests: scheduler.includes("store.listRunnableTasks(limit,scope)") &&
      executor.includes("store.listPreparedOperations(limit, storeScope)"),
    approvalButtonRequiresExactApprovalId: approvalButton.includes("/^mrai:approve:[0-9a-f-]{36}$/"),
    approvalButtonSchedulesOriginalTaskEvent: approvalButton.includes("eventId:approval.eventId"),
    approvalButtonNeverAcceptsPlainYes: approvalButton.includes("event.message.kind!==\"BUTTON\""),
    actorRecoveryIsSenderFenced: actorRecovery.includes("await senderLocks.assertOwned(event)"),
    actorRecoveryBlocksUnknownProviderOutcomes: actorRecovery.includes("PRIOR_PROVIDER_OUTCOME_UNRESOLVED"),
    actorRecoveryDrainsReconciledOutbox: /executor\.dispatchPending\(10,\{actorId:event\.actorId,assertOwned\}\)/.test(actorRecovery),
    schedulerRequiresActorFence: scheduler.includes("CORE3_SCHEDULER_SENDER_FENCE_REQUIRED") && scheduler.includes("!scope.actorId"),
    manifestMapsAllCanonicalIntents: manifest.includes("validateCore3IntentManifest")
  };

  const legacyPhraseCounts = {
    sessionEngine: count(session, /lower\.includes\(/g),
    round2Handlers: count(round2, /lower\.includes\(/g),
    regressionHandlers: count(regression, /lower\.includes\(/g),
    legacyRouterClassifiers: count(router, /classifyIntent\s*\(/g)
  };

  const directDispatchMarkers = [
    "sessionEngine.handleIncomingMessage(",
    "new EmploymentJourneyEngine(",
    "new JobSeekerOnboardingEngine(",
    "new AgentExecutionEngine(",
    "new PersonalAgent(",
    "classifyMessage(env,"
  ].filter(marker => worker.includes(marker));

  const status = Object.values(requiredCore3Markers).every(Boolean) &&
    Object.values(legacyPhraseCounts).every(value => value === 0) &&
    directDispatchMarkers.length === 0
      ? "CORE3_AUTHORITATIVE_BOUNDARY_CLEAR"
      : "MIGRATION_REQUIRED";

  return {
    scope: "static source inspection; not deployed-runtime proof",
    status,
    requiredCore3Markers,
    legacyPhraseCounts,
    directDispatchMarkers,
    limitations: [
      "Static inspection cannot prove the deployed Worker commit or live bindings.",
      "Dynamic dispatch, provider behavior and external side effects require runtime tests.",
      "Production release still requires CI, migration validation, canary verification and rollback proof."
    ]
  };
}

const report = await collectCore3BoundaryAudit();
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (process.argv.includes("--enforce") && report.status !== "CORE3_AUTHORITATIVE_BOUNDARY_CLEAR") {
    process.exitCode = 1;
  }
}
