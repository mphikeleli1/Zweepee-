import test from 'node:test';
import assert from 'node:assert/strict';
import { collectCore2ArchitectureAudit } from '../scripts/audit-core2-architecture.mjs';

test('Core 2.0 migration guard detects the currently reachable legacy architecture', async () => {
  const report = await collectCore2ArchitectureAudit();
  assert.ok(report.sourceFileCount > 0);
  assert.equal(report.status, 'MIGRATION_REQUIRED');
  assert.equal(report.core2RuntimeEntrypointPresent, true);
  assert.equal(report.workerConditionallyActivatesCore2Runtime, true);
  assert.equal(report.workerRoutesAllInboundThroughCore2Runtime, false);
  assert.ok(report.legacyPhraseCounts.sessionEngine > 0);
  assert.ok(report.legacyPhraseCounts.round2Handlers > 0);
  assert.ok(report.legacyPhraseCounts.regressionHandlers > 0);
  assert.ok(report.workerBypassMarkers.includes('new JobSeekerOnboardingEngine'));
  assert.ok(report.workerLegacyDispatchMarkers.includes('new WhatsAppSessionEngine('));
  assert.ok(report.workerLegacyDispatchMarkers.includes('sessionEngine.handleIncomingMessage('));
  assert.ok(report.workerLegacyDispatchMarkers.includes('new EmploymentJourneyEngine('));
  assert.ok(report.workerLegacyDispatchMarkers.includes('classifyMessage(env,'));
  assert.ok(report.workerPostCoreDomainDispatchMarkers.includes("if (greenMessage?.media?.kind === 'document')"));
  assert.ok(report.workerPreCoreDomainDispatchMarkers.includes("sessionEngine.universalExecution?.googleOAuth"));
  assert.ok(report.workerPreCoreDomainDispatchMarkers.includes("fulfillVerifiedFoodOrder({ env, restaurantOrders"));
  assert.ok(report.workerPreCoreDomainDispatchMarkers.includes("new MCPServerAdapter(matching, p2p, a2a)"));
  assert.ok(report.workerPreCoreDomainDispatchMarkers.includes("new ExternalAgentInteropAdapter(matching)"));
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
  assert.equal(report.intentGateChecks.coreRuntimeRegistersGuidedPublicServiceAdapters, true,
    'source-backed public-service journeys must be registered as real Core task adapters');
  assert.equal(report.intentGateChecks.workerClassifiesEveryInboundInteractionBeforeDispatch, true);
  assert.equal(report.intentGateChecks.workerFailsClosedOnCoreFailure, true);
  assert.equal(report.intentGateChecks.workerTypedInteractionsFailClosedOnCoreFailure, true,
    'button and location messages must not bypass the Core failure gate');
  assert.equal(report.intentGateChecks.sessionHasNoRetiredRawEscrowRelease, true,
    'retired escrow release must not be reachable from raw text or stale buttons');
  assert.equal(report.intentGateChecks.sessionHasNoUnscopedEmployerCvIngestion, true,
    'employer CV ingestion must not bypass the candidate-first service boundary');
  assert.equal(report.intentGateChecks.sessionHasNoFabricatedCameraEvidenceRoute, true,
    'photo evidence must never be represented as stored or court-ready without a real pipeline');
  assert.equal(report.intentGateChecks.workerDoesNotPersistSessionOrCandidateStateBeforeCore, true);
  assert.equal(report.intentGateChecks.workerCandidateHydrationIsNotPhraseGated, true);
  assert.equal(report.intentGateChecks.workerDocumentIntakeAfterCoreGate, true);
  assert.equal(report.intentGateChecks.workerSessionDispatchesRequireCoreInterpretation, true);
  assert.equal(report.intentGateChecks.workerUnsupportedMediaFallbackAfterCoreGate, true);
  assert.equal(report.intentGateChecks.workerSuppliesAccountErasureJourneyContext, true);
  assert.equal(report.intentGateChecks.sessionAccountErasureRequiresCoreIntent, true);
  assert.equal(report.intentGateChecks.sessionAccountErasureConfirmationRequiresOwnedJourney, true);
  assert.equal(report.intentGateChecks.sessionBusinessAndCvRoutesRequireCore, true);
  assert.equal(report.intentGateChecks.sessionNameChangesRequireCore, true);
  assert.equal(report.intentGateChecks.sessionSubmissionControlsRequireOwnedJourney, true);
  assert.equal(report.intentGateChecks.sessionDocumentClassificationRequiresOwnedJourney, true);
  assert.equal(report.intentGateChecks.sessionTaskPlanControlsRequireOwnedJourney, true);
  assert.equal(report.intentGateChecks.sessionRulebookResumeRequiresCoreAnswer, true);
  assert.equal(report.intentGateChecks.workerSuppliesActiveJourneyAnswerContracts, true);
  assert.ok(report.workerPostCoreDomainDispatchMarkers.includes("if (unsupportedMedia)"));
  for (const [name, passed] of Object.entries(report.intentGateChecks)) {
    assert.equal(passed, true, name + ' must remain protected');
  }
});


test('Core 2.0 architecture audit keeps every legacy back-office write visible until migrated', async () => {
  const report = await collectCore2ArchitectureAudit();
  assert.deepEqual(report.legacyBackOfficeWriteMarkers.sort(), [
    'addDoc(ledger,',
    'clearBizProfile(this.kvUsers, waId)',
    'markPaid(ledger, ptext)',
    "action: 'SEND_DOCUMENT'",
    'saveBizProfile(this.kvUsers, waId,',
    'saveLedger(this.kvUsers, waId, ledger)'
  ].sort());
  assert.equal(report.legacyBackOfficePersistenceErrorsAreSwallowed, true,
    'invoice/profile persistence error handling remains a migration blocker');
  assert.equal(report.coreBackOfficeWriteBoundaryIsReadOnly, true,
    'the Core business adapter must not expose writes before their approval/execution migration');
});
