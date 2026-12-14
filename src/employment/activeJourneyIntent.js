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
    return {
      type: 'whatsapp-session-step',
      step: String(session.step),
      hasCart: Array.isArray(session.cart) && session.cart.length > 0,
      hasPendingOrder: Boolean(session.restaurantOrderId)
    };
  }
  if (session.businessStep) {
    return { type: 'business-agent-setup', step: String(session.businessStep) };
  }
  if (session.pendingCompositeText) {
    return { type: 'pending-message-composition', step: 'awaiting-continuation' };
  }
  return null;
}
