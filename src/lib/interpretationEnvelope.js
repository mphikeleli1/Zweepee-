/**
 * Canonical inbound interpretation envelope.
 *
 * This module does not interpret language and never executes an action.
 * It converts a successful AI interpretation into a bounded, immutable
 * contract that downstream dispatchers can validate before routing.
 */
const MAX_TASKS = 6;
const MAX_TEXT = 12000;
const MAX_EVIDENCE = 200;

const CONTROL_ENTITY_SCHEMAS = Object.freeze({
  JOB_SEARCH_CONTROL: Object.freeze({ action: ['PAUSE', 'CANCEL', 'RESUME'] }),
  CV_APPROVAL: Object.freeze({ decision: ['APPROVE', 'REJECT'] }),
  EMPLOYMENT_MANDATE_CONTROL: Object.freeze({ action: ['ENABLE', 'REVOKE'] }),
  JOB_APPLICATION_DECISION: Object.freeze({ decision: ['APPROVE', 'DECLINE'], applicationRef: null }),
  JOB_APPLICATION_STATUS: Object.freeze({ action: ['LIST'] }),
  GOOGLE_WORKSPACE_ACTION: Object.freeze({ operation: ['DRIVE_SEARCH','DRIVE_GET_FILE','GMAIL_SEARCH','GMAIL_GET_MESSAGE','CALENDAR_LIST','EMAIL_SEND','CALENDAR_CREATE','DOC_CREATE','DRIVE_CREATE_FILE','DRIVE_EDIT_FILE','DRIVE_RENAME_FILE','DRIVE_LIST_FOLDER','DRIVE_CREATE_FOLDER','DRIVE_SHARE_FILE','DRIVE_MOVE_FILE','DRIVE_DELETE_FILE'], query: null, recipient: null, title: null })
});


function stableSerialize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableSerialize).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableSerialize(value[key])).join(',') + '}';
}

