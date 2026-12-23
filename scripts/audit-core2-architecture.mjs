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

  // Resolve every relative JavaScript import against the tracked source tree.
  // This catches dangling imports left behind when a legacy module is retired.
  const sourcePaths = new Set(contents.keys());
  const missingRelativeSourceImports = [];
  for (const [file, source] of contents) {
    const importPattern = /(?:^|\n)\s*(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    for (const match of source.matchAll(importPattern)) {
      const specifier = match[1] || match[2];
      if (!specifier?.startsWith('.')) continue;
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      const candidates = /\\.(?:js|mjs|cjs|json)$/.test(resolved)
        ? [resolved]
        : [resolved, `${resolved}.js`, `${resolved}.mjs`, `${resolved}.cjs`,
          `${resolved}/index.js`, `${resolved}/index.mjs`];
      if (!candidates.some(candidate => sourcePaths.has(candidate))) {
        missingRelativeSourceImports.push({ file, specifier });
      }
    }
  }
  const worker = get('src/worker.js');
  const employmentDispatchTask = worker.match(/const employment_dispatchTask = await runScheduledTask\([\s\S]*?\n    tasks\.push\(employment_dispatchTask\);/)?.[0] || '';
  const employmentMatchRefreshTask = worker.match(/const employment_match_refreshTask = await runScheduledTask\([\s\S]*?\n    tasks\.push\(employment_match_refreshTask\);/)?.[0] || '';
const personalAgent = get('src/agents/personalAgent.js');
  const continuityPolicy = get('src/core/compatibility/legacyStateContinuityPolicy.js');
  const session = get('src/whatsapp/sessionEngine.js');
  const round2 = get('src/whatsapp/round2Handlers.js');
  const regression = get('src/whatsapp/regressionHandlers.js');
  const legacyRouter = get('src/lib/router.js');
  const coreBridgeFactory = get('src/core/transport/workerCoreBridgeFactory.js');
  const coreWhatsAppBridge = get('src/core/transport/whatsappCoreBridge.js');
  const coreRuntime = get('src/core/runtime.js');
const coreEmploymentAdapter = get('src/core/adapters/employmentTaskAdapter.js');
  const candidateCvReviewAdapter = get('src/core/transport/candidateCvReviewButtonAdapter.js');
  const employmentJourney = get('src/core/adapters/employmentCandidateJourneyCoordinator.js');
  const employmentSubmissionCoordinator = get('src/core/adapters/employmentApplicationSubmissionCoordinator.js');
  const applicationPackJourney = get('src/core/adapters/applicationPackJourney.js');
  const leverApplicationAdapter = get('src/employment/leverApplicationAdapter.js');
  const legacyEmploymentOnboarding = get('src/core/compatibility/legacyEmploymentOnboarding.js');
  const employmentOnboardingJourney = get('src/core/adapters/employmentOnboardingJourney.js');
  const whatsappIntentBridge = get('src/core/compatibility/whatsappIntentBridge.js');
  const legacyJourneyIdentity = get('src/core/compatibility/legacyWhatsAppJourneyIdentity.js');
  const crossDatabaseHandover = get('src/core/compatibility/crossDatabaseLegacyJourneyHandover.js');
  const candidateIdentityAdapter = get('src/core/adapters/whatsappCandidateIdentity.js');
  const intentLayer = get('src/intentLayer.js');
  const entitySchemas = get('src/core/interpretation/entitySchemas.js');
  const typedInboundCoordinator = get('src/core/transport/typedInboundCoordinator.js');
  const workerInboundBinding = get('src/core/orchestration/workerInboundEventBinding.js');
  const wranglerConfig = JSON.parse(await readFile(path.join(ROOT, 'wrangler.json'), 'utf8'));
  const d1Bindings = Array.isArray(wranglerConfig.d1_databases) ? wranglerConfig.d1_databases : [];
  const workerDbBinding = d1Bindings.find(binding => binding.binding === 'DB') || null;
  const coreDbBinding = d1Bindings.find(binding => binding.binding === 'CORE_DB') || null;
  const coreDatabaseIsolation = {
    workerDbConfigured: Boolean(workerDbBinding?.database_id),
    coreDbConfigured: Boolean(coreDbBinding?.database_id),
    separateDatabaseIds: Boolean(workerDbBinding?.database_id && coreDbBinding?.database_id &&
      workerDbBinding.database_id !== coreDbBinding.database_id),
    workerDatabaseName: workerDbBinding?.database_name || null,
    coreDatabaseName: coreDbBinding?.database_name || null,
    status: !coreDbBinding?.database_id ? 'CORE_DB_NOT_CONFIGURED' :
      !workerDbBinding?.database_id ? 'WORKER_DB_NOT_CONFIGURED' :
        workerDbBinding.database_id === coreDbBinding.database_id ? 'CORE_DB_ALIASES_WORKER_DB' : 'SEPARATE_DATABASES_CONFIGURED'
  };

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
    'new AgentExecutionEngine(',
    'new PersonalAgent(',
    'classifyMessage(env,'
  ].filter(marker => worker.includes(marker));

  // Domain handlers which currently execute in the Worker before a Core
  // capability adapter can own the request. These are intentionally explicit:
  // a future migration must move each path behind Core, not merely hide the
  // legacy session-engine markers.
  const workerPreCoreDomainDispatchMarkers = [
    "if (greenMessage?.media?.kind === 'document')",
    "if (greenMessage?.media)",
    "sessionEngine.universalExecution?.googleOAuth",
    "new RestaurantMenuService(env?.DB)",
    "fulfillVerifiedFoodOrder({ env, restaurantOrders"
  ].filter(marker => worker.includes(marker));

  const routerClassifier = legacyRouter.match(/export function classifyIntent[\s\S]*?^}/m)?.[0] || '';
  const intentGateChecks = {
    workerDefaultsToCoreInterpreter: worker.includes(': interpretWhatsAppWithCore'),
    workerClassifiesFreeTextBeforeDispatch: worker.includes('if (!buttonPayload && !locationObj && incomingForIntent.length > 0)'),
    workerFailsClosedOnCoreFailure: worker.includes('if (frontDoorAiFailure && !buttonPayload && !locationObj'),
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
    ['src/core/adapters/employmentCandidateJourneyCoordinator.js', /export class EmploymentCandidateJourneyCoordinator/],
    ['src/core/adapters/jobSeekerOnboardingCoordinator.js', /export class CoreJobSeekerOnboardingCoordinator/],
    ['src/whatsapp/sessionEngine.js', /export class WhatsAppSessionEngine/]
  ].filter(([file, pattern]) => pattern.test(get(file))).map(([file]) => file);

  const employmentHandoverChecks = {
    activeEmploymentOnboardingTransferUsesExistingConverter:
      worker.includes("import { inspectLegacyEmploymentOnboardingState }") &&
      worker.includes('inspectLegacyEmploymentOnboardingState({') &&
      worker.includes("snapshot:{ok:true,source:'job_onboard_kv'") &&
      worker.includes("employmentOnboarding:{source:'job_onboard_kv',sourceHash:imported.sourceHash}"),
    employmentCandidatePersistenceUsesVerifiedSenderPhone:
      coreBridgeFactory.includes('verifiedWhatsAppPhone:senderPhoneNumber') &&
      coreRuntime.includes('verifiedWhatsAppPhone = null') &&
      coreEmploymentAdapter.includes('resolveCandidateProfileForActor = actorId => resolveCandidateProfile(verifiedPhone || actorId)') &&
      coreEmploymentAdapter.includes('verifiedPhone:verifiedPhone || actorId') &&
      employmentOnboardingJourney.includes('journey.data?.legacySource?.verifiedPhone || verifiedPhone || actorId') &&
      legacyEmploymentOnboarding.includes('verifiedPhone,'),
    activeEmploymentTransferMatchesSingleValidatedAiEnvelope:
      legacyEmploymentOnboarding.includes('legacyWhatsAppJourneyIdentity({') &&
      legacyEmploymentOnboarding.includes('version:journeyIdentity.stateVersion') &&
      legacyEmploymentOnboarding.includes('questionId:journeyIdentity.questionId') &&
      legacyJourneyIdentity.includes('export function legacyWhatsAppJourneyIdentity') &&
      whatsappIntentBridge.includes('item.journeyId || identity.journeyId') &&
      whatsappIntentBridge.includes('item.questionId || identity.questionId') &&
      whatsappIntentBridge.includes('item.stateVersion) ? item.stateVersion : identity.stateVersion') &&
      crossDatabaseHandover.includes('coreJourney.version < 1') &&
      crossDatabaseHandover.includes('storedCoreRecord.version') &&
      crossDatabaseHandover.includes("VALUES (?,?,?,'ACTIVE',?,?,?,?)"),
    coreOwnedEmploymentQuestionIsLoadedBeforeAi:
      coreBridgeFactory.includes('async function getActiveEmploymentJourneyContext') &&
      worker.includes('coreContextBridge.getActiveEmploymentJourneyContext({') &&
      worker.includes('if (coreActiveEmploymentJourneyContext) activeJourneyContexts.push(coreActiveEmploymentJourneyContext)') &&
      worker.includes('CORE_EMPLOYMENT_JOURNEY_CONTEXT_UNAVAILABLE'),
    activeEmploymentTransferUsesOneCrossDatabaseOwnerProtocol:
      coreBridgeFactory.includes('async function readLegacyJourneyCheckpoint()') &&
      coreBridgeFactory.includes('async function handoverEmploymentJourney(input = {})') &&
      coreBridgeFactory.includes("employmentOnboarding?.source !== 'job_onboard_kv'") &&
      coreBridgeFactory.includes("checkpoint.jobOnboardingActive !== true") &&
      worker.includes('handoverBridge.readLegacyJourneyCheckpoint()') &&
      worker.includes('handoverBridge.handoverEmploymentJourney({') &&
      worker.includes("employmentOwnerState = {owner:'UNAVAILABLE'}"),
    activeEmploymentTransferBindsExactCoreInboundFingerprint:
      worker.includes("schemaVersion:'2.0'") &&
      worker.includes("content:{type:'TEXT',text:coreMessageText}") &&
      worker.includes('message:coreMessageText,payload:coreMessagePayload'),
    employmentContinuityPolicyUsesDomainRevalidation:
      continuityPolicy.includes("jobOnboardingActive: 'revalidate'") &&
      continuityPolicy.includes("parkedJobOnboarding: 'revalidate'") &&
      continuityPolicy.includes("pendingLeverQuestions: 'revalidate'") &&
      continuityPolicy.includes("pendingApplicationPack: 'revalidate'") &&
      continuityPolicy.includes("cvAwaiting: 'revalidate'"),
    bridgeOwnsCombinedHandover: coreBridgeFactory.includes('async function handoverEmploymentJourney') &&
      coreBridgeFactory.includes('async function recoverEmploymentOwnerState') &&
      coreBridgeFactory.includes('async function recoverEmploymentHandover'),
    cleanEmploymentActivationRequiresExplicitProof:
      coreBridgeFactory.includes('async function activateCoreForCleanEmploymentState') &&
      coreBridgeFactory.includes('noPendingApplicationPack:true') &&
      coreBridgeFactory.includes('noPendingEmployerQuestions:true') &&
      coreBridgeFactory.includes('noPendingCvDocuments:true'),
    workerCleanActivationChecksLegacyState:
      worker.includes('const noActiveOnboarding =') &&
      worker.includes('const noPendingApplicationPack =') &&
      worker.includes('const pendingApplicationRecord = candidateRecord ?') &&
      worker.includes('FROM employment_applications') &&
      worker.includes("UPPER(COALESCE(status,'')) NOT IN") &&
      worker.includes("'SUBMITTED','DECLINED','EXPIRED','CANCELLED'") &&
      worker.includes('const noPendingEmployerQuestions =') &&
      worker.includes('const noPendingCvDocuments =') &&
      worker.includes('activateCoreForCleanEmploymentState'),
    coreApplicationPackHasPrivateWhatsAppDelivery:
      worker.includes('const deliverCoreApplicationPack = async') &&
      worker.includes('deliverApplicationPack:deliverCoreApplicationPack') &&
      worker.includes('/employment/application-pack-download/') &&
      worker.includes('core-application-pack-download:') &&
      worker.includes('const assertDeliveryOwnership = async') &&
      worker.includes('await assertDeliveryOwnership();'),
    employmentTaskAdapterHasSingleImplementation:
      (coreEmploymentAdapter.match(/export function createEmploymentTaskAdapter/g) || []).length === 1 &&
      coreEmploymentAdapter.includes('verifiedPhone:verifiedPhone || actorId'),
    coreCandidateCvHasPrivateWhatsAppDelivery:
      worker.includes('const deliverCoreCandidateCv = async') &&
      worker.includes('deliverCandidateCv:deliverCoreCandidateCv') &&
      coreBridgeFactory.includes('  deliverCandidateCv,') &&
      coreBridgeFactory.includes('    deliverCandidateCv,') &&
      coreRuntime.includes('deliverCandidateCv') &&
      coreEmploymentAdapter.includes('deliverCandidateCv({') &&
      coreEmploymentAdapter.includes('CANDIDATE_CV_DELIVERY_UNAVAILABLE') &&
      coreEmploymentAdapter.includes('cvSha256') &&
      coreEmploymentAdapter.includes('delivery.cvSha256 !== cvSha256') &&
      worker.includes('CANDIDATE_CV_CONTENT_VERSION_CONFLICT') &&
      worker.includes('state.cvSha256 !== cvSha256'),
    candidateCvCorrectionUsesGuardedCandidateProfileWrites:
      coreEmploymentAdapter.includes("operation === 'UPDATE_SECTION'") &&
      coreEmploymentAdapter.includes('applyCandidateCvCorrection') &&
      coreEmploymentAdapter.includes('db.batch([') &&
      coreEmploymentAdapter.includes('employment_candidate_identities') &&
      coreEmploymentAdapter.includes('mraiCvCorrectionEvents') &&
      coreEmploymentAdapter.includes('phone:nextProfile.phone ||') &&
      coreEmploymentAdapter.includes('CANDIDATE_CV_CORRECTION_DETAILS_REQUIRED') &&
      coreEmploymentAdapter.includes('CANDIDATE_CV_OLDER_REVIEW_INVALIDATION_PENDING') &&
      candidateIdentityAdapter.includes('profileUpdatedAt: Number(row.updated_at)') &&
      candidateIdentityAdapter.includes("phone: profile.phone || ('+' + phone)"),
    candidateCvCorrectionHasStructuredInterpretation:
      entitySchemas.includes("CV_REQUEST: ['operation', 'section', 'field', 'change']") &&
      intentLayer.includes('For CV_REQUEST UPDATE_SECTION') &&
      intentLayer.includes('field as exactly NAME, EMAIL, PHONE, or LOCATION'),
    candidateCvApprovalRejectsSupersededProfileRevision:
      candidateCvReviewAdapter.includes('candidateProfileUpdatedAt') &&
      candidateCvReviewAdapter.includes('CANDIDATE_CV_VERSION_SUPERSEDED') &&
      candidateCvReviewAdapter.includes('CANDIDATE_CV_CANDIDATE_BINDING_MISMATCH'),
    candidateCvApprovalUsesSharedCoreApproval:
      coreEmploymentAdapter.includes("import { createApproval } from '../policy/approvalManager.js'") &&
      coreEmploymentAdapter.includes('approvalStore, deliverApplicationPack') &&
      coreRuntime.includes('createCandidateCvReviewButtonAdapter') &&
      coreRuntime.includes('approvalStore, taskStore, assertWriteOwnership'),
    candidateCvApprovalIsExactVersionAndActorBound:
      candidateCvReviewAdapter.includes("approval.actionId !== 'candidate.cv.approve'") &&
      candidateCvReviewAdapter.includes('task.preparedActionRef.cvSha256 !== approval.payloadHash') &&
      candidateCvReviewAdapter.includes('task.preparedActionRef.cvObjectKey !== approval.targetRef') &&
      candidateCvReviewAdapter.includes('consumeApproval(approvalStore') &&
      candidateCvReviewAdapter.includes("approvalStatus:'APPROVED'") &&
      candidateCvReviewAdapter.includes('candidateApprovedCvSha256:approval.payloadHash'),
    coreApplicationPackRequiresSeparateApplicationCvApproval:
      applicationPackJourney.includes("stage === 'AWAITING_CANDIDATE_CV_APPROVAL'") &&
      applicationPackJourney.includes("match = clean(answer,100).match(/^CV APPROVED") &&
      applicationPackJourney.includes("match(/^DECLINE CV") &&
      applicationPackJourney.includes('approveApplicationPackCv({') &&
      applicationPackJourney.includes('APPLICATION_CV_APPROVAL_REQUIRED') &&
      applicationPackJourney.includes('APPLICATION_APPROVAL_CV_BINDING_INVALID') &&
      applicationPackJourney.includes('row.application_pack_sha256') &&
      applicationPackJourney.includes('applicationCvDocuments?.[data.applicationRef]?.sha256 !== cvApproval.sha256') &&
      applicationPackJourney.includes('verifyStoredApplicationCvArtifact(resumesStore,cvArtifact)') &&
      applicationPackJourney.includes('APPLICATION_CV_ARTIFACT_HASH_MISMATCH') &&
      applicationPackJourney.includes('APPLICATION_CV_APPROVAL_PROFILE_SUPERSEDED') &&
      applicationPackJourney.includes('APPLICATION_APPROVAL_PROFILE_SUPERSEDED') &&
      applicationPackJourney.includes('APPLICATION_PACK_REVIEW_PROFILE_SUPERSEDED') &&
      applicationPackJourney.includes('profileRevisionRequired:true') &&
      employmentJourney.includes('profileRevisionRequired === true') &&
      employmentJourney.includes('candidate_updated_at') &&
      employmentJourney.includes('c.updated_at = ?') &&
      employmentJourney.includes('CANDIDATE_PROFILE_CHANGED') &&
      applicationPackJourney.includes('engine.approveApplication(candidateProfile.phone || actorId,data.applicationRef,approvedSnapshot)') &&
      worker.includes('APPLICATION_ARTIFACT_HASH_MISMATCH') &&
      worker.includes('actualSha256 !== record.sha256') &&
      worker.includes('actualSha256 !== artifact.sha256') &&
      worker.includes('sha256:artifact.sha256,sizeBytes:artifact.sizeBytes'),
    employerApplicationApprovalBindsExactCvFileHash:
      worker.includes('approvedCvSha256 =') &&
      worker.includes('sha256: approvedCvSha256') &&
      worker.includes('cvSha256: record.cvApprovedSha256') &&
      worker.includes("record.cvApprovedSha256 || ''") &&
      employmentJourney.includes("approvedSnapshot.cvSha256 || ''") &&
      employmentJourney.includes("applicationCvDocuments?.[ref]?.sha256 !== approvedSnapshot.cvSha256") &&
      employmentJourney.includes("applicationCvDocuments?.[row.application_ref]?.sha256 !== approvedSnapshot.cvSha256") &&
      leverApplicationAdapter.includes('CANDIDATE_DOCUMENT_HASH_REQUIRED') &&
      leverApplicationAdapter.includes('CANDIDATE_DOCUMENT_HASH_MISMATCH') &&
      leverApplicationAdapter.includes('actualSha256 !== document.sha256'),
    candidateCvApprovalRequiresLiveSenderFence:
      candidateCvReviewAdapter.includes("typeof assertWriteOwnership !== 'function'") &&
      candidateCvReviewAdapter.includes('Revalidate the sender fence after all lookups') &&
      candidateCvReviewAdapter.includes("fail('WHATSAPP_SENDER_OWNERSHIP_LOST',{retrySafe:true})"),
    candidateCvReviewButtonDeliveryIsFencedAndNoBlindRetry:
      worker.includes('const deliverCoreCandidateCvReviewButton = async') &&
      worker.includes('reviewButtonStatus = \'SENDING\'') &&
      worker.includes('reviewButtonStatus = \'UNCERTAIN\'') &&
      worker.includes('reviewButtonStatus = \'SENT\'') &&
      worker.includes('await assertReviewDeliveryOwnership()') &&
      worker.includes('deliverCandidateCvReviewButton,'),
    candidateCvApprovalConfirmationUsesCoreOutbox:
      coreBridgeFactory.includes('candidate-cv-approved:') &&
      coreBridgeFactory.includes('CANDIDATE_CV_APPROVAL_RECOVERED') &&
      coreBridgeFactory.includes('responseDispatcher.deliverPending(identity.actorId'),
    durableObjectCommitIsReplaySafe: personalAgent.includes("current.owner === 'CORE' && current.actorId === actorId") &&
      personalAgent.includes("replay: true"),
    pendingEmploymentReviewStateRequiresDomainReview:
      continuityPolicy.includes("pendingLeverQuestions: 'revalidate'") &&
      continuityPolicy.includes("cvAwaiting: 'revalidate'") &&
      coreBridgeFactory.includes('pendingValue(checkpoint.pendingLeverQuestions)') &&
      coreBridgeFactory.includes('pendingValue(checkpoint.cvAwaiting)'),
    coreOwnedEmploymentRequiresCoreIngress: worker.includes("employmentOwnerState.owner === 'CORE'") &&
      worker.includes("env?.CORE_V2_WHATSAPP_ENABLED === 'true'") &&
      worker.includes("env?.CORE_DB?.prepare"),
    productionCoreIngressRespectsLegacyEmploymentOwner:
      worker.includes("(!coreHandoffEmploymentTask || employmentOwnerState.owner === 'CORE')"),
    pendingEmploymentHandoverRecoversOnNextOwnedRequest:
      worker.includes("recoverEmploymentOwnerState(Date.now())") &&
      worker.includes("['TRANSFER_PENDING','CORE'].includes(employmentOwnerState.owner)"),
    legacyEmploymentWritesRequireLegacyOwner:
      worker.includes("employmentOwnerState.owner === 'LEGACY' &&") &&
      worker.includes('const employment = employmentCoreRuntime.employmentCandidateJourney') &&
      !worker.includes('new EmploymentJourneyEngine('),
    employmentDomainDataUsesSingleFencedLegacyBoundary:
      coreRuntime.includes('const employmentDomainDb = fencedLegacyStateDb || db') &&
      coreRuntime.includes('db:employmentDomainDb')
  };

  const employmentSubmissionChecks = {
    scheduledDispatcherUsesCoreRuntime:
      employmentDispatchTask.includes('createCoreV2Runtime({') &&
      employmentDispatchTask.includes('dispatchEmploymentApplications(') &&
      !employmentDispatchTask.includes('new EmploymentJourneyEngine(') &&
      !employmentDispatchTask.includes('dispatchQueuedWork('),
    scheduledDispatcherHasDurableOwnershipFence:
      employmentDispatchTask.includes('new IdempotencyManager(env.DB, env.SESSIONS_KV)') &&
      employmentDispatchTask.includes('assertLeaseOwnership') &&
      employmentDispatchTask.includes('lease.assertOwned(leaseKey)') &&
      employmentDispatchTask.includes('lease.complete(leaseKey'),
    coreRuntimeOwnsSubmissionComposition:
      coreRuntime.includes('createEmploymentApplicationSubmissionCoordinator') &&
      coreRuntime.includes('dispatchEmploymentApplications(input = {})') &&
      coreRuntime.includes('db:fencedLegacyStateDb'),
    coreCoordinatorOwnsStateAndRecovery:
      employmentSubmissionCoordinator.includes('async function reconcileStaleSubmissions') &&
      employmentSubmissionCoordinator.includes('async function dispatch(') &&
      employmentSubmissionCoordinator.includes("toStatus:'SUBMISSION_UNCERTAIN'") &&
      employmentSubmissionCoordinator.includes('approved_snapshot_hash') &&
      employmentSubmissionCoordinator.includes('await fence()') &&
      employmentSubmissionCoordinator.includes('provider.submitApplication('),
    leverAdapterIsProviderOnly:
      leverApplicationAdapter.includes('async submitApplication(') &&
      !leverApplicationAdapter.includes('employment_applications') &&
      !leverApplicationAdapter.includes('UPDATE employment_') &&
      !leverApplicationAdapter.includes('db.prepare('),
    coreCandidateLifecycleOwnsMatchingAndProfiles:
      employmentJourney.includes('async refreshAuthorisedCampaigns(') &&
      employmentJourney.includes('async upsertCandidate(') &&
      employmentJourney.includes('async updateCandidateProfile(') &&
      employmentJourney.includes('async saveCandidateApplicationAnswer('),
    legacyEmploymentEngineFileRetired:
      !contents.has('src/employment/journeyEngine.js') &&
      !contents.has('src/employment/jobOnboarding.js') &&
      !worker.includes('EmploymentJourneyEngine') && !session.includes('EmploymentJourneyEngine') &&
      !worker.includes('JobSeekerOnboardingEngine') && !session.includes('JobSeekerOnboardingEngine'),
    coreOnboardingCoordinatorComposed:
      coreRuntime.includes('createOwnershipGuardedKV(env.USERS_KV, assertWriteOwnership)') &&
      coreRuntime.includes('new CoreJobSeekerOnboardingCoordinator(guardedEmploymentUsersKv)') &&
      coreRuntime.includes('jobSeekerOnboarding,'),
    legacyJobOnboardingModuleRetired:
      !contents.has('src/employment/jobOnboarding.js') &&
      !worker.includes("from './employment/jobOnboarding.js'") &&
      !session.includes("from '../employment/jobOnboarding.js'") &&
      !employmentOnboardingJourney.includes('../../employment/jobOnboarding.js'),
    candidateMatchingRemainsSeparateAndFenced:
      employmentMatchRefreshTask.includes('refreshAuthorisedCampaigns()') &&
      employmentMatchRefreshTask.includes('createCoreV2Runtime({env,assertWriteOwnership:assertLeaseOwnership})') &&
      !employmentMatchRefreshTask.includes('dispatchQueuedWork(') &&
      !employmentMatchRefreshTask.includes('submitApplication('),
    coreCoordinatorDoesNotWrapLegacyEngine:
      !employmentSubmissionCoordinator.includes('EmploymentJourneyEngine') &&
      !employmentSubmissionCoordinator.includes('dispatchQueuedWork('),
    sessionEmploymentLifecycleUsesCoreOnly:
      session.includes('this.employmentCoordinator.dispatchEmploymentApplications(') &&
      !session.includes('this.employmentCoordinator.dispatchQueuedWork(') &&
      !session.includes('this.employmentCoordinator.approveApplication(') &&
      !session.includes('this.employmentCoordinator.declineApplication('),
    sessionHasNoLegacyEmploymentEngineDependency:
      !session.includes('EmploymentJourneyEngine') &&
      !session.includes('JobSeekerOnboardingEngine') &&
      !session.includes("employment/journeyEngine.js") &&
      !session.includes("employment/jobOnboarding.js")
  };

  const report = {
    scope: 'tracked JavaScript source under src/',
    sourceFileCount: files.length,
    missingRelativeSourceImports,
    coreDatabaseIsolation,
    core2RuntimeEntrypointPresent: contents.has('src/core/runtime.js'),
    coreBridgeFactoryImportedByWorker: /from ['\"]\.\/core\/transport\/workerCoreBridgeFactory\.js['\"]/.test(worker),
    coreBridgeFactoryImportsRuntime: /from ['\"]\.\.\/runtime\.js['\"]/.test(coreBridgeFactory),
    coreRuntimeRequiresD1IsolationAttestation: coreRuntime.includes("env?.CORE_DB_ISOLATION_CONFIRMED !== 'true'"),
    coreBridgeFactoryInstantiatesRuntime: coreBridgeFactory.includes('createCoreV2Runtime({'),
    coreBridgeFactoryImportsWhatsAppBridge: /from ['\"]\.\/whatsappCoreBridge\.js['\"]/.test(coreBridgeFactory),
    whatsappBridgeCallsCoreCoordinator: coreWhatsAppBridge.includes('runtime.coordinateInboundEnvelope({'),
    typedInboundReceivesWorkerClaim: coreRuntime.includes('envelope, eventStore, modalityAdapters, workerClaimToken, now'),
    typedInboundBindsExistingWorkerClaim: typedInboundCoordinator.includes('messageHash, workerClaimToken, message'),
    typedInboundRequiresWorkerClaim: typedInboundCoordinator.includes("WORKER_INBOUND_CLAIM_REQUIRED"),
    typedInboundRecoveryReadsDurableResult: workerInboundBinding.includes('core_prepared_result_json, core_result_json') &&
      workerInboundBinding.includes('recovery: true') &&
      workerInboundBinding.includes('replay: true'),
    typedInboundRecoveryReconcilesAdapter: typedInboundCoordinator.includes('if (claimed.recovery === true)') &&
      typedInboundCoordinator.includes('adapter.reconcile('),
    typedInboundRecoveryClaimIsValidated: typedInboundCoordinator.includes("claimed.claimed !== true") &&
      typedInboundCoordinator.includes("INBOUND_EVENT_RECOVERY_CLAIM_INVALID") &&
      workerInboundBinding.includes("claimed: true, recovery: true"),
    legacyStateReaderUsesWorkerDb: coreRuntime.includes('createLegacyStateReader(legacyStateDb)'),
    legacyFoodStoreUsesFencedWorkerDb: coreRuntime.includes('createLegacyFoodStateStore(fencedLegacyStateDb)'),
    legacyFoodStoreUnavailableWithoutFence: coreRuntime.includes('LEGACY_FOOD_WORKER_DB_OR_SENDER_FENCE_NOT_CONFIGURED'),
    legacyPhraseCounts,
    intentGateChecks,
    intentGateStatus,
    employmentHandoverChecks,
    employmentSubmissionChecks,
    applicationPackDecisionIsCoreOwned: !applicationPackJourney.includes('EmploymentJourneyEngine') &&
      !applicationPackJourney.includes('applicationEngine') &&
      applicationPackJourney.includes('persistCoreApplicationDecision') &&
      applicationPackJourney.includes('db.batch([transition,audit])'),
    workerBypassMarkers,
    workerLegacyDispatchMarkers,
    workerPreCoreDomainDispatchMarkers,
    legacySessionCalls,
    legacyExecutionEngineRetired: !contents.has('src/lib/executionEngine.js') && !worker.includes("from './lib/executionEngine.js'"),
    independentExecutionAuthorities: executionAuthorities,
    status: 'LEGACY_ORCHESTRATION_REMAINS',
    limitations: [
      'Static source inspection cannot prove the deployed Worker version.',
      'Static source inspection cannot prove dynamically constructed calls or external provider behavior.',
      'Production activation requires a versioned runtime endpoint and Cloudflare deployment evidence.'
    ]
  };

  const hasLegacy = coreDatabaseIsolation.status !== 'SEPARATE_DATABASES_CONFIGURED' ||
    missingRelativeSourceImports.length > 0 ||
    Object.values(legacyPhraseCounts).some(Boolean) ||
    workerBypassMarkers.length > 0 || workerLegacyDispatchMarkers.length > 0 ||
    workerPreCoreDomainDispatchMarkers.length > 0 || legacySessionCalls.length > 0 ||
    executionAuthorities.length > 1 || !report.core2RuntimeEntrypointPresent ||
    !report.coreBridgeFactoryImportedByWorker || !report.coreBridgeFactoryImportsRuntime ||
    !report.coreBridgeFactoryInstantiatesRuntime || !report.coreBridgeFactoryImportsWhatsAppBridge ||
    !report.whatsappBridgeCallsCoreCoordinator || !report.typedInboundReceivesWorkerClaim ||
    !report.typedInboundBindsExistingWorkerClaim || !report.typedInboundRequiresWorkerClaim ||
    !report.typedInboundRecoveryReadsDurableResult || !report.typedInboundRecoveryReconcilesAdapter ||
    !report.typedInboundRecoveryClaimIsValidated ||
    !report.legacyExecutionEngineRetired || !report.applicationPackDecisionIsCoreOwned ||
    !Object.values(employmentSubmissionChecks).every(Boolean) || !report.legacyStateReaderUsesWorkerDb ||
    !report.legacyFoodStoreUsesFencedWorkerDb || !report.legacyFoodStoreUnavailableWithoutFence;
  report.status = hasLegacy ? 'MIGRATION_REQUIRED' : 'SOURCE_BOUNDARIES_CLEAR';
  return report;
}

const report = await collectCore2ArchitectureAudit();
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (process.argv.includes('--enforce') && report.status !== 'SOURCE_BOUNDARIES_CLEAR') process.exitCode = 1;
}
