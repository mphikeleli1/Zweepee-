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

const ACTIVE_JOURNEY_TYPES = new Set(['account_erasure_confirmation', 'external_action_approval', 'employment', 'google_docs_draft', 'gmail_draft', 'google_workspace_draft', 'google_drive_folder_search', 'google_drive_file_search', 'google_drive_rename', 'gmail_message_selection', 'google_drive_file_selection', 'google_drive_folder_selection', 'google_drive_destination_folder_selection', 'google_drive_share_recipient', 'google_drive_edit_content', 'google_drive_file_create', 'google_drive_folder_create', 'google_drive_share_role']);

const CONTROL_ENTITY_SCHEMAS = Object.freeze({
  JOB_SEARCH_CONTROL: Object.freeze({ action: ['PAUSE', 'CANCEL', 'RESUME'] }),
  CV_APPROVAL: Object.freeze({ decision: ['APPROVE', 'REJECT'] }),
  EMPLOYMENT_MANDATE_CONTROL: Object.freeze({ action: ['ENABLE', 'REVOKE'] }),
  JOB_APPLICATION_DECISION: Object.freeze({ decision: ['APPROVE', 'DECLINE'], applicationRef: null }),
  JOB_APPLICATION_STATUS: Object.freeze({ action: ['LIST'] })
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

export function buildJourneyStateSnapshot(session = {}, employment = null) {
  const activeEmployment = employment && typeof employment === 'object'
    ? { step: employment.step || null, isPaused: employment.isPaused === true, data: employment.data || {} }
    : null;
  const googleWorkspace = {
    googleDocDraft: session?.googleDocDraft ? { step: session.googleDocDraft.step || null, accountEmail: session.googleDocDraft.accountEmail || null, title: session.googleDocDraft.title || null } : null,
    universalEmailDraft: session?.universalEmailDraft ? { step: session.universalEmailDraft.step || null, accountEmail: session.universalEmailDraft.accountEmail || null, to: session.universalEmailDraft.to || null, subject: session.universalEmailDraft.subject || null } : null,
    workspaceDraft: session?.workspaceDraft ? { kind: session.workspaceDraft.kind || null, step: session.workspaceDraft.step || null, accountEmail: session.workspaceDraft.accountEmail || null, title: session.workspaceDraft.title || null, start: session.workspaceDraft.start || null } : null,
    driveBrowseDraft: session?.driveBrowseDraft ? { step: session.driveBrowseDraft.step || null, accountEmail: session.driveBrowseDraft.accountEmail || null, folderIds: (session.driveBrowseDraft.folders || []).map(item => item.id) } : null,
    driveManagementDraft: session?.driveManagementDraft ? { mode: session.driveManagementDraft.mode || null, step: session.driveManagementDraft.step || null, accountEmail: session.driveManagementDraft.accountEmail || null, fileId: session.driveManagementDraft.file?.id || null, folderIds: (session.driveManagementDraft.folders || []).map(item => item.id) } : null,
    driveWriteDraft: session?.driveWriteDraft ? { step: session.driveWriteDraft.step || null, accountEmail: session.driveWriteDraft.accountEmail || null, name: session.driveWriteDraft.name || null } : null,
    driveFolderDraft: session?.driveFolderDraft ? { step: session.driveFolderDraft.step || null, accountEmail: session.driveFolderDraft.accountEmail || null } : null,
    gmailInboxResults: session?.gmailInboxResults ? { email: session.gmailInboxResults.email || null, messageIds: (session.gmailInboxResults.messages || []).map(item => item.id) } : null,
    driveFileResults: session?.driveFileResults ? { email: session.driveFileResults.email || null, fileIds: (session.driveFileResults.files || []).map(item => item.id) } : null
  };
  return {
    pendingAccountErasure: session?.pendingAccountErasure === true,
    pendingUniversalExecution: session?.pendingUniversalExecution
      ? { id: session.pendingUniversalExecution.id || null, previewVersion: session.pendingUniversalExecution.previewVersion || null }
      : null,
    googleWorkspace,
    employment: activeEmployment
  };
}

export function buildActiveJourneyContext(session = {}, employment = null) {
  if (session?.pendingAccountErasure) {
    return { type: 'account_erasure_confirmation', currentQuestion: 'You have requested deletion of your mrAI personal data. Do you confirm this deletion, or cancel it?', answerContract: { type: 'choice', values: ['confirm', 'cancel'] } };
  }
  if (session?.pendingUniversalExecution) {
    return { type: 'external_action_approval', currentQuestion: `A prepared ${session.pendingUniversalExecution.service || 'Google Workspace'} action (${session.pendingUniversalExecution.action || 'pending action'}) is awaiting your approval. Do you approve it or cancel it?`, answerContract: { type: 'choice', values: ['yes', 'no'] } };
  }
  if (session?.googleDocDraft) {
    const question = session.googleDocDraft.step === 'title' ? 'What should the Google document be called?'
      : 'What content should the Google document contain?';
    return { type: 'google_docs_draft', step: session.googleDocDraft.step, currentQuestion: question, answerContract: { type: 'free_text' } };
  }
  if (session?.universalEmailDraft) {
    const questions = { to: 'Who should receive the email?', subject: 'What should the email subject be?', body: 'What should the email say?' };
    return { type: 'gmail_draft', step: session.universalEmailDraft.step, currentQuestion: questions[session.universalEmailDraft.step] || 'Please answer the current email preparation question.', answerContract: { type: 'free_text' } };
  }
  if (session?.workspaceDraft) {
    const questions = { title: 'What should the calendar event or document be called?', start: 'When should the calendar event start?', end: 'When should the calendar event end?', content: 'What content should the document contain?' };
    return { type: 'google_workspace_draft', kind: session.workspaceDraft.kind, step: session.workspaceDraft.step, currentQuestion: questions[session.workspaceDraft.step] || 'Please answer the current Google Workspace preparation question.', answerContract: { type: 'free_text' } };
  }
  if (session?.driveBrowseDraft?.step === 'folderSelect' && session.driveBrowseDraft.folders?.length) {
    return { type: 'google_drive_folder_selection', currentQuestion: 'Which folder number should I open?', answerContract: { type: 'choice', values: [...session.driveBrowseDraft.folders.map((_, index) => String(index + 1)), 'cancel'] } };
  }
  if (session?.driveBrowseDraft?.step === 'query') {
    return { type: 'google_drive_folder_search', currentQuestion: 'Which Drive folder should I search for?', answerContract: { type: 'free_text' } };
  }
  if (session?.driveManagementDraft?.step === 'folderQuery') {
    return { type: 'google_drive_folder_search', currentQuestion: 'Which destination folder should receive the file?', answerContract: { type: 'free_text' } };
  }
  if (session?.driveWriteDraft) {
    const question = session.driveWriteDraft.step === 'name' ? 'What should the new Drive file be called?' : 'What exact text should be saved in the Drive file?';
    return { type: 'google_drive_file_create', step: session.driveWriteDraft.step, currentQuestion: question, answerContract: { type: 'free_text' } };
  }
  if (session?.driveFolderDraft) {
    return { type: 'google_drive_folder_create', currentQuestion: 'What should the new Drive folder be called?', answerContract: { type: 'free_text' } };
  }
  if (session?.driveManagementDraft?.step === 'recipient') {
    return { type: 'google_drive_share_recipient', currentQuestion: 'Which email address should receive access?', answerContract: { type: 'free_text' } };
  }
  if (session?.driveManagementDraft?.step === 'role') {
    return { type: 'google_drive_share_role', currentQuestion: 'What access level should be granted?', answerContract: { type: 'choice', values: ['view', 'comment', 'edit', 'cancel'] } };
  }
  if (session?.driveManagementDraft?.step === 'replacement') {
    return { type: 'google_drive_edit_content', currentQuestion: 'What complete replacement text should I use?', answerContract: { type: 'free_text' } };
  }
  if (session?.driveManagementDraft?.step === 'query') {
    return { type: 'google_drive_file_search', mode: session.driveManagementDraft.mode, currentQuestion: 'Which Drive file should I find?', answerContract: { type: 'free_text' } };
  }
  if (session?.driveManagementDraft?.step === 'folderSelect' && session.driveManagementDraft.folders?.length) {
    return { type: 'google_drive_destination_folder_selection', currentQuestion: 'Which destination folder number should I use?', answerContract: { type: 'choice', values: [...session.driveManagementDraft.folders.map((_, index) => String(index + 1)), 'cancel'] } };
  }
  if (session?.driveManagementDraft?.step === 'select' && session.driveFileResults?.files?.length) {
    return { type: 'google_drive_file_selection', currentQuestion: 'Which file number should I select?', answerContract: { type: 'choice', values: [...session.driveFileResults.files.map((_, index) => String(index + 1)), 'cancel'] } };
  }
  if (session?.driveManagementDraft?.step === 'newName') {
    return { type: 'google_drive_rename', currentQuestion: 'What exact new filename should I use?', answerContract: { type: 'free_text' } };
  }
  if (session?.gmailInboxResults?.messages?.length) {
    return { type: 'gmail_message_selection', currentQuestion: 'Which message number should I open?', answerContract: { type: 'choice', values: [...session.gmailInboxResults.messages.map((_, index) => String(index + 1)), 'cancel'] } };
  }
  if (session?.driveFileResults?.files?.length) {
    return { type: 'google_drive_file_selection', currentQuestion: 'Which file number should I open?', answerContract: { type: 'choice', values: session.driveFileResults.files.map((_, index) => String(index + 1)) } };
  }
  if (employment && typeof employment === 'object' && employment.step !== 'COMPLETED' && !employment.isPaused) {
    return { type: 'employment', step: employment.step, currentQuestion: employment.currentQuestion || null, answerContract: employment.answerContract || { type: 'free_text' }, knownFields: Object.keys(employment.data || {}) };
  }
  return null;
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
      activeJourneyType: ACTIVE_JOURNEY_TYPES.has(activeJourneyType) ? activeJourneyType : null,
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
  stateVersion = null
} = {}) {
  if (!envelope || envelope.version !== 1 || envelope.source !== 'AI_INTERPRETATION') {
    return { ok: false, code: 'MISSING_OR_INVALID_INTERPRETATION_ENVELOPE' };
  }
  if (envelope.activeJourneyResponse?.isAnswer === true && !envelope.activeJourneyType) {
    return { ok: false, code: 'ACTIVE_JOURNEY_TYPE_REQUIRED' };
  }
  if (envelope.activeJourneyType != null && !ACTIVE_JOURNEY_TYPES.has(envelope.activeJourneyType)) {
    return { ok: false, code: 'INVALID_ACTIVE_JOURNEY_TYPE' };
  }
  if (stateVersion !== null && envelope.stateVersion !== stateVersion) {
    return { ok: false, code: 'INTERPRETATION_ENVELOPE_STATE_VERSION_MISMATCH' };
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
