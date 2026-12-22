/**
 * Universal professional work task adapter.
 *
 * Turns a natural-language WORK_ASSISTANT request into a durable, actor-owned
 * professional work-system record. It is preparation only: it cannot execute
 * external actions, approve work, or produce regulated professional sign-off.
 */
import { getTask, transitionTask } from '../tasks/taskManager.js';
import { buildUniversalProfessionalWorkSystem } from '../profession/universalProfessionalWorkSystem.js';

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
        professionalSignOffGranted: false
      };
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

    async advance() {
      return fail('PROFESSIONAL_WORK_ADVANCE_REQUIRES_A_DEFINED_WORKFLOW');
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
