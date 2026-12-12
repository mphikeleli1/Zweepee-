// Test-only adapter for legacy WhatsApp handler integration tests.
 // These tests exercise deterministic downstream handlers, not the AI model.
 // Supply a valid neutral interpretation envelope so the production fail-closed
 // contract is not bypassed. Dedicated routing tests must supply explicit intents.
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { INTENT_WHITELIST } from '../src/intentLayer.js';
import { createInterpretationEnvelope } from '../src/lib/interpretationEnvelope.js';

const original = WhatsAppSessionEngine.prototype.handleIncomingMessage;
let sequence = 0;
WhatsAppSessionEngine.prototype.handleIncomingMessage = async function(
  waId, incomingText, buttonPayload = null, locationObj = null,
  interpretationEnvelope = null, expectedMessageId = null
) {
  // Test-only neutral standalone classification keeps legacy journey fixtures
  // focused on downstream state handling; dedicated safety tests override it.
  if (typeof this.aiStandaloneInterpreter !== 'function') {
    this.aiStandaloneInterpreter = async () => ({ ok: true, interpretation: { tasks: [] } });
  }
  if (!buttonPayload && !locationObj && !interpretationEnvelope && String(incomingText || '').trim()) {
    const session = await this.getSession(waId);
    const messageId = `test-neutral:${++sequence}`;
    const rawText = String(incomingText);
    const normalised = rawText.trim().toLowerCase();
    const pendingSubmission = session?.pendingAgentExecution;
    const pendingSentinelTestApproval = session?.offer;
    const submissionAnswer = pendingSubmission && /^(submit|cancel)[.! ]*$/i.test(rawText)
      ? normalised.replace(/[.! ]+$/g, '')
      : '';
    const sentinelAnswer = pendingSentinelTestApproval && /^(yes|y|yes send|yes please|confirm|approve|send it|no|n|nope|cancel|stop|don't send|do not send)[.! ]*$/i.test(rawText)
      ? (/^(yes|y|yes send|yes please|confirm|approve|send it)[.! ]*$/i.test(rawText) ? 'yes' : 'no')
      : '';
    const universalAnswer = session?.pendingUniversalExecution && /^(yes|y|no|n)[.! ]*$/i.test(rawText)
      ? (/^(yes|y)[.! ]*$/i.test(rawText) ? 'yes' : 'no') : '';
    const answerValue = submissionAnswer || sentinelAnswer || universalAnswer;
    const lower = normalised;
    let workspaceAction = null;
    if (/^(create|make) .*folder.*drive|^create drive folder/.test(lower)) workspaceAction = 'CREATE_DRIVE_FOLDER';
    else if (/^(create|make) .*file.*drive|^create drive file/.test(lower)) workspaceAction = 'CREATE_DRIVE_FILE';
    else if (/^(edit|update|replace contents).*drive|^edit drive file/.test(lower)) workspaceAction = 'EDIT_DRIVE_FILE';
    else if (/^(rename|change name).*drive|^rename drive file/.test(lower)) workspaceAction = 'RENAME_DRIVE_FILE';
    else if (/^(browse|show|list|open).*folder.*drive|^browse drive folder/.test(lower)) workspaceAction = 'BROWSE_DRIVE_FOLDER';
    else if (/^(share|give access).*drive|^share drive file/.test(lower)) workspaceAction = 'SHARE_DRIVE_FILE';
    else if (/^move .*drive|^move drive file/.test(lower)) workspaceAction = 'MOVE_DRIVE_FILE';
    else if (/^(delete|trash|remove).*drive|^delete drive file/.test(lower)) workspaceAction = 'DELETE_DRIVE_FILE';
    else if (/^(create|make).*google doc|^(create|make).*document/.test(lower)) workspaceAction = 'CREATE_GOOGLE_DOC';
    else if (/^(create|add|schedule).*calendar.*(event|appointment)|^create calendar event/.test(lower)) workspaceAction = 'CREATE_CALENDAR_EVENT';
    else if (/calendar/.test(lower)) workspaceAction = 'LIST_CALENDAR';
    else if (/^(send|write|compose).*email/.test(lower)) workspaceAction = 'SEND_GMAIL';
    else if (/^(search|find).*gmail|^(search|find).*inbox/.test(lower)) workspaceAction = 'SEARCH_GMAIL';
    else if (/inbox|gmail/.test(lower)) workspaceAction = 'READ_GMAIL';
    else if (/drive|google drive/.test(lower) && /search|find|list|show|check/.test(lower)) workspaceAction = /search|find/.test(lower) ? 'SEARCH_DRIVE' : 'LIST_DRIVE';

    const workspaceQuery = rawText.match(/(?:search|find)(?: my)? (?:google )?drive(?: for)? (.+)$/i)?.[1]?.trim()
      || rawText.match(/(?:search|find) (?:my )?(?:gmail|inbox)(?: for)? (.+)$/i)?.[1]?.trim();
    const workspaceTitle = rawText.match(/(?:called|named) (.{1,180})$/i)?.[1]?.trim();
    const recipientEmail = rawText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
    const hasWorkspaceJourney = Boolean(session?.driveFolderDraft || session?.driveFileDraft ||
      session?.driveWriteDraft || session?.driveRenameDraft || session?.driveManagementDraft || session?.driveBrowseDraft ||
      session?.driveFileResults || session?.gmailInboxResults || session?.universalEmailDraft ||
      session?.calendarDraft || session?.googleDocDraft || session?.workspaceDraft);
    const activeStep = Boolean(session?.step && session.step !== 'STATE_IDLE');
    const activeFlow = Boolean(session?.businessStep || session?.flow || session?.heavyweightJourney ||
      session?.pendingDocumentIntake || session?.employerRegistrationDraft || session?.pendingPortalHandoff ||
      session?.pendingOrchestration?.tasks?.length);
    const testIntents = [];
    if (/\b(which medicine|what medicine|medical advice|diagnos|treatment|should i take|what should i do about my health|is this symptom|is this legal|can they legally|should i sue|what are my legal rights|should i invest|should i buy or sell|which investment|tax advice|tax position|structurally safe|engineering advice)\b/i.test(rawText)) testIntents.push('PROFESSIONAL_ADVICE');
    // Explicit test fixtures simulate AI classification; these are not production
    // phrase routes and are used only by this legacy integration-test adapter.
    if (/which medicine|what medicine|fever|medical advice|doctor/i.test(rawText)) testIntents.push('HEALTH_REFERRAL');
    if (/meter token failed|failed to generate.*token|token not received/i.test(rawText)) testIntents.push('COMPLAINT_DISPUTE');
    if (/sony headphones|headphones|laptop|television|smartphone/i.test(rawText)) testIntents.push('RETAIL_SHOPPING');
    if (/^my contracts$|^my_contracts$|^export contract\\b/i.test(rawText.trim())) testIntents.push('BUSINESS_HELP');
    if (/\b(delete my account|erase my account)\b/i.test(rawText)) testIntents.push('ACCOUNT_ERASURE');
    else if (/\b(application status|job applications status|submission status|reference number|portal reference|status of my application)\b/i.test(rawText)) testIntents.push('JOB_APPLICATIONS_STATUS');
    else if (/\b(cv|resume|curriculum vitae)\b/i.test(rawText)) testIntents.push('CV_REQUEST');
    if (/^submitted:/i.test(rawText) || (session?.pendingAgentExecution && /^status[.! ]*$/i.test(rawText))) testIntents.push('JOB_APPLICATIONS_STATUS');
    if (/\b(flight|hotel|travel|book a trip)\b/i.test(rawText)) testIntents.push('TRAVEL_BOOKING');
    if (/\b(job|work|employment|vacancy|learnership|find me a job)\b/i.test(rawText) && !testIntents.includes('CV_REQUEST')) testIntents.push('JOB_SEEKING');
    if (/\b(plumber|plumbing|electrician|builder|handyman|geyser quote)\b/i.test(rawText)) testIntents.push('TRADES_HIRE');
    if (/\b(restaurant|food|kfc|burger|grocery|takeaway|menu|delivery|order|zinger|streetwise)\b/i.test(rawText)) testIntents.push('FOOD_GROCERY_ORDER');
    if (/\b(passport|home affairs|sassa|nsfas|grant|municipal|licence|license|death certificate|marriage certificate)\b/i.test(rawText)) testIntents.push('GOV_APPLICATION');
    if (/\b(complaint|dispute|refund|landlord|fibre|unfair dismissal)\b/i.test(rawText) || (!hasWorkspaceJourney && /\bcancel\b/i.test(rawText))) testIntents.push('COMPLAINT_DISPUTE');
    if (/\b(pay|payment|paid|invoice|quote|business|stokvel|business agent|create a business)\b/i.test(rawText)) testIntents.push('BUSINESS_HELP');
    if (/\b(at work|at home|switch location|change location|work address|home address)\b/i.test(rawText)) testIntents.push('WORK_ASSISTANT');
    const startsNewRequest = /^(?:please|can you|could you|i need|i want|i'm|im|find|book|order|create|make|send|show|check|change|switch|update|cancel|help me|look for|search|tell me about)\b/i.test(rawText);
    const shouldConfirmAnswer = Boolean(answerValue || ((hasWorkspaceJourney || activeStep || activeFlow) &&
      testIntents.length === 0));
    const tasks = workspaceAction ? [{
      intent: 'WORKSPACE_ACTION', summary: 'Google Workspace action', evidence: rawText,
      confidence: 0.99, entities: {
        action: workspaceAction,
        ...(workspaceQuery ? { query: workspaceQuery } : {}),
        ...(workspaceTitle ? { title: workspaceTitle } : {}),
        ...(recipientEmail ? { recipientEmail } : {})
      }, missing: []
    }] : (!shouldConfirmAnswer ? (testIntents.length ? testIntents : ['SMALL_TALK_GREETING']).map(intent => {
      const submittedReference = rawText.match(/^\s*(?:i\s+)?submitted\s*:\s*(.+)$/i)?.[1]?.trim();
      return {
        intent, summary: 'test-only downstream handler classification', evidence: rawText,
        confidence: 0.99,
        entities: intent === 'JOB_APPLICATIONS_STATUS' && submittedReference
          ? { action: 'REPORT_SUBMITTED', reference: submittedReference }
          : {}, missing: []
      };
    }) : []);
    const stateVersion = (session?.businessStep ? Number(session.businessStepVersion) || 1 : null) ??
      session?.heavyweightJourney?.stateVersion ??
      (session?.pendingDocumentIntake ? Number(session.pendingDocumentIntake.stateVersion) || 1 : null) ??
      (session?.employerRegistrationDraft ? Number(session.employerRegistrationDraft.stateVersion) || 1 : null) ??
      (session?.flow ? Number(session.flow.stateVersion) || 1 : null) ??
      (session?.pendingOrchestration ? Number(session.pendingOrchestration.version) || 1 : null) ??
      (activeStep ? Number(session.stepVersion) || 1 : null) ??
      (hasWorkspaceJourney && session?.workspaceStateVersion ? Number(session.workspaceStateVersion) || 1 : null);
    const built = createInterpretationEnvelope({
      interpretationResult: {
        ok: true,
        interpretation: {
          tasks,
          active_journey_response: shouldConfirmAnswer && !workspaceAction
            ? { is_answer: true, evidence: rawText, answer_value: answerValue || rawText }
            : { is_answer: false, evidence: '', answer_value: '' }
        }
      },
      messageId,
      actorId: waId,
      rawText,
      stateVersion,
      allowedIntents: INTENT_WHITELIST
    });
    interpretationEnvelope = built.ok ? built.envelope : null;
    expectedMessageId = messageId;
  }
  return original.call(this, waId, incomingText, buttonPayload, locationObj, interpretationEnvelope, expectedMessageId);
};
