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
import { buildProfessionalOperatingDashboard, reviewProfessionalWorkProduct } from '../profession/professionalWorkOperations.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function createProfessionalWorkTaskAdapter({ taskStore } = {}) {
  if (!taskStore) throw new TypeError('Core task store is required');

  const appendRegister = async ({ actorId, taskId, expectedVersion, register, entry, now = Date.now() } = {}) => {
    const allowed = new Set(['projects', 'actions', 'decisions', 'meetings', 'knowledge',
      'researchSources', 'handovers', 'qualityReviews', 'practiceOperations',
      'changeRequests', 'clientRecords']);
    if (!allowed.has(register) || !isRecord(entry)) return fail('PROFESSIONAL_REGISTER_ENTRY_INVALID');
    const updated = await updatePreparedTaskRecord(taskStore, {
      actorId, taskId, expectedVersion,
      update: (record) => {
        if (!Array.isArray(record[register])) record[register] = [];
        if (record[register].length >= 500) throw new Error('PROFESSIONAL_REGISTER_LIMIT_REACHED');
        record[register].push({ ...entry, recordedAt: now, recordedBy: actorId });
        record.updatedAt = now;
        record.operatingBrief = buildProfessionalOperatingBrief(record, { now });
        return record;
      }
    }, now);
    return updated.ok
      ? { ok: true, outcome: 'PROFESSIONAL_REGISTER_UPDATED', task: updated.task,
          entry: updated.task.preparedActionRef[register].slice(-1)[0] }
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
      if (found.task.status === 'PREPARED') {
        return { ok: true, outcome: 'PROFESSIONAL_WORK_RECORD_ALREADY_PREPARED', task: found.task, replay: true };
      }
      if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) {
        return fail('PROFESSIONAL_WORK_TASK_STATE_CONFLICT');
      }

      const suppliedContext = isRecord(professionalWorkContext) ? professionalWorkContext : {};
      const context = suppliedContext.ok === true && isRecord(suppliedContext.context)
        ? suppliedContext.context
        : suppliedContext;
      const compiled = buildUniversalProfessionalWorkSystem(context, {
        purpose: task.evidence?.map((item) => item.text).join(' ').slice(0, 1200) || null,
        objective: task.entities?.find((item) => ['task', 'objective', 'work'].includes(item.type))?.value || null,
        jurisdiction: context.jurisdiction || 'UNKNOWN'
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
      return saved.ok
        ? {
            ok: true,
            outcome: workRecord.state === 'DISCOVERY_REQUIRED'
              ? 'PROFESSIONAL_WORK_DISCOVERY_REQUIRED'
              : 'PROFESSIONAL_WORK_PLAN_PREPARED',
            task: saved.task,
            workRecord
          }
        : fail('PROFESSIONAL_WORK_RECORD_PERSISTENCE_PENDING', { reason: saved.code, retrySafe: true });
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
      if (typeof workPackageId !== 'string' || !/^work-\\d{3}$/.test(workPackageId)) {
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

    async saveWorkProduct({ actorId, taskId, expectedVersion, productId, title, type, content, evidence = [], now = Date.now() } = {}) {
      if (typeof productId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(productId) ||
          typeof title !== 'string' || !title.trim() || title.length > 180 ||
          typeof type !== 'string' || !/^[A-Z_]{2,40}$/.test(type) ||
          typeof content !== 'string' || !content.trim() || content.length > 20000 ||
          !Array.isArray(evidence) || evidence.length > 30 ||
          evidence.some((item) => !isRecord(item) ||
            typeof item.description !== 'string' || !item.description.trim() ||
            item.description.length > 1000)) {
        return fail('PROFESSIONAL_WORK_PRODUCT_INVALID');
      }
      const updated = await updatePreparedTaskRecord(taskStore, {
        actorId, taskId, expectedVersion,
        update: (record) => {
          if (!Array.isArray(record.workProducts)) record.workProducts = [];
          const previous = record.workProducts.filter((item) => item.productId === productId);
          if (previous.length >= 30) throw new Error('WORK_PRODUCT_VERSION_LIMIT_REACHED');
          const latest = previous[previous.length - 1];
          const version = latest ? latest.version + 1 : 1;
          record.workProducts.push({
            productId, version, title: title.trim(), type,
            content: content.trim(),
            evidence: evidence.map((item) => ({
              description: item.description.trim(),
              ...(typeof item.reference === 'string' ? { reference: item.reference.slice(0, 500) } : {})
            })),
            status: 'DRAFT',
            createdAt: now,
            createdBy: actorId,
            supersedesVersion: latest?.version || null,
            approvalGranted: false,
            professionalSignOffGranted: false
          });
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

    async getOperatingDashboard({ actorId, taskId } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.capabilityId !== this.capabilityId ||
          found.task.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD') {
        return fail('PROFESSIONAL_WORK_TASK_NOT_FOUND');
      }
      return buildProfessionalOperatingDashboard(found.task.preparedActionRef);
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

    async recordAction({ actorId, taskId, expectedVersion, actionId, description, owner = null, dueAt = null, priority = 'NORMAL', status = 'OPEN', dependencyIds = [], now = Date.now() } = {}) {
      if (typeof actionId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(actionId) ||
          typeof description !== 'string' || !description.trim() || description.length > 2000 ||
          (dueAt != null && !Number.isFinite(dueAt)) ||
          !['LOW', 'NORMAL', 'HIGH', 'URGENT'].includes(priority) ||
          !['OPEN', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED'].includes(status) ||
          !Array.isArray(dependencyIds) || dependencyIds.length > 30) return fail('PROFESSIONAL_ACTION_INVALID');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'actions',
        entry: { actionId, description: description.trim(), owner, dueAt, priority, status, dependencyIds }, now });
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

    async addKnowledge({ actorId, taskId, expectedVersion, knowledgeId, title, content, tags = [], sourceReferences = [], now = Date.now() } = {}) {
      if (typeof knowledgeId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(knowledgeId) ||
          typeof title !== 'string' || !title.trim() || title.length > 180 ||
          typeof content !== 'string' || !content.trim() || content.length > 10000 ||
          !Array.isArray(tags) || tags.length > 30 ||
          !Array.isArray(sourceReferences) || sourceReferences.length > 30) return fail('PROFESSIONAL_KNOWLEDGE_ENTRY_INVALID');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'knowledge',
        entry: { knowledgeId, title: title.trim(), content: content.trim(), tags, sourceReferences }, now });
    },

    async addResearchSource({ actorId, taskId, expectedVersion, sourceId, title, publisher = null, url = null, publishedAt = null, accessedAt = Date.now(), sourceType = 'UNSPECIFIED', notes = null, now = Date.now() } = {}) {
      if (typeof sourceId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(sourceId) ||
          typeof title !== 'string' || !title.trim() || title.length > 300 ||
          (url != null && (typeof url !== 'string' || url.length > 2000 || !/^https?:\/\//i.test(url))) ||
          !Number.isFinite(accessedAt) ||
          (publishedAt != null && !Number.isFinite(publishedAt)) ||
          typeof sourceType !== 'string' || sourceType.length > 80) return fail('PROFESSIONAL_SOURCE_INVALID');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'researchSources',
        entry: { sourceId, title: title.trim(), publisher, url, publishedAt, accessedAt, sourceType,
          verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED', notes }, now });
    },

    async createHandover({ actorId, taskId, expectedVersion, handoverId, recipient, summary, openItems = [], risks = [], references = [], now = Date.now() } = {}) {
      if (typeof handoverId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(handoverId) ||
          typeof recipient !== 'string' || !recipient.trim() || recipient.length > 180 ||
          typeof summary !== 'string' || !summary.trim() || summary.length > 5000 ||
          !Array.isArray(openItems) || openItems.length > 50 ||
          !Array.isArray(risks) || risks.length > 30 ||
          !Array.isArray(references) || references.length > 50) return fail('PROFESSIONAL_HANDOVER_INVALID');
      return appendRegister({ actorId, taskId, expectedVersion, register: 'handovers',
        entry: { handoverId, recipient: recipient.trim(), summary: summary.trim(), openItems, risks, references,
          status: 'DRAFT' }, now });
    },

    async runWorkProductQualityReview({ actorId, taskId, expectedVersion, productId, requirements = {}, reviewer = null, now = Date.now() } = {}) {
      if (typeof productId !== 'string' || !productId.trim() || !isRecord(requirements)) return fail('QUALITY_REVIEW_INPUT_INVALID');
      const updated = await updatePreparedTaskRecord(taskStore, {
        actorId, taskId, expectedVersion,
        update: (record) => {
          const product = (record.workProducts || []).filter((item) => item.productId === productId).slice(-1)[0];
          if (!product) throw new Error('WORK_PRODUCT_NOT_FOUND');
          const review = reviewProfessionalWorkProduct(product, requirements);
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
