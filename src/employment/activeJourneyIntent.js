export function classifyActiveJourneyMessage(interpretation) {
  if (!interpretation || !Array.isArray(interpretation.tasks)) return 'UNCLASSIFIED';
  const tasks = interpretation.tasks.filter(task => Number(task?.confidence || 0) >= 0.6);
  const hasSeparateTask = tasks.some(task => !['OTHER', 'SMALL_TALK_GREETING'].includes(task.intent));
  if (hasSeparateTask) return 'INTERRUPT';
  const response = interpretation.active_journey_response || {};
  if (response.is_answer === true && tasks.length === 0) return 'ANSWER';
  if (response.is_help_request === true && response.is_answer !== true && tasks.length === 0) return 'HELP';
  return 'CLARIFY';
}

export function getPendingApplicationPackQuestionContext(record, applicationRef) {
  const questionNumber = Number(record?.awaitingCorrectionIndex || record?.awaitingQuestionIndex || 0);
  const question = questionNumber > 0
    ? record?.pack?.screeningAnswers?.[questionNumber - 1] : null;
  if (!question) return null;
  return {
    applicationRef: String(applicationRef || '').toUpperCase(),
    mode: record.awaitingCorrectionIndex ? 'correction' : 'screening',
    currentQuestion: question.question || question.label || 'Employer screening question',
    step: questionNumber - 1
  };
}

export function hasSeparateClassifiedTask(tasks) {
  return Array.isArray(tasks) && tasks.some(task =>
    Number(task?.confidence || 0) >= 0.6 &&
    !['OTHER', 'SMALL_TALK_GREETING'].includes(task.intent)
  );
}

export function shouldUseJobSearchFailureFallback(isJobSearchRequest, employmentReply, tasks) {
  return isJobSearchRequest === true && !employmentReply && !hasSeparateClassifiedTask(tasks);
}

export function getActiveCvReviewQueueContext(queue, currentQuestion) {
  if (queue?.status !== 'ACTIVE' || !Array.isArray(queue.items)) return null;
  const step = Number(queue.index || 0);
  if (!Number.isInteger(step) || step < 0 || step >= queue.items.length) return null;
  return {
    type: 'employment-cv-review-clarification',
    currentQuestion: String(currentQuestion || 'CV clarification question'),
    step,
    awaitingEdit: queue.awaitingEdit === true
  };
}

export function getSessionStateJourneyContext(session) {
  if (!session || typeof session !== 'object') return null;
  if (session.step && session.step !== 'STATE_IDLE') {
    const step = String(session.step);
    const questions = {
      AWAITING_NEW_ADDRESS: 'Please provide the full delivery address, including street or building, suburb and city.',
      AWAITING_P2P_LISTING_DETAILS: 'Please provide the item name, asking price in Rand and category for the listing draft.',
      STATE_CART_REVIEW: 'The customer is reviewing the current basket and may add items or proceed to delivery.',
      STATE_AWAITING_APPROVAL: 'A specific checkout preview is waiting for explicit approval. A new natural-language task is not approval.',
      STATE_AWAITING_RESTAURANT: 'An order request is waiting for the restaurant to accept or reject it. No payment has been taken.',
      AWAITING_PROACTIVE_CLARIFICATION: `Please clarify the exact item or model requested: ${String(session.vagueQuery || 'the selected item')}.`,
      AWAITING_CAMERA_CAPTURE: 'Please send the requested camera photo or image for the current task.'
    };
    return {
      type: 'whatsapp-session-step',
      step,
      currentQuestion: questions[step] || `The current WhatsApp task is at step ${step}. Determine whether the message answers that step or starts a separate task.`,
      hasCart: Array.isArray(session.cart) && session.cart.length > 0,
      hasPendingOrder: Boolean(session.restaurantOrderId)
    };
  }
  if (session.businessStep) {
    const step = String(session.businessStep);
    const questions = {
      AWAITING_BIZ_NAME: 'What is the business name?',
      AWAITING_BIZ_SERVICES: 'What main products or services does the business offer?'
    };
    return {
      type: 'business-agent-setup',
      step,
      currentQuestion: questions[step] || `The business-agent setup is waiting at step ${step}.`
    };
  }
  if (session.pendingCompositeText) {
    return { type: 'pending-message-composition', step: 'awaiting-continuation', currentQuestion: 'A saved message composition is awaiting its next step.' };
  }
  if (session.parkedHeavyweightJourney?.destinationId) {
    return {
      type: 'paused-rulebook-preparation',
      destination: session.parkedHeavyweightJourney.destinationLabel || session.parkedHeavyweightJourney.destinationId,
      step: session.parkedHeavyweightJourney.stepIndex || 0,
      knownFields: Object.keys(session.parkedHeavyweightJourney.answers || {})
    };
  }
  if (session.parkedFlow?.rb) {
    return {
      type: 'paused-rulebook-flow',
      ruleBook: session.parkedFlow.rb,
      step: session.parkedFlow.step || 0,
      knownFields: Object.keys(session.parkedFlow.answers || {})
    };
  }
  if (session.parkedJobOnboarding) {
    return { type: 'paused-employment-onboarding', step: 'PAUSED', currentQuestion: 'A saved job-seeker profile journey is paused and must not be overwritten.' };
  }
  return null;
}

