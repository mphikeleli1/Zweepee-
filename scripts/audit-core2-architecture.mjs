#!/usr/bin/env node
/**
 * Core 2.0 architecture boundary audit.
 *
 * This is deliberately a source-level guard, not a claim of runtime proof.
 * Run: node scripts/audit-core2-architecture.mjs
 * Enforce the target boundary after migration: node scripts/audit-core2-architecture.mjs --enforce
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'src');

async function filesUnder(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(full);
    return entry.isFile() && /\.(?:js|mjs|cjs)$/.test(entry.name) ? [full] : [];
  }));
  return nested.flat();
}

function countMatches(source, regex) {
  return [...source.matchAll(regex)].length;
}

export async function collectCore2ArchitectureAudit() {
  const files = await filesUnder(SOURCE);
  const contents = new Map(await Promise.all(files.map(async file => [path.relative(ROOT, file).replaceAll('\\', '/'), await readFile(file, 'utf8')])));
  const get = name => contents.get(name) || '';
  const worker = get('src/worker.js');
  const session = get('src/whatsapp/sessionEngine.js');
  const coreRuntime = get('src/core/runtime.js');
  const guidedPublicServiceAdapter = get('src/core/adapters/guidedPublicServiceTaskAdapter.js');
  const round2 = get('src/whatsapp/round2Handlers.js');
  const regression = get('src/whatsapp/regressionHandlers.js');
  const legacyRouter = get('src/lib/router.js');

  const legacyPhraseCounts = {
    sessionEngine: countMatches(session, /lower\.includes\(/g),
    round2Handlers: countMatches(round2, /lower\.includes\(/g),
    regressionHandlers: countMatches(regression, /lower\.includes\(/g),
    legacyRouterClassifiers: countMatches(legacyRouter, /classifyIntent\s*\(/g)
  };

  const workerBypassMarkers = [
    'isDeterministicJobSearchRequest',
    'isRecognizedPublicRestaurantRequest',
    'processRound2RuleBookRequest',
    'processRegressionRuleBookRequest',
    'processHeavyweightRuleBookRequest',
    'new JobSeekerOnboardingEngine'
  ].filter(marker => worker.includes(marker));

  const legacySessionCalls = [
    'processRound2RuleBookRequest',
    'processRegressionRuleBookRequest',
    'processHeavyweightRuleBookRequest'
  ].filter(marker => session.includes(marker));

  // These are independent pre-Core execution paths in the live Worker. Keep
  // them visible in the audit: counting only phrase handlers inside the
  // session engine misses direct employment, Google and session dispatches.
  const workerLegacyDispatchMarkers = [
    'new WhatsAppSessionEngine(',
    'sessionEngine.handleIncomingMessage(',
    'new EmploymentJourneyEngine(',
    'new JobSeekerOnboardingEngine(',
    'new AgentExecutionEngine(',
    'new PersonalAgent(',
    'classifyMessage(env,'
  ].filter(marker => worker.includes(marker));

  // Domain handlers which currently execute in the Worker before a Core
  // capability adapter can own the request. These are intentionally explicit:
  // a future migration must move each path behind Core, not merely hide the
  // legacy session-engine markers.
  const workerPreCoreDomainDispatchMarkers = [
    "sessionEngine.universalExecution?.googleOAuth",
    "new EmploymentJourneyEngine(env.DB)",
    "new JobSeekerOnboardingEngine(env.USERS_KV)",
    "new RestaurantMenuService(env?.DB)",
    "fulfillVerifiedFoodOrder({ env, restaurantOrders",
    "new MCPServerAdapter(matching, p2p, a2a)",
    "new ExternalAgentInteropAdapter(matching)"
  ].filter(marker => worker.includes(marker));

  const workerPostCoreDomainDispatchMarkers = [
    "if (greenMessage?.media?.kind === 'document')",
    "if (unsupportedMedia)"
  ].filter(marker => worker.includes(marker));

  // Back-office is a required service family. Keep its legacy write paths
  // explicit until each is moved into a Core-owned typed action lifecycle.
  const backOfficeAdapter = get('src/core/adapters/businessBackOfficeReadAdapter.js');
  const legacyBackOfficeWriteMarkers = [
    'addDoc(ledger,',
    'saveLedger(this.kvUsers, waId, ledger)',
    'markPaid(ledger, ptext)',
    "action: 'SEND_DOCUMENT'",
    'clearBizProfile(this.kvUsers, waId)',
    'saveBizProfile(this.kvUsers, waId,'
  ].filter(marker => session.includes(marker));
  const legacyBackOfficePersistenceErrorsAreSwallowed =
    session.includes("console.error('[ledger] save failed'") &&
    session.includes("console.error('[bizprofile] save failed'");
  const coreBackOfficeWriteBoundaryIsReadOnly =
    backOfficeAdapter.includes("readOnly: true") &&
    backOfficeAdapter.includes("BUSINESS_BACK_OFFICE_OPERATION_NOT_YET_SUPPORTED") &&
    backOfficeAdapter.includes("return fail('BUSINESS_BACK_OFFICE_OPERATION_NOT_YET_SUPPORTED'");
  const coreFailureGateIndex = worker.indexOf('if (coreInterpretationInput.length > 0 && frontDoorAiFailure)');
  const documentDispatchIndex = worker.indexOf("if (greenMessage?.media?.kind === 'document')");
  const routerClassifier = legacyRouter.match(/export function classifyIntent[\s\S]*?^}/m)?.[0] || '';
  const intentGateChecks = {
    coreRuntimeRegistersGuidedPublicServiceAdapters:
      coreRuntime.includes('createGuidedPublicServiceTaskAdapter') &&
      guidedPublicServiceAdapter.includes('GUIDED_PUBLIC_SERVICE_PREPARATION') &&
      guidedPublicServiceAdapter.includes('externalSubmissionEnabled: false') &&
      [
        "'public.procurement': publicProcurement",
        "'services.sa_administration': publicAdministration",
        "'services.legal_navigation': publicLegalNavigation",
        "'services.health_navigation': publicHealthNavigation",
        "'business.registration': businessRegistration",
        "'travel.booking': accommodationPreparation"
      ].every(marker => coreRuntime.includes(marker)),
    workerDefaultsToCoreInterpreter: worker.includes(': interpretWhatsAppWithCore'),
    workerClassifiesEveryInboundInteractionBeforeDispatch:
      worker.includes('buildCoreInterpretationInput') &&
      worker.includes('if (coreInterpretationInput.length > 0)') &&
      worker.includes('classifyMessage(env, coreInterpretationInput') &&
      worker.includes('media: greenMessage?.media') &&
      worker.includes('unsupportedMedia') &&
      worker.includes('getMetaUnsupportedMediaType(metaMessage)') &&
      !worker.includes('if (!buttonPayload && !locationObj && incomingForIntent.length > 0 && !isStoredGoogleSelection'),
    workerFailsClosedOnCoreFailure: worker.includes('if (coreInterpretationInput.length > 0 && frontDoorAiFailure)'),
    workerTypedInteractionsFailClosedOnCoreFailure:
      worker.includes('if (coreInterpretationInput.length > 0 && frontDoorAiFailure)') &&
      !worker.includes('if (!buttonPayload && !locationObj && coreInterpretationInput.length > 0 && frontDoorAiFailure)'),
    sessionHasNoRetiredRawEscrowRelease:
      !session.includes('buyerReleaseEscrowEarly(') &&
      !session.includes("text.toLowerCase().includes('release escrow')"),
    sessionHasNoUnscopedEmployerCvIngestion:
      !session.includes('ingestEmployerForwardedCV(') &&
      !session.includes("text.toLowerCase().includes('curriculum vitae')"),
    sessionHasNoFabricatedCameraEvidenceRoute:
      !session.includes('CAMERA_EVIDENCE_RECORD') &&
      !session.includes('HASH_STAMPED_WORM_PERSISTED') &&
      !session.includes('photo proof secured and court-ready'),
    workerDoesNotPersistSessionOrCandidateStateBeforeCore:
      (() => {
        const gateIndex = worker.indexOf('const coreInterpretationInput = buildCoreInterpretationInput(');
        if (gateIndex < 0) return false;
        const preGate = worker.slice(0, gateIndex);
        return !preGate.includes('sessionEngine.saveSession(sender, s)') &&
          !preGate.includes('saveOnboardingState(sender, savedEmploymentState)');
      })(),
    workerCandidateHydrationIsNotPhraseGated:
      worker.includes('if (savedEmploymentState && env?.DB?.prepare && sender)') &&
      !worker.includes('vacanc|cv|resume)\\b/i.test(incomingForIntent)'),
    workerDocumentIntakeAfterCoreGate: documentDispatchIndex > coreFailureGateIndex &&
      worker.includes('media: greenMessage?.media') &&
      worker.includes('isCoreAuthorizedCvDocumentIntake(frontDoorInterpretation)') &&
      !worker.includes("sessionEngine.handleIncomingMessage(sender, 'hello')"),
    workerUnsupportedMediaFallbackAfterCoreGate:
      worker.indexOf("if (unsupportedMedia)") > coreFailureGateIndex,
    workerSuppliesAccountErasureJourneyContext: worker.includes("type: 'account-erasure-confirmation'") &&
      worker.includes("values: ['CONFIRM DELETE MY ACCOUNT', 'CANCEL']"),
    sessionAccountErasureRequiresCoreIntent:
      session.includes("task.intent === 'ACCOUNT_MANAGEMENT'") &&
      session.indexOf("task.intent === 'ACCOUNT_MANAGEMENT'") > session.indexOf('const gateTasks =') &&
      !session.includes("if (!buttonPayload && /^(?:delete my account|erase my data|delete all my data)"),
    sessionAccountErasureConfirmationRequiresOwnedJourney:
      session.includes("gateSession.pendingAccountErasure &&") &&
      session.includes("gateInterpretation.interpretation.active_journey_response?.is_answer === true") &&
      session.includes("journey_type === 'account-erasure-confirmation'"),
    sessionBusinessAndCvRoutesRequireCore:
      session.includes("hasCoreOperation('BUSINESS_REGISTRATION', 'REGISTER_EMPLOYER')") &&
      session.includes("hasCoreOperation('BUSINESS_REGISTRATION', 'REGISTER_RESTAURANT')") &&
      session.includes("hasCoreOperation('CV_REQUEST', 'DELETE_SAVED_CV')") &&
      session.includes("hasCoreOperation('JOB_SEEKING', 'CHECK_APPLICATION_STATUS')") &&
      session.includes("hasCoreTask('CV_REQUEST')") &&
      session.includes("coreBusinessOperation === 'CLEAR_BUSINESS_PROFILE'") &&
      session.includes("coreBusinessOperation === 'SHOW_OUTSTANDING'") &&
      session.includes("coreBusinessOperation === 'MARK_INVOICE_PAID'") &&
      session.includes("coreBusinessOperation === 'SEND_DOCUMENT'") &&
      session.includes("const readOnlyLedgerCmd = !buttonPayload && ['SHOW_OUTSTANDING', 'LIST_QUOTES', 'LIST_INVOICES', 'LIST_CUSTOMERS'].includes(coreBusinessOperation)"),
    sessionNameChangesRequireCore:
      session.includes("hasCoreOperation('PROFILE_MANAGEMENT', 'UPDATE_NAME')"),
    sessionSubmissionControlsRequireOwnedJourney:
      session.includes("activeJourneyAnswer('submission-approval')") &&
      session.includes("activeJourneyAnswer('employer-registration')") &&
      session.includes("activeJourneyAnswer('restaurant-menu-setup')"),
    sessionDocumentClassificationRequiresOwnedJourney:
      session.includes("activeJourneyAnswer('document-intake-classification')") &&
      session.includes("if (intakeSession.pendingDocumentIntake &&") &&
      !session.includes("intakeSession.pendingDocumentIntake && intakeSession.onboardingStep === 'ONBOARDING_COMPLETED'"),
    sessionTaskPlanControlsRequireOwnedJourney:
      session.includes("taskPlan?.tasks?.length && activeJourneyAnswer('multi-task-orchestration')") &&
      worker.includes("type: 'multi-task-orchestration'") &&
      worker.includes("The user has a saved multi-task plan."),
    sessionRulebookResumeRequiresCoreAnswer:
      session.includes("activeJourneyAnswer('parked-rulebook-flow')") &&
      worker.includes("type: 'parked-rulebook-flow'") &&
      session.includes("activeResponse?.journey_type === 'business-operation-clarification'"),
    workerSuppliesActiveJourneyAnswerContracts:
      worker.includes("type: 'submission-approval'") &&
      worker.includes("type: 'employer-registration'") &&
      worker.includes("type: 'restaurant-menu-setup'") &&
      worker.includes("type: 'document-intake-classification'") &&
      worker.includes("type: 'rulebook-flow'") &&
      worker.includes("type: 'parked-rulebook-flow'") &&
      worker.includes("answerContract: { type: 'free_text' }"),
    workerSessionDispatchesRequireCoreInterpretation: (() => {
      const dispatchMarker = 'sessionEngine.handleIncomingMessage(';
      const dispatches = [];
      let cursor = -1;
      while ((cursor = worker.indexOf(dispatchMarker, cursor + 1)) >= 0) dispatches.push(cursor);
      const gateIndex = worker.indexOf('if (coreInterpretationInput.length > 0 && frontDoorAiFailure)');
      const inputIndex = worker.indexOf('const coreInterpretationInput = buildCoreInterpretationInput(');
      const resumeGuardIndex = worker.indexOf('if (!buttonPayload && !locationObj && isCoreAuthorizedSavedTaskResume');
      const normalGuardIndex = worker.lastIndexOf('sessionEngine._lastAiInterpretation = { text: incomingForIntent, result: frontDoorInterpretation }');
      return dispatches.length === 2 &&
        gateIndex >= 0 && inputIndex >= 0 &&
        dispatches.every(index => index > inputIndex) &&
        dispatches[1] > gateIndex &&
        resumeGuardIndex >= 0 && resumeGuardIndex < dispatches[0] &&
        worker.includes("task.intent === 'RESUME_SAVED_TASK' && task.evidence === incomingForIntent") &&
        normalGuardIndex >= 0 && normalGuardIndex < dispatches[1] &&
        worker.includes("return { ok: false, reason: 'CORE_FRONT_DOOR_CONTEXT_MISMATCH' }");
    })(),
    workerReusesOneCoreInterpretation: worker.includes('CORE_FRONT_DOOR_CONTEXT_MISMATCH') && worker.includes('sessionEngine._lastAiInterpretation = { text: incomingForIntent, result: frontDoorInterpretation }'),
    sessionRequiresCoreDestinationForNewLegacyGuides: session.includes('if (!authorisedDestinationId) return null;'),
    sessionDoesNotResolveRawDestination: !session.includes('resolveDestination(incoming)'),
    sessionDoesNotCallRound2OrRegressionPhraseHandlers:
      !session.includes('processRound2RuleBookRequest(') && !session.includes('processRegressionRuleBookRequest('),
    sessionActiveGuideFailsClosedWithoutCoreContext:
      session.includes('activeJourney?.destinationId && (!hasMatchingClassification || !cachedJourneyIntent)'),
    sessionFlightRouteRequiresCoreTravelIntent: session.includes('if (coreTravelRequest && (lowerText.includes(\'flight\')'),
    sessionShoppingClarificationRequiresCoreShoppingIntent: session.includes('if (coreShoppingRequest && isVagueProductQuery(text))'),
    legacyRouterIsExplicitOnly:
      /return metadata\.explicitIntent \|\| null;/.test(routerClassifier) &&
      !/\.includes\(|\.startsWith\(/.test(routerClassifier),
    workerSavedTaskResumeRequiresCoreIntent:
      worker.includes("task.intent === 'RESUME_SAVED_TASK' && task.evidence === incomingForIntent") &&
      !worker.includes("if (!buttonPayload && /^(?:resume|continue)"),
    sessionSavedTaskResumeRequiresCoreIntent:
      session.includes("task.intent === 'RESUME_SAVED_TASK' && task.evidence === gateText") &&
      !session.includes("if (!buttonPayload && /^(?:resume|continue)")
  };
  const intentGateStatus = Object.values(intentGateChecks).every(Boolean)
    ? 'KNOWN_INTENT_GATE_BOUNDARIES_PASS'
    : 'KNOWN_INTENT_GATE_BYPASS_REMAINS';

  const executionAuthorities = [
    ['src/execution/index.js', /export class ExecutionService/],
    ['src/lib/executionEngine.js', /export class AgentExecutionEngine/],
    ['src/employment/journeyEngine.js', /export class EmploymentJourneyEngine/],
    ['src/whatsapp/sessionEngine.js', /export class WhatsAppSessionEngine/]
  ].filter(([file, pattern]) => pattern.test(get(file))).map(([file]) => file);

  const report = {
    scope: 'tracked JavaScript source under src/',
    sourceFileCount: files.length,
    core2RuntimeEntrypointPresent: contents.has('src/core/runtime.js'),
    workerConditionallyActivatesCore2Runtime:
      worker.includes("import { coordinateCoreWhatsAppInbound } from './core/transport/workerCoreInbound.js'") &&
      worker.includes('coordinateCoreWhatsAppInbound({') &&
      get('src/core/transport/workerCoreInbound.js').includes("import { createCoreV2Runtime } from '../runtime.js'") &&
      get('src/core/transport/workerCoreInbound.js').includes('runtime = createCoreV2Runtime({'),
    workerRoutesAllInboundThroughCore2Runtime: false,
    legacyPhraseCounts,
    intentGateChecks,
    intentGateStatus,
    workerBypassMarkers,
    workerLegacyDispatchMarkers,
    workerPreCoreDomainDispatchMarkers,
    workerPostCoreDomainDispatchMarkers,
    legacyBackOfficeWriteMarkers,
    legacyBackOfficePersistenceErrorsAreSwallowed,
    coreBackOfficeWriteBoundaryIsReadOnly,
    legacySessionCalls,
    independentExecutionAuthorities: executionAuthorities,
    status: 'LEGACY_ORCHESTRATION_REMAINS',
    limitations: [
      'Static source inspection cannot prove the deployed Worker version.',
      'Static source inspection cannot prove dynamically constructed calls or external provider behavior.',
      'Production activation requires a versioned runtime endpoint and Cloudflare deployment evidence.'
    ]
  };

  const hasLegacy = Object.values(legacyPhraseCounts).some(Boolean) ||
    workerBypassMarkers.length > 0 || workerLegacyDispatchMarkers.length > 0 ||
    workerPreCoreDomainDispatchMarkers.length > 0 || workerPostCoreDomainDispatchMarkers.length > 0 ||
    legacyBackOfficeWriteMarkers.length > 0 || legacySessionCalls.length > 0 ||
    executionAuthorities.length > 1 || !report.core2RuntimeEntrypointPresent;
  report.status = hasLegacy ? 'MIGRATION_REQUIRED' : 'SOURCE_BOUNDARIES_CLEAR';
  return report;
}

const report = await collectCore2ArchitectureAudit();
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (process.argv.includes('--enforce') && report.status !== 'SOURCE_BOUNDARIES_CLEAR') process.exitCode = 1;
}
