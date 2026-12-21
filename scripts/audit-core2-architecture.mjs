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
  const round2 = get('src/whatsapp/round2Handlers.js');
  const regression = get('src/whatsapp/regressionHandlers.js');
  const legacyRouter = get('src/lib/router.js');
  const resumeStorage = get('src/employment/resumeStorage.js');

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
    "if (greenMessage?.media?.kind === 'document')",
    "if (greenMessage?.media)",
    "sessionEngine.universalExecution?.googleOAuth",
    "new EmploymentJourneyEngine(env.DB)",
    "new JobSeekerOnboardingEngine(env.USERS_KV)",
    "new RestaurantMenuService(env?.DB)",
    "fulfillVerifiedFoodOrder({ env, restaurantOrders"
  ].filter(marker => worker.includes(marker));

  // Structured media is an explicit exception to free-text NLP, not a gate bypass.
  // Binary payloads are validated and routed to bounded destinations; only extracted
  // text (never raw bytes) may subsequently enter the natural-language intent gate.
  const structuredMediaExceptionChecks = {
    documentRouteIsExplicit: worker.includes("if (greenMessage?.media?.kind === 'document')"),
    documentExtensionAllowlist: worker.includes("!/\\.(pdf|doc|docx)$/i.test(fileName)"),
    documentUsesValidatedPrivateStorage: worker.includes('saveJobResume(env, greenMessage.media, sender)') &&
      resumeStorage.includes('function validFileSignature(bytes, extension)') &&
      resumeStorage.includes('if (!validFileSignature(bytes, extension))') &&
      resumeStorage.includes('const store = env?.RESUMES_KV') &&
      resumeStorage.includes('const MAX_RESUME_BYTES'),
    documentRouteReturnsBeforeFreeTextClassification: worker.includes("handled: 'document-saved-pending-classification'"),
    menuPhotoRequiresSetupDestination: worker.includes("if (ownerSession.restaurantMenuStep !== 'ITEMS')"),
    menuPhotoUsesDedicatedExtractor: worker.includes('extractRestaurantMenuFromImage(env, greenMessage.media)'),
    menuPhotoMimeAllowlist: worker.includes("if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType))"),
    menuPhotoTrustedHttpsHost: worker.includes("if (url.protocol !== 'https:' || !trustedHost)"),
    menuPhotoPassesExtractedTextNotBinaryToGate: worker.includes('messageText = extracted.text;')
  };
  const structuredMediaExceptionStatus = Object.values(structuredMediaExceptionChecks).every(Boolean)
    ? 'STRUCTURED_MEDIA_EXCEPTIONS_VALIDATED'
    : 'STRUCTURED_MEDIA_EXCEPTION_REVIEW_REQUIRED';

  const routerClassifier = legacyRouter.match(/export function classifyIntent[\s\S]*?^}/m)?.[0] || '';
  const intentGateChecks = {
    workerDefaultsToCoreInterpreter: worker.includes(': interpretWhatsAppWithCore'),
    workerClassifiesFreeTextBeforeDispatch: worker.includes('incomingForIntent.length > 0 &&') &&
      worker.includes('!isStoredGoogleSelection') && worker.includes('!isStateBoundSubmissionControl'),
    workerFailsClosedOnCoreFailure:
      worker.includes('if ((frontDoorAiFailure || frontDoorInterpretation?.expired === true) &&') &&
      worker.includes("handled: 'intent-gate-unavailable', status: 'SAFE_FAILURE'"),
    workerExplicitlyAccountsForStructuredMediaExceptions:
      structuredMediaExceptionStatus === 'STRUCTURED_MEDIA_EXCEPTIONS_VALIDATED',
    workerDoesNotPersistPreCoreEmploymentHydration:
      !worker.includes('await new JobSeekerOnboardingEngine(env.USERS_KV).saveOnboardingState(sender, savedEmploymentState);'),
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
    core2RuntimeEntrypointPresent: contents.has('src/core2/index.js') || contents.has('src/core2/runtime.js'),
    legacyPhraseCounts,
    intentGateChecks,
    intentGateStatus,
    structuredMediaExceptionChecks,
    structuredMediaExceptionStatus,
    workerBypassMarkers,
    workerLegacyDispatchMarkers,
    workerPreCoreDomainDispatchMarkers,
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
    workerPreCoreDomainDispatchMarkers.length > 0 || legacySessionCalls.length > 0 ||
    executionAuthorities.length > 1 || !report.core2RuntimeEntrypointPresent;
  report.status = hasLegacy ? 'MIGRATION_REQUIRED' : 'SOURCE_BOUNDARIES_CLEAR';
  return report;
}

const report = await collectCore2ArchitectureAudit();
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (process.argv.includes('--enforce') && report.status !== 'SOURCE_BOUNDARIES_CLEAR') process.exitCode = 1;
}
