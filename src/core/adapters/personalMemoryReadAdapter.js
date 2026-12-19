/**
 * Core 2.0 actor-bound personal-memory read adapter.
 * Lists only the authenticated user's own consented memory statements.
 * Capture, correction, deletion and consent changes are separate contracts.
 */
import { getTask, transitionTask } from '../tasks/taskManager.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const normalize = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const READ_OPERATIONS = new Set([
  'listmemories', 'showmemories', 'viewmemories', 'mymemories',
  'listsavedmemories', 'showsavedmemories', 'viewsavedmemories'
]);

function operationOf(task) {
  const entity = Array.isArray(task?.entities)
    ? task.entities.find((item) => item?.type === 'operation') : null;
  return READ_OPERATIONS.has(normalize(entity?.value)) ? 'LIST_PERSONAL_MEMORIES' : null;
}

function renderMemories(memories) {
  if (!memories.length) {
    return 'No saved memories are currently available. This can mean you have not saved any yet, or personal memory is paused.';
  }
  const lines = ['Your saved memories (up to 20 most recent):'];
  for (const [index, memory] of memories.entries()) {
    const category = typeof memory.category === 'string' ? memory.category.slice(0, 60) : 'Other';
    const statement = typeof memory.statement === 'string' ? memory.statement.slice(0, 500) : '';
    if (!statement) continue;
    lines.push((index + 1) + '. [' + category + '] ' + statement);
  }
  if (lines.length === 1) lines.push('No readable saved memory statements were found.');
  lines.push('', 'Only your saved statements are shown. Internal identifiers and source metadata are not displayed.');
  return lines.join('\n');
}

export function createPersonalMemoryReadAdapter({ taskStore, memoryStore } = {}) {
  if (!taskStore || !memoryStore || typeof memoryStore.list !== 'function') {
    throw new TypeError('Task store and personal-memory store are required');
  }

  async function prepare({ actorId, task, now = Date.now() } = {}) {
    if (!actorId || task?.actorId !== actorId || task?.capabilityId !== 'memory.personal_vault' ||
        task?.intent !== 'PERSONAL_MEMORY_MANAGEMENT' || !task?.taskId) {
      return fail('INVALID_PERSONAL_MEMORY_TASK');
    }
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.actorId !== actorId || found.task.taskId !== task.taskId ||
        found.task.capabilityId !== 'memory.personal_vault' ||
        found.task.intent !== 'PERSONAL_MEMORY_MANAGEMENT') {
      return fail('INVALID_PERSONAL_MEMORY_TASK');
    }
    if (found.task.status === 'PREPARED') {
      if (found.task.preparedActionRef?.kind !== 'PERSONAL_MEMORY_READ_VIEW' ||
          found.task.preparedActionRef?.readOnly !== true) {
        return fail('PERSONAL_MEMORY_VIEW_RECONCILIATION_UNAVAILABLE');
      }
      return { ok: true, outcome: 'PERSONAL_MEMORY_READ_VIEW_PREPARED',
        task: found.task, view: found.task.preparedActionRef, readOnly: true, replay: true };
    }
    if (found.task.status !== 'PLANNED') return fail('PERSONAL_MEMORY_TASK_NOT_STARTABLE');
    const operation = operationOf(found.task);
    if (!operation) return fail('PERSONAL_MEMORY_OPERATION_NOT_YET_SUPPORTED', {
      supportedReadOperations: [...READ_OPERATIONS]
    });
    let memories;
    try {
      memories = await memoryStore.list(actorId, 20);
      if (!Array.isArray(memories)) return fail('PERSONAL_MEMORY_READ_FAILED', { retrySafe: true });
    } catch (_) {
      return fail('PERSONAL_MEMORY_READ_FAILED', { retrySafe: true });
    }
    const text = renderMemories(memories);
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED',
      patch: { preparedActionRef: {
        kind: 'PERSONAL_MEMORY_READ_VIEW', operation, text, readOnly: true,
        source: 'ENCRYPTED_PERSONAL_MEMORY_STORE', itemCount: memories.length, preparedAt: now
      } }
    }, now);
    if (!saved.ok) return fail('PERSONAL_MEMORY_VIEW_STATE_SYNC_PENDING', {
      reason: saved.code, retrySafe: true
    });
    return { ok: true, outcome: 'PERSONAL_MEMORY_READ_VIEW_PREPARED',
      task: saved.task, view: saved.task.preparedActionRef, readOnly: true };
  }

  return Object.freeze({
    capabilityId: 'memory.personal_vault',
    supportedIntents: Object.freeze(['PERSONAL_MEMORY_MANAGEMENT']),
    start: prepare,
    async advance() { return fail('PERSONAL_MEMORY_READ_VIEW_HAS_NO_ANSWER_STEP'); },
    async reconcile({ actorId, taskId } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.status !== 'PREPARED' ||
          found.task.preparedActionRef?.kind !== 'PERSONAL_MEMORY_READ_VIEW') {
        return fail('PERSONAL_MEMORY_VIEW_RECONCILIATION_UNAVAILABLE');
      }
      return { ok: true, outcome: 'PERSONAL_MEMORY_READ_VIEW_PREPARED',
        task: found.task, view: found.task.preparedActionRef, readOnly: true, replay: true };
    }
  });
}
