import {
  ACTIVE_EMPLOYMENT_STEPS,
  getActiveEmploymentQuestion,
  getJobSeekerAnswerContract
} from '../../employment/jobOnboarding.js';

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const PROVIDERS = new Set(['GREEN_API', 'META_WEBHOOK']);
const fail = (code, extra = {}) => ({ ok: false, code, migrationReady: false, ...extra });
const UNSUPPORTED_STEPS = new Set([
  'AWAITING_CV_UPLOAD',
  'AWAITING_CV_CONFIRMATION',
  'AWAITING_CV_PROFILE_CONFIRMATION',
  'EDUCATION_UPDATE',
  'CV_REPAIR_TARGET_ROLE',
  'CV_REPAIR_EXPERIENCE_SKILLS'
]);

async function sha256(value) {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Read-only conversion of the separate job_onboard:<WhatsApp actor> KV record.
 *
 * This deliberately prepares a Core journey input without writing either KV
 * or D1. KV has no compare-and-swap primitive, so a read-only snapshot cannot
 * prove exclusive ownership or safely complete a live handover.
 */
export async function inspectLegacyEmploymentOnboardingState({
  snapshot,
  identity,
  taskId
} = {}) {
  if (!snapshot?.ok || snapshot.source !== 'job_onboard_kv' ||
      typeof snapshot.rawValue !== 'string' || !snapshot.rawValue ||
      snapshot.rawValue.length > 256_000 ||
      typeof identity.senderAddress !== 'string' ||
      snapshot.key !== 'job_onboard:' + identity.senderAddress ||
      typeof identity?.actorId !== 'string' || !ID.test(identity.actorId) ||
      identity.verified !== true || identity.channel !== 'WHATSAPP' ||
      !PROVIDERS.has(identity.provider) ||
      typeof identity.identityVersion !== 'string' || !identity.identityVersion ||
      typeof taskId !== 'string' || !ID.test(taskId)) {
    return fail('LEGACY_EMPLOYMENT_SNAPSHOT_REQUIRED');
  }

  let state;
  try { state = JSON.parse(snapshot.rawValue); }
  catch (_) { return fail('LEGACY_EMPLOYMENT_STATE_INVALID'); }
  if (!isRecord(state) || typeof state.step !== 'string' ||
      !isRecord(state.data) || !ACTIVE_EMPLOYMENT_STEPS.includes(state.step)) {
    return fail('LEGACY_EMPLOYMENT_STATE_INVALID');
  }
  if (state.isPaused === true) return fail('LEGACY_EMPLOYMENT_PAUSED_REQUIRES_REVIEW');
  if (UNSUPPORTED_STEPS.has(state.step) || state.step === 'COMPLETED') {
    return fail('LEGACY_EMPLOYMENT_STEP_REQUIRES_DOMAIN_REVIEW', { step: state.step });
  }

  const verifiedPhone = identity.senderAddress.replace(/@c\\.us$/,'');
  if (!/^\\d{7,15}$/.test(verifiedPhone)) return fail('LEGACY_EMPLOYMENT_SENDER_PHONE_INVALID');

  const questionText = getActiveEmploymentQuestion(state);
  const contract = getJobSeekerAnswerContract(state.step);
  if (typeof questionText !== 'string' || !questionText.trim() ||
      !isRecord(contract) || !['free_text', 'choice'].includes(contract.type) ||
      (contract.type === 'choice' &&
       (!Array.isArray(contract.values) || !contract.values.length ||
        !contract.values.every((item) => typeof item === 'string' && item)))) {
    return fail('LEGACY_EMPLOYMENT_QUESTION_UNSUPPORTED', { step: state.step });
  }

  let sourceHash;
  try { sourceHash = await sha256(snapshot.rawValue); }
  catch (_) { return fail('LEGACY_EMPLOYMENT_HASH_UNAVAILABLE'); }
  if (!sourceHash) return fail('LEGACY_EMPLOYMENT_HASH_UNAVAILABLE');

  const onboardingState = structuredClone(state);
  const questionId = state.step === 'WORK_HISTORY_INTERVIEW'
    ? 'employment:WORK_HISTORY_INTERVIEW:' +
      String(state.data.workHistoryInterview?.index || 0) + ':' +
      String(state.data.workHistoryInterview?.questions?.[state.data.workHistoryInterview?.index || 0]?.field || 'question')
    : 'employment:' + state.step;

  return Object.freeze({
    ok: true,
    outcome: 'LEGACY_EMPLOYMENT_IMPORT_PREPARED',
    source: 'job_onboard_kv',
    sourceHash,
    actorId: identity.actorId,
    taskId,
    journeyInput: Object.freeze({
      actorId: identity.actorId,
      journeyId: 'employment-' + taskId,
      taskId,
      capability: 'employment.candidate',
      currentQuestion: Object.freeze({
        questionId,
        text: questionText,
        answerContract: structuredClone(contract)
      }),
      data: Object.freeze({
        adapter: 'employment.job_seeker_onboarding',
        onboardingState,
        legacySource: Object.freeze({
          source: 'job_onboard_kv',
          sourceHash,
          provider: identity.provider,
          identityVersion: identity.identityVersion,
          verifiedPhone,
          step: state.step
        })
      })
    }),
    writesPerformed: false,
    migrationReady: false
  });
}