/**
 * A default STATE_IDLE session and an empty cart are not active journeys.
 * Empty/null checkpoint fields must not cause ordinary messages to be parked.
 */
export function hasActiveSessionJourney(session, fields = []) {
  if (!session || typeof session !== 'object' || !Array.isArray(fields)) return false;
  return fields.some((field) => {
    const value = session[field];
    if (field === 'step') return typeof value === 'string' && value.trim() !== '' && value !== 'STATE_IDLE';
    if (field === 'cart') return Array.isArray(value) && value.length > 0;
    if (value === null || value === undefined || value === false || value === '') return false;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'object') return Object.keys(value).length > 0;
    return true;
  });
}


/**
 * Only bypass interruption for controls that are valid in the current session.
 * Bare approval words are meaningful only while a Workspace preview is pending.
 */
export function isActiveSessionApprovalControl(text, session) {
  const command = String(text || '').trim();
  if (/^(?:cancel task|resume task \d{1,2})[.! ]*$/i.test(command)) return true;
  const awaitingCheckoutApproval = session?.step === 'STATE_AWAITING_APPROVAL';
  return (!!session?.pendingUniversalExecution || awaitingCheckoutApproval) &&
    /^(?:yes|approve|send it|no|cancel|stop)[.! ]*$/i.test(command);
}


/**
 * A separately classified task must interrupt even if the classifier also
 * recognises an answer to the current question in the same message.
 */
export function shouldParkForClassifiedTask(interpretation) {
  return hasSeparateClassifiedTask(interpretation?.tasks);
}


export const MAX_PARKED_SESSION_JOURNEYS = 5;

/** Never silently discard an older saved journey when the checkpoint queue is full. */
export function canParkSessionJourney(parkedJourneys) {
  const count = Array.isArray(parkedJourneys) ? parkedJourneys.length : 0;
  return count < MAX_PARKED_SESSION_JOURNEYS;
}


/** Exact, typed references are routed to Sentinel before profile-question handlers. */
export function isSentinelReferenceApprovalCommand(text) {
  return /^(?:yes|approve|send it|no|decline|cancel)\s+(?:MR|INV|QUO|CALL)-[A-Z0-9-]+[.! ]*$/i.test(String(text || '').trim());
}


/** Bare approval words are decisions only when a Sentinel approval is pending. */
export function isSentinelGenericApprovalCommand(text) {
  return /^(?:yes|y|approve|send it|no|n|nope|decline|cancel|stop)[.! ]*$/i.test(String(text || '').trim());
}