/** Hash only the state that can change the meaning of the current pending answer/approval. */
export async function createStateVersion(snapshot) {
  const bytes = new TextEncoder().encode(stableSerialize(snapshot || {}));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function getGoogleWorkspaceJourneyContext(session = {}) {
  const hasDriveResults = Array.isArray(session?.driveFileResults?.files) && session.driveFileResults.files.length > 0;
  const hasGmailResults = Array.isArray(session?.gmailInboxResults?.messages) && session.gmailInboxResults.messages.length > 0;
  if (hasDriveResults && hasGmailResults && !session?.universalEmailDraft && !session?.workspaceDraft && !session?.googleDocDraft && !session?.driveFolderDraft && !session?.driveWriteDraft && !session?.driveManagementDraft && !session?.driveBrowseDraft) return null;
  if (session?.universalEmailDraft?.step) {
    return { type: 'google_workspace_email_draft', step: session.universalEmailDraft.step,
      currentQuestion: ({to:'Who should receive this email?',subject:'What is the email subject?',body:'What should the email say?'})[session.universalEmailDraft.step] || 'Please provide the requested email detail.',
      answerContract: { type: 'free_text_or_cancel' } };
  }
  if (session?.workspaceDraft?.step) {
    const draft = session.workspaceDraft;
    const questions = draft.kind === 'calendar'
      ? {title:'What is the calendar event title?',start:'When does the event start?',end:'When does the event end?'}
      : {title:'What should the document be called?',content:'What content should the document contain?'};
    return { type: 'google_workspace_draft', kind: draft.kind, step: draft.step,
      currentQuestion: questions[draft.step] || 'Please provide the requested detail.',
      answerContract: { type: 'free_text_or_cancel' } };
  }
  if (session?.driveFolderDraft?.step) {
    return { type: 'google_drive_folder_draft', step: session.driveFolderDraft.step,
      currentQuestion: 'What should the new Google Drive folder be called?',
      answerContract: { type: 'free_text_or_cancel' } };
  }
  if (session?.driveWriteDraft?.step) {
    return { type: 'google_drive_file_draft', step: session.driveWriteDraft.step,
      currentQuestion: session.driveWriteDraft.step === 'name' ? 'What should the new Drive file be called?' : 'What exact text should be saved in the file?',
      answerContract: { type: 'free_text_or_cancel' } };
  }
  if (session?.googleDocDraft?.step) {
    return { type: 'google_docs_draft', step: session.googleDocDraft.step,
      currentQuestion: session.googleDocDraft.step === 'title' ? 'What should the document be called?' : 'What should the document contain?',
      answerContract: { type: 'free_text_or_cancel' } };
  }
  if (session?.driveManagementDraft?.step) {
    const d = session.driveManagementDraft;
    const questions = {select:'Which Drive file should I select?',replacement:'What is the complete replacement content?',folderQuery:'Which destination folder should I use?',folderSelect:'Which destination folder should I select?',recipient:'Which email address should receive access?',role:'What access should this person have: view, comment, or edit?',newName:'What should the new file name be?'};
    return { type: 'google_drive_management', mode: d.mode || null, step: d.step,
      currentQuestion: questions[d.step] || 'Please provide the requested Google Drive detail.',
      answerContract: d.step === 'role'
        ? { type: 'choice', values: ['view','comment','edit','cancel'] }
        : { type: 'free_text' } };
  }
  if (session?.driveBrowseDraft?.step) {
    return { type: 'google_drive_browse', step: session.driveBrowseDraft.step,
      currentQuestion: 'Which folder should I browse, or which result should I select?',
      answerContract: { type: 'free_text_or_cancel' } };
  }
  if (Array.isArray(session?.driveFileResults?.files) && session.driveFileResults.files.length) {
    return { type: 'google_drive_file_selection', currentQuestion: 'Which numbered Drive file do you want to open?',
      answerContract: { type: 'free_text_or_cancel' } };
  }
  if (Array.isArray(session?.gmailInboxResults?.messages) && session.gmailInboxResults.messages.length) {
    return { type: 'google_gmail_message_selection', currentQuestion: 'Which numbered Gmail message do you want to open?',
      answerContract: { type: 'free_text_or_cancel' } };
  }
  return null;
}

export function buildJourneyStateSnapshot(session = {}, employment = null) {
  const activeEmployment = employment && typeof employment === 'object'
    ? { step: employment.step || null, isPaused: employment.isPaused === true, data: employment.data || {} }
    : null;
  return {
    pendingAccountErasure: session?.pendingAccountErasure === true,
    pendingUniversalExecution: session?.pendingUniversalExecution
      ? { id: session.pendingUniversalExecution.id || null, previewVersion: session.pendingUniversalExecution.previewVersion || null }
      : null,
    googleWorkspaceDrafts: {
      universalEmailDraft: session?.universalEmailDraft ? { step: session.universalEmailDraft.step || null, accountEmail: session.universalEmailDraft.accountEmail || null } : null,
      workspaceDraft: session?.workspaceDraft ? { kind: session.workspaceDraft.kind || null, step: session.workspaceDraft.step || null, accountEmail: session.workspaceDraft.accountEmail || null } : null,
      googleDocDraft: session?.googleDocDraft ? { step: session.googleDocDraft.step || null, accountEmail: session.googleDocDraft.accountEmail || null } : null,
      driveFolderDraft: session?.driveFolderDraft ? { step: session.driveFolderDraft.step || null, accountEmail: session.driveFolderDraft.accountEmail || null } : null,
      driveWriteDraft: session?.driveWriteDraft ? { step: session.driveWriteDraft.step || null, accountEmail: session.driveWriteDraft.accountEmail || null } : null,
      driveManagementDraft: session?.driveManagementDraft ? { mode: session.driveManagementDraft.mode || null, step: session.driveManagementDraft.step || null, accountEmail: session.driveManagementDraft.accountEmail || null } : null,
      driveBrowseDraft: session?.driveBrowseDraft ? { step: session.driveBrowseDraft.step || null, accountEmail: session.driveBrowseDraft.accountEmail || null } : null,
      driveFileResults: session?.driveFileResults ? { fileIds: (session.driveFileResults.files || []).map(file => file.id).slice(0, 20) } : null,
      gmailInboxResults: session?.gmailInboxResults ? { messageIds: (session.gmailInboxResults.messages || []).map(message => message.id).slice(0, 20) } : null
    },
    employment: activeEmployment
  };
}

const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const compact = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function createInterpretationEnvelope({
  interpretationResult,
  messageId,
  actorId,
  rawText,
  stateVersion = null,
  activeJourneyType = null,
  allowedIntents = []
} = {}) {
  if (interpretationResult?.ok !== true || !interpretationResult.interpretation) {
    return { ok: false, code: 'AI_INTERPRETATION_REQUIRED' };
  }
  const sourceText = clean(rawText, MAX_TEXT);
  const actor = clean(actorId, 128);
  const id = clean(messageId, 160);
  if (!sourceText || !actor || !id || !Array.isArray(allowedIntents) || !allowedIntents.length) {
    return { ok: false, code: 'INVALID_ENVELOPE_INPUT' };
  }

  const sourceCompact = compact(sourceText);
  const tasks = Array.isArray(interpretationResult.interpretation.tasks)
    ? interpretationResult.interpretation.tasks.slice(0, MAX_TASKS)
    : [];
  const validatedTasks = [];
  for (const task of tasks) {
    const intent = clean(task?.intent, 64);
    const evidence = clean(task?.evidence, MAX_EVIDENCE);
    const confidence = Number(task?.confidence);
    const evidenceCompact = compact(evidence);
    if (!allowedIntents.includes(intent) || intent === 'OTHER' ||
        !evidenceCompact || !sourceCompact.includes(evidenceCompact) ||
        !Number.isFinite(confidence) || confidence < 0.6 || confidence > 1) {
      continue;
    }
    const entities = {};
    if (task.entities && typeof task.entities === 'object' && !Array.isArray(task.entities)) {
      for (const [key, value] of Object.entries(task.entities).slice(0, 8)) {
        const name = clean(key, 40);
        const entity = clean(value, 120);
        const controlSchema = CONTROL_ENTITY_SCHEMAS[intent];
        const allowedControlEntity = !!controlSchema && Array.isArray(controlSchema[name]) && controlSchema[name].includes(entity.toUpperCase());
        if (name && entity && (!controlSchema || Object.prototype.hasOwnProperty.call(controlSchema, name)) &&
            (sourceCompact.includes(compact(entity)) || allowedControlEntity)) {
          entities[name] = allowedControlEntity ? entity.toUpperCase() : entity;
        }
      }
    }
    const controlSchema = CONTROL_ENTITY_SCHEMAS[intent];
    if (controlSchema && Object.entries(controlSchema).some(([name, values]) =>
      Array.isArray(values) && !Object.prototype.hasOwnProperty.call(entities, name))) continue;
    if (intent === 'JOB_APPLICATION_DECISION' && entities.applicationRef && !/^MR-[A-Z0-9-]{4,64}$/i.test(entities.applicationRef)) delete entities.applicationRef;

    validatedTasks.push(Object.freeze({
      intent,
      evidence,
      confidence,
      entities: Object.freeze(entities),
      missing: Object.freeze(Array.isArray(task.missing)
        ? task.missing.map(value => clean(value, 120)).filter(Boolean).slice(0, 5)
        : [])
    }));
  }

  const journey = interpretationResult.interpretation.active_journey_response;
  const activeJourneyResponse = Object.freeze({
    isAnswer: journey?.is_answer === true && validatedTasks.length === 0 &&
      compact(journey?.evidence) === sourceCompact,
    evidence: journey?.is_answer === true && validatedTasks.length === 0 &&
      compact(journey?.evidence) === sourceCompact ? clean(journey.evidence, MAX_EVIDENCE) : '',
    answerValue: journey?.is_answer === true && validatedTasks.length === 0 &&
      compact(journey?.evidence) === sourceCompact ? clean(journey.answer_value, 80) : ''
  });

  return {
    ok: true,
    envelope: Object.freeze({
      version: 1,
      id,
      actorId: actor,
      source: 'AI_INTERPRETATION',
      createdAt: Date.now(),
      stateVersion: stateVersion == null ? null : String(stateVersion).slice(0, 128),
      activeJourneyType: clean(activeJourneyType, 64) || null,
      tasks: Object.freeze(validatedTasks),
      activeJourneyResponse,
      requiresClarification: validatedTasks.length === 0 && !activeJourneyResponse.isAnswer,
      // Model summaries are deliberately excluded: they are display-only and
      // must never influence destination resolution or execution.
    })
  };
}

export function validateInterpretationEnvelope(envelope, {
  actorId,
  messageId,
  allowedIntents = [],
  now = Date.now(),
  maxAgeMs = 2 * 60 * 1000,
  stateVersion = null,
  activeJourneyType = undefined
} = {}) {
  if (!envelope || envelope.version !== 1 || envelope.source !== 'AI_INTERPRETATION') {
    return { ok: false, code: 'MISSING_OR_INVALID_INTERPRETATION_ENVELOPE' };
  }
  if (stateVersion !== null && envelope.stateVersion !== stateVersion) {
    return { ok: false, code: 'INTERPRETATION_ENVELOPE_STATE_VERSION_MISMATCH' };
  }
  if (activeJourneyType !== undefined && (envelope.activeJourneyType || null) !== (activeJourneyType || null)) {
    return { ok: false, code: 'INTERPRETATION_ENVELOPE_JOURNEY_TYPE_MISMATCH' };
  }
  if (envelope.actorId !== actorId || envelope.id !== messageId) {
    return { ok: false, code: 'INTERPRETATION_ENVELOPE_ACTOR_OR_MESSAGE_MISMATCH' };
  }
  if (!Number.isFinite(envelope.createdAt) || now < envelope.createdAt ||
      now - envelope.createdAt > maxAgeMs) {
    return { ok: false, code: 'STALE_INTERPRETATION_ENVELOPE' };
  }
  if (!Array.isArray(envelope.tasks) || envelope.tasks.length > MAX_TASKS ||
      envelope.tasks.some(task => {
        if (!task || typeof task !== 'object' || !allowedIntents.includes(task.intent) ||
            task.intent === 'OTHER' || typeof task.evidence !== 'string' ||
            !Number.isFinite(task.confidence) || task.confidence < 0.6 || task.confidence > 1 ||
            !task.entities || typeof task.entities !== 'object' || Array.isArray(task.entities)) return true;
        const schema = CONTROL_ENTITY_SCHEMAS[task.intent];
        if (!schema) return false;
        if (Object.entries(schema).some(([key, values]) => Array.isArray(values) && !Object.prototype.hasOwnProperty.call(task.entities, key))) return true;
        return Object.entries(task.entities).some(([key, value]) => {
          if (!Object.prototype.hasOwnProperty.call(schema, key) || typeof value !== 'string') return true;
          if (Array.isArray(schema[key])) return !schema[key].includes(value.toUpperCase());
          return key === 'applicationRef' && !/^MR-[A-Z0-9-]{4,64}$/i.test(value);
        });
      })) {
    return { ok: false, code: 'INVALID_INTERPRETATION_TASKS' };
  }
  if (envelope.activeJourneyResponse?.isAnswer && envelope.tasks.length) {
    return { ok: false, code: 'TASK_AND_ACTIVE_ANSWER_CONFLICT' };
  }
  return { ok: true };
}
