// Test-only adapter for legacy WhatsApp handler integration tests.
// These tests exercise deterministic downstream handlers, not the AI model.
// Supply explicit test intents for known capability fixtures and a journey
// answer only when the test session has a corresponding active question.
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { INTENT_WHITELIST } from '../src/intentLayer.js';

const original = WhatsAppSessionEngine.prototype.handleIncomingMessage;
let sequence = 0;
WhatsAppSessionEngine.prototype.handleIncomingMessage = async function(
  waId, incomingText, buttonPayload = null, locationObj = null,
  interpretationEnvelope = null, expectedMessageId = null
) {
  if (!buttonPayload && !locationObj && !interpretationEnvelope && String(incomingText || '').trim()) {
    const messageId = `test-neutral:${++sequence}`;
    const rawText = String(incomingText);
    const normalised = rawText.trim().toLowerCase();
    let session = {};
    try { session = await this.getSession(waId) || {}; } catch {}
    const tasks = [];
    const add = intent => tasks.push({
      intent, summary: intent.toLowerCase().replace(/_/g, ' '),
      evidence: rawText, entities: {}, missing: [], confidence: 0.99
    });
    if (/google|drive|gmail|calendar|docs|document|email|inbox|mail/i.test(rawText)) add('WORK_ASSISTANT');
    else if (/dispute|double debit|meter token|rental deposit|parcel not delivered|hotel denied/i.test(rawText)) add('COMPLAINT_DISPUTE');
    else if (/find jobs?|job|work|career|resume|cv|employment/i.test(rawText)) add(/cv|resume/i.test(rawText) ? 'CV_REQUEST' : 'JOB_SEEKING');
    else if (/plumb|electrician|trades|quote|quotation|invoice/i.test(rawText)) add('TRADES_HIRE');
    else if (/kfc|food|burger|pizza|hungry|order/i.test(rawText)) add('FOOD_GROCERY_ORDER');
    const pendingUniversal = session.pendingUniversalExecution;
    const pendingSubmission = session.pendingAgentExecution;
    const universalAnswer = pendingUniversal && /^(yes|approve|send it|no|cancel|stop)[.! ]*$/i.test(rawText)
      ? (/^(yes|approve|send it)[.! ]*$/i.test(rawText) ? 'yes' : 'no')
      : '';
    const submissionAnswer = pendingSubmission && /^(submit|cancel)[.! ]*$/i.test(rawText)
      ? normalised.replace(/[.! ]+$/g, '')
      : pendingSubmission && /^\s*(?:i\s+)?submitted\s*:\s*.+$/i.test(rawText)
        ? rawText.trim()
        : pendingSubmission && /^status[.! ]*$/i.test(rawText) ? 'status' : '';
    const sentinelAnswer = session.offer && /^(yes|y|yes send|yes please|confirm|approve|send it|no|n|nope|cancel|stop)[.! ]*$/i.test(rawText)
      ? (/^(yes|y|yes send|yes please|confirm|approve|send it)[.! ]*$/i.test(rawText) ? 'yes' : 'no')
      : '';
    const destinationAnswer = session.pendingDestinationClarification &&
      (/^[1-9]$/.test(normalised) || (session.pendingDestinationClarification.candidates || [])
        .some(candidate => String(candidate.label || '').toLowerCase() === normalised))
      ? normalised : '';
    const taskSelectionAnswer = session.pendingOrchestration?.tasks?.length &&
      (/^(?:start\s+)?(?:task\s+)?\d{1,2}[.! ]*$/i.test(rawText) ||
       /^(?:next task|start next task)[.! ]*$/i.test(rawText))
      ? normalised : '';
    const activeFlowAnswer = (session.flow || session.jobOnboardingActive ||
      session.restaurantMenuStep || session.pendingLeverQuestions?.applicationId ||
      session.driveBrowseDraft || session.driveManagementDraft || session.driveFileResults || session.gmailInboxResults || session.gmailInboxSelection || session.googleDocDraft ||
      session.driveWriteDraft || session.driveFolderDraft || session.workspaceDraft ||
      session.universalEmailDraft || session.pendingDocumentIntake) &&
      rawText.trim().length > 0 && !tasks.length;
    const activeAnswer = universalAnswer || submissionAnswer || sentinelAnswer || destinationAnswer || taskSelectionAnswer ||
      (activeFlowAnswer ? rawText : '');
    const validatedTasks = tasks.filter(task =>
      INTENT_WHITELIST.includes(task.intent) && task.evidence.length <= 200 &&
      rawText.toLowerCase().includes(task.evidence.toLowerCase())
    );
    interpretationEnvelope = {
      version: 1,
      id: messageId,
      actorId: waId,
      source: 'AI_INTERPRETATION',
      createdAt: Date.now(),
      stateVersion: null,
      tasks: validatedTasks,
      activeJourneyResponse: {
        isAnswer: !!activeAnswer && validatedTasks.length === 0,
        evidence: activeAnswer && validatedTasks.length === 0 ? rawText : '',
        answerValue: activeAnswer && validatedTasks.length === 0 ? activeAnswer : ''
      },
      requiresClarification: validatedTasks.length === 0 && !activeAnswer
    };
    expectedMessageId = messageId;
  }
  return await original.call(this, waId, incomingText, buttonPayload, locationObj, interpretationEnvelope, expectedMessageId);
};
