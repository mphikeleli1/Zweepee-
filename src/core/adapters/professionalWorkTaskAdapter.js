/**
 * Universal professional work task adapter.
 *
 * Turns a natural-language WORK_ASSISTANT request into a durable, actor-owned
 * professional work-system record. It is preparation only: it cannot execute
 * external actions, approve work, or produce regulated professional sign-off.
 */
import { getTask, transitionTask, updatePreparedTaskRecord } from '../tasks/taskManager.js';
import { buildUniversalProfessionalWorkSystem } from '../profession/universalProfessionalWorkSystem.js';
import { buildProfessionalOperatingBrief } from '../profession/professionalWorkIntelligence.js';
import { buildProfessionalDailyBriefing, buildProfessionalOpportunitySignals } from '../profession/professionalGrowthIntelligence.js';
import { setProfessionalReminderPreference, planProfessionalWorkReminders } from '../profession/professionalReminderPolicy.js';
import { validateProfessionalVoiceNote } from '../profession/professionalVoiceNotePolicy.js';
import { buildProfessionalWorkLifecycle, transitionProfessionalWorkStage } from '../profession/professionalWorkLifecycle.js';
import { buildProfessionalOperatingDashboard, reviewProfessionalWorkProduct } from '../profession/professionalWorkOperations.js';
import { buildProfessionalResearchKnowledgeBrief } from '../profession/professionalResearchKnowledge.js';
import { renderProfessionalPdf, renderProfessionalDocx } from '../profession/professionalDocumentRenderers.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function createProfessionalWorkTaskAdapter({ taskStore, nativeTools = null, professionalToolRegistry = null, searchProfessionalResearch = null, professionalVaultStore = null, authorizeProfessionalVaultAccess = null, professionalClientIntakeTokenStore = null, professionalClientWhatsAppIdentityStore = null, professionalProfiles = null } = {}) {
  if (!taskStore) throw new TypeError('Core task store is required');

  const appendRegister = async ({ actorId, taskId, expectedVersion, register, entry, now = Date.now() } = {}) => {
    const allowed = new Set(['projects', 'actions', 'decisions', 'meetings', 'knowledge', 'resources',
      'researchSources', 'handovers', 'qualityReviews', 'practiceOperations', 'toolRuns',
      'changeRequests', 'clientRecords', 'procurementRecords', 'engagementRecords', 'serviceActivities', 'billingRecords', 'clientInteractions', 'clientDocuments', 'clientDecisionAcknowledgements', 'documentRecords', 'voiceNotes', 'clientSharedItems']);
    const idFields = {
      projects: 'projectId', actions: 'actionId', decisions: 'decisionId',
      meetings: 'meetingId', knowledge: 'knowledgeId', resources: 'resourceId', researchSources: 'sourceId',
      handovers: 'handoverId', practiceOperations: 'operationId', toolRuns: 'toolRunId',
      changeRequests: 'changeId', clientRecords: 'clientRef', procurementRecords: 'recordId', engagementRecords: 'recordId', serviceActivities: 'activityId', billingRecords: 'recordId', clientInteractions: 'interactionId', clientDocuments: 'submissionId', clientDecisionAcknowledgements: 'acknowledgementId', documentRecords: 'recordId', voiceNotes: 'noteId', clientSharedItems: 'shareId', qualityReviews: null
    };
    if (!allowed.has(register) || !isRecord(entry)) return fail('PROFESSIONAL_REGISTER_ENTRY_INVALID');
    const updated = await updatePreparedTaskRecord(taskStore, {
      actorId, taskId, expectedVersion,
      update: (record) => {
        if (!Array.isArray(record[register])) record[register] = [];
        if (record[register].length >= 500) throw new Error('PROFESSIONAL_REGISTER_LIMIT_REACHED');
        const idField = idFields[register];
        if (idField && entry[idField] &&
            record[register].some((item) => item[idField] === entry[idField])) return record;
        record[register].push({ ...entry, recordedAt: now, recordedBy: actorId });
        if (register === 'researchSources') {
          if (!Array.isArray(record.evidenceLibrary)) record.evidenceLibrary = [];
          if (!record.evidenceLibrary.some((item) => item.evidenceId === entry.sourceId)) {
            if (record.evidenceLibrary.length >= 1000) throw new Error('PROFESSIONAL_EVIDENCE_LIBRARY_LIMIT_REACHED');
            record.evidenceLibrary.push({
              evidenceId: entry.sourceId,
              description: entry.title,
              ...(entry.publisher ? { sourceTitle: entry.publisher } : {}),
              ...(entry.url ? { reference: entry.url } : {}),
              ...(entry.jurisdiction ? { jurisdiction: entry.jurisdiction } : {}),
              ...(entry.topic ? { topic: entry.topic } : {}),
              ...(entry.effectiveFrom ? { effectiveFrom: entry.effectiveFrom } : {}),
              ...(entry.effectiveTo ? { effectiveTo: entry.effectiveTo } : {}),
              ...(entry.sourceStatus ? { sourceStatus: entry.sourceStatus } : {}),
              ...(entry.contentText ? { contentText: entry.contentText } : {}),
              contentStatus: entry.contentText ? 'PROVIDER_SUPPLIED_TEXT_NOT_AUTHENTICATED' : 'CONTENT_NOT_CAPTURED',
              provenance: 'USER_SUPPLIED_RESEARCH_SOURCE',
              verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED',
              recordedAt: now, recordedBy: actorId,
              links: { workPackageIds: [], productVersions: [] }
            });
          }
        }
        record.updatedAt = now;
        record.operatingBrief = buildProfessionalOperatingBrief(record, { now });
        return record;
      }
    }, now);
    return updated.ok
      ? { ok: true, outcome: 'PROFESSIONAL_REGISTER_UPDATED', task: updated.task,
          entry: (idFields[register] && updated.task.preparedActionRef[register].find((item) => item[idFields[register]] === entry[idFields[register]])) || updated.task.preparedActionRef[register].slice(-1)[0] }
      : updated;
  };

  return Object.freeze({
    capabilityId: 'productivity.work_assistant',
    supportedIntents: Object.freeze(['WORK_ASSISTANT']),

    async start({ actorId, task, professionalWorkContext = null, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId ||
          task.capabilityId !== this.capabilityId || !this.supportedIntents.includes(task.intent)) {
        return fail('INVALID_PROFESSIONAL_WORK_TASK');
      }
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;

      // A WORK_ASSISTANT task is also the typed command envelope for the
      // professional operating system. Commands update one actor-owned work
      // record; ambiguous or missing targets fail closed.
      if (found.task.status === 'PREPARED') {
        return { ok: true, outcome: 'PROFESSIONAL_WORK_RECORD_ALREADY_PREPARED', task: found.task, replay: true };
      }

      const action = task.workAction || 'START_WORK';
      const context = professionalWorkContext?.ok === true && isRecord(professionalWorkContext.context)
        ? professionalWorkContext.context : (professionalWorkContext || {});
      if (action === 'CAPTURE_VOICE_NOTE' && context.inputModality !== 'VOICE_TRANSCRIPT') {
        return fail('PROFESSIONAL_VOICE_NOTE_REQUIRES_VOICE_INPUT');
      }
      const saveClarification = async (question) => {
        const saved = await transitionTask(taskStore, {
          actorId, taskId: task.taskId, expectedVersion: found.task.version,
          nextStatus: 'PREPARED',
          patch: {
            pendingQuestion: question,
            preparedActionRef: {
              kind: 'PROFESSIONAL_WORK_COMMAND_RECEIPT',
              actorId, taskId: task.taskId, targetTaskId: null,
              action, resultOutcome: 'PROFESSIONAL_WORK_CLARIFICATION_REQUIRED',
              clarificationRequired: true, question, recordedAt: now,
              externalActionsPerformed: false,
              professionalApprovalGranted: false,
              professionalSignOffGranted: false
            }
          }
        }, now);
        return saved.ok
          ? { ok: true, outcome: 'PROFESSIONAL_WORK_CLARIFICATION_REQUIRED',
              message: question, clarificationRequired: true, task: saved.task }
          : fail('PROFESSIONAL_WORK_CLARIFICATION_PERSISTENCE_PENDING',
              { retrySafe: true, reason: saved.code });
      };
      const active = Array.isArray(context.activeProfessionalWork)
        ? context.activeProfessionalWork.filter((item) => item?.status === 'PREPARED') : [];
      if (action === 'SHOW_DASHBOARD' && active.length !== 1) {
        const dashboards = [];
        for (const item of active) {
          const work = await getTask(taskStore, actorId, item.taskId);
          if (work.ok && work.task.preparedActionRef?.kind === 'UNIVERSAL_PROFESSIONAL_WORK_RECORD') {
            dashboards.push(buildProfessionalOperatingDashboard(work.task.preparedActionRef));
          }
        }
        const dashboard = { ok: true, activeWorkstreams: dashboards.length, workstreams: dashboards,
          status: dashboards.length ? 'WORK_ACTIVE' : 'NO_OPEN_WORK' };
        const receipt = await transitionTask(taskStore, {
          actorId, taskId: task.taskId, expectedVersion: found.task.version,
          nextStatus: 'PREPARED',
          patch: { preparedActionRef: {
            kind: 'PROFESSIONAL_WORK_COMMAND_RECEIPT',
            actorId, taskId: task.taskId, targetTaskId: null,
            action, resultOutcome: 'PROFESSIONAL_OPERATING_DASHBOARD_READY',
            recordedAt: now, externalActionsPerformed: false,
            professionalApprovalGranted: false, professionalSignOffGranted: false
          } }
        }, now);
        return receipt.ok
          ? { ok: true, outcome: 'PROFESSIONAL_OPERATING_DASHBOARD_READY',
              dashboard, task: receipt.task }
          : fail('PROFESSIONAL_WORK_COMMAND_RECEIPT_PENDING', { retrySafe: true, reason: receipt.code });
      }
      if (action === 'LIST_WORK') {
        const listed = await this.list({ actorId });
        if (!listed.ok) return listed;
        const receipt = await transitionTask(taskStore, {
          actorId, taskId: task.taskId, expectedVersion: found.task.version,
          nextStatus: 'PREPARED',
          patch: { preparedActionRef: {
            kind: 'PROFESSIONAL_WORK_COMMAND_RECEIPT',
            actorId, taskId: task.taskId, targetTaskId: null,
            action, resultOutcome: listed.outcome, recordedAt: now,
            externalActionsPerformed: false,
            professionalApprovalGranted: false,
            professionalSignOffGranted: false
          } }
        }, now);
        return receipt.ok
          ? { ok: true, outcome: 'PROFESSIONAL_WORK_LISTED', tasks: listed.tasks, task: receipt.task }
          : fail('PROFESSIONAL_WORK_COMMAND_RECEIPT_PENDING', { retrySafe: true, reason: receipt.code });
      }
      if (['ENABLE_REMINDERS', 'DISABLE_REMINDERS', 'SHOW_REMINDER_PLAN'].includes(action)) {
        const selected = task.workTargetTaskId
          ? active.find((item) => item.taskId === task.workTargetTaskId) || null
          : active.length === 1 ? active[0] : null;
        if (!selected) {
          return saveClarification(active.length > 1
            ? 'Which professional project or workstream should receive these reminders?'
            : 'Which professional project or workstream should I set reminders for?');
        }
        const target = await getTask(taskStore, actorId, selected.taskId);
        if (!target.ok || target.task.status !== 'PREPARED' ||
            target.task.capabilityId !== this.capabilityId ||
            target.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
            target.task.preparedActionRef.actorId !== actorId) {
          return fail('PROFESSIONAL_WORK_TARGET_NOT_AVAILABLE', { retrySafe: true });
        }

        let preference = target.task.preparedActionRef.reminderPreference || null;
        let updatedTarget = target.task;
        if (action !== 'SHOW_REMINDER_PLAN') {
          const changed = await this.setReminderPreference({
            actorId, taskId: target.task.taskId, expectedVersion: target.task.version,
            enabled: action === 'ENABLE_REMINDERS',
            consentConfirmed: action === 'ENABLE_REMINDERS',
            leadTimesMs: [24 * 60 * 60 * 1000, 60 * 60 * 1000, 0],
            timeZone: 'Africa/Johannesburg', now
          });
          if (!changed.ok) return changed;
          preference = changed.preference;
          updatedTarget = changed.task;
        }
        const reminderPlan = await this.getReminderPlan({
          actorId, taskId: updatedTarget.taskId, now
        });
        if (!reminderPlan.ok) return reminderPlan;

        const receipt = await transitionTask(taskStore, {
          actorId, taskId: task.taskId, expectedVersion: found.task.version,
          nextStatus: 'PREPARED',
          patch: { preparedActionRef: {
            kind: 'PROFESSIONAL_WORK_COMMAND_RECEIPT',
            actorId, taskId: task.taskId, targetTaskId: updatedTarget.taskId,
            action,
            resultOutcome: action === 'ENABLE_REMINDERS'
              ? 'PROFESSIONAL_REMINDERS_ENABLED'
              : action === 'DISABLE_REMINDERS'
                ? 'PROFESSIONAL_REMINDERS_DISABLED' : 'PROFESSIONAL_REMINDER_PLAN_READY',
            reminderPreference: preference,
            reminderPlan,
            recordedAt: now,
            externalActionsPerformed: false,
            professionalApprovalGranted: false,
            professionalSignOffGranted: false
          } }
        }, now);
        if (!receipt.ok) return fail('PROFESSIONAL_WORK_COMMAND_RECEIPT_PENDING',
          { retrySafe: true, reason: receipt.code });
        return {
          ok: true,
          outcome: action === 'ENABLE_REMINDERS'
            ? 'PROFESSIONAL_REMINDERS_ENABLED'
            : action === 'DISABLE_REMINDERS'
              ? 'PROFESSIONAL_REMINDERS_DISABLED' : 'PROFESSIONAL_REMINDER_PLAN_READY',
          preference, reminderPlan,
          deliveryStatus: action === 'ENABLE_REMINDERS'
            ? 'AWAITING_SCHEDULED_DISPATCH'
            : action === 'DISABLE_REMINDERS' ? 'DISABLED' : 'PLAN_ONLY',
          message: action === 'ENABLE_REMINDERS'
            ? 'Your WhatsApp reminder preference is saved. If Core reminder delivery is enabled, the scheduled dispatcher will check eligible reminders. Nothing is reported as sent until WhatsApp confirms it.'
            : action === 'DISABLE_REMINDERS'
              ? 'WhatsApp reminders disabled. Future reminder candidates will be cancelled by the dispatcher.'
              : 'Here is the current reminder plan. These are candidates; the dispatcher has not confirmed that messages are scheduled or sent.',
          task: receipt.task
        };
      }

      const profileEntity = (name) => task.entities?.find((item) => item.type === name)?.value || null;
      const profileEntities = (name) => (task.entities || []).filter((item) => item.type === name).map((item) => item.value);
      if (action === 'CREATE_PROFESSIONAL_PROFILE') {
        if (!professionalProfiles) return fail('PROFESSIONAL_PROFILE_STORE_NOT_CONFIGURED');
        const professionTitle = profileEntity('profession_title');
        if (!professionTitle) return saveClarification('What profession should I create this profile for?');
        const listed = await professionalProfiles.list({ actorId });
        if (!listed.ok) return listed;
        const normalise = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const existing = listed.profiles.find((item) => normalise(item.profession.title) === normalise(professionTitle));
        const specialisations = profileEntities('specialisation').map((name) => ({ name, level:'PRIMARY' }));
        const yearsText = profileEntity('experience_years');
        const years = yearsText != null && /^[0-9]{1,2}$/.test(yearsText) ? Number(yearsText) : undefined;
        const allowedLevels = ['LEARNER','JUNIOR','INTERMEDIATE','SENIOR','LEAD','EXPERT','UNSPECIFIED'];
        const statedLevel = String(profileEntity('experience_level') || '').toUpperCase();
        const profile = {
          version:1,
          profileId:existing?.profileId || 'profile-' + task.taskId.replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 80),
          ownerId:actorId,
          displayName:profileEntity('display_name') || existing?.displayName || professionTitle,
          profession:{ title:professionTitle, ...(profileEntity('profession_family') ? { family:profileEntity('profession_family') } : existing?.profession?.family ? { family:existing.profession.family } : {}) },
          specialisations:[...(existing?.specialisations || []),...specialisations]
            .filter((item,index,all)=>all.findIndex((candidate)=>normalise(candidate.name)===normalise(item.name))===index),
          work:{
            responsibilities:[...(existing?.work?.responsibilities || []),...profileEntities('responsibility')],
            deliverables:[...(existing?.work?.deliverables || []),...profileEntities('deliverable')],
            workflows:[...(existing?.work?.workflows || []),...profileEntities('workflow')]
          },
          standards:{ required:[...(existing?.standards?.required || []),...profileEntities('standard_required')],internal:existing?.standards?.internal || [] },
          tools:{ inUse:[...(existing?.tools?.inUse || []),...profileEntities('tool_in_use')],requested:existing?.tools?.requested || [] },
          experience:{
            level:allowedLevels.includes(statedLevel) ? statedLevel : existing?.experience?.level || 'UNSPECIFIED',
            ...(years !== undefined ? { years } : existing?.experience?.years !== undefined ? { years:existing.experience.years } : {}),
            ...(profileEntity('experience_notes') ? { notes:profileEntity('experience_notes') } : existing?.experience?.notes ? { notes:existing.experience.notes } : {})
          },
          team:{ roles:[...(existing?.team?.roles || []),...profileEntities('team_role')], ...(existing?.team?.structure ? { structure:existing.team.structure } : {}) },
          jurisdiction:{
            ...(profileEntity('jurisdiction_country') ? { country:profileEntity('jurisdiction_country') } : existing?.jurisdiction?.country ? { country:existing.jurisdiction.country } : {}),
            ...(profileEntity('jurisdiction_region') ? { region:profileEntity('jurisdiction_region') } : existing?.jurisdiction?.region ? { region:existing.jurisdiction.region } : {}),
            regulators:existing?.jurisdiction?.regulators || []
          },
          preferences:{
            communicationStyle:['PLAIN_LANGUAGE','TECHNICAL','MIXED'].includes(String(profileEntity('communication_style') || '').toUpperCase())
              ? String(profileEntity('communication_style')).toUpperCase() : existing?.preferences?.communicationStyle || 'PLAIN_LANGUAGE',
            detailLevel:['GUIDED','STANDARD','DEEP'].includes(String(profileEntity('detail_level') || '').toUpperCase())
              ? String(profileEntity('detail_level')).toUpperCase() : existing?.preferences?.detailLevel || 'STANDARD'
          },
          status:'ACTIVE'
        };
        const saved = await professionalProfiles.save({ actorId, profile });
        if (!saved.ok) return saved;
        let activated = false;
        if (!existing && listed.profiles.length === 0) {
          const selected = await professionalProfiles.activate({ actorId, profileId:profile.profileId });
          if (!selected.ok) return { ...selected, profileSaved:true, profileId:profile.profileId };
          activated = true;
        }
        const receipt = await transitionTask(taskStore,{
          actorId,taskId:task.taskId,expectedVersion:found.task.version,nextStatus:'PREPARED',
          patch:{preparedActionRef:{kind:'PROFESSIONAL_WORK_COMMAND_RECEIPT',actorId,taskId:task.taskId,
            targetTaskId:null,action,resultOutcome:'PROFESSIONAL_PROFILE_SAVED',
            profileId:profile.profileId,profileActivated:activated,recordedAt:now,
            externalActionsPerformed:false,professionalApprovalGranted:false,professionalSignOffGranted:false}}
        },now);
        return receipt.ok
          ? {ok:true,outcome:'PROFESSIONAL_PROFILE_SAVED',profileId:profile.profileId,
              profession:professionTitle,updatedExisting:Boolean(existing),activated,
              message:activated?'Your professional profile is saved and active.':'Your profile is saved. Your current active professional profile has not been changed.',task:receipt.task}
          : fail('PROFESSIONAL_PROFILE_COMMAND_RECEIPT_PENDING',{retrySafe:true,reason:receipt.code,profileSaved:true});
      }
      if (action === 'ACTIVATE_PROFESSIONAL_PROFILE') {
        if (!professionalProfiles) return fail('PROFESSIONAL_PROFILE_STORE_NOT_CONFIGURED');
        const listed = await professionalProfiles.list({ actorId });
        if (!listed.ok) return listed;
        const reference = profileEntity('profile_id') || profileEntity('display_name') || profileEntity('profession_title');
        if (!reference) return saveClarification('Which saved profession should I switch to?');
        const normalise = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const matches = listed.profiles.filter((item) =>
          item.profileId === reference || normalise(item.displayName) === normalise(reference) ||
          normalise(item.profession.title) === normalise(reference));
        if (matches.length !== 1) return saveClarification(matches.length
          ? 'More than one saved profile matches. Which profession or profile name do you mean?'
          : 'I could not find that saved professional profile. Which profession should I use?');
        const activated = await professionalProfiles.activate({ actorId, profileId:matches[0].profileId });
        if (!activated.ok) return activated;
        const receipt = await transitionTask(taskStore,{
          actorId,taskId:task.taskId,expectedVersion:found.task.version,nextStatus:'PREPARED',
          patch:{preparedActionRef:{kind:'PROFESSIONAL_WORK_COMMAND_RECEIPT',actorId,taskId:task.taskId,
            targetTaskId:null,action,resultOutcome:'PROFESSIONAL_PROFILE_ACTIVATED',
            profileId:matches[0].profileId,recordedAt:now,
            externalActionsPerformed:false,professionalApprovalGranted:false,professionalSignOffGranted:false}}
        },now);
        return receipt.ok
          ? {ok:true,outcome:'PROFESSIONAL_PROFILE_ACTIVATED',profileId:matches[0].profileId,
              profession:matches[0].profession.title,message:'Your active professional profile has been switched.',task:receipt.task}
          : fail('PROFESSIONAL_PROFILE_COMMAND_RECEIPT_PENDING',{retrySafe:true,reason:receipt.code});
      }
      if (action === 'CAPTURE_VOICE_NOTE' && active.length === 0) {
        return saveClarification('Which professional project or workstream should I attach this voice note to?');
      }
      if (action !== 'START_WORK' && active.length > 0) {
        const entity = (name) => task.entities?.find((item) => item.type === name)?.value || null;
        const workReference = (entity('work_reference') || entity('project_name') || entity('client_reference'))?.toLocaleLowerCase() || null;
        const matching = workReference
          ? active.filter((item) => String(item.task || '').toLocaleLowerCase().includes(workReference))
          : active;
        const selected = task.workTargetTaskId
          ? active.find((item) => item.taskId === task.workTargetTaskId) || null
          : active.length === 1 ? active[0] : matching.length === 1 ? matching[0] : null;
        if (!selected) {
          return saveClarification(active.length > 1
            ? 'Which project or workstream should I use?'
            : 'Which professional project or workstream should I add this to?');
        }
        const target = await getTask(taskStore, actorId, selected.taskId);
        if (!target.ok || target.task.status !== 'PREPARED' ||
            target.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
            target.task.preparedActionRef.actorId !== actorId) {
          return fail('PROFESSIONAL_WORK_TARGET_NOT_AVAILABLE', { retrySafe: true });
        }
        const input = { actorId, taskId: target.task.taskId, expectedVersion: target.task.version, now };
        let commandResult;
        const makeId = (prefix) => prefix + '-' + task.taskId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
        switch (action) {
          case 'RUN_PROFESSIONAL_TOOL': {
            const toolId = entity('tool_id');
            const providerId = entity('provider_id') || 'mrai';
            if (providerId !== 'mrai') {
              const externalToolId = entity('external_tool_id') || toolId;
              if (!professionalToolRegistry || typeof professionalToolRegistry.list !== 'function' ||
                  typeof professionalToolRegistry.run !== 'function') {
                return fail('PROFESSIONAL_TOOL_REGISTRY_NOT_CONFIGURED');
              }
              const discovery = await professionalToolRegistry.list({ actorId });
              if (!discovery.ok) return discovery;
              const descriptor = discovery.tools.find((item) =>
                item.providerId === providerId && item.toolId === externalToolId);
              if (!descriptor) return fail('PROFESSIONAL_EXTERNAL_TOOL_NOT_AVAILABLE');
              if (descriptor.readOnly !== true || descriptor.requiresApproval !== false) {
                return fail('PROFESSIONAL_EXTERNAL_ACTION_REQUIRES_SEPARATE_APPROVAL_WORKFLOW', {
                  providerId, toolId: externalToolId, noExternalActionStarted: true
                });
              }
              const externalInput = Object.fromEntries((task.entities || [])
                .filter((item) => item && typeof item.type === 'string' &&
                  !['tool_id', 'provider_id', 'external_tool_id'].includes(item.type))
                .map((item) => [item.type, item.value]));
              const invoked = await professionalToolRegistry.run({
                actorId, providerId, toolId: externalToolId, input: externalInput
              });
              if (!invoked.ok) return invoked;
              const logged = await appendRegister({
                actorId, taskId: input.taskId, expectedVersion: input.expectedVersion,
                register: 'toolRuns',
                entry: {
                  toolRunId: makeId('toolrun'), toolId: externalToolId, providerId,
                  outcome: invoked.outcome || 'PROFESSIONAL_EXTERNAL_TOOL_EXECUTED',
                  providerReceipt: invoked.providerReceipt || null,
                  authorizationReceipt: invoked.authorizationReceipt || null,
                  readOnly: true, requiresApproval: false,
                  externalActionStarted: true
                }
              });
              if (!logged.ok) return logged;
              commandResult = {
                ok: true, outcome: 'PROFESSIONAL_EXTERNAL_READ_ONLY_TOOL_COMPLETED',
                providerId, toolId: externalToolId, result: invoked.result ?? null,
                providerReceipt: invoked.providerReceipt || null,
                sideEffects: false, professionalSignOff: false
              };
              break;
            }
            let toolInput;
            if (toolId === 'professional.calculator') {
              toolInput = { expression: entity('expression') };
            } else if (toolId === 'professional.unit_converter') {
              const rawValue = entity('value');
              toolInput = {
                value: typeof rawValue === 'string' ? Number(rawValue.replace(/,/g, '')) : rawValue,
                fromUnit: entity('from_unit'),
                toUnit: entity('to_unit')
              };
            } else if (toolId === 'professional.percentage') {
              const rawValue = entity('value');
              const rawRate = entity('rate');
              toolInput = {
                value: typeof rawValue === 'string' ? Number(rawValue.replace(/,/g, '')) : rawValue,
                rate: typeof rawRate === 'string' ? Number(rawRate.replace(/,/g, '')) : rawRate,
                operation: entity('operation')
              };
            } else if (toolId === 'professional.statistics') {
              const rawValues = entity('values');
              const values = Array.isArray(rawValues) ? rawValues :
                typeof rawValues === 'string' ? rawValues.split(/[;,\\s]+/).filter(Boolean).map((item) => Number(item)) : null;
              toolInput = { values };
            } else if (toolId === 'professional.dataset_profile') {
              toolInput = {
                columns: entity('columns'),
                rows: entity('rows')
              };
            } else if (toolId === 'professional.knowledge_synthesis') {
              const record = target.task.preparedActionRef;
              const knowledgeIds = entity('knowledge_ids');
              const sourceIds = entity('source_ids');
              const evidenceIds = entity('evidence_ids');
              const knowledge = (record.knowledge || []).filter((item) =>
                !Array.isArray(knowledgeIds) || !knowledgeIds.length || knowledgeIds.includes(item.knowledgeId)
              ).map((item) => ({
                id: item.knowledgeId, title: item.title, content: item.content,
                tags: item.tags || [], sourceReferences: item.sourceReferences || []
              }));
              const sources = (record.researchSources || []).filter((item) =>
                !Array.isArray(sourceIds) || !sourceIds.length || sourceIds.includes(item.sourceId)
              ).map((item) => ({
                id: item.sourceId, title: item.title, publisher: item.publisher || null,
                url: item.url || null, sourceType: item.sourceType || 'UNSPECIFIED',
                jurisdiction: item.jurisdiction || null, topic: item.topic || null,
                publishedAt: item.publishedAt ?? null, effectiveFrom: item.effectiveFrom || null,
                effectiveTo: item.effectiveTo || null, sourceStatus: item.sourceStatus || 'STATUS_UNKNOWN',
                verificationStatus: item.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED',
                contentText: item.contentText || null,
                 contentStatus: item.contentStatus || 'CONTENT_NOT_CAPTURED',
                 notes: item.notes || null
              }));
              const evidence = (record.evidenceLibrary || []).filter((item) =>
                !Array.isArray(evidenceIds) || !evidenceIds.length || evidenceIds.includes(item.evidenceId)
              ).map((item) => ({
                id: item.evidenceId, description: item.description, reference: item.reference || null,
                provenance: item.provenance || 'SAVED_EVIDENCE_LIBRARY',
                verificationStatus: item.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED'
              }));
              toolInput = {
                title: entity('title') || 'Professional knowledge atlas',
                focus: entity('research_query') || '',
                knowledge, sources, evidence
              };
            } else if (toolId === 'professional.research_compare' || toolId === 'professional.knowledge_synthesis') {
              const storedSources = (target.task.preparedActionRef.researchSources || []).map((source) => ({
                id: source.sourceId, title: source.title, publisher: source.publisher || null,
                url: source.url || null, sourceType: source.sourceType || 'UNSPECIFIED',
                jurisdiction: source.jurisdiction || null, topic: source.topic || null,
                publishedAt: source.publishedAt ?? null, effectiveFrom: source.effectiveFrom || null,
                effectiveTo: source.effectiveTo || null, sourceStatus: source.sourceStatus || 'STATUS_UNKNOWN',
                verificationStatus: source.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED',
                contentText: source.contentText || null,
                 contentStatus: source.contentStatus || 'CONTENT_NOT_CAPTURED',
                 notes: source.notes || null
              }));
              const sourceIds = entity('source_ids');
              const selectedSources = Array.isArray(sourceIds) && sourceIds.length
                ? storedSources.filter((source) => sourceIds.includes(source.id))
                : storedSources;
              toolInput = {
                title: entity('title') || 'Professional research comparison',
                query: entity('research_query') || entity('content') || '',
                sources: selectedSources
              };
            } else if (toolId === 'professional.document_assemble' || toolId === 'professional.evidence_report') {
              const storedEvidence = toolId === 'professional.evidence_report'
                ? (target.task.preparedActionRef.evidenceLibrary || []).map((item) => ({
                    id: item.evidenceId, description: item.description,
                    ...(item.reference ? { reference: item.reference } : {})
                  })) : [];
              const suppliedEvidence = entity('evidence');
              const reportEvidence = Array.isArray(suppliedEvidence) && suppliedEvidence.length
                ? suppliedEvidence : storedEvidence;
              const suppliedSections = entity('sections');
              const reportSections = toolId === 'professional.evidence_report' &&
                (!Array.isArray(suppliedSections) || !suppliedSections.length) && reportEvidence.length
                ? [{
                    heading: 'Recorded evidence summary',
                    content: reportEvidence.map((item) => '[' + item.id + '] ' + item.description).join('\\n'),
                    evidenceRefs: reportEvidence.map((item) => item.id)
                  }]
                : suppliedSections;
              toolInput = {
                title: entity('title'),
                documentType: entity('document_type') ||
                  (toolId === 'professional.evidence_report' ? 'PROFESSIONAL_REPORT' : 'PROFESSIONAL_DOCUMENT'),
                sections: reportSections,
                ...(toolId === 'professional.evidence_report' ? { evidence: reportEvidence } : {})
              };
            } else {
              return fail('PROFESSIONAL_TOOL_NOT_FOUND');
            }
            if (!nativeTools || typeof nativeTools.run !== 'function') {
              return fail('PROFESSIONAL_NATIVE_TOOLS_NOT_CONFIGURED');
            }
            const toolResult = nativeTools.run({ toolId, input: toolInput });
            if (!toolResult.ok) return toolResult;
            if (toolId === 'professional.document_assemble' || toolId === 'professional.evidence_report' ||
                toolId === 'professional.research_compare') {
              const saved = await this.saveWorkProduct({
                ...input,
                productId: target.task.preparedActionRef.workProducts?.slice(-1)[0]?.title === toolResult.title
                  ? target.task.preparedActionRef.workProducts.slice(-1)[0].productId
                  : makeId('document'),
                sourceCommandTaskId: task.taskId,
                title: toolResult.title,
                type: toolResult.documentType,
                content: toolResult.content,
                evidence: toolResult.evidence || [],
                requestContext: []
              });
              if (!saved.ok) return saved;
              const logged = await appendRegister({
                actorId, taskId: input.taskId, expectedVersion: saved.task.version,
                register: 'toolRuns',
                entry: {
                  toolRunId: makeId('toolrun'), toolId,
                  toolVersion: toolResult.toolVersion, input: toolInput,
                  result: {
                    title: toolResult.title, sectionCount: toolResult.sectionCount,
                    characterCount: toolResult.characterCount,
                    ...(toolId === 'professional.evidence_report' ? {
                      evidenceCount: toolResult.evidenceCount,
                      unresolvedEvidenceReferences: toolResult.unresolvedEvidenceReferences,
                      unreferencedEvidenceIds: toolResult.unreferencedEvidenceIds,
                      gapCount: toolResult.gapCount
                    } : {}),
                    ...(toolId === 'professional.research_compare' ? {
                      sourceCount: toolResult.sourceCount,
                      gapCount: toolResult.gapCount,
                      duplicateUrlCount: toolResult.duplicateUrlCount
                    } : {}),
                    ...(toolId === 'professional.knowledge_synthesis' ? {
                      knowledgeCount: toolResult.knowledgeCount,
                      sourceCount: toolResult.sourceCount,
                      evidenceCount: toolResult.evidenceCount,
                      sharedTagCount: toolResult.sharedTagCount,
                      gapCount: toolResult.gapCount
                    } : {}),
                    productId: saved.workProducts?.slice(-1)[0]?.productId || null
                  },
                  provenance: toolResult.provenance, status: 'COMPLETED',
                  professionalSignOff: false
                }, now
              });
              commandResult = logged.ok
                ? { ...saved, task: logged.task, toolResult, outcome: 'PROFESSIONAL_WORK_PRODUCT_DRAFT_SAVED' }
                : logged;
            } else {
              commandResult = await appendRegister({
                actorId, taskId: input.taskId, expectedVersion: input.expectedVersion,
                register: 'toolRuns',
                entry: {
                  toolRunId: makeId('toolrun'), toolId,
                  toolVersion: toolResult.toolVersion, input: toolInput,
                  result: toolResult.result ?? Object.fromEntries(
                    Object.entries(toolResult).filter(([key]) =>
                      !['ok', 'toolId', 'toolVersion', 'provenance', 'professionalSignOff'].includes(key))
                  ),
                  dimension: toolResult.dimension || null,
                  provenance: toolResult.provenance,
                  status: 'COMPLETED', professionalSignOff: false
                }, now
              });
              if (commandResult.ok) {
                commandResult.outcome = 'PROFESSIONAL_NATIVE_TOOL_COMPLETED';
                commandResult.toolResult = toolResult;
              }
            }
            break;
          }
          case 'SHOW_DASHBOARD':
            commandResult = await this.getOperatingDashboard(input);
            break;
          case 'RESUME_WORK':
            commandResult = await this.resume({ actorId, taskId: target.task.taskId });
            break;
          case 'RECORD_PROGRESS': {
            const packages = target.task.preparedActionRef.workSystem?.workPackages || [];
            const reference = entity('work_package_reference')?.toLocaleLowerCase() || null;
            const matchingPackages = reference
              ? packages.filter((part) => String(part.instruction || '').toLocaleLowerCase().includes(reference))
              : packages.filter((part) => part.status === 'IN_PROGRESS');
            if (matchingPackages.length !== 1) {
              return saveClarification('Which part of the work have you progressed?');
            }
            commandResult = await this.advance({
              ...input, workPackageId: matchingPackages[0].id,
              note: entity('progress_note') || task.evidence?.map((item) => item.text).join(' ')
            });
            break;
          }
          case 'SAVE_WORK_PRODUCT': {
            if (!task.workProductDraft) return fail('PROFESSIONAL_WORK_PRODUCT_DRAFT_REQUIRED');
            const packageReference = entity('work_package_reference');
            const normalisePackage = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
            const availablePackages = target.task.preparedActionRef.workSystem?.workPackages || [];
            const packageMatches = packageReference ? availablePackages.filter((item) =>
              normalisePackage(item.id) === normalisePackage(packageReference) ||
              normalisePackage(item.instruction) === normalisePackage(packageReference) ||
              normalisePackage(item.output) === normalisePackage(packageReference)) : [];
            if (packageReference && packageMatches.length !== 1) {
              return saveClarification('Which work package or expected deliverable should this draft belong to?');
            }
            const linkedPackage = packageMatches[0] || null;
            commandResult = await this.saveWorkProduct({
              ...input,
              productId: target.task.preparedActionRef.workProducts?.slice(-1)[0]?.title === task.workProductDraft.title
                ? target.task.preparedActionRef.workProducts.slice(-1)[0].productId : makeId('product'),
              sourceCommandTaskId: task.taskId,
              title: task.workProductDraft.title,
              type: task.workProductDraft.type,
              content: task.workProductDraft.content,
              ...(linkedPackage ? {
                workPackageId: linkedPackage.id,
                deliverableReference: linkedPackage.output || null
              } : {}),
              requestContext: (task.evidence || []).map((item) => ({ description: item.text }))
            });
            break;
          }
          case 'RECORD_LIFECYCLE_STAGE': {
            const stageReference = entity('stage_reference');
            const normalise = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
            const lifecycleStages = target.task.preparedActionRef.lifecycle?.stages || [];
            const matchedStage = lifecycleStages.find((stage) =>
              normalise(stage.id) === normalise(stageReference) ||
              normalise(stage.name) === normalise(stageReference));
            const stageId = matchedStage?.id || null;
            const rawStatus = normalise(entity('stage_status'));
            const statusAliases = {
              started: 'IN_PROGRESS', underway: 'IN_PROGRESS', 'in progress': 'IN_PROGRESS',
              'ready for review': 'READY_FOR_REVIEW', review: 'READY_FOR_REVIEW',
              complete: 'COMPLETED', completed: 'COMPLETED', done: 'COMPLETED', finished: 'COMPLETED',
              blocked: 'BLOCKED', deferred: 'DEFERRED',
              'not applicable': 'NOT_APPLICABLE', 'not needed': 'NOT_APPLICABLE'
            };
            const requestedStatus = statusAliases[rawStatus] || rawStatus.toUpperCase().replace(/\s+/g, '_');
            const allowedStatuses = new Set(['IN_PROGRESS', 'READY_FOR_REVIEW', 'COMPLETED', 'BLOCKED', 'DEFERRED', 'NOT_APPLICABLE']);
            if (!stageId || !allowedStatuses.has(requestedStatus)) {
              return saveClarification('Which work stage should I update, and is it started, ready for review, completed, blocked, deferred or not applicable?');
            }
            const userStatement = task.evidence?.map((item) => item.text).join(' ') || '';
            const transitionEvidence = {
              ...(entity('transition_reason') ? { reason: entity('transition_reason') } : {}),
              ...(requestedStatus === 'COMPLETED' ? {
                completedBy: actorId,
                completionRecord: entity('completion_record') || 'USER_REPORTED_COMPLETION: ' + userStatement
              } : {}),
              ...(entity('verified_capability') ? { verifiedCapability: entity('verified_capability') } : {}),
              ...(entity('permission_record') ? { permissionRecord: entity('permission_record') } : {}),
              ...(userStatement ? { userStatement } : {})
            };
            commandResult = await this.recordLifecycleStage({
              ...input, stageId, nextStatus: requestedStatus, evidence: transitionEvidence
            });
            break;
          }
          case 'ATTACH_WORK_EVIDENCE': {
            const description = entity('description');
            const sourceTitle = entity('source_title');
            const sourceUrl = entity('source_url');
            const packageReference = entity('work_package_reference');
            const packages = target.task.preparedActionRef.workSystem?.workPackages || [];
            const normalise = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
            const packageMatches = packageReference ? packages.filter((item) =>
              normalise(item.id) === normalise(packageReference) ||
              normalise(item.instruction) === normalise(packageReference) ||
              normalise(item.output) === normalise(packageReference)) : [];
            if (!description && !sourceTitle && !sourceUrl) {
              return saveClarification('What supporting material should I attach? Give me its name, a short description or a link.');
            }
            if (packageReference && packageMatches.length !== 1) {
              return saveClarification('Which work package should I attach this evidence to?');
            }
            const products = target.task.preparedActionRef.workProducts || [];
            const requestedProductId = entity('product_id');
            const requestedProductTitle = entity('title');
            const productIds = [...new Set(products.map((item) => item.productId))];
            const matchingProducts = requestedProductId
              ? products.filter((item) => item.productId === requestedProductId).slice(-1)
              : requestedProductTitle
                ? products.filter((item) => normalise(item.title) === normalise(requestedProductTitle)).slice(-1)
                : packageMatches.length === 1 ? []
                  : productIds.length === 1 ? products.filter((item) => item.productId === productIds[0]).slice(-1) : [];
            if ((requestedProductId || requestedProductTitle) && matchingProducts.length !== 1) {
              return saveClarification('Which saved draft should this evidence support?');
            }
            if (!requestedProductId && !requestedProductTitle && packageMatches.length !== 1 && productIds.length > 1) {
              return saveClarification('Which saved draft or work package should this evidence support?');
            }
            commandResult = await this.attachWorkEvidence({
              ...input,
              evidenceId: makeId('evidence'),
              description: description || sourceTitle || sourceUrl,
              reference: sourceUrl || null,
              sourceTitle: sourceTitle || null,
              workPackageId: packageMatches[0]?.id || null,
              productId: matchingProducts[0]?.productId || null
            });
            break;
          }
          case 'RECORD_WORK_PLAN':
            commandResult = await this.recordWorkPlan({
              ...input, planId: makeId('plan'),
              title: entity('title') || entity('project_name') || 'Professional work plan',
              objective: entity('objective') || entity('description'),
              targetDate: entity('due_date') || entity('date'),
              estimatedEffort: entity('estimated_effort'),
              budget: entity('budget'),
              peopleAndRoles: entity('resource_requirements'),
              materialsAndTools: entity('tool_requirements'),
              dependencies: entity('dependency_notes'),
              constraints: entity('constraints'),
              risks: entity('risk_notes'),
              successCriteria: entity('success_criteria')
            });
            break;
          case 'LIST_VAULT_DOCUMENTS':
            commandResult = await this.listProfessionalVaultDocuments({ actorId, limit: 50 });
            break;
          case 'EXPORT_WORK_PRODUCT_TO_VAULT': {
            const productId = entity('product_id');
            const format = String(entity('export_format') || 'markdown').trim().toLowerCase();
            if (!productId || !['markdown', 'text', 'pdf', 'docx'].includes(format)) {
              return fail('PROFESSIONAL_WORK_PRODUCT_EXPORT_DETAILS_REQUIRED');
            }
            const products = target.task.preparedActionRef.workProducts || [];
            const product = products.find((item) => item.productId === productId);
            if (!product || typeof product.content !== 'string' || !product.content.trim()) {
              return fail('PROFESSIONAL_WORK_PRODUCT_NOT_FOUND');
            }
            const extension = format === 'markdown' ? 'md' : format === 'text' ? 'txt' : format;
            const safeTitle = String(product.title || 'professional-work-product')
              .normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '-')
              .replace(/^-+|-+$/g, '').slice(0, 90) || 'professional-work-product';
            const draftContent = (format === 'markdown' ? '# DRAFT — ' : 'DRAFT — ') + product.title + '\n\n' + product.content +
              '\n\n---\nDraft only. Not professionally approved, signed or issued.\n';
            const bytes = format === 'pdf'
              ? renderProfessionalPdf({ title: product.title, content: draftContent })
              : format === 'docx'
                ? renderProfessionalDocx({ title: product.title, content: draftContent })
                : new TextEncoder().encode(draftContent);
            const contentType = format === 'markdown' ? 'text/markdown'
              : format === 'text' ? 'text/plain'
                : format === 'pdf' ? 'application/pdf'
                  : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
            commandResult = await this.uploadProfessionalVaultDocument({
              actorId, taskId: target.task.taskId, expectedVersion: target.task.version,
              fileName: safeTitle + '.' + extension,
              contentType,
              category: 'OTHER', bytes,
              description: 'Explicitly exported professional work-product draft ' + productId,
              workProductId: productId,
              clientReference: product.clientReference || null,
              engagementId: product.engagementId || null,
              classification: product.classification || 'INTERNAL'
            });
            if (commandResult.ok) {
              commandResult = { ...commandResult,
                outcome: 'PROFESSIONAL_WORK_PRODUCT_EXPORTED_TO_VAULT',
                productId, productVersion: product.version,
                draftOnly: true, professionalSignOff: false
              };
            }
            break;
          }
          case 'LINK_VAULT_DOCUMENT':
            commandResult = await this.linkProfessionalVaultDocument({
              ...input, vaultItemId: entity('vault_item_id'),
              documentId: entity('document_id') || null,
              clientReference: entity('client_reference') || null,
              engagementId: entity('engagement_id') || null,
              classification: (entity('classification') || '').toUpperCase() || 'INTERNAL'
            });
            break;
          case 'RECORD_DOCUMENT':
            commandResult = await this.recordProfessionalDocument({
              ...input, recordId: makeId('document-record'),
              documentAction: (entity('document_action') || '').toUpperCase(),
              documentId: entity('document_id'),
              title: entity('title') || entity('document_title'),
              documentType: entity('document_type') || null,
              version: entity('version'),
              clientReference: entity('client_reference') || null,
              engagementId: entity('engagement_id') || null,
              storageReference: entity('storage_reference') || null,
              workProductId: entity('product_id') || null,
              retentionPolicy: entity('retention_policy') || null,
              retentionUntil: entity('retention_until') || null,
              classification: (entity('classification') || '').toUpperCase() || 'INTERNAL',
              notes: entity('notes') || null
            });
            break;
          case 'CAPTURE_VOICE_NOTE': {
            const clientReference = entity('client_reference');
            const projectReference = entity('project_name');
            commandResult = await this.recordVoiceNote({
              ...input, noteId: makeId('voice-note'),
              inputModality: context.inputModality,
              transcript: entity('content') || task.evidence?.map((item) => item.text).join(' '),
              clientReference, projectReference
            });
            if (commandResult.code === 'PROFESSIONAL_VOICE_NOTE_CLIENT_REFERENCE_NOT_FOUND') {
              return saveClarification('I heard a note for client "' + clientReference +
                '", but cannot match that to a saved client. Which saved client should I attach it to?');
            }
            if (commandResult.code === 'PROFESSIONAL_VOICE_NOTE_PROJECT_REFERENCE_NOT_FOUND') {
              return saveClarification('I heard a note for project "' + projectReference +
                '", but cannot match that to a saved project. Which saved project should I attach it to?');
            }
            break;
          }
          case 'RECORD_CLIENT_INTERACTION':
            commandResult = await this.recordClientInteraction({
              ...input, interactionId: makeId('interaction'),
              interactionType: (entity('interaction_type') || '').toUpperCase(),
              channel: (entity('channel') || '').toUpperCase(),
              direction: (entity('direction') || '').toUpperCase() || 'NOT_STATED',
              clientReference: entity('client_reference') || null,
              engagementId: entity('engagement_id') || null,
              interactionDate: entity('interaction_date') || entity('date') || null,
              summary: entity('summary') || entity('description') || entity('notes'),
              outcome: entity('outcome') || null,
              nextFollowUp: entity('next_follow_up') || null,
              followUpDate: entity('follow_up_date') || entity('due_date') || null,
              consentStatus: (entity('consent_status') || '').toUpperCase() || 'NOT_RECORDED'
            });
            break;
          case 'RECORD_BILLING':
            commandResult = await this.recordBilling({
              ...input, recordId: makeId('billing'),
              billingType: (entity('billing_type') || '').toUpperCase(),
              title: entity('title') || entity('description'),
              clientReference: entity('client_reference') || null,
              engagementId: entity('engagement_id') || null,
              invoiceReference: entity('invoice_reference') || null,
              amount: entity('amount'),
              taxAmount: entity('tax_amount'),
              currency: entity('currency') || null,
              dueDate: entity('due_date') || entity('date') || null,
              paymentReference: entity('payment_reference') || entity('transaction_reference') || null,
              notes: entity('notes') || null
            });
            break;
          case 'RECORD_SERVICE_ACTIVITY':
            commandResult = await this.recordServiceActivity({
              ...input, activityId: makeId('service'),
              activityType: (entity('activity_type') || '').toUpperCase(),
              title: entity('title') || entity('description'),
              clientReference: entity('client_reference') || null,
              engagementId: entity('engagement_id') || null,
              workDate: entity('work_date') || entity('date') || null,
              durationMinutes: entity('duration_minutes'),
              billingStatus: (entity('billing_status') || '').toUpperCase() || null,
              hourlyRate: entity('hourly_rate'),
              currency: entity('currency') || null,
              deliverableReference: entity('deliverable_reference') || null,
              progressStatus: (entity('progress_status') || '').toUpperCase() || null,
              notes: entity('notes') || null
            });
            break;
          case 'RECORD_ENGAGEMENT':
            commandResult = await this.recordEngagement({
              ...input, recordId: makeId('engagement'),
              engagementId: entity('engagement_id') || null,
              engagementType: (entity('engagement_type') || '').toUpperCase(),
              clientReference: entity('client_reference') || null,
              title: entity('title') || entity('description'),
              scope: entity('scope') || null,
              deliverable: entity('deliverable') || null,
              milestone: entity('milestone') || null,
              obligation: entity('obligation') || null,
              feeAmount: entity('amount'),
              currency: entity('currency') || null,
              dueDate: entity('due_date') || entity('date') || null,
              termsReference: entity('terms_reference') || null,
              notes: entity('notes') || null
            });
            break;
          case 'RECORD_PROCUREMENT':
            commandResult = await this.recordProcurement({
              ...input, recordId: makeId('procurement'),
              procurementType: (entity('procurement_type') || '').toUpperCase(),
              procurementId: entity('procurement_id') || null,
              title: entity('title') || entity('item'),
              description: entity('description') || null,
              supplier: entity('supplier') || entity('counterparty') || null,
              amount: entity('amount'),
              currency: entity('currency'),
              quantity: entity('quantity'),
              unit: entity('capacity_unit') || null,
              scopeReference: entity('scope_reference') || null,
              relatedReference: entity('related_reference') || entity('transaction_reference') || null,
              status: entity('status') || null,
              notes: entity('notes') || null
            });
            break;
          case 'RECORD_FINANCIAL_ENTRY':
            commandResult = await this.recordFinancialEntry({
              ...input, entryId: makeId('finance'),
              entryType: (entity('finance_type') || '').toUpperCase(),
              description: entity('description') || entity('title'),
              amount: entity('amount'),
              currency: entity('currency'),
              category: entity('category'),
              period: entity('allocation_period') || entity('date'),
              projectReference: entity('project_name') || null,
              counterparty: entity('counterparty') || null,
              reference: entity('transaction_reference') || null,
              notes: entity('notes') || null
            });
            break;
          case 'RECORD_RESOURCE':
            commandResult = await this.recordResource({
              ...input, resourceId: makeId('resource'),
              name: entity('resource_name') || entity('title'),
              resourceType: (entity('resource_type') || 'OTHER').toUpperCase(),
              capacity: entity('capacity_amount'),
              allocated: entity('allocated_amount'),
              unit: entity('capacity_unit'),
              period: entity('allocation_period'),
              cost: entity('cost_amount'),
              currency: entity('currency'),
              notes: entity('availability_notes') || entity('notes'),
              projectReference: entity('project_name') || null
            });
            break;
          case 'RECORD_PROJECT':
            commandResult = await this.recordProject({
              ...input, projectId: makeId('project'),
              name: entity('project_name') || entity('title'),
              objective: entity('objective') || entity('description')
            });
            break;
          case 'RECORD_ACTION':
            commandResult = await this.recordAction({
              ...input, actionId: makeId('action'),
              description: entity('description') || task.evidence?.map((item) => item.text).join(' '),
              owner: entity('owner'),
              dueAt: entity('due_date') && /^\d{4}-\d{2}-\d{2}$/.test(entity('due_date'))
                ? Date.parse(entity('due_date') + 'T23:59:59.999Z') : null,
              dependencyIds: Array.isArray(entity('dependency_ids')) ? entity('dependency_ids') : [],
              priority: ['LOW', 'NORMAL', 'HIGH', 'URGENT'].includes((entity('priority') || '').toUpperCase())
                ? (entity('priority') || '').toUpperCase() : 'NORMAL'
            });
            break;
          case 'UPDATE_ACTION':
            commandResult = await this.updateProfessionalAction({
              ...input, actionId: entity('action_id'),
              status: (entity('status') || '').toUpperCase(),
              note: entity('notes') || entity('description')
            });
            break;
          case 'RECORD_DECISION':
            commandResult = await this.recordDecision({
              ...input, decisionId: makeId('decision'),
              question: entity('description') || entity('objective') || task.evidence?.map((item) => item.text).join(' '),
              decision: entity('decision'), rationale: entity('rationale'),
              status: entity('decision') ? 'DECIDED' : 'AWAITING_DECISION'
            });
            break;
          case 'RECORD_MEETING':
            commandResult = await this.recordMeeting({
              ...input, meetingId: makeId('meeting'),
              title: entity('title') || 'Meeting notes',
              notes: entity('notes') || task.evidence?.map((item) => item.text).join(' '),
              attendees: task.entities?.filter((item) => item.type === 'attendee').map((item) => item.value) || []
            });
            break;
          case 'RECORD_LESSON':
            commandResult = await this.recordLesson({
              ...input, lessonId: makeId('lesson'),
              title: entity('title') || 'Professional lesson',
              context: entity('description') || task.evidence?.map((item) => item.text).join(' '),
              whatWorked: entity('what_worked'),
              whatDidNotWork: entity('what_did_not_work'),
              lesson: entity('lesson'),
              reuseWhen: entity('reuse_when'),
              outcome: (entity('outcome') || 'UNSPECIFIED').toUpperCase(),
              projectReference: entity('project_name') || null,
              sourceReferences: task.entities?.filter((item) => item.type === 'source_ids').map((item) => item.value) || []
            });
            break;
          case 'ADD_KNOWLEDGE':
            commandResult = await this.addKnowledge({
              ...input, knowledgeId: makeId('knowledge'),
              title: entity('title') || 'Professional knowledge',
              content: entity('content') || task.evidence?.map((item) => item.text).join(' '),
              tags: task.entities?.filter((item) => item.type === 'tag').map((item) => item.value) || []
            });
            break;
          case 'ADD_RESEARCH_SOURCE':
            commandResult = await this.addResearchSource({
              ...input, sourceId: makeId('source'),
              title: entity('source_title') || entity('title'),
              url: entity('source_url'), publisher: entity('publisher'),
              sourceType: entity('source_type') || 'USER_SUPPLIED',
              jurisdiction: entity('jurisdiction'), topic: entity('topic'),
              effectiveFrom: entity('effective_from'), effectiveTo: entity('effective_to'),
              sourceStatus: entity('source_status') || 'STATUS_UNKNOWN'
            });
            break;
          case 'SEARCH_RESEARCH': {
            const query = entity('research_query') || entity('title') || entity('content');
            if (typeof query !== 'string' || !query.trim()) return fail('PROFESSIONAL_RESEARCH_QUERY_REQUIRED');
            if (typeof searchProfessionalResearch !== 'function') {
              return fail('PROFESSIONAL_RESEARCH_PROVIDER_NOT_CONFIGURED');
            }
            const search = await searchProfessionalResearch({
              actorId, query: query.trim(), jurisdiction: entity('jurisdiction'),
              topic: entity('topic'), providerId: entity('provider_id'),
              toolId: entity('external_tool_id'), limit: 10
            });
            if (!search?.ok || !Array.isArray(search.results)) return search || fail('PROFESSIONAL_RESEARCH_SEARCH_UNAVAILABLE');
            commandResult = await this.importProfessionalResearchResults({
              actorId, taskId: input.taskId, expectedVersion: input.expectedVersion,
              query: query.trim(), results: search.results.slice(0, 10), now
            });
            if (commandResult.ok) {
              commandResult.sourceStatuses = search.sourceStatuses || [];
              commandResult.searchedSourceCount = search.searchedSourceCount || 0;
              commandResult.failedSourceCount = search.failedSourceCount || 0;
              commandResult.externalSearchPerformed = search.externalSearchPerformed === true;
            }
            break;
          }
          case 'CREATE_HANDOVER': {
            if (!task.workProductDraft) return fail('PROFESSIONAL_HANDOVER_DRAFT_REQUIRED');
            const handoverProductId = makeId('handoverdoc');
            commandResult = await this.createHandover({
              ...input, handoverId: makeId('handover'),
              recipient: entity('recipient'),
              summary: task.workProductDraft.content,
              productId: handoverProductId, productVersion: 1
            });
            if (commandResult.ok) {
              commandResult = await this.saveWorkProduct({
                actorId, taskId: target.task.taskId,
                expectedVersion: commandResult.task.version,
                productId: handoverProductId,
                sourceCommandTaskId: task.taskId,
                title: task.workProductDraft.title,
                type: 'HANDOVER',
                content: task.workProductDraft.content,
                requestContext: (task.evidence || []).map((item) => ({ description: item.text }))
              });
            }
            break;
          }
          case 'REQUEST_PROFESSIONAL_REVIEW': {
            const productId = entity('product_id') || target.task.preparedActionRef.workProducts?.slice(-1)[0]?.productId;
            const reviewer = entity('reviewer') || entity('recipient');
            if (!reviewer) return saveClarification('Who is the competent professional who should review this draft?');
            commandResult = await this.requestProfessionalReview({
              ...input, productId, reviewer,
              reviewScope: entity('description') || entity('notes')
            });
            break;
          }
          case 'QUALITY_REVIEW': {
            const latest = target.task.preparedActionRef.workProducts?.slice(-1)[0];
            if (!latest) return fail('PROFESSIONAL_WORK_PRODUCT_NOT_FOUND');
            commandResult = await this.runWorkProductQualityReview({
              ...input, productId: entity('product_id') || latest.productId,
              requirements: (() => {
                const product = (target.task.preparedActionRef.workProducts || [])
                  .filter((item) => item.productId === (entity('product_id') || latest.productId)).slice(-1)[0];
                const linkedPackage = product?.workPackageId
                  ? (target.task.preparedActionRef.workSystem?.workPackages || [])
                    .find((item) => item.id === product.workPackageId)
                  : null;
                return {
                  acceptanceCriteria: linkedPackage?.acceptanceChecks || [],
                  evidenceRequired: linkedPackage?.evidenceRequired === true,
                  evidenceRequirements: linkedPackage?.evidenceRequirements || []
                };
              })()
            });
            break;
          }
          case 'RECORD_PRACTICE_OPERATION':
            commandResult = await this.recordPracticeOperation({
              ...input, operationId: makeId('practice'),
              category: (entity('category') || 'GENERAL_ADMIN').toUpperCase().replace(/[^A-Z_]/g, '_').slice(0, 60),
              description: entity('description') || task.evidence?.map((item) => item.text).join(' ')
            });
            break;
          case 'REQUEST_CHANGE':
            commandResult = await this.recordChangeRequest({
              ...input, changeId: makeId('change'),
              description: entity('description') || task.evidence?.map((item) => item.text).join(' '),
              reason: entity('reason')
            });
            break;
          case 'SEND_CLIENT_ROOM_INVITATION': {
            const record = target.task.preparedActionRef;
            const normalise = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
            const clientReference = entity('client_reference');
            const engagementReference = entity('engagement_id');
            const clientName = entity('client_name');
            const clients = (record.clientRecords || []).filter((item) =>
              item.consentStatus === 'CONSENTED' &&
              (clientReference ? item.clientRef === clientReference
                : clientName ? normalise(item.displayLabel) === normalise(clientName) : false));
            const engagements = (record.engagementRecords || []).filter((item) =>
              clients.some((client) => client.clientRef === item.clientReference) &&
              (engagementReference ? item.engagementId === engagementReference : true));
            if (clients.length !== 1 || engagements.length !== 1) {
              return saveClarification(clients.length === 0
                ? 'Which consented client should receive shared-room access?'
                : clients.length > 1 ? 'Which client should receive shared-room access?'
                  : 'Which engagement should I send the room link for?');
            }
            if (!professionalClientWhatsAppIdentityStore?.listMembers) {
              return fail('PROFESSIONAL_CLIENT_TEAM_STORE_NOT_CONFIGURED');
            }
            commandResult = {
              ok:true,outcome:'PROFESSIONAL_CLIENT_ROOM_INVITATION_REQUESTED',
              clientReference:clients[0].clientRef,
              engagementId:engagements[0].engagementId,
              taskId:target.task.taskId
            };
            break;
          }
          case 'PREPARE_INVOICE_DRAFT': {
            const record = target.task.preparedActionRef;
            const normalise = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
            const clientReference = entity('client_reference');
            const engagementReference = entity('engagement_id');
            const clientName = entity('client_name');
            const clients = (record.clientRecords || []).filter((item) =>
              clientReference ? item.clientRef === clientReference
                : clientName ? normalise(item.displayLabel) === normalise(clientName) : false);
            const engagements = (record.engagementRecords || []).filter((item) =>
              clients.some((client) => client.clientRef === item.clientReference) &&
              (engagementReference ? item.engagementId === engagementReference : true));
            if (clients.length !== 1 || engagements.length !== 1) {
              return saveClarification(clients.length === 0
                ? 'Which client should this invoice draft be for?'
                : clients.length > 1 ? 'Which client should I invoice?'
                  : 'Which engagement should the invoice cover?');
            }
            const clientRef = clients[0].clientRef;
            const engagementId = engagements[0].engagementId;
            const billable = (record.serviceActivities || []).filter((item) =>
              item.activityType === 'TIME_ENTRY' && item.billingStatus === 'BILLABLE' &&
              item.clientReference === clientRef && item.engagementId === engagementId);
            if (!billable.length) {
              const fixedAmountRaw = entity('amount');
              const fixedCurrency = String(entity('currency') || '').toUpperCase();
              const fixedAmount = fixedAmountRaw == null ? null : Number(String(fixedAmountRaw).replace(/,/g,''));
              if (!Number.isFinite(fixedAmount) || fixedAmount <= 0) {
                return saveClarification('There are no billable time entries. What agreed fixed-fee amount should I use? Give the numeric amount and its three-letter currency.');
              }
              if (!/^[A-Z]{3}$/.test(fixedCurrency)) {
                return saveClarification('What three-letter currency applies to the agreed fixed fee, for example ZAR, USD or EUR?');
              }
              const existingFixedDraft = (record.billingRecords || []).some((item)=>
                item.billingType==='INVOICE_DRAFT' && item.engagementId===engagementId &&
                (!Array.isArray(item.sourceActivityIds) || item.sourceActivityIds.length===0));
              if (existingFixedDraft) {
                return saveClarification('A fixed-fee invoice draft already exists for this engagement. Please review that draft before creating another.');
              }
              const dueDateRaw = entity('due_date');
              if (dueDateRaw && !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dueDateRaw)) {
                return saveClarification('What exact invoice due date should I use? Please give it as YYYY-MM-DD.');
              }
              commandResult = await this.recordBilling({
                ...input,recordId:makeId('invoice'),billingType:'INVOICE_DRAFT',
                title:'Fixed-fee invoice draft — ' + clients[0].displayLabel + ' — ' + engagements[0].title,
                clientReference:clientRef,engagementId,
                invoiceReference:entity('invoice_reference') || makeId('invoice-ref'),
                amount:fixedAmount,currency:fixedCurrency,dueDate:dueDateRaw || null,
                sourceActivityIds:[],
                notes:'Prepared from user-stated agreed fixed fee; not independently verified. Expenses excluded. Tax not calculated.'
              });
              break;
            }
            const alreadyInvoiced = new Set((record.billingRecords || [])
              .filter((item) => item.billingType === 'INVOICE_DRAFT')
              .flatMap((item) => Array.isArray(item.sourceActivityIds) ? item.sourceActivityIds : []));
            const unbilled = billable.filter((item) => !alreadyInvoiced.has(item.activityId));
            if (!unbilled.length) {
              return saveClarification('All recorded billable time for this engagement is already linked to an invoice draft.');
            }
            if (unbilled.some((item) => !Number.isFinite(item.hourlyRate) ||
                typeof item.currency !== 'string' || !/^[A-Z]{3}$/.test(item.currency))) {
              return saveClarification('Some billable time entries are missing an explicit hourly rate or currency. Please correct those entries before I prepare the invoice.');
            }
            const currencies = [...new Set(unbilled.map((item) => item.currency))];
            if (currencies.length !== 1) {
              return saveClarification('These billable time entries use more than one currency. Please prepare separate invoices for each currency.');
            }
            if (unbilled.length > 100) {
              return saveClarification('There are more than 100 unbilled time entries. Please split this into smaller invoice periods.');
            }
            const dueDateRaw = entity('due_date');
            if (dueDateRaw && !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dueDateRaw)) {
              return saveClarification('What exact invoice due date should I use? Please give it as YYYY-MM-DD.');
            }
            const total = Math.round(unbilled.reduce((sum, item) =>
              sum + (Number(item.durationMinutes) / 60) * Number(item.hourlyRate), 0) * 100) / 100;
            if (!Number.isFinite(total) || total <= 0) {
              return saveClarification('The recorded billable time does not produce a positive invoice amount. Please review the time entries and rates.');
            }
            commandResult = await this.recordBilling({
              ...input, recordId:makeId('invoice'),
              billingType:'INVOICE_DRAFT',
              title:'Invoice draft — ' + clients[0].displayLabel + ' — ' + engagements[0].title,
              clientReference:clientRef,engagementId,
              invoiceReference:entity('invoice_reference') || makeId('invoice-ref'),
              amount:total,currency:currencies[0],
              dueDate:dueDateRaw || null,
              sourceActivityIds:unbilled.map((item)=>item.activityId),
              notes:'Prepared from recorded billable time entries only. Expenses excluded. Tax not calculated.'
            });
            break;
          }
          case 'INVITE_CLIENT_MEMBER': {
            const record = target.task.preparedActionRef;
            const normalise = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
            const clientReference = entity('client_reference');
            const engagementReference = entity('engagement_id');
            const clientName = entity('client_name');
            const clients = (record.clientRecords || []).filter((item) =>
              (clientReference ? item.clientRef === clientReference
                : clientName ? normalise(item.displayLabel) === normalise(clientName) : false));
            const engagements = (record.engagementRecords || []).filter((item) =>
              clients.some((client) => client.clientRef === item.clientReference) &&
              (engagementReference ? item.engagementId === engagementReference : true));
            if (clients.length !== 1 || engagements.length !== 1) {
              return saveClarification(clients.length === 0
                ? 'Which existing client should I invite?'
                : clients.length > 1 ? 'Which client should I invite?'
                  : 'Which engagement should this client join?');
            }
            const clientPhone = entity('client_phone');
            if (!clientPhone) return saveClarification('What WhatsApp number should receive the invitation?');
            const roleText = normalise(entity('member_role') || 'contributor').replace(/ /g,'_');
            const role = ({client_lead:'CLIENT_LEAD',lead:'CLIENT_LEAD',contributor:'CONTRIBUTOR',viewer:'VIEWER',
              client_decision_maker:'CLIENT_DECISION_MAKER',decision_maker:'CLIENT_DECISION_MAKER'}[roleText] || roleText.toUpperCase());
            if (!['CLIENT_LEAD','CONTRIBUTOR','VIEWER','CLIENT_DECISION_MAKER'].includes(role)) {
              return saveClarification('Which access role should this member have: client lead, contributor, viewer or decision maker?');
            }
            commandResult = await this.issueClientWhatsAppInvitation({
              ...input, clientRef: clients[0].clientRef,
              engagementId: engagements[0].engagementId, clientPhone,
              memberRole: role, consentVersion: entity('consent_version') || 'CLIENT_WHATSAPP_LINK_V1'
            });
            break;
          }
          case 'REPLY_TO_CLIENT': {
            const record = target.task.preparedActionRef;
            const normalise = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
            const clientReference = entity('client_reference');
            const engagementReference = entity('engagement_id');
            const clientName = entity('client_name');
            const clients = (record.clientRecords || []).filter((item)=>
              item.consentStatus==='CONSENTED' &&
              (clientReference ? item.clientRef===clientReference
                : clientName ? normalise(item.displayLabel)===normalise(clientName) : false));
            const engagements = (record.engagementRecords || []).filter((item)=>
              clients.some((client)=>client.clientRef===item.clientReference) &&
              (engagementReference ? item.engagementId===engagementReference : true));
            if (clients.length!==1 || engagements.length!==1) {
              return saveClarification(clients.length===0
                ? 'Which consented client should receive this reply?'
                : clients.length>1 ? 'Which client should receive this reply?'
                  : 'Which engagement should this reply relate to?');
            }
            const messageText = entity('content') || entity('description');
            if (typeof messageText!=='string' || !messageText.trim() || messageText.length>4000) {
              return saveClarification('What exact message should I send to the client? Keep it under 4,000 characters.');
            }
            const recipientText = normalise(entity('recipient'));
            const recipientScope = /team|all members|everyone|whole group/.test(recipientText) ? 'TEAM' : 'CLIENT_LEAD';
            commandResult = {
              ok:true,outcome:'PROFESSIONAL_CLIENT_REPLY_REQUESTED',
              taskId:target.task.taskId,clientReference:clients[0].clientRef,
              engagementId:engagements[0].engagementId,
              messageText:messageText.trim(),recipientScope
            };
            break;
          }
          case 'SHARE_CLIENT_DOCUMENT': {
            const record = target.task.preparedActionRef;
            const normalise = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
            const clientReference = entity('client_reference');
            const engagementReference = entity('engagement_id');
            const clientName = entity('client_name');
            const clients = (record.clientRecords || []).filter((item)=>
              item.consentStatus==='CONSENTED' &&
              (clientReference ? item.clientRef===clientReference
                : clientName ? normalise(item.displayLabel)===normalise(clientName) : false));
            const engagements = (record.engagementRecords || []).filter((item)=>
              clients.some((client)=>client.clientRef===item.clientReference) &&
              (engagementReference ? item.engagementId===engagementReference : true));
            if (clients.length!==1 || engagements.length!==1) {
              return saveClarification(clients.length===0
                ? 'Which consented client should receive the document?'
                : clients.length>1 ? 'Which client should receive the document?'
                  : 'Which engagement should I share the document with?');
            }
            const vaultItemId = entity('vault_item_id') || entity('document_id');
            if (!vaultItemId) return saveClarification('Which saved Vault document should I share? Give me its document reference.');
            commandResult = await this.shareClientDocument({
              ...input,clientRef:clients[0].clientRef,
              engagementId:engagements[0].engagementId,
              vaultItemId,title:entity('document_title') || entity('title') || null
            });
            break;
          }
          case 'SHARE_CLIENT_ITEM': {
            const record = target.task.preparedActionRef;
            const normalise = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
            const clientReference = entity('client_reference');
            const engagementReference = entity('engagement_id');
            const clientName = entity('client_name');
            const clients = (record.clientRecords || []).filter((item) =>
              item.consentStatus === 'CONSENTED' &&
              (clientReference ? item.clientRef === clientReference
                : clientName ? normalise(item.displayLabel) === normalise(clientName) : true));
            const engagements = (record.engagementRecords || []).filter((item) =>
              clients.some((client) => client.clientRef === item.clientReference) &&
              (engagementReference ? item.engagementId === engagementReference : true));
            if (clients.length !== 1 || engagements.length !== 1) {
              return saveClarification(clients.length === 0
                ? 'Which client has consented to receive this information?'
                : clients.length > 1
                  ? 'Which client should receive this information?'
                  : 'Which client engagement should I share this with?');
            }
            const itemType = String(entity('item_type') || 'UPDATE').toUpperCase();
            const title = entity('title');
            const content = entity('content') || entity('description') || task.evidence?.map((item) => item.text).join(' ');
            if (!title || !content) {
              return saveClarification(!title
                ? 'What title should I put on the information you want to share?'
                : 'What exact information should I share with the client?');
            }
            commandResult = await this.shareClientItem({
              ...input, clientRef: clients[0].clientRef,
              engagementId: engagements[0].engagementId, itemType, title, content
            });
            break;
          }
          case 'START_CLIENT_INTAKE': {
            const clientName = entity('client_name') || entity('recipient') || '';
            const engagementTitle = entity('engagement_title') || '';
            const scope = entity('scope') || null;
            const deliverable = entity('deliverable') || null;
            if (!clientName.trim() || !engagementTitle.trim()) {
              return fail('PROFESSIONAL_CLIENT_INTAKE_DETAILS_REQUIRED');
            }
            if (clientName.length > 160 || engagementTitle.length > 240 ||
                (scope && scope.length > 4000) || (deliverable && deliverable.length > 2000)) {
              return fail('PROFESSIONAL_CLIENT_INTAKE_DETAILS_INVALID');
            }
            const stableWorkId = target.task.taskId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
            const clientRef = 'client-' + stableWorkId;
            const engagementId = 'mandate-' + stableWorkId;
            const existingClient = (target.task.preparedActionRef.clientRecords || [])
              .find((item) => item.clientRef === clientRef);
            let clientResult = existingClient
              ? { ok: true, task: target.task, entry: existingClient, replay: true }
              : await this.recordClientContext({
                  ...input, clientRef, displayLabel: clientName.trim(),
                  consentStatus: (entity('consent_status') || 'NOT_RECORDED').toUpperCase(),
                  notes: entity('notes') || null
                });
            if (!clientResult.ok) return clientResult;
            const existingMandate = (clientResult.task.preparedActionRef.engagementRecords || [])
              .find((item) => item.engagementId === engagementId);
            const mandateResult = existingMandate
              ? { ok: true, task: clientResult.task, entry: existingMandate, replay: true }
              : await this.recordEngagement({
                  actorId, taskId: target.task.taskId,
                  expectedVersion: clientResult.task.version,
                  recordId: engagementId, engagementId,
                  engagementType: 'MANDATE', clientReference: clientRef,
                  title: engagementTitle.trim(), scope, deliverable,
                  notes: 'Draft client intake mandate. Terms and client acceptance are not verified.'
                });
            if (!mandateResult.ok) {
              return fail('PROFESSIONAL_CLIENT_INTAKE_PARTIALLY_RECORDED', {
                clientCreated: true, clientReference: clientRef,
                engagementCreated: false, recoveryRequired: true,
                reason: mandateResult.code
              });
            }
            commandResult = {
              ok: true, outcome: 'PROFESSIONAL_CLIENT_INTAKE_STARTED',
              client: clientResult.entry || existingClient,
              engagement: mandateResult.entry || existingMandate,
              task: mandateResult.task,
              replay: Boolean(clientResult.replay && mandateResult.replay),
              consentStatus: clientResult.entry?.consentStatus || existingClient?.consentStatus || 'NOT_RECORDED',
              contractExecuted: false, clientAccepted: false
            };
            break;
          }
          case 'RECORD_CLIENT_CONTEXT':
            commandResult = await this.recordClientContext({
              ...input, clientRef: entity('client_reference') || makeId('client'),
              displayLabel: entity('title') || entity('recipient'),
              consentStatus: (entity('consent_status') || 'NOT_RECORDED').toUpperCase(),
              notes: entity('notes')
            });
            break;
          default:
            return fail('PROFESSIONAL_WORK_ACTION_UNSUPPORTED');
        }
        if (!commandResult?.ok) return commandResult || fail('PROFESSIONAL_WORK_COMMAND_FAILED');
        const receipt = await transitionTask(taskStore, {
          actorId, taskId: task.taskId, expectedVersion: found.task.version,
          nextStatus: 'PREPARED',
          patch: { preparedActionRef: {
            kind: 'PROFESSIONAL_WORK_COMMAND_RECEIPT',
            actorId, taskId: task.taskId, targetTaskId: target.task.taskId,
            action, resultOutcome: commandResult.outcome || action,
            targetVersion: commandResult.task?.version || target.task.version,
            recordedAt: now,
            externalActionsPerformed: false,
            professionalApprovalGranted: false,
            professionalSignOffGranted: false
          } }
        }, now);
        return receipt.ok
          ? { ok: true, outcome: 'PROFESSIONAL_WORK_COMMAND_APPLIED',
              command: action, targetTaskId: target.task.taskId, result: commandResult,
              task: receipt.task }
          : fail('PROFESSIONAL_WORK_COMMAND_RECEIPT_PENDING', { retrySafe: true, reason: receipt.code });
      }

      if (action !== 'START_WORK' && action !== 'SAVE_WORK_PRODUCT') {
        return saveClarification('Let us first set up the professional workstream. What is the project or assignment about?');
      }


      if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) {
        return fail('PROFESSIONAL_WORK_TASK_STATE_CONFLICT');
      }

      const suppliedContext = isRecord(professionalWorkContext) ? professionalWorkContext : {};
      const compileContext = suppliedContext.ok === true && isRecord(suppliedContext.context)
        ? suppliedContext.context
        : suppliedContext;
      const compiled = buildUniversalProfessionalWorkSystem(compileContext, {
        purpose: task.evidence?.map((item) => item.text).join(' ').slice(0, 1200) || null,
        objective: task.entities?.find((item) => ['task', 'objective', 'work'].includes(item.type))?.value || null,
        jurisdiction: compileContext.jurisdiction || 'UNKNOWN'
      });
      if (!compiled.ok) return fail(compiled.code || 'PROFESSIONAL_WORK_COMPILATION_FAILED');

      const workRecord = {
        kind: 'UNIVERSAL_PROFESSIONAL_WORK_RECORD',
        schemaVersion: 1,
        actorId,
        taskId: task.taskId,
        intent: task.intent,
        sourceEvidence: task.evidence || [],
        workSystem: compiled,
        lifecycle: buildProfessionalWorkLifecycle({
          purpose: task.evidence?.map((item) => item.text).join(' ').slice(0, 1200) || null,
          requirements: task.requirements || [],
          evidence: task.evidence || [],
          reviewRequired: Boolean(compileContext.specialistReviewRequirements?.competentProfessionalReviewRequired)
        }, compileContext),
        lifecycleHistory: [],
        state: compiled.status === 'SPECIALIST_WORK_DISCOVERY_REQUIRED'
          ? 'DISCOVERY_REQUIRED'
          : 'WORK_PLAN_PREPARED',
        externalActionsPerformed: false,
        professionalApprovalGranted: false,
        professionalSignOffGranted: false,
        workProducts: [],
        operatingBrief: null
      };
      workRecord.operatingBrief = buildProfessionalOperatingBrief(workRecord, { now });
      const saved = await transitionTask(taskStore, {
        actorId,
        taskId: task.taskId,
        expectedVersion: found.task.version,
        nextStatus: 'PREPARED',
        patch: {
          preparedActionRef: workRecord,
          confirmedInputs: (task.evidence || []).map((item) => ({
            key: 'user_request',
            value: item.text,
            evidence: item
          }))
        }
      }, now);
      if (!saved.ok) return fail('PROFESSIONAL_WORK_RECORD_PERSISTENCE_PENDING', { reason: saved.code, retrySafe: true });
      if (action === 'SAVE_WORK_PRODUCT') {
        if (!task.workProductDraft) return fail('PROFESSIONAL_WORK_PRODUCT_DRAFT_REQUIRED');
        const product = await this.saveWorkProduct({
          actorId, taskId: task.taskId, expectedVersion: saved.task.version,
          productId: 'product-' + task.taskId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
          sourceCommandTaskId: task.taskId,
          title: task.workProductDraft.title, type: task.workProductDraft.type,
          content: task.workProductDraft.content,
          requestContext: (task.evidence || []).map((item) => ({ description: item.text }))
        });
        if (!product.ok) return product;
        return { ok: true, outcome: 'PROFESSIONAL_WORK_PRODUCT_DRAFT_SAVED',
          task: product.task, workRecord: product.task.preparedActionRef,
          workProducts: product.workProducts };
      }
      return {
        ok: true,
        outcome: workRecord.state === 'DISCOVERY_REQUIRED'
          ? 'PROFESSIONAL_WORK_DISCOVERY_REQUIRED'
          : 'PROFESSIONAL_WORK_PLAN_PREPARED',
        ...(workRecord.state === 'DISCOVERY_REQUIRED'
          ? { message: compiled.discovery?.questions?.[0] || 'What work are you trying to complete, in your own words?' }
          : { message: 'I have opened your professional workstream and prepared its work plan. What would you like to tackle first?' }),
        task: saved.task,
        workRecord
      };
    },

    async list({ actorId, includeClosed = false } = {}) {
      if (typeof actorId !== 'string' || !actorId.trim()) return fail('INVALID_TASK_ACTOR');
      if (typeof taskStore.listByActor !== 'function') return fail('TASK_LIST_UNAVAILABLE');
      try {
        const tasks = await taskStore.listByActor(actorId);
        const work = tasks.filter((item) =>
          item.capabilityId === this.capabilityId &&
          item.intent === 'WORK_ASSISTANT' &&
          item.preparedActionRef?.kind === 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' &&
          (includeClosed || !['COMPLETED', 'FAILED', 'CANCELLED'].includes(item.status))
        );
        return { ok: true, outcome: 'PROFESSIONAL_WORK_LISTED', tasks: work };
      } catch (_) {
        return fail('PROFESSIONAL_WORK_LIST_UNAVAILABLE', { retrySafe: true });
      }
    },

    async resume({ actorId, taskId } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.capabilityId !== this.capabilityId ||
          found.task.intent !== 'WORK_ASSISTANT' ||
          found.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD') {
        return fail('PROFESSIONAL_WORK_TASK_NOT_FOUND');
      }
      return {
        ok: true,
        outcome: 'PROFESSIONAL_WORK_RESUMED',
        task: found.task,
        workRecord: found.task.preparedActionRef,
        nextStep: found.task.preparedActionRef.workSystem?.workPackages?.find((item) =>
          !['COMPLETED', 'APPROVED'].includes(item.status)
        ) || null
      };
    },

    async advance({ actorId, taskId, expectedVersion, workPackageId, note, evidence, now = Date.now() } = {}) {
      if (typeof note !== 'string' || !note.trim() || note.length > 2000) {
        return fail('PROFESSIONAL_WORK_PROGRESS_NOTE_REQUIRED');
      }
      if (typeof workPackageId !== 'string' || !/^work-\d{3}$/.test(workPackageId)) {
        return fail('PROFESSIONAL_WORK_PACKAGE_ID_INVALID');
      }
      if (evidence != null && (!isRecord(evidence) ||
          typeof evidence.description !== 'string' || !evidence.description.trim() ||
          evidence.description.length > 1000 ||
          (evidence.reference != null && (typeof evidence.reference !== 'string' || evidence.reference.length > 500)))) {
        return fail('PROFESSIONAL_WORK_EVIDENCE_INVALID');
      }
      const updated = await updatePreparedTaskRecord(taskStore, {
        actorId, taskId, expectedVersion,
        update: (record) => {
          const packages = record.workSystem?.workPackages;
          if (!Array.isArray(packages)) throw new Error('WORK_PACKAGES_UNAVAILABLE');
          const index = packages.findIndex((item) => item.id === workPackageId);
          if (index < 0) throw new Error('WORK_PACKAGE_NOT_FOUND');
          const current = packages[index];
          if (['APPROVED', 'COMPLETED', 'READY_FOR_REVIEW'].includes(current.status)) throw new Error('WORK_PACKAGE_ALREADY_CLOSED_OR_IN_REVIEW');
          if ((current.progressNotes || []).length >= 50 || (current.evidence || []).length >= 30) {
            throw new Error('WORK_PACKAGE_RECORD_LIMIT_REACHED');
          }
          packages[index] = {
            ...current,
            status: 'IN_PROGRESS',
            progressNotes: [...(current.progressNotes || []), {
              text: note.trim(), recordedAt: now
            }],
            evidence: evidence
              ? [...(current.evidence || []), { ...evidence, recordedAt: now }]
              : current.evidence || []
          };
          record.state = 'WORK_IN_PROGRESS';
          record.updatedAt = now;
          record.operatingBrief = buildProfessionalOperatingBrief(record, { now });
          return record;
        }
      }, now);
      return updated.ok
        ? { ok: true, outcome: 'PROFESSIONAL_WORK_PROGRESS_RECORDED', task: updated.task, workRecord: updated.task.preparedActionRef }
        : updated;
    },

    async saveWorkProduct({ actorId, taskId, expectedVersion, productId, title, type, content, evidence = [], requestContext = [], lifecycleStageId = 'execution-support', workPackageId = null, deliverableReference = null, sourceCommandTaskId = null, now = Date.now() } = {}) {
      if (typeof productId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(productId) ||
          typeof title !== 'string' || !title.trim() || title.length > 180 ||
          typeof type !== 'string' || !/^[A-Z_]{2,40}$/.test(type) ||
          typeof content !== 'string' || !content.trim() || content.length > 20000 ||
          !Array.isArray(evidence) || evidence.length > 30 ||
          evidence.some((item) => !isRecord(item) ||
            typeof item.description !== 'string' || !item.description.trim() ||
            item.description.length > 1000) ||
          !Array.isArray(requestContext) || requestContext.length > 6 ||
          requestContext.some((item) => !isRecord(item) ||
            typeof item.description !== 'string' || !item.description.trim() ||
            item.description.length > 2000)) {
        return fail('PROFESSIONAL_WORK_PRODUCT_INVALID');
      }
      const updated = await updatePreparedTaskRecord(taskStore, {
        actorId, taskId, expectedVersion,
        update: (record) => {
          if (!Array.isArray(record.workProducts)) record.workProducts = [];
          const previous = record.workProducts.filter((item) => item.productId === productId);
          if (sourceCommandTaskId && previous.some((item) => item.sourceCommandTaskId === sourceCommandTaskId)) return record;
          if (previous.length >= 30) throw new Error('WORK_PRODUCT_VERSION_LIMIT_REACHED');
          const latest = previous[previous.length - 1];
          const version = latest ? latest.version + 1 : 1;
          const lifecycleStage = Array.isArray(record.lifecycle?.stages)
            ? record.lifecycle.stages.find((stage) => stage.id === lifecycleStageId) : null;
          if (!lifecycleStage) throw new Error('PROFESSIONAL_WORK_LIFECYCLE_STAGE_NOT_FOUND');
          const packages = Array.isArray(record.workSystem?.workPackages) ? record.workSystem.workPackages : [];
          const linkedPackage = workPackageId
            ? packages.find((item) => item.id === workPackageId) : null;
          if (workPackageId && !linkedPackage) throw new Error('PROFESSIONAL_WORK_PACKAGE_NOT_FOUND');
          if (deliverableReference && (!linkedPackage ||
              String(linkedPackage.output || '').trim().toLocaleLowerCase() !== deliverableReference.trim().toLocaleLowerCase())) {
            throw new Error('PROFESSIONAL_DELIVERABLE_REFERENCE_MISMATCH');
          }
          // A new draft version invalidates outstanding review requests
          // for older versions of this same product. Keep the history, but
          // never let an old review be mistaken for review of the new draft.
          if (Array.isArray(record.professionalReviews)) {
            record.professionalReviews = record.professionalReviews.map((request) =>
              request.productId === productId &&
              request.productVersion < version &&
              ['REQUESTED', 'IN_REVIEW'].includes(request.status)
                ? { ...request, status: 'SUPERSEDED', supersededAt: now,
                    supersededByProductVersion: version }
                : request
            );
          }
          record.workProducts.push({
            productId, version, title: title.trim(), type,
            lifecycleStageId,
            ...(linkedPackage ? {
              workPackageId: linkedPackage.id,
              workPackageInstruction: linkedPackage.instruction,
              expectedDeliverable: linkedPackage.output || null
            } : {}),
            ...(deliverableReference ? { deliverableReference: deliverableReference.trim().slice(0, 300) } : {}),
            content: content.trim(),
            evidence: evidence.map((item) => ({
              ...(typeof item.sourceEvidenceId === 'string' ? { evidenceId: item.sourceEvidenceId } : {}),
              description: item.description.trim(),
              provenance: item.provenance || 'USER_SUPPLIED_SOURCE',
              verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED',
              ...(typeof item.sourceTitle === 'string' ? { sourceTitle: item.sourceTitle.slice(0, 180) } : {}),
              ...(typeof item.reference === 'string' ? { reference: item.reference.slice(0, 500) } : {})
            })),
            requestContext: requestContext.map((item) => ({
              description: item.description.trim(),
              provenance: 'USER_SUPPLIED_REQUEST_CONTEXT'
            })),
            status: 'DRAFT',
            createdAt: now,
            createdBy: actorId,
            supersedesVersion: latest?.version || null,
            sourceCommandTaskId,
            approvalGranted: false,
            professionalSignOffGranted: false
          });
          for (const item of evidence) {
            if (typeof item.sourceEvidenceId !== 'string') continue;
            const libraryItem = (record.evidenceLibrary || []).find((candidate) =>
              candidate.evidenceId === item.sourceEvidenceId);
            if (!libraryItem) continue;
            if (!isRecord(libraryItem.links)) libraryItem.links = { workPackageIds: [], productVersions: [] };
            if (!Array.isArray(libraryItem.links.productVersions)) libraryItem.links.productVersions = [];
            if (!libraryItem.links.productVersions.some((link) =>
              link.productId === productId && link.version === version)) {
              libraryItem.links.productVersions.push({ productId, version });
            }
          }
          record.state = 'WORK_PRODUCT_DRAFTED';
          record.updatedAt = now;
          record.operatingBrief = buildProfessionalOperatingBrief(record, { now });
          return record;
        }
      }, now);
      return updated.ok
        ? { ok: true, outcome: 'PROFESSIONAL_WORK_PRODUCT_DRAFT_SAVED', task: updated.task, workProducts: updated.task.preparedActionRef.workProducts }
        : updated;
    },

    async attachWorkEvidence({ actorId, taskId, expectedVersion, evidenceId, description, reference = null, sourceTitle = null, workPackageId = null, productId = null, now = Date.now() } = {}) {
      if (typeof evidenceId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(evidenceId) ||
          typeof description !== 'string' || !description.trim() || description.length > 1000 ||
          (reference != null && (typeof reference !== 'string' || reference.length > 1000)) ||
          (sourceTitle != null && (typeof sourceTitle !== 'string' || sourceTitle.length > 180))) {
        return fail('PROFESSIONAL_EVIDENCE_INPUT_INVALID');
      }
      const updated = await updatePreparedTaskRecord(taskStore, {
        actorId, taskId, expectedVersion,
        update: (record) => {
          const packages = Array.isArray(record.workSystem?.workPackages) ? record.workSystem.workPackages : [];
          const linkedPackage = workPackageId ? packages.find((item) => item.id === workPackageId) : null;
          if (workPackageId && !linkedPackage) throw new Error('PROFESSIONAL_WORK_PACKAGE_NOT_FOUND');
          if (!Array.isArray(record.evidenceLibrary)) record.evidenceLibrary = [];
          if (record.evidenceLibrary.some((item) => item.evidenceId === evidenceId)) {
            throw new Error('PROFESSIONAL_EVIDENCE_ALREADY_EXISTS');
          }
          if (record.evidenceLibrary.length >= 1000) throw new Error('PROFESSIONAL_EVIDENCE_LIBRARY_LIMIT_REACHED');
          const evidence = {
            evidenceId, description: description.trim(),
            ...(sourceTitle ? { sourceTitle: sourceTitle.trim() } : {}),
            ...(reference ? { reference: reference.trim() } : {}),
            provenance: 'USER_SUPPLIED_SOURCE',
            verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED',
            recordedAt: now, recordedBy: actorId,
            links: {
              workPackageIds: linkedPackage ? [linkedPackage.id] : [],
              productVersions: []
            }
          };
          if (linkedPackage) {
            if (!Array.isArray(record.workPackageEvidence)) record.workPackageEvidence = [];
            if (record.workPackageEvidence.length >= 500) throw new Error('PROFESSIONAL_WORK_PACKAGE_EVIDENCE_LIMIT_REACHED');
            record.workPackageEvidence.push({ ...evidence, workPackageId: linkedPackage.id });
          }
          let newProduct = null;
          if (productId) {
            const products = Array.isArray(record.workProducts) ? record.workProducts : [];
            const previous = products.filter((item) => item.productId === productId).slice(-1)[0];
            if (!previous) throw new Error('WORK_PRODUCT_NOT_FOUND');
            if (previous.workPackageId && linkedPackage && previous.workPackageId !== linkedPackage.id) {
              throw new Error('PROFESSIONAL_EVIDENCE_PACKAGE_MISMATCH');
            }
            const versionCount = products.filter((item) => item.productId === productId).length;
            if (versionCount >= 30) throw new Error('WORK_PRODUCT_VERSION_LIMIT_REACHED');
            newProduct = {
              ...previous,
              version: previous.version + 1,
              evidence: [...(Array.isArray(previous.evidence) ? previous.evidence : []), evidence].slice(-30),
              createdAt: now,
              createdBy: actorId,
              supersedesVersion: previous.version,
              sourceCommandTaskId: null,
              status: 'DRAFT',
              approvalGranted: false,
              professionalSignOffGranted: false
            };
            products.push(newProduct);
            record.workProducts = products;
            evidence.links.productVersions.push({ productId, version: newProduct.version });
          }
          record.evidenceLibrary.push(evidence);
          record.state = 'WORK_EVIDENCE_RECORDED';
          record.updatedAt = now;
          record.operatingBrief = buildProfessionalOperatingBrief(record, { now });
          return record;
        }
      }, now);
      return updated.ok
        ? { ok: true, outcome: 'PROFESSIONAL_WORK_EVIDENCE_ATTACHED',
            task: updated.task, evidence: evidenceId,
            product: productId ? updated.task.preparedActionRef.workProducts.filter((item) => item.productId === productId).slice(-1)[0] : null }
        : updated;
    },

    async getOperatingDashboard({ actorId, taskId } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.capabilityId !== this.capabilityId ||
          found.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD') {
        return fail('PROFESSIONAL_WORK_TASK_NOT_FOUND');
      }
      return buildProfessionalOperatingDashboard(found.task.preparedActionRef);
    },

    async getDailyBriefing({ actorId, taskId, now = Date.now() } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.capabilityId !== this.capabilityId ||
          found.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          found.task.preparedActionRef.actorId !== actorId) {
        return fail('PROFESSIONAL_WORK_TASK_NOT_FOUND');
      }
      return buildProfessionalDailyBriefing(found.task.preparedActionRef, { now });
    },

    async getGrowthOpportunities({ actorId, taskId, now = Date.now(), horizonDays = 14 } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.capabilityId !== this.capabilityId ||
          found.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          found.task.preparedActionRef.actorId !== actorId) {
        return fail('PROFESSIONAL_WORK_TASK_NOT_FOUND');
      }
      return buildProfessionalOpportunitySignals(found.task.preparedActionRef, { now, horizonDays });
    },

    async setReminderPreference({ actorId, taskId, expectedVersion, enabled, consentConfirmed = false,
      leadTimesMs, timeZone = 'Africa/Johannesburg', now = Date.now() } = {}) {
      if (typeof enabled !== 'boolean' || !Number.isSafeInteger(expectedVersion)) {
        return fail('PROFESSIONAL_REMINDER_PREFERENCE_INPUT_INVALID');
      }
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.version !== expectedVersion) return fail('TASK_VERSION_CONFLICT');
      const preview = setProfessionalReminderPreference(structuredClone(found.task.preparedActionRef), {
        actorId, enabled, consentConfirmed, leadTimesMs, timeZone, now
      });
      if (!preview.ok) return preview;
      const updated = await updatePreparedTaskRecord(taskStore, {
        actorId, taskId, expectedVersion,
        update: (record) => {
          const result = setProfessionalReminderPreference(record, {
            actorId, enabled, consentConfirmed, leadTimesMs, timeZone, now
          });
          if (!result.ok) throw new Error(result.code);
          return record;
        }
      }, now);
      if (!updated.ok) return updated;
      return { ok: true, outcome: enabled ? 'PROFESSIONAL_REMINDERS_ENABLED' : 'PROFESSIONAL_REMINDERS_DISABLED',
        preference: { ...updated.task.preparedActionRef.reminderPreference },
        task: updated.task };
    },

    async getReminderPlan({ actorId, taskId, now = Date.now() } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.capabilityId !== this.capabilityId ||
          found.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          found.task.preparedActionRef.actorId !== actorId) {
        return fail('PROFESSIONAL_WORK_TASK_NOT_FOUND');
      }
      return planProfessionalWorkReminders(found.task.preparedActionRef, { actorId, now });
    },

    async getResearchKnowledgeBrief({ actorId, taskId, query = '', limit = 12, now = Date.now() } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.capabilityId !== this.capabilityId ||
          found.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD') {
        return fail('PROFESSIONAL_WORK_TASK_NOT_FOUND');
      }
      if (typeof query !== 'string' || query.length > 300 ||
          !Number.isInteger(limit) || limit < 1 || limit > 30 || !Number.isFinite(now)) {
        return fail('PROFESSIONAL_RESEARCH_QUERY_INVALID');
      }
      const record = found.task.preparedActionRef;
      return buildProfessionalResearchKnowledgeBrief(record, query, { limit, now });
    },

    async importProfessionalResearchResults({ actorId, taskId, expectedVersion, query, results, now = Date.now() } = {}) {
      if (typeof query !== 'string' || !query.trim() || query.length > 300 ||
          !Array.isArray(results) || results.length > 30 || !Number.isFinite(now)) {
        return fail('PROFESSIONAL_RESEARCH_RESULTS_INVALID');
      }
      const saved = [];
       let contentCapturedCount = 0;
       let structuredClaimCount = 0;
      let version = expectedVersion;
      for (let index = 0; index < results.length; index += 1) {
        const item = results[index];
        const publishedAt = item?.publishedAt == null ? null :
          Number.isFinite(item.publishedAt) ? item.publishedAt :
          typeof item.publishedAt === 'string' && Number.isFinite(Date.parse(item.publishedAt))
            ? Date.parse(item.publishedAt) : NaN;
        if (!isRecord(item) || typeof item.title !== 'string' || !item.title.trim() ||
            item.title.length > 300 ||
            (item.url != null && (typeof item.url !== 'string' || item.url.length > 2000 ||
              !/^https?:\/\//i.test(item.url))) ||
            (item.publisher != null && (typeof item.publisher !== 'string' || item.publisher.length > 180)) ||
            (item.snippet != null && (typeof item.snippet !== 'string' || item.snippet.length > 4000)) ||
            (item.abstract != null && (typeof item.abstract !== 'string' || item.abstract.length > 8000)) ||
             (item.contentText != null && (typeof item.contentText !== 'string' || item.contentText.length > 12000)) ||
            (item.claims != null && (!Array.isArray(item.claims) || item.claims.length > 20 ||
              item.claims.some((claim) => !isRecord(claim) ||
                typeof claim.claimKey !== 'string' || !claim.claimKey.trim() || claim.claimKey.length > 180 ||
                !['AFFIRMS', 'DENIES'].includes(claim.position) ||
                (claim.statement != null && (typeof claim.statement !== 'string' || claim.statement.length > 500))))) ||
            (item.publishedAt != null && !Number.isFinite(publishedAt))) {
          return fail('PROFESSIONAL_RESEARCH_RESULT_UNTRUSTED_OR_INVALID', { savedCount: saved.length });
        }
        const sourceId = 'research-' + String(taskId).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48) +
          '-' + now.toString(36) + '-' + index.toString(36);
        const recorded = await this.addResearchSource({
          actorId, taskId, expectedVersion: version, sourceId,
          title: item.title.trim(), publisher: item.publisher || null,
          url: item.url || null, publishedAt,
          sourceType: typeof item.sourceType === 'string' ? item.sourceType.slice(0, 80) : 'EXTERNAL_SEARCH_RESULT',
          jurisdiction: typeof item.jurisdiction === 'string' ? item.jurisdiction.slice(0, 120) : null,
          topic: typeof item.topic === 'string' ? item.topic.slice(0, 240) : query.trim(),
          sourceProviderId: item.sourceProviderId || null,
          sourceToolId: item.sourceToolId || null,
          sourceProviderIds: Array.isArray(item.sourceProviderIds) ? item.sourceProviderIds : [],
          sourceToolIds: Array.isArray(item.sourceToolIds) ? item.sourceToolIds : [],
          claims: Array.isArray(item.claims) ? item.claims : [],
           contentText: item.contentText || null,
          notes: [item.snippet, item.abstract].filter((value) => typeof value === 'string' && value.trim())
            .join('\\n\\n').slice(0, 8000) || null,
          now
        });
        if (!recorded.ok) return { ...recorded, savedCount: saved.length };
        version = recorded.task.version;
         if (typeof item.contentText === 'string' && item.contentText.trim()) contentCapturedCount += 1;
         structuredClaimCount += Array.isArray(item.claims) ? item.claims.length : 0;
        saved.push({ sourceId, title: item.title.trim(), url: item.url || null,
          publisher: item.publisher || null, sourceProviderId: item.sourceProviderId || null,
          sourceToolId: item.sourceToolId || null,
          sourceProviderIds: Array.isArray(item.sourceProviderIds) ? item.sourceProviderIds : [],
          sourceToolIds: Array.isArray(item.sourceToolIds) ? item.sourceToolIds : [],
          verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED' });
      }
      return { ok: true, task: { taskId, version }, query: query.trim(), savedCount: saved.length,
         contentCapturedCount, contentMissingCount: saved.length - contentCapturedCount,
         structuredClaimCount,
        sources: saved, status: 'SAVED_UNVERIFIED_RESEARCH_RESULTS',
        limitations: ['Provider results are stored as unverified source leads.',
          'The provider result does not establish source authenticity, authority, accuracy or currentness.'] };
    },

    async recordWorkPlan({ actorId, taskId, expectedVersion, planId, title, objective,
      targetDate = null, estimatedEffort = null, budget = null, peopleAndRoles = null,
      materialsAndTools = null, dependencies = null, constraints = null, risks = null,
      successCriteria = null, now = Date.now() } = {}) {
      const optional = [targetDate, estimatedEffort, budget, peopleAndRoles, materialsAndTools,
        dependencies, constraints, risks, successCriteria];
      if (typeof planId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(planId) ||
          typeof title !== 'string' || !title.trim() || title.length > 180 ||
          typeof objective !== 'string' || !objective.trim() || objective.length > 3000 ||
          optional.some((value) => value != null && (typeof value !== 'string' || value.length > 2000)) ||
          (targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(targetDate))) {
        return fail('PROFESSIONAL_WORK_PLAN_INVALID');
      }
      return appendRegister({ actorId, taskId, expectedVersion, register: 'plans',
        entry: { planId, title: title.trim(), objective: objective.trim(), targetDate,
          estimatedEffort, budget, peopleAndRoles, materialsAndTools, dependencies,
          constraints, risks, successCriteria, status: 'DRAFT',
          planningStatus: 'ESTIMATES_AND_AVAILABILITY_NOT_VERIFIED',
          approvalsRequired: true, approvalStatus: 'NOT_APPROVED',
          externalResourcesReserved: false, provenance: 'USER_SUPPLIED_PLANNING_INPUT' }, now });
    },

    async linkProfessionalVaultDocument({ actorId, taskId, expectedVersion, vaultItemId,
      documentId = null, clientReference = null, engagementId = null,
      classification = 'INTERNAL', now = Date.now() } = {}) {
      if (!professionalVaultStore || typeof professionalVaultStore.getMetadata !== 'function') {
        return fail('PROFESSIONAL_VAULT_NOT_CONFIGURED');
      }
      if (typeof authorizeProfessionalVaultAccess !== 'function') {
        return fail('PROFESSIONAL_VAULT_ACCESS_GATE_NOT_CONFIGURED');
      }
      if (typeof vaultItemId !== 'string' || !vaultItemId.trim() || vaultItemId.length > 180 ||
          (documentId != null && (typeof documentId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(documentId))) ||
          [clientReference, engagementId].some((value) => value != null &&
            (typeof value !== 'string' || !value.trim() || value.length > 100)) ||
          !['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'].includes(classification)) {
        return fail('PROFESSIONAL_VAULT_DOCUMENT_LINK_INVALID');
      }
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok || found.task.version !== expectedVersion ||
          found.task.status !== 'PREPARED' ||
          found.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          found.task.preparedActionRef.actorId !== actorId) {
        return fail('PROFESSIONAL_DOCUMENT_WORK_RECORD_NOT_AVAILABLE', { retrySafe: true });
      }
      const authorization = await authorizeProfessionalVaultAccess({
        actorId, action: 'LINK', taskId, itemId: vaultItemId,
        purpose: 'LINK_PRIVATE_DOCUMENT_TO_PROFESSIONAL_WORK'
      });
      if (!authorization?.ok || authorization.actorId !== actorId ||
          authorization.pinVerified !== true || authorization.consentGranted !== true ||
          authorization.actionApproved !== true) {
        return fail(authorization?.code || 'PROFESSIONAL_VAULT_ACCESS_DENIED');
      }
      const stored = await professionalVaultStore.getMetadata(authorization.vaultOwnerId, vaultItemId);
      if (!stored?.item?.itemId) return fail('PROFESSIONAL_VAULT_ITEM_NOT_FOUND');
      const logicalId = documentId || ('vault-' + vaultItemId);
      const existing = (found.task.preparedActionRef.documentRecords || [])
        .find((item) => item.vaultItemId === vaultItemId);
      if (existing) return {
        ok: true, outcome: 'PROFESSIONAL_VAULT_DOCUMENT_ALREADY_LINKED',
        entry: existing, task: found.task, replay: true
      };
      const history = (found.task.preparedActionRef.documentRecords || [])
        .filter((item) => item.documentId === logicalId);
      const latestVersion = history.reduce((max, item) => Math.max(max, Number(item.version || 0)), 0);
      return appendRegister({
        actorId, taskId, expectedVersion, register: 'documentRecords',
        entry: {
          recordId: 'vault-link-' + vaultItemId,
          documentId: logicalId,
          documentAction: 'VAULT_LINK',
          title: 'Private Vault document',
          documentType: 'VAULT_FILE',
          version: latestVersion + 1,
          supersedesVersion: latestVersion || null,
          clientReference: clientReference || null,
          engagementId: engagementId || null,
          storageReference: 'MRAI_ENCRYPTED_VAULT',
          vaultItemId,
          classification,
          status: 'LINKED_TO_PROFESSIONAL_WORK',
          provenance: 'OWNER_AUTHORIZED_ENCRYPTED_VAULT_LINK',
          verificationStatus: 'FILE_CONTENT_NOT_REVIEWED',
          fileContentStoredByThisRegister: false,
          accessPermissionsEnforcedByThisRegister: false,
          deletedByThisRegister: false
        }, now
      });
    },

    async uploadProfessionalVaultDocument({ actorId, taskId, expectedVersion, documentId = null, workProductId = null, fileName, contentType, category = 'OTHER', bytes, description = null, clientReference = null, engagementId = null, classification = 'INTERNAL', now = Date.now() } = {}) {
      if (!professionalVaultStore || typeof professionalVaultStore.put !== 'function') return fail('PROFESSIONAL_VAULT_NOT_CONFIGURED');
      if (typeof authorizeProfessionalVaultAccess !== 'function') return fail('PROFESSIONAL_VAULT_ACCESS_GATE_NOT_CONFIGURED');
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok || found.task.version !== expectedVersion ||
          found.task.status !== 'PREPARED' ||
          found.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          found.task.preparedActionRef.actorId !== actorId) {
        return fail('PROFESSIONAL_DOCUMENT_WORK_RECORD_NOT_AVAILABLE', { retrySafe: true });
      }
      const authorization = await authorizeProfessionalVaultAccess({
        actorId, action: 'UPLOAD', taskId, purpose: 'PROFESSIONAL_DOCUMENT_UPLOAD'
      });
      if (!authorization?.ok || authorization.actorId !== actorId ||
          authorization.pinVerified !== true || authorization.consentGranted !== true ||
          authorization.actionApproved !== true) {
        return fail(authorization?.code || 'PROFESSIONAL_VAULT_ACCESS_DENIED');
      }
      if (documentId != null && (typeof documentId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(documentId))) {
        return fail('PROFESSIONAL_DOCUMENT_ID_INVALID');
      }
      if (workProductId != null && (typeof workProductId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(workProductId))) {
        return fail('PROFESSIONAL_DOCUMENT_WORK_PRODUCT_ID_INVALID');
      }
      const stored = await professionalVaultStore.put(authorization.vaultOwnerId, {
        fileName, contentType, category, bytes, description
      });
      if (!stored?.ok || !stored.item?.itemId) return fail(stored?.code || 'PROFESSIONAL_VAULT_UPLOAD_FAILED');
      const logicalDocumentId = documentId || ('doc-' + stored.item.itemId);
      const previousVersions = (found.task.preparedActionRef.documentRecords || [])
        .filter((item) => item.documentId === logicalDocumentId)
        .sort((left, right) => (right.version || 0) - (left.version || 0));
      const latestVersion = previousVersions[0] || null;
      const nextVersion = latestVersion ? Number(latestVersion.version || 0) + 1 : 1;
      const linked = await appendRegister({
        actorId, taskId, expectedVersion, register: 'documentRecords',
        entry: {
          recordId: 'vault-' + stored.item.itemId,
          documentId: logicalDocumentId,
          documentAction: latestVersion ? 'VAULT_NEW_VERSION' : 'VAULT_UPLOAD',
          title: 'Encrypted Vault document',
          documentType: 'VAULT_FILE',
          version: nextVersion,
          supersedesVersion: latestVersion ? latestVersion.version : null,
          clientReference: clientReference || null,
          engagementId: engagementId || null,
          storageReference: 'MRAI_ENCRYPTED_VAULT',
          vaultItemId: stored.item.itemId,
          workProductId: workProductId || null,
          classification: ['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'].includes(classification) ? classification : 'INTERNAL',
          status: 'STORED_ENCRYPTED_IN_OWNER_VAULT',
          provenance: 'ENCRYPTED_VAULT_STORE',
          verificationStatus: 'FILE_TYPE_AND_STORAGE_VALIDATED_NOT_CONTENT_VERIFIED',
          fileContentStoredByThisRegister: false,
          accessPermissionsEnforcedByThisRegister: false,
          deletedByThisRegister: false
        }, now
      });
      if (!linked.ok) {
        const rollback = await professionalVaultStore.delete(authorization.vaultOwnerId, stored.item.itemId).catch(() => ({ ok: false }));
        return fail('PROFESSIONAL_VAULT_UPLOAD_LINK_FAILED', {
          vaultItemId: stored.item.itemId, rollbackCompleted: rollback?.ok === true,
          orphanedVaultItemPossible: rollback?.ok !== true
        });
      }
      return { ok: true, outcome: 'PROFESSIONAL_VAULT_DOCUMENT_STORED',
        item: stored.item, task: linked.task, entry: linked.entry };
    },

    async listProfessionalVaultDocuments({ actorId, taskId = null, limit = 50 } = {}) {
      if (!professionalVaultStore || typeof professionalVaultStore.list !== 'function') return fail('PROFESSIONAL_VAULT_NOT_CONFIGURED');
      if (typeof authorizeProfessionalVaultAccess !== 'function') return fail('PROFESSIONAL_VAULT_ACCESS_GATE_NOT_CONFIGURED');
      const authorization = await authorizeProfessionalVaultAccess({
        actorId, action: 'LIST', taskId, purpose: 'PROFESSIONAL_DOCUMENT_RETRIEVAL'
      });
      if (!authorization?.ok || authorization.actorId !== actorId ||
          authorization.pinVerified !== true || authorization.consentGranted !== true) {
        return fail(authorization?.code || 'PROFESSIONAL_VAULT_ACCESS_DENIED');
      }
      const items = await professionalVaultStore.list(authorization.vaultOwnerId, limit);
      return { ok: true, items, ownerScoped: true, encryptedAtRest: true };
    },

    async getProfessionalVaultDocument({ actorId, itemId, taskId = null } = {}) {
      if (!professionalVaultStore || typeof professionalVaultStore.get !== 'function') return fail('PROFESSIONAL_VAULT_NOT_CONFIGURED');
      if (typeof authorizeProfessionalVaultAccess !== 'function') return fail('PROFESSIONAL_VAULT_ACCESS_GATE_NOT_CONFIGURED');
      const authorization = await authorizeProfessionalVaultAccess({
        actorId, action: 'READ', itemId, taskId, purpose: 'PROFESSIONAL_DOCUMENT_RETRIEVAL'
      });
      if (!authorization?.ok || authorization.actorId !== actorId ||
          authorization.pinVerified !== true || authorization.consentGranted !== true ||
          authorization.actionApproved !== true) {
        return fail(authorization?.code || 'PROFESSIONAL_VAULT_ACCESS_DENIED');
      }
      const result = await professionalVaultStore.get(authorization.vaultOwnerId, itemId);
      if (!result) return fail('PROFESSIONAL_VAULT_ITEM_NOT_FOUND');
      return { ok: true, item: result.item, bytes: result.bytes, ownerScoped: true, decryptedForAuthorizedRead: true };
    },

    async recordProfessionalDocument({ actorId, taskId, expectedVersion, recordId,
      documentAction, documentId, title, documentType = null, version = null,
      clientReference = null, engagementId = null, storageReference = null,
      workProductId = null, retentionPolicy = null, retentionUntil = null,
      classification = 'INTERNAL', notes = null, now = Date.now() } = {}) {
      const actions = ['REGISTER', 'NEW_VERSION', 'ARCHIVE', 'RETENTION_REVIEW', 'LINK_WORK_PRODUCT'];
      const classes = ['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'];
      const validText = (value, max) => value == null ||
        (typeof value === 'string' && value.trim().length > 0 && value.length <= max);
      const validDate = (value) => value == null ||
        (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value));
      const parsedVersion = version == null || version === '' ? null : Number(version);
      if (typeof recordId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(recordId) ||
          !actions.includes(documentAction) || !validText(documentId, 100) ||
          !validText(title, 240) || !validText(documentType, 100) ||
          !validText(clientReference, 100) || !validText(engagementId, 100) ||
          !validText(storageReference, 1000) || !validText(workProductId, 100) ||
          !validText(retentionPolicy, 160) || !validDate(retentionUntil) ||
          !classes.includes(classification) || !validText(notes, 2000)) {
        return fail('PROFESSIONAL_DOCUMENT_RECORD_INVALID');
      }
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok || found.task.version !== expectedVersion ||
          found.task.status !== 'PREPARED' ||
          found.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          found.task.preparedActionRef.actorId !== actorId) {
        return fail('PROFESSIONAL_DOCUMENT_WORK_RECORD_NOT_AVAILABLE', { retrySafe: true });
      }
      const history = (found.task.preparedActionRef.documentRecords || [])
        .filter((item) => item.documentId === documentId)
        .sort((a, b) => (a.version || 0) - (b.version || 0) || a.recordedAt - b.recordedAt);
      const latest = history.length ? history[history.length - 1] : null;
      if (documentAction === 'REGISTER' && (latest || parsedVersion !== 1 || !title)) {
        return fail('PROFESSIONAL_DOCUMENT_REGISTER_REQUIRES_NEW_DOCUMENT_VERSION_ONE');
      }
      if (documentAction === 'NEW_VERSION' &&
          (!latest || !Number.isInteger(parsedVersion) || parsedVersion !== (latest.version || 0) + 1 || !title)) {
        return fail('PROFESSIONAL_DOCUMENT_VERSION_MUST_INCREMENT_FROM_LATEST');
      }
      if (documentAction !== 'REGISTER' && documentAction !== 'NEW_VERSION' && !latest) {
        return fail('PROFESSIONAL_DOCUMENT_NOT_FOUND');
      }
      if (['ARCHIVE', 'RETENTION_REVIEW', 'LINK_WORK_PRODUCT'].includes(documentAction) &&
          parsedVersion != null && parsedVersion !== latest.version) {
        return fail('PROFESSIONAL_DOCUMENT_VERSION_MISMATCH');
      }
      const status = {
        REGISTER: 'REGISTERED_METADATA_ONLY',
        NEW_VERSION: 'NEW_VERSION_RECORDED_METADATA_ONLY',
        ARCHIVE: 'ARCHIVE_RECORDED_NOT_DELETED',
        RETENTION_REVIEW: 'RETENTION_REVIEW_RECORDED_NO_DELETION',
        LINK_WORK_PRODUCT: 'WORK_PRODUCT_LINK_RECORDED'
      }[documentAction];
      return appendRegister({ actorId, taskId, expectedVersion, register: 'documentRecords',
        entry: {
          recordId, documentId, documentAction, title: title?.trim() || latest?.title || null,
          documentType: documentType || latest?.documentType || 'UNSPECIFIED',
          version: parsedVersion ?? latest?.version ?? null,
          supersedesVersion: documentAction === 'NEW_VERSION' ? latest.version : null,
          clientReference: clientReference || latest?.clientReference || null,
          engagementId: engagementId || latest?.engagementId || null,
          storageReference: storageReference || latest?.storageReference || null,
          workProductId: workProductId || latest?.workProductId || null,
          retentionPolicy: retentionPolicy || latest?.retentionPolicy || null,
          retentionUntil: retentionUntil || latest?.retentionUntil || null,
          classification, status, notes: notes?.trim() || null,
          provenance: 'USER_RECORDED_DOCUMENT_METADATA',
          verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED',
          fileContentStoredByThisRegister: false,
          accessPermissionsEnforcedByThisRegister: false,
          deletedByThisRegister: false
        }, now });
    },

    async recordVoiceNote({ actorId, taskId, expectedVersion, noteId, transcript,
      inputModality, clientReference = null, projectReference = null, now = Date.now() } = {}) {
      if (typeof noteId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(noteId)) {
        return fail('PROFESSIONAL_VOICE_NOTE_INVALID');
      }
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.capabilityId !== 'productivity.work_assistant') {
        return fail('PROFESSIONAL_WORK_TASK_NOT_FOUND');
      }
      const validated = validateProfessionalVoiceNote(found.task.preparedActionRef, {
        actorId, inputModality, transcript, clientReference, projectReference
      });
      if (!validated.ok) return validated;
      return appendRegister({ actorId, taskId, expectedVersion, register: 'voiceNotes',
        entry: { noteId, ...validated.note }, now });
    },

    async recordClientInteraction({ actorId, taskId, expectedVersion, interactionId,
      interactionType, channel, direction = 'NOT_STATED', clientReference = null,
      engagementId = null, interactionDate = null, summary, outcome = null,
      nextFollowUp = null, followUpDate = null, consentStatus = 'NOT_RECORDED',
      messageSentBySystem = false, providerMessageId = null, status = 'USER_RECORDED',
      provenance = 'USER_RECORDED_CLIENT_INTERACTION', verificationStatus = 'NOT_INDEPENDENTLY_VERIFIED',
      now = Date.now() } = {}) {
      const types = ['CALL', 'EMAIL', 'WHATSAPP', 'MEETING', 'IN_PERSON', 'SERVICE_NOTE', 'OTHER'];
      const channels = ['PHONE', 'EMAIL', 'WHATSAPP', 'VIDEO', 'IN_PERSON', 'OTHER', 'NOT_STATED'];
      const directions = ['INBOUND', 'OUTBOUND', 'INTERNAL', 'NOT_STATED'];
      const consents = ['NOT_RECORDED', 'CONSENTED', 'DECLINED', 'WITHDRAWN'];
      const validDate = (value) => value == null ||
        (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value));
      const optional = [clientReference, engagementId, outcome, nextFollowUp];
      if (typeof interactionId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(interactionId) ||
          !types.includes(interactionType) || !channels.includes(channel) ||
          !directions.includes(direction) || !consents.includes(consentStatus) ||
          typeof messageSentBySystem !== 'boolean' ||
          !['USER_RECORDED','SENT','DELIVERY_UNCERTAIN','NOT_SENT'].includes(status) ||
          (providerMessageId != null && (typeof providerMessageId !== 'string' || providerMessageId.length > 256)) ||
          typeof provenance !== 'string' || !provenance.trim() || provenance.length > 120 ||
          typeof verificationStatus !== 'string' || !verificationStatus.trim() || verificationStatus.length > 120 ||
          optional.some((value) => value != null && (typeof value !== 'string' || value.length > 1000)) ||
          typeof summary !== 'string' || !summary.trim() || summary.length > 4000 ||
          !validDate(interactionDate) || !validDate(followUpDate)) {
        return fail('PROFESSIONAL_CLIENT_INTERACTION_INVALID');
      }
      return appendRegister({ actorId, taskId, expectedVersion, register: 'clientInteractions',
        entry: { interactionId, interactionType, channel, direction, clientReference,
          engagementId, interactionDate, summary: summary.trim(), outcome: outcome?.trim() || null,
          nextFollowUp: nextFollowUp?.trim() || null, followUpDate: followUpDate || null,
          consentStatus, status, provenance,
          verificationStatus, messageSentBySystem, providerMessageId:providerMessageId || null,
          clientAgreementVerified: false }, now });
    },

    async recordBilling({ actorId, taskId, expectedVersion, recordId, billingType,
      title, clientReference = null, engagementId = null, invoiceReference = null,
      amount, taxAmount = null, currency = null, dueDate = null,
      paymentReference = null, relatedReference = null, notes = null, sourceActivityIds = [], now = Date.now() } = {}) {
      const types = ['INVOICE_DRAFT', 'EXPENSE_RECORD', 'PAYMENT_RECEIPT',
        'CREDIT_NOTE_DRAFT', 'STATEMENT_NOTE'];
      const money = (value) => value == null || value === '' ? null :
        (typeof value === 'number' ? value : Number(value));
      const value = money(amount), tax = money(taxAmount);
      const validText = (v, max) => v == null || (typeof v === 'string' && v.trim().length > 0 && v.length <= max);
      if (typeof recordId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(recordId) ||
          !types.includes(billingType) || typeof title !== 'string' || !title.trim() || title.length > 240 ||
          !validText(clientReference, 100) || !validText(engagementId, 100) ||
          !validText(invoiceReference, 100) || !validText(paymentReference, 180) || !validText(relatedReference, 180) ||
          !validText(notes, 2000) || !Array.isArray(sourceActivityIds) || sourceActivityIds.length > 100 ||
          !sourceActivityIds.every((id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id)) ||
          !Number.isFinite(value) || value < 0 ||
          (tax != null && (!Number.isFinite(tax) || tax < 0 || tax > value)) ||
          typeof currency !== 'string' || !/^[A-Za-z]{3}$/.test(currency) ||
          (dueDate != null && (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)))) {
        return fail('PROFESSIONAL_BILLING_RECORD_INVALID');
      }
      const defaults = {
        INVOICE_DRAFT: 'DRAFT_NOT_ISSUED',
        EXPENSE_RECORD: 'USER_REPORTED_UNVERIFIED',
        PAYMENT_RECEIPT: 'USER_REPORTED_NOT_RECONCILED',
        CREDIT_NOTE_DRAFT: 'DRAFT_NOT_ISSUED',
        STATEMENT_NOTE: 'USER_RECORDED_NOT_RECONCILED'
      };
      if (billingType === 'PAYMENT_RECEIPT' && !invoiceReference) {
        // Payment may be recorded without an invoice link; it remains unallocated.
      }
      if (billingType !== 'INVOICE_DRAFT' && billingType !== 'CREDIT_NOTE_DRAFT' && dueDate) {
        return fail('PROFESSIONAL_BILLING_DUE_DATE_ONLY_FOR_DOCUMENT_DRAFT');
      }
      return appendRegister({ actorId, taskId, expectedVersion, register: 'billingRecords',
        entry: { recordId, billingType, title: title.trim(),
          clientReference: clientReference?.trim() || null,
          engagementId: engagementId?.trim() || null,
          invoiceReference: invoiceReference?.trim() || null,
          relatedReference: relatedReference?.trim() || null,
          amount: value, taxAmount: tax, currency: currency.toUpperCase(),
          dueDate: dueDate || null, paymentReference: paymentReference?.trim() || null,
          notes: notes?.trim() || null, sourceActivityIds:[...new Set(sourceActivityIds)], status: defaults[billingType],
          recordedAt: now, provenance: 'USER_RECORDED_BILLING_INPUT',
          verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED',
          invoiceIssued: false, expenseVerified: false, paymentReconciled: false,
          balanceConfirmed: false, taxFiled: false }, now });
    },

    async recordServiceActivity({ actorId, taskId, expectedVersion, activityId,
      activityType, title, clientReference = null, engagementId = null, relatedReference = null, workDate = null,
      durationMinutes = null, billingStatus = null, hourlyRate = null, currency = null,
      deliverableReference = null, progressStatus = null, notes = null, now = Date.now() } = {}) {
      const types = ['TIME_ENTRY', 'SERVICE_NOTE', 'DELIVERABLE_PROGRESS'];
      const validText = (v, max) => v == null || (typeof v === 'string' && v.trim().length > 0 && v.length <= max);
      const minutes = durationMinutes == null || durationMinutes === '' ? null :
        (typeof durationMinutes === 'number' ? durationMinutes : Number(durationMinutes));
      const rate = hourlyRate == null || hourlyRate === '' ? null :
        (typeof hourlyRate === 'number' ? hourlyRate : Number(hourlyRate));
      const billing = billingStatus == null ? 'UNCLASSIFIED' : billingStatus;
      const progress = progressStatus || (activityType === 'DELIVERABLE_PROGRESS' ? 'IN_PROGRESS' : null);
      if (typeof activityId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(activityId) ||
          !types.includes(activityType) || typeof title !== 'string' || !title.trim() || title.length > 240 ||
          !validText(clientReference, 100) || !validText(engagementId, 100) ||
          !validText(relatedReference, 180) || !validText(deliverableReference, 180) || !validText(notes, 2000) ||
          (workDate != null && (typeof workDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(workDate))) ||
          (minutes != null && (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440)) ||
          (rate != null && (!Number.isFinite(rate) || rate < 0)) ||
          !['UNCLASSIFIED', 'BILLABLE', 'NON_BILLABLE'].includes(billing) ||
          !['PLANNED', 'IN_PROGRESS', 'READY_FOR_REVIEW', 'COMPLETED_REPORTED', 'BLOCKED'].includes(progress) ||
          (currency != null && !/^[A-Za-z]{3}$/.test(currency)) ||
          (rate != null && !currency)) return fail('PROFESSIONAL_SERVICE_ACTIVITY_INVALID');
      if (activityType === 'TIME_ENTRY' && minutes == null) return fail('PROFESSIONAL_TIME_DURATION_REQUIRED');
      if (activityType !== 'TIME_ENTRY' && minutes != null && activityType === 'SERVICE_NOTE') {
        return fail('PROFESSIONAL_SERVICE_NOTE_CANNOT_CARRY_TIME');
      }
      return appendRegister({ actorId, taskId, expectedVersion, register: 'serviceActivities',
        entry: { activityId, activityType, title: title.trim(),
          clientReference: clientReference?.trim() || null,
          engagementId: engagementId?.trim() || null, relatedReference: relatedReference?.trim() || null, workDate,
          durationMinutes: minutes, billingStatus: billing,
          hourlyRate: rate, currency: currency?.toUpperCase() || null,
          deliverableReference: deliverableReference?.trim() || null,
          progressStatus: progress, notes: notes?.trim() || null,
          status: 'USER_RECORDED', recordedAt: now,
          provenance: 'USER_RECORDED_SERVICE_ACTIVITY',
          verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED',
          invoiceCreated: false, clientApproved: false, paymentReceived: false }, now });
    },

    async recordEngagement({ actorId, taskId, expectedVersion, recordId,
      engagementId = null, engagementType, clientReference = null, title, scope = null,
      deliverable = null, milestone = null, obligation = null, feeAmount = null,
      currency = null, dueDate = null, termsReference = null, notes = null,
      now = Date.now() } = {}) {
      const types = ['MANDATE', 'SCOPE', 'DELIVERABLE', 'MILESTONE', 'FEE',
        'OBLIGATION', 'VARIATION', 'CLIENT_ACCEPTANCE'];
      const validText = (v, max) => v == null || (typeof v === 'string' && v.trim().length > 0 && v.length <= max);
      const fee = feeAmount == null || feeAmount === '' ? null :
        (typeof feeAmount === 'number' ? feeAmount : Number(feeAmount));
      if (typeof recordId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(recordId) ||
          !types.includes(engagementType) || typeof title !== 'string' || !title.trim() || title.length > 240 ||
          !validText(clientReference, 100) || !validText(scope, 4000) ||
          !validText(deliverable, 2000) || !validText(milestone, 2000) ||
          !validText(obligation, 2000) || !validText(termsReference, 180) ||
          !validText(notes, 2000) || !validText(currency, 3) ||
          (currency != null && !/^[A-Za-z]{3}$/.test(currency)) ||
          (fee != null && (!Number.isFinite(fee) || fee < 0)) ||
          (dueDate != null && (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)))) {
        return fail('PROFESSIONAL_ENGAGEMENT_RECORD_INVALID');
      }
      const defaults = { MANDATE: 'DRAFT', SCOPE: 'DRAFT', DELIVERABLE: 'PLANNED',
        MILESTONE: 'PLANNED', FEE: 'RECORDED_UNVERIFIED', OBLIGATION: 'RECORDED_UNCONFIRMED',
        VARIATION: 'AWAITING_EXPLICIT_CONFIRMATION', CLIENT_ACCEPTANCE: 'USER_REPORTED' };
      const status = defaults[engagementType];
      return appendRegister({ actorId, taskId, expectedVersion, register: 'engagementRecords',
        entry: { recordId, engagementId: engagementId?.trim() || recordId,
          engagementType, clientReference: clientReference?.trim() || null,
          title: title.trim(), scope: scope?.trim() || null,
          deliverable: deliverable?.trim() || null, milestone: milestone?.trim() || null,
          obligation: obligation?.trim() || null, feeAmount: fee,
          currency: currency?.toUpperCase() || null, dueDate,
          termsReference: termsReference?.trim() || null, notes: notes?.trim() || null,
          status, recordedAt: now, provenance: 'USER_RECORDED_ENGAGEMENT_INPUT',
          verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED',
          contractExecuted: false, clientAccepted: false, obligationDischarged: false,
          variationApplied: false, invoiceIssued: false, paymentReceived: false }, now });
    },

    async recordProcurement({ actorId, taskId, expectedVersion, recordId,
      procurementType, procurementId = null, title, description = null, supplier = null,
      amount = null, currency = null, quantity = null, unit = null,
      scopeReference = null, relatedReference = null, status = null, notes = null,
      now = Date.now() } = {}) {
      const types = ['REQUISITION', 'QUOTATION', 'COMPARISON', 'APPROVAL_REQUEST',
        'PURCHASE_ORDER_DRAFT', 'DELIVERY_RECORD', 'INVOICE_RECORD', 'MATCH_REVIEW'];
      const optionalText = (value, max) => value == null ||
        (typeof value === 'string' && value.trim().length > 0 && value.length <= max);
      const numeric = (value) => value == null || value === '' ? null :
        (typeof value === 'number' ? value : Number(value));
      const price = numeric(amount), qty = numeric(quantity);
      if (typeof recordId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(recordId) ||
          !types.includes(procurementType) || typeof title !== 'string' || !title.trim() || title.length > 240 ||
          !optionalText(description, 3000) || !optionalText(supplier, 180) ||
          !optionalText(currency, 3) || (currency != null && !/^[A-Za-z]{3}$/.test(currency)) ||
          (price != null && (!Number.isFinite(price) || price < 0)) ||
          (qty != null && (!Number.isFinite(qty) || qty <= 0)) ||
          !optionalText(unit, 40) || !optionalText(scopeReference, 180) ||
          !optionalText(relatedReference, 180) || !optionalText(status, 80) ||
          !optionalText(notes, 2000) || !optionalText(procurementId, 100)) {
        return fail('PROFESSIONAL_PROCUREMENT_RECORD_INVALID');
      }
      const allowedStatuses = {
        REQUISITION: ['DRAFT', 'SUBMITTED_FOR_REVIEW'],
        QUOTATION: ['RECEIVED'],
        COMPARISON: ['DRAFT'],
        APPROVAL_REQUEST: ['REQUESTED'],
        PURCHASE_ORDER_DRAFT: ['DRAFT'],
        DELIVERY_RECORD: ['USER_REPORTED_RECEIVED', 'PARTIALLY_RECEIVED', 'DAMAGED_OR_DISCREPANT'],
        INVOICE_RECORD: ['RECEIVED'],
        MATCH_REVIEW: ['DRAFT_REVIEW']
      };
      const requestedStatus = status ? status.toUpperCase() : null;
      if (requestedStatus && !allowedStatuses[procurementType].includes(requestedStatus)) {
        return fail('PROFESSIONAL_PROCUREMENT_STATUS_NOT_ALLOWED');
      }
      return appendRegister({ actorId, taskId, expectedVersion, register: 'procurementRecords',
        entry: { recordId, procurementId: procurementId?.trim() || recordId,
          procurementType, title: title.trim(), description: description?.trim() || null,
          supplier: supplier?.trim() || null, amount: price,
          currency: currency?.toUpperCase() || null, quantity: qty, unit: unit?.trim() || null,
          scopeReference: scopeReference?.trim() || null,
          relatedReference: relatedReference?.trim() || null,
          status: requestedStatus || allowedStatuses[procurementType][0],
          notes: notes?.trim() || null, recordedAt: now,
          provenance: 'USER_RECORDED_PROCUREMENT_INPUT',
          verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED',
          externalActionPerformed: false, approvalGranted: false,
          purchaseOrderIssued: false, deliveryVerified: false, invoicePaid: false }, now });
    },

    async recordFinancialEntry({ actorId, taskId, expectedVersion, entryId, entryType,
      description, amount, currency = null, category = null, period = null,
      projectReference = null, counterparty = null, reference = null, notes = null, now = Date.now() } = {}) {
      const value = typeof amount === 'number' ? amount : Number(amount);
      const types = ['BUDGET', 'ACTUAL', 'COMMITMENT', 'FORECAST'];
      const validOptional = (item, max) => item == null || (typeof item === 'string' && item.trim().length > 0 && item.length <= max);
      if (typeof entryId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(entryId) ||
          !types.includes(entryType) || typeof description !== 'string' || !description.trim() || description.length > 240 ||
          amount == null || amount === '' || !Number.isFinite(value) || value < 0 ||
          typeof currency !== 'string' || !/^[A-Za-z]{3}$/.test(currency) ||
          !validOptional(category, 120) || !validOptional(period, 80) ||
          !validOptional(projectReference, 180) || !validOptional(counterparty, 180) ||
          !validOptional(reference, 180) || !validOptional(notes, 2000)) {
        return fail('PROFESSIONAL_FINANCIAL_ENTRY_INVALID');
      }
      return appendRegister({ actorId, taskId, expectedVersion, register: 'financialEntries',
        entry: { entryId, entryType, description: description.trim(), amount: value,
          currency: currency.toUpperCase(), category: category?.trim() || null,
          period: period?.trim() || null, projectReference: projectReference?.trim() || null,
          counterparty: counterparty?.trim() || null, reference: reference?.trim() || null,
          notes: notes?.trim() || null, recordedAt: now,
          provenance: 'USER_RECORDED_FINANCIAL_INPUT',
          verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED',
          transactionStatus: entryType === 'COMMITMENT' ? 'UNCONFIRMED_COMMITMENT' :
            entryType === 'ACTUAL' ? 'USER_REPORTED_ACTUAL' : 'PLANNING_INPUT' }, now });
    },

    async recordResource({ actorId, taskId, expectedVersion, resourceId, name, resourceType = 'OTHER',
      capacity = null, allocated = null, unit = null, period = null, cost = null,
      currency = null, notes = null, projectReference = null, relatedReference = null,
      role = null, responsibility = null, assignmentStatus = null, assignmentType = null, now = Date.now() } = {}) {
      const numeric = (value) => value == null || value === '' ? null :
        (typeof value === 'number' ? value : Number(value));
      const cap = numeric(capacity), used = numeric(allocated), amount = numeric(cost);
      const types = ['PERSON', 'ROLE', 'EQUIPMENT', 'MATERIAL', 'BUDGET', 'OTHER'];
      if (typeof resourceId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(resourceId) ||
          typeof name !== 'string' || !name.trim() || name.length > 180 ||
          !types.includes(resourceType) ||
          (cap != null && (!Number.isFinite(cap) || cap < 0)) ||
          (used != null && (!Number.isFinite(used) || used < 0)) ||
          (amount != null && (!Number.isFinite(amount) || amount < 0)) ||
          ((cap != null || used != null) && (typeof unit !== 'string' || !unit.trim() || unit.length > 40)) ||
          (period != null && (typeof period !== 'string' || period.length > 80)) ||
          (currency != null && (typeof currency !== 'string' || currency.length > 8)) ||
          (notes != null && (typeof notes !== 'string' || notes.length > 2000)) ||
          (projectReference != null && (typeof projectReference !== 'string' || projectReference.length > 180)) ||
          (relatedReference != null && (typeof relatedReference !== 'string' || relatedReference.length > 180)) ||
          (role != null && (typeof role !== 'string' || !role.trim() || role.length > 120)) ||
          (responsibility != null && (typeof responsibility !== 'string' || !responsibility.trim() || responsibility.length > 1000)) ||
          (assignmentStatus != null && !['ASSIGNED','RELEASED'].includes(assignmentStatus)) ||
          (assignmentType != null && !['EMPLOYEE','SUBCONTRACTOR','SELF'].includes(assignmentType))) {
        return fail('PROFESSIONAL_RESOURCE_INVALID');
      }
      return appendRegister({ actorId, taskId, expectedVersion, register: 'resources',
        entry: { resourceId, name: name.trim(), resourceType, capacity: cap, allocated: used,
          unit: unit?.trim() || null, period: period?.trim() || null, cost: amount,
          currency: currency?.trim().toUpperCase() || null, notes: notes?.trim() || null,
          projectReference: projectReference?.trim() || null,
          relatedReference: relatedReference?.trim() || null,
          role: role?.trim() || null, responsibility: responsibility?.trim() || null,
          assignmentStatus: assignmentStatus || null, assignmentType: assignmentType || null,
          capacityStatus: cap == null || used == null ? 'INSUFFICIENT_DATA' :
            (used > cap ? 'OVER_ALLOCATED' : 'WITHIN_RECORDED_CAPACITY'),
          provenance: 'USER_SUPPLIED_RESOURCE_ESTIMATE',
          verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED' }, now });
    },

    async recordProject({ actorId, taskId, expectedVersion, projectId, name, objective, status = 'ACTIVE', owner = null, dueAt = null, now = Date.now() } = {}) {
      if (typeof projectId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(projectId) ||
          typeof name !== 'string' || !name.trim() || name.length > 180 ||
          typeof objective !== 'string' || !objective.trim() || objective.length > 2000 ||
          !['ACTIVE', 'ON_HOLD', 'CLOSED', 'CANCELLED'].includes(status) ||
          (dueAt != null && !Number.isFinite(dueAt))) return fail('PROFESSIONAL_PROJECT_INVALID');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'projects',
        entry: { projectId, name: name.trim(), objective: objective.trim(), status, owner, dueAt }, now });
    },

    async recordAction({ actorId, taskId, expectedVersion, actionId, description, owner = null, ownerReference = null, relatedReference = null, scheduleReference = null, dueAt = null, priority = 'NORMAL', status = 'OPEN', dependencyIds = [], now = Date.now() } = {}) {
      if (typeof actionId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(actionId) ||
          typeof description !== 'string' || !description.trim() || description.length > 2000 ||
          (dueAt != null && !Number.isFinite(dueAt)) ||
          (ownerReference != null && (typeof ownerReference !== 'string' || ownerReference.length > 180)) ||
          (relatedReference != null && (typeof relatedReference !== 'string' || relatedReference.length > 180)) ||
          (scheduleReference != null && (typeof scheduleReference !== 'string' || scheduleReference.length > 180)) ||
          !['LOW', 'NORMAL', 'HIGH', 'URGENT'].includes(priority) ||
          !['OPEN', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED'].includes(status) ||
          !Array.isArray(dependencyIds) || dependencyIds.length > 30) return fail('PROFESSIONAL_ACTION_INVALID');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'actions',
        entry: { actionId, description: description.trim(), owner, ownerReference, relatedReference, scheduleReference, dueAt, priority, status, dependencyIds }, now });
    },

    async recordDecision({ actorId, taskId, expectedVersion, decisionId, question, options = [], decision = null, owner = null, rationale = null, status = 'AWAITING_DECISION', now = Date.now() } = {}) {
      if (typeof decisionId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(decisionId) ||
          typeof question !== 'string' || !question.trim() || question.length > 2000 ||
          !Array.isArray(options) || options.length > 20 ||
          !['AWAITING_DECISION', 'DECIDED', 'WITHDRAWN'].includes(status) ||
          (decision != null && (typeof decision !== 'string' || decision.length > 2000))) return fail('PROFESSIONAL_DECISION_INVALID');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'decisions',
        entry: { decisionId, question: question.trim(), options, decision, owner, rationale, status }, now });
    },

    async recordMeeting({ actorId, taskId, expectedVersion, meetingId, title, heldAt = null, attendees = [], notes, decisions = [], actionIds = [], now = Date.now() } = {}) {
      if (typeof meetingId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(meetingId) ||
          typeof title !== 'string' || !title.trim() || title.length > 180 ||
          typeof notes !== 'string' || !notes.trim() || notes.length > 12000 ||
          (heldAt != null && !Number.isFinite(heldAt)) ||
          !Array.isArray(attendees) || attendees.length > 40 ||
          !Array.isArray(decisions) || decisions.length > 30 ||
          !Array.isArray(actionIds) || actionIds.length > 40) return fail('PROFESSIONAL_MEETING_INVALID');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'meetings',
        entry: { meetingId, title: title.trim(), heldAt, attendees, notes: notes.trim(), decisions, actionIds }, now });
    },

    async recordLesson({ actorId, taskId, expectedVersion, lessonId, title, context, whatWorked = null,
      whatDidNotWork = null, lesson, reuseWhen = null, outcome = 'UNSPECIFIED',
      projectReference = null, sourceReferences = [], now = Date.now() } = {}) {
      const outcomes = ['SUCCESS', 'PARTIAL_SUCCESS', 'FAILURE', 'MIXED', 'UNSPECIFIED'];
      const optionalText = [whatWorked, whatDidNotWork, reuseWhen, projectReference];
      if (typeof lessonId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(lessonId) ||
          typeof title !== 'string' || !title.trim() || title.length > 180 ||
          typeof context !== 'string' || !context.trim() || context.length > 3000 ||
          typeof lesson !== 'string' || !lesson.trim() || lesson.length > 3000 ||
          optionalText.some((value) => value != null && (typeof value !== 'string' || value.length > 2000)) ||
          !outcomes.includes(outcome) || !Array.isArray(sourceReferences) || sourceReferences.length > 30) {
        return fail('PROFESSIONAL_LESSON_INVALID');
      }
      return appendRegister({ actorId, taskId, expectedVersion, register: 'lessons',
        entry: { lessonId, title: title.trim(), context: context.trim(),
          whatWorked: whatWorked?.trim() || null, whatDidNotWork: whatDidNotWork?.trim() || null,
          lesson: lesson.trim(), reuseWhen: reuseWhen?.trim() || null, outcome,
          projectReference: projectReference?.trim() || null, sourceReferences,
          provenance: 'USER_RECORDED_EXPERIENCE', verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED' }, now });
    },

    async addKnowledge({ actorId, taskId, expectedVersion, knowledgeId, title, content, tags = [], sourceReferences = [], now = Date.now() } = {}) {
      if (typeof knowledgeId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(knowledgeId) ||
          typeof title !== 'string' || !title.trim() || title.length > 180 ||
          typeof content !== 'string' || !content.trim() || content.length > 10000 ||
          !Array.isArray(tags) || tags.length > 30 ||
          !Array.isArray(sourceReferences) || sourceReferences.length > 30) return fail('PROFESSIONAL_KNOWLEDGE_ENTRY_INVALID');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'knowledge',
        entry: { knowledgeId, title: title.trim(), content: content.trim(), tags, sourceReferences }, now });
    },

    async addResearchSource({ actorId, taskId, expectedVersion, sourceId, title, publisher = null, url = null,
      publishedAt = null, accessedAt = Date.now(), sourceType = 'UNSPECIFIED', notes = null,
      jurisdiction = null, topic = null, effectiveFrom = null, effectiveTo = null,
      sourceProviderId = null, sourceToolId = null, sourceProviderIds = [], sourceToolIds = [],
      claims = [], contentText = null, sourceStatus = 'STATUS_UNKNOWN', now = Date.now() } = {}) {
      const validDate = (value) => value == null || (typeof value === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)));
      if (typeof sourceId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(sourceId) ||
          typeof title !== 'string' || !title.trim() || title.length > 300 ||
          (publisher != null && (typeof publisher !== 'string' || publisher.length > 180)) ||
          (url != null && (typeof url !== 'string' || url.length > 2000 || !/^https?:\/\//i.test(url))) ||
          !Number.isFinite(accessedAt) ||
          (publishedAt != null && !Number.isFinite(publishedAt)) ||
          typeof sourceType !== 'string' || sourceType.length > 80 ||
          (jurisdiction != null && (typeof jurisdiction !== 'string' || jurisdiction.length > 120)) ||
          (topic != null && (typeof topic !== 'string' || topic.length > 240)) ||
          [sourceProviderId, sourceToolId].some((value) => value != null &&
            (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(value))) ||
          !Array.isArray(sourceProviderIds) || sourceProviderIds.length > 20 ||
          sourceProviderIds.some((value) => typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(value)) ||
          !Array.isArray(sourceToolIds) || sourceToolIds.length > 20 ||
          sourceToolIds.some((value) => typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(value)) ||
          !Array.isArray(claims) || claims.length > 20 ||
          claims.some((claim) => !isRecord(claim) || typeof claim.claimKey !== 'string' ||
            !claim.claimKey.trim() || claim.claimKey.length > 180 ||
            !['AFFIRMS', 'DENIES'].includes(claim.position) ||
            (claim.statement != null && (typeof claim.statement !== 'string' || claim.statement.length > 500))) ||
           (contentText != null && (typeof contentText !== 'string' || contentText.length > 12000)) ||
          !validDate(effectiveFrom) || !validDate(effectiveTo) ||
          (effectiveFrom && effectiveTo && Date.parse(effectiveFrom) > Date.parse(effectiveTo)) ||
          !['STATUS_UNKNOWN', 'CURRENT_CONFIRMED_BY_USER', 'SUPERSEDED', 'WITHDRAWN'].includes(sourceStatus)) {
        return fail('PROFESSIONAL_SOURCE_INVALID');
      }
      return appendRegister({ actorId, taskId, expectedVersion, register: 'researchSources',
        entry: { sourceId, title: title.trim(), publisher, url, publishedAt, accessedAt, sourceType,
          jurisdiction, topic, effectiveFrom, effectiveTo, sourceStatus,
          sourceProviderId, sourceToolId, sourceProviderIds: [...new Set(sourceProviderIds)],
          sourceToolIds: [...new Set(sourceToolIds)],
          claims: claims.map((claim) => ({ claimKey: claim.claimKey.trim(),
            position: claim.position, ...(claim.statement ? { statement: claim.statement.trim() } : {}) })),
          ...(contentText ? { contentText: contentText.trim() } : {}),
          contentStatus: contentText ? 'PROVIDER_SUPPLIED_TEXT_NOT_AUTHENTICATED' : 'CONTENT_NOT_CAPTURED',
          verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED', notes }, now });
    },

    async createHandover({ actorId, taskId, expectedVersion, handoverId, recipient, summary, productId, productVersion = 1, openItems = [], risks = [], references = [], now = Date.now() } = {}) {
      if (typeof handoverId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(handoverId) ||
          typeof recipient !== 'string' || !recipient.trim() || recipient.length > 180 ||
          typeof summary !== 'string' || !summary.trim() || summary.length > 5000 ||
          typeof productId !== 'string' || !productId.trim() ||
          !Number.isInteger(productVersion) || productVersion < 1 ||
          !Array.isArray(openItems) || openItems.length > 50 ||
          !Array.isArray(risks) || risks.length > 30 ||
          !Array.isArray(references) || references.length > 50) return fail('PROFESSIONAL_HANDOVER_INVALID');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'handovers',
        entry: { handoverId, recipient: recipient.trim(), summary: summary.trim(),
          productId, productVersion, openItems, risks, references,
          qualityReviewStatus: 'NOT_REVIEWED', professionalReviewStatus: 'NOT_REQUESTED',
          approvalStatus: 'NOT_APPROVED', deliveryStatus: 'NOT_DELIVERED', status: 'DRAFT' }, now });
    },

    async recordLifecycleStage({ actorId, taskId, expectedVersion, stageId, nextStatus, evidence = {}, now = Date.now() } = {}) {
      if (typeof stageId !== 'string' || !isRecord(evidence)) return fail('PROFESSIONAL_LIFECYCLE_TRANSITION_INPUT_INVALID');
      if (nextStatus === 'APPROVED') return fail('APPROVAL_REQUIRES_VERIFIED_AUTHORITY_PATH');
      if (['professional-review', 'approval', 'delivery'].includes(stageId) && nextStatus === 'COMPLETED') {
        return fail('PROTECTED_LIFECYCLE_STAGE_REQUIRES_VERIFIED_WORKFLOW');
      }
      const updated = await updatePreparedTaskRecord(taskStore, {
        actorId, taskId, expectedVersion,
        update: (record) => {
          if (!record.lifecycle) throw new Error('PROFESSIONAL_WORK_LIFECYCLE_UNAVAILABLE');
          const previousStatus = record.lifecycle.stages.find((stage) => stage.id === stageId)?.status || null;
          const transition = transitionProfessionalWorkStage(record.lifecycle, stageId, nextStatus, evidence);
          if (!transition.ok) throw new Error(transition.code);
          record.lifecycle = transition.lifecycle;
          if (!Array.isArray(record.lifecycleHistory)) record.lifecycleHistory = [];
          if (record.lifecycleHistory.length >= 300) throw new Error('PROFESSIONAL_LIFECYCLE_HISTORY_LIMIT_REACHED');
          record.lifecycleHistory.push({
            stageId, previousStatus, nextStatus, evidence: { ...evidence },
            recordedAt: now, recordedBy: actorId
          });
          record.updatedAt = now;
          record.operatingBrief = buildProfessionalOperatingBrief(record, { now });
          return record;
        }
      }, now);
      return updated.ok
        ? { ok: true, outcome: 'PROFESSIONAL_WORK_LIFECYCLE_UPDATED', task: updated.task,
            lifecycle: updated.task.preparedActionRef.lifecycle,
            stage: updated.task.preparedActionRef.lifecycle.stages.find((stage) => stage.id === stageId) || null }
        : updated;
    },

    async runWorkProductQualityReview({ actorId, taskId, expectedVersion, productId, requirements = {}, reviewer = null, now = Date.now() } = {}) {
      if (typeof productId !== 'string' || !productId.trim() || !isRecord(requirements)) return fail('QUALITY_REVIEW_INPUT_INVALID');
      const updated = await updatePreparedTaskRecord(taskStore, {
        actorId, taskId, expectedVersion,
        update: (record) => {
          const product = (record.workProducts || []).filter((item) => item.productId === productId).slice(-1)[0];
          if (!product) throw new Error('WORK_PRODUCT_NOT_FOUND');
          const packageEvidence = product.workPackageId && Array.isArray(record.workPackageEvidence)
            ? record.workPackageEvidence.filter((item) => item.workPackageId === product.workPackageId)
            : [];
          const review = reviewProfessionalWorkProduct({
            ...product,
            evidence: [...(Array.isArray(product.evidence) ? product.evidence : []), ...packageEvidence]
          }, requirements);
          if (!review.ok) throw new Error(review.code);
          if (!Array.isArray(record.qualityReviews)) record.qualityReviews = [];
          if (record.qualityReviews.length >= 200) throw new Error('QUALITY_REVIEW_LIMIT_REACHED');
          record.qualityReviews.push({ productId, productVersion: product.version, reviewer,
            review, status: review.status, recordedAt: now, recordedBy: actorId });
          record.updatedAt = now;
          record.operatingBrief = buildProfessionalOperatingBrief(record, { now });
          return record;
        }
      }, now);
      return updated.ok
        ? { ok: true, outcome: 'PROFESSIONAL_WORK_PRODUCT_REVIEW_RECORDED',
            task: updated.task, review: updated.task.preparedActionRef.qualityReviews.slice(-1)[0] }
        : updated;
    },

    async requestProfessionalReview({ actorId, taskId, expectedVersion, productId, reviewer, reviewScope = null, now = Date.now() } = {}) {
      if (typeof productId !== 'string' || !productId.trim() ||
          typeof reviewer !== 'string' || !reviewer.trim() || reviewer.length > 180 ||
          (reviewScope != null && (typeof reviewScope !== 'string' || reviewScope.length > 1000))) {
        return fail('PROFESSIONAL_REVIEW_REQUEST_INVALID');
      }
      const updated = await updatePreparedTaskRecord(taskStore, {
        actorId, taskId, expectedVersion,
        update: (record) => {
          const product = (record.workProducts || []).filter((item) => item.productId === productId).slice(-1)[0];
          if (!product) throw new Error('WORK_PRODUCT_NOT_FOUND');
          if (!Array.isArray(record.professionalReviews)) record.professionalReviews = [];
          if (record.professionalReviews.length >= 200) throw new Error('PROFESSIONAL_REVIEW_LIMIT_REACHED');
          record.professionalReviews.push({
            reviewRequestId: makeId('reviewreq'), productId, productVersion: product.version,
            reviewer: reviewer.trim(), reviewScope: reviewScope ? reviewScope.trim() : null,
            status: 'REQUESTED', reviewerIdentityStatus: 'NOT_VERIFIED',
            reviewerCompetenceStatus: 'NOT_VERIFIED', approvalGranted: false,
            professionalSignOffGranted: false, requestedAt: now, requestedBy: actorId
          });
          record.updatedAt = now;
          record.operatingBrief = buildProfessionalOperatingBrief(record, { now });
          return record;
        }
      }, now);
      return updated.ok
        ? { ok: true, outcome: 'PROFESSIONAL_REVIEW_REQUESTED', task: updated.task,
            reviewRequest: updated.task.preparedActionRef.professionalReviews.slice(-1)[0] }
        : updated;
    },

    async updateProfessionalAction({ actorId, taskId, expectedVersion, actionId, status, note = null, dueAt = undefined, owner = undefined, now = Date.now() } = {}) {
      if (typeof actionId !== 'string' || !actionId.trim() ||
          !['OPEN', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED'].includes(status) ||
          (note != null && (typeof note !== 'string' || note.length > 2000)) ||
          (dueAt !== undefined && dueAt !== null && !Number.isFinite(dueAt))) {
        return fail('PROFESSIONAL_ACTION_UPDATE_INVALID');
      }
      const updated = await updatePreparedTaskRecord(taskStore, {
        actorId, taskId, expectedVersion,
        update: (record) => {
          const actions = Array.isArray(record.actions) ? record.actions : [];
          const index = actions.findIndex((item) => item.actionId === actionId);
          if (index < 0) throw new Error('PROFESSIONAL_ACTION_NOT_FOUND');
          const current = actions[index];
          actions[index] = { ...current, status,
            ...(note ? { latestUpdate: note.trim(), updatedAt: now } : {}),
            ...(dueAt !== undefined ? { dueAt } : {}),
            ...(owner !== undefined ? { owner } : {}) };
          record.actions = actions;
          record.updatedAt = now;
          record.operatingBrief = buildProfessionalOperatingBrief(record, { now });
          return record;
        }
      }, now);
      return updated.ok
        ? { ok: true, outcome: 'PROFESSIONAL_ACTION_UPDATED', task: updated.task,
            action: updated.task.preparedActionRef.actions.find((item) => item.actionId === actionId) }
        : updated;
    },

    async recordChangeRequest({ actorId, taskId, expectedVersion, changeId, description, reason, requestedBy = null, impact = null, now = Date.now() } = {}) {
      if (typeof changeId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(changeId) ||
          typeof description !== 'string' || !description.trim() || description.length > 2000 ||
          typeof reason !== 'string' || !reason.trim() || reason.length > 2000) return fail('PROFESSIONAL_CHANGE_REQUEST_INVALID');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'changeRequests',
        entry: { changeId, description: description.trim(), reason: reason.trim(), requestedBy,
          impact, status: 'AWAITING_EXPLICIT_CONFIRMATION',
          applied: false }, now });
    },

    async issueClientIntakeToken({ actorId, taskId, clientRef, engagementId, ttlMs, maxSubmissions = 1, now = Date.now() } = {}) {
      if (!professionalClientIntakeTokenStore || typeof professionalClientIntakeTokenStore.issue !== 'function') {
        return fail('PROFESSIONAL_CLIENT_INTAKE_TOKEN_STORE_NOT_CONFIGURED');
      }
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      const work = found.task.preparedActionRef;
      if (found.task.status !== 'PREPARED' || found.task.capabilityId !== this.capabilityId ||
          found.task.intent !== 'WORK_ASSISTANT' || work?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          work.actorId !== actorId) return fail('PROFESSIONAL_CLIENT_INTAKE_WORKSTREAM_NOT_AVAILABLE');
      const client = (work.clientRecords || []).find((item) => item.clientRef === clientRef);
      const engagement = (work.engagementRecords || []).find((item) =>
        item.engagementId === engagementId && item.clientReference === clientRef);
      if (!client || !engagement) return fail('PROFESSIONAL_CLIENT_INTAKE_CLIENT_OR_ENGAGEMENT_MISMATCH');
      if (client.consentStatus === 'DECLINED' || client.consentStatus === 'WITHDRAWN') {
        return fail('PROFESSIONAL_CLIENT_INTAKE_CLIENT_PERMISSION_DENIED');
      }
      try {
        const issued = await professionalClientIntakeTokenStore.issue({
          actorId, workTaskId: taskId, clientRef, engagementId, ttlMs, maxSubmissions
        });
        if (!issued.ok) return issued;
        return {
          ok: true, outcome: 'PROFESSIONAL_CLIENT_INTAKE_TOKEN_ISSUED',
          token: issued.token, expiresAt: issued.expiresAt,
          submissionLimit: issued.submissionLimit,
          clientReference: clientRef, engagementId,
          deliveryStatus: 'LINK_NOT_DELIVERED'
        };
      } catch (_) {
        return fail('PROFESSIONAL_CLIENT_INTAKE_TOKEN_ISSUE_FAILED', { retrySafe: true });
      }
    },

    async issueClientWhatsAppInvitation({ actorId, taskId, clientRef, engagementId, clientPhone, memberRole = 'CONTRIBUTOR', consentVersion = 'CLIENT_WHATSAPP_LINK_V1', ttlMs, now = Date.now() } = {}) {
      if (!professionalClientWhatsAppIdentityStore ||
          typeof professionalClientWhatsAppIdentityStore.issueInvitation !== 'function') {
        return fail('PROFESSIONAL_CLIENT_WHATSAPP_IDENTITY_STORE_NOT_CONFIGURED');
      }
      if (typeof clientPhone !== 'string' || !/^\+?\d[\d\s()-]{5,20}$/.test(clientPhone)) {
        return fail('PROFESSIONAL_CLIENT_WHATSAPP_PHONE_INVALID');
      }
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      const work = found.task.preparedActionRef;
      if (found.task.status !== 'PREPARED' || found.task.capabilityId !== this.capabilityId ||
          found.task.intent !== 'WORK_ASSISTANT' || work?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          work.actorId !== actorId) return fail('PROFESSIONAL_CLIENT_WHATSAPP_WORKSTREAM_NOT_AVAILABLE');
      const client = (work.clientRecords || []).find((item) => item.clientRef === clientRef);
      const engagement = (work.engagementRecords || []).find((item) =>
        item.engagementId === engagementId && item.clientReference === clientRef);
      if (!client || !engagement) return fail('PROFESSIONAL_CLIENT_WHATSAPP_CLIENT_OR_ENGAGEMENT_MISMATCH');
      if (client.consentStatus === 'DECLINED' || client.consentStatus === 'WITHDRAWN') {
        return fail('PROFESSIONAL_CLIENT_WHATSAPP_PERMISSION_DENIED');
      }
      try {
        const issued = await professionalClientWhatsAppIdentityStore.issueInvitation({
          actorId, workTaskId: taskId, clientRef, engagementId, clientPhone,
          consentVersion, memberRole, ttlMs
        });
        if (!issued.ok) return issued;
        return {
          ok: true, outcome: 'PROFESSIONAL_CLIENT_WHATSAPP_INVITATION_CREATED',
          token: issued.token, expiresAt: issued.expiresAt, consentVersion, memberRole: issued.memberRole,
          clientReference: clientRef, engagementId,
          deliveryStatus: 'NOT_SENT',
          deliveryRecipient: clientPhone.replace(/[^0-9]/g, ''),
          consentRequired: true
        };
      } catch (_) {
        return fail('PROFESSIONAL_CLIENT_WHATSAPP_INVITATION_FAILED', { retrySafe: true });
      }
    },

    async revokeClientIntakeTokens({ actorId, taskId } = {}) {
      if (!professionalClientIntakeTokenStore || typeof professionalClientIntakeTokenStore.revokeForWork !== 'function') {
        return fail('PROFESSIONAL_CLIENT_INTAKE_TOKEN_STORE_NOT_CONFIGURED');
      }
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      const work = found.task.preparedActionRef;
      if (found.task.status !== 'PREPARED' || found.task.capabilityId !== this.capabilityId ||
          found.task.intent !== 'WORK_ASSISTANT' || work?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          work.actorId !== actorId) return fail('PROFESSIONAL_CLIENT_INTAKE_WORKSTREAM_NOT_AVAILABLE');
      try {
        const revoked = await professionalClientIntakeTokenStore.revokeForWork({ actorId, workTaskId: taskId });
        return revoked.ok
          ? { ok: true, outcome: 'PROFESSIONAL_CLIENT_INTAKE_TOKENS_REVOKED', revokedCount: revoked.revokedCount }
          : revoked;
      } catch (_) {
        return fail('PROFESSIONAL_CLIENT_INTAKE_TOKEN_REVOCATION_FAILED', { retrySafe: true });
      }
    },


    async listClientTeamMembers({ actorId, taskId, clientRef, engagementId } = {}) {
      if (!professionalClientWhatsAppIdentityStore?.listMembers) {
        return fail('PROFESSIONAL_CLIENT_TEAM_STORE_NOT_CONFIGURED');
      }
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      const work = found.task.preparedActionRef;
      if (found.task.status !== 'PREPARED' || found.task.capabilityId !== this.capabilityId ||
          found.task.intent !== 'WORK_ASSISTANT' || work?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          work.actorId !== actorId) return fail('PROFESSIONAL_CLIENT_TEAM_WORKSTREAM_NOT_AVAILABLE');
      const client = (work.clientRecords || []).find(item => item.clientRef === clientRef);
      const engagement = (work.engagementRecords || []).find(item =>
        item.engagementId === engagementId && item.clientReference === clientRef);
      if (!client || !engagement) return fail('PROFESSIONAL_CLIENT_TEAM_RELATIONSHIP_MISMATCH');
      return professionalClientWhatsAppIdentityStore.listMembers({ actorId, workTaskId:taskId, clientRef, engagementId });
    },

    async revokeClientTeamMember({ actorId, taskId, clientRef, engagementId, memberId, now = Date.now() } = {}) {
      if (!professionalClientWhatsAppIdentityStore?.revokeMember) {
        return fail('PROFESSIONAL_CLIENT_TEAM_STORE_NOT_CONFIGURED');
      }
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      const work = found.task.preparedActionRef;
      if (found.task.status !== 'PREPARED' || found.task.capabilityId !== this.capabilityId ||
          found.task.intent !== 'WORK_ASSISTANT' || work?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          work.actorId !== actorId) return fail('PROFESSIONAL_CLIENT_TEAM_WORKSTREAM_NOT_AVAILABLE');
      const client = (work.clientRecords || []).find(item => item.clientRef === clientRef);
      const engagement = (work.engagementRecords || []).find(item =>
        item.engagementId === engagementId && item.clientReference === clientRef);
      if (!client || !engagement) return fail('PROFESSIONAL_CLIENT_TEAM_RELATIONSHIP_MISMATCH');
      return professionalClientWhatsAppIdentityStore.revokeMember({
        actorId, workTaskId:taskId, clientRef, engagementId, memberId, now
      });
    },

    async confirmClientWhatsAppConsent({ actorId, taskId, clientRef, engagementId, consentVersion, provider, messageId, consentedAt = Date.now() } = {}) {
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(clientRef || '') ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(engagementId || '') ||
          typeof consentVersion !== 'string' || !/^[A-Za-z0-9._:-]{1,80}$/.test(consentVersion) ||
          !['GREEN_API', 'META_WEBHOOK'].includes(provider) ||
          typeof messageId !== 'string' || !messageId.trim() || messageId.length > 256 ||
          !Number.isSafeInteger(consentedAt) || consentedAt < 0) return fail('PROFESSIONAL_CLIENT_CONSENT_PROOF_INVALID');
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      const work = found.task.preparedActionRef;
      if (found.task.status !== 'PREPARED' || found.task.capabilityId !== this.capabilityId ||
          found.task.intent !== 'WORK_ASSISTANT' || work?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          work.actorId !== actorId) return fail('PROFESSIONAL_CLIENT_CONSENT_WORKSTREAM_NOT_AVAILABLE');
      const client = (work.clientRecords || []).find((item) => item.clientRef === clientRef);
      const engagement = (work.engagementRecords || []).find((item) =>
        item.engagementId === engagementId && item.clientReference === clientRef);
      if (!client || !engagement) return fail('PROFESSIONAL_CLIENT_CONSENT_RELATIONSHIP_MISMATCH');
      const updated = await updatePreparedTaskRecord(taskStore, {
        actorId, taskId, expectedVersion: found.task.version,
        update: (record) => {
          const target = (record.clientRecords || []).find((item) => item.clientRef === clientRef);
          if (!target) throw new Error('PROFESSIONAL_CLIENT_CONSENT_CLIENT_MISSING');
          target.consentStatus = 'CONSENTED';
          target.whatsappConsent = {
            status: 'VERIFIED_ACCEPTANCE', consentVersion, provider, inboundMessageId: messageId,
            consentedAt, identityProofRequired: true
          };
          record.updatedAt = consentedAt;
          record.operatingBrief = buildProfessionalOperatingBrief(record, { now: consentedAt });
          return record;
        }
      }, consentedAt);
      return updated.ok
        ? { ok: true, outcome: 'PROFESSIONAL_CLIENT_WHATSAPP_CONSENT_RECORDED', task: updated.task }
        : updated;
    },

    async getClientEngagementStatus({ actorId, taskId, clientRef, engagementId } = {}) {
      const found=await getTask(taskStore,actorId,taskId);
      if(!found.ok)return found;
      const work=found.task.preparedActionRef;
      if(found.task.status!=='PREPARED'||found.task.capabilityId!==this.capabilityId||
        found.task.intent!=='WORK_ASSISTANT'||work?.kind!=='UNIVERSAL_PROFESSIONAL_WORK_RECORD'||
        work.actorId!==actorId)return fail('PROFESSIONAL_CLIENT_WORKSTREAM_NOT_AVAILABLE');
      const client=(work.clientRecords||[]).find((item)=>item.clientRef===clientRef);
      const engagement=(work.engagementRecords||[]).find((item)=>item.engagementId===engagementId&&item.clientReference===clientRef);
      if(!client||!engagement)return fail('PROFESSIONAL_CLIENT_ENGAGEMENT_NOT_FOUND');
      return {ok:true,clientConsentStatus:client.consentStatus,engagementStatus:engagement.status,
        actorId,taskId,clientRef,engagementId};
    },

    async recordProfessionalClientReply({ actorId, taskId, clientRef, engagementId, memberId, provider, sourceEventId, messageText, deliveryStatus, providerMessageId = null, now = Date.now() } = {}) {
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(clientRef || '') ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(engagementId || '') ||
          !/^[a-f0-9]{64}$/.test(memberId || '') ||
          !['GREEN_API','META_WEBHOOK'].includes(provider) ||
          typeof sourceEventId!=='string' || !sourceEventId.trim() || sourceEventId.length>256 ||
          typeof messageText!=='string' || !messageText.trim() || messageText.length>4000 ||
          !['SENT','DELIVERY_UNCERTAIN','NOT_SENT'].includes(deliveryStatus)) {
        return fail('PROFESSIONAL_CLIENT_REPLY_RECORD_INVALID');
      }
      const found=await getTask(taskStore,actorId,taskId);
      if(!found.ok)return found;
      const work=found.task.preparedActionRef;
      if(found.task.status!=='PREPARED'||found.task.capabilityId!==this.capabilityId||
        found.task.intent!=='WORK_ASSISTANT'||work?.kind!=='UNIVERSAL_PROFESSIONAL_WORK_RECORD'||
        work.actorId!==actorId)return fail('PROFESSIONAL_CLIENT_REPLY_WORKSTREAM_NOT_AVAILABLE');
      const client=(work.clientRecords||[]).find((item)=>item.clientRef===clientRef&&item.consentStatus==='CONSENTED');
      const engagement=(work.engagementRecords||[]).find((item)=>item.engagementId===engagementId&&item.clientReference===clientRef);
      if(!client||!engagement)return fail('PROFESSIONAL_CLIENT_REPLY_RELATIONSHIP_NOT_ACTIVE');
      const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(provider+':'+sourceEventId+':'+memberId)));
      const interactionId='clientreply-'+Array.from(digest.slice(0,18),(byte)=>byte.toString(16).padStart(2,'0')).join('');
      return this.recordClientInteraction({
        actorId,taskId,expectedVersion:found.task.version,interactionId,
        interactionType:'WHATSAPP',channel:'WHATSAPP',direction:'OUTBOUND',
        clientReference:clientRef,engagementId,summary:messageText,
        consentStatus:'CONSENTED',messageSentBySystem:deliveryStatus!=='NOT_SENT',
        providerMessageId,status:deliveryStatus,
        provenance:'PROFESSIONAL_WHATSAPP_REPLY',
        verificationStatus:deliveryStatus==='SENT'?'PROVIDER_CONFIRMED':'NOT_CONFIRMED',
        now
      });
    },

    async recordClientDecisionAcknowledgement({ actorId, taskId, clientRef, engagementId, memberId, memberRole, provider, inboundMessageId, decisionReference, decisionOutcome, messageText, now = Date.now() } = {}) {
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(clientRef || '') ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(engagementId || '') ||
          !/^[a-f0-9]{64}$/.test(memberId || '') || memberRole !== 'CLIENT_DECISION_MAKER' ||
          !['GREEN_API','META_WEBHOOK'].includes(provider) ||
          typeof inboundMessageId !== 'string' || !inboundMessageId.trim() || inboundMessageId.length > 256 ||
          typeof decisionReference !== 'string' || !decisionReference.trim() || decisionReference.length > 180 ||
          !['ACKNOWLEDGE','DECLINE','CLARIFICATION'].includes(decisionOutcome) ||
          typeof messageText !== 'string' || !messageText.trim() || messageText.length > 5000) {
        return fail('PROFESSIONAL_CLIENT_DECISION_ACKNOWLEDGEMENT_INVALID');
      }
      const found = await getTask(taskStore,actorId,taskId);
      if (!found.ok) return found;
      const work = found.task.preparedActionRef;
      if (found.task.status !== 'PREPARED' || found.task.capabilityId !== this.capabilityId ||
          found.task.intent !== 'WORK_ASSISTANT' || work?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          work.actorId !== actorId) return fail('PROFESSIONAL_CLIENT_DECISION_WORKSTREAM_NOT_AVAILABLE');
      const client = (work.clientRecords || []).find((item)=>item.clientRef===clientRef && item.consentStatus==='CONSENTED');
      const engagement = (work.engagementRecords || []).find((item)=>item.engagementId===engagementId && item.clientReference===clientRef);
      if (!client || !engagement) return fail('PROFESSIONAL_CLIENT_DECISION_RELATIONSHIP_NOT_ACTIVE');
      const normalise = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
      const decisions = (work.clientSharedItems || []).filter((item)=>
        item.clientRef===clientRef && item.engagementId===engagementId &&
        item.itemType==='DECISION' && item.visibility==='CLIENT_VISIBLE' && !item.revokedAt &&
        (item.shareId===decisionReference || normalise(item.title)===normalise(decisionReference)));
      if (decisions.length !== 1) return fail(decisions.length
        ? 'PROFESSIONAL_CLIENT_DECISION_REFERENCE_AMBIGUOUS'
        : 'PROFESSIONAL_CLIENT_DECISION_NOT_SHARED');
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(provider+':'+inboundMessageId)));
      const stableId = Array.from(digest.slice(0,20),(byte)=>byte.toString(16).padStart(2,'0')).join('');
      return appendRegister({actorId,taskId,expectedVersion:found.task.version,
        register:'clientDecisionAcknowledgements',
        entry:{
          acknowledgementId:'clientack-'+stableId,clientReference:clientRef,engagementId,
          shareId:decisions[0].shareId,decisionTitle:decisions[0].title,
          decisionOutcome,messageText:messageText.trim(),senderMemberId:memberId,
          senderRole:memberRole,provider,inboundMessageId,
          status:'CLIENT_RESPONSE_RECORDED',verificationStatus:'NOT_INDEPENDENTLY_VERIFIED',
          professionalApprovalGranted:false,professionalDecisionChanged:false
        },now});
    },

    async recordClientDocumentSubmission({ actorId, taskId, clientRef, engagementId, memberId, memberRole, provider, inboundMessageId, vaultOwnerId, vaultItemId, fileName, contentType, size, now = Date.now() } = {}) {
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(clientRef || '') ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(engagementId || '') ||
          !/^[a-f0-9]{64}$/.test(memberId || '') ||
          !['CLIENT_LEAD','CONTRIBUTOR','CLIENT_DECISION_MAKER'].includes(memberRole) ||
          !['GREEN_API','META_WEBHOOK'].includes(provider) ||
          typeof inboundMessageId !== 'string' || !inboundMessageId.trim() || inboundMessageId.length > 256 ||
          typeof vaultOwnerId !== 'string' || !/^[0-9]{7,15}$/.test(vaultOwnerId) ||
          typeof vaultItemId !== 'string' || !/^[A-Za-z0-9_-]{1,180}$/.test(vaultItemId) ||
          typeof fileName !== 'string' || !fileName.trim() || fileName.length > 160 ||
          !['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png'].includes(contentType) ||
          !Number.isSafeInteger(size) || size < 1 || size > 10 * 1024 * 1024) {
        return fail('PROFESSIONAL_CLIENT_DOCUMENT_SUBMISSION_INVALID');
      }
      if (!professionalVaultStore || typeof professionalVaultStore.getMetadata !== 'function') return fail('PROFESSIONAL_CLIENT_DOCUMENT_VAULT_NOT_CONFIGURED');
      let metadata;
      try { metadata = await professionalVaultStore.getMetadata(vaultOwnerId,vaultItemId); }
      catch (_) { return fail('PROFESSIONAL_CLIENT_DOCUMENT_VAULT_LOOKUP_UNAVAILABLE', { retrySafe:true }); }
      if (!metadata || metadata.fileName !== fileName || metadata.contentType !== contentType || metadata.size !== size) {
        return fail('PROFESSIONAL_CLIENT_DOCUMENT_VAULT_ITEM_MISMATCH');
      }
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      const work = found.task.preparedActionRef;
      if (found.task.status !== 'PREPARED' || found.task.capabilityId !== this.capabilityId ||
          found.task.intent !== 'WORK_ASSISTANT' || work?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          work.actorId !== actorId) return fail('PROFESSIONAL_CLIENT_DOCUMENT_WORKSTREAM_NOT_AVAILABLE');
      const client = (work.clientRecords || []).find((item) => item.clientRef === clientRef);
      const engagement = (work.engagementRecords || []).find((item) =>
        item.engagementId === engagementId && item.clientReference === clientRef);
      if (!client || !engagement || client.consentStatus !== 'CONSENTED') {
        return fail('PROFESSIONAL_CLIENT_DOCUMENT_RELATIONSHIP_NOT_ACTIVE');
      }
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(provider + ':' + inboundMessageId)));
      const stableId = Array.from(digest.slice(0,20),(byte)=>byte.toString(16).padStart(2,'0')).join('');
      return appendRegister({ actorId, taskId, expectedVersion:found.task.version,
        register:'clientDocuments',
        entry:{
          submissionId:'clientdoc-' + stableId,clientReference:clientRef,engagementId,
          vaultItemId,vaultOwnerId,fileName:fileName.trim(),contentType,size,
          senderMemberId:memberId,senderRole:memberRole,provider,inboundMessageId,
          status:'RECEIVED',provenance:'CLIENT_WHATSAPP_UPLOAD',
          verificationStatus:'NOT_INDEPENDENTLY_VERIFIED',
          professionalReviewStatus:'NOT_REVIEWED'
        },now });
    },

    async recordClientMessageFromMember({ actorId, taskId, clientRef, engagementId, memberId, memberRole, provider, inboundMessageId, messageText, interactionType = 'CLIENT_MESSAGE', requestedDate = null, requestedTime = null, availability = null, now = Date.now() } = {}) {
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(clientRef || '') ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(engagementId || '') ||
          !/^[a-f0-9]{64}$/.test(memberId || '') ||
          !['CLIENT_LEAD','CONTRIBUTOR','CLIENT_DECISION_MAKER'].includes(memberRole) ||
          !['CLIENT_MESSAGE','APPOINTMENT_REQUEST'].includes(interactionType) ||
          !['GREEN_API','META_WEBHOOK'].includes(provider) ||
          typeof inboundMessageId !== 'string' || !inboundMessageId.trim() || inboundMessageId.length > 256 ||
          typeof messageText !== 'string' || !messageText.trim() || messageText.length > 5000 ||
          [requestedDate,requestedTime,availability].some((value) => value != null && (typeof value !== 'string' || !value.trim() || value.length > 300))) {
        return fail('PROFESSIONAL_CLIENT_MEMBER_MESSAGE_INVALID');
      }
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      const work = found.task.preparedActionRef;
      if (found.task.status !== 'PREPARED' || found.task.capabilityId !== this.capabilityId ||
          found.task.intent !== 'WORK_ASSISTANT' || work?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          work.actorId !== actorId) return fail('PROFESSIONAL_CLIENT_MEMBER_MESSAGE_WORKSTREAM_NOT_AVAILABLE');
      const client = (work.clientRecords || []).find((item) => item.clientRef === clientRef);
      const engagement = (work.engagementRecords || []).find((item) =>
        item.engagementId === engagementId && item.clientReference === clientRef);
      if (!client || !engagement || client.consentStatus !== 'CONSENTED') {
        return fail('PROFESSIONAL_CLIENT_MEMBER_MESSAGE_RELATIONSHIP_NOT_ACTIVE');
      }
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(provider + ':' + inboundMessageId)));
      const stableMessageId = Array.from(digest.slice(0, 20), (byte) => byte.toString(16).padStart(2, '0')).join('');
      return appendRegister({ actorId, taskId, expectedVersion:found.task.version,
        register:'clientInteractions',
        entry:{
          interactionId:'clientmsg-' + stableMessageId,
          clientReference:clientRef,engagementId,
          interactionType,channel:'WHATSAPP',direction:'INBOUND',
          summary:messageText.trim(),
          ...(requestedDate ? { requestedDate } : {}),
          ...(requestedTime ? { requestedTime } : {}),
          ...(availability ? { availability } : {}),
          status:interactionType === 'APPOINTMENT_REQUEST' ? 'REQUESTED' : 'RECEIVED',
          senderMemberId:memberId,senderRole:memberRole,
          provider,inboundMessageId,
          consentStatus:'VERIFIED_CLIENT_WHATSAPP_RELATIONSHIP'
        },now });
    },

    async shareClientDocument({ actorId, taskId, expectedVersion, clientRef, engagementId, vaultItemId, title = null, now = Date.now() } = {}) {
      if (!professionalVaultStore || typeof professionalVaultStore.getMetadata !== 'function' ||
          typeof authorizeProfessionalVaultAccess !== 'function') {
        return fail('PROFESSIONAL_VAULT_ACCESS_GATE_NOT_CONFIGURED');
      }
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(clientRef || '') ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(engagementId || '') ||
          typeof vaultItemId !== 'string' || !/^[A-Za-z0-9_-]{1,180}$/.test(vaultItemId) ||
          (title != null && (typeof title !== 'string' || !title.trim() || title.length > 180))) {
        return fail('PROFESSIONAL_CLIENT_DOCUMENT_SHARE_INPUT_INVALID');
      }
      const found = await getTask(taskStore,actorId,taskId);
      if (!found.ok || found.task.version !== expectedVersion ||
          found.task.status !== 'PREPARED' || found.task.capabilityId !== this.capabilityId ||
          found.task.intent !== 'WORK_ASSISTANT' ||
          found.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          found.task.preparedActionRef.actorId !== actorId) {
        return fail('PROFESSIONAL_CLIENT_DOCUMENT_SHARE_WORKSTREAM_NOT_AVAILABLE',{retrySafe:true});
      }
      const work = found.task.preparedActionRef;
      const client = (work.clientRecords || []).find((item)=>item.clientRef===clientRef && item.consentStatus==='CONSENTED');
      const engagement = (work.engagementRecords || []).find((item)=>item.engagementId===engagementId && item.clientReference===clientRef);
      if (!client || !engagement) return fail('PROFESSIONAL_CLIENT_DOCUMENT_SHARE_RELATIONSHIP_NOT_ACTIVE');
      const linked = (work.clientDocuments || []).some((item)=>
        item.vaultItemId===vaultItemId && item.vaultOwnerId && item.clientReference===clientRef && item.engagementId===engagementId) ||
        (work.documentRecords || []).some((item)=>
          item.vaultItemId===vaultItemId && item.clientReference===clientRef && item.engagementId===engagementId);
      if (!linked) return fail('PROFESSIONAL_CLIENT_DOCUMENT_NOT_LINKED_TO_ENGAGEMENT');
      const existing = (work.clientSharedItems || []).find((item)=>
        item.itemType==='DOCUMENT' && item.vaultItemId===vaultItemId &&
        item.clientRef===clientRef && item.engagementId===engagementId);
      if (existing) return existing.revokedAt
        ? fail('PROFESSIONAL_CLIENT_DOCUMENT_SHARE_PREVIOUSLY_REVOKED')
        : {ok:true,outcome:'PROFESSIONAL_CLIENT_DOCUMENT_ALREADY_SHARED',entry:existing,replay:true};
      let authorization;
      try {
        authorization = await authorizeProfessionalVaultAccess({
          actorId,action:'LINK',taskId,itemId:vaultItemId,
          purpose:'SHARE_CLIENT_DOCUMENT_WITH_CLIENT'
        });
      } catch (_) { return fail('PROFESSIONAL_VAULT_ACCESS_CHECK_UNAVAILABLE', {retrySafe:true}); }
      if (!authorization?.ok || authorization.actorId!==actorId ||
          authorization.pinVerified!==true || authorization.consentGranted!==true ||
          authorization.actionApproved!==true || !/^[0-9]{7,15}$/.test(authorization.vaultOwnerId || '')) {
        return fail(authorization?.code || 'PROFESSIONAL_VAULT_ACCESS_DENIED');
      }
      let stored;
      try { stored = await professionalVaultStore.getMetadata(authorization.vaultOwnerId,vaultItemId); }
      catch (_) { return fail('PROFESSIONAL_VAULT_METADATA_UNAVAILABLE', {retrySafe:true}); }
      if (!stored?.item?.itemId) return fail('PROFESSIONAL_VAULT_ITEM_NOT_FOUND');
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',
        new TextEncoder().encode([actorId,taskId,clientRef,engagementId,vaultItemId].join(':'))));
      const shareId = 'docshare-' + Array.from(digest.slice(0,18),(byte)=>byte.toString(16).padStart(2,'0')).join('');
      return appendRegister({actorId,taskId,expectedVersion,register:'clientSharedItems',
        entry:{
          shareId,clientRef,engagementId,itemType:'DOCUMENT',
          title:(title || stored.item.fileName || 'Shared document').trim(),
          content:'A document has been shared with you. Use the secure download link.',
          vaultOwnerId:authorization.vaultOwnerId,vaultItemId,
          fileName:stored.item.fileName,contentType:stored.item.contentType,size:stored.item.size,
          visibility:'CLIENT_VISIBLE',revokedAt:null,downloadable:true,sharedBy:actorId
        },now});
    },

    async shareClientItem({ actorId, taskId, expectedVersion, clientRef, engagementId, shareId = 'share-' + crypto.randomUUID(), itemType, title, content, now = Date.now() } = {}) {
      const allowedTypes = ['UPDATE', 'DOCUMENT_REQUEST', 'APPOINTMENT', 'DELIVERABLE', 'DECISION', 'GENERAL_MESSAGE'];
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(clientRef || '') ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(engagementId || '') ||
          !/^[A-Za-z0-9_-]{1,120}$/.test(shareId || '') ||
          !allowedTypes.includes(itemType) ||
          typeof title !== 'string' || !title.trim() || title.length > 180 ||
          typeof content !== 'string' || !content.trim() || content.length > 5000) {
        return fail('PROFESSIONAL_CLIENT_SHARE_INPUT_INVALID');
      }
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      const work = found.task.preparedActionRef;
      if (found.task.status !== 'PREPARED' || found.task.capabilityId !== this.capabilityId ||
          found.task.intent !== 'WORK_ASSISTANT' || work?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          work.actorId !== actorId) return fail('PROFESSIONAL_CLIENT_SHARE_WORKSTREAM_NOT_AVAILABLE');
      const client = (work.clientRecords || []).find((item) => item.clientRef === clientRef);
      const engagement = (work.engagementRecords || []).find((item) =>
        item.engagementId === engagementId && item.clientReference === clientRef);
      if (!client || !engagement) return fail('PROFESSIONAL_CLIENT_SHARE_CLIENT_OR_ENGAGEMENT_MISMATCH');
      if (client.consentStatus !== 'CONSENTED') return fail('PROFESSIONAL_CLIENT_SHARE_CONSENT_REQUIRED');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'clientSharedItems',
        entry: { shareId, clientRef, engagementId, itemType, title: title.trim(),
          content: content.trim(), visibility: 'CLIENT_VISIBLE', revokedAt: null,
          sharedBy: actorId }, now });
    },

    async getClientWorkspace({ actorId, taskId, clientRef, engagementId } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      const work = found.task.preparedActionRef;
      if (found.task.status !== 'PREPARED' || found.task.capabilityId !== this.capabilityId ||
          found.task.intent !== 'WORK_ASSISTANT' || work?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          work.actorId !== actorId) return fail('PROFESSIONAL_CLIENT_WORKSPACE_NOT_AVAILABLE');
      const client = (work.clientRecords || []).find((item) => item.clientRef === clientRef);
      const engagement = (work.engagementRecords || []).find((item) =>
        item.engagementId === engagementId && item.clientReference === clientRef);
      if (!client || !engagement) return fail('PROFESSIONAL_CLIENT_WORKSPACE_RELATIONSHIP_NOT_FOUND');
      if (client.consentStatus !== 'CONSENTED') return fail('PROFESSIONAL_CLIENT_WORKSPACE_CONSENT_NOT_ACTIVE');
      const sharedItems = (work.clientSharedItems || [])
        .filter((item) => item.clientRef === clientRef && item.engagementId === engagementId &&
          item.visibility === 'CLIENT_VISIBLE' && !item.revokedAt)
        .sort((a, b) => (a.recordedAt || 0) - (b.recordedAt || 0))
        .slice(-100)
        .map((item) => ({
          shareId:item.shareId,itemType:item.itemType,title:item.title,content:item.content,
          sharedAt:item.recordedAt || null,
          downloadAvailable:item.itemType==='DOCUMENT' && item.downloadable===true && Boolean(item.vaultItemId)
        }));
      return {
        ok: true, outcome: 'PROFESSIONAL_CLIENT_WORKSPACE_READY',
        workspace: {
          client: { reference: client.clientRef, displayLabel: client.displayLabel },
          engagement: { reference: engagement.engagementId, title: engagement.title,
            status: engagement.status, dueDate: engagement.dueDate || null },
          sharedItems,
          privacy: { professionalPrivateRecordsIncluded: false, onlyExplicitlySharedItems: true }
        }
      };
    },

    async recordClientContext({ actorId, taskId, expectedVersion, clientRef, displayLabel, engagementType = null, consentStatus = 'NOT_RECORDED', notes = null, now = Date.now() } = {}) {
      if (typeof clientRef !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(clientRef) ||
          typeof displayLabel !== 'string' || !displayLabel.trim() || displayLabel.length > 160 ||
          !['NOT_RECORDED', 'CONSENTED', 'DECLINED', 'WITHDRAWN'].includes(consentStatus) ||
          (notes != null && (typeof notes !== 'string' || notes.length > 1000))) return fail('PROFESSIONAL_CLIENT_CONTEXT_INVALID');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'clientRecords',
        entry: { clientRef, displayLabel: displayLabel.trim(), engagementType,
          consentStatus, notes: notes ? notes.trim() : null,
          personalDataMinimised: true }, now });
    },

    async recordPracticeOperation({ actorId, taskId, expectedVersion, operationId, category, description, status = 'PLANNED', dueAt = null, relatedRecordId = null, now = Date.now() } = {}) {
      if (typeof operationId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(operationId) ||
          typeof category !== 'string' || !/^[A-Z_]{2,60}$/.test(category) ||
          typeof description !== 'string' || !description.trim() || description.length > 2000 ||
          !['PLANNED', 'IN_PROGRESS', 'DONE', 'BLOCKED', 'CANCELLED'].includes(status) ||
          (dueAt != null && !Number.isFinite(dueAt))) return fail('PROFESSIONAL_PRACTICE_OPERATION_INVALID');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'practiceOperations',
        entry: { operationId, category, description: description.trim(), status, dueAt, relatedRecordId }, now });
    },

    async reconcile({ actorId, taskId } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.capabilityId !== this.capabilityId || found.task.intent !== 'WORK_ASSISTANT') {
        return fail('PROFESSIONAL_WORK_RECONCILIATION_IDENTITY_MISMATCH');
      }
      if (found.task.status === 'PREPARED' &&
          found.task.preparedActionRef?.kind === 'UNIVERSAL_PROFESSIONAL_WORK_RECORD') {
        return { ok: true, outcome: 'PROFESSIONAL_WORK_RECORD_RECONCILED', task: found.task, replay: true };
      }
      return fail('PROFESSIONAL_WORK_RECONCILIATION_EVIDENCE_UNAVAILABLE');
    }
  });
}
