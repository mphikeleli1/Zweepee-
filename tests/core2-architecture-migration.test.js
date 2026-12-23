import test from 'node:test';
import assert from 'node:assert/strict';
import { collectCore2ArchitectureAudit } from '../scripts/audit-core2-architecture.mjs';

test('Core 2.0 migration guard detects the currently reachable legacy architecture', async () => {
  const report = await collectCore2ArchitectureAudit();
  assert.ok(report.sourceFileCount > 0);
  assert.equal(report.status, 'MIGRATION_REQUIRED');
  assert.equal(report.core2RuntimeEntrypointPresent, true);
  assert.ok(report.legacyPhraseCounts.sessionEngine > 0);
  assert.ok(report.legacyPhraseCounts.round2Handlers > 0);
  assert.ok(report.legacyPhraseCounts.regressionHandlers > 0);
  assert.ok(!report.workerBypassMarkers.includes('new JobSeekerOnboardingEngine'));
  assert.ok(!report.workerBypassMarkers.includes('new EmploymentJourneyEngine'));
  assert.ok(report.workerLegacyDispatchMarkers.includes('new WhatsAppSessionEngine('));
  assert.ok(report.workerLegacyDispatchMarkers.includes('sessionEngine.handleIncomingMessage('));
  assert.ok(!report.workerLegacyDispatchMarkers.includes('new EmploymentJourneyEngine('));
  assert.ok(report.workerLegacyDispatchMarkers.includes('classifyMessage(env,'));
  assert.ok(report.workerPreCoreDomainDispatchMarkers.includes("if (greenMessage?.media?.kind === 'document')"));
  assert.ok(report.workerPreCoreDomainDispatchMarkers.includes("sessionEngine.universalExecution?.googleOAuth"));
  assert.ok(report.workerPreCoreDomainDispatchMarkers.includes("fulfillVerifiedFoodOrder({ env, restaurantOrders"));
  assert.ok(report.legacySessionCalls.length > 0);
  assert.ok(report.independentExecutionAuthorities.length > 1);
});

test('Core 2.0 source audit explicitly disclaims production deployment proof', async () => {
  const report = await collectCore2ArchitectureAudit();
  assert.ok(report.limitations.some(item => item.includes('deployed Worker version')));
});

test('Core 2.0 is the only natural-language intent gate across the audited WhatsApp boundaries', async () => {
  const report = await collectCore2ArchitectureAudit();
  assert.equal(report.intentGateStatus, 'KNOWN_INTENT_GATE_BOUNDARIES_PASS', JSON.stringify(report.intentGateChecks, null, 2));
  for (const [name, passed] of Object.entries(report.intentGateChecks)) {
    assert.equal(passed, true, name + ' must remain protected');
  }
});

test('scheduled employment submission and recovery are Core-owned and sender-fenced', async () => {
  const report = await collectCore2ArchitectureAudit();
  assert.deepEqual(report.employmentSubmissionChecks, {
    scheduledDispatcherUsesCoreRuntime: true,
    scheduledDispatcherHasDurableOwnershipFence: true,
    coreRuntimeOwnsSubmissionComposition: true,
    coreCoordinatorOwnsStateAndRecovery: true,
    leverAdapterIsProviderOnly: true,
    coreCandidateLifecycleOwnsMatchingAndProfiles: true,
    legacyEmploymentEngineFileRetired: true,
    coreOnboardingCoordinatorComposed: true,
    legacyJobOnboardingModuleRetired: true,
    candidateMatchingRemainsSeparateAndFenced: true,
    coreCoordinatorDoesNotWrapLegacyEngine: true,
    sessionEmploymentLifecycleUsesCoreOnly: true,
    sessionHasNoLegacyEmploymentEngineDependency: true
  });
});
