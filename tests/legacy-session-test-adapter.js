// Test-only adapter for legacy WhatsApp handler integration tests.
 // These tests exercise deterministic downstream handlers, not the AI model.
 // Supply a valid neutral interpretation envelope so the production fail-closed
 // contract is not bypassed. Dedicated routing tests must supply explicit intents.
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { INTENT_WHITELIST } from '../src/intentLayer.js';
import { createInterpretationEnvelope } from '../src/lib/interpretationEnvelope.js';

const original = WhatsAppSessionEngine.prototype.handleIncomingMessage;
let sequence = 0;
WhatsAppSessionEngine.prototype.handleIncomingMessage = function(
  waId, incomingText, buttonPayload = null, locationObj = null,
  interpretationEnvelope = null, expectedMessageId = null
) {
  if (!buttonPayload && !locationObj && !interpretationEnvelope && String(incomingText || '').trim()) {
    const messageId = `test-neutral:${++sequence}`;
    const rawText = String(incomingText);
    const normalised = rawText.trim().toLowerCase();
    const pendingUniversal = this.session?.pendingUniversalExecution;
    const pendingSubmission = this.session?.pendingAgentExecution;
    const pendingSentinelTestApproval = this.session?.offer;
    const universalAnswer = pendingUniversal && /^(yes|approve|send it|no|cancel|stop)[.! ]*$/i.test(rawText)
      ? (/^(yes|approve|send it)[.! ]*$/i.test(rawText) ? 'yes' : 'no')
      : '';
    const submissionAnswer = pendingSubmission && /^(submit|cancel)[.! ]*$/i.test(rawText)
      ? normalised.replace(/[.! ]+$/g, '')
      : '';
    const sentinelAnswer = pendingSentinelTestApproval && /^(yes|y|yes send|yes please|confirm|approve|send it|no|n|nope|cancel|stop|don't send|do not send)[.! ]*$/i.test(rawText)
      ? (/^(yes|y|yes send|yes please|confirm|approve|send it)[.! ]*$/i.test(rawText) ? 'yes' : 'no')
      : '';
    const answerValue = universalAnswer || submissionAnswer || sentinelAnswer;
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
    const hasWorkspaceJourney = Boolean(this.session?.driveFolderDraft || this.session?.driveFileDraft ||
      this.session?.driveWriteDraft || this.session?.driveRenameDraft || this.session?.driveManagementDraft || this.session?.driveBrowseDraft ||
      this.session?.driveFileResults || this.session?.gmailInboxResults || this.session?.universalEmailDraft ||
      this.session?.calendarDraft || this.session?.googleDocDraft || this.session?.workspaceDraft);
    const activeStep = Boolean(this.session?.step && this.session.step !== 'STATE_IDLE');
    const activeFlow = Boolean(this.session?.flow || this.session?.heavyweightJourney ||
      this.session?.pendingDocumentIntake || this.session?.employerRegistrationDraft ||
      this.session?.pendingOrchestration?.tasks?.length);
    const tasks = workspaceAction ? [{
      intent: 'WORKSPACE_ACTION', summary: 'Google Workspace action', evidence: rawText,
      confidence: 0.99, entities: {
        action: workspaceAction,
        ...(workspaceQuery ? { query: workspaceQuery } : {}),
        ...(workspaceTitle ? { title: workspaceTitle } : {}),
        ...(recipientEmail ? { recipientEmail } : {})
      }, missing: []
    }] : [];
    const shouldConfirmAnswer = Boolean(answerValue || hasWorkspaceJourney || activeStep || activeFlow);
    const stateVersion = this.session?.heavyweightJourney?.stateVersion ??
      (this.session?.pendingDocumentIntake ? Number(this.session.pendingDocumentIntake.stateVersion) || 1 : null) ??
      (this.session?.employerRegistrationDraft ? Number(this.session.employerRegistrationDraft.stateVersion) || 1 : null) ??
      (this.session?.flow ? Number(this.session.flow.stateVersion) || 1 : null) ??
      (this.session?.pendingOrchestration ? Number(this.session.pendingOrchestration.version) || 1 : null) ??
      (activeStep ? Number(this.session.stepVersion) || 1 : null);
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
