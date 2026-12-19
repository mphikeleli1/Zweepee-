import { prepareEmploymentOnboardingAnswer } from "../../core/adapters/employmentOnboardingJourney.js";

const ADAPTER_ID = "employment.job_seeker_onboarding";
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

function core3Question(question) {
  if (!isRecord(question) || typeof question.questionId !== "string" ||
      typeof question.text !== "string" || !isRecord(question.answerContract)) {
    throw new Error("CORE3_EMPLOYMENT_NEXT_QUESTION_INVALID");
  }
  // The existing employment adapter performs the authoritative, step-specific
  // validation. Core3's outer schema only bounds the transport value type/size.
  return {
    id: question.questionId,
    prompt: question.text,
    answerSchema: { type: "string", minLength: 1, maxLength: 1000 }
  };
}

export function createCore3EmploymentJourneyAdapter() {
  return Object.freeze({
    id: ADAPTER_ID,
    matches(journey) {
      return isRecord(journey?.data) && journey.data.adapter === ADAPTER_ID &&
        isRecord(journey.data.onboardingState);
    },
    async prepareAnswer({ actorId, journey, answer }) {
      if (!this.matches(journey)) return { ok: false, code: "EMPLOYMENT_JOURNEY_NOT_OWNED_BY_ADAPTER" };
      if (typeof answer !== "string") return { ok: false, code: "EMPLOYMENT_ANSWER_REJECTED" };
      const legacyJourney = {
        actorId: journey.actorId,
        journeyId: journey.journeyId,
        taskId: journey.taskId,
        capability: "employment.candidate",
        status: journey.status,
        version: journey.version,
        data: journey.data,
        currentQuestion: {
          questionId: journey.question.id,
          text: journey.question.prompt,
          answerContract: journey.question.answerSchema
        }
      };
      const prepared = await prepareEmploymentOnboardingAnswer({
        journey: legacyJourney, actorId, answer
      });
      if (!prepared.ok) return prepared;
      // Candidate-profile persistence and identity linking are consequential
      // D1 writes handled by the existing Core2 adapter after its CAS. Core3
      // must not mark this journey complete until an equivalent executor action
      // and reconciliation path is registered.
      if (prepared.completed === true) {
        return { ok: false, code: "EMPLOYMENT_PROFILE_SAVE_ADAPTER_NOT_REGISTERED" };
      }
      if (prepared.accepted === false) {
        return {
          ok: true, accepted: false,
          code: "EMPLOYMENT_ANSWER_NOT_ACCEPTED",
          response: prepared.nextQuestion?.text || journey.question.prompt
        };
      }
      return {
        ok: true,
        accepted: true,
        complete: false,
        nextQuestion: core3Question(prepared.nextQuestion),
        nextData: prepared.nextData,
        response: prepared.message || prepared.nextQuestion?.text || null
      };
    }
  });
}

export function createCore3JourneyAdapterResolver(adapters = [createCore3EmploymentJourneyAdapter()]) {
  if (!Array.isArray(adapters) || adapters.some(adapter =>
    !adapter || typeof adapter.matches !== "function" || typeof adapter.prepareAnswer !== "function")) {
    throw new TypeError("CORE3_JOURNEY_ADAPTERS_INVALID");
  }
  return Object.freeze({
    resolve(journey) {
      const matches = adapters.filter(adapter => adapter.matches(journey));
      if (matches.length > 1) throw new Error("CORE3_JOURNEY_ADAPTER_AMBIGUOUS");
      return matches[0] || null;
    }
  });
}
