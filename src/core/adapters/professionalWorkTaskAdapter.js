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

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function createProfessionalWorkTaskAdapter({ taskStore } = {}) {
  if (!taskStore) throw new TypeError('Core task store is required');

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
