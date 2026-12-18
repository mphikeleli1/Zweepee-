/**
 * Convert deterministic Core 2.0 outcomes into a WhatsApp-safe user reply.
 *
 * This module never executes capabilities or retries work. It only renders
 * already-recorded coordinator outcomes; provider delivery remains the
 * authenticated Worker's responsibility.
 */
const text = (value, max = 1800) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

const OUTCOME_MESSAGES = Object.freeze({
  NO_TASKS: "I couldn't tell what you'd like me to do. Could you explain it another way?",
  CLARIFICATION_REQUIRED: "I may have misunderstood. Could you say that another way?",
  EXPLAIN_PENDING_QUESTION: "You're part-way through something we saved. Here's the question we're up to:",
  STALE_MESSAGE_CLARIFICATION_REQUIRED: "Your message may be an answer to an earlier question. Please answer this one first:",
  ANSWER_ARRIVED_AFTER_QUESTION_CHANGED: "We've moved to the next question. Please answer this one:",
  INBOUND_EVENT_TASK_QUEUED: "I've saved your new request. I'll come back to it when I'm finished with the current request.",
  TASKS_CREATED: "I've received your request and saved it.",
  TASKS_CREATED_JOURNEY_PARKED: "I've saved your new request and safely paused the previous request.",
  TASKS_CREATED_JOURNEY_PARK_PENDING: "I've saved your request. I need to check where we left off on the earlier request before continuing. Nothing has been lost.",
  INBOUND_EVENT_RECOVERED: "I've restored your request and continued from where we left off."
});

const SAFE_FAILURE_MESSAGES = Object.freeze({
  CAPABILITY_ADAPTER_UNAVAILABLE: "I understand what you'd like, but this service isn't available through mrAI yet. I haven't done it.",
  CAPABILITY_INTENT_UNSUPPORTED: "I understand what you'd like, but mrAI can't do that yet. Nothing has been changed.",
  CORE_V2_DEPENDENCY_UNAVAILABLE: "mrAI can't reach the service it needs right now. Nothing has been changed. Please try again shortly.",
  INTERPRETATION_FAILED_CLOSED: "I couldn't understand your request well enough to act. Nothing has been changed. Please say it another way.",
  INBOUND_EVENT_RECOVERY_REQUIRED: "I've saved your request. I need to check what happened before trying again, so I don't repeat something that may already be done."
});

function questionText(result) {
  return text(result?.message) ||
    text(result?.question?.text) ||
    text(result?.currentQuestion?.text) ||
    text(result?.journey?.currentQuestion?.text) ||
    text(result?.startedTask?.journey?.currentQuestion?.text) ||
    text(result?.startedTask?.result?.message) ||
    text(result?.result?.message);
}

/**
 * @returns {{text:string, handled:boolean, outcome:string|null, retrySafe:boolean}}
 */
export function renderWhatsAppCoreOutcome(result) {
  const outcome = text(result?.outcome, 100) || null;
  if (!result || typeof result !== 'object') {
    return {
      text: "I couldn't check what happened to that request. Please try again shortly.",
      handled: true, outcome: null, retrySafe: true
    };
  }

  const detail = questionText(result);
  if (result.ok === true) {
    if (outcome === 'EXPLAIN_PENDING_QUESTION' && detail) {
      return { text: OUTCOME_MESSAGES[outcome] + "\n" + detail, handled: true, outcome, retrySafe: false };
    }
    if (detail && [
      'EMPLOYMENT_ONBOARDING_STARTED', 'EMPLOYMENT_ONBOARDING_ALREADY_ACTIVE',
      'PUBLIC_CLICK_COLLECT_JOURNEY_STARTED', 'PUBLIC_CLICK_COLLECT_JOURNEY_ADVANCED',
      'ANSWER_ARRIVED_AFTER_QUESTION_CHANGED', 'STALE_MESSAGE_CLARIFICATION_REQUIRED'
    ].includes(outcome)) {
      return { text: detail, handled: true, outcome, retrySafe: false };
    }
    const message = OUTCOME_MESSAGES[outcome] || detail;
    return {
      text: message || "I've received your request, but I need one more detail before I can continue.",
      handled: true, outcome, retrySafe: false
    };
  }

  const code = text(result.code, 120);
  const safeMessage = SAFE_FAILURE_MESSAGES[code] ||
    (result.retrySafe === true
      ? "Your request is safely held while I check what happened. I won't repeat an action that may already have happened."
      : "I couldn't complete that safely. I won't say it's done when I can't confirm that.");
  return {
    text: safeMessage,
    handled: true,
    outcome: code || outcome,
    retrySafe: result.retrySafe === true
  };
}
